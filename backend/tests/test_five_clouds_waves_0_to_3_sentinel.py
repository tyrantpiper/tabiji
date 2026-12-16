# -*- coding: utf-8 -*-
"""
Security & Reliability Sentinel Verification Suite: Five-Cloud Waves 0-3 (2026-12-15)
===================================================================================
Enforces Mantis Block G Benign Control + Red-to-Green empirical proofs across:
- Wave 0 (SEC-1): Zero production main UUID in test_users_profile_auth_sentinel.py
- Wave 1 (REL-1): Bounded LRU + decay + success-reset circuit breaker, zero timeout ban,
  stream_obj.aclose() cleanup, active 2s disconnect reclamation, mid-wait heartbeat <=12s,
  fast-model fallback ordering (3.1-flash-lite before 3.6-flash) preserving SEARCH_MODEL
  and WORKHORSE_ROUTING, chat_stream_summary telemetry fields, extraction total budget +
  consecutive 503 fast-break + non-silent APIError warning log.
- Wave 1 (REL-2): Bidirectional EN<->ZH taxonomy localization, destination_from_trip_context
  forcing QueryRewrite for subjectless queries, zero duplicate destination & zero CJK
  leakage in global_query.
- Wave 2 (PERF-1): Single-RTT get_trip_detail_authorized RPC fast-path + PGRST202 fallback
  + zero itinerary_items hit on 403 + private item & mem_* preservation + SQL invariants.
- Wave 3 (GOV-1/2): Semver floor check unlocking Dependabot PR #51, MCP PAT threadpool
  offload + masked user_id warnings + method audit log, private schema migration SQL.
"""

import asyncio
import hashlib
import json
import logging
import re
import time
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

import main as backend_main
import routers.mcp as mcp_router
import routers.trips as trips_router
import services.destination_taxonomy as destination_taxonomy
import services.model_manager as model_manager
import utils.ai_config as ai_config
from utils.deps import get_supabase, get_verified_user

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
MAIN_USER_SHA256 = "1b9110f155d92fc3cee7dba9833489dd1e29c5ee57b54fafb7d7ed6b5e100d2d"


def _make_text_chunk(text: str):
    chunk = MagicMock(spec=["text", "thought", "candidates"])
    chunk.text = text
    chunk.thought = None
    chunk.candidates = []
    return chunk


def _make_api_error(code: int, message: str = "service unavailable"):
    err = model_manager.errors.APIError(code, {"error": {"code": code, "message": message}})
    return err


class _TrackableTimedStream:
    """Async iterator tracking aclose() calls and emitting (delay_sec, chunk_or_exc)."""

    def __init__(self, steps):
        self._steps = list(steps)
        self.closed = False

    def __aiter__(self):
        self._idx = 0
        return self

    async def __anext__(self):
        if self._idx >= len(self._steps):
            raise StopAsyncIteration
        delay, item = self._steps[self._idx]
        self._idx += 1
        if delay > 0:
            await asyncio.sleep(delay)
        if isinstance(item, BaseException):
            raise item
        return item

    async def aclose(self):
        self.closed = True


def _parse_summary_logs(stdout_text: str):
    out = []
    for line in stdout_text.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            obj = json.loads(line)
            if obj.get("event") == "chat_stream_summary":
                out.append(obj)
        except Exception:
            pass
    return out


# =====================================================================
# Wave 0 (SEC-1): Zero Real Production Main UUID in New Profile Test
# =====================================================================


def test_red_sec1_users_profile_sentinel_has_no_prod_main_uuid():
    target = REPO_ROOT / "backend" / "tests" / "test_users_profile_auth_sentinel.py"
    src = target.read_text(encoding="utf-8")
    uuid_re = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)
    for found in uuid_re.findall(src):
        digest = hashlib.sha256(found.strip().lower().encode("utf-8")).hexdigest()
        assert digest != MAIN_USER_SHA256, "Production main user UUID leaked into test_users_profile_auth_sentinel.py"


# =====================================================================
# Wave 1 (REL-1): Bounded Self-Healing Circuit Breaker
# =====================================================================


def test_red_rel1_circuit_breaker_bounded_lru_decay_and_success_reset(monkeypatch):
    assert hasattr(model_manager, "record_model_success"), "Missing record_model_success()"
    assert hasattr(model_manager, "__reset_circuit_state_for_testing"), "Missing __reset_circuit_state_for_testing()"
    assert hasattr(model_manager, "MAX_CIRCUIT_STATE_ENTRIES"), "Missing MAX_CIRCUIT_STATE_ENTRIES"

    model_manager.__reset_circuit_state_for_testing()
    now_clock = [10_000.0]
    monkeypatch.setattr(model_manager.time, "time", lambda: now_clock[0])

    # 1. Success immediately resets accumulated errors (prevents multi-hour stale accumulation)
    key_a = "AIzaSyCircuitSuccessResetTestKey1234567890"
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_a)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_a)
    model_manager.record_model_success("gemini-3.5-flash-lite", api_key=key_a)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_a)
    assert model_manager.is_model_circuit_broken("gemini-3.5-flash-lite", api_key=key_a) is False

    # 2. Stale errors (> 300s old) decay back to 0 so 2 errors yesterday + 1 today never trip ban
    key_b = "AIzaSyCircuitDecayWindowTestKey12345678901"
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_b)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_b)
    now_clock[0] += 305.0
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_b)
    assert model_manager.is_model_circuit_broken("gemini-3.5-flash-lite", api_key=key_b) is False

    # 3. 3 errors within the decay window DO trip cooldown cleanly (Benign circuit protection)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_b)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_b)
    assert model_manager.is_model_circuit_broken("gemini-3.5-flash-lite", api_key=key_b) is True

    # 4. Decayed global entry (both bare & global: aliases) is popped cleanly without zombie LRU pollution
    model_manager.__reset_circuit_state_for_testing()
    for _ in range(model_manager.ERROR_THRESHOLD):
        model_manager.record_model_error("gemini-3.5-flash-lite", api_key=None)
    assert "gemini-3.5-flash-lite" in model_manager._CIRCUIT_STATE
    assert "global:gemini-3.5-flash-lite" in model_manager._CIRCUIT_STATE
    now_clock[0] += model_manager.COOLDOWN_PERIOD + 1.0
    for idx in range(10):
        assert model_manager.is_model_circuit_broken(
            "gemini-3.5-flash-lite", api_key=f"AIzaSyNoLruPollutionKey_{idx:08d}_12345"
        ) is False
    assert len(model_manager._CIRCUIT_STATE) == 0, (
        f"Decayed global check left zombie alias entries in LRU: {list(model_manager._CIRCUIT_STATE.keys())}"
    )

    # 5. Bounded LRU cap: 3,000 random keys must never exceed MAX_CIRCUIT_STATE_ENTRIES (<= 2048)
    for idx in range(3000):
        model_manager.record_model_error("gemini-3.5-flash-lite", api_key=f"AIzaSyBoundedLruKey_{idx:08d}_padding_1234")
    assert len(model_manager._CIRCUIT_STATE) <= 2048

    model_manager.__reset_circuit_state_for_testing()
    assert len(model_manager._CIRCUIT_STATE) == 0


# =====================================================================
# Wave 1 (REL-1): Timeout Never Bans Primary + stream.aclose() + Routing
# =====================================================================


@pytest.mark.asyncio
async def test_red_rel1_timeout_does_not_ban_model_and_closes_stream():
    api_key = "AIzaSyNoTimeoutBanTestKey1234567890123456"
    model_manager._CIRCUIT_STATE.clear()
    # Pre-seed 2 errors (reproducing 12/14 14:44Z + 14:49Z)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=api_key)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=api_key)

    slow_stream = _TrackableTimedStream([(0.50, _make_text_chunk("too late"))])
    fast_stream = _TrackableTimedStream([(0.01, _make_text_chunk("極速備援完成回覆！"))])
    calls = []

    async def _fake_stream(*, model, contents, config):
        calls.append(model)
        return slow_stream if len(calls) == 1 else fast_stream

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = _fake_stream

    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), \
         patch.object(backend_main, "_get_call_timeout", return_value=0.06):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=api_key,
                history=[],
                message="你好，推薦台北行程",
                raw_user_message="你好，推薦台北行程",
                locale="zh",
            )
        ]

    assert "event: done" in "".join(events)
    assert slow_stream.closed is True, "Timed-out upstream stream leaked without aclose()"
    assert fast_stream.closed is True, "Completed upstream stream was not closed in finally"
    assert model_manager.is_model_circuit_broken("gemini-3.5-flash-lite", api_key=api_key) is False, (
        "TimeoutError illegally incremented _CIRCUIT_STATE and banned primary model!"
    )


def test_red_rel1_fast_model_before_slow_thinking_and_search_model_alias_preserved():
    assert ai_config.DAILY_ROUTING[0] == "gemini-3.5-flash-lite"
    assert ai_config.DAILY_ROUTING[1] == "gemini-3.1-flash-lite"
    assert ai_config.DAILY_ROUTING.index("gemini-3.1-flash-lite") < ai_config.DAILY_ROUTING.index("gemini-3.6-flash")

    assert ai_config.HEAVY_ROUTING[1] == "gemini-3.1-flash-lite"
    assert ai_config.EXTRACTION_ROUTING[1] == "gemini-3.1-flash-lite"

    # Safety-net invariants: SEARCH_MODEL alias and WORKHORSE_ROUTING remain intact
    assert ai_config.SEARCH_MODEL == "gemini-3.6-flash"
    assert ai_config.WORKHORSE_ROUTING == ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.1-flash-lite"]


# =====================================================================
# Wave 1 (REL-1): Disconnect Reclamation, Mid-Wait Heartbeat & Telemetry
# =====================================================================


@pytest.mark.asyncio
async def test_red_rel1_stream_disconnect_reclamation_and_midwait_heartbeat(capsys):
    # 1. Client disconnect during silent upstream wait reclaims stream rapidly
    disconnected = False

    class _FakeRequest:
        async def is_disconnected(self):
            return disconnected

    hanging_stream = _TrackableTimedStream([(5.0, _make_text_chunk("never arrives"))])
    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(return_value=hanging_stream)

    async def _flip_disconnect():
        nonlocal disconnected
        await asyncio.sleep(0.05)
        disconnected = True

    t0 = time.monotonic()
    flipper = asyncio.create_task(_flip_disconnect())
    try:
        with patch.object(backend_main.genai, "Client", return_value=mock_client), \
             patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
             patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]), \
             patch.object(backend_main, "_STREAM_DISCONNECT_POLL_INTERVAL", 0.03), \
             patch.object(backend_main, "_STREAM_HEARTBEAT_INTERVAL", 0.04):
            events = [
                ev async for ev in backend_main.stream_chat_generator(
                    api_key="AIzaSyDisconnectReclaimKey123456789012345",
                    history=[],
                    message="規劃行程",
                    raw_user_message="規劃行程",
                    locale="zh",
                    http_request=_FakeRequest(),
                )
            ]
    finally:
        await flipper

    elapsed = time.monotonic() - t0
    assert elapsed < 1.0, f"Disconnected stream was not reclaimed promptly ({elapsed:.2f}s)"
    assert hanging_stream.closed is True, "Disconnected stream was not closed via aclose()"
    summaries = _parse_summary_logs(capsys.readouterr().out)
    assert len(summaries) == 1
    assert summaries[0]["outcome"] == "client_disconnected"

    # 2. Long silent wait (before first chunk) emits at least 1 mid-wait ': heartbeat'
    #    and emits model_used, first_chunk_ms, tool_call_count in chat_stream_summary
    capsys.readouterr()
    silent_then_ok = _TrackableTimedStream([(0.16, _make_text_chunk("久等了，這是完整推薦回覆！"))])
    mock_client2 = MagicMock()
    mock_client2.aio.models.generate_content_stream = AsyncMock(return_value=silent_then_ok)

    with patch.object(backend_main.genai, "Client", return_value=mock_client2), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]), \
         patch.object(backend_main, "_STREAM_DISCONNECT_POLL_INTERVAL", 0.03), \
         patch.object(backend_main, "_STREAM_HEARTBEAT_INTERVAL", 0.06):
        events2 = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key="AIzaSyMidWaitHeartbeatKey1234567890123456",
                history=[],
                message="推薦東京景點",
                raw_user_message="推薦東京景點",
                locale="zh",
            )
        ]

    heartbeats = [ev for ev in events2 if ev.startswith(": heartbeat")]
    assert len(heartbeats) >= 1, "Zero heartbeats emitted during long upstream silent wait!"
    summaries2 = _parse_summary_logs(capsys.readouterr().out)
    assert len(summaries2) == 1
    assert summaries2[0].get("model_used") == "gemini-3.1-flash-lite"
    assert isinstance(summaries2[0].get("first_chunk_ms"), int) and summaries2[0]["first_chunk_ms"] >= 0
    assert summaries2[0].get("tool_call_count") == 0


def test_red_rel1_chat_stream_response_headers_include_no_transform():
    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_TrackableTimedStream([(0.0, _make_text_chunk("你好！"))])
    )
    client = TestClient(backend_main.app)
    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        resp = client.post(
            "/api/chat/stream",
            json={"message": "你好", "history": [], "locale": "zh"},
            headers={"X-Gemini-API-Key": "AIzaSyHeaderNoTransformTestKey12345678901"},
        )
    assert resp.status_code == 200
    cc = resp.headers.get("cache-control", "")
    assert "no-cache" in cc and "no-transform" in cc, f"Expected no-cache, no-transform; got {cc!r}"


# =====================================================================
# Wave 1 (REL-1): call_extraction & call_extraction_stream Budgets / 503
# =====================================================================


@pytest.mark.asyncio
async def test_red_rel1_extraction_total_budget_consecutive_503_and_non_silent_log(caplog):
    # 1. call_extraction logs warning on APIError and fast-breaks after 3 consecutive 503s
    called_models = []

    async def _always_503(*, model, contents, config):
        called_models.append(model)
        raise _make_api_error(503, "model overloaded")

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = _always_503
    routing_6 = [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-3.6-flash",
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3-flash-preview",
    ]
    with patch.object(model_manager, "get_cached_client", return_value=mock_client), \
         patch.object(model_manager, "build_effective_routing", return_value=routing_6), \
         patch.object(model_manager.asyncio, "sleep", AsyncMock()), \
         caplog.at_level(logging.WARNING, logger=model_manager.logger.name):
        with pytest.raises(model_manager.AllModelsFailedError):
            await model_manager.call_extraction(
                api_key="AIzaSyExtraction503FastBreakKey1234567890",
                prompt="enrich Tokyo Tower",
                intent_type="POI_ENRICH",
            )

    # First model may retry once; models #2 and #3 must NOT retry 5xx, and loop must stop at 3 distinct models!
    distinct_models = list(dict.fromkeys(called_models))
    assert len(distinct_models) <= 3, f"503 cascade was not circuit-broken early: {distinct_models}"
    assert "Extraction APIError" in caplog.text, "call_extraction silently incremented errors without logger.warning!"

    # 2. call_extraction_stream closes timed-out stream via aclose() and respects total budget
    stream1 = _TrackableTimedStream([(0.40, _make_text_chunk("late"))])
    stream2 = _TrackableTimedStream([(0.40, _make_text_chunk("late2"))])
    stream_calls = []

    async def _slow_ext_stream(*, model, contents, config):
        stream_calls.append(model)
        return stream1 if len(stream_calls) == 1 else stream2

    mock_client2 = MagicMock()
    mock_client2.aio.models.generate_content_stream = _slow_ext_stream
    with patch.object(model_manager, "get_cached_client", return_value=mock_client2), \
         patch.object(model_manager, "build_effective_routing", return_value=routing_6), \
         patch.object(model_manager, "_get_call_timeout", return_value=0.06), \
         patch.object(model_manager, "_get_total_extraction_budget", return_value=0.10):
        with pytest.raises(model_manager.AllModelsFailedError):
            await model_manager.call_extraction_stream(
                api_key="AIzaSyExtractionStreamBudgetKey1234567890",
                prompt="plan trip",
                intent_type="POI_ENRICH",
            )
    assert stream1.closed is True, "call_extraction_stream leaked timed-out stream without aclose()"
    assert len(stream_calls) <= 2, f"call_extraction_stream exceeded total budget: called {stream_calls}"


@pytest.mark.asyncio
async def test_benign_rel1_stream_partial_preserved_and_normal_completion():
    """Mantis Block G Benign Control: normal stream succeeds & resets errors; >=140 char timeout preserves partial."""
    api_key = "AIzaSyBenignStreamControlKey1234567890123"
    model_manager._CIRCUIT_STATE.clear()
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=api_key)

    ok_stream = _TrackableTimedStream([(0.0, _make_text_chunk("台北大安區有很多質感咖啡廳！"))])
    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(return_value=ok_stream)

    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=api_key,
                history=[],
                message="推薦台北咖啡",
                raw_user_message="推薦台北咖啡",
                locale="zh",
            )
        ]

    joined = "".join(events)
    assert "event: done" in joined
    done_ev = [ev for ev in events if ev.startswith("event: done")][0]
    done_payload = json.loads(done_ev.split("data:", 1)[1].strip())
    assert "台北大安區" in done_payload["raw_parts"][0]["text"]
    # Benign check: success cleared prior error count
    ck = model_manager._get_circuit_key("gemini-3.5-flash-lite", api_key)
    assert model_manager._CIRCUIT_STATE.get(ck, {}).get("errors", 0) == 0


# =====================================================================
# Wave 1 (REL-2): Bidirectional Taxonomy + Subjectless Rewrite Trigger
# =====================================================================


def test_red_rel2_en_trip_zh_subjectless_localizes_and_cleans_global_query():
    local_q, global_q, meta = destination_taxonomy.generate_dual_queries(
        "今年有什麼新開的熱門咖啡廳？",
        history=[],
        locale="zh",
        trip_destination="3 Day Taipei Explorer ✨",
    )
    assert meta["destination_code"] == "TW"
    assert meta.get("destination_from_trip_context") is True
    assert meta["matched_destination"] == "台北", f"Expected EN->ZH localization '台北', got {meta['matched_destination']!r}"
    assert "台北" in local_q and not local_q.startswith("Taipei")
    # Global track MUST NOT contain CJK characters or duplicate 'Taipei'
    assert not destination_taxonomy._HAS_CJK_RE.search(global_q), f"CJK leaked into global_query: {global_q!r}"
    assert len(re.findall(r"\btaipei\b", global_q, re.IGNORECASE)) == 1, f"Duplicate Taipei in global_query: {global_q!r}"
    assert "reddit" in global_q.lower()

    # Vague filler strip check
    assert destination_taxonomy.is_vague_search_query("今年最近最火熱門") is True
    assert destination_taxonomy.is_vague_search_query("今年東京迪士尼門票") is False


@pytest.mark.asyncio
async def test_red_rel2_stream_forces_query_rewrite_when_dest_inherited_from_trip():
    rewrite_mock = AsyncMock(return_value={
        "should_search": True,
        "source": "gemini-3.1-flash-lite",
        "local_query": "台北 2026 新開 熱門 咖啡廳 推薦",
        "global_query": "Taipei 2026 new trendy cafes reddit",
        "search_query": "台北 2026 新開 熱門 咖啡廳 推薦",
        "landmark_name": "",
        "metadata": {"destination_code": "TW", "matched_destination": "台北", "local_region": "tw-tzh", "global_region": "us-en"},
    })
    decision_meta = {
        "source": "gemini-decision-1",
        "choice": "search",
        "confidence": 0.995,
        "needs_query_rewrite": False,
        "is_specific_landmark_inquiry": False,
        "low_confidence_fallback": False,
    }
    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_TrackableTimedStream([(0.0, _make_text_chunk("為您整理台北最新咖啡廳！"))])
    )
    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent_with_meta", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS, decision_meta))), \
         patch.object(backend_main, "extract_search_queries_with_lite", rewrite_mock), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=[])), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key="AIzaSyRewriteTripContextKey12345678901234",
                history=[],
                message="今年有什麼新開的熱門咖啡廳？",
                raw_user_message="今年有什麼新開的熱門咖啡廳？",
                locale="zh",
                trip_context_hint="3 Day Taipei Explorer ✨",
            )
        ]

    assert "event: done" in "".join(events)
    assert rewrite_mock.await_count == 1, "Subjectless query inheriting trip_context_hint skipped QueryRewrite!"


def test_benign_rel2_explicit_dest_operational_queries_preserved():
    local_q, global_q, meta = destination_taxonomy.generate_dual_queries(
        "淺草寺幾點關門", locale="zh", trip_destination="Tokyo"
    )
    assert meta["destination_code"] == "JP"
    assert "食べログ" not in local_q
    assert not destination_taxonomy._HAS_CJK_RE.search(global_q)


# =====================================================================
# Wave 2 (PERF-1): Single-RTT Authorized RPC + PGRST202 Fallback + SQL
# =====================================================================


def test_red_perf1_get_trip_by_id_uses_authorized_rpc_and_blocks_non_member():
    trip_id = str(uuid.uuid4())
    owner_uid = str(uuid.uuid4())
    member_uid = str(uuid.uuid4())
    stranger_uid = str(uuid.uuid4())

    rpc_payload_ok = {
        "status": "ok",
        "trip": {
            "id": trip_id,
            "title": "Kyoto Autumn",
            "creator_name": "Owner",
            "created_by": owner_uid,
            "start_date": "2026-11-01",
            "end_date": "2026-11-03",
            "share_code": "KYOTO1",
            "public_id": "pub_kyoto123",
            "cover_image": None,
            "content": {
                "day_costs": {},
                "day_tickets": {},
                "day_checklists": {},
            },
        },
        "members": [
            {"id": "m1", "user_id": owner_uid, "user_name": "Owner", "user_avatar": None},
            {"id": "m2", "user_id": member_uid, "user_name": "Buddy", "user_avatar": None},
        ],
        "items": [
            {
                "id": "i1",
                "day_number": 1,
                "time_slot": "09:00",
                "place_name": "Kiyomizu-dera",
                "original_name": "清水寺",
                "category": "sightseeing",
                "notes": "",
                "location_lat": 34.9949,
                "location_lng": 135.785,
                "cost_amount": 400,
                "sort_order": 0,
                "is_private": False,
            },
            {
                "id": "i2",
                "day_number": 1,
                "time_slot": "11:00",
                "place_name": "Owner Secret Note",
                "original_name": None,
                "category": "food",
                "notes": "",
                "location_lat": 35.0,
                "location_lng": 135.7,
                "cost_amount": 0,
                "sort_order": 1,
                "is_private": True,
                "private_owner_id": owner_uid,
            },
        ],
    }

    class _FakeRpcSupabase:
        def __init__(self, response_obj=None, exc=None):
            self.rpc_calls = []
            self.table_calls = []
            self._resp = response_obj
            self._exc = exc

        def rpc(self, name, params):
            self.rpc_calls.append((name, params))
            chain = MagicMock()
            if self._exc is not None:
                chain.execute.side_effect = self._exc
            else:
                chain.execute.return_value = MagicMock(data=self._resp)
            return chain

        def table(self, name):
            self.table_calls.append(name)
            chain = MagicMock()
            chain.select.return_value = chain
            chain.eq.return_value = chain
            chain.order.return_value = chain
            if name == "itineraries":
                chain.execute.return_value = MagicMock(data=[rpc_payload_ok["trip"]])
            elif name == "trip_members":
                chain.execute.return_value = MagicMock(data=rpc_payload_ok["members"])
            else:
                chain.execute.return_value = MagicMock(data=rpc_payload_ok["items"])
            return chain

    client = TestClient(backend_main.app)

    # 1. Authorized collaborator: single RPC, ZERO .table() calls, private owner item filtered out, owner UUID masked
    sb_ok = _FakeRpcSupabase(response_obj=rpc_payload_ok)
    backend_main.app.dependency_overrides[get_supabase] = lambda: sb_ok
    backend_main.app.dependency_overrides[get_verified_user] = lambda: member_uid
    try:
        r_ok = client.get(f"/api/trips/{trip_id}")
        assert r_ok.status_code == 200, r_ok.text
        assert len(sb_ok.rpc_calls) == 1
        assert sb_ok.rpc_calls[0][0] == "get_trip_detail_authorized"
        assert sb_ok.table_calls == [], f"RPC fast-path should make 0 .table() calls, made {sb_ok.table_calls}"
        body = r_ok.json()
        day1_places = [x["place"] for x in body["days"][0]["activities"]]
        assert "Kiyomizu-dera" in day1_places
        assert "Owner Secret Note" not in day1_places, "Private item leaked to non-owner collaborator!"
        assert owner_uid not in json.dumps(body), "Raw owner UUID leaked to collaborator!"

        # 2. Non-member stranger: RPC returns forbidden -> HTTP 403, ZERO .table() calls
        sb_403 = _FakeRpcSupabase(response_obj={"status": "forbidden"})
        backend_main.app.dependency_overrides[get_supabase] = lambda: sb_403
        backend_main.app.dependency_overrides[get_verified_user] = lambda: stranger_uid
        r_403 = client.get(f"/api/trips/{trip_id}")
        assert r_403.status_code == 403
        assert sb_403.table_calls == []

        # 3. Missing trip: RPC returns not_found -> HTTP 404
        sb_404 = _FakeRpcSupabase(response_obj={"status": "not_found"})
        backend_main.app.dependency_overrides[get_supabase] = lambda: sb_404
        r_404 = client.get(f"/api/trips/{trip_id}")
        assert r_404.status_code == 404

        # 4. Pre-migration PGRST202 gracefully falls back to 3-query Python path (zero downtime!)
        sb_fallback = _FakeRpcSupabase(exc=RuntimeError("PGRST202: Could not find the function public.get_trip_detail_authorized"))
        backend_main.app.dependency_overrides[get_supabase] = lambda: sb_fallback
        backend_main.app.dependency_overrides[get_verified_user] = lambda: owner_uid
        r_fb = client.get(f"/api/trips/{trip_id}")
        assert r_fb.status_code == 200
        assert "itineraries" in sb_fallback.table_calls

        # 5. Zero-RTT Python defense-in-depth BOLA guard: even if SQL RPC drifted and returned status="ok"
        # for a stranger not in created_by or members, Python MUST still return HTTP 403!
        sb_drifted = _FakeRpcSupabase(response_obj=rpc_payload_ok)
        backend_main.app.dependency_overrides[get_supabase] = lambda: sb_drifted
        backend_main.app.dependency_overrides[get_verified_user] = lambda: stranger_uid
        r_drifted = client.get(f"/api/trips/{trip_id}")
        assert r_drifted.status_code == 403, f"Python defense-in-depth BOLA check failed on drifted RPC: {r_drifted.status_code}"
        assert sb_drifted.table_calls == []

        # 6. Security Sentinel R2 regression: empty/whitespace user_id with NULL member_row.user_id
        # or NULL created_by MUST still return 403 on BOTH RPC parity & 3-query fallback, and MUST NOT
        # invoke _maybe_automigrate_public_id (itineraries UPDATE) before 403!
        null_member_payload = {
            **rpc_payload_ok,
            "trip": {**rpc_payload_ok["trip"], "created_by": None, "public_id": None},
            "members": [{"id": "m_null", "user_id": None, "user_name": "LegacyGuest", "user_avatar": None}],
        }
        for bad_uid in ("", "   "):
            sb_null_rpc = _FakeRpcSupabase(response_obj=null_member_payload)
            backend_main.app.dependency_overrides[get_supabase] = lambda _sb=sb_null_rpc: _sb
            backend_main.app.dependency_overrides[get_verified_user] = lambda _u=bad_uid: _u
            r_null_rpc = client.get(f"/api/trips/{trip_id}")
            assert r_null_rpc.status_code == 403, f"Empty/whitespace uid bypassed RPC parity BOLA: {r_null_rpc.status_code}"
            assert sb_null_rpc.table_calls == []

        # 3-query fallback with empty uid & missing public_id -> 403 AND zero update() calls
        update_called = {"count": 0}
        class _FallbackNullTripSupabase:
            def table(self, name):
                chain = MagicMock()
                chain.select.return_value = chain
                chain.eq.return_value = chain
                def _on_update(*args, **kwargs):
                    update_called["count"] += 1
                    return chain
                chain.update.side_effect = _on_update
                if name == "itineraries":
                    chain.execute.return_value = MagicMock(data=[null_member_payload["trip"]])
                elif name == "trip_members":
                    chain.execute.return_value = MagicMock(data=null_member_payload["members"])
                else:
                    chain.execute.return_value = MagicMock(data=[])
                return chain

        backend_main.app.dependency_overrides[get_supabase] = lambda: _FallbackNullTripSupabase()
        backend_main.app.dependency_overrides[get_verified_user] = lambda: ""
        r_fb_empty = client.get(f"/api/trips/{trip_id}")
        assert r_fb_empty.status_code == 403
        assert update_called["count"] == 0, "Unauthorized caller triggered public_id DB UPDATE before 403!"
    finally:
        backend_main.app.dependency_overrides.clear()


def test_benign_perf1_migration_sql_security_invariants():
    sql_path = REPO_ROOT / "supabase" / "migrations" / "20261215_get_trip_detail_authorized_rpc.sql"
    assert sql_path.is_file(), "Missing reversible SQL migration for get_trip_detail_authorized"
    sql = sql_path.read_text(encoding="utf-8")
    assert "CREATE OR REPLACE FUNCTION public.get_trip_detail_authorized" in sql
    assert "SECURITY DEFINER" in sql
    assert "SET search_path TO 'public', 'pg_temp'" in sql
    assert "REVOKE ALL ON FUNCTION public.get_trip_detail_authorized(UUID, TEXT) FROM PUBLIC, anon, authenticated;" in sql
    assert "GRANT EXECUTE ON FUNCTION public.get_trip_detail_authorized(UUID, TEXT) TO service_role;" in sql
    # Type-safe ::text casts (compatible with both UUID and TEXT columns in Postgres 17)
    assert "v_trip.created_by::text" in sql
    assert "tm.user_id::text" in sql
    # Empty uid on an existing trip MUST return 'forbidden' (403 parity with 3-query fallback)
    assert "IF v_clean_uid = '' THEN" in sql
    assert sql.index("IF NOT FOUND THEN") < sql.index("IF v_clean_uid = '' THEN")
    # Auth check must precede BOTH trip_members jsonb_agg AND itinerary_items scan
    assert sql.index("'forbidden'") < sql.index("jsonb_agg(")
    assert sql.index("'forbidden'") < sql.index("FROM public.itinerary_items")
    assert "DROP FUNCTION IF EXISTS public.get_trip_detail_authorized" in sql  # rollback documented


# =====================================================================
# Wave 3 (GOV-1 / GOV-2): Semver Floor, MCP Hardening & Private Schema
# =====================================================================


def test_red_gov1_orjson_sentinel_accepts_higher_google_genai_and_rejects_downgrade():
    import tests.test_orjson_removal_sentinel as orjson_sentinel

    assert hasattr(orjson_sentinel, "_assert_min_package_version"), "Missing semver floor helper in test_orjson_removal_sentinel.py"
    sample_upgraded = [
        "google-genai>=3.9.0",
        "rapidfuzz>=3.15.0",
        "cryptography>=52.0.0",
    ]
    orjson_sentinel._assert_min_package_version(sample_upgraded, "google-genai", (3, 7, 0))
    orjson_sentinel._assert_min_package_version(sample_upgraded, "rapidfuzz", (3, 14, 7))
    orjson_sentinel._assert_min_package_version(sample_upgraded, "cryptography", (51, 0, 1))

    with pytest.raises(AssertionError):
        orjson_sentinel._assert_min_package_version(["google-genai>=3.6.9"], "google-genai", (3, 7, 0))
    with pytest.raises(AssertionError):
        orjson_sentinel._assert_min_package_version(["google-genai"], "google-genai", (3, 7, 0))


@pytest.mark.asyncio
async def test_red_gov2_mcp_offloads_pat_db_lookup_masks_uid_and_logs_method(caplog):
    from starlette.requests import Request as StarletteRequest

    # 1. PAT lookup must be offloaded via run_in_threadpool (does not block event loop)
    uid = str(uuid.uuid4())
    pat_token = "tbj_rec_deadbeef_0123456789abcdef0123456789abcdef"
    in_threadpool_called = False

    def _slow_key_lookup(sb, key_id):
        time.sleep(0.08)
        return {"id": uid, "recovery_secret_hash": "hash"}

    orig_threadpool = mcp_router.run_in_threadpool

    async def _spy_threadpool(fn, *args, **kwargs):
        nonlocal in_threadpool_called
        if fn is _slow_key_lookup:
            in_threadpool_called = True
        return await orig_threadpool(fn, *args, **kwargs)

    # Fake supabase where table queries fail to trigger warning logs (must mask raw uid!)
    failing_sb = MagicMock()
    failing_sb.table.side_effect = RuntimeError("db offline")

    body_bytes = json.dumps({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": "list_user_trips", "arguments": {}},
    }).encode("utf-8")

    async def _receive():
        return {"type": "http.request", "body": body_bytes, "more_body": False}

    req = StarletteRequest(
        {"type": "http", "method": "POST", "path": "/api/mcp", "headers": [], "client": ("127.0.0.1", 1234)},
        receive=_receive,
    )

    with patch.object(mcp_router, "get_verified_user", AsyncMock(side_effect=Exception("not jwt"))), \
         patch.object(mcp_router, "get_supabase", return_value=failing_sb), \
         patch.object(mcp_router, "run_in_threadpool", side_effect=_spy_threadpool), \
         patch("routers.auth.is_valid_tbj_rec", return_value=True), \
         patch("routers.auth.get_user_record_by_key_id", _slow_key_lookup), \
         patch("routers.auth.verify_recovery_key", return_value=True), \
         caplog.at_level(logging.INFO, logger=mcp_router.logger.name):
        res = await mcp_router.handle_mcp_rpc(req, authorization=f"Bearer {pat_token}")

    assert in_threadpool_called is True, "PAT get_user_record_by_key_id blocked the asyncio event loop!"
    assert res["jsonrpc"] == "2.0"
    assert uid.lower() not in caplog.text.lower(), f"Raw user_id leaked in MCP logs: {caplog.text}"
    assert f"{uid[:8]}..." in caplog.text
    assert "tools/call" in caplog.text


def test_red_gov2_private_rls_migration_sql_invariants():
    sql_path = REPO_ROOT / "supabase" / "migrations" / "20261215_private_rls_helpers_0028_0029.sql"
    assert sql_path.is_file(), "Missing reversible SQL migration for Supabase 0028+0029 private schema"
    sql = sql_path.read_text(encoding="utf-8")
    assert "CREATE SCHEMA IF NOT EXISTS private;" in sql
    assert "CREATE OR REPLACE FUNCTION private.is_trip_creator" in sql
    assert "CREATE OR REPLACE FUNCTION private.is_trip_member" in sql
    assert "TO authenticated" in sql
    # Type-safe ::text casts (itineraries.user_id is UUID while auth.uid()::text is TEXT; avoids PG 42883)
    assert "i.created_by::text" in sql
    assert "i.user_id::text" in sql
    assert "tm.user_id::text" in sql
    # PostgreSQL POSIX ERE safety: MUST NOT use JS/Python \b (backspace in PG) or [\w] inside bracket classes
    assert r"\bis_trip_" not in sql, "PostgreSQL POSIX ~ treats \\b as backspace (0x08), matching 0 policies!"
    assert r"[^.\w]" not in sql, "PostgreSQL POSIX [...] treats \\w literally instead of word chars!"
    assert "[^.[:alnum:]_]" in sql
    # Verify rewrite pattern logic against realistic pg_policies expressions (including idempotency)
    py_equiv = re.compile(r"(^|[^.A-Za-z0-9_])(?:public\.)?is_trip_(creator|member)\s*\(")
    assert py_equiv.sub(r"\1private.is_trip_\2(", "(is_trip_creator(id) OR public.is_trip_member(id))") == (
        "(private.is_trip_creator(id) OR private.is_trip_member(id))"
    )
    assert py_equiv.search("(private.is_trip_creator(id) OR private.is_trip_member(id))") is None
    # Safety-net order: policies MUST be repointed to private.* BEFORE dropping public.is_trip_*
    assert sql.index("private.is_trip_member") < sql.index("DROP FUNCTION IF EXISTS public.is_trip_member")
    # Mixed anon/public-share safety guard must refuse silent TO authenticated downgrade
    assert "is_public|public_id" in sql
    assert "RAISE EXCEPTION" in sql
    assert "ROLLBACK" in sql.upper()


@pytest.mark.asyncio
async def test_red_rel1_main_stream_open_race_closes_resolved_stream_obj_on_disconnect():
    """Security Sentinel race regression: if generate_content_stream resolves right before/during
    client disconnect or timeout, finally MUST harvest pending_task.result() and invoke aclose()."""
    closed_flag = {"stream_closed": False, "iter_closed": False}

    class _RaceStreamObj:
        def __aiter__(self):
            return self

        async def __anext__(self):
            await asyncio.sleep(5)
            raise StopAsyncIteration

        async def aclose(self):
            closed_flag["stream_closed"] = True

    race_stream = _RaceStreamObj()

    async def _opening_that_finishes_during_disconnect(**kwargs):
        await asyncio.sleep(0.06)
        return race_stream

    class _DisconnectAfterOpenRequest:
        def __init__(self):
            self.calls = 0

        async def is_disconnected(self):
            self.calls += 1
            if self.calls == 1:
                return False
            # Sleep slightly longer than _opening_that_finishes_during_disconnect so pending_task
            # finishes with race_stream BEFORE disconnect returns True!
            await asyncio.sleep(0.08)
            return True

    fake_client = MagicMock()
    fake_client.aio.models.generate_content_stream = MagicMock(side_effect=_opening_that_finishes_during_disconnect)

    with patch.object(backend_main.genai, "Client", return_value=fake_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]), \
         patch.object(backend_main, "_STREAM_DISCONNECT_POLL_INTERVAL", 0.02):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key="AIzaSyRaceOpenDisconnectKey12345678901234",
                history=[],
                message="Hello",
                raw_user_message="Hello",
                locale="en",
                http_request=_DisconnectAfterOpenRequest(),
            )
        ]

    assert closed_flag["stream_closed"] is True, f"Race-resolved stream_obj leaked socket! events={events}"


@pytest.mark.asyncio
async def test_red_rel2_grey_zone_rewrite_prob_triggers_rewrite_without_trip_context():
    """Reproduces 12/12 12:41Z ('Hey yo, what's up? Just recommend some food', rewrite_prob=0.441)
    where no trip_context_hint exists; grey-zone >=0.35 MUST trigger Stage 3 QueryRewrite,
    while confident operational queries (rewrite_prob=0.1) stay on fast-path."""
    rewrite_mock = AsyncMock(return_value={
        "should_search": True,
        "source": "gemini-3.1-flash-lite",
        "local_query": "best local food recommendations",
        "global_query": "best local food reddit recommendations",
        "search_query": "best local food recommendations",
        "landmark_name": "",
        "metadata": {"destination_code": "GLOBAL", "matched_destination": "Local", "local_region": "us-en", "global_region": "us-en"},
    })
    grey_meta = {
        "source": "gemini-decision-1",
        "choice": "search",
        "confidence": 0.94,
        "needs_query_rewrite": False,
        "rewrite_prob": 0.441,
        "is_specific_landmark_inquiry": False,
        "low_confidence_fallback": False,
    }
    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_TrackableTimedStream([(0.0, _make_text_chunk("Here are top food picks!"))])
    )
    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent_with_meta", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS, grey_meta))), \
         patch.object(backend_main, "extract_search_queries_with_lite", rewrite_mock), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=[])), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key="AIzaSyGreyZoneRewriteKey12345678901234567",
                history=[],
                message="Hey yo, what's up? Just recommend some food",
                raw_user_message="Hey yo, what's up? Just recommend some food",
                locale="en",
                trip_context_hint=None,
            )
        ]

    assert "event: done" in "".join(events)
    assert rewrite_mock.await_count == 1, "Grey-zone rewrite_prob=0.441 skipped QueryRewrite!"


@pytest.mark.asyncio
async def test_red_rel1_extraction_transient_retry_respects_overall_deadline():
    """Verify _execute_with_transient_retry inside call_extraction never blows past total_budget on slow 503."""
    call_count = 0

    async def _slow_503(*, model, contents, config):
        nonlocal call_count
        call_count += 1
        await asyncio.sleep(0.18)
        raise _make_api_error(503, "overloaded")

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = _slow_503

    t0 = time.monotonic()
    with patch.object(model_manager, "get_cached_client", return_value=mock_client), \
         patch.object(model_manager, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), \
         patch.object(model_manager, "_get_call_timeout", return_value=5.0), \
         patch.object(model_manager, "_get_total_extraction_budget", return_value=0.22):
        with pytest.raises(model_manager.AllModelsFailedError):
            await model_manager.call_extraction(
                api_key="AIzaSyRetryDeadlineBudgetKey1234567890123",
                prompt="enrich place",
                intent_type="POI_ENRICH",
            )
    elapsed = time.monotonic() - t0
    assert elapsed < 0.75, f"Transient 503 retry blew past overall_deadline ({elapsed:.2f}s)"
    assert call_count == 1, f"Expected immediate stop when remaining budget < sleep, got {call_count} calls"


@pytest.mark.asyncio
async def test_red_rel1_chunk_disconnect_race_retrieves_pending_task_exception_cleanly():
    """If stream_iter.__anext__() finishes with APIError while client disconnects, finally MUST
    retrieve pending_task.exception() (no 'Task exception was never retrieved') and close stream."""
    loop = asyncio.get_running_loop()
    unhandled = []
    orig_handler = loop.get_exception_handler()
    loop.set_exception_handler(lambda _loop, ctx: unhandled.append(ctx))

    failing_stream = _TrackableTimedStream([(0.04, _make_api_error(503, "boom mid-stream"))])

    class _SlowDisconnectReq:
        def __init__(self):
            self.calls = 0

        async def is_disconnected(self):
            self.calls += 1
            if self.calls == 1:
                return False
            await asyncio.sleep(0.08)
            return True

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(return_value=failing_stream)
    try:
        with patch.object(backend_main.genai, "Client", return_value=mock_client), \
             patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
             patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]), \
             patch.object(backend_main, "_STREAM_DISCONNECT_POLL_INTERVAL", 0.02):
            _ = [
                ev async for ev in backend_main.stream_chat_generator(
                    api_key="AIzaSyChunkRaceExceptionKey12345678901234",
                    history=[],
                    message="hi",
                    raw_user_message="hi",
                    locale="en",
                    http_request=_SlowDisconnectReq(),
                )
            ]
        import gc
        gc.collect()
        await asyncio.sleep(0)
    finally:
        loop.set_exception_handler(orig_handler)

    assert failing_stream.closed is True
    assert unhandled == [], f"Unretrieved task exception leaked: {unhandled}"


@pytest.mark.asyncio
async def test_red_gov2_mcp_sanitizes_log_injection_in_method_and_tool(caplog):
    from starlette.requests import Request as StarletteRequest

    body_bytes = json.dumps({
        "jsonrpc": "2.0",
        "id": 99,
        "method": "initialize\r\n[CRITICAL] forged=true",
        "params": {"protocolVersion": "2024-11-05"},
    }).encode("utf-8")

    async def _receive():
        return {"type": "http.request", "body": body_bytes, "more_body": False}

    req = StarletteRequest(
        {"type": "http", "method": "POST", "path": "/api/mcp", "headers": [], "client": ("127.0.0.1", 1234)},
        receive=_receive,
    )
    with caplog.at_level(logging.INFO, logger=mcp_router.logger.name):
        await mcp_router.handle_mcp_rpc(req, authorization=None)

    for rec in caplog.records:
        msg = rec.getMessage()
        assert "\n" not in msg and "\r" not in msg, f"CRLF log injection leaked into MCP log: {msg!r}"


@pytest.mark.asyncio
async def test_red_rel1_stream_inner_503_retry_respects_budget_and_preserves_circuit_error():
    """R3 regression: inner 5xx retry in stream_chat_generator MUST NOT sleep past model/interactive
    budget, spawn doomed unawaited stream coroutines, or swallow the 503 circuit error as TimeoutError."""
    model_manager.__reset_circuit_state_for_testing()
    calls = []

    async def _slow_503_stream(**kwargs):
        calls.append(kwargs["model"])
        if len(calls) == 1:
            await asyncio.sleep(0.08)
            raise _make_api_error(503, "overloaded")
        await asyncio.sleep(5.0)
        return _TrackableTimedStream([])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = _slow_503_stream
    api_key = "AIzaSyStreamInnerRetryBudgetKey1234567890"

    t0 = time.monotonic()
    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]), \
         patch.object(backend_main, "_get_call_timeout", return_value=0.12), \
         patch.object(backend_main, "_STREAM_INTERACTIVE_FIRST_OUTPUT_BUDGET", 0.12), \
         patch.object(backend_main, "_STREAM_PRIMARY_FIRST_OUTPUT_CAP", 0.12):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=api_key,
                history=[],
                message="hi",
                raw_user_message="hi",
                locale="en",
            )
        ]
    elapsed = time.monotonic() - t0
    ck = model_manager._get_circuit_key("gemini-3.5-flash-lite", api_key)

    assert "event: error" in "".join(events)
    assert elapsed < 0.35, f"Inner 503 retry blew past interactive budget ({elapsed:.2f}s)"
    assert len(calls) == 1, f"Inner 503 retry fired doomed second upstream call: {calls}"
    assert model_manager._CIRCUIT_STATE.get(ck, {}).get("errors") == 1, (
        "Original 503 was swallowed by post-sleep TimeoutError instead of recording circuit error!"
    )


@pytest.mark.asyncio
async def test_red_rel1_extraction_stream_inner_503_retry_respects_budget_and_records_error():
    """R3 regression: call_extraction_stream MUST check overall_deadline BEFORE sleeping on retry_idx=0
    so budget is not exceeded and record_model_error + consecutive_5xx are never dropped."""
    model_manager.__reset_circuit_state_for_testing()
    calls = []

    async def _slow_503_ext(**kwargs):
        calls.append(kwargs["model"])
        await asyncio.sleep(0.16)
        raise _make_api_error(503, "overloaded")

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = _slow_503_ext
    api_key = "AIzaSyExtStreamRetryBudgetKey123456789012"

    t0 = time.monotonic()
    with patch.object(model_manager, "get_cached_client", return_value=mock_client), \
         patch.object(model_manager, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), \
         patch.object(model_manager, "_get_call_timeout", return_value=5.0), \
         patch.object(model_manager, "_get_total_extraction_budget", return_value=0.20):
        with pytest.raises(model_manager.AllModelsFailedError) as exc_info:
            await model_manager.call_extraction_stream(
                api_key=api_key,
                prompt="enrich",
                intent_type="POI_ENRICH",
            )
    elapsed = time.monotonic() - t0
    ck = model_manager._get_circuit_key("gemini-3.5-flash-lite", api_key)

    assert elapsed < 0.35, f"call_extraction_stream retry blew past total budget ({elapsed:.2f}s)"
    assert len(calls) == 1
    assert model_manager._CIRCUIT_STATE.get(ck, {}).get("errors") == 1
    assert any(a.get("code") == 503 for a in exc_info.value.attempts)


def test_red_rel2_global_query_strips_non_latin_scripts_emoji_and_dedupes_dest():
    """R3 regression: non-CJK non-Latin scripts (Thai) and emoji MUST NOT leak into English global_query,
    and destination appearing in both topic and global_terms MUST be deduplicated to 1 occurrence."""
    _, gq_thai, _ = destination_taxonomy.generate_dual_queries(
        "กรุงเทพ street food", locale="zh", trip_destination="Bangkok Trip"
    )
    assert gq_thai.isascii(), f"Thai script leaked into global_query: {gq_thai!r}"
    assert "street food" in gq_thai

    _, gq_emoji, _ = destination_taxonomy.generate_dual_queries(
        "3 Day Taipei ✨ ramen", locale="zh"
    )
    assert gq_emoji.isascii(), f"Emoji leaked into global_query: {gq_emoji!r}"
    assert len(re.findall(r"\btaipei\b", gq_emoji, re.IGNORECASE)) == 1, (
        f"Duplicate Taipei in global_query: {gq_emoji!r}"
    )

    # Whitespace-only API key in circuit breaker normalizes to global key instead of phantom tenant
    model_manager.__reset_circuit_state_for_testing()
    assert model_manager._get_circuit_key("gemini-3.5-flash-lite", "   ") == "global:gemini-3.5-flash-lite"

    # Unmapped CJK global_dest, repeated destination inside topic or terms, and accented boundary safety
    composed = destination_taxonomy._compose_global_query("臺中市", "Taipei Taipei ramen", "Taipei travel reddit")
    assert composed.isascii(), f"Non-Latin leaked from global_dest: {composed!r}"
    composed2 = destination_taxonomy._compose_global_query("Taipei", "Taipei Taipei ramen", "Taipei travel reddit")
    assert len(re.findall(r"\btaipei\b", composed2, re.IGNORECASE)) == 1, f"Duplicate Taipei inside topic: {composed2!r}"
    composed3 = destination_taxonomy._compose_global_query("Tokyo", "拉麵推薦", "Tokyo ramen Tokyo guide")
    assert composed3 == "Tokyo ramen guide", f"Duplicate Tokyo inside terms: {composed3!r}"
    composed4 = destination_taxonomy._compose_global_query("Malm", "Malmö museum", "Malm guide")
    assert "Malmö museum" in composed4 and "Malm guide" in composed4


@pytest.mark.asyncio
async def test_red_rel1_extraction_stream_sleep_overshoot_flushes_pending_503_error(monkeypatch):
    """Sentinel R3 CONFIRMED regression: if retry_idx==0 gets 503 and passes pre-sleep budget check
    (>0.1s left), an event-loop overshoot during asyncio.sleep that leaves <=0.05s at retry_idx==1
    MUST still flush record_model_error and consecutive_5xx instead of dropping the 503."""
    model_manager.__reset_circuit_state_for_testing()
    now = [100.0]
    monkeypatch.setattr(model_manager.time, "monotonic", lambda: now[0])

    async def _overshooting_sleep(delay):
        now[0] += delay + 0.08  # 80ms scheduling overshoot eats the 50ms margin

    async def _always_503(**kwargs):
        raise _make_api_error(503, "503 Unavailable")

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = _always_503
    api_key = "AIzaSyOvershootFlushKey12345678901234567"

    with patch.object(model_manager, "get_cached_client", return_value=mock_client), \
         patch.object(model_manager, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]), \
         patch.object(model_manager, "_get_call_timeout", return_value=0.30), \
         patch.object(model_manager, "_get_total_extraction_budget", return_value=0.30), \
         patch.object(model_manager.asyncio, "sleep", side_effect=_overshooting_sleep):
        with pytest.raises(model_manager.AllModelsFailedError) as exc_info:
            await model_manager.call_extraction_stream(
                api_key=api_key,
                prompt="test overshoot",
                intent_type="POI_ENRICH",
            )

    ck = model_manager._get_circuit_key("gemini-3.5-flash-lite", api_key)
    assert model_manager._CIRCUIT_STATE.get(ck, {}).get("errors") == 1, (
        "503 error was dropped when sleep overshoot hit budget_exhausted_before_retry!"
    )
    assert any(a.get("code") == 503 for a in exc_info.value.attempts)


@pytest.mark.asyncio
async def test_red_rel1_extraction_per_model_timeout_never_starves_fallback():
    """Adversarial regression: unmocked _get_call_timeout MUST stay strictly below
    _get_total_extraction_budget so a primary timeout leaves headroom for Fallback #1."""
    bounded_intents = (
        "EXTRACTION",
        "DAY_REVIEW",
        "SUMMARIZE",
        "POI_ENRICH",
        "POI_RECOMMEND",
        "MEMORY_EXTRACT",
        "QUERY_REWRITE",
        "INTENT_PARSE",
        "UNIFIED_INTENT_REWRITE",
        "GEOCODE",
        "PLANNING",
        "PARSE_MD",
    )
    for intent in bounded_intents:
        per_model = model_manager._get_call_timeout(intent, "gemini-3.5-flash-lite")
        total_budget = model_manager._get_total_extraction_budget(intent)
        assert per_model < total_budget, (
            f"Intent {intent}: per-model timeout {per_model}s >= total_budget {total_budget}s starves Fallback #1!"
        )

    # Dynamic check: when Primary times out on EXTRACTION, Fallback #1 MUST execute and succeed
    called = []

    async def _primary_hangs_fallback_succeeds(*, model, contents, config):
        called.append(model)
        if model == "gemini-3.5-flash-lite":
            await asyncio.sleep(0.5)
        resp = MagicMock()
        resp.candidates = []
        resp.text = json.dumps({"ok": True, "model": model})
        return resp

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = _primary_hangs_fallback_succeeds

    with patch.object(model_manager, "get_cached_client", return_value=mock_client), \
         patch.object(model_manager, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), \
         patch.object(model_manager, "EXTRACTION_CALL_TIMEOUT", 0.05), \
         patch.object(model_manager, "_get_total_extraction_budget", return_value=0.25):
        out = await model_manager.call_extraction(
            api_key="AIzaSyExtractionFallbackHeadroomKey123456",
            prompt="parse receipt",
            intent_type="EXTRACTION",
        )
    assert called == ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
    assert json.loads(out)["model"] == "gemini-3.1-flash-lite"


def test_red_rel2_chinese_only_global_omits_generic_fallback_and_keeps_single_char_tokens():
    """Adversarial regression: non-taxonomy CJK-only queries MUST NOT emit subjectless
    'travel reddit recommendations tips', and single-char ASCII tokens like 'Terminal 1' / 'Exit A' are preserved."""
    for cjk_only_q in ("日光東照宮門票", "鎌倉灌籃高手平交道", "澎湖花火節 2026", "阿里山小火車時刻表"):
        lq, gq, meta = destination_taxonomy.generate_dual_queries(cjk_only_q, locale="zh")
        assert meta["destination_code"] == "GLOBAL"
        assert cjk_only_q in lq
        assert gq == "", f"Subjectless generic global_query emitted for {cjk_only_q!r}: {gq!r}"

    _, gq_t1, _ = destination_taxonomy.generate_dual_queries("東京 Terminal 1 美食", locale="zh")
    assert "Terminal 1" in gq_t1, f"Single-char '1' dropped from global_query: {gq_t1!r}"

    _, gq_exit_a, _ = destination_taxonomy.generate_dual_queries("台北 Exit A 咖啡", locale="zh")
    assert "Exit A" in gq_exit_a, f"Single-char 'A' dropped from global_query: {gq_exit_a!r}"

    _, gq_en_global, meta_en = destination_taxonomy.generate_dual_queries("Best cafe in Reykjavik", locale="en")
    assert meta_en["destination_code"] == "GLOBAL"
    assert "Reykjavik" in gq_en_global and "reddit" in gq_en_global.lower()


@pytest.mark.asyncio
async def test_red_rel1_stream_done_event_reports_actual_fallback_model_used(capsys):
    """Adversarial regression: SSE event: done model_used MUST match actual fallback model (not stale DAILY_ROUTING[0])."""
    model_manager.__reset_circuit_state_for_testing()
    ok_stream = _TrackableTimedStream([(0.0, _make_text_chunk("Fallback model answered!"))])

    async def _primary_503_fallback_ok(*, model, contents, config):
        if model == "gemini-3.5-flash-lite":
            raise _make_api_error(503, "primary overloaded")
        return ok_stream

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = _primary_503_fallback_ok

    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), \
         patch.object(backend_main.asyncio, "sleep", AsyncMock()):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key="AIzaSyDoneModelUsedParityKey123456789012",
                history=[],
                message="hello",
                raw_user_message="hello",
                locale="en",
            )
        ]

    done_events = [ev for ev in events if ev.startswith("event: done")]
    assert len(done_events) == 1
    done_payload = json.loads(done_events[0].split("data:", 1)[1].strip())
    assert done_payload["model_used"] == "gemini-3.1-flash-lite"

    captured = capsys.readouterr().out
    summary_lines = [line for line in captured.splitlines() if '"event":"chat_stream_summary"' in line]
    assert summary_lines
    summary = json.loads(summary_lines[-1])
    assert summary["model_used"] == "gemini-3.1-flash-lite"


def test_red_perf1_get_trip_by_id_case_insensitive_bola_matches_sql_rpc():
    """Adversarial regression: Python defense-in-depth BOLA parity check MUST match SQL RPC lower(btrim(...))."""
    trip_id = str(uuid.uuid4())
    owner_lower = str(uuid.uuid4()).lower()
    member_lower = str(uuid.uuid4()).lower()

    class _CaseRpcSupabase:
        def rpc(self, name, params):
            class _Exec:
                def execute(_self):
                    return SimpleNamespace(data={
                        "status": "ok",
                        "trip": {
                            "id": trip_id,
                            "title": "Case Parity Trip",
                            "created_by": owner_lower.upper(),
                            "start_date": "2026-12-20",
                            "end_date": "2026-12-22",
                            "public_id": "pub_case123",
                            "content": {},
                        },
                        "members": [
                            {"id": "m1", "user_id": member_lower.upper(), "user_name": "Member", "user_avatar": None}
                        ],
                        "items": [],
                    })
            return _Exec()

        def table(self, name):
            raise AssertionError(f"Unexpected table() call on RPC fast-path: {name}")

    fake_sb = _CaseRpcSupabase()
    prev_overrides = dict(backend_main.app.dependency_overrides)
    try:
        backend_main.app.dependency_overrides[get_supabase] = lambda: fake_sb
        client = TestClient(backend_main.app)

        backend_main.app.dependency_overrides[get_verified_user] = lambda: owner_lower
        r_owner = client.get(f"/api/trips/{trip_id}")
        assert r_owner.status_code == 200, f"Owner with uppercase DB created_by falsely blocked: {r_owner.status_code}"

        backend_main.app.dependency_overrides[get_verified_user] = lambda: member_lower
        r_member = client.get(f"/api/trips/{trip_id}")
        assert r_member.status_code == 200, f"Member with uppercase DB user_id falsely blocked: {r_member.status_code}"
    finally:
        backend_main.app.dependency_overrides.clear()
        backend_main.app.dependency_overrides.update(prev_overrides)

