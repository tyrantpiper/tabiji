# -*- coding: utf-8 -*-
"""
Step 2 (C1) Test Suite: 0ms World Time Resolution & Dual-Endpoint Chat Pipeline
Covers:
- Expanded city/country timezone map & non-colliding keyword guard
- query_world_time() 8-key backward compatibility + matched flag
- resolve_world_time_context(): dual-city DST diff, single-city + client_timezone diff,
  implicit vs unknown explicit city, Title-Case English display_name, schedule/hours
  exclusions, bare '時間' negative control, compound secondary-intent detection
- /api/chat/stream & /api/chat integration: [CURRENT TIME] injection, thinking event,
  web-search & price-task shortcutting, tool unloading, attached-image tool preservation,
  and delimiter neutralization
"""

import base64
import json
import time
from unittest.mock import AsyncMock, MagicMock, patch

import jwt
import pytest
from fastapi.testclient import TestClient

import main as backend_main
from services import temporal_service
from services.temporal_service import (
    DESTINATION_TIMEZONE_MAP,
    FALLBACK_OFFSETS,
    query_world_time,
    resolve_world_time_context,
)
from utils.deps import get_session_secret

DUMMY_KEY = "AIzaSy-test-world-time-c1-key-00000000000"
TEST_USER_ID = "00000000-0000-4000-8000-0000000000c1"
client = TestClient(backend_main.app)


def _make_auth_headers() -> dict:
    now = int(time.time())
    token = jwt.encode(
        {"sub": TEST_USER_ID, "iss": "tabiji-core", "iat": now, "exp": now + 3600, "type": "device_session"},
        get_session_secret(),
        algorithm="HS256",
    )
    return {
        "X-Gemini-API-Key": DUMMY_KEY,
        "Authorization": f"Bearer {token}",
    }


def _extract_thinking_thoughts(events) -> list[str]:
    thoughts = []
    for ev in events:
        if "event: thinking" in ev and "data: " in ev:
            for line in ev.splitlines():
                if line.startswith("data: "):
                    try:
                        payload = json.loads(line[6:])
                        if isinstance(payload, dict) and payload.get("thought"):
                            thoughts.append(payload["thought"])
                    except Exception:
                        pass
    return thoughts


class _MockAsyncStream:
    def __init__(self, chunks):
        self._chunks = list(chunks)

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self._chunks:
            raise StopAsyncIteration
        return self._chunks.pop(0)


def _make_text_chunk(text: str):
    chunk = MagicMock(spec=["text", "thought", "candidates"])
    chunk.text = text
    chunk.thought = None
    chunk.candidates = []
    return chunk


def test_expanded_timezone_map_coverage_and_no_colliding_keys():
    # High-frequency added cities & English mirror keys
    expected_zones = {
        "dubai": "Asia/Dubai",
        "杜拜": "Asia/Dubai",
        "reykjavik": "Atlantic/Reykjavik",
        "雷克雅維克": "Atlantic/Reykjavik",
        "vancouver": "America/Vancouver",
        "toronto": "America/Toronto",
        "montreal": "America/Toronto",
        "chicago": "America/Chicago",
        "las vegas": "America/Los_Angeles",
        "boston": "America/New_York",
        "prague": "Europe/Prague",
        "vienna": "Europe/Vienna",
        "lisbon": "Europe/Lisbon",
        "istanbul": "Europe/Istanbul",
        "cairo": "Africa/Cairo",
        "manila": "Asia/Manila",
        "phuket": "Asia/Bangkok",
        "shanghai": "Asia/Shanghai",
        "beijing": "Asia/Shanghai",
        "shenzhen": "Asia/Shanghai",
        "edinburgh": "Europe/London",
        "dublin": "Europe/Dublin",
        "oslo": "Europe/Oslo",
        "stockholm": "Europe/Stockholm",
        "copenhagen": "Europe/Copenhagen",
        "helsinki": "Europe/Helsinki",
        "athens": "Europe/Athens",
        "budapest": "Europe/Budapest",
        "da nang": "Asia/Ho_Chi_Minh",
        "new delhi": "Asia/Kolkata",
        "mumbai": "Asia/Kolkata",
        "kuala lumpur": "Asia/Kuala_Lumpur",
        "berlin": "Europe/Berlin",
        "munich": "Europe/Berlin",
        "rome": "Europe/Rome",
        "milan": "Europe/Rome",
        "madrid": "Europe/Madrid",
        "barcelona": "Europe/Madrid",
        "amsterdam": "Europe/Amsterdam",
        "zurich": "Europe/Zurich",
        "macao": "Asia/Macau",
        "臺灣": "Asia/Taipei",
    }
    for k, tz in expected_zones.items():
        assert DESTINATION_TIMEZONE_MAP.get(k) == tz, f"Missing or wrong TZ for {k}"
        assert tz in FALLBACK_OFFSETS, f"Missing FALLBACK_OFFSETS for {tz}"

    # Verify half-hour & previously missing fallback offsets
    assert FALLBACK_OFFSETS["Asia/Kolkata"] == 5.5
    assert FALLBACK_OFFSETS["Europe/Zurich"] == 1
    assert FALLBACK_OFFSETS["Australia/Brisbane"] == 10
    assert FALLBACK_OFFSETS["Australia/Perth"] == 8

    # Colliding 2-letter codes and ambiguous country/state words MUST NOT exist
    for forbidden in ("ca", "is", "in", "it", "de", "no", "es", "pt", "us", "ny", "sf", "turkey", "china", "jordan", "georgia"):
        assert forbidden not in DESTINATION_TIMEZONE_MAP


def test_query_world_time_matched_flag_and_compat():
    res_london = query_world_time("London", locale="zh")
    for k in ("query", "timezone", "local_time", "date", "time", "weekday", "utc_offset", "formatted", "matched"):
        assert k in res_london
    assert res_london["matched"] is True
    assert res_london["timezone"] == "Europe/London"
    assert "London 當前時間為" in res_london["formatted"]

    assert query_world_time("UTC")["matched"] is True
    assert query_world_time("GMT")["matched"] is True
    assert query_world_time("Europe/Zurich")["matched"] is True
    assert query_world_time("")["matched"] is False
    assert query_world_time("AtlantisNowhereCity")["matched"] is False


def test_resolve_world_time_context_dual_city_single_city_and_title_case():
    # Dual city (London & Tokyo) with exact DST diff
    dual = resolve_world_time_context("倫敦現在幾點？跟東京差幾小時？", trip_dest="大阪", locale="zh")
    assert dual["matched"] is True
    assert dual["is_pure_time_query"] is True
    assert [c["timezone"] for c in dual["cities"]] == ["Europe/London", "Asia/Tokyo"]
    assert "[CURRENT TIME]" in dual["context_block"]
    assert "時差" in dual["context_block"]
    assert "倫敦" in dual["thought_message"] and "東京" in dual["thought_message"]

    # Single city + valid client_timezone diff
    single = resolve_world_time_context(
        "紐約現在幾點？",
        trip_dest="東京",
        locale="zh",
        client_timezone="Asia/Taipei",
    )
    assert single["matched"] is True
    assert single["is_pure_time_query"] is True
    assert single["cities"][0]["timezone"] == "America/New_York"
    assert "Asia/Taipei" in single["context_block"]
    assert "時差" in single["context_block"]

    # Invalid client_timezone is safely ignored (no bogus diff injected)
    bad_tz = resolve_world_time_context(
        "倫敦現在幾點？",
        locale="zh",
        client_timezone="Not/A_Real_Zone",
    )
    assert bad_tz["matched"] is True
    assert "Not/A_Real_Zone" not in bad_tz["context_block"]

    # Title-Case English display_name preservation (AD sentinel contract)
    en_res = resolve_world_time_context("What time is it in Tokyo right now?", locale="en")
    assert en_res["matched"] is True
    assert en_res["is_pure_time_query"] is True
    assert en_res["display_name"] == "Tokyo"
    assert en_res["thought_message"] == "Checking local time and timezone for Tokyo..."


def test_resolve_world_time_context_implicit_vs_unknown_and_negative_controls():
    # Implicit phrasing falls back to trip_dest
    for q in ("現在幾點？", "當地現在幾點了", "那邊幾點？", "What time is it there?"):
        res = resolve_world_time_context(q, trip_dest="京都", locale="zh")
        assert res["matched"] is True, f"Expected implicit match for {q}"
        assert res["cities"][0]["timezone"] == "Asia/Tokyo"

    # Unknown explicit city MUST NOT fall back to trip_dest or UTC
    for q in ("烏蘭巴托現在幾點？", "廷巴克圖當地時間是幾點", "What time is it in Timbuktu?"):
        res = resolve_world_time_context(q, trip_dest="東京", locale="zh")
        assert res["matched"] is False, f"Unknown city should NOT match: {q}"

    # Business/schedule hours & bare '時間' MUST NOT match
    negatives = [
        "晴空塔幾點關門？",
        "淺草寺幾點開門？",
        "飯店幾點入住跟幾點退房？",
        "新幹線首班車跟末班車幾點？",
        "東京迪士尼營業時間是幾點？",
        "What time does the Louvre open?",
        "What is the check-in time at Shinjuku hotel?",
        "謝謝你推薦的札幌拉麵與時間，我知道了",
    ]
    for q in negatives:
        res = resolve_world_time_context(q, trip_dest="東京", locale="zh")
        assert res["matched"] is False, f"Negative control falsely matched: {q}"

    # Compound query (time + food/weather) -> matched=True, is_pure_time_query=False
    comp1 = resolve_world_time_context("東京現在幾點？順便推薦新宿拉麵", locale="zh")
    assert comp1["matched"] is True
    assert comp1["is_pure_time_query"] is False

    comp2 = resolve_world_time_context("What time is it in Tokyo right now and is it sunny?", locale="en")
    assert comp2["matched"] is True
    assert comp2["is_pure_time_query"] is False


@pytest.mark.asyncio
async def test_stream_chat_generator_world_time_shortcut_and_landmark_gate(capsys):
    """Pure world-time query emits thinking thought, injects [CURRENT TIME], skips web search + price task + landmark enrich, and clears tools."""
    captured_calls = []

    async def _fake_stream(*args, **kwargs):
        captured_calls.append(kwargs)
        return _MockAsyncStream([_make_text_chunk("倫敦目前時間已精確換算，與東京時差為固定即時值。")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(side_effect=_fake_stream)

    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main, "execute_web_search", new_callable=AsyncMock) as mock_search, \
         patch.object(backend_main, "_build_price_context", new_callable=AsyncMock) as mock_price:
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="倫敦現在幾點？跟東京差幾小時？",
                raw_user_message="倫敦現在幾點？跟東京差幾小時？",
                locale="zh",
                trip_context_hint="東京五日遊",
                itinerary_for_pricing={"title": "東京五日遊"},
                client_timezone="Asia/Taipei",
            )
        ]

    thoughts = _extract_thinking_thoughts(events)
    assert any("正在查詢 倫敦 與 東京 當前時間與時區..." in th for th in thoughts)
    mock_search.assert_not_called()
    mock_price.assert_not_called()
    assert len(captured_calls) == 1
    sent_contents = captured_calls[0]["contents"]
    sent_text = "\n".join(
        getattr(p, "text", "") or ""
        for c in sent_contents
        for p in (getattr(c, "parts", None) or [])
    )
    assert "[CURRENT TIME]" in sent_text
    assert "Europe/London" in sent_text
    assert "Asia/Tokyo" in sent_text
    assert captured_calls[0]["config"].tools is None
    assert captured_calls[0]["config"].tool_config is None
    out = capsys.readouterr().out
    assert "[WorldTime] matched=True pure=True skip_web_search=True" in out


@pytest.mark.asyncio
async def test_stream_chat_generator_negative_hours_still_runs_web_search():
    """'晴空塔幾點關門？' must NOT trigger world-time shortcut and must proceed to web search."""
    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(
        return_value=_MockAsyncStream([_make_text_chunk("晴空塔一般營業至 21:00。")])
    )

    with patch.object(backend_main.genai, "Client", return_value=mock_client), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main, "execute_web_search", new_callable=AsyncMock, return_value=[]) as mock_search, \
         patch.object(backend_main, "extract_search_queries_with_lite", new_callable=AsyncMock, return_value={
             "source": "mock",
             "should_search": True,
             "local_query": "東京晴空塔 營業時間",
             "global_query": "Tokyo Skytree closing time",
             "search_query": "東京晴空塔 營業時間",
             "landmark_name": "",
             "metadata": {"destination_code": "JP", "matched_destination": "東京"},
         }):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="晴空塔幾點關門？",
                raw_user_message="晴空塔幾點關門？",
                locale="zh",
                trip_context_hint="東京五日遊",
            )
        ]

    joined = "".join(events)
    assert "當前時間與時區" not in joined
    assert mock_search.call_count >= 1


def test_sync_chat_world_time_injection_and_attached_image_tool_preservation():
    """Sync /api/chat injects [CURRENT TIME], skips price ctx & clears tools for text-only, but preserves tools when image is attached."""
    captured_sync_calls = []

    async def _fake_call_with_fallback(**kwargs):
        captured_sync_calls.append(kwargs)
        return {
            "text": "倫敦現在時間如下。",
            "model_used": "gemini-3.8-flash",
            "raw_parts": [{"text": "倫敦現在時間如下。"}],
            "thought_signatures": [],
            "tool_calls": [],
            "grounding_metadata": None,
            "sources": [],
        }

    # 1. Pure text world-time query -> injects [CURRENT TIME], skips price ctx, tools=None
    with patch.object(backend_main, "call_with_fallback", AsyncMock(side_effect=_fake_call_with_fallback)), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))), \
         patch.object(backend_main, "_build_price_context", new_callable=AsyncMock) as mock_price:
        resp = client.post(
            "/api/chat",
            headers=_make_auth_headers(),
            json={
                "message": "倫敦現在幾點？跟東京差幾小時？",
                "history": [],
                "locale": "zh",
                "client_timezone": "Asia/Taipei",
                "current_itinerary": {"title": "東京五日遊"},
            },
        )
    assert resp.status_code == 200
    mock_price.assert_not_called()
    assert len(captured_sync_calls) == 1
    assert "[CURRENT TIME]" in str(captured_sync_calls[0]["message"])
    assert captured_sync_calls[0]["tools"] is None

    # 2. Attached image + world-time query -> MUST NOT wipe out image tools
    captured_sync_calls.clear()
    # Minimal valid 1x1 PNG
    tiny_png = base64.b64encode(
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
        b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
    ).decode("ascii")

    with patch.object(backend_main, "call_with_fallback", AsyncMock(side_effect=_fake_call_with_fallback)), \
         patch.object(backend_main, "classify_chat_intent", AsyncMock(return_value=("SEARCH", backend_main.SEARCH_CHAT_TOOLS))):
        resp_img = client.post(
            "/api/chat",
            headers=_make_auth_headers(),
            json={
                "message": "倫敦現在幾點？",
                "history": [],
                "locale": "zh",
                "image": f"data:image/png;base64,{tiny_png}",
            },
        )
    assert resp_img.status_code == 200
    assert len(captured_sync_calls) == 1
    assert captured_sync_calls[0]["tools"] is not None


def test_resolve_world_time_adversarial_edge_cases():
    # 1. Bare landmark/event '幾點？' MUST NOT hijack opening/fireworks hours or block web search
    for q in ("晴空塔幾點？", "清水寺幾點？", "東京迪士尼煙火幾點？", "我的班機幾點？"):
        res = resolve_world_time_context(q, trip_dest="東京", locale="zh")
        assert res["matched"] is False, f"Opening/event time falsely matched: {q}"

    # 2. Implicit destination + single comparison city prepends trip_dest for dual-city diff
    cmp_tokyo = resolve_world_time_context(
        "現在幾點？跟台灣差幾小時？",
        trip_dest="東京",
        locale="zh",
        client_timezone="Asia/Taipei",
    )
    assert cmp_tokyo["matched"] is True
    assert cmp_tokyo["is_pure_time_query"] is True
    assert [c["timezone"] for c in cmp_tokyo["cities"]] == ["Asia/Tokyo", "Asia/Taipei"]
    assert "時差" in cmp_tokyo["context_block"]

    cmp_london = resolve_world_time_context(
        "這裡跟台灣差幾小時？",
        trip_dest="倫敦",
        locale="zh",
        client_timezone="Asia/Taipei",
    )
    assert cmp_london["matched"] is True
    assert [c["timezone"] for c in cmp_london["cities"]] == ["Europe/London", "Asia/Taipei"]

    # 3. Spanish/French 'La Rambla' MUST NOT collide with Los Angeles, while uppercase 'LA' still works
    la_rambla = resolve_world_time_context("What time is it at La Rambla?", trip_dest="巴塞隆納", locale="en")
    assert la_rambla["matched"] is False
    la_upper = resolve_world_time_context("What time is it in LA?", locale="en")
    assert la_upper["matched"] is True
    assert la_upper["cities"][0]["timezone"] == "America/Los_Angeles"

    # 4. Known city + unknown city comparison MUST NOT skip web search or substitute trip_dest
    known_plus_unknown = resolve_world_time_context("倫敦跟烏蘭巴托現在幾點？", trip_dest="東京", locale="zh")
    assert known_plus_unknown["matched"] is True
    assert known_plus_unknown["is_pure_time_query"] is False
    assert [c["timezone"] for c in known_plus_unknown["cities"]] == ["Europe/London"]

    unknown_vs_tw = resolve_world_time_context("烏蘭巴托跟台灣差幾小時？", trip_dest="東京", locale="zh")
    assert unknown_vs_tw["matched"] is True
    assert unknown_vs_tw["is_pure_time_query"] is False
    assert [c["timezone"] for c in unknown_vs_tw["cities"]] == ["Asia/Taipei"]

    # 5. Compound time + flight price query injects time but MUST NOT skip price/web search
    flight_price_q = resolve_world_time_context("東京現在幾點？順便查航班價格", trip_dest="東京", locale="zh")
    assert flight_price_q["matched"] is True
    assert flight_price_q["is_pure_time_query"] is False


def test_resolve_world_time_sentinel_stage3_fixes_and_benign_controls():
    """Stage 3 Sentinel: punctuation-separated unknown cities, landmark closing/entry hours, and punctuated implicit fallbacks."""
    # 1. Punctuation-separated unknown companion city must NOT be marked pure
    for q, loc in (
        ("倫敦、烏蘭巴托現在幾點？", "zh"),
        ("London, Timbuktu local time?", "en"),
    ):
        res = resolve_world_time_context(q, locale=loc)
        assert res["matched"] is True
        assert res["is_pure_time_query"] is False, f"Expected is_pure_time_query=False for {q}"

    # 2. Landmark closing/entry/lights-out hours must NOT hijack as pure time
    for q, loc in (
        ("東京晴空塔最後入場是當地幾點？", "zh"),
        ("東京迪士尼現在幾點閉園？", "zh"),
        ("大英博物館幾點閉館？", "zh"),
        ("東京鐵塔幾點熄燈？", "zh"),
    ):
        res = resolve_world_time_context(q, locale=loc)
        assert res["matched"] is False, f"Expected excluded hours query for {q}"
        assert res["is_pure_time_query"] is False

    en_close = resolve_world_time_context("What is the local time Tokyo Skytree closes?", locale="en")
    assert en_close["is_pure_time_query"] is False

    # 3. Punctuated trailing unknown city (even when followed by secondary intent) must NOT fall back to trip_dest
    for q, dest, loc in (
        ("現在幾點？烏蘭巴托呢？", "東京", "zh"),
        ("What time is it? Timbuktu?", "Tokyo", "en"),
        ("現在幾點？烏蘭巴托呢？順便查天氣", "東京", "zh"),
        ("What time is it? Timbuktu. Also check the weather.", "Tokyo", "en"),
        ("What time is it. Timbuktu?", "Tokyo", "en"),
    ):
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is False, f"Punctuated unknown city should not fall back to trip_dest: {q}"
        assert res["is_pure_time_query"] is False

    # Punctuated landmark closing follow-up must NEVER skip web search
    skytree_close = resolve_world_time_context("現在幾點？晴空塔閉園了嗎？", trip_dest="東京", locale="zh")
    assert skytree_close["is_pure_time_query"] is False

    # 4. Compound implicit time + secondary intent preserves trip_dest time injection without skipping web search
    for q, dest, loc in (
        ("現在幾點？順便查天氣", "東京", "zh"),
        ("What time is it now. Recommend ramen?", "Tokyo", "en"),
        ("What time is it? Check www.example.com", "Tokyo", "en"),
    ):
        implicit_compound = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert implicit_compound["matched"] is True, f"Compound implicit failed to match: {q}"
        assert implicit_compound["is_pure_time_query"] is False, f"Compound implicit falsely pure: {q}"
        assert implicit_compound["cities"][0]["timezone"] == "Asia/Tokyo"

    # 5. Benign pure-time single-city, dual-city, repeated-city, period-ending, and English phrasing controls MUST remain is_pure_time_query=True
    for q, dest, loc in (
        ("東京現在幾點？", None, "zh"),
        ("倫敦現在幾點？跟東京差幾小時？", "大阪", "zh"),
        ("東京現在幾點？東京跟台灣差幾小時？", "東京", "zh"),
        ("What time is it in London now?", None, "en"),
        ("What time is it in Tokyo currently?", None, "en"),
        ("How many hours ahead is Tokyo from London?", None, "en"),
        ("What time is it in Tokyo? What is the time difference between Tokyo and Taipei?", "Tokyo", "en"),
        ("Tell me the local time in London.", None, "en"),
        ("London vs. Tokyo local time?", None, "en"),
        ("What time is it there.", "Tokyo", "en"),
        ("現在幾點？跟台灣差幾小時？", "東京", "zh"),
        ("當地現在幾點？", "東京", "zh"),
    ):
        benign = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert benign["matched"] is True, f"Benign pure query failed to match: {q}"
        assert benign["is_pure_time_query"] is True, f"Benign pure query regressed to non-pure: {q}"


def test_resolve_world_time_sentinel_round2_clause_split_and_venue_hours():
    """Stage 3 Round 2 Sentinel: comma/conjunction unknown city bypasses, CJK/EN venue closing/entry hours, and benign controls."""
    # 1. Adversarial: unknown city + secondary intent separated by comma / symbols / CJK or EN conjunctions MUST NOT hijack trip_dest
    for q, dest, loc in (
        ("現在幾點？烏蘭巴托呢，順便查天氣", "東京", "zh"),
        ("現在幾點，烏蘭巴托，順便查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托順便查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托 順便查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托還有查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托以及查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托另外查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托順道查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托也查一下天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托並且查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托／查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托:查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托順便", "東京", "zh"),
        ("現在幾點？（烏蘭巴托）查天氣", "東京", "zh"),
        ("現在幾點？「烏蘭巴托」天氣如何", "東京", "zh"),
        ("現在幾點？烏蘭巴托\t查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托 幫我查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托再查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托然後查天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托還想查天氣", "東京", "zh"),
        ("現在幾點？順便", "東京", "zh"),
        ("現在幾點？另外", "東京", "zh"),
        ("現在幾點？也幫我", "東京", "zh"),
        ("What time is it? Timbuktu, and check the weather", "Tokyo", "en"),
        ("What time is it, Timbuktu and weather?", "Tokyo", "en"),
        ("What time is it? Timbuktu & check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu / check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu /weather", "Tokyo", "en"),
        ("What time is it? Timbuktu: check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu or check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu also check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu then check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu - check the weather", "Tokyo", "en"),
        ("What time is it? Timbuktu -check the weather", "Tokyo", "en"),
        ("What time is it? (Timbuktu) weather?", "Tokyo", "en"),
        ("What time is it? Timbuktu\tcheck the weather", "Tokyo", "en"),
        ("What time is it? Also", "Tokyo", "en"),
    ):
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is False, f"Unexpected trip_dest hijack for {q!r}: {res}"
        assert res["is_pure_time_query"] is False

    # 2. Adversarial: landmark closing / entry / last-order / check-in hours in ZH & EN MUST NOT hijack with [CURRENT TIME]
    for q, dest, loc in (
        ("東京迪士尼關門時間是當地幾點？", "東京", "zh"),
        ("東京迪士尼開門時間是當地幾點？", "東京", "zh"),
        ("東京晴空塔當地幾點入場？", "東京", "zh"),
        ("東京迪士尼當地幾點入園？", "東京", "zh"),
        ("東京迪士尼最後入園是當地幾點？", "東京", "zh"),
        ("東京迪士尼最晚入場是當地幾點？", "東京", "zh"),
        ("大英博物館休館時間是當地幾點？", "倫敦", "zh"),
        ("東京迪士尼關門是當地幾點？", "東京", "zh"),
        ("東京迪士尼關門是在當地幾點？", "東京", "zh"),
        ("東京迪士尼關門大概是當地幾點？", "東京", "zh"),
        ("東京迪士尼打烊當地幾點？", "東京", "zh"),
        ("東京鐵塔當地幾點點燈？", "東京", "zh"),
        ("東京鐵塔點燈時間是當地幾點？", "東京", "zh"),
        ("晴空塔最後售票是當地幾點？", "東京", "zh"),
        ("東京迪士尼幾點鐘關門？", "東京", "zh"),
        ("東京晴空塔當地幾點鐘開門？", "東京", "zh"),
        ("東京晴空塔幾點鐘入場？", "東京", "zh"),
        ("東京迪士尼當地幾點可以入園？", "東京", "zh"),
        ("東京迪士尼當地幾點才開門？", "東京", "zh"),
        ("東京晴空塔當地幾點會關門？", "東京", "zh"),
        ("What local time is closing time at Tokyo Skytree?", "Tokyo", "en"),
        ("What local time is opening time at Tokyo Skytree?", "Tokyo", "en"),
        ("What local time is last entry at Tokyo Tower?", "Tokyo", "en"),
        ("What local time is last admission at the Louvre?", "Paris", "en"),
        ("What local time does Tokyo Skytree close?", "Tokyo", "en"),
        ("What local time will Tokyo Skytree close?", "Tokyo", "en"),
        ("What local time can we enter Tokyo Disneyland?", "Tokyo", "en"),
        ("What current time do shops close in Tokyo?", "Tokyo", "en"),
        ("What is the local time for check-in in Tokyo?", "Tokyo", "en"),
        ("What is the local time for check in in Tokyo?", "Tokyo", "en"),
        ("What local time is check-in at Tokyo hotel?", "Tokyo", "en"),
        ("What local time is boarding in Tokyo?", "Tokyo", "en"),
        ("What local time is departure from Tokyo?", "Tokyo", "en"),
        ("What local time is the fireworks show in Tokyo?", "Tokyo", "en"),
        ("What local time is admission at Tokyo Museum?", "Tokyo", "en"),
    ):
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is False, f"Unexpected venue-hours hijack for {q!r}: {res}"
        assert res["is_pure_time_query"] is False

    # 3. Benign controls: valid implicit dual-intent (including URLs and '也會') still resolves trip_dest without skipping search
    for q, dest, loc in (
        ("現在幾點？順便查天氣", "東京", "zh"),
        ("現在幾點，順便查天氣", "東京", "zh"),
        ("現在幾點順便查天氣", "東京", "zh"),
        ("現在幾點？另外查一下天氣", "東京", "zh"),
        ("現在幾點？另外，查天氣", "東京", "zh"),
        ("現在幾點？還有，明天會下雨嗎？", "東京", "zh"),
        ("現在幾點？順便再幫我查天氣", "東京", "zh"),
        ("現在幾點？順便也查一下天氣", "東京", "zh"),
        ("現在幾點？幫我查天氣", "東京", "zh"),
        ("現在幾點？明天也會下雨嗎？", "東京", "zh"),
        ("現在幾點？順便查天氣，還有附近美食", "東京", "zh"),
        ("What time is it? And check the weather", "Tokyo", "en"),
        ("What time is it? Also check the weather", "Tokyo", "en"),
        ("What time is it? Also, check the weather", "Tokyo", "en"),
        ("What time is it? Check https://example.com/tokyo", "Tokyo", "en"),
        ("What time is it? Check https://example.com/info", "Tokyo", "en"),
        ("What time is it? Check weather -5C", "Tokyo", "en"),
        ("What time is it and what's the weather?", "Tokyo", "en"),
        ("東京現在幾點？順便查航班價格", "東京", "zh"),
    ):
        comp = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert comp["matched"] is True, f"Benign compound query regressed: {q!r}"
        assert comp["is_pure_time_query"] is False
        assert comp["cities"][0]["timezone"] == "Asia/Tokyo"

    # 4. Benign controls: pure local-time queries remain matched=True & is_pure_time_query=True
    for q, dest, loc, expected_tz in (
        ("What local time is it in London?", None, "en", "Europe/London"),
        ("What current time is it in Tokyo?", None, "en", "Asia/Tokyo"),
        ("東京當地現在幾點？", None, "zh", "Asia/Tokyo"),
        ("東京現在幾點鐘？", "東京", "zh", "Asia/Tokyo"),
        ("請問幫我查現在幾點？", "東京", "zh", "Asia/Tokyo"),
    ):
        pure = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert pure["matched"] is True, f"Benign pure query regressed: {q!r}"
        assert pure["is_pure_time_query"] is True
        assert pure["cities"][0]["timezone"] == expected_tz


def test_resolve_world_time_sentinel_round3_schedule_delimiters_and_dangling_conjunctions():
    """Stage 3 Round 3 Sentinel: boarding/closing hours, quote/angle/slash unknown cities, dangling conjunctions, and benign controls."""
    # 1. Schedule, boarding, departure, and landmark closing hours MUST NOT be hijacked (matched=False)
    for q, loc in (
        ("What is the local time for boarding in Tokyo?", "en"),
        ("Tokyo flight boarding time (local time)", "en"),
        ("What local time is Tokyo Skytree closing?", "en"),
        ("What is the local time of the fireworks in Tokyo?", "en"),
        ("What local time is the Tokyo Disneyland parade?", "en"),
        ("Tokyo Disney show time (local time)", "en"),
        ("Tokyo Disney showtime (local time)", "en"),
        ("Tokyo Disney show local time", "en"),
        ("東京 show local time", "zh"),
        ("What local time is it opening?", "en"),
        ("What time is it closing?", "en"),
        ("東京班機登機的當地時間", "zh"),
        ("東京晴空塔打烊的當地時間", "zh"),
        ("東京航班起飛時間（當地時間）", "zh"),
        ("東京航班降落時間（當地時間）", "zh"),
        ("東京晴空塔現在幾點要關門", "zh"),
        ("東京晴空塔現在幾點開始點燈", "zh"),
        ("東京晴空塔現在幾點停止入場", "zh"),
    ):
        res = resolve_world_time_context(q, trip_dest="Tokyo", locale=loc)
        assert res["matched"] is False, f"Unexpected world-time hijack for: {q}"
        assert res["is_pure_time_query"] is False

    # 2. Quote / angle / book / curly / slash / backslash / nested-bracket delimited unknown cities MUST NOT leak to trip_dest
    for q, loc in (
        ('現在幾點？"烏蘭巴托" 天氣', "zh"),
        ("現在幾點？'烏蘭巴托' 天氣", "zh"),
        ("現在幾點？“烏蘭巴托” 天氣", "zh"),
        ("現在幾點？《烏蘭巴托》天氣", "zh"),
        ("現在幾點？〈烏蘭巴托〉天氣", "zh"),
        ("現在幾點？{烏蘭巴托} 天氣", "zh"),
        ("現在幾點？烏蘭巴托/天氣", "zh"),
        ("現在幾點？烏蘭巴托//天氣", "zh"),
        ("現在幾點？烏蘭巴托:///天氣", "zh"),
        ("現在幾點？烏蘭巴托://天氣", "zh"),
        ("現在幾點？烏蘭巴托\\天氣", "zh"),
        ("現在幾點？烏蘭巴托·天氣", "zh"),
        ('What time is it? "Timbuktu" weather', "en"),
        ("What time is it? 'Timbuktu' weather", "en"),
        ("What time is it? 'Timbuktu'weather", "en"),
        ("What time is it? <Timbuktu> weather", "en"),
        ("What time is it? Timbuktu/weather", "en"),
        ("What time is it? Timbuktu//weather", "en"),
        ("What time is it? Timbuktu\\weather", "en"),
        ('What time is it? in "Timbuktu" weather', "en"),
        ("What time is it? in (Timbuktu) weather", "en"),
        ('What time is it? in ("Timbuktu weather")', "en"),
        ("What time is it? in ( Timbuktu weather )", "en"),
        ('What time is it? in " Timbuktu weather "', "en"),
    ):
        assert temporal_service._is_implicit_time_phrasing(q) is False, f"Implicit phrasing bypassed for: {q}"
        res = resolve_world_time_context(q, trip_dest="東京", locale=loc)
        assert res["matched"] is False, f"Unknown city leaked to trip_dest for: {q}"
        assert res["is_pure_time_query"] is False

    # 3. Trailing dangling conjunctions on implicit queries (matched=False, is_pure_time_query=False)
    for q, loc in (
        ("現在幾點了？順便", "zh"),
        ("現在幾點呢？還有", "zh"),
        ("現在幾點？順便查一下", "zh"),
        ("現在幾點？順便以及那邊", "zh"),
        ("What time is it there? And", "en"),
        ("What time is it now? Also", "en"),
        ("What time is it? Also check", "en"),
        ("What time is it? Also and there", "en"),
        ("Tokyo time? Also", "en"),
    ):
        res = resolve_world_time_context(q, trip_dest="東京", locale=loc)
        assert res["is_pure_time_query"] is False, f"Dangling conjunction marked pure: {q}"

    # Explicit-city queries with dangling trailing conjunctions MUST match the city but set is_pure_time_query=False
    for q, loc in (
        ("東京現在幾點？順便", "zh"),
        ("東京現在幾點？順便查一下", "zh"),
        ("東京現在幾點？幫我查一下", "zh"),
        ("東京現在幾點？以及", "zh"),
        ("Tokyo local time? Also", "en"),
        ("What time is it in Tokyo? Also", "en"),
        ("What time is it in Tokyo? And", "en"),
        ("What time is it in Tokyo? And check", "en"),
    ):
        res = resolve_world_time_context(q, trip_dest="東京", locale=loc)
        assert res["matched"] is True, f"Explicit city dangling-conjunction query should still resolve city: {q}"
        assert res["is_pure_time_query"] is False, f"Explicit city dangling conjunction marked pure: {q}"

    # 4. Benign controls: pure implicit, imperative 'Show local/current time', compound queries, comparison, URLs, contractions
    res_pure = resolve_world_time_context("現在幾點？", trip_dest="東京", locale="zh")
    assert res_pure["matched"] is True and res_pure["is_pure_time_query"] is True

    res_cmp = resolve_world_time_context(
        "What is the time difference between here and there?",
        trip_dest="Tokyo",
        locale="en",
    )
    assert res_cmp["matched"] is True and res_cmp["is_pure_time_query"] is True

    for q, dest, loc in (
        ("現在幾點？順便看 https://example.com/a/b", "東京", "zh"),
        ("現在幾點？順便看 https://example.com/a/b?q=1", "東京", "zh"),
        ("現在幾點？順便看 www.example.com/a/b", "東京", "zh"),
        ("What time is it? Check https://example.com/and", "Tokyo", "en"),
        ("現在幾點？順便幫我查天氣", "東京", "zh"),
        ("What time is it? And also check the weather", "Tokyo", "en"),
        ("What time is it? Check for the weather", "Tokyo", "en"),
        ("Show local time in Tokyo", None, "en"),
        ("Show current time in Tokyo", None, "en"),
        ("Please show local time in Tokyo", None, "en"),
        ("Can you show current time in London?", None, "en"),
        ("What time is it in Tokyo and can you recommend a show?", None, "en"),
        ("What time is it in Tokyo before my departure?", None, "en"),
    ):
        res_benign = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res_benign["matched"] is True, f"Benign query regressed: {q}"
        assert res_benign["is_pure_time_query"] is False, f"Compound/imperative query expected non-pure: {q}"

    res_contraction = resolve_world_time_context("What's the current time in Tokyo?", locale="en")
    assert res_contraction["matched"] is True and res_contraction["is_pure_time_query"] is True

    res_explicit_cmp = resolve_world_time_context(
        "What is the time difference between Tokyo and Taipei?",
        locale="en",
    )
    assert res_explicit_cmp["matched"] is True and res_explicit_cmp["is_pure_time_query"] is True

    res_prefix_help = resolve_world_time_context("幫我查東京現在幾點？", locale="zh")
    assert res_prefix_help["matched"] is True and res_prefix_help["is_pure_time_query"] is True

    # Non-string huge-int locale must not raise ValueError (>4300 digits)
    res_big_locale = resolve_world_time_context("東京現在幾點？", locale=10**5000)  # type: ignore[arg-type]
    assert res_big_locale["matched"] is True and res_big_locale["is_pure_time_query"] is True

    # 5. Bounded O(n) ReDoS check on 500-char pathological inputs
    for pathological in (
        "what local time is " + "a " * 250,
        "what time is it " + "in (" * 100 + "a",
        "現在幾點？" + "a" * 240 + "//////" + "b" * 240,
    ):
        t0 = time.perf_counter()
        resolve_world_time_context(pathological, trip_dest="Tokyo", locale="en")
        assert (time.perf_counter() - t0) < 0.05


@pytest.mark.parametrize(
    "query",
    [
        "What is the local time of flight departure?",
        "What is the local time for Tokyo Disneyland closing?",
        "What is the local time of our boarding in Tokyo?",
        "What local time is the flight departing?",
        "What time is it departing?",
        "What time is it for boarding?",
        "What is the local time of hotel check in?",
        "What time is it arriving?",
        "What local time is the train arriving?",
        "What is the local time of last entry at the museum?",
        "What is the local time of the Tokyo fireworks show?",
    ],
)
def test_round4_schedule_hours_must_not_be_hijacked(query):
    assert temporal_service._WORLD_TIME_INTENT_RE.search(query) is not None
    assert temporal_service._SCHEDULE_OR_HOURS_EXCLUDE_RE.search(query) is not None
    res = resolve_world_time_context(query, trip_dest="Tokyo", locale="en")
    assert res["matched"] is False
    assert res["is_pure_time_query"] is False


@pytest.mark.parametrize(
    "query,expected_pure",
    [
        ("Show local time in Tokyo", False),
        ("What is the local time for Tokyo?", True),
        ("What is the local time for Tokyo and show me the weather?", False),
    ],
)
def test_round4_valid_world_time_queries_not_excluded(query, expected_pure):
    assert temporal_service._SCHEDULE_OR_HOURS_EXCLUDE_RE.search(query) is None
    res = resolve_world_time_context(query, trip_dest="Tokyo", locale="en")
    assert res["matched"] is True
    assert res["is_pure_time_query"] is expected_pure


@pytest.mark.parametrize(
    "trailing",
    [
        "？順便…",
        " in Tokyo? And…",
        " in Tokyo? And—",
        " in Tokyo? And–",
        "？順便問一下",
        "？順便幫我",
    ],
)
def test_round4_dangling_trailing_conjunction_detected(trailing):
    assert temporal_service._has_dangling_trailing_conjunction(trailing) is True


@pytest.mark.parametrize(
    "query,loc,expected_matched",
    [
        ("東京現在幾點？順便…", "zh", True),
        ("What time is it in Tokyo? And…", "en", True),
        ("What time is it in Tokyo? And—", "en", True),
        ("What time is it in Tokyo? And–", "en", True),
        ("東京現在幾點？順便問一下", "zh", True),
        ("東京現在幾點？順便幫我", "zh", True),
        ("現在幾點？順便…", "zh", False),
        ("What time is it? And…", "en", False),
        ("What time is it? And—", "en", False),
        ("現在幾點？順便問一下", "zh", False),
        ("現在幾點？順便幫我", "zh", False),
    ],
)
def test_round4_dangling_trailing_conjunction_e2e(query, loc, expected_matched):
    res = resolve_world_time_context(query, trip_dest="東京", locale=loc)
    assert res["matched"] is expected_matched
    assert res["is_pure_time_query"] is False


@pytest.mark.parametrize(
    "query",
    [
        "現在幾點？ https://maps.google.com/?q=35.6812,139.7671",
        "What time is it? https://example.com/r?next=https://other.com?a=1",
        "What time is it? Check https://example.com/a?x=1;y=2,3?z=4",
    ],
)
def test_round4_implicit_time_with_url_query_params_preserved(query):
    assert temporal_service._is_implicit_time_phrasing(query) is True
    res = resolve_world_time_context(query, trip_dest="東京", locale="zh")
    assert res["matched"] is True
    assert res["is_pure_time_query"] is False
    assert res["cities"][0]["timezone"] == "Asia/Tokyo"


def test_round4_url_punctuation_boundary_benign_controls_and_redos():
    # Sentence-ending '?' after URL stays outside normalized URL token
    normed = temporal_service._IMPLICIT_URL_NORM_RE.sub(
        "https://url", "Check https://example.com/a?x=1?"
    )
    assert normed == "Check https://url?"
    assert temporal_service._is_implicit_time_phrasing("What time is it? Check https://example.com/a?x=1?") is True

    # Unknown city after comma/fullwidth-comma outside URL must NOT be swallowed
    for q in (
        "What time is it? Check https://example.com/a?x=1, Timbuktu",
        "What time is it? Check https://example.com/a?x=1; Timbuktu",
        "現在幾點？ https://maps.google.com/?q=35.6812,139.7671，烏蘭巴托",
    ):
        assert temporal_service._is_implicit_time_phrasing(q) is False
        res = resolve_world_time_context(q, trip_dest="東京", locale="zh")
        assert res["matched"] is False
        assert res["is_pure_time_query"] is False

    # Benign pure controls still pass
    for q, dest, loc in (
        ("請問幫我查現在幾點？", "東京", "zh"),
        ("What time is it in Tokyo?", None, "en"),
        ("幫我問一下現在幾點？", "東京", "zh"),
    ):
        benign = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert benign["matched"] is True
        assert benign["is_pure_time_query"] is True

    # Bounded O(n) ReDoS check on Round 4 regex additions
    for pathological in (
        "What is the local time for " + "word " * 100 + "closing?",
        "What time is it? https://example.com/a?x=1" + ",1" * 200,
        "What time is it? https://" + "." * 500,
        "What time is it? https://a?" + ",." * 200,
        "What time is it? https://" + "a:a." * 100 + "?" + "b:b.b," * 50 + "....",
    ):
        t0 = time.perf_counter()
        resolve_world_time_context(pathological, trip_dest="Tokyo", locale="en")
        assert (time.perf_counter() - t0) < 0.05


def test_round4_bare_chinese_tails_ellipsis_split_and_url_boundary_hardening():
    # 1. Bare unfinished Chinese request tails (without preceding '順便') MUST be caught as dangling
    for trailing in ("？幫我", "？幫我…", "？幫我一下", "？幫我問一下", "？問一下", "？問一下…", "？再問一下"):
        assert temporal_service._has_dangling_trailing_conjunction(trailing) is True, (
            f"Expected dangling tail detection for: {trailing!r}"
        )

    for q, expected_matched in (
        ("東京現在幾點？幫我", True),
        ("東京現在幾點？幫我…", True),
        ("東京現在幾點？幫我一下", True),
        ("東京現在幾點？幫我問一下", True),
        ("東京現在幾點？問一下", True),
        ("東京現在幾點？問一下…", True),
        ("東京現在幾點？再問一下", True),
        ("東京現在幾點？順便請問一下", True),
        ("東京現在幾點？請問一下", True),
        ("現在幾點？幫我", False),
        ("現在幾點？幫我問一下", False),
        ("現在幾點？問一下", False),
        ("現在幾點？再問一下", False),
        ("現在幾點？順便請問一下", False),
        ("現在幾點？請問一下", False),
    ):
        res = resolve_world_time_context(q, trip_dest="東京", locale="zh")
        assert res["matched"] is expected_matched, f"Unexpected matched for {q!r}: {res}"
        assert res["is_pure_time_query"] is False, f"Unfinished tail falsely marked pure: {q!r}"

    # Benign pre-intent / inline '請問(一下)' / prefix '幫我' / completed '幫我問一下' controls MUST remain intact
    for q, dest, expected_pure in (
        ("請問現在幾點？", "東京", True),
        ("東京現在幾點請問？", "東京", True),
        ("東京現在幾點請問一下？", "東京", True),
        ("請問一下現在幾點？", "東京", True),
        ("問一下東京現在幾點？", "東京", True),
        ("請問幫我問一下東京現在幾點？", "東京", True),
        ("現在幾點？幫我問一下東京", "台北", True),
        ("現在幾點？幫我問一下天氣", "東京", False),
    ):
        res = resolve_world_time_context(q, trip_dest=dest, locale="zh")
        assert res["matched"] is True, f"Benign control regressed: {q!r}"
        assert res["is_pure_time_query"] is expected_pure, f"Unexpected purity for {q!r}: {res}"

    # 2. Unicode/ASCII ellipsis, fullwidth tilde, and bare request cues MUST split unknown-city clauses
    for q, dest, loc in (
        ("現在幾點？烏蘭巴托…天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托...天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托～天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托幫我問天氣", "東京", "zh"),
        ("現在幾點？烏蘭巴托問一下天氣", "東京", "zh"),
        ("What time is it? Timbuktu…weather", "Tokyo", "en"),
        ("What time is it? Timbuktu...weather", "Tokyo", "en"),
    ):
        assert temporal_service._is_implicit_time_phrasing(q) is False, f"Unknown city leaked via clause split: {q!r}"
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is False
        assert res["is_pure_time_query"] is False

    # 3. Trailing sentence punctuation ('.', '...', ':', '…', '—', '–', '：', '～', '\') stays outside URL token
    for raw, expected_normed in (
        ("https://example.com/a?x=1.", "https://url."),
        ("https://example.com/a?x=1...", "https://url..."),
        ("https://example.com/a?x=1:", "https://url:"),
        ("https://example.com/a?x=1…", "https://url…"),
        ("https://example.com/a?x=1—", "https://url—"),
        ("https://example.com/a?x=1. Timbuktu", "https://url. Timbuktu"),
        ("https://example.com/a?x=1...Timbuktu", "https://url...Timbuktu"),
        ("https://maps.google.com/?q=35.6812,139.7671…烏蘭巴托", "https://url…烏蘭巴托"),
        ("https://example.com:8080/a?t=12:30&q=35.6,139.7.", "https://url."),
    ):
        assert temporal_service._IMPLICIT_URL_NORM_RE.sub("https://url", raw) == expected_normed

    for q, dest, loc in (
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671…烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671...烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671. 烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671: 烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671—烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671–烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671：烏蘭巴托", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671～烏蘭巴托", "東京", "zh"),
        ("What time is it? https://example.com/a—Timbuktu", "Tokyo", "en"),
        ("What time is it? https://example.com/a…Timbuktu", "Tokyo", "en"),
        ("What time is it? https://example.com/a?x=1. Timbuktu", "Tokyo", "en"),
        ("What time is it? https://example.com/a?x=1... Timbuktu", "Tokyo", "en"),
        ("What time is it? https://example.com/a?x=1...Timbuktu", "Tokyo", "en"),
        ("What time is it? https://example.com/a?x=1: Timbuktu", "Tokyo", "en"),
        ("What time is it? https://example.com/a?x=1\\Timbuktu", "Tokyo", "en"),
    ):
        assert temporal_service._is_implicit_time_phrasing(q) is False, f"URL swallowed/merged unknown city: {q!r}"
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is False
        assert res["is_pure_time_query"] is False

    # Valid URLs ending in sentence punctuation or containing internal ':' / '.' remain valid
    for q, dest, loc in (
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671…", "東京", "zh"),
        ("現在幾點？ https://maps.google.com/?q=35.6812,139.7671.", "東京", "zh"),
        ("What time is it? https://example.com/r?next=https://other.com?a=1.", "Tokyo", "en"),
        ("What time is it? https://example.com/r?next=https://other.com?a=1…", "Tokyo", "en"),
        ("What time is it? Check https://example.com:8080/a?t=12:30&q=35.6,139.7.", "Tokyo", "en"),
    ):
        assert temporal_service._is_implicit_time_phrasing(q) is True, f"Valid punctuated URL regressed: {q!r}"
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is True
        assert res["is_pure_time_query"] is False


@pytest.mark.parametrize(
    "query",
    [
        "Tokyo flight local time",
        "Tokyo flight time",
        "Tokyo flight current local time",
        "What local time is my flight?",
        "What current local time is my Tokyo flight?",
        "What is the local time of my flight?",
        "Tokyo departing local time",
        "Tokyo arriving local time",
        "Tokyo flight landing local time",
        "Tokyo flight takeoff local time",
        "What local time is my plane landing in Tokyo?",
        "What time is it landing?",
        "What current local time is Tokyo Skytree closing?",
    ],
)
def test_round5_flight_departing_arriving_local_time_not_hijacked(query):
    if query != "Tokyo flight time":
        assert temporal_service._WORLD_TIME_INTENT_RE.search(query) is not None
    assert temporal_service._SCHEDULE_OR_HOURS_EXCLUDE_RE.search(query) is not None
    res = resolve_world_time_context(query, trip_dest="Tokyo", locale="en")
    assert res["matched"] is False
    assert res["is_pure_time_query"] is False


def test_round5_show_and_flight_context_benign_controls():
    assert temporal_service._SCHEDULE_OR_HOURS_EXCLUDE_RE.search("Show local time in Tokyo") is None
    assert temporal_service._SCHEDULE_OR_HOURS_EXCLUDE_RE.search("Please show local time in Tokyo") is None
    assert temporal_service._SCHEDULE_OR_HOURS_EXCLUDE_RE.search("Show current local time in Tokyo") is None
    for q in (
        "Show local time in Tokyo",
        "Show current local time in Tokyo",
        "Please show local time in Tokyo",
        "What time is it in Tokyo before my flight?",
        "What time is it in Tokyo? Also check flight prices",
        "What time is it? Check in-flight wifi",
        "What time is it? Check https://example.com/in/weather",
        "What time is it? Check https://example.com/for/info",
        "What time is it? Check weather -5.5C",
    ):
        res = resolve_world_time_context(q, trip_dest="Tokyo", locale="en")
        assert res["matched"] is True, f"Benign control regressed: {q!r}"
        assert res["is_pure_time_query"] is False


@pytest.mark.parametrize(
    "query",
    [
        "現在幾點？https://www.google.com/maps/@35.6762,139.6503,15z",
        "現在幾點？https://www.google.com/maps/@35.6762,139.6503,15z?entry=ttu",
        "現在幾點？https://www.google.com/maps/@40.7128,-74.0060,15z",
        "現在幾點？https://www.google.com/maps/place/Tokyo/@35.6762,139.6503,15z/data=!3m1!4b1",
        "現在幾點？https://www.google.com/url?q=https://maps.google.com/?q=35.6762,139.6503",
        "現在幾點？https://example.com/~user/info",
    ],
)
def test_round5_google_maps_urls_supported_in_implicit_time(query):
    assert temporal_service._is_implicit_time_phrasing(query) is True
    res = resolve_world_time_context(query, trip_dest="東京", locale="zh")
    assert res["matched"] is True
    assert res["is_pure_time_query"] is False
    assert res["cities"][0]["timezone"] == "Asia/Tokyo"


@pytest.mark.parametrize(
    "query",
    [
        "現在幾點？https://example.com?a=1,烏蘭巴托",
        "現在幾點？https://example.com?a=1?烏蘭巴托",
        "現在幾點？https://example.com.烏蘭巴托",
        "現在幾點？https://example.com烏蘭巴托",
        "現在幾點？https://example.com~烏蘭巴托",
        "現在幾點？https://example.com?a=1!Timbuktu",
        "現在幾點？https://zh.wikipedia.org/wiki/烏蘭巴托",
        "What time is it? https://example.com?a=1;Timbuktu",
        "What time is it? https://example.com?a=1,Timbuktu",
        "What time is it? https://example.com?a=1!Timbuktu",
        "What time is it? https://example.com!Timbuktu",
        "現在幾點？烏蘭巴托~天氣",
        "現在幾點？烏蘭巴托請問天氣",
        "現在幾點？烏蘭巴托請問一下天氣",
        "What time is it? Timbuktu~weather",
        "What time is it? Timbuktu.weather",
        "What time is it in ...Timbuktu weather?",
        "What time is it in .....Timbuktu weather?",
        "What time is it in …Timbuktu weather?",
        "What time is it in ～Timbuktu weather?",
        "What time is it in ~Timbuktu weather?",
        "What time is it in —Timbuktu weather?",
        "What time is it in -Timbuktu weather?",
        "What time is it in...Timbuktu weather?",
        "What time is it in…Timbuktu weather?",
        "What time is it in~Timbuktu weather?",
        "What time is it in～Timbuktu weather?",
        "What time is it in: Timbuktu weather?",
        "What time is it in, Timbuktu weather?",
        "What time is it in; Timbuktu weather?",
        "What time is it in/Timbuktu weather?",
    ],
)
def test_round5_unknown_city_does_not_leak_into_implicit_fallback(query):
    assert temporal_service._is_implicit_time_phrasing(query) is False
    res = resolve_world_time_context(query, trip_dest="東京", locale="zh")
    assert res["matched"] is False
    assert res["is_pure_time_query"] is False


@pytest.mark.parametrize(
    "query",
    [
        "東京現在幾點...",
        "東京現在幾點…",
        "What time is it in Tokyo...",
        "東京現在幾點？查一下",
        "東京現在幾點？看一下",
        "東京現在幾點？查詢",
        "東京現在幾點？想知道",
        "東京現在幾點？告訴我",
        "東京現在幾點？再看",
        "東京現在幾點？再問",
        "東京現在幾點？請問一下",
    ],
)
def test_round5_trailing_ellipsis_and_bare_chinese_request_tails_not_pure(query):
    res = resolve_world_time_context(query, trip_dest="Tokyo")
    assert res["matched"] is True
    assert res["is_pure_time_query"] is False
    assert temporal_service._has_dangling_trailing_conjunction(query) is True


def test_round5_implicit_dangling_tails_benign_pure_controls_and_redos():
    # Implicit queries with trailing ellipsis or bare Chinese request tails MUST NOT resolve trip_dest
    for q in (
        "現在幾點...",
        "現在幾點…",
        "What time is it...",
        "現在幾點？查一下",
        "現在幾點？看一下",
        "現在幾點？查詢",
        "現在幾點？想知道",
        "現在幾點？告訴我",
        "現在幾點？再看",
        "現在幾點？再問",
        "現在幾點？請問一下",
    ):
        res = resolve_world_time_context(q, trip_dest="東京", locale="zh")
        assert res["matched"] is False, f"Implicit dangling tail should not match: {q!r}"
        assert res["is_pure_time_query"] is False

    # Compound secondary-intent + dangling conjunction + ellipsis still caught
    res_compound_dangling = resolve_world_time_context(
        "東京現在幾點？順便查天氣，還有...",
        trip_dest="東京",
        locale="zh",
    )
    assert res_compound_dangling["matched"] is True
    assert res_compound_dangling["is_pure_time_query"] is False
    assert temporal_service._has_dangling_trailing_conjunction("？順便查天氣，還有...") is True

    res_url_dangling = resolve_world_time_context(
        "現在幾點？ https://maps.google.com/?q=35.6812,139.7671，請問一下...",
        trip_dest="東京",
        locale="zh",
    )
    assert res_url_dangling["matched"] is False
    assert res_url_dangling["is_pure_time_query"] is False

    # Benign pure controls remain matched=True, is_pure_time_query=True
    for q, dest, loc in (
        ("請問現在幾點？", "東京", "zh"),
        ("東京現在幾點請問？", "東京", "zh"),
        ("What time is it in Tokyo?", None, "en"),
        ("What time is it in Tokyo.", None, "en"),
        ("What is the current local time in Tokyo?", None, "en"),
        ("What is the time difference between here and there?", "Tokyo", "en"),
    ):
        res = resolve_world_time_context(q, trip_dest=dest, locale=loc)
        assert res["matched"] is True, f"Benign pure query regressed: {q!r}"
        assert res["is_pure_time_query"] is True, f"Benign pure query became non-pure: {q!r}"

    # Bounded O(n) ReDoS check on R5 regex additions (URL query lookaheads, ellipsis, unknown-loc punctuation)
    for pathological in (
        "現在幾點？https://www.google.com/maps/@" + "35.6," * 80 + "15z?" + "a;" * 120 + "烏蘭巴托",
        "What time is it? https://example.com?" + "a" * 31 + ";" * 200 + "Timbuktu",
        "What time is it in " + "." * 200 + "Timbuktu",
        "What time is it " + "in...the " * 55,
        "What current local time is " + "a " * 200 + "flight",
        "東京現在幾點" + "." * 300,
    ):
        t0 = time.perf_counter()
        resolve_world_time_context(pathological, trip_dest="Tokyo", locale="en")
        assert (time.perf_counter() - t0) < 0.05





