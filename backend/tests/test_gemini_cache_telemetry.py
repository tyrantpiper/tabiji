"""Slice A2: Gemini Implicit Caching `usage_metadata` Telemetry Verification Suite.

Covers:
1. `_extract_usage_token_counts`: SDK objects, dicts, None, bool/negative/float/string/MagicMock rejection.
2. `_finalize_usage_telemetry`: Proto3 omitted zero normalization (zero survivorship bias),
   prompt==0 / cached>prompt / prompt is None, and strict RFC 8259 JSON (`allow_nan=False`).
3. `model_manager._extract_response`: propagates `usage_metadata` internally.
4. `/api/chat/stream`: progressive chunk accumulation, all 3 atomic reset points
   (inner while-loop retry, empty_fallback, outer except fallback), and `partial_error` retention.
5. Non-streaming `/api/chat`: emits 4 telemetry fields in `chat_sync_summary` while NEVER
   exposing them in the returned HTTP JSON response body.
6. Benign security control: CSPRNG `salt` `<user_input_{salt}>` boundary remains untouched.
"""

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from google.genai.errors import APIError

import main as backend_main
from services import model_manager
from utils import deps

_DUMMY_KEY_PREFIX = "AIza" + "Sy"


class _MockAsyncStream:
    def __init__(self, chunks, *, fail_after=None, error=None):
        self._chunks = list(chunks)
        self._fail_after = fail_after
        self._error = error
        self._idx = 0

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self._fail_after is not None and self._idx >= self._fail_after:
            raise self._error
        if self._idx >= len(self._chunks):
            raise StopAsyncIteration
        item = self._chunks[self._idx]
        self._idx += 1
        return item


def _make_chunk(text="", usage_metadata=None):
    part = SimpleNamespace(text=text) if text else None
    parts = [part] if part is not None else []
    cand = SimpleNamespace(content=SimpleNamespace(parts=parts), grounding_metadata=None)
    return SimpleNamespace(
        candidates=[cand],
        text=text,
        function_calls=None,
        usage_metadata=usage_metadata,
    )


def _make_api_error(code: int, message: str = "err"):
    return APIError(code, {"error": {"message": message, "status": "UNAVAILABLE"}})


def _extract_json_logs(stdout_text: str, event_name: str):
    results = []
    for line in stdout_text.splitlines():
        s = line.strip()
        if not s.startswith("{") or f'"{event_name}"' not in s:
            continue
        try:
            obj = json.loads(s)
        except Exception:
            continue
        if isinstance(obj, dict) and obj.get("event") == event_name:
            results.append(obj)
    return results


def test_extract_usage_token_counts_sdk_dict_and_strict_type_guards():
    # SDK object
    sdk_meta = SimpleNamespace(
        prompt_token_count=2048,
        cached_content_token_count=1024,
        candidates_token_count=256,
    )
    assert backend_main._extract_usage_token_counts(sdk_meta) == (2048, 1024, 256)

    # Dict
    dict_meta = {
        "prompt_token_count": 500,
        "cached_content_token_count": 0,
        "candidates_token_count": 42,
    }
    assert backend_main._extract_usage_token_counts(dict_meta) == (500, 0, 42)

    # None
    assert backend_main._extract_usage_token_counts(None) == (None, None, None)

    # Reject bool (isinstance(True, int) is True in Python), negative, float, str, MagicMock
    bad_meta = {
        "prompt_token_count": True,
        "cached_content_token_count": -5,
        "candidates_token_count": 12.5,
    }
    assert backend_main._extract_usage_token_counts(bad_meta) == (None, None, None)

    bad_sdk = SimpleNamespace(
        prompt_token_count=False,
        cached_content_token_count="100",
        candidates_token_count=MagicMock(),
    )
    assert backend_main._extract_usage_token_counts(bad_sdk) == (None, None, None)

    # MagicMock response with auto-generated MagicMock usage_metadata must safely yield None
    assert backend_main._extract_usage_token_counts(MagicMock()) == (None, None, None)

    # Pathological SDK object whose __getattr__ raises must NEVER crash chat telemetry
    class _BrokenMeta:
        def __getattr__(self, _name):
            raise RuntimeError("corrupted proto descriptor")

    assert backend_main._extract_usage_token_counts(_BrokenMeta()) == (None, None, None)


def test_finalize_usage_telemetry_proto3_zero_normalization_and_edge_cases():
    # Standard cache hit
    res = backend_main._finalize_usage_telemetry(2000, 1500, 120)
    assert res == {
        "prompt_tokens": 2000,
        "cached_tokens": 1500,
        "output_tokens": 120,
        "cache_hit_ratio": 0.75,
    }

    # Proto3 omits 0-value cached_content_token_count -> MUST normalize to 0 and ratio 0.0 (no survivorship bias)
    res_proto3_zero = backend_main._finalize_usage_telemetry(1800, None, 95)
    assert res_proto3_zero == {
        "prompt_tokens": 1800,
        "cached_tokens": 0,
        "output_tokens": 95,
        "cache_hit_ratio": 0.0,
    }

    # prompt_tokens == 0 -> no ZeroDivisionError, ratio is None
    res_zero_prompt = backend_main._finalize_usage_telemetry(0, None, 0)
    assert res_zero_prompt == {
        "prompt_tokens": 0,
        "cached_tokens": 0,
        "output_tokens": 0,
        "cache_hit_ratio": None,
    }

    # cached > prompt -> clamped to 1.0
    res_clamped = backend_main._finalize_usage_telemetry(1000, 1400, 50)
    assert res_clamped["cache_hit_ratio"] == 1.0
    assert res_clamped["cached_tokens"] == 1400

    # prompt_tokens is None -> cached_tokens & cache_hit_ratio MUST be None
    res_no_prompt = backend_main._finalize_usage_telemetry(None, 500, 30)
    assert res_no_prompt == {
        "prompt_tokens": None,
        "cached_tokens": None,
        "output_tokens": 30,
        "cache_hit_ratio": None,
    }

    # Strict JSON encoding check
    for payload in (res, res_proto3_zero, res_zero_prompt, res_clamped, res_no_prompt):
        encoded = json.dumps(payload, allow_nan=False)
        assert isinstance(json.loads(encoded), dict)


def test_model_manager_extract_response_preserves_usage_metadata():
    usage = SimpleNamespace(prompt_token_count=400, cached_content_token_count=200, candidates_token_count=80)
    resp = _make_chunk("Hello Tokyo", usage_metadata=usage)
    extracted = model_manager._extract_response(resp, "gemini-3.1-flash-lite")
    assert extracted["text"] == "Hello Tokyo"
    assert extracted["usage_metadata"] is usage

    resp_no_usage = SimpleNamespace(candidates=[], text="Fallback")
    extracted_none = model_manager._extract_response(resp_no_usage, "gemini-3.1-flash-lite")
    assert extracted_none["usage_metadata"] is None


@pytest.mark.asyncio
async def test_stream_progressive_usage_metadata_and_proto3_zero(capsys):
    model_manager.__reset_circuit_state_for_testing()

    # Case 1: Progressive chunks (chunk 1 has prompt+cached, chunk 2 has output, chunk 3 has None)
    async def progressive_stream(*, model, contents, config):
        return _MockAsyncStream([
            _make_chunk("東京", usage_metadata=SimpleNamespace(prompt_token_count=1600, cached_content_token_count=1200, candidates_token_count=None)),
            _make_chunk("必去淺草寺與晴空塔。", usage_metadata=SimpleNamespace(prompt_token_count=None, cached_content_token_count=None, candidates_token_count=88)),
            _make_chunk("祝旅途愉快！", usage_metadata=None),
        ])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = progressive_stream

    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "TelemetryProgTest1234567890",
                history=[],
                message="東京推薦景點",
                raw_user_message="東京推薦景點",
                locale="zh",
            )
        ]

    assert "event: done" in "".join(events)
    summaries = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")
    assert len(summaries) == 1
    s = summaries[0]
    assert s["outcome"] == "ok"
    assert s["prompt_tokens"] == 1600
    assert s["cached_tokens"] == 1200
    assert s["output_tokens"] == 88
    assert s["cache_hit_ratio"] == 0.75

    # Case 2: Proto3 omitted zero cached_content_token_count=None -> cached_tokens=0, cache_hit_ratio=0.0
    async def proto3_zero_stream(*, model, contents, config):
        return _MockAsyncStream([
            _make_chunk("沒有快取命中的回覆。", usage_metadata={"prompt_token_count": 900, "candidates_token_count": 30}),
        ])

    mock_client.aio.models.generate_content_stream = proto3_zero_stream
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        _ = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "TelemetryZeroTest1234567890",
                history=[],
                message="大阪推薦",
                raw_user_message="大阪推薦",
                locale="zh",
            )
        ]

    summaries2 = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")
    assert len(summaries2) == 1
    assert summaries2[0]["prompt_tokens"] == 900
    assert summaries2[0]["cached_tokens"] == 0
    assert summaries2[0]["output_tokens"] == 30
    assert summaries2[0]["cache_hit_ratio"] == 0.0


@pytest.mark.asyncio
async def test_stream_all_three_reset_points_and_partial_error_retention(capsys):
    model_manager.__reset_circuit_state_for_testing()
    mock_client = MagicMock()

    # 1) Reset point 1: inner while True retry (429 after empty chunk with usage -> retry succeeds with clean counts)
    inner_attempts = {"n": 0}

    async def inner_retry_stream(*, model, contents, config):
        inner_attempts["n"] += 1
        if inner_attempts["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("", usage_metadata={"prompt_token_count": 9999, "cached_content_token_count": 8888, "candidates_token_count": 1})],
                fail_after=1,
                error=_make_api_error(429, "rate limited retry in 0.1s"),
            )
        return _MockAsyncStream([
            _make_chunk("重試後成功的回覆。", usage_metadata={"prompt_token_count": 500, "cached_content_token_count": 250, "candidates_token_count": 40}),
        ])

    mock_client.aio.models.generate_content_stream = inner_retry_stream
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        _ = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "TelemetryReset1Test12345678",
                history=[],
                message="京都一日遊",
                raw_user_message="京都一日遊",
                locale="zh",
            )
        ]

    s1 = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")[-1]
    assert inner_attempts["n"] == 2
    assert s1["prompt_tokens"] == 500
    assert s1["cached_tokens"] == 250
    assert s1["output_tokens"] == 40
    assert s1["cache_hit_ratio"] == 0.5

    # 2) Reset point 2: empty_fallback (model 1 returns thought-only/empty with usage -> model 2 succeeds with None usage)
    empty_attempts = {"n": 0}

    async def empty_fallback_stream(*, model, contents, config):
        empty_attempts["n"] += 1
        if empty_attempts["n"] == 1:
            return _MockAsyncStream([
                _make_chunk("   ", usage_metadata={"prompt_token_count": 7777, "cached_content_token_count": 7000, "candidates_token_count": 5}),
            ])
        return _MockAsyncStream([
            _make_chunk("備援模型正常回答。", usage_metadata=None),
        ])

    mock_client.aio.models.generate_content_stream = empty_fallback_stream
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        _ = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "TelemetryReset2Test12345678",
                history=[],
                message="福岡拉麵",
                raw_user_message="福岡拉麵",
                locale="zh",
            )
        ]

    s2 = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")[-1]
    assert empty_attempts["n"] == 2
    assert s2["fallback_count"] == 1
    assert s2["prompt_tokens"] is None
    assert s2["cached_tokens"] is None
    assert s2["output_tokens"] is None
    assert s2["cache_hit_ratio"] is None

    # 3) Reset point 3: outer except fallback (<140 chars emitted + usage -> 503 -> fallback to model 2)
    outer_attempts = {"n": 0}

    async def outer_except_fallback_stream(*, model, contents, config):
        outer_attempts["n"] += 1
        if outer_attempts["n"] == 1:
            return _MockAsyncStream(
                [_make_chunk("這是一段超過三十六個字元且小於一百四十個字元的前導串流片段用來驗證外層異常降級時遙測原子重置", usage_metadata={"prompt_token_count": 6666, "cached_content_token_count": 3333, "candidates_token_count": 20})],
                fail_after=1,
                error=_make_api_error(503, "mid-stream drop"),
            )
        return _MockAsyncStream([
            _make_chunk("第二模型完整回覆。", usage_metadata={"prompt_token_count": 1000, "cached_content_token_count": 400, "candidates_token_count": 60}),
        ])

    mock_client.aio.models.generate_content_stream = outer_except_fallback_stream
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]):
        _ = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "TelemetryReset3Test12345678",
                history=[],
                message="札幌行程",
                raw_user_message="札幌行程",
                locale="zh",
            )
        ]

    s3 = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")[-1]
    assert outer_attempts["n"] == 2
    assert s3["reset_count"] == 1
    assert s3["prompt_tokens"] == 1000
    assert s3["cached_tokens"] == 400
    assert s3["output_tokens"] == 60
    assert s3["cache_hit_ratio"] == 0.4

    # 4) partial_error retention: >= 140 chars emitted + usage then timeout -> retains observed counts!
    long_text = (
        "這是一段超過一百四十個字元的東京深度旅遊行程規劃說明，涵蓋淺草寺、晴空塔、上野公園、明治神宮、表參道、澀谷十字路口與新宿御苑，"
        "第二天安排築地場外市場海鮮早餐、銀座精品街漫步、東京車站一番街伴手禮採購與六本木之丘展望台欣賞夜景，第三天安排鎌倉江之島海岸線與橫濱紅磚倉庫，"
        "確保在串流中途發生逾時中斷時系統保留已呈現給使用者的內容並同步保留已觀測到的快取遙測數值，絕不歸零。"
    )
    assert len(long_text) >= backend_main._STREAM_PRESERVE_PARTIAL_MIN_CHARS + 35

    async def partial_error_stream(*, model, contents, config):
        return _MockAsyncStream(
            [
                _make_chunk(long_text, usage_metadata={"prompt_token_count": 2500, "cached_content_token_count": 2000, "candidates_token_count": 150}),
            ],
            fail_after=1,
            error=asyncio.TimeoutError("mid-stream timeout"),
        )

    mock_client.aio.models.generate_content_stream = partial_error_stream
    capsys.readouterr()
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        events_partial = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "TelemetryPartialTest1234567",
                history=[],
                message="東京五天四夜",
                raw_user_message="東京五天四夜",
                locale="zh",
            )
        ]

    assert '"partial_preserved": true' in "".join(events_partial)
    s4 = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")[-1]
    assert s4["outcome"] == "partial_error"
    assert s4["prompt_tokens"] == 2500
    assert s4["cached_tokens"] == 2000
    assert s4["output_tokens"] == 150
    assert s4["cache_hit_ratio"] == 0.8


def test_sync_chat_emits_usage_telemetry_in_log_only_never_in_http_response(capsys):
    tc = TestClient(backend_main.app)
    backend_main.app.dependency_overrides[deps.get_verified_user] = lambda: "00000000-0000-4000-8000-000000000099"
    try:
        capsys.readouterr()
        usage_obj = SimpleNamespace(
            prompt_token_count=3000,
            cached_content_token_count=1800,
            candidates_token_count=210,
        )
        with patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", AsyncMock(return_value={
                 "text": "東京三天兩夜建議從淺草開始。",
                 "raw_parts": [{"text": "東京三天兩夜建議從淺草開始。"}],
                 "model_used": "gemini-3.1-flash-lite",
                 "grounding_metadata": None,
                 "usage_metadata": usage_obj,
             })):
            resp = tc.post(
                "/api/chat",
                json={"message": "東京三天兩夜推薦", "locale": "zh"},
                headers={"X-Gemini-API-Key": _DUMMY_KEY_PREFIX + "SyncTelemetryTest_DummyOnly_00000"},
            )
        assert resp.status_code == 200
        body = resp.json()
        # Telemetry MUST NEVER leak into HTTP response payload
        for forbidden_key in ("usage_metadata", "prompt_tokens", "cached_tokens", "output_tokens", "cache_hit_ratio"):
            assert forbidden_key not in body
    finally:
        backend_main.app.dependency_overrides.clear()

    sync_logs = _extract_json_logs(capsys.readouterr().out, "chat_sync_summary")
    assert len(sync_logs) >= 1
    last_sync = sync_logs[-1]
    assert last_sync["outcome"] == "ok"
    assert last_sync["prompt_tokens"] == 3000
    assert last_sync["cached_tokens"] == 1800
    assert last_sync["output_tokens"] == 210
    assert last_sync["cache_hit_ratio"] == 0.6


def test_benign_control_csprng_salt_prompt_injection_boundary_preserved():
    main_src = Path(backend_main.__file__).read_text(encoding="utf-8")
    assert main_src.count('salt = \'\'.join(secrets.choice(string.ascii_letters + string.digits) for _ in range(8))') == 2
    assert main_src.count('safe_message = f"<user_input_{salt}>\\n') == 2
    assert main_src.count('</user_input_{salt}>') >= 2


@pytest.mark.asyncio
async def test_stream_survives_chunk_raising_usage_metadata_property(capsys):
    model_manager.__reset_circuit_state_for_testing()

    class _RaisingUsageChunk:
        def __init__(self, text: str):
            part = SimpleNamespace(text=text, thought=False, function_call=None)
            self.candidates = [SimpleNamespace(content=SimpleNamespace(parts=[part]), grounding_metadata=None)]
            self.text = text

        @property
        def usage_metadata(self):
            raise RuntimeError("Malformed SDK usage_metadata descriptor")

    async def raising_stream(*, model, contents, config):
        return _MockAsyncStream([_RaisingUsageChunk("正常推薦京都清水寺。")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = raising_stream
    capsys.readouterr()

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("CHAT", []))), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=_DUMMY_KEY_PREFIX + "RaisingUsageChunkTest12345",
                history=[],
                message="京都推薦",
                raw_user_message="京都推薦",
                locale="zh",
            )
        ]

    joined = "".join(events)
    assert "event: done" in joined
    decoded_texts = [
        json.loads(line[6:]).get("text", "")
        for ev in events
        for line in ev.splitlines()
        if line.startswith("data: ")
    ]
    assert any("正常推薦京都清水寺" in t for t in decoded_texts)
    summaries = _extract_json_logs(capsys.readouterr().out, "chat_stream_summary")
    assert len(summaries) == 1
    assert summaries[0]["outcome"] == "ok"
    assert summaries[0]["prompt_tokens"] is None
    assert summaries[0]["cached_tokens"] is None
    assert summaries[0]["cache_hit_ratio"] is None
