"""
Sentinel Suite: Pure Decline Tool Stripping (`add_itinerary_item`)
==================================================================
Covers:
1. Full 16+ sentence classification matrix for `_is_pure_decline_add_itinerary`:
   - Pure declines (ZH / EN / curly apostrophe / zero-width char bypass)
   - Self-deferrals (ZH / EN, with & without question marks)
   - Decline + factual question / permission question
   - Mixed decline + positive add (ZH / EN / delete+add / replace+add / Beppu place name)
   - Decline add + non-add actions (delete / expense)
   - Pure positive / neutral / empty inputs
2. `_strip_tool_declarations`: strips only excluded declarations, preserves sibling tools,
   returns `None` when emptied (NEVER `[]`), preserves non-function tools.
3. `/api/chat`: strips `add_itinerary_item` on pure decline (both text-only and attached-image),
   retains `remove_itinerary_item` and `add_expense`, keeps `add_itinerary_item` on mixed
   decline+add, normalizes empty `chat_tools=[]` to `None` on attached-image requests, and
   preserves attached-image tools on positive add without `sync_pre_skip_web_search` clearing them.
4. `/api/chat/stream`: strips `add_itinerary_item` across SEARCH/ITINERARY/COMPOSITE/DIAGNOSIS,
   nullifies `tool_config` when tools become `None`, and omits `[Place Card Guidance]` /
   `【空間卡片建議】` from `geo_prompt` on pure decline while keeping factual coordinates.
"""

import base64
import io
from types import SimpleNamespace
from typing import Any, List
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
from google.genai import types as gtypes
from PIL import Image
import pytest

import main as backend_main
from main import app
from services import model_manager
from utils import deps

DUMMY_KEY = "AIzaSy" + "DeclineStripSentinelDummy00000000"
SYNTH_UID = "12345678-1234-4123-8123-123456789abc"


class _MockAsyncStream:
    def __init__(self, chunks):
        self._chunks = list(chunks)
        self._idx = 0

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self._idx >= len(self._chunks):
            raise StopAsyncIteration
        item = self._chunks[self._idx]
        self._idx += 1
        return item


def _make_chunk(text: str):
    cand = SimpleNamespace(
        content=SimpleNamespace(parts=[SimpleNamespace(text=text)]),
        grounding_metadata=None,
    )
    return SimpleNamespace(
        candidates=[cand],
        text=text,
        function_calls=None,
        usage_metadata=None,
    )


def _extract_decl_names(tools: Any) -> set[str]:
    if not isinstance(tools, list):
        return set()
    return {
        getattr(d, "name", None)
        for t in tools
        for d in (getattr(t, "function_declarations", None) or [])
        if getattr(d, "name", None)
    }


def _make_png_data_url() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(100, 140, 180)).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


# ==============================================================================
# 1. Full 16+ Sentence Matrix for _is_pure_decline_add_itinerary
# ==============================================================================

@pytest.mark.parametrize(
    ("message", "expected"),
    [
        # Pure declines (ZH / EN / iOS curly apostrophe / zero-width char bypass)
        ("這兩個先不用加入", True),
        ("先不要加進第二天，謝謝", True),
        ("這兩個不\u200b用加入", True),
        ("Don't add both to day 2", True),
        ("I don\u2019t want to add it to my itinerary", True),
        ("I would rather not schedule both right now", True),
        ("Skip adding this one, just tell me the opening hours", True),
        # Self-deferrals & permission questions after decline
        ("先不用加入，我再自己加入就好", True),
        ("不用加入行程，晚點再加", True),
        ("Don't add it now, I'll add it myself later", True),
        ("Don't add it now, can I add it later?", True),
        ("不要加入，順便問一下營業時間跟可以之後再加嗎？", True),
        # Decline add + sibling non-add action (must strip add_itinerary_item ONLY)
        ("不要加入行程，幫我刪除淺草寺", True),
        ("先不用加入，順便幫我記帳拉麵 1200 日圓", True),
        # Mixed decline + explicit positive add (MUST return False -> keep add_itinerary_item)
        ("不要加入一蘭拉麵，改把敘敘苑加入第二天", False),
        ("不要加入一蘭拉麵，把淺草寺刪除再把敘敘苑加入第二天", False),
        ("Don't add ramen, instead replace it and add sushi", False),
        ("不要加入由布院，改把別府溫泉加入第二天", False),
        ("不要加入一蘭拉麵，改把別家拉麵加入第二天", False),
        ("不要加入這間，把別的景點加入第二天", False),
        ("不要加入這間，把別間咖啡廳加入第二天", False),
        # Pure positive / neutral / empty (MUST return False)
        ("幫我把淺草寺加入第二天", False),
        ("東京晴空塔幾點開門？", False),
        ("", False),
        (None, False),
    ],
)
def test_is_pure_decline_add_itinerary_matrix(message, expected):
    assert backend_main._is_pure_decline_add_itinerary(message) is expected, (
        f"Unexpected result for {message!r}: expected {expected}"
    )


# ==============================================================================
# 2. _strip_tool_declarations Edge Cases
# ==============================================================================

def test_strip_tool_declarations_edge_cases():
    # Stripping the sole declaration returns None (NEVER empty list [])
    only_add = [model_manager.ADD_ITINERARY_TOOL]
    assert backend_main._strip_tool_declarations(only_add, frozenset({"add_itinerary_item"})) is None

    # Empty list normalizes to None
    assert backend_main._strip_tool_declarations([], frozenset({"add_itinerary_item"})) is None
    assert backend_main._strip_tool_declarations(None, frozenset({"add_itinerary_item"})) is None

    # Mixed tool keeps sibling declarations intact
    expense_decl = model_manager.EXPENSE_TOOL.function_declarations[0]
    combined = [
        gtypes.Tool(
            function_declarations=[
                model_manager.ADD_ITINERARY_DECL,
                model_manager.REMOVE_ITINERARY_DECL,
                expense_decl,
            ]
        )
    ]
    stripped = backend_main._strip_tool_declarations(combined, frozenset({"add_itinerary_item"}))
    assert isinstance(stripped, list) and len(stripped) == 1
    assert _extract_decl_names(stripped) == {"remove_itinerary_item", "add_expense"}

    # Preserves non-function tool (function_declarations is None)
    non_fn_tool = SimpleNamespace(google_search=True, function_declarations=None)
    mixed_tools = [model_manager.ADD_ITINERARY_TOOL, non_fn_tool]
    kept = backend_main._strip_tool_declarations(mixed_tools, frozenset({"add_itinerary_item"}))
    assert kept == [non_fn_tool]


# ==============================================================================
# 3. /api/chat Endpoint Integration
# ==============================================================================

def test_api_chat_strips_add_itinerary_on_pure_decline_and_keeps_siblings():
    captured_calls: List[dict] = []

    async def _fake_llm(**kwargs):
        captured_calls.append(kwargs)
        return {
            "text": "好的，不幫您加入。",
            "raw_parts": [{"text": "好的，不幫您加入。"}],
            "model_used": "gemini-3.1-flash-lite",
            "grounding_metadata": None,
        }

    tc = TestClient(app)
    app.dependency_overrides[deps.get_verified_user] = lambda: SYNTH_UID
    try:
        # Case A: Pure decline with ONLY ADD_ITINERARY_TOOL -> tools becomes None (not [])
        with patch("main.classify_chat_intent_with_meta", AsyncMock(return_value=("ITINERARY", [model_manager.ADD_ITINERARY_TOOL], {}))), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "這兩個不\u200b用加入，我再自己加入就好", "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert captured_calls[-1]["tools"] is None

        # Case B: Decline add + delete/expense -> add_itinerary_item stripped, siblings kept
        expense_decl = model_manager.EXPENSE_TOOL.function_declarations[0]
        combo_tools = [
            gtypes.Tool(
                function_declarations=[
                    model_manager.ADD_ITINERARY_DECL,
                    model_manager.REMOVE_ITINERARY_DECL,
                    expense_decl,
                ]
            )
        ]
        with patch("main.classify_chat_intent_with_meta", AsyncMock(return_value=("COMPOSITE", combo_tools, {}))), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "不要加入行程，幫我刪除淺草寺並記帳 1200 日圓", "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert _extract_decl_names(captured_calls[-1]["tools"]) == {"remove_itinerary_item", "add_expense"}

        # Case C: Mixed decline + positive add -> add_itinerary_item preserved
        with patch("main.classify_chat_intent_with_meta", AsyncMock(return_value=("ITINERARY", [model_manager.ADD_ITINERARY_TOOL], {}))), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "不要加入一蘭拉麵，改把敘敘苑加入第二天", "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert "add_itinerary_item" in _extract_decl_names(captured_calls[-1]["tools"])

        # Case D: Image attached + only server-only / empty resolved_tools -> normalizes [] to None (NEVER leaks [])
        server_only_tool = gtypes.Tool(
            function_declarations=[
                gtypes.FunctionDeclaration(name="search_web", description="Server-only web search")
            ]
        )
        for resolved_empty_case in ([server_only_tool], [model_manager.REMOVE_ITINERARY_TOOL], []):
            with patch(
                "main.classify_chat_intent_with_meta",
                AsyncMock(
                    return_value=(
                        "CHAT",
                        resolved_empty_case,
                        {"image_type": "menu_or_sign", "image_type_confidence": 0.95},
                    )
                ),
            ), \
                 patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
                 patch("main.call_with_fallback", side_effect=_fake_llm):
                res = tc.post(
                    "/api/chat",
                    json={"message": "幫我翻譯這張菜單", "image": _make_png_data_url(), "locale": "zh"},
                    headers={"X-Gemini-API-Key": DUMMY_KEY},
                )
            assert res.status_code == 200
            assert captured_calls[-1]["tools"] is None, (
                f"Expected None (not []) for attached image with {resolved_empty_case!r}, got {captured_calls[-1]['tools']!r}"
            )

        # Case E: Image attached + pure decline -> strips add_itinerary_item (normalizes to None when sole tool, preserves sibling add_expense)
        with patch(
            "main.classify_chat_intent_with_meta",
            AsyncMock(
                return_value=(
                    "ITINERARY",
                    [model_manager.ADD_ITINERARY_TOOL],
                    {"image_type": "social_or_itinerary_screenshot", "image_type_confidence": 0.95},
                )
            ),
        ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "不要加入行程，幫我翻譯菜單", "image": _make_png_data_url(), "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert captured_calls[-1]["tools"] is None

        with patch(
            "main.classify_chat_intent_with_meta",
            AsyncMock(
                return_value=(
                    "COMPOSITE",
                    [model_manager.ADD_ITINERARY_TOOL, model_manager.EXPENSE_TOOL],
                    {"image_type": "receipt_or_invoice", "image_type_confidence": 0.95},
                )
            ),
        ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "不要加入行程，幫我翻譯菜單並記帳", "image": _make_png_data_url(), "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert _extract_decl_names(captured_calls[-1]["tools"]) == {"add_expense"}

        # Case F: Image attached + positive add -> retains add_itinerary_item (sync_pre_skip_web_search MUST NOT clear image tools)
        pure_time_hit = {
            "matched": True,
            "is_pure_time_query": True,
            "context_block": "[CURRENT TIME] Tokyo 12:00 JST",
            "display_name": "Tokyo",
        }
        with patch("services.temporal_service.resolve_world_time_context", return_value=pure_time_hit), \
             patch(
                 "main.classify_chat_intent_with_meta",
                 AsyncMock(
                     return_value=(
                         "ITINERARY",
                         [model_manager.ADD_ITINERARY_TOOL],
                         {"image_type": "social_or_itinerary_screenshot", "image_type_confidence": 0.95},
                     )
                 ),
             ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "幫我把這張截圖加入第二天", "image": _make_png_data_url(), "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert "add_itinerary_item" in _extract_decl_names(captured_calls[-1]["tools"])

        # Control: Text-only pure time query DOES clear tools via sync_pre_skip_web_search
        with patch("services.temporal_service.resolve_world_time_context", return_value=pure_time_hit), \
             patch(
                 "main.classify_chat_intent_with_meta",
                 AsyncMock(return_value=("ITINERARY", [model_manager.ADD_ITINERARY_TOOL], {})),
             ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "現在東京幾點", "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert captured_calls[-1]["tools"] is None

        # Case G: Image attached + REMOVE_ITINERARY + pure decline -> keeps remove_itinerary_item, strips add_itinerary_item, normalizes empty server-only to None
        with patch(
            "main.classify_chat_intent_with_meta",
            AsyncMock(
                return_value=(
                    "REMOVE_ITINERARY",
                    [model_manager.ADD_ITINERARY_TOOL, model_manager.REMOVE_ITINERARY_TOOL],
                    {"image_type": "social_or_itinerary_screenshot", "image_type_confidence": 0.95},
                )
            ),
        ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "不要加入行程，幫我刪除淺草寺", "image": _make_png_data_url(), "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert _extract_decl_names(captured_calls[-1]["tools"]) == {"remove_itinerary_item"}

        with patch(
            "main.classify_chat_intent_with_meta",
            AsyncMock(
                return_value=(
                    "REMOVE_ITINERARY",
                    [server_only_tool],
                    {"image_type": "menu_or_sign", "image_type_confidence": 0.95},
                )
            ),
        ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
             patch("main.call_with_fallback", side_effect=_fake_llm):
            res = tc.post(
                "/api/chat",
                json={"message": "幫我看這張圖", "image": _make_png_data_url(), "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert captured_calls[-1]["tools"] is None

        # Case H: Image attached + unclassified_image_upload (img_type=None) + pure decline with zero-width/curly apostrophe -> strips add_itinerary_item, keeps add_expense
        for decline_msg in ("不\u200b要加入行程，幫我翻譯這張收據", "Don\u2019t add this menu, just translate it"):
            with patch(
                "main.classify_chat_intent_with_meta",
                AsyncMock(return_value=("CHAT", [], {"image_type": None, "image_type_confidence": 0.0})),
            ), \
                 patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")), \
                 patch("main.call_with_fallback", side_effect=_fake_llm):
                res = tc.post(
                    "/api/chat",
                    json={"message": decline_msg, "image": _make_png_data_url(), "locale": "zh"},
                    headers={"X-Gemini-API-Key": DUMMY_KEY},
                )
            assert res.status_code == 200
            assert _extract_decl_names(captured_calls[-1]["tools"]) == {"add_expense"}
    finally:
        app.dependency_overrides.clear()


def test_api_chat_real_call_with_fallback_does_not_resurrect_itinerary_tools_on_explicit_none():
    """End-to-end guard: explicit tools=None from /api/chat pure decline MUST clear ITINERARY default tools in real call_with_fallback."""
    model_manager.__reset_circuit_state_for_testing()
    seen_configs: List[Any] = []

    class _FakeChat:
        def __init__(self, cfg):
            self._cfg = cfg

        async def send_message(self, _msg):
            seen_configs.append(self._cfg)
            cand = SimpleNamespace(
                content=SimpleNamespace(
                    parts=[SimpleNamespace(text="好的，僅翻譯菜單，不加入行程。", thought=False, function_call=None, thought_signature=None)]
                ),
                grounding_metadata=None,
                finish_reason="STOP",
            )
            return SimpleNamespace(candidates=[cand], text="好的，僅翻譯菜單，不加入行程。")

    fake_client = MagicMock()
    fake_client.aio.chats.create.side_effect = lambda model, history, config: _FakeChat(config)

    tc = TestClient(app)
    app.dependency_overrides[deps.get_verified_user] = lambda: SYNTH_UID
    try:
        with patch.object(model_manager, "get_cached_client", return_value=fake_client), \
             patch.object(model_manager, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]), \
             patch(
                 "main.classify_chat_intent_with_meta",
                 AsyncMock(
                     return_value=(
                         "ITINERARY",
                         [model_manager.ADD_ITINERARY_TOOL],
                         {"image_type": "social_or_itinerary_screenshot", "image_type_confidence": 0.95},
                     )
                 ),
             ), \
             patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")):
            res = tc.post(
                "/api/chat",
                json={"message": "不要加入行程，幫我翻譯菜單", "image": _make_png_data_url(), "locale": "zh"},
                headers={"X-Gemini-API-Key": DUMMY_KEY},
            )
        assert res.status_code == 200
        assert len(seen_configs) == 1
        assert seen_configs[-1].tools is None
        assert seen_configs[-1].tool_config is None
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_call_with_fallback_tools_sentinel_semantics():
    """Explicit tools=None or tools=[] MUST clear intent default tools; omitting tools preserves intent defaults."""
    model_manager.__reset_circuit_state_for_testing()
    seen_tools: List[Any] = []

    class _FakeChat:
        def __init__(self, cfg):
            self._cfg = cfg

        async def send_message(self, _msg):
            seen_tools.append(self._cfg.tools)
            cand = SimpleNamespace(
                content=SimpleNamespace(
                    parts=[SimpleNamespace(text="OK", thought=False, function_call=None, thought_signature=None)]
                ),
                grounding_metadata=None,
                finish_reason="STOP",
            )
            return SimpleNamespace(candidates=[cand], text="OK")

    fake_client = MagicMock()
    fake_client.aio.chats.create.side_effect = lambda model, history, config: _FakeChat(config)

    with patch.object(model_manager, "get_cached_client", return_value=fake_client):
        # 1. Explicit tools=None clears ITINERARY default tools
        await model_manager.call_with_fallback(
            api_key=DUMMY_KEY,
            history=[],
            message="先不用加入",
            intent_type="ITINERARY",
            routing_strategy=["gemini-3.1-flash-lite"],
            tools=None,
        )
        # 2. Explicit tools=[] clears ITINERARY default tools to None (never sends [])
        await model_manager.call_with_fallback(
            api_key=DUMMY_KEY,
            history=[],
            message="純聊天",
            intent_type="ITINERARY",
            routing_strategy=["gemini-3.1-flash-lite"],
            tools=[],
        )
        # 3. Omitting tools preserves ITINERARY default tools
        await model_manager.call_with_fallback(
            api_key=DUMMY_KEY,
            history=[],
            message="把淺草寺加入第二天",
            intent_type="ITINERARY",
            routing_strategy=["gemini-3.1-flash-lite"],
        )

    assert seen_tools[0] is None
    assert seen_tools[1] is None
    assert "add_itinerary_item" in _extract_decl_names(seen_tools[2])


def test_sanitize_config_for_model_normalizes_empty_tools_list_to_none():
    """Defense-in-depth: sanitize_config_for_model must never leak tools=[] or dangling tool_config on Gemini, Gemma, or unknown models."""
    dangling_tc = gtypes.ToolConfig(
        function_calling_config=gtypes.FunctionCallingConfig(
            mode=gtypes.FunctionCallingConfigMode.ANY,
            allowed_function_names=["add_itinerary_item"],
        )
    )
    for model_name in (
        "gemini-3.1-flash-lite",
        "gemma-4-31b-it",
        "unknown-future-model-v9",
        "gemini-4-future-flash",
    ):
        cfg = gtypes.GenerateContentConfig(tools=[], tool_config=dangling_tc)
        safe = model_manager.sanitize_config_for_model(cfg, model_name, "ITINERARY")
        assert safe.tools is None, f"Expected None (not []) for {model_name}, got {safe.tools!r}"
        assert safe.tool_config is None, (
            f"Expected dangling tool_config cleared to None for {model_name}, got {safe.tool_config!r}"
        )


def test_api_chat_attached_image_with_intent_hint_and_pure_decline_strips_add_tool_and_never_forces_any():
    """Attached image + intent_hint + pure decline across force_itinerary_tool / force_expense_tool / unclassified_image_upload
    MUST strip add_itinerary_item and NEVER trigger force_tool_names / mode=ANY."""
    model_manager.__reset_circuit_state_for_testing()
    seen_configs: List[Any] = []

    class _FakeChat:
        def __init__(self, cfg):
            self._cfg = cfg

        async def send_message(self, _msg):
            seen_configs.append(self._cfg)
            cand = SimpleNamespace(
                content=SimpleNamespace(
                    parts=[SimpleNamespace(text="好的，不幫您加入行程。", thought=False, function_call=None, thought_signature=None)]
                ),
                grounding_metadata=None,
                finish_reason="STOP",
            )
            return SimpleNamespace(candidates=[cand], text="好的，不幫您加入行程。")

    fake_client = MagicMock()
    fake_client.aio.chats.create.side_effect = lambda model, history, config: _FakeChat(config)

    cases = [
        # (intent_hint, routed_intent, routed_tools, meta, expected_remaining_tool_names)
        (
            "itinerary",
            "ITINERARY",
            [model_manager.ADD_ITINERARY_TOOL],
            {"image_type": "social_or_itinerary_screenshot", "image_type_confidence": 0.95, "intent_hint_applied": "ITINERARY"},
            set(),
        ),
        (
            "itinerary",
            "ITINERARY",
            [model_manager.ADD_ITINERARY_TOOL],
            {"image_type": "receipt_or_invoice", "image_type_confidence": 0.95, "intent_hint_applied": "ITINERARY"},
            {"add_expense"},
        ),
        (
            "itinerary",
            "ITINERARY",
            [model_manager.ADD_ITINERARY_TOOL],
            {"image_type": None, "image_type_confidence": 0.40, "intent_hint_applied": "ITINERARY"},
            {"add_expense"},
        ),
    ]

    tc = TestClient(app)
    app.dependency_overrides[deps.get_verified_user] = lambda: SYNTH_UID
    try:
        for hint, routed_intent, routed_tools, meta, expected_names in cases:
            seen_configs.clear()
            with patch.object(model_manager, "get_cached_client", return_value=fake_client), \
                 patch.object(model_manager, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]), \
                 patch(
                     "main.classify_chat_intent_with_meta",
                     AsyncMock(return_value=(routed_intent, routed_tools, meta)),
                 ), \
                 patch("main.MemoryService.get_preferences_context", AsyncMock(return_value="")):
                res = tc.post(
                    "/api/chat",
                    json={
                        "message": "先不用加入行程，幫我看看這張圖就好",
                        "image": _make_png_data_url(),
                        "intent_hint": hint,
                        "locale": "zh",
                    },
                    headers={"X-Gemini-API-Key": DUMMY_KEY},
                )
            assert res.status_code == 200
            assert len(seen_configs) == 1
            cfg = seen_configs[-1]
            if not expected_names:
                assert cfg.tools is None
            else:
                assert _extract_decl_names(cfg.tools) == expected_names
            assert "add_itinerary_item" not in _extract_decl_names(cfg.tools)
            assert cfg.tool_config is None
    finally:
        app.dependency_overrides.clear()


# ==============================================================================
# 4. /api/chat/stream Integration (Tools + geo_prompt)
# ==============================================================================

@pytest.mark.asyncio
async def test_stream_pure_decline_strips_add_tool_and_omits_geo_place_card_guidance():
    model_manager.__reset_circuit_state_for_testing()
    captured: List[dict] = []

    async def _capture_stream(*, model, contents, config):
        all_texts = [
            getattr(p, "text", "")
            for c in (contents or [])
            for p in (getattr(c, "parts", None) or [])
            if getattr(p, "text", None)
        ]
        captured.append({
            "model": model,
            "tools": config.tools,
            "tool_config": config.tool_config,
            "prompt_text": "\n".join(all_texts),
        })
        return _MockAsyncStream([_make_chunk("好的，僅提供附近景點資訊給您參考。")])

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = _capture_stream

    fake_geo = [
        {"name": "淺草一蘭拉麵", "category": "restaurant", "lat": 35.7123, "lng": 139.7966, "distance_m": 180}
    ]
    fake_search_res = [
        {"title": "淺草美食指南", "url": "https://example.com/asakusa", "snippet": "淺草周邊餐廳整理"}
    ]

    # Case 1: SEARCH + geo_results + pure decline -> add_itinerary_item stripped, geo coords kept, NO Place Card Guidance
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(
             backend_main,
             "classify_chat_intent_with_meta",
             AsyncMock(
                 return_value=(
                     "SEARCH",
                     [gtypes.Tool(function_declarations=[model_manager.ADD_ITINERARY_DECL, model_manager.REMOVE_ITINERARY_DECL])],
                     {"needs_nearby_poi_search": True, "nearby_poi_category": "restaurant", "needs_place_cards_or_itinerary_tools": True},
                 )
             ),
         ), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={"search_query": "淺草附近拉麵", "local_query": "", "global_query": "", "landmark_name": ""})), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=fake_search_res)), \
         patch("services.poi_service.execute_resilient_nearby_search", AsyncMock(return_value=fake_geo)), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        events = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="幫我查淺草附近拉麵就好，先不用加入行程",
                raw_user_message="幫我查淺草附近拉麵就好，先不用加入行程",
                locale="zh",
            )
        ]

    assert "event: done" in "".join(events)
    c1 = captured[-1]
    assert "add_itinerary_item" not in _extract_decl_names(c1["tools"])
    assert "35.7123" in c1["prompt_text"]
    assert "【空間卡片建議】" not in c1["prompt_text"]
    assert "[Place Card Guidance]" not in c1["prompt_text"]
    assert "add_itinerary_item" not in c1["prompt_text"]

    # Case 2: ITINERARY intent + ONLY add_itinerary_item + pure decline -> tools=None and tool_config=None
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(
             backend_main,
             "classify_chat_intent_with_meta",
             AsyncMock(return_value=("ITINERARY", [model_manager.ADD_ITINERARY_TOOL], {})),
         ), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        events2 = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="Don't add it now, I'll add it myself later",
                raw_user_message="Don't add it now, I'll add it myself later",
                locale="en",
            )
        ]

    assert "event: done" in "".join(events2)
    c2 = captured[-1]
    assert c2["tools"] is None
    assert c2["tool_config"] is None

    # Case 3 (Benign control): SEARCH + geo_results + non-decline -> retains add_itinerary_item & Place Card Guidance
    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client), \
         patch.object(
             backend_main,
             "classify_chat_intent_with_meta",
             AsyncMock(
                 return_value=(
                     "SEARCH",
                     [gtypes.Tool(function_declarations=[model_manager.ADD_ITINERARY_DECL, model_manager.REMOVE_ITINERARY_DECL])],
                     {"needs_nearby_poi_search": True, "nearby_poi_category": "restaurant", "needs_place_cards_or_itinerary_tools": True},
                 )
             ),
         ), \
         patch.object(backend_main, "extract_search_queries_with_lite", AsyncMock(return_value={"search_query": "Asakusa ramen", "local_query": "", "global_query": "", "landmark_name": ""})), \
         patch.object(backend_main, "execute_web_search", AsyncMock(return_value=fake_search_res)), \
         patch("services.poi_service.execute_resilient_nearby_search", AsyncMock(return_value=fake_geo)), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        events3 = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="Recommend ramen near Asakusa",
                raw_user_message="Recommend ramen near Asakusa",
                locale="en",
            )
        ]

    assert "event: done" in "".join(events3)
    c3 = captured[-1]
    assert "add_itinerary_item" in _extract_decl_names(c3["tools"])
    assert "[Place Card Guidance]" in c3["prompt_text"]


@pytest.mark.asyncio
async def test_stream_pure_decline_suppresses_synthetic_add_itinerary_json_but_keeps_expense():
    """Hallucinated JSON blocks in text must NOT synthesize add_itinerary_item on pure decline, while add_expense remains allowed."""
    model_manager.__reset_circuit_state_for_testing()

    async def _stream_with_itinerary_json(*, model, contents, config):
        return _MockAsyncStream([
            _make_chunk("好的，先提供淺草寺介紹：\n"),
            _make_chunk('```json\n{"items":[{"day":1,"place_name":"淺草寺","category":"attraction"}]}\n```\n'),
            _make_chunk("祝您旅途愉快！"),
        ])

    mock_client_itin = MagicMock()
    mock_client_itin.aio.models.generate_content_stream = _stream_with_itinerary_json

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client_itin), \
         patch.object(
             backend_main,
             "classify_chat_intent_with_meta",
             AsyncMock(return_value=("ITINERARY", [model_manager.ADD_ITINERARY_TOOL], {})),
         ), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        evs_itin = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="這兩個先不用加入，我看一下介紹就好",
                raw_user_message="這兩個先不用加入，我看一下介紹就好",
                locale="zh",
            )
        ]

    assert "event: done" in "".join(evs_itin)
    assert not any(ev.startswith("event: tool") for ev in evs_itin), f"Leaked synthetic tool: {evs_itin}"

    async def _stream_with_expense_json(*, model, contents, config):
        return _MockAsyncStream([
            _make_chunk("已為您整理拉麵記帳：\n"),
            _make_chunk('```json\n{"day":1,"title":"拉麵","amount":1200,"currency":"JPY"}\n```\n'),
        ])

    mock_client_exp = MagicMock()
    mock_client_exp.aio.models.generate_content_stream = _stream_with_expense_json

    with patch.object(backend_main, "_get_main_genai_client", return_value=mock_client_exp), \
         patch.object(
             backend_main,
             "classify_chat_intent_with_meta",
             AsyncMock(return_value=("COMPOSITE", [model_manager.ADD_ITINERARY_TOOL, model_manager.EXPENSE_TOOL], {})),
         ), \
         patch.object(backend_main, "build_effective_routing", return_value=["gemini-3.1-flash-lite"]):
        evs_exp = [
            ev async for ev in backend_main.stream_chat_generator(
                api_key=DUMMY_KEY,
                history=[],
                message="先不用加入行程，幫我記帳拉麵 1200 日圓",
                raw_user_message="先不用加入行程，幫我記帳拉麵 1200 日圓",
                locale="zh",
            )
        ]

    tool_evs = [ev for ev in evs_exp if ev.startswith("event: tool")]
    assert len(tool_evs) == 1
    assert '"add_expense"' in tool_evs[0]
