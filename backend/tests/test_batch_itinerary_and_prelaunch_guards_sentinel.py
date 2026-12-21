"""
Mantis Block G Sentinel Suite — Group A (Batch Itinerary 4-Layer Fix) & Group B (Pre-Launch Protection)
=======================================================================================================
Covers:
- A1: ITINERARY_PATTERN batch + negation + ReDoS; Decision 2 batch/missing-card/decline criteria
- A2: _should_retain_search_itinerary_tools explicit action priority + decline guard;
      4-Layer _should_force_add_itinerary_mode safety gate (Decision 1A composite-question exclusion, Gemini-only, Gemma untouched);
      build_chat_history thought_signature sentinel; neutral functionResponse; generate_dynamic_accompanying_text merge/aliases/dedup
- A3: /api/chat/summarize 1200-char rolling summary prefix allowance vs 200-char normal turn cap
- A4: StreamLookaheadSanitizer day_number, arbitrary key order, top-level array, non-protocol JSON & flush zero-swallow
- B1: ai.py HH:MM(:SS)? time-first sort + header immunity (zero false time-inversion on dragged sort_order)
- B2: All non-REMOVE_ITINERARY image branches strip remove_itinerary_item + post-Stage-2a whitelisted intent_hint preserving image telemetry
- B3: Zero-PII structured JSON telemetry (decision_fallback across ai/geocode/intent_router + chat_stream_summary + chat_sync_summary)
- B4: MemoryService thread-safe 60s TTL cache + weakref isolation + all 3 invalidations; 1A spoken cues;
      2A public-preserve vs private/error Fail-Closed clear + async delete_item & update_item declassify single-day clear
"""

import asyncio
import base64
from concurrent.futures import ThreadPoolExecutor
import inspect
import io
import json
import time
from types import SimpleNamespace
from typing import Any, List
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
from google.genai import types as gtypes
from PIL import Image
import pytest

import main as backend_main
from main import app
from routers import ai as ai_router
from routers import gdpr as gdpr_router
from routers import trips as trips_router
from routers import users as users_router
from services import decision_client
from services import geocode_service
from services import intent_router
from services import memory_service
from services import model_manager
from services.memory_service import MemoryService
from services.stream_sanitizer import StreamLookaheadSanitizer
from utils import deps

DUMMY_KEY = "AIzaSy" + "SentinelTestKey_DummyOnly_000000000"
OWNER_UID = "11111111-1111-4111-8111-111111111111"
COLLAB_UID = "22222222-2222-4222-8222-222222222222"
TRIP_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
ITEM_UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"


def _make_png_data_url(w: int = 120, h: int = 120) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color=(120, 180, 220)).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _extract_json_logs(stdout_text: str, event_name: str) -> List[dict]:
    found: List[dict] = []
    for line in (stdout_text or "").splitlines():
        s = line.strip()
        if not s.startswith("{") or f'"{event_name}"' not in s:
            continue
        try:
            obj = json.loads(s)
            if isinstance(obj, dict) and obj.get("event") == event_name:
                found.append(obj)
        except Exception:
            continue
    return found


# ═══════════════════════════════════════════════════════════════════════════════
# A1: Intent Router Batch Pattern, Negation Guard & ReDoS
# ═══════════════════════════════════════════════════════════════════════════════

def test_a1_itinerary_pattern_batch_positive_negated_and_redos():
    for pos in (
        "我要兩個都加入",
        "我要這兩個都加入",
        "全部排進去",
        "通通加到行程",
        "這三個全部都加入第二天",
        "這幾個都排入",
    ):
        assert intent_router.ITINERARY_PATTERN.search(pos) is not None, f"Expected match: {pos}"

    for neg in (
        "這兩個都不用加入了",
        "不要這兩個都加入",
        "不要把這兩個都加入",
        "不用兩個都加入",
        "別全部排進去",
        "先不用加了謝謝",
        "北海道神宮營業時間？",
    ):
        assert intent_router.ITINERARY_PATTERN.search(neg) is None, f"Unexpected match: {neg}"

    # Linear O(N) ReDoS check on 20K pathological input
    t0 = time.perf_counter()
    intent_router.ITINERARY_PATTERN.search("不要這兩個" * 4000 + "x")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert elapsed_ms < 50.0, f"ITINERARY_PATTERN took {elapsed_ms:.1f}ms (potential ReDoS)"


# ═══════════════════════════════════════════════════════════════════════════════
# A2: Retain Priority, 4-Layer Gate (Decision 1A), Sentinel & Accompanying Text
# ═══════════════════════════════════════════════════════════════════════════════

def test_a2_search_retain_explicit_action_priority_and_decline_exclusion():
    # Explicit action MUST NOT be killed by decision_retain=False
    for msg in ("我要兩個都加入", "全部排進去", "幫我把淺草寺加到第二天", "add both to day 2"):
        assert backend_main._should_retain_search_itinerary_tools(msg, [], [], decision_retain=False) is True

    # Declines MUST return False even when decision_retain is None or False
    for msg in ("這兩個都不用加入了", "不要把這兩個加入", "don't add both to day 2", "先不用加了"):
        assert backend_main._should_retain_search_itinerary_tools(msg, [], [], decision_retain=False) is False
        assert backend_main._should_retain_search_itinerary_tools(msg, [], [], decision_retain=None) is False

    # Never bare-match "兩個" without explicit add verb
    assert backend_main._should_retain_search_itinerary_tools("這兩個有免費停車嗎", [], [], decision_retain=False) is False
    assert backend_main._should_retain_search_itinerary_tools("這兩個有免費停車嗎", [], [], decision_retain=None) is False


def test_a2_four_layer_safety_gate_decision_1a_and_gemma_isolation():
    tools = [model_manager.ADD_ITINERARY_TOOL]
    d2_high_meta = {
        "source": "gemini-decision-2",
        "confidence": 0.96,
        "needs_place_cards_or_itinerary_tools": True,
    }

    # Positive triggers -> True
    for pos in ("我要兩個都加入", "全部排進去", "這三個全部都加入第二天", "add both to day 2"):
        assert backend_main._should_force_add_itinerary_mode(
            "ITINERARY", pos, d2_high_meta, tools=tools, has_image=False
        ) is True, f"Should enable mode=ANY for: {pos}"

    # Missing-card report after false claim with high-conf Decision 2 -> True
    assert backend_main._should_force_add_itinerary_mode(
        "ITINERARY", "根本沒有", d2_high_meta, tools=tools, has_image=False
    ) is True
    assert backend_main._should_force_add_itinerary_mode(
        "ITINERARY", "沒看到卡片啊", d2_high_meta, tools=tools, has_image=False
    ) is True

    # Layer 1 blocks: wrong intent, image attached, missing tool
    assert backend_main._should_force_add_itinerary_mode("CHAT", "根本沒有", d2_high_meta, tools=tools) is False
    assert backend_main._should_force_add_itinerary_mode("SEARCH", "我要兩個都加入", d2_high_meta, tools=tools) is False
    assert backend_main._should_force_add_itinerary_mode("ITINERARY", "我要兩個都加入", d2_high_meta, tools=tools, has_image=True) is False
    assert backend_main._should_force_add_itinerary_mode("ITINERARY", "我要兩個都加入", d2_high_meta, tools=[model_manager.EXPENSE_TOOL]) is False

    # Layer 2 blocks: decline / hesitation / removal / edit-move + R6b iOS curly apostrophe, gap & colloquial decline bypasses
    for declined in (
        "這兩個都不用加入了",
        "先不用加了謝謝",
        "這兩個先不加入",
        "不想加入行程",
        "我不想加進第二天",
        "先不排進去",
        "這兩個不加了",
        "暫不加入",
        "我再想想",
        "把行程裡的北海道神宮拿掉",
        "免了，我再自己加入就好",
        "其實不需要那麼麻煩把一蘭拉麵跟敘敘苑全都加到第二天",
        "No need, I will add it later",
        "I don\u2019t want to add it",
        "I would rather not add both",
        "I won't add both to day 2",
        "Never automatically add that",
        "Show me my Day 2 schedule",
        "幫我把第二天一蘭拉麵改到晚上七點",
    ):
        assert backend_main._should_force_add_itinerary_mode(
            "ITINERARY", declined, d2_high_meta, tools=tools
        ) is False, f"R6b gate MUST block: {declined}"

    # Retain search tools & fast-path also block colloquial declines, iOS curly apostrophe, and invisible-char bypasses
    for decl_retain in (
        "I don't want to add it to my itinerary",
        "I don\u2019t want to add it to my itinerary",
        "I would rather not add both",
        "I won't add both to day 2",
        "這兩個先不加入",
        "不想加入行程",
        "這兩個不\u200b用加入",
    ):
        assert backend_main._should_retain_search_itinerary_tools(
            decl_retain, [], [], decision_retain=False
        ) is False, f"Retain gate MUST block: {decl_retain}"
        assert intent_router._fast_path_classify_with_source(decl_retain)[0] != "ITINERARY"

    # Layer 3 (Decision 1A) blocks: composite factual questions (including unpunctuated) MUST stay mode=AUTO so answers never evaporate
    for composite_q in (
        "把這兩個都加到第二天，另外順便問北海道神宮幾點關門？",
        "幫我把淺草寺加入第二天，順便問一下營業時間",
        "把這兩個都加到第二天，順便告訴我地址跟怎麼走",
        "add both to day 2, also what time does Hokkaido Shrine close?",
        "Add both to Day 2 and tell me when they open and where they are",
        "北海道神宮營業時間？",
    ):
        assert backend_main._should_force_add_itinerary_mode(
            "ITINERARY", composite_q, d2_high_meta, tools=tools
        ) is False, f"Decision 1A MUST keep mode=AUTO for composite query: {composite_q}"

    # Layer 4 blocks: low-conf non-action text
    assert backend_main._should_force_add_itinerary_mode(
        "ITINERARY", "根本沒有", {"source": "gemini-decision-2", "confidence": 0.60, "needs_place_cards_or_itinerary_tools": True}, tools=tools
    ) is False


@pytest.mark.asyncio
async def test_a2_call_with_fallback_forces_any_only_for_gemini_never_gemma():
    seen_configs: List[tuple] = []

    class _FakeChat:
        def __init__(self, model_name, cfg):
            self.model_name = model_name
            self.cfg = cfg

        async def send_message(self, msg):
            seen_configs.append((self.model_name, self.cfg))
            cand = SimpleNamespace(
                content=SimpleNamespace(parts=[SimpleNamespace(text="OK", thought=False, function_call=None, thought_signature=None)]),
                grounding_metadata=None,
                finish_reason="STOP",
            )
            return SimpleNamespace(candidates=[cand], text="OK")

    fake_client = MagicMock()
    fake_client.aio.chats.create.side_effect = lambda model, history, config: _FakeChat(model, config)

    with patch.object(model_manager, "get_cached_client", return_value=fake_client):
        await model_manager.call_with_fallback(
            api_key=DUMMY_KEY,
            history=[],
            message="我要兩個都加入",
            intent_type="ITINERARY",
            routing_strategy=["gemini-3.5-flash-lite"],
            tools=[model_manager.ADD_ITINERARY_TOOL],
            force_tool_names=["add_itinerary_item"],
        )
        await model_manager.call_with_fallback(
            api_key=DUMMY_KEY,
            history=[],
            message="我要兩個都加入",
            intent_type="ITINERARY",
            routing_strategy=["gemma-4-31b-it"],
            tools=[model_manager.ADD_ITINERARY_TOOL],
            force_tool_names=["add_itinerary_item"],
        )

    assert len(seen_configs) == 2
    gem_model, gem_cfg = seen_configs[0]
    gemma_model, gemma_cfg = seen_configs[1]
    assert gem_model == "gemini-3.5-flash-lite"
    assert gem_cfg.tool_config is not None
    assert gem_cfg.tool_config.function_calling_config.mode == gtypes.FunctionCallingConfigMode.ANY
    assert gem_cfg.tool_config.function_calling_config.allowed_function_names == ["add_itinerary_item"]

    assert gemma_model == "gemma-4-31b-it"
    gemma_fc_cfg = getattr(getattr(gemma_cfg, "tool_config", None), "function_calling_config", None)
    assert gemma_fc_cfg is None or gemma_fc_cfg.mode != gtypes.FunctionCallingConfigMode.ANY


def test_a2_thought_signature_sentinel_and_neutral_dangling_fr():
    real_sig = b"real_binary_sig_1234"
    history = [
        {"role": "user", "parts": [{"text": "推薦景點"}]},
        {
            "role": "model",
            "rawParts": [
                {"functionCall": {"name": "add_itinerary_item", "args": {"place_name": "淺草寺"}}},
                {
                    "functionCall": {
                        "name": "add_itinerary_item",
                        "args": {"place_name": "晴空塔"},
                        "thought_signature": base64.b64encode(real_sig).decode("ascii"),
                    }
                },
            ],
        },
    ]
    built = model_manager.build_chat_history(history)
    model_parts = built[1].parts
    assert model_parts[0].thought_signature == b"skip_thought_signature_validator"
    assert model_parts[1].thought_signature == real_sig

    # Auto-repaired dangling functionResponse keeps status=="client_handled" AND sets neutral saved_to_itinerary=False
    fr_part = built[2].parts[0]
    assert fr_part.function_response.response["status"] == "client_handled"
    assert fr_part.function_response.response["saved_to_itinerary"] is False


def test_a2_generate_dynamic_accompanying_text_merges_top_items_stringified_and_aliases():
    fcs = [
        {
            "functionCall": {
                "name": "add_itinerary_item",
                "args": {
                    "place": "北海道神宮",
                    "items": json.dumps([
                        {"name": "北海道神宮"},  # duplicate -> deduped
                        {"title": "六花亭 圓山店"},
                        {"place_name": "圓山動物園"},
                    ]),
                },
            }
        }
    ]
    txt = backend_main.generate_dynamic_accompanying_text(fcs, is_en=False)
    assert "北海道神宮" in txt
    assert "六花亭 圓山店" in txt
    assert "圓山動物園" in txt
    assert txt.count("北海道神宮") == 1


# ═══════════════════════════════════════════════════════════════════════════════
# A3: /api/chat/summarize 1200-char prefix allowance
# ═══════════════════════════════════════════════════════════════════════════════

def test_a3_summarize_endpoint_allows_1200_chars_for_rolling_summary_prefix():
    long_summary = "[對話記憶摘要] " + ("札幌圓山公園與湯咖哩重點" * 60)  # > 700 chars
    long_turn = "一般對話訊息內容" * 50  # 400 chars -> capped to 200
    captured_prompts: List[str] = []

    async def fake_call_extraction(api_key, prompt, **kwargs):
        captured_prompts.append(prompt)
        return "精簡滾動摘要完成"

    tc = TestClient(app)
    with patch.object(backend_main, "call_extraction", side_effect=fake_call_extraction):
        res = tc.post(
            "/api/chat/summarize",
            json={
                "history": [
                    {"role": "model", "displayContent": long_summary},
                    {"role": "user", "displayContent": long_turn},
                ],
                "locale": "zh",
            },
            headers={"X-Gemini-API-Key": DUMMY_KEY},
        )
    assert res.status_code == 200
    assert len(captured_prompts) == 1
    assert long_summary[:600] in captured_prompts[0]
    assert long_turn not in captured_prompts[0]
    assert (long_turn[:200] + "...") in captured_prompts[0]


# ═══════════════════════════════════════════════════════════════════════════════
# A4: StreamLookaheadSanitizer Enhanced Protocol Detection & Zero-Swallow
# ═══════════════════════════════════════════════════════════════════════════════

def test_a4_stream_sanitizer_arbitrary_key_order_top_array_and_zero_swallow():
    def _run(chunks: List[str]):
        san = StreamLookaheadSanitizer(window_size=30)
        out: List[str] = []
        for c in chunks:
            out.extend(san.feed(c))
        tail, parsed = san.flush()
        out.extend(tail)
        return "".join(out), parsed

    # 1. Arbitrary key order + day_number
    txt1, fc1 = _run([
        "幫你排好了！",
        '{"category": "restaurant", "day_number": 2, "place_name": "Suage 湯咖哩"}',
        "祝你用餐愉快！",
    ])
    assert "幫你排好了！" in txt1 and "祝你用餐愉快！" in txt1
    assert "Suage" not in txt1
    assert fc1 == {"category": "restaurant", "day_number": 2, "place_name": "Suage 湯咖哩"}

    # 2. Top-level array [{...}, {...}] split across chunks
    txt2, fc2 = _run([
        "兩個景點如下：\n```json\n[",
        '{"place_name": "北海道神宮", "day_number": 2}, ',
        '{"name": "六花亭", "category": "cafe", "day": 2}',
        "]\n```\n希望你喜歡！",
    ])
    assert "兩個景點如下：" in txt2 and "希望你喜歡！" in txt2
    assert fc2 is not None and len(fc2["items"]) == 2
    assert fc2["items"][0]["place_name"] == "北海道神宮"
    assert fc2["items"][1]["name"] == "六花亭"

    # 3. Non-protocol JSON MUST NOT be swallowed (emitted verbatim)
    txt3, fc3 = _run(['範例資料如下：{"name": "Alice", "age": 28} 就是這樣。'])
    assert fc3 is None
    assert '{"name": "Alice", "age": 28}' in txt3
    assert "就是這樣。" in txt3

    # 4. Broken/unclosed JSON on flush() MUST NOT be swallowed
    txt4, fc4 = _run(['請看：{"place_name": "未閉合景點", "day": 2'])
    assert fc4 is None
    assert '{"place_name": "未閉合景點", "day": 2' in txt4

    # 5. R6b Sentinel Remediation: accumulator memory cap enforced even when no '{' or '[' has arrived
    from services.stream_sanitizer import _MAX_JSON_ACCUMULATOR_CHARS
    cap_san = StreamLookaheadSanitizer()
    cap_san.in_json = True
    oversized = "```json\n" + ("a" * (_MAX_JSON_ACCUMULATOR_CHARS + 512))
    cap_san.json_accumulator = oversized
    cap_emitted: List[str] = []
    cap_san._try_complete_json(cap_emitted)
    assert cap_san.in_json is False
    assert cap_san.json_accumulator == ""
    assert "".join(cap_emitted) == oversized

    # 6. Adversarial regressions: parent day + alias items, mixed top+items, duration-first key,
    #    >30-char indented fenced array chunk split, multi-object day inheritance, split closing fence, non-numeric amount
    txt5, fc5 = _run(['幫你排好了！{"day": 2, "items": [{"name": "北海道神宮"}, {"name": "六花亭"}]}完成！'])
    assert txt5 == "幫你排好了！完成！" and fc5 == {"day": 2, "items": [{"name": "北海道神宮"}, {"name": "六花亭"}]}

    txt6, fc6 = _run(['{"place_name": "北海道神宮", "day": 2, "items": [{"name": "六花亭"}]}'])
    assert txt6 == "" and fc6 is not None and fc6["place_name"] == "北海道神宮"

    txt7, fc7 = _run(['好的：{"duration": "1.5h", "place_name": "北海道神宮", "day": 2} 祝愉快'])
    assert txt7 == "好的： 祝愉快" and fc7 == {"duration": "1.5h", "place_name": "北海道神宮", "day": 2}

    txt8, fc8 = _run([
        '好的！以下幫您整理兩個北海道景點：\n```json\n[\n    {\n        "place_nam',
        'e": "北海道神宮", "day": 2},\n    {"place_name": "六花亭", "day": 2}\n]\n```\n完成！',
    ])
    assert txt8 == "好的！以下幫您整理兩個北海道景點：\n完成！"
    assert fc8 is not None and len(fc8["items"]) == 2

    txt9, fc9 = _run([
        '{"day": 2, "items": [{"place_name": "A"}]} 接著 {"day": 3, "items": [{"place_name": "B"}]}'
    ])
    assert txt9 == " 接著 " and fc9 == {"items": [{"day": 2, "place_name": "A"}, {"day": 3, "place_name": "B"}]}

    txt10, fc10 = _run(['好\n```json\n{"place_name": "北海道神宮", "day": 2}', '\n```\n完成'])
    assert txt10 == "好\n完成" and fc10 == {"place_name": "北海道神宮", "day": 2}

    txt11, fc11 = _run(['範例：{"title": "拉麵", "amount": "lots"}'])
    assert fc11 is None and '{"title": "拉麵", "amount": "lots"}' in txt11

    # 7. R7c Sentinel Remediation: huge 400-digit int no OverflowError, prose items/catalog/null-day not swallowed
    txt12, fc12 = _run(['大數字：{"amount": ' + ('9' * 400) + ', "currency": "JPY"}'])
    assert fc12 is None and ('9' * 50) in txt12
    for prose_json in (
        '{"items": ["apple", "banana"]}',
        '{"description": "Product list", "items": [{"name": "Laptop"}]}',
        '{"day": null, "items": [{"name": "Foo"}]}',
    ):
        txt_p, fc_p = _run([f"範例：{prose_json} 結束"])
        assert fc_p is None and prose_json in txt_p, (prose_json, txt_p, fc_p)


# ═══════════════════════════════════════════════════════════════════════════════
# B1: ai.py HH:MM(:SS)? Time-First Sorting & Header Protection
# ═══════════════════════════════════════════════════════════════════════════════

def test_b1_time_first_sort_hhmmss_and_header_protection():
    assert ai_router._parse_hhmm_minutes("09:30:00") == 570
    assert ai_router._parse_hhmm_minutes("9:05:59") == 545
    assert ai_router._parse_hhmm_minutes("invalid") is None

    items = [
        {"time_slot": "", "place_name": "彈性備案", "sort_order": 0},
        {"time_slot": "14:00:00", "place_name": "下午景點", "sort_order": 1},
        {"time_slot": "09:30", "place_name": "上午景點", "sort_order": 5},
        {"time_slot": "09:30:00", "place_name": "上午第二站", "sort_order": 6},
    ]
    sorted_names = [x["place_name"] for x in sorted(items, key=ai_router._sort_key_day_item)]
    assert sorted_names == ["上午景點", "上午第二站", "下午景點", "彈性備案"]

    # Header sitting between two mapped stops MUST NOT falsely trigger "跨無座標站"
    captured_summary: List[str] = []

    async def _fake_cal(_key, summary):
        captured_summary.append(summary)
        return {
            "dims": {"pacing": 18, "route": 18, "duration": 18, "fatigue": 18, "timing": 18},
            "total": 90,
            "status": "HEALTHY",
            "low_confidence_dims": [],
            "model": "gemini-decision-2",
        }

    sb = MagicMock()

    def _tbl(name: str):
        t = MagicMock()
        if name == "itineraries":
            t.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[{"id": TRIP_UUID, "created_by": OWNER_UID, "content": {}}]
            )
            t.update.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"id": TRIP_UUID}])
        elif name == "trip_members":
            t.select.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"user_id": OWNER_UID}])
        elif name == "itinerary_items":
            t.select.return_value.eq.return_value.eq.return_value.order.return_value.execute.return_value = MagicMock(
                data=[
                    {"time_slot": "09:00:00", "place_name": "北海道神宮", "category": "sightseeing", "notes": "", "location_lat": 43.0541, "location_lng": 141.3078, "is_private": False, "sort_order": 3},
                    {"time_slot": "11:00", "place_name": "午餐分隔標題", "category": "header", "notes": "", "location_lat": None, "location_lng": None, "is_private": False, "sort_order": 2},
                    {"time_slot": "11:30:00", "place_name": "六花亭 圓山店", "category": "cafe", "notes": "", "location_lat": 43.0558, "location_lng": 141.3144, "is_private": False, "sort_order": 1},
                ]
            )
        return t

    sb.table.side_effect = _tbl
    sb.rpc.side_effect = lambda fn, p: MagicMock(execute=MagicMock(side_effect=Exception("PGRST202")))
    app.dependency_overrides[deps.get_supabase] = lambda: sb
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        with patch.object(ai_router, "_calibrate_day_review_scores", side_effect=_fake_cal), \
             patch.object(ai_router, "call_extraction", AsyncMock(return_value="順暢行程！")):
            res = TestClient(app).post(
                f"/api/ai/trips/{TRIP_UUID}/days/1/ai-review?locale=zh",
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
    finally:
        app.dependency_overrides.clear()
    assert res.status_code == 200
    assert captured_summary and "距前站 0.6km" in captured_summary[0]
    assert "跨無座標站" not in captured_summary[0]
    assert "時段倒置" not in captured_summary[0]


# ═══════════════════════════════════════════════════════════════════════════════
# B2: Image Branches Strip remove_itinerary_item & Respect Whitelisted intent_hint
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_b2_image_branches_strip_remove_and_respect_intent_hint():
    def _make_dec_client(intent_choice: str, img_type: str, img_conf: float, img_read: float = 0.9):
        resp = MagicMock()
        resp.answers = {
            "intent": SimpleNamespace(choice=intent_choice, confidence=0.90),
            "needs_query_rewrite": SimpleNamespace(noul=0.1, confidence=0.9),
            "is_specific_landmark_inquiry": SimpleNamespace(noul=0.05, confidence=0.95),
            "needs_place_cards_or_itinerary_tools": SimpleNamespace(noul=0.8, confidence=0.9),
            "needs_nearby_poi_search": SimpleNamespace(noul=0.05, confidence=0.95),
            "nearby_poi_category": SimpleNamespace(choice="none", confidence=0.95),
            "has_explicit_preference": SimpleNamespace(noul=0.02, confidence=0.98),
            "image_type": SimpleNamespace(choice=img_type, confidence=img_conf),
            "image_readable": SimpleNamespace(noul=img_read, confidence=0.95),
        }
        c = MagicMock()
        c.aio.decisions.sdk_configuration = MagicMock(retry_config=None)
        c.aio.decisions.create = AsyncMock(return_value=resp)
        return c

    # 1. Post-Stage-2a whitelisted intent_hint="diagnosis" on attached image -> DIAGNOSIS while preserving image_type/readable
    intent_diag, _, meta_diag = await intent_router.classify_chat_intent_with_meta(
        "幫我看看這張圖跟行程順不順",
        api_key=DUMMY_KEY,
        genai_client=_make_dec_client("search", "social_or_itinerary_screenshot", 0.92, 0.88),
        intent_hint="diagnosis",
        image_bytes=b"fake_jpeg_bytes",
        image_mime="image/jpeg",
    )
    assert intent_diag == "DIAGNOSIS"
    assert meta_diag["image_type"] == "social_or_itinerary_screenshot"
    assert meta_diag["image_readable_prob"] == 0.88

    # Non-whitelisted intent_hint="remove_itinerary" MUST be ignored
    intent_bad, _, _ = await intent_router.classify_chat_intent_with_meta(
        "幫我看這張圖",
        api_key=DUMMY_KEY,
        genai_client=_make_dec_client("search", "menu_or_sign", 0.90),
        intent_hint="remove_itinerary",
        image_bytes=b"fake_jpeg_bytes",
        image_mime="image/jpeg",
    )
    assert intent_bad == "SEARCH"

    # 2. /api/chat tool matrix across all image types: ZERO remove_itinerary_item unless REMOVE_ITINERARY
    captured_tools: List[set] = []

    async def _fake_llm(**kwargs):
        names = {
            getattr(d, "name", None)
            for t in (kwargs.get("tools") or [])
            for d in (getattr(t, "function_declarations", None) or [])
        }
        captured_tools.append(names)
        return {"text": "OK", "raw_parts": [{"text": "OK"}], "model_used": "m", "grounding_metadata": None}

    tc = TestClient(app)
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        cases = [
            ("search", "receipt_or_invoice", 0.96, None, {"add_expense"}),
            ("expense", "receipt_or_invoice", 0.96, "itinerary", {"add_itinerary_item", "add_expense"}),
            ("search", "social_or_itinerary_screenshot", 0.93, None, {"add_itinerary_item"}),
            ("search", "menu_or_sign", 0.90, None, {"add_itinerary_item", "add_expense"}),
            ("search", "receipt_or_invoice", 0.60, None, {"add_itinerary_item", "add_expense"}),
            ("remove_itinerary", "social_or_itinerary_screenshot", 0.92, None, {"remove_itinerary_item"}),
        ]
        for intent_choice, img_type, img_conf, hint_val, expected_names in cases:
            payload = {"message": "處理這張圖", "image": _make_png_data_url(), "locale": "zh"}
            if hint_val is not None:
                payload["intent_hint"] = hint_val
            with patch.object(intent_router, "get_cached_client", return_value=_make_dec_client(intent_choice, img_type, img_conf)), \
                 patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
                 patch("main.call_with_fallback", side_effect=_fake_llm):
                res = tc.post(
                    "/api/chat",
                    json=payload,
                    headers={"X-Gemini-API-Key": DUMMY_KEY},
                )
            assert res.status_code == 200
            assert captured_tools[-1] == expected_names, f"Case {(intent_choice, img_type, img_conf, hint_val)} got {captured_tools[-1]}"
    finally:
        app.dependency_overrides.clear()


# ═══════════════════════════════════════════════════════════════════════════════
# B3: Zero-PII Structured Telemetry (decision_fallback & chat_sync_summary)
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_b3_zero_pii_structured_telemetry_across_all_components(capsys):
    secret_text = "MY_PRIVATE_SECRET_PII_TEXT_999"

    # 1. day_review_calibrate fallback log
    with patch.object(ai_router, "get_cached_client", return_value=MagicMock()), \
         patch.object(ai_router, "call_decision", AsyncMock(return_value=decision_client.DecisionCallResult(
             answers=None, status="timeout", model="gemini-decision-2", error=asyncio.TimeoutError()
         ))):
        assert await ai_router._calibrate_day_review_scores(DUMMY_KEY, f"1. 09:00 | {secret_text}") is None

    # 2. geocode_country fallback log + Decision2/Fallback match & exception paths MUST never log PII/key to stdout
    geocode_service.__reset_geocode_runtime_state_for_testing()
    with patch.object(geocode_service, "get_cached_client", return_value=MagicMock()), \
         patch.object(geocode_service, "call_decision", AsyncMock(return_value=decision_client.DecisionCallResult(
             answers={}, status="ok", model="gemini-decision-2"
         ))), \
         patch.object(model_manager, "call_extraction", AsyncMock(return_value="")):
        await geocode_service._detect_country_with_decision(
            "title",
            secret_text,
            DUMMY_KEY,
            tag_name="trip_title",
            decision_instruction="detect",
            fallback_prompt_fn=lambda x: x,
            timeout_sec=0.0,
        )

    geocode_service.__reset_geocode_runtime_state_for_testing()
    with patch.object(geocode_service, "get_cached_client", return_value=MagicMock()), \
         patch.object(geocode_service, "call_decision", AsyncMock(return_value=decision_client.DecisionCallResult(
             answers={"country": SimpleNamespace(choice="JP", confidence=0.95)},
             status="ok",
             model="gemini-decision-2",
         ))):
        assert await geocode_service._detect_country_with_decision(
            "title",
            f"Tokyo {secret_text}",
            DUMMY_KEY,
            tag_name="trip_title",
            decision_instruction="detect",
            fallback_prompt_fn=lambda x: x,
            timeout_sec=1.0,
        ) == "JP"

    geocode_service.__reset_geocode_runtime_state_for_testing()
    with patch.object(geocode_service, "get_cached_client", return_value=MagicMock()), \
         patch.object(geocode_service, "call_decision", AsyncMock(return_value=decision_client.DecisionCallResult(
             answers={}, status="ok", model="gemini-decision-2"
         ))), \
         patch.object(model_manager, "call_extraction", AsyncMock(return_value="JP")):
        assert await geocode_service._detect_country_with_decision(
            "query",
            f"Osaka {secret_text}",
            DUMMY_KEY,
            tag_name="query",
            decision_instruction="detect",
            fallback_prompt_fn=lambda x: x,
            timeout_sec=1.0,
        ) == "JP"

    geocode_service.__reset_geocode_runtime_state_for_testing()
    with patch.object(geocode_service, "get_cached_client", return_value=MagicMock()), \
         patch.object(geocode_service, "call_decision", AsyncMock(return_value=decision_client.DecisionCallResult(
             answers={}, status="ok", model="gemini-decision-2"
         ))), \
         patch.object(model_manager, "call_extraction", AsyncMock(side_effect=RuntimeError(f"upstream fail {DUMMY_KEY} {secret_text}"))):
        assert await geocode_service._detect_country_with_decision(
            "query",
            f"Kyoto {secret_text}",
            DUMMY_KEY,
            tag_name="query",
            decision_instruction="detect",
            fallback_prompt_fn=lambda x: x,
            timeout_sec=1.0,
        ) is None

    # Also verify legacy patched call_extraction_server exception branch never leaks raw exception details
    with patch.object(geocode_service, "call_extraction_server", AsyncMock(side_effect=RuntimeError(f"legacy fail {DUMMY_KEY} {secret_text}"))):
        assert await geocode_service._detect_country_with_decision(
            "title",
            f"Nara {secret_text}",
            DUMMY_KEY,
            tag_name="trip_title",
            decision_instruction="detect",
            fallback_prompt_fn=lambda x: x,
            timeout_sec=1.0,
        ) is None

    # 3. intent_router decision_fallback flag WITHOUT altering meta["source"]
    with patch.object(intent_router, "get_cached_client", return_value=MagicMock()), \
         patch.object(intent_router, "call_decision", AsyncMock(return_value=decision_client.DecisionCallResult(
             answers=None, status="timeout", model="gemini-decision-2", error=asyncio.TimeoutError()
         ))), \
         patch.object(intent_router, "_workhorse_classify_with_meta", AsyncMock(return_value=("SEARCH", intent_router._base_decision_meta("workhorse")))):
        _, _, meta = await intent_router.classify_chat_intent_with_meta(
            f"模糊問題 {secret_text}", api_key=DUMMY_KEY
        )
    assert meta["source"] == "workhorse"
    assert meta["decision_fallback"] is True

    # 4. /api/chat emits chat_sync_summary with zero PII/Key
    tc = TestClient(app)
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        with patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", AsyncMock(return_value={
                 "text": "OK", "raw_parts": [{"text": "OK"}], "model_used": "gemini-3.5-flash-lite", "grounding_metadata": None
             })):
            r_chat = tc.post(
                "/api/chat",
                json={"message": f"你好 {secret_text}", "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert r_chat.status_code == 200
    finally:
        app.dependency_overrides.clear()

    out = capsys.readouterr().out
    fb_logs = _extract_json_logs(out, "decision_fallback")
    components = {entry.get("component") for entry in fb_logs}
    assert {"day_review_calibrate", "geocode_country", "intent_router"}.issubset(components)

    sync_logs = _extract_json_logs(out, "chat_sync_summary")
    assert len(sync_logs) >= 1
    last_sync = sync_logs[-1]
    assert last_sync["outcome"] == "ok"
    assert last_sync["model_used"] == "gemini-3.5-flash-lite"
    assert isinstance(last_sync["decision_fallback"], bool)

    # Zero PII / API Key / UUID across BOTH structured JSON logs and plain stdout (CodeQL #198/#199 guard)
    assert secret_text not in out
    assert DUMMY_KEY not in out
    for log_obj in fb_logs + sync_logs:
        raw_json = json.dumps(log_obj, ensure_ascii=False)
        assert secret_text not in raw_json
        assert DUMMY_KEY not in raw_json
        assert OWNER_UID not in raw_json


# ═══════════════════════════════════════════════════════════════════════════════
# B4: MemoryService 60s TTL Cache, 1A Spoken Cues, 2A Precision + Delete/Update
# ═══════════════════════════════════════════════════════════════════════════════

@pytest.mark.asyncio
async def test_b4_memory_service_60s_cache_isolation_thread_safety_and_all_invalidations(monkeypatch):
    memory_service.__reset_memory_cache_for_testing()
    db_hits = {"count": 0}
    user_rows = {
        OWNER_UID: [{"category": "diet", "preference": "不吃牛肉", "updated_at": "2026-12-20T00:00:00Z"}],
        COLLAB_UID: [{"category": "pace", "preference": "慢節奏", "updated_at": "2026-12-20T00:00:00Z"}],
    }

    class _FakePrefSB:
        def table(self, name: str):
            t = MagicMock()
            if name == "user_preferences":
                def _sel(*args, **kwargs):
                    q = MagicMock()
                    def _eq(col, val):
                        inner = MagicMock()
                        def _exec():
                            db_hits["count"] += 1
                            return MagicMock(data=list(user_rows.get(val, [])))
                        inner.execute.side_effect = _exec
                        return inner
                    q.eq.side_effect = _eq
                    return q
                t.select.side_effect = _sel
                t.upsert.return_value.execute.return_value = MagicMock(data=[{"id": "p1"}])
                t.delete.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"id": "p1"}])
            return t

    sb = _FakePrefSB()

    # 1. Cache hit avoids 2nd DB round-trip; cross-user & locale strictly isolated
    ctx1 = await MemoryService.get_preferences_context(OWNER_UID, sb, locale="zh")
    ctx2 = await MemoryService.get_preferences_context(OWNER_UID, sb, locale="zh")
    assert "不吃牛肉" in ctx1 and ctx1 == ctx2
    assert db_hits["count"] == 1

    ctx_en = await MemoryService.get_preferences_context(OWNER_UID, sb, locale="en")
    assert "Based on previous conversations" in ctx_en
    assert db_hits["count"] == 2

    ctx_other = await MemoryService.get_preferences_context(COLLAB_UID, sb, locale="zh")
    assert "慢節奏" in ctx_other and "不吃牛肉" not in ctx_other
    assert db_hits["count"] == 3

    # 2. extract_preferences invalidates via try...finally EVEN when mid-upsert fails
    call_idx = {"n": 0}
    def _flaky_table(name: str):
        t = sb.table(name)
        if name == "user_preferences":
            def _upsert(*args, **kwargs):
                call_idx["n"] += 1
                m = MagicMock()
                if call_idx["n"] == 2:
                    m.execute.side_effect = RuntimeError("mid-batch DB error")
                else:
                    m.execute.return_value = MagicMock(data=[{"id": "p2"}])
                return m
            t.upsert.side_effect = _upsert
        return t

    sb_flaky = MagicMock()
    sb_flaky.table.side_effect = _flaky_table
    # Seed cache for OWNER_UID on sb_flaky
    await MemoryService.get_preferences_context(OWNER_UID, sb_flaky, locale="zh")
    hits_before = db_hits["count"]
    with patch.object(memory_service, "call_extraction", AsyncMock(return_value=json.dumps({
        "preferences": [
            {"category": "diet", "preference": "不吃辣"},
            {"category": "pace", "preference": "晚起"},
        ]
    }))):
        await MemoryService.extract_preferences(OWNER_UID, "我不吃辣也喜歡晚起", "好的", DUMMY_KEY, sb_flaky)
    # Next read MUST miss cache (invalidated in finally!)
    await MemoryService.get_preferences_context(OWNER_UID, sb_flaky, locale="zh")
    assert db_hits["count"] == hits_before + 1

    # 3. users.py delete_my_preference invalidates cache
    hits_pre_del = db_hits["count"]
    sb_del = MagicMock()
    def _del_table(name: str):
        t = MagicMock()
        if name == "user_preferences":
            def _sel(cols="*"):
                q = MagicMock()
                if cols == "user_id":
                    q.eq.return_value.execute.return_value = MagicMock(data=[{"user_id": OWNER_UID}])
                else:
                    q.eq.return_value.execute.side_effect = lambda: (db_hits.__setitem__("count", db_hits["count"] + 1), MagicMock(data=list(user_rows[OWNER_UID])))[1]
                return q
            t.select.side_effect = _sel
            t.delete.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"id": "pref-1"}])
        return t
    sb_del.table.side_effect = _del_table
    await MemoryService.get_preferences_context(OWNER_UID, sb_del, locale="zh")
    assert db_hits["count"] == hits_pre_del + 1
    users_router.delete_my_preference("pref-1", user_id=OWNER_UID, supabase=sb_del)
    await MemoryService.get_preferences_context(OWNER_UID, sb_del, locale="zh")
    assert db_hits["count"] == hits_pre_del + 2

    # 4. gdpr.py delete_user_data invalidates cache
    app.dependency_overrides[deps.get_supabase] = lambda: sb_del
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        with patch.object(gdpr_router, "destroy_cloudinary_assets", AsyncMock(return_value=0)):
            tc = TestClient(app)
            r_gdpr = tc.delete(f"/api/user/{OWNER_UID}/data")
        assert r_gdpr.status_code == 200
    finally:
        app.dependency_overrides.clear()
    hits_pre_gdpr_check = db_hits["count"]
    await MemoryService.get_preferences_context(OWNER_UID, sb_del, locale="zh")
    assert db_hits["count"] == hits_pre_gdpr_check + 1

    # 5. TTL expiry after _PREF_CACHE_TTL_SEC (300s) triggers fresh read (still cached at 299s)
    base_t = 1000.0
    monkeypatch.setattr(memory_service.time, "monotonic", lambda: base_t)
    await MemoryService.get_preferences_context(OWNER_UID, sb, locale="zh")
    hits_at_t0 = db_hits["count"]
    monkeypatch.setattr(memory_service.time, "monotonic", lambda: base_t + memory_service._PREF_CACHE_TTL_SEC - 1.0)
    await MemoryService.get_preferences_context(OWNER_UID, sb, locale="zh")
    assert db_hits["count"] == hits_at_t0
    monkeypatch.setattr(memory_service.time, "monotonic", lambda: base_t + memory_service._PREF_CACHE_TTL_SEC + 1.0)
    await MemoryService.get_preferences_context(OWNER_UID, sb, locale="zh")
    assert db_hits["count"] == hits_at_t0 + 1

    # 6. Thread-safety stress test (concurrent invalidations & reads)
    def _hammer(i: int):
        MemoryService.invalidate_user_cache(f"user-{i % 4}")
        return True

    with ThreadPoolExecutor(max_workers=8) as pool:
        assert all(pool.map(_hammer, range(64)))

    # 7. R6 Sentinel Remediation: TOCTOU stale writeback, non-list/soft-error cache poisoning, and whitespace user_id
    import threading
    memory_service.__reset_memory_cache_for_testing()
    db_entered = threading.Event()
    db_release = threading.Event()
    toctou_state = {"calls": 0, "rows": [{"category": "diet", "preference": "stale_pref"}]}

    class _ToctouSB:
        def table(self, _name: str):
            q = MagicMock()
            def _exec():
                toctou_state["calls"] += 1
                snap = list(toctou_state["rows"])
                if toctou_state["calls"] == 1:
                    db_entered.set()
                    assert db_release.wait(timeout=2.0)
                return SimpleNamespace(data=snap, error=None)
            q.select.return_value.eq.return_value.execute.side_effect = _exec
            return q

    sb_toctou = _ToctouSB()
    reader_task = asyncio.create_task(MemoryService.get_preferences_context("toctou-u1", sb_toctou, locale="en"))
    assert await asyncio.to_thread(db_entered.wait, 2.0)
    toctou_state["rows"] = [{"category": "diet", "preference": "fresh_no_beef"}]
    MemoryService.invalidate_user_cache("toctou-u1")
    db_release.set()
    first_res = await reader_task
    assert "stale_pref" in first_res
    second_res = await MemoryService.get_preferences_context("toctou-u1", sb_toctou, locale="en")
    assert "fresh_no_beef" in second_res and "stale_pref" not in second_res

    # Non-list / soft-error responses MUST NOT negative-cache "" for 60s
    soft_responses = [
        SimpleNamespace(data=None, error="transient error"),
        SimpleNamespace(data=[], error={"message": "db busy"}),
        SimpleNamespace(data=[{"category": "diet", "preference": "no_shellfish"}], error=None),
    ]
    sb_soft = MagicMock()
    sb_soft.table.return_value.select.return_value.eq.return_value.execute.side_effect = soft_responses
    assert await MemoryService.get_preferences_context("soft-u1", sb_soft, locale="en") == ""
    assert await MemoryService.get_preferences_context("soft-u1", sb_soft, locale="en") == ""
    recovered = await MemoryService.get_preferences_context("soft-u1", sb_soft, locale="en")
    assert "no_shellfish" in recovered

    # Whitespace-only user_id MUST short-circuit without touching DB or cache
    sb_ws = MagicMock()
    assert await MemoryService.get_preferences_context("   \t ", sb_ws, locale="zh") == ""
    sb_ws.table.assert_not_called()


def test_b4_1a_spoken_preference_cues_and_benign_budget_questions():
    for pos in (
        "我不太敢吃生魚片",
        "我們預算三千以內",
        "飯店預算 5000 日幣以內",
        "比較喜歡安靜的小巷咖啡廳",
        "早上起不來，不要排太早",
        "我不吃牛肉",
    ):
        assert backend_main._has_explicit_preference_cue(pos) is True, f"Missed 1A cue: {pos}"

    for neg in (
        "去東京五天預算多少錢？",
        "這兩家你比較喜歡哪個？",
        "北海道神宮營業時間？",
        "晴空塔門票多少？",
    ):
        assert backend_main._has_explicit_preference_cue(neg) is False, f"False positive 1A cue: {neg}"


def test_b4_2a_public_preserve_private_clear_error_failclosed_and_item_delete_declassify():
    assert inspect.iscoroutinefunction(trips_router.delete_item), "delete_item MUST be async def to share trip_lock"

    def _run_join_case(private_query_mode: str) -> dict:
        state = {"content": {"day_ai_reviews": {"1": "Day 1 review", "2": "Day 2 review"}}}

        def _table(name: str):
            t = MagicMock()
            if name == "itineraries":
                t.select.return_value.eq.return_value.execute.side_effect = lambda: MagicMock(
                    data=[{
                        "id": TRIP_UUID,
                        "title": "Hokkaido",
                        "created_by": OWNER_UID,
                        "content": json.loads(json.dumps(state["content"])),
                    }]
                )
                def _upd(payload: dict):
                    q = MagicMock()
                    def _exec():
                        if "content" in payload:
                            state["content"] = json.loads(json.dumps(payload["content"]))
                        return MagicMock(data=[{"id": TRIP_UUID}])
                    q.eq.return_value.execute.side_effect = _exec
                    return q
                t.update.side_effect = _upd
            elif name == "itinerary_items":
                chain = t.select.return_value.eq.return_value.eq.return_value.limit.return_value
                if private_query_mode == "public_empty":
                    chain.execute.return_value = MagicMock(data=[])
                elif private_query_mode == "has_private":
                    chain.execute.return_value = MagicMock(data=[{"id": ITEM_UUID}])
                elif private_query_mode == "error":
                    chain.execute.side_effect = RuntimeError("DB timeout")
                elif private_query_mode == "soft_error":
                    chain.execute.return_value = SimpleNamespace(data=[], error={"message": "DB busy"})
            elif name == "trip_members":
                t.insert.return_value.execute.return_value = MagicMock(data=[{"id": "m2"}])
            elif name == "users":
                t.select.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"id": COLLAB_UID}])
            return t

        sb = MagicMock()
        sb.table.side_effect = _table
        sb.rpc.side_effect = lambda fn, p: MagicMock(execute=MagicMock(side_effect=Exception("PGRST202")))
        app.dependency_overrides[deps.get_supabase] = lambda: sb
        app.dependency_overrides[deps.get_verified_user] = lambda: COLLAB_UID
        try:
            res = TestClient(app).post(
                "/api/trips/join-trip",
                json={"share_code": "HKD1", "user_id": COLLAB_UID, "user_name": "Buddy"},
            )
            assert res.status_code == 200
        finally:
            app.dependency_overrides.clear()
        return state["content"]["day_ai_reviews"]

    # 1. Confirmed pure-public trip -> reviews PRESERVED
    assert _run_join_case("public_empty") == {"1": "Day 1 review", "2": "Day 2 review"}
    # 2. Has is_private=True item -> reviews CLEARED
    assert _run_join_case("has_private") == {}
    # 3. Query error or soft-error -> Fail-Closed CLEARED
    assert _run_join_case("error") == {}
    assert _run_join_case("soft_error") == {}

    # 4. DELETE private item clears ONLY that day's review (preserves other days)
    state_del = {"content": {"day_ai_reviews": {"1": "Day 1 keep", "2": "Day 2 has secret ring"}}}
    def _del_table_router(name: str):
        t = MagicMock()
        if name == "itinerary_items":
            t.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[{"itinerary_id": TRIP_UUID, "day_number": 2, "is_private": True}]
            )
            t.delete.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"id": ITEM_UUID}])
        elif name == "trip_members":
            t.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"user_id": OWNER_UID}])
        elif name == "itineraries":
            t.select.return_value.eq.return_value.execute.side_effect = lambda: MagicMock(
                data=[{"id": TRIP_UUID, "created_by": OWNER_UID, "content": json.loads(json.dumps(state_del["content"]))}]
            )
            def _upd(payload: dict):
                q = MagicMock()
                def _exec():
                    if "content" in payload:
                        state_del["content"] = json.loads(json.dumps(payload["content"]))
                    return MagicMock(data=[{"id": TRIP_UUID}])
                q.eq.return_value.execute.side_effect = _exec
                return q
            t.update.side_effect = _upd
        return t

    sb_del_item = MagicMock()
    sb_del_item.table.side_effect = _del_table_router
    sb_del_item.rpc.side_effect = lambda fn, p: MagicMock(execute=MagicMock(side_effect=Exception("PGRST202")))
    app.dependency_overrides[deps.get_supabase] = lambda: sb_del_item
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        r_del = TestClient(app).delete(f"/api/trips/items/{ITEM_UUID}")
    finally:
        app.dependency_overrides.clear()
    assert r_del.status_code == 200
    assert state_del["content"]["day_ai_reviews"] == {"1": "Day 1 keep"}

    # 5. PATCH item flipping is_private True -> False clears ONLY that day's review
    state_upd = {"content": {"day_ai_reviews": {"1": "Day 1 keep", "2": "Day 2 old private review"}}}
    def _upd_table_router(name: str):
        t = MagicMock()
        if name == "itinerary_items":
            t.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[{
                    "itinerary_id": TRIP_UUID,
                    "day_number": 2,
                    "link_url": None,
                    "website_link": None,
                    "sub_items": [],
                    "location_lat": 43.06,
                    "location_lng": 141.35,
                    "image_url": None,
                    "image_urls": [],
                    "place_name": "Secret Spot",
                    "is_private": True,
                }]
            )
            t.update.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"id": ITEM_UUID, "is_private": False}])
        elif name == "trip_members":
            t.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"user_id": OWNER_UID}])
        elif name == "itineraries":
            t.select.return_value.eq.return_value.execute.side_effect = lambda: MagicMock(
                data=[{"id": TRIP_UUID, "created_by": OWNER_UID, "content": json.loads(json.dumps(state_upd["content"]))}]
            )
            def _upd(payload: dict):
                q = MagicMock()
                def _exec():
                    if "content" in payload:
                        state_upd["content"] = json.loads(json.dumps(payload["content"]))
                    return MagicMock(data=[{"id": TRIP_UUID}])
                q.eq.return_value.execute.side_effect = _exec
                return q
            t.update.side_effect = _upd
        return t

    sb_upd_item = MagicMock()
    sb_upd_item.table.side_effect = _upd_table_router
    sb_upd_item.rpc.side_effect = lambda fn, p: MagicMock(execute=MagicMock(side_effect=Exception("PGRST202")))
    app.dependency_overrides[deps.get_supabase] = lambda: sb_upd_item
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        r_upd = TestClient(app).patch(f"/api/trips/items/{ITEM_UUID}", json={"is_private": False})
    finally:
        app.dependency_overrides.clear()
    assert r_upd.status_code == 200
    assert state_upd["content"]["day_ai_reviews"] == {"1": "Day 1 keep"}

    # 6. R7b Sentinel Remediation: Fail-Closed 503 if review clear fails (MUST NOT delete or declassify private item!)
    mutated = {"deleted": False, "updated": False}

    def _fail_clear_table(name: str):
        t = MagicMock()
        if name == "itinerary_items":
            t.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[{
                    "itinerary_id": TRIP_UUID, "day_number": 2, "is_private": True,
                    "link_url": None, "website_link": None, "sub_items": [],
                    "location_lat": None, "location_lng": None, "image_url": None,
                    "image_urls": [], "place_name": "Secret",
                }]
            )
            t.delete.return_value.eq.return_value.execute.side_effect = lambda: (
                mutated.__setitem__("deleted", True), MagicMock(data=[{"id": ITEM_UUID}])
            )[1]
            t.update.return_value.eq.return_value.execute.side_effect = lambda: (
                mutated.__setitem__("updated", True), MagicMock(data=[{"id": ITEM_UUID}])
            )[1]
        elif name == "trip_members":
            t.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(data=[{"user_id": OWNER_UID}])
        elif name == "itineraries":
            t.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[{"id": TRIP_UUID, "created_by": OWNER_UID, "content": {"day_ai_reviews": {"2": "Secret"}}}]
            )
            t.update.return_value.eq.return_value.execute.side_effect = RuntimeError("DB write timeout")
        return t

    sb_fail = MagicMock()
    sb_fail.table.side_effect = _fail_clear_table
    sb_fail.rpc.side_effect = lambda fn, p: MagicMock(execute=MagicMock(side_effect=Exception("PGRST202")))
    app.dependency_overrides[deps.get_supabase] = lambda: sb_fail
    app.dependency_overrides[deps.get_verified_user] = lambda: OWNER_UID
    try:
        r_del_fail = TestClient(app).delete(f"/api/trips/items/{ITEM_UUID}")
        r_upd_fail = TestClient(app).patch(f"/api/trips/items/{ITEM_UUID}", json={"is_private": False})
    finally:
        app.dependency_overrides.clear()
    assert r_del_fail.status_code == 503 and mutated["deleted"] is False
    assert r_upd_fail.status_code == 503 and mutated["updated"] is False
