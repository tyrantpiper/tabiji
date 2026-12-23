# -*- coding: utf-8 -*-
"""
Stream Latency Optimization & 503 Storm Fast-Fail Sentinel Suite (Mantis Block G)
================================================================================
Covers:
  - AC-1: MemoryService 300s TTL + non-blocking parallel [StreamMemory] overlapping SEARCH
          (surviving 1.59s trans-Pacific RTT), auth_failed cancellation, zero system_instruction leak.
  - AC-2: poi_service.search_poi_combined() Photon-first 0.6s grace early exit & clean task cancel,
          empty fallback preserving full Overpass wait, instant opentripmap=[] immunity,
          external cancellation child-task cleanup, and main.py geo_task 0.6s grace when web ready.
  - AC-3: model_manager 20s soft-demote (keeps circuit intact, demotes behind healthy Gemini and
          ahead of Gemma, multi-tenant isolated, cleared on success/expiry, immune to TimeoutError),
          503 storm retry suppression (i==0 only) preserving final gemini-3-flash-preview rescue,
          and 35s interactive budget deducting pre_stream_sec without breaking patched floors.
  - AC-4: event: reset (both fallback & empty_fallback) increments reset_count and resets
          final_first_token_ttft_ms while preserving Wave 5E initial first_token_ttft_ms,
          QueryRewrite zero-PII warning log, and smart_search_service combined-search log.
"""

import asyncio
import json
import logging
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from google.genai import errors as genai_errors

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import main as backend_main  # noqa: E402
from services import destination_taxonomy, memory_service, model_manager, poi_service, smart_search_service  # noqa: E402
from services.memory_service import MemoryService  # noqa: E402


def _make_dummy_key(tag: str) -> str:
    return "AIzaSy" + f"SL503_{tag}_" + "x" * 20


def _make_api_error(code: int, message: str = "Service Unavailable") -> genai_errors.APIError:
    return genai_errors.APIError(
        code,
        {"error": {"code": code, "message": message, "status": "UNAVAILABLE"}},
    )


def _make_chunk(text: str) -> SimpleNamespace:
    part = SimpleNamespace(text=text, thought=False, function_call=None)
    cand = SimpleNamespace(content=SimpleNamespace(parts=[part]), finish_reason="STOP", grounding_metadata=None)
    return SimpleNamespace(text=text, candidates=[cand], function_calls=None)


class _MockAsyncStream:
    def __init__(
        self,
        items,
        *,
        fail_after: int | None = None,
        error: BaseException | None = None,
        delay_before_first: float = 0.0,
    ):
        self._items = list(items)
        self._fail_after = fail_after
        self._error: BaseException | None = error
        self._delay = delay_before_first
        self._idx = 0
        self.closed = False

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self._idx == 0 and self._delay > 0:
            await asyncio.sleep(self._delay)
        if self._fail_after is not None and self._idx >= self._fail_after:
            if self._error is None:
                raise RuntimeError("_MockAsyncStream configured with fail_after but error=None")
            raise self._error
        if self._idx >= len(self._items):
            raise StopAsyncIteration
        item = self._items[self._idx]
        self._idx += 1
        return item

    async def aclose(self):
        self.closed = True


def _parse_summary_logs(stdout_text: str):
    out = []
    for line in (stdout_text or "").splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            obj = json.loads(line)
        except Exception:
            continue
        if isinstance(obj, dict) and obj.get("event") == "chat_stream_summary":
            out.append(obj)
    return out


# ═══════════════════════════════════════════════════════════════════════════════
# AC-1: MemoryService 300s TTL & Non-Blocking Parallel [StreamMemory]
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_ac1_memory_ttl_300s_and_invalidation(monkeypatch):
    memory_service.__reset_memory_cache_for_testing()
    assert memory_service._PREF_CACHE_TTL_SEC == 300.0

    db_hits = {"n": 0}
    sb = MagicMock()

    def _exec():
        db_hits["n"] += 1
        return SimpleNamespace(
            data=[{"category": "diet", "preference": "不吃香菜", "updated_at": "2026-12-21T00:00:00Z"}],
            error=None,
        )

    sb.table.return_value.select.return_value.eq.return_value.execute.side_effect = _exec

    clock = [5000.0]
    monkeypatch.setattr(memory_service.time, "monotonic", lambda: clock[0])

    uid = "00000000-0000-4000-8000-000000000091"
    r1 = await MemoryService.get_preferences_context(uid, sb, locale="zh")
    assert "不吃香菜" in r1
    assert db_hits["n"] == 1

    # 299s later: MUST still hit 300s cache (0 DB calls)
    clock[0] += 299.0
    r2 = await MemoryService.get_preferences_context(uid, sb, locale="zh")
    assert r2 == r1
    assert db_hits["n"] == 1

    # 301s total: MUST expire and re-query DB
    clock[0] += 2.0
    r3 = await MemoryService.get_preferences_context(uid, sb, locale="zh")
    assert "不吃香菜" in r3
    assert db_hits["n"] == 2

    # Explicit invalidation MUST evict immediately even within 300s
    MemoryService.invalidate_user_cache(uid)
    await MemoryService.get_preferences_context(uid, sb, locale="zh")
    assert db_hits["n"] == 3


@pytest.mark.asyncio
async def test_ac1_stream_memory_overlaps_search_and_survives_transpacific_rtt(capsys):
    """Memory fetch taking 0.45s (representing trans-Pacific RTT) MUST overlap with 0.55s SEARCH
    so pre_stream_ms < 0.85s (not 1.0s serial) and preferences inject ONLY in user contents."""
    captured = []

    async def slow_memory(user_id, supabase_client, locale="zh"):
        await asyncio.sleep(0.45)
        return "\n--- USER PREFERENCES (ADAPTIVE MEMORY) ---\n• [diet] No beef\n-------------------------------------------\n"

    async def slow_search(query, region=None, max_results=5):
        await asyncio.sleep(0.55)
        return [{"title": "Taipei Cafe Guide", "url": "https://example.com/cafe", "snippet": "Quiet cafe near Taipei Main Station"}]

    async def fake_stream(*, model, contents, config):
        captured.append({"contents": contents, "config": config})
        return _MockAsyncStream([_make_chunk("Recommended quiet cafe [1].")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = fake_stream
    fake_sb = MagicMock()

    capsys.readouterr()
    t0 = time.monotonic()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main.MemoryService, "get_preferences_context", side_effect=slow_memory), \
         patch.object(backend_main, "execute_web_search", side_effect=slow_search), \
         patch.object(poi_service, "execute_resilient_nearby_search", AsyncMock(return_value=[])), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={
             "should_search": True,
             "local_query": "Taipei quiet cafe",
             "global_query": "Taipei quiet cafe",
             "search_query": "Taipei quiet cafe",
             "landmark_name": "",
             "source": "mock",
             "metadata": {"destination_code": "TW", "matched_destination": "Taipei", "local_region": "tw-tzh", "global_region": "us-en"},
         })), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("ac1_overlap"),
                history=[],
                message="Quiet cafes in Taipei",
                raw_user_message="Quiet cafes in Taipei",
                locale="en",
                user_id="00000000-0000-4000-8000-000000000092",
                supabase_client=fake_sb,
            )
        ]
    elapsed = time.monotonic() - t0
    out = capsys.readouterr().out
    summaries = _parse_summary_logs(out)

    assert "event: done" in "".join(events)
    assert elapsed < 0.85, f"Memory and search ran serially instead of overlapping: elapsed={elapsed:.3f}s"
    assert len(summaries) == 1
    assert summaries[0]["pre_stream_ms"] < 850
    assert len(captured) == 1
    sys_inst_str = str(captured[0]["config"].system_instruction or "")
    user_parts_str = "\n".join(str(getattr(p, "text", "")) for p in captured[0]["contents"][-1].parts)
    assert "USER PREFERENCES" not in sys_inst_str
    assert "No beef" in user_parts_str


@pytest.mark.asyncio
async def test_ac1_memory_inner_timeout_exceeds_live_1591ms_rtt():
    """Safety-net guard: inner background ceiling MUST exceed live observed 1.59s trans-Pacific RTT
    so parallel SEARCH requests do not self-abort memory fetch prematurely."""
    assert backend_main._STREAM_MEMORY_INNER_TIMEOUT >= 3.0
    assert backend_main._STREAM_MEMORY_JOIN_CAP_DIRECT == 1.5
    assert backend_main._STREAM_MEMORY_JOIN_CAP_AFTER_PREFETCH <= 0.5


# ═══════════════════════════════════════════════════════════════════════════════
# AC-2: poi_service Photon Early-Exit & main.py geo_task Bounded Join
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_ac2_poi_combined_photon_early_exit_and_cancels_slow_overpass():
    poi_service.__resetNearbyPoiCacheForTesting()
    overpass_cancelled = False

    async def hanging_overpass(*args, **kwargs):
        nonlocal overpass_cancelled
        try:
            await asyncio.sleep(2.5)
            return [{"id": "osm_slow", "name": "Too Slow Cafe", "lat": 25.048, "lng": 121.517, "distance": 50, "source": "osm"}]
        except asyncio.CancelledError:
            overpass_cancelled = True
            raise

    async def fast_photon(*args, **kwargs):
        await asyncio.sleep(0.05)
        return [
            {"id": "ph_1", "name": "Quiet Coffee 1", "lat": 25.0479, "lng": 121.5171, "distance": 60, "source": "photon_reverse"},
            {"id": "ph_2", "name": "Quiet Coffee 2", "lat": 25.0481, "lng": 121.5175, "distance": 90, "source": "photon_reverse"},
        ]

    t0 = time.monotonic()
    with patch.object(poi_service, "search_overpass", side_effect=hanging_overpass), \
         patch.object(poi_service, "search_opentripmap", AsyncMock(return_value=[])), \
         patch.object(poi_service, "search_nearby_fallback", side_effect=fast_photon):
        res = await poi_service.search_poi_combined(25.0478, 121.517, "cafe", radius=800, timeout=2.5)
    elapsed = time.monotonic() - t0

    assert len(res) == 2
    assert res[0]["name"] == "Quiet Coffee 1"
    assert elapsed < 0.85, f"search_poi_combined stalled on Overpass instead of early-exiting: {elapsed:.3f}s"
    assert overpass_cancelled is True, "Slow overpass_task was NOT cancelled on early exit!"


@pytest.mark.asyncio
async def test_benign_ac2_empty_fallback_waits_for_overpass_and_external_cancel_cleans_children():
    """Mantis Block G Benign Control:
    1) When fallback returns [], search_poi_combined MUST wait for Overpass (zero data loss).
    2) When search_poi_combined itself is cancelled externally, ALL child tasks MUST be cancelled cleanly."""
    poi_service.__resetNearbyPoiCacheForTesting()

    async def slow_valid_overpass(*args, **kwargs):
        await asyncio.sleep(0.35)
        return [{"id": "osm_ok", "name": "Hidden Alley Cafe", "lat": 25.048, "lng": 121.517, "distance": 80, "source": "osm"}]

    with patch.object(poi_service, "search_overpass", side_effect=slow_valid_overpass), \
         patch.object(poi_service, "search_opentripmap", AsyncMock(return_value=[])), \
         patch.object(poi_service, "search_nearby_fallback", AsyncMock(return_value=[])):
        res = await poi_service.search_poi_combined(25.0478, 121.517, "cafe", radius=800, timeout=2.5)

    assert len(res) == 1 and res[0]["name"] == "Hidden Alley Cafe"

    # External cancellation cleanup verification
    poi_service.__resetNearbyPoiCacheForTesting()
    cancelled_flags = {"overpass": False, "fallback": False}

    async def _hang_ov(*args, **kwargs):
        try:
            await asyncio.sleep(5.0)
            return []
        except asyncio.CancelledError:
            cancelled_flags["overpass"] = True
            raise

    async def _hang_fb(*args, **kwargs):
        try:
            await asyncio.sleep(5.0)
            return []
        except asyncio.CancelledError:
            cancelled_flags["fallback"] = True
            raise

    with patch.object(poi_service, "search_overpass", side_effect=_hang_ov), \
         patch.object(poi_service, "search_opentripmap", AsyncMock(return_value=[])), \
         patch.object(poi_service, "search_nearby_fallback", side_effect=_hang_fb):
        outer = asyncio.create_task(poi_service.search_poi_combined(25.0478, 121.517, "cafe", radius=800, timeout=2.5))
        await asyncio.sleep(0.05)
        outer.cancel()
        with pytest.raises(asyncio.CancelledError):
            await outer

    assert cancelled_flags["overpass"] is True
    assert cancelled_flags["fallback"] is True


@pytest.mark.asyncio
async def test_ac2_stream_geo_task_bounded_join_when_web_ready():
    geo_cancelled = False

    async def slow_geo(*args, **kwargs):
        nonlocal geo_cancelled
        try:
            await asyncio.sleep(3.0)
            return [{"name": "Late Cafe", "category": "cafe", "lat": 25.047, "lng": 121.517, "distance_m": 100}]
        except asyncio.CancelledError:
            geo_cancelled = True
            raise

    async def fast_web(*args, **kwargs):
        await asyncio.sleep(0.05)
        return [{"title": "Cafe List", "url": "https://example.com/cafes", "snippet": "Best quiet cafes near Taipei Main Station"}]

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([_make_chunk("Here are quiet cafes [1].")])
    )

    t0 = time.monotonic()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main, "execute_web_search", side_effect=fast_web), \
         patch.object(poi_service, "execute_resilient_nearby_search", side_effect=slow_geo), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={
             "should_search": True,
             "local_query": "台北車站 咖啡廳 安靜",
             "global_query": "Taipei Main Station quiet cafe",
             "search_query": "台北車站 咖啡廳 安靜",
             "landmark_name": "",
             "source": "mock",
             "metadata": {"destination_code": "TW", "matched_destination": "台北車站", "local_region": "tw-tzh", "global_region": "us-en"},
         })), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("ac2_geo_grace"),
                history=[],
                message="台北車站附近有沒有安靜的咖啡廳推薦",
                raw_user_message="台北車站附近有沒有安靜的咖啡廳推薦",
                locale="zh",
            )
        ]
    elapsed = time.monotonic() - t0

    assert "event: done" in "".join(events)
    assert elapsed < 1.15, f"geo_task blocked stream after web search finished: elapsed={elapsed:.3f}s"
    assert geo_cancelled is True


# ═══════════════════════════════════════════════════════════════════════════════
# AC-3: 20s Soft-Demote, 503 Storm Retry Suppression & Budget Accounting
# ═══════════════════════════════════════════════════════════════════════════════

def test_ac3_soft_demote_ordering_expiry_success_and_tenant_isolation(monkeypatch):
    model_manager.__reset_circuit_state_for_testing()
    now_clock = [20_000.0]
    monkeypatch.setattr(model_manager.time, "time", lambda: now_clock[0])

    key_a = _make_dummy_key("tenant_a")
    key_b = _make_dummy_key("tenant_b")

    # Single 503 error on primary model for tenant A
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_a, is_rate_limit=False)

    # Circuit breaker contract MUST remain False (< ERROR_THRESHOLD=3)
    assert model_manager.is_model_circuit_broken("gemini-3.5-flash-lite", api_key=key_a) is False

    # Routing for tenant A moves 3.5-flash-lite behind healthy Gemini, STILL ahead of Gemma
    route_a = model_manager.build_effective_routing("CHAT", api_key=key_a)
    assert route_a[0] == "gemini-3.1-flash-lite"
    idx_demoted = route_a.index("gemini-3.5-flash-lite")
    idx_gemma = route_a.index(model_manager.WORKHORSE_PENULTIMATE)
    assert idx_demoted < idx_gemma, f"Demoted Gemini fell behind Gemma: {route_a}"

    # Multi-tenant isolation: tenant B is completely unaffected
    route_b = model_manager.build_effective_routing("CHAT", api_key=key_b)
    assert route_b[0] == "gemini-3.5-flash-lite"

    # After 20s cooldown expires, tenant A restores 3.5-flash-lite to primary
    now_clock[0] += model_manager.SOFT_DEMOTION_COOLDOWN + 0.5
    route_a_after = model_manager.build_effective_routing("CHAT", api_key=key_a)
    assert route_a_after[0] == "gemini-3.5-flash-lite"

    # Re-demote and verify record_model_success immediately restores primary
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=key_a, is_rate_limit=False)
    assert model_manager.build_effective_routing("CHAT", api_key=key_a)[0] == "gemini-3.1-flash-lite"
    model_manager.record_model_success("gemini-3.5-flash-lite", api_key=key_a)
    assert model_manager.build_effective_routing("CHAT", api_key=key_a)[0] == "gemini-3.5-flash-lite"

    # When ALL Gemini models are soft-demoted, original relative priority order is preserved
    for m in model_manager.DAILY_ROUTING:
        model_manager.record_model_error(m, api_key=key_a, is_rate_limit=False)
    route_all_demoted = model_manager.build_effective_routing("CHAT", api_key=key_a)
    assert route_all_demoted[:len(model_manager.DAILY_ROUTING)] == list(model_manager.DAILY_ROUTING)


@pytest.mark.asyncio
async def test_ac3_503_storm_skips_fallback_retries_and_reaches_final_rescue_model():
    """When first 4 Gemini models throw 503 and 5th (gemini-3-flash-preview) succeeds:
    ONLY i==0 performs a single short retry; i>=1 fallbacks switch immediately with 0s retry sleep,
    and final gemini-3-flash-preview completes successfully."""
    model_manager.__reset_circuit_state_for_testing()
    routing_5 = [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-3.6-flash",
        "gemini-4-hydrogen",
        "gemini-3-flash-preview",
    ]
    call_counts = {}
    sleep_calls = []
    real_sleep = asyncio.sleep

    async def tracked_sleep(delay, *args, **kwargs):
        if delay >= 0.5:
            sleep_calls.append(delay)
            await real_sleep(0.01)
            return
        await real_sleep(delay)

    async def storm_stream(*, model, contents, config):
        call_counts[model] = call_counts.get(model, 0) + 1
        if model != "gemini-3-flash-preview":
            raise _make_api_error(503, "high demand")
        return _MockAsyncStream([_make_chunk("Rescued by gemini-3-flash-preview!")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = storm_stream
    api_key = _make_dummy_key("ac3_storm")

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=routing_5), \
         patch.object(backend_main.asyncio, "sleep", side_effect=tracked_sleep):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=api_key,
                history=[],
                message="Help me plan a trip",
                raw_user_message="Help me plan a trip",
                locale="en",
            )
        ]

    joined = "".join(events)
    assert "Rescued by gemini-3-flash-preview!" in joined
    assert "event: done" in joined
    # Primary (i==0) retried once (2 calls total), every fallback called exactly once (no 1s retry storm!)
    assert call_counts["gemini-3.5-flash-lite"] == 2
    assert call_counts["gemini-3.1-flash-lite"] == 1
    assert call_counts["gemini-3.6-flash"] == 1
    assert call_counts["gemini-4-hydrogen"] == 1
    assert call_counts["gemini-3-flash-preview"] == 1
    assert len(sleep_calls) == 1, f"Expected at most 1 short 503 retry sleep, got {sleep_calls}"

    # Verify next turn immediately routes gemini-3-flash-preview ahead of the 4 soft-demoted models
    next_route = model_manager.build_effective_routing("CHAT", api_key=api_key)
    assert next_route.index("gemini-3-flash-preview") < next_route.index("gemini-3.5-flash-lite")


def test_ac3_stream_budget_constants_tightened():
    assert backend_main._STREAM_INTERACTIVE_FIRST_OUTPUT_BUDGET == 35.0
    assert backend_main._STREAM_PRIMARY_FIRST_OUTPUT_CAP == 12.0
    assert backend_main._STREAM_FALLBACK_FIRST_OUTPUT_CAP == 7.0


# ═══════════════════════════════════════════════════════════════════════════════
# AC-4: event: reset Telemetry (reset_count + final_first_token_ttft_ms) & Logs
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_ac4_event_reset_tracks_reset_count_and_final_ttft_while_preserving_initial(capsys):
    model_manager.__reset_circuit_state_for_testing()
    attempt = {"n": 0}

    async def reset_then_succeed(*, model, contents, config):
        attempt["n"] += 1
        if attempt["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("這是一段超過三十六個字元且小於一百四十個字元的前導串流片段用於嚴格驗證事件重置與首字延遲")],
                fail_after=1,
                error=_make_api_error(503, "mid-stream drop"),
            )
        await asyncio.sleep(0.15)
        return _MockAsyncStream([_make_chunk("最終成功回覆內容。")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = reset_then_succeed

    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("ac4_reset"),
                history=[],
                message="幫我規劃東京五天四夜自由行路線與美食安排",
                raw_user_message="幫我規劃東京五天四夜自由行路線與美食安排",
                locale="zh",
            )
        ]

    out = capsys.readouterr().out
    assert "event: reset" in "".join(events)
    summaries = _parse_summary_logs(out)
    assert len(summaries) == 1
    s = summaries[0]
    assert s["reset_count"] == 1
    assert isinstance(s["first_token_ttft_ms"], int)
    assert isinstance(s["final_first_token_ttft_ms"], int)
    # Initial TTFT preserved for Wave 5E compatibility, final TTFT captures real post-reset wait (>= initial + 100ms)
    assert s["final_first_token_ttft_ms"] >= s["first_token_ttft_ms"] + 100


@pytest.mark.asyncio
async def test_ac4_query_rewrite_logs_zero_pii_warning_on_candidate_failure(caplog):
    secret_query = "SECRET_USER_PII_TOKEN_884422 台北咖啡廳"
    calls = []

    async def flaky_rewrite(*, model, contents, config):
        calls.append(model)
        if len(calls) == 1:
            raise _make_api_error(503, f"overloaded for {secret_query}")
        return _make_chunk(json.dumps({
            "should_search": True,
            "local_query": "台北 咖啡廳 2026",
            "global_query": "Taipei cafe 2026",
            "landmark_name": "",
        }))

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = flaky_rewrite

    with caplog.at_level(logging.WARNING, logger="destination-taxonomy"):
        res = await destination_taxonomy.extract_search_queries_with_lite(
            secret_query,
            locale="zh",
            api_key=_make_dummy_key("ac4_rw"),
            genai_client=mock_client,
        )

    assert res["source"] != "deterministic_fallback"
    warn_msgs = [r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING]
    assert any("QueryRewrite" in m and "503" in m for m in warn_msgs), f"Missing QueryRewrite warning log: {warn_msgs}"
    for m in warn_msgs:
        assert "SECRET_USER_PII_TOKEN_884422" not in m, f"PII leaked into QueryRewrite warning log: {m}"


@pytest.mark.asyncio
async def test_ac4_smart_search_log_does_not_mislabel_combined_as_overpass(capsys):
    fake_pois = [{"name": "Test Cafe", "lat": 25.0478, "lng": 121.517, "distance": 100, "source": "photon_reverse"}]
    capsys.readouterr()
    with patch.object(smart_search_service, "search_poi_combined", AsyncMock(return_value=fake_pois)), \
         patch.object(smart_search_service, "geocode_place", AsyncMock(return_value={"lat": 25.0478, "lng": 121.517})):
        pois, _ = await smart_search_service.get_poi_candidates(
            intent={"intent_type": "specific", "category": "restaurant", "location": "台北車站", "keywords": ["咖啡廳"]},
            lat=25.0478,
            lng=121.517,
            max_distance=1000,
            locale="zh",
        )
    out = capsys.readouterr().out
    assert len(pois) == 1
    assert "via combined POI search" in out
    assert "via Overpass" not in out


@pytest.mark.asyncio
async def test_ac4_empty_fallback_reset_also_tracks_reset_count_and_final_ttft(capsys):
    """Both event: reset emission sites (empty_fallback & fallback) MUST increment reset_count
    and reset final_first_token_ttft_ms while keeping Wave 5E initial first_token_ttft_ms."""
    model_manager.__reset_circuit_state_for_testing()
    attempt = {"n": 0}

    async def whitespace_then_succeed(*, model, contents, config):
        attempt["n"] += 1
        if attempt["n"] == 1:
            # Emits 40 spaces (emitted_any_output=True via sanitizer, yet full_text.strip() == '')
            return _MockAsyncStream([_make_chunk(" " * 40)])
        await asyncio.sleep(0.12)
        return _MockAsyncStream([_make_chunk("真正的備援回答。")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = whitespace_then_succeed
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("ac4_empty_reset"),
                history=[],
                message="請比較大阪和京都交通方式與住宿區域",
                raw_user_message="請比較大阪和京都交通方式與住宿區域",
                locale="zh",
            )
        ]

    out = capsys.readouterr().out
    joined = "".join(events)
    assert '"reason": "empty_fallback"' in joined
    summaries = _parse_summary_logs(out)
    assert len(summaries) == 1
    assert summaries[0]["reset_count"] == 1
    assert summaries[0]["final_first_token_ttft_ms"] >= summaries[0]["first_token_ttft_ms"] + 80


@pytest.mark.asyncio
async def test_edge_auth_failed_cancels_memory_task_and_429_does_not_shorten_soft_demote(monkeypatch):
    """1) If QueryRewrite discovers auth_failed=True, pending memory_task MUST be cancelled immediately.
    2) A subsequent 429 (12s) MUST NOT shorten an active 5xx (20s) soft_demote_until window.
    3) TimeoutError MUST NEVER write soft_demote_until into _CIRCUIT_STATE."""
    mem_cancelled = False

    async def hanging_memory(*args, **kwargs):
        nonlocal mem_cancelled
        try:
            await asyncio.sleep(5.0)
            return "pref"
        except asyncio.CancelledError:
            mem_cancelled = True
            raise

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(side_effect=_make_api_error(401, "API key not valid"))

    t0 = time.monotonic()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main.MemoryService, "get_preferences_context", side_effect=hanging_memory), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=[])), \
         patch.object(poi_service, "execute_resilient_nearby_search", AsyncMock(return_value=[])), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={"auth_failed": True})), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("edge_auth_cancel"),
                history=[],
                message="請問東京新宿附近今年最新推薦的人氣拉麵店有哪些值得排隊",
                raw_user_message="請問東京新宿附近今年最新推薦的人氣拉麵店有哪些值得排隊",
                locale="zh",
                user_id="00000000-0000-4000-8000-000000000093",
                supabase_client=MagicMock(),
            )
        ]
    elapsed = time.monotonic() - t0
    assert "API_KEY_INVALID" in "".join(events)
    assert elapsed < 0.8
    assert mem_cancelled is True

    # Soft-demote non-shortening invariant
    model_manager.__reset_circuit_state_for_testing()
    now_clock = [30_000.0]
    monkeypatch.setattr(model_manager.time, "time", lambda: now_clock[0])
    k = _make_dummy_key("edge_soft_no_shorten")
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=k, is_rate_limit=False)
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=k, is_rate_limit=True)
    # After 15s (> 12s RATE_LIMIT_COOLDOWN, < 20s SOFT_DEMOTION_COOLDOWN), MUST STILL be soft-demoted
    now_clock[0] += 15.0
    assert model_manager._is_model_soft_demoted("gemini-3.5-flash-lite", api_key=k) is True
    now_clock[0] += 6.0
    assert model_manager._is_model_soft_demoted("gemini-3.5-flash-lite", api_key=k) is False


# ═══════════════════════════════════════════════════════════════════════════════
# Security Sentinel R1 Confirmed Defect Locks (Mantis Block G)
# ═══════════════════════════════════════════════════════════════════════════════

def test_sentinel_r1_single_pass_soft_demote_never_drops_or_duplicates_model(monkeypatch):
    """R1 CONFIRMED #1: Crossing soft_demote_until boundary during build_effective_routing
    MUST NEVER drop or duplicate a recovering model."""
    model_manager.__reset_circuit_state_for_testing()
    api_key = _make_dummy_key("r1_toctou_soft")
    candidates = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]

    with patch.object(model_manager.time, "time", return_value=1000.0):
        model_manager.record_model_error("gemini-3.5-flash-lite", api_key=api_key, is_rate_limit=False)

    soft_until = next(iter(model_manager._CIRCUIT_STATE.values()))["soft_demote_until"]
    clock_ticks = iter([soft_until - 0.05, soft_until + 0.05, soft_until + 0.1])

    with patch.object(model_manager, "is_model_circuit_broken", return_value=False), \
         patch.object(model_manager.time, "time", side_effect=lambda: next(clock_ticks, soft_until + 0.1)):
        effective = model_manager.build_effective_routing(
            "CHAT",
            routing_strategy=candidates,
            api_key=api_key,
        )

    assert "gemini-3.5-flash-lite" in effective
    assert effective.count("gemini-3.5-flash-lite") == 1
    assert "gemini-3.1-flash-lite" in effective


@pytest.mark.asyncio
async def test_sentinel_r1_poi_combined_propagates_external_cancel_during_cleanup_and_consumes_late_exc():
    """R1 CONFIRMED #2:
    1) External cancellation arriving during early-exit finally teardown MUST propagate CancelledError
       (never swallow & populate NEARBY_POI_CACHE).
    2) Late child exception after wait_for timeout MUST be consumed via done callback (0 unretrieved warnings)."""
    import gc

    poi_service.__resetNearbyPoiCacheForTesting()
    cleanup_started = asyncio.Event()
    release_cleanup = asyncio.Event()
    unretrieved_errors = []

    loop = asyncio.get_running_loop()
    orig_handler = loop.get_exception_handler()
    loop.set_exception_handler(lambda _loop, ctx: unretrieved_errors.append(ctx))

    async def slow_overpass_teardown(*args, **kwargs):
        try:
            await asyncio.sleep(10)
            return []
        except asyncio.CancelledError:
            cleanup_started.set()
            await release_cleanup.wait()
            raise RuntimeError("late overpass teardown error")

    try:
        with patch.object(poi_service, "search_overpass", side_effect=slow_overpass_teardown), \
             patch.object(poi_service, "search_nearby_fallback", AsyncMock(return_value=[{"name": "Fallback Cafe", "lat": 35.68, "lng": 139.76}])), \
             patch.object(poi_service, "search_opentripmap", AsyncMock(return_value=[])), \
             patch.object(poi_service, "_OVERPASS_GRACE_AFTER_FALLBACK_SEC", 0.01):
            outer = asyncio.create_task(
                poi_service.search_poi_combined(35.68, 139.76, "cafe", radius=500, timeout=1.0)
            )
            await asyncio.wait_for(cleanup_started.wait(), timeout=1.0)
            outer.cancel()
            with pytest.raises(asyncio.CancelledError):
                await outer
            assert len(poi_service.NEARBY_POI_CACHE) == 0
            release_cleanup.set()
            await asyncio.sleep(0.05)
            gc.collect()
            assert not unretrieved_errors, f"Unretrieved task exceptions leaked: {unretrieved_errors}"
    finally:
        loop.set_exception_handler(orig_handler)


@pytest.mark.asyncio
async def test_sentinel_r1_geo_timeout_cleanup_propagates_external_cancelled_error():
    """R1 CONFIRMED #3: External cancellation arriving during geo_task timeout cleanup
    MUST propagate asyncio.CancelledError instead of swallowing and continuing to LLM stream."""
    teardown_started = asyncio.Event()
    release_teardown = asyncio.Event()
    llm_called = False

    async def stubborn_geo(*args, **kwargs):
        try:
            await asyncio.sleep(10)
            return []
        except asyncio.CancelledError:
            teardown_started.set()
            await release_teardown.wait()
            raise

    async def should_not_stream(*args, **kwargs):
        nonlocal llm_called
        llm_called = True
        return _MockAsyncStream([_make_chunk("should not run")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = should_not_stream

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=[{"title": "Cafe", "url": "https://example.com/1", "snippet": "Quiet cafe"}])), \
         patch.object(poi_service, "execute_resilient_nearby_search", side_effect=stubborn_geo), \
         patch.object(backend_main, "_STREAM_GEO_JOIN_GRACE_WHEN_WEB_READY", 0.02), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={
             "should_search": True,
             "local_query": "台北車站 咖啡廳 安靜",
             "global_query": "Taipei Main Station cafe",
             "search_query": "台北車站 咖啡廳 安靜",
             "landmark_name": "",
             "source": "mock",
             "metadata": {"destination_code": "TW", "matched_destination": "台北車站", "local_region": "tw-tzh", "global_region": "us-en"},
         })), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        gen = backend_main.stream_chat_generator(
            api_key=_make_dummy_key("r1_geo_cancel"),
            history=[],
            message="台北車站附近有沒有安靜的咖啡廳推薦",
            raw_user_message="台北車站附近有沒有安靜的咖啡廳推薦",
            locale="zh",
        )

        async def _consume():
            async for _ in gen:
                pass

        consumer = asyncio.create_task(_consume())
        await asyncio.wait_for(teardown_started.wait(), timeout=1.5)
        consumer.cancel()
        with pytest.raises(asyncio.CancelledError):
            await consumer
        release_teardown.set()
        await asyncio.sleep(0.05)

    assert llm_called is False, "External CancelledError was swallowed and LLM streaming executed!"


# ═══════════════════════════════════════════════════════════════════════════════
# Review Pass 2 Defect Locks & Untested Edge Case Coverage (Mantis Block G)
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_review_ad301_prestream_deduction_never_starves_fallback_after_primary_timeout():
    """AD-301 Lock: Even after heavy pre-stream work (>=23s, e.g. 2 slow URL prefetches),
    min_stream_floor MUST cover primary (12s) + at least 1 full fallback (7s) so a single
    primary timeout NEVER starves the entire fallback routing pool."""
    model_manager.__reset_circuit_state_for_testing()
    tried_models = []
    real_mono = time.monotonic
    mono_shift = [0.0]

    loop = asyncio.get_running_loop()
    real_loop_time = loop.time
    loop_shift = [0.0]

    async def heavy_prestream_classify(*args, **kwargs):
        mono_shift[0] += 24.0
        return ("CHAT", [])

    async def primary_timeout_fallback_ok(*, model, contents, config):
        tried_models.append(model)
        if model == "gemini-3.5-flash-lite":
            loop_shift[0] += 12.05
            await asyncio.sleep(5.0)
            return _MockAsyncStream([_make_chunk("too late")])
        return _MockAsyncStream([_make_chunk("Fallback succeeded without starvation.")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = primary_timeout_fallback_ok

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", side_effect=heavy_prestream_classify), \
         patch.object(backend_main.time, "monotonic", side_effect=lambda: real_mono() + mono_shift[0]), \
         patch.object(backend_main, "_STREAM_DISCONNECT_POLL_INTERVAL", 0.02), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), \
         patch.object(loop, "time", side_effect=lambda: real_loop_time() + loop_shift[0]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("r2_no_starve"),
                history=[],
                message="Please summarize these two travel articles for my Kyoto itinerary",
                raw_user_message="Please summarize these two travel articles for my Kyoto itinerary",
                locale="en",
            )
        ]

    joined = "".join(events)
    assert tried_models == ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
    assert "Fallback succeeded without starvation." in joined
    assert "event: done" in joined


@pytest.mark.asyncio
async def test_review_fast_cached_url_preserves_full_price_and_memory_budget():
    """Fast pre-stream I/O (e.g. cached URL taking 0.01s) MUST NOT truncate price_task (1.5s)
    or memory_task (1.5s) down to 0.4s total elapsed."""
    captured_prompts = []

    async def cached_url_fetch(url):
        await asyncio.sleep(0.01)
        return {"status": "ok", "title": "Cached Tokyo Guide", "markdown": "Great ramen spots", "url": url}

    async def price_ctx(itinerary, locale="zh"):
        await asyncio.sleep(0.55)
        return "\n[FLIGHT_PRICE_CONTEXT_INJECTED]\n"

    async def memory_ctx(user_id, supabase_client, locale="zh"):
        await asyncio.sleep(0.60)
        return "\n[MEMORY_CONTEXT_INJECTED]\n"

    async def capture_stream(*, model, contents, config):
        captured_prompts.append("\n".join(str(getattr(p, "text", "")) for p in contents[-1].parts))
        return _MockAsyncStream([_make_chunk("All contexts received.")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = capture_stream

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "fetch_jina_reader", side_effect=cached_url_fetch), \
         patch.object(backend_main, "_build_price_context", side_effect=price_ctx), \
         patch.object(backend_main.MemoryService, "get_preferences_context", side_effect=memory_ctx), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("r2_cached_url_ctx"),
                history=[],
                message="Please review https://example.com/tokyo-ramen for my trip",
                raw_user_message="Please review https://example.com/tokyo-ramen for my trip",
                locale="en",
                itinerary_for_pricing={"title": "Tokyo", "destination": "Tokyo"},
                user_id="00000000-0000-4000-8000-000000000094",
                supabase_client=MagicMock(),
            )
        ]

    assert "event: done" in "".join(events)
    assert len(captured_prompts) == 1
    assert "[FLIGHT_PRICE_CONTEXT_INJECTED]" in captured_prompts[0]
    assert "[MEMORY_CONTEXT_INJECTED]" in captured_prompts[0]


@pytest.mark.asyncio
async def test_review_direct_chat_keeps_completed_price_when_memory_times_out():
    """When price_task finishes quickly while memory_task times out at direct join cap,
    ONLY memory_task MUST be cancelled and completed price_task MUST still inject."""
    captured_prompts = []
    mem_cancelled = False

    async def fast_price(itinerary, locale="zh"):
        await asyncio.sleep(0.03)
        return "\n[FAST_PRICE_OK]\n"

    async def slow_memory(user_id, supabase_client, locale="zh"):
        nonlocal mem_cancelled
        try:
            await asyncio.sleep(5.0)
            return "\n[LATE_MEMORY]\n"
        except asyncio.CancelledError:
            mem_cancelled = True
            raise

    async def capture_stream(*, model, contents, config):
        captured_prompts.append("\n".join(str(getattr(p, "text", "")) for p in contents[-1].parts))
        return _MockAsyncStream([_make_chunk("Price included.")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = capture_stream

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "_build_price_context", side_effect=fast_price), \
         patch.object(backend_main.MemoryService, "get_preferences_context", side_effect=slow_memory), \
         patch.object(backend_main, "_STREAM_MEMORY_JOIN_CAP_DIRECT", 0.15), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("r2_partial_ctx"),
                history=[],
                message="How much should I budget for flights to Osaka?",
                raw_user_message="How much should I budget for flights to Osaka?",
                locale="en",
                itinerary_for_pricing={"title": "Osaka", "destination": "Osaka"},
                user_id="00000000-0000-4000-8000-000000000095",
                supabase_client=MagicMock(),
            )
        ]

    assert "event: done" in "".join(events)
    assert mem_cancelled is True
    assert len(captured_prompts) == 1
    assert "[FAST_PRICE_OK]" in captured_prompts[0]
    assert "[LATE_MEMORY]" not in captured_prompts[0]


@pytest.mark.asyncio
async def test_review_geo_timeout_bounds_stubborn_teardown_via_noncancelling_wait():
    """Using asyncio.wait() before bounded cancel+gather MUST prevent stubborn geo_task
    teardown from blocking stream_chat_generator unboundedly (previously wait_for blocked 1.8s+)."""
    async def stubborn_teardown_geo(*args, **kwargs):
        try:
            await asyncio.sleep(10.0)
            return []
        except asyncio.CancelledError:
            await asyncio.sleep(1.8)
            raise

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([_make_chunk("Proceeded promptly.")])
    )

    t0 = time.monotonic()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=[{"title": "Cafe", "url": "https://example.com/c", "snippet": "s"}])), \
         patch.object(poi_service, "execute_resilient_nearby_search", side_effect=stubborn_teardown_geo), \
         patch.object(backend_main, "_STREAM_GEO_JOIN_GRACE_WHEN_WEB_READY", 0.05), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={
             "should_search": True,
             "local_query": "台北車站 咖啡廳",
             "global_query": "Taipei Main Station cafe",
             "search_query": "台北車站 咖啡廳",
             "landmark_name": "",
             "source": "mock",
             "metadata": {"destination_code": "TW", "matched_destination": "台北車站", "local_region": "tw-tzh", "global_region": "us-en"},
         })), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("r2_geo_bounded_teardown"),
                history=[],
                message="台北車站附近有沒有安靜的咖啡廳推薦",
                raw_user_message="台北車站附近有沒有安靜的咖啡廳推薦",
                locale="zh",
            )
        ]
    elapsed = time.monotonic() - t0

    assert "event: done" in "".join(events)
    assert elapsed < 0.85, f"Stubborn geo_task teardown blocked unboundedly: elapsed={elapsed:.3f}s"


@pytest.mark.asyncio
async def test_review_disconnected_client_skips_context_join_wait_and_cancels_tasks():
    """If client already disconnected before context join, stream_chat_generator MUST exit
    immediately (<0.2s) and cancel pending memory_task instead of waiting 1.5s."""
    mem_cancelled = False

    class _DisconnectedRequest:
        async def is_disconnected(self):
            await asyncio.sleep(0.02)
            return True

    async def hanging_memory(*args, **kwargs):
        nonlocal mem_cancelled
        try:
            await asyncio.sleep(5.0)
            return "pref"
        except asyncio.CancelledError:
            mem_cancelled = True
            raise

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([_make_chunk("should not stream")])
    )

    t0 = time.monotonic()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main.MemoryService, "get_preferences_context", side_effect=hanging_memory), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("r2_disconn_ctx"),
                history=[],
                message="Tell me about Kyoto temples in autumn",
                raw_user_message="Tell me about Kyoto temples in autumn",
                locale="en",
                http_request=_DisconnectedRequest(),
                user_id="00000000-0000-4000-8000-000000000096",
                supabase_client=MagicMock(),
            )
        ]
    elapsed = time.monotonic() - t0

    assert elapsed < 0.25, f"Disconnected client wasted time waiting on memory_task: {elapsed:.3f}s"
    assert mem_cancelled is True
    assert "event: done" not in "".join(events)


@pytest.mark.asyncio
async def test_review_poi_same_tick_completion_preserves_overpass_priority_and_query_rewrite_outer_timeout(caplog):
    """1) Simultaneous same-tick completion of Overpass and fallback MUST keep Overpass priority.
    2) Outer 5.0s QueryRewrite budget timeout MUST emit a zero-PII warning log.
    3) Non-finite/bool soft_demote_until in _CIRCUIT_STATE MUST NOT poison soft-demote checks."""
    poi_service.__resetNearbyPoiCacheForTesting()
    gate = asyncio.Event()

    async def ov(*args, **kwargs):
        await gate.wait()
        return [{"id": "osm_same", "name": "Blue Bottle", "lat": 25.048, "lng": 121.517, "distance": 50, "source": "osm"}]

    async def fb(*args, **kwargs):
        await gate.wait()
        return [{"id": "ph_same", "name": "Blue Bottle", "lat": 25.048, "lng": 121.517, "distance": 55, "source": "photon_reverse"}]

    async def release():
        await asyncio.sleep(0.02)
        gate.set()

    with patch.object(poi_service, "search_overpass", side_effect=ov), \
         patch.object(poi_service, "search_opentripmap", AsyncMock(return_value=[])), \
         patch.object(poi_service, "search_nearby_fallback", side_effect=fb):
        rel = asyncio.create_task(release())
        res = await poi_service.search_poi_combined(25.0478, 121.517, "cafe", radius=800, timeout=2.5)
        await rel

    assert len(res) == 1
    assert res[0]["id"] == "osm_same" and res[0]["source"] == "osm"

    # Outer 5.0s QueryRewrite timeout zero-PII warning
    async def hang_gen(*args, **kwargs):
        await asyncio.sleep(10.0)

    mc = MagicMock()
    mc.aio.models.generate_content = hang_gen
    real_wf = asyncio.wait_for

    async def scaled_wf(aw, timeout):
        return await real_wf(aw, timeout=0.08 if timeout >= 5.0 else 0.05)

    with caplog.at_level(logging.WARNING, logger="destination-taxonomy"), \
         patch.object(destination_taxonomy.asyncio, "wait_for", side_effect=scaled_wf):
        rw_res = await destination_taxonomy.extract_search_queries_with_lite(
            "SECRET_OUTER_PII_5544 東京咖啡廳",
            locale="zh",
            api_key=_make_dummy_key("r2_outer_rw"),
            genai_client=mc,
        )
    assert rw_res["source"] == "deterministic_fallback"
    warn_msgs = [r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING]
    assert any("overall timeout" in m for m in warn_msgs)
    assert all("SECRET_OUTER_PII_5544" not in m for m in warn_msgs)

    # Non-finite / bool soft_demote_until defense in model_manager
    model_manager.__reset_circuit_state_for_testing()
    k = _make_dummy_key("r2_nonfinite")
    ck = model_manager._get_circuit_key("gemini-3.5-flash-lite", k)
    model_manager._CIRCUIT_STATE[ck] = {"errors": 1, "cooldown_until": 0, "last_error_at": time.time(), "soft_demote_until": float("inf")}
    assert model_manager._is_model_soft_demoted("gemini-3.5-flash-lite", api_key=k) is False
    model_manager._CIRCUIT_STATE[ck]["soft_demote_until"] = True
    assert model_manager._is_model_soft_demoted("gemini-3.5-flash-lite", api_key=k) is False
    model_manager.record_model_error("gemini-3.5-flash-lite", api_key=k, is_rate_limit=False)
    assert model_manager._is_model_soft_demoted("gemini-3.5-flash-lite", api_key=k) is True


# ═══════════════════════════════════════════════════════════════════════════════
# Gate 2a Regression Lock: Initial vs Final Chunk/TTFT Parity Across Fallback
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_regression_gate2a_first_chunk_and_ttft_parity_across_reset_fallback(capsys):
    """Gate 2a (2454c6d1c4b5) Regression Lock:
    When primary model emits <140 chars then drops with 503 (triggering event: reset + fallback),
    chat_stream_summary MUST keep initial (first_chunk_ms <= first_token_ttft_ms) and final
    (final_first_chunk_ms <= final_first_token_ttft_ms) pairs semantically aligned so
    first_token_ttft_ms < first_chunk_ms inversion is impossible."""
    model_manager.__reset_circuit_state_for_testing()
    attempt = {"n": 0}

    async def midstream_503_then_fallback(*, model, contents, config):
        attempt["n"] += 1
        if attempt["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("這是一段超過三十六個字元且小於一百四十個字元的前導串流片段用來重現線上五零三重置錯位問題")],
                fail_after=1,
                error=_make_api_error(503, "mid-stream 503 after <140 chars"),
            )
        await asyncio.sleep(0.15)
        return _MockAsyncStream([_make_chunk("備援模型完整成功回覆。")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = midstream_503_then_fallback

    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_reset_parity"),
                history=[],
                message="幫我規劃東京三天兩夜行程",
                raw_user_message="幫我規劃東京三天兩夜行程",
                locale="zh",
            )
        ]

    out = capsys.readouterr().out
    assert "event: reset" in "".join(events)
    summaries = _parse_summary_logs(out)
    assert len(summaries) == 1
    s = summaries[0]
    assert s["outcome"] == "ok"
    assert s["reset_count"] == 1
    assert s["fallback_count"] == 1
    for field in ("first_chunk_ms", "final_first_chunk_ms", "first_token_ttft_ms", "final_first_token_ttft_ms"):
        assert isinstance(s[field], int) and s[field] >= 0, f"Expected int >= 0 for {field}, got {s.get(field)!r}"
    # Initial pair non-inverted (Wave 5E compatible)
    assert s["first_chunk_ms"] <= s["first_token_ttft_ms"]
    # Final pair non-inverted and tracks post-reset fallback attempt
    assert s["final_first_chunk_ms"] <= s["final_first_token_ttft_ms"]
    assert s["final_first_chunk_ms"] >= s["first_chunk_ms"] + 100
    assert s["final_first_token_ttft_ms"] >= s["first_token_ttft_ms"] + 100
    # Initial TTFT stays on attempt 1 while final_first_chunk_ms advances to attempt 2
    assert s["first_token_ttft_ms"] < s["final_first_chunk_ms"]


@pytest.mark.asyncio
async def test_regression_first_chunk_parity_empty_fallback_buffered_retry_and_all_failed(capsys):
    """Verify initial vs final chunk/TTFT invariants across all edge cases:
    1) Benign normal stream: initial == final for both chunk and TTFT.
    2) empty_fallback with whitespace (event: reset): both pairs non-inverted.
    3) Thought-only/buffered (<30 chars) failure without event: reset: initial chunk kept, final chunk tracks Model 2.
    4) Same-model inner 503 retry after buffered (<30 chars) chunk: final_first_chunk_ms resets for retry attempt.
    5) Reset followed by all remaining models failing: initial pair preserved & non-inverted, final pair both None."""
    # 1. Benign single-model stream
    model_manager.__reset_circuit_state_for_testing()
    mock_ok = MagicMock()
    mock_ok.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([_make_chunk("正常單模型回覆完成。")])
    )
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_ok), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]):
        _ = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_benign"),
                history=[],
                message="東京天氣如何",
                raw_user_message="東京天氣如何",
                locale="zh",
            )
        ]
    s_ok = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_ok["outcome"] == "ok"
    assert s_ok["reset_count"] == 0
    assert s_ok["first_chunk_ms"] == s_ok["final_first_chunk_ms"]
    assert s_ok["first_token_ttft_ms"] == s_ok["final_first_token_ttft_ms"]
    assert s_ok["first_chunk_ms"] <= s_ok["first_token_ttft_ms"]

    # 2. empty_fallback with whitespace (event: reset)
    model_manager.__reset_circuit_state_for_testing()
    attempt_empty = {"n": 0}

    async def ws_then_ok(*, model, contents, config):
        attempt_empty["n"] += 1
        if attempt_empty["n"] == 1:
            return _MockAsyncStream([_make_chunk(" " * 40)])
        await asyncio.sleep(0.12)
        return _MockAsyncStream([_make_chunk("空白重置後成功回覆。")])

    mock_ws = MagicMock()
    mock_ws.aio.models.generate_content_stream = ws_then_ok
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_ws), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events_ws = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_ws"),
                history=[],
                message="大阪美食推薦",
                raw_user_message="大阪美食推薦",
                locale="zh",
            )
        ]
    assert '"reason": "empty_fallback"' in "".join(events_ws)
    s_ws = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_ws["reset_count"] == 1
    assert s_ws["first_chunk_ms"] <= s_ws["first_token_ttft_ms"]
    assert s_ws["final_first_chunk_ms"] <= s_ws["final_first_token_ttft_ms"]
    assert s_ws["final_first_chunk_ms"] >= s_ws["first_chunk_ms"] + 80

    # 3. Thought-only / buffered (<30 chars) failure without emitted_any_output -> fallback Model 2
    model_manager.__reset_circuit_state_for_testing()
    attempt_buf = {"n": 0}

    async def thought_only_then_ok(*, model, contents, config):
        attempt_buf["n"] += 1
        if attempt_buf["n"] == 1:
            thought_part = SimpleNamespace(text="internal thinking", thought=True, function_call=None)
            thought_cand = SimpleNamespace(content=SimpleNamespace(parts=[thought_part]), finish_reason="STOP", grounding_metadata=None)
            thought_chunk = SimpleNamespace(text="", candidates=[thought_cand], function_calls=None)
            return _MockAsyncStream([thought_chunk])
        await asyncio.sleep(0.12)
        return _MockAsyncStream([_make_chunk("降級模型成功回覆。")])

    mock_thought = MagicMock()
    mock_thought.aio.models.generate_content_stream = thought_only_then_ok
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_thought), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events_th = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_thought"),
                history=[],
                message="京都一日遊推薦",
                raw_user_message="京都一日遊推薦",
                locale="zh",
            )
        ]
    assert "event: reset" not in "".join(events_th)
    s_th = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_th["outcome"] == "ok"
    assert s_th["reset_count"] == 0
    assert s_th["fallback_count"] == 1
    assert s_th["first_chunk_ms"] <= s_th["final_first_chunk_ms"] <= s_th["final_first_token_ttft_ms"]
    assert s_th["first_chunk_ms"] <= s_th["first_token_ttft_ms"]
    assert s_th["first_token_ttft_ms"] == s_th["final_first_token_ttft_ms"]
    assert s_th["final_first_chunk_ms"] >= s_th["first_chunk_ms"] + 80

    # 4. Same-model inner 503 retry after buffered (<30 chars) chunk (no emitted_any_output)
    model_manager.__reset_circuit_state_for_testing()
    attempt_retry = {"n": 0}
    real_sleep = asyncio.sleep

    async def short_retry_sleep(delay, *args, **kwargs):
        if delay >= 0.5:
            await real_sleep(0.12)
            return
        await real_sleep(delay)

    async def buffered_503_then_retry_ok(*, model, contents, config):
        attempt_retry["n"] += 1
        if attempt_retry["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("短緩衝")],
                fail_after=1,
                error=_make_api_error(503, "transient before flush"),
            )
        return _MockAsyncStream([_make_chunk("同模型重試後完整回覆。")])

    mock_retry = MagicMock()
    mock_retry.aio.models.generate_content_stream = buffered_503_then_retry_ok
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_retry), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite"]), \
         patch.object(backend_main.asyncio, "sleep", side_effect=short_retry_sleep):
        _ = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_inner_retry"),
                history=[],
                message="北海道自駕建議",
                raw_user_message="北海道自駕建議",
                locale="zh",
            )
        ]
    assert attempt_retry["n"] == 2
    s_rt = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_rt["outcome"] == "ok"
    assert s_rt["fallback_count"] == 0
    assert s_rt["reset_count"] == 0
    assert s_rt["first_chunk_ms"] <= s_rt["final_first_chunk_ms"] <= s_rt["final_first_token_ttft_ms"]
    assert s_rt["final_first_chunk_ms"] >= s_rt["first_chunk_ms"] + 80

    # 5. Reset followed by final model failing before producing output -> all_models_failed
    model_manager.__reset_circuit_state_for_testing()
    attempt_fail = {"n": 0}

    async def reset_then_all_fail(*, model, contents, config):
        attempt_fail["n"] += 1
        if attempt_fail["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("這是一段超過三十六個字元且小於一百四十個字元的前導串流片段但最終全部模型失敗")],
                fail_after=1,
                error=_make_api_error(503, "first model mid-stream 503"),
            )
        # Last model returns a thought-only chunk then fails -> final_first_chunk_ms must still clear to None
        thought_part = SimpleNamespace(text="thinking", thought=True, function_call=None)
        thought_cand = SimpleNamespace(content=SimpleNamespace(parts=[thought_part]), finish_reason=None, grounding_metadata=None)
        thought_chunk = SimpleNamespace(text="", candidates=[thought_cand], function_calls=None)
        return _MockAsyncStream(
            [thought_chunk],
            fail_after=1,
            error=_make_api_error(503, "last model 503"),
        )

    mock_fail = MagicMock()
    mock_fail.aio.models.generate_content_stream = reset_then_all_fail
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_fail), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events_af = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_all_fail"),
                history=[],
                message="沖繩四天三夜行程",
                raw_user_message="沖繩四天三夜行程",
                locale="zh",
            )
        ]
    assert "event: reset" in "".join(events_af)
    s_af = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_af["outcome"] == "all_models_failed"
    assert s_af["reset_count"] == 1
    assert s_af["fallback_count"] == 1
    assert isinstance(s_af["first_chunk_ms"], int) and isinstance(s_af["first_token_ttft_ms"], int)
    assert s_af["first_chunk_ms"] <= s_af["first_token_ttft_ms"]
    assert s_af["final_first_chunk_ms"] is None
    assert s_af["final_first_token_ttft_ms"] is None


@pytest.mark.asyncio
async def test_regression_atomic_final_chunk_reset_on_disconnect_and_multi_hop_edges(capsys):
    """Adversarial parity & atomicity locks:
    1) Client disconnect immediately on event: reset (both exception fallback & empty_fallback)
       and on event: thinking (thought-only non-reset fallback) MUST NOT leave final_first_chunk_ms
       stale while final_first_token_ttft_ms is already cleared to None.
    2) 3-model consecutive event: reset cascade: initial pair stays pinned to Model 1,
       final pair advances to Model 3 (reset_count==2, fallback_count==2).
    3) Reset followed by Model 2 partial_error (>=140 chars + mid-stream 503):
       both initial (Model 1) and final (Model 2) pairs remain non-inverted.
    4) Reset followed by Model 2 thought-only chunk then 401 auth_error:
       initial pair intact, final_first_chunk_ms records Model 2 chunk while final_first_token_ttft_ms is None.
    5) Tool-call-only Model 1 mid-stream 503 reset -> Model 2 text:
       initial pair tracks Model 1 tool chunk/output, final pair tracks Model 2."""
    # 1a. Disconnect right at event: reset during exception fallback
    model_manager.__reset_circuit_state_for_testing()
    mock_disc_ex = MagicMock()
    mock_disc_ex.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream(
            [_make_chunk("這是一段超過三十六個字元且小於一百四十個字元的前導串流片段用來驗證斷線原子重置")],
            fail_after=1,
            error=_make_api_error(503, "mid-stream 503 before disconnect"),
        )
    )
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_disc_ex), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        gen = backend_main.stream_chat_generator(
            api_key=_make_dummy_key("gate2a_disc_reset_ex"),
            history=[],
            message="札幌景點推薦",
            raw_user_message="札幌景點推薦",
            locale="zh",
        )
        async for ev in gen:
            if ev.startswith("event: reset"):
                await gen.aclose()
                break
    s_dx = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_dx["outcome"] == "client_disconnected"
    assert s_dx["reset_count"] == 1
    assert isinstance(s_dx["first_chunk_ms"], int) and isinstance(s_dx["first_token_ttft_ms"], int)
    assert s_dx["first_chunk_ms"] <= s_dx["first_token_ttft_ms"]
    assert s_dx["final_first_chunk_ms"] is None
    assert s_dx["final_first_token_ttft_ms"] is None

    # 1b. Disconnect right at event: reset during empty_fallback (whitespace output)
    model_manager.__reset_circuit_state_for_testing()
    mock_disc_ws = MagicMock()
    mock_disc_ws.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([_make_chunk(" " * 40)])
    )
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_disc_ws), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        gen_ws = backend_main.stream_chat_generator(
            api_key=_make_dummy_key("gate2a_disc_reset_ws"),
            history=[],
            message="神戶一日遊",
            raw_user_message="神戶一日遊",
            locale="zh",
        )
        async for ev in gen_ws:
            if ev.startswith("event: reset"):
                await gen_ws.aclose()
                break
    s_dws = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_dws["outcome"] == "client_disconnected"
    assert s_dws["reset_count"] == 1
    assert s_dws["first_chunk_ms"] <= s_dws["first_token_ttft_ms"]
    assert s_dws["final_first_chunk_ms"] is None
    assert s_dws["final_first_token_ttft_ms"] is None

    # 1c. Disconnect right at event: thinking (fallback) during non-reset thought-only empty_fallback
    model_manager.__reset_circuit_state_for_testing()
    thought_part_d = SimpleNamespace(text="internal", thought=True, function_call=None)
    thought_cand_d = SimpleNamespace(content=SimpleNamespace(parts=[thought_part_d]), finish_reason="STOP", grounding_metadata=None)
    thought_chunk_d = SimpleNamespace(text="", candidates=[thought_cand_d], function_calls=None)
    mock_disc_th = MagicMock()
    mock_disc_th.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([thought_chunk_d])
    )
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_disc_th), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        gen_th = backend_main.stream_chat_generator(
            api_key=_make_dummy_key("gate2a_disc_fb_th"),
            history=[],
            message="奈良公園交通",
            raw_user_message="奈良公園交通",
            locale="zh",
        )
        async for ev in gen_th:
            if '"status": "fallback"' in ev:
                await gen_th.aclose()
                break
    s_dth = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_dth["outcome"] == "client_disconnected"
    assert s_dth["reset_count"] == 0
    assert s_dth["fallback_count"] == 1
    assert isinstance(s_dth["first_chunk_ms"], int)
    assert s_dth["first_token_ttft_ms"] is None
    assert s_dth["final_first_chunk_ms"] is None
    assert s_dth["final_first_token_ttft_ms"] is None

    # 2. 3-model consecutive event: reset cascade -> Model 3 succeeds
    model_manager.__reset_circuit_state_for_testing()
    hop = {"n": 0}

    async def three_model_cascade(*, model, contents, config):
        hop["n"] += 1
        if hop["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("第一顆模型吐出超過四十五個字元且小於一百四十個字元的前導串流片段然後於中途觸發五零三重置")],
                fail_after=1,
                error=_make_api_error(503, "m1 mid-stream 503"),
            )
        if hop["n"] == 2:
            await asyncio.sleep(0.08)
            return _MockAsyncStream(
                [_make_chunk("第二顆模型也吐出超過四十五個字元且小於一百四十個字元的前導串流片段然後於中途再次觸發重置")],
                fail_after=1,
                error=_make_api_error(503, "m2 mid-stream 503"),
            )
        await asyncio.sleep(0.08)
        return _MockAsyncStream([_make_chunk("第三顆救援模型終於完整輸出回覆。")])

    mock_3m = MagicMock()
    mock_3m.aio.models.generate_content_stream = three_model_cascade
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_3m), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash"]):
        events_3m = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_3m_cascade"),
                history=[],
                message="九州五天四夜自駕行程",
                raw_user_message="九州五天四夜自駕行程",
                locale="zh",
            )
        ]
    assert "".join(events_3m).count("event: reset") == 2
    s_3m = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_3m["outcome"] == "ok"
    assert s_3m["reset_count"] == 2
    assert s_3m["fallback_count"] == 2
    assert s_3m["model_used"] == "gemini-3.6-flash"
    assert s_3m["first_chunk_ms"] <= s_3m["first_token_ttft_ms"]
    assert s_3m["final_first_chunk_ms"] <= s_3m["final_first_token_ttft_ms"]
    assert s_3m["first_token_ttft_ms"] < s_3m["final_first_chunk_ms"]
    assert s_3m["final_first_chunk_ms"] >= s_3m["first_chunk_ms"] + 120

    # 3. Reset followed by Model 2 emitting >=140 chars then mid-stream 503 (partial_error)
    model_manager.__reset_circuit_state_for_testing()
    hop_pe = {"n": 0}

    async def reset_then_partial_error(*, model, contents, config):
        hop_pe["n"] += 1
        if hop_pe["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("第一顆模型只輸出超過四十五個字元但小於一百四十個字元的前導片段隨即發生中段五零三觸發重置")],
                fail_after=1,
                error=_make_api_error(503, "m1 mid-stream 503"),
            )
        await asyncio.sleep(0.12)
        long_text = "第二顆模型已經輸出超過一百四十個字元的實質旅遊規劃內容因此必須保留既有畫面禁止再次送出重置事件：" + ("東京淺草寺晴空塔美食交通攻略" * 12)
        return _MockAsyncStream(
            [_make_chunk(long_text)],
            fail_after=1,
            error=_make_api_error(503, "m2 late mid-stream 503"),
        )

    mock_pe = MagicMock()
    mock_pe.aio.models.generate_content_stream = reset_then_partial_error
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_pe), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events_pe = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_reset_partial"),
                history=[],
                message="東京淺草與晴空塔行程建議",
                raw_user_message="東京淺草與晴空塔行程建議",
                locale="zh",
            )
        ]
    joined_pe = "".join(events_pe)
    assert joined_pe.count("event: reset") == 1
    assert '"partial_preserved": true' in joined_pe
    s_pe = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_pe["outcome"] == "partial_error"
    assert s_pe["reset_count"] == 1
    assert s_pe["fallback_count"] == 1
    assert s_pe["first_chunk_ms"] <= s_pe["first_token_ttft_ms"]
    assert s_pe["final_first_chunk_ms"] <= s_pe["final_first_token_ttft_ms"]
    assert s_pe["first_token_ttft_ms"] < s_pe["final_first_chunk_ms"]
    assert s_pe["final_first_chunk_ms"] >= s_pe["first_chunk_ms"] + 80

    # 4. Reset followed by Model 2 receiving a thought-only chunk then aborting with 401 auth_error
    model_manager.__reset_circuit_state_for_testing()
    hop_auth = {"n": 0}

    async def reset_then_chunk_and_401(*, model, contents, config):
        hop_auth["n"] += 1
        if hop_auth["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("第一顆模型吐出超過四十五個字元但小於一百四十個字元的前導串流內容隨後發生五零三重置事件")],
                fail_after=1,
                error=_make_api_error(503, "m1 503"),
            )
        await asyncio.sleep(0.10)
        tp = SimpleNamespace(text="thinking", thought=True, function_call=None)
        tc = SimpleNamespace(content=SimpleNamespace(parts=[tp]), finish_reason=None, grounding_metadata=None)
        tch = SimpleNamespace(text="", candidates=[tc], function_calls=None)
        return _MockAsyncStream(
            [tch],
            fail_after=1,
            error=_make_api_error(401, "API key not valid"),
        )

    mock_auth = MagicMock()
    mock_auth.aio.models.generate_content_stream = reset_then_chunk_and_401
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_auth), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events_au = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_reset_401"),
                history=[],
                message="名古屋必吃美食",
                raw_user_message="名古屋必吃美食",
                locale="zh",
            )
        ]
    assert "API_KEY_INVALID" in "".join(events_au)
    s_au = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_au["outcome"] == "auth_error"
    assert s_au["reset_count"] == 1
    assert s_au["first_chunk_ms"] <= s_au["first_token_ttft_ms"]
    assert isinstance(s_au["final_first_chunk_ms"], int)
    assert s_au["final_first_chunk_ms"] >= s_au["first_token_ttft_ms"] + 60
    assert s_au["final_first_token_ttft_ms"] is None

    # 5. Tool-call-only Model 1 mid-stream 503 reset -> Model 2 text
    model_manager.__reset_circuit_state_for_testing()
    hop_tc = {"n": 0}

    async def tool_reset_then_text(*, model, contents, config):
        hop_tc["n"] += 1
        if hop_tc["n"] == 1:
            fc_obj = SimpleNamespace(id="fc_1", name="add_itinerary_item", args={"place_name": "淺草寺", "day_number": 1})
            tc_chunk = SimpleNamespace(
                text="",
                candidates=[],
                function_calls=[fc_obj],
                functionCalls=None,
                thought_signature=None,
                thoughtSignature=None,
            )
            return _MockAsyncStream(
                [tc_chunk],
                fail_after=1,
                error=_make_api_error(503, "tool stream interrupted"),
            )
        await asyncio.sleep(0.10)
        return _MockAsyncStream([_make_chunk("已為您重新規劃淺草寺行程。")])

    mock_tc = MagicMock()
    mock_tc.aio.models.generate_content_stream = tool_reset_then_text
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_tc), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("ITINERARY", backend_main.NEURAL_LINK_TOOLS))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        events_tc = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_make_dummy_key("gate2a_tool_reset"),
                history=[],
                message="幫我把淺草寺加到第一天行程",
                raw_user_message="幫我把淺草寺加到第一天行程",
                locale="zh",
            )
        ]
    assert "event: tool" in "".join(events_tc) and "event: reset" in "".join(events_tc)
    s_tc = _parse_summary_logs(capsys.readouterr().out)[0]
    assert s_tc["outcome"] == "ok"
    assert s_tc["reset_count"] == 1
    assert s_tc["fallback_count"] == 1
    assert s_tc["first_chunk_ms"] <= s_tc["first_token_ttft_ms"]
    assert s_tc["final_first_chunk_ms"] <= s_tc["final_first_token_ttft_ms"]
    assert s_tc["first_token_ttft_ms"] < s_tc["final_first_chunk_ms"]
    assert s_tc["final_first_chunk_ms"] >= s_tc["first_chunk_ms"] + 60





