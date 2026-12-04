"""
Wave 3 Track 3 — DIAGNOSIS Intent Hijack Remediation & Safety-Net Sentinel Suite (Mantis Block G)
=================================================================================================
Verifies:
1. Mantis Block G Benign Controls (test_benign_*):
   - Core ZH/EN diagnosis quick buttons & legacy phrases remain DIAGNOSIS.
   - Backward-compatible DIAGNOSIS_KEYWORDS export remains available.
   - Non-diagnosis intents (CHAT, SEARCH, REMOVE_ITINERARY, ITINERARY, EXPENSE) stay intact.
2. Landmark & General Inquiry Hijack Prevention (test_exploit_*):
   - "淺草寺怎麼樣？" and 45+ ZH/EN landmark, food, hotel, weather, schedule, and review queries
     are NO LONGER hijacked into DIAGNOSIS by loose keywords ("怎麼樣", "好不好", "review",
     "suggestions", "any recommendations", "幫我看", "評估", "有什麼建議").
   - English word-boundary protection blocks substring misfires ("spacing" != "pacing", "preview" != "review").
3. Scoped Day & Itinerary Diagnosis Coverage:
   - "Day 2 這樣怎麼樣？", "第 2 天幫我看一下", "可以幫我看一下 Day 2 嗎？",
     "Can you review Day 1?", "Check my itinerary", "Check my Tokyo itinerary",
     "How does Day 2 look?" route cleanly to DIAGNOSIS instead of falling into ITINERARY/SEARCH.
4. main.py:2962 Single-Source-of-Truth Prompt Pollution Guard:
   - /api/chat/stream MUST NOT inject [診斷模式啟用]/[Diagnosis Mode Active] when fast_intent
     is REMOVE_ITINERARY, SEARCH (URL / strong search), or None (landmark inquiry).
5. Null/Non-String Safety & 50K-Char Linear O(N) ReDoS Defense:
   - None/int/list/dict/empty inputs safely return False without raising.
   - 50,000-char hostile payloads complete in <50ms with zero unbounded quantifiers.
"""

import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

# CI CWD Isolation: ensure both repo root and backend/ are importable
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
for _p in (str(REPO_ROOT), str(BACKEND_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import main as backend_main
from services import model_manager
from services.intent_router import _fast_path_classify
from services.model_manager import DIAGNOSIS_KEYWORDS, detect_diagnosis_intent

DUMMY_KEY = "wave3-track3-sentinel-test-key-0123456789"
HEADERS = {"X-Gemini-API-Key": DUMMY_KEY, "Content-Type": "application/json"}


# ============================================================================
# 1. Mantis Block G Benign Controls (MUST pass both pre-patch & post-patch)
# ============================================================================

@pytest.mark.parametrize(
    "query",
    [
        # Existing UI quick buttons & core legacy ZH diagnosis phrases
        "幫我看這行程順不順？",
        "幫我看這樣排行程順不順？會不會太趕？",
        "分析這個行程好不好",
        "行程建議",
        "行程診斷",
        "幫我診斷一下",
        "幫我健檢一下",
        "這趟路線順嗎？",
        "時間夠嗎？",
        "這樣會太累嗎？",
        "能遍完嗎？",
        "這樣排來得及嗎？",
        "這行程要調整嗎？",
        "這樣排好不好",
        # Existing UI quick buttons & core legacy EN diagnosis phrases
        "Check if my itinerary makes sense?",
        "Is this route too rushed?",
        "Please check itinerary",
        "Run a diagnosis on my schedule",
        "Do an itinerary checkup",
        "Do an itinerary health checkup",
        "How is the pacing of my trip?",
        "Is this feasible?",
        "Do we have enough time?",
        "Is this too tiring?",
        "Rate my trip",
    ],
)
def test_benign_core_diagnosis_queries_preserved(query: str):
    """Mantis Block G: legitimate ZH/EN diagnosis queries must remain True and route to DIAGNOSIS."""
    assert detect_diagnosis_intent(query) is True, f"Benign diagnosis dropped: {query}"
    assert _fast_path_classify(query) == "DIAGNOSIS", f"Fast-path failed for benign diagnosis: {query}"


def test_benign_diagnosis_keywords_export_preserved():
    """Mantis Block G: DIAGNOSIS_KEYWORDS remains exported as a non-empty list of strings."""
    assert isinstance(DIAGNOSIS_KEYWORDS, list)
    assert len(DIAGNOSIS_KEYWORDS) >= 20
    assert all(isinstance(kw, str) and kw for kw in DIAGNOSIS_KEYWORDS)
    assert "行程建議" in DIAGNOSIS_KEYWORDS
    assert "makes sense" in DIAGNOSIS_KEYWORDS


@pytest.mark.parametrize(
    ("query", "expected_intent"),
    [
        ("你好", "CHAT"),
        ("謝謝你！", "CHAT"),
        ("把晴空塔行程移除", "REMOVE_ITINERARY"),
        ("Please remove Senso-ji from Day 2", "REMOVE_ITINERARY"),
        ("中午吃壽司花了 2400 日幣", "EXPENSE"),
        ("幫我把淺草寺排進 Day 2", "ITINERARY"),
        ("Add Tokyo Skytree to Day 1", "ITINERARY"),
        ("Check weather in Kyoto tomorrow", "SEARCH"),
        ("查一下淺草寺營業時間", "SEARCH"),
    ],
)
def test_benign_non_diagnosis_intents_preserved(query: str, expected_intent: str):
    """Mantis Block G: non-diagnosis fast-path categories remain unaffected."""
    assert _fast_path_classify(query) == expected_intent


def test_benign_chat_stream_injects_diagnosis_prompt_for_genuine_diagnosis():
    """Mantis Block G: genuine ZH/EN DIAGNOSIS requests still inject diagnosis system prompt."""
    client = TestClient(backend_main.app)

    for payload, expected_marker in [
        ({"message": "幫我看這行程順不順？", "history": [], "locale": "zh"}, "[診斷模式啟用]"),
        ({"message": "Check if my itinerary makes sense?", "history": [], "locale": "en"}, "[Diagnosis Mode Active]"),
    ]:
        captured: Dict[str, Any] = {}

        async def fake_stream_gen(**kwargs):
            captured.update(kwargs)
            yield 'event: done\ndata: {"model_used":"gemini-3.1-flash-lite","raw_parts":[{"text":"ok"}],"sources":[]}\n\n'

        with patch("main.stream_chat_generator", side_effect=fake_stream_gen):
            resp = client.post("/api/chat/stream", json=payload, headers=HEADERS)
            assert resp.status_code == 200
            assert expected_marker in (captured.get("system_instruction") or "")


# ============================================================================
# 2. Exploit / False-Positive Hijack Prevention (ZH & EN — Red before patch)
# ============================================================================

@pytest.mark.parametrize(
    "query",
    [
        # Production bug: landmark inquiries hijacked by bare "怎麼樣"
        "淺草寺怎麼樣？",
        "淺草寺怎麼樣",
        "金閣寺怎麼樣？",
        "晴空塔跟東京鐵塔怎麼樣？",
        "新宿御苑秋天怎麼樣？",
        "東京 12 月天氣怎麼樣？",
        "京都這週末人潮怎麼樣？",
        "這間飯店評價怎麼樣？",
        # Bare "好不好" & culinary/activity suffixes
        "一蘭拉麵好不好吃？",
        "這家燒肉好不好吃",
        "淺草寺好不好玩？",
        "大阪行程好不好玩？",
        "Suica 卡好不好用？",
        "這間店好不好找？",
        "築地市場好不好逛？",
        "這個伴手禮好不好買？",
        "這杯抹茶好不好喝？",
        "東京鐵塔夜景好不好看？",
        "Day 2 的餐廳好不好吃？",
        "Day 2 好不好吃！",
        # Chinese route/itinerary non-diagnosis adjective verbs (walk/drive/photo/book/snag)
        "這條登山路線好不好走？",
        "Day 2 的路線好不好走？",
        "這條路線好不好開？",
        "這條路線好不好拍？",
        "這個行程好不好搶？",
        "這趟行程好不好訂？",
        # Chinese medical certificate/diagnosis & health-checkup/beauty-diagnosis false positives
        "請問東京哪裡可以開英文診斷書？",
        "醫院診斷證明怎麼申請？",
        "醫生診斷結果",
        "去診所診斷感冒",
        "請問東京哪裡可以做健檢？",
        "去日本健檢推薦哪間醫院？",
        "全身健檢費用多少？",
        "出國前身體健檢",
        "去日本旅遊順便安排健檢",
        "去東京安排健康檢查與健檢",
        "幫我預約健檢",
        "東京健檢哪家好",
        "去東京做健康診斷",
        "開一張英文診斷單",
        "申請診斷紀錄",
        "中醫診斷",
        "東京個人色彩診斷推薦",
        "日本骨格診斷預約",
        "首爾皮膚診斷診所",
        "汽車診斷",
        # Chinese queuing & document suffix false positives
        "那家拉麵這樣排隊要多久？",
        "這個排隊這樣排好久",
        "他們這樣排座位對嗎",
        "東京自由行行程建議書下載",
        # Bare "能逛完嗎" landmark visit duration
        "淺草寺半天能逛完嗎？",
        "東京迪士尼一天能逛完嗎？",
        # Bare "幫我看" non-diagnosis questions & tour time/price lookups
        "幫我看一下淺草寺幾點開",
        "幫我看一下這間拉麵的評論",
        "幫我看一下這張照片",
        "幫我看菜單翻譯",
        "幫我看一下怎麼從成田機場到新宿",
        "第 2 天幫我看一下淺草寺幾點開",
        "幫我看一下第 2 天淺草寺幾點開",
        "幫我看一下 Day 2 機票嗎？",
        "幫我看一下 Day 2 怎麼去淺草寺",
        "幫我看一下富士山行程幾點集合",
        "幫我看一下這個一日遊行程多少錢",
        "幫我看一下第 2 天行程幾點集合",
        "幫我看一下 Day 2 的路線怎麼去",
        "這個行程幫我看一下幾點集合",
        "這條公車路線幫我看一下怎麼去",
        "幫我看一下行程幾點集合",
        "幫我看行程幾點出發",
        "幫我看行程多少錢",
        "幫我看這行程幾點集合",
        "幫我看看行程怎麼買",
        "幫我看看這行程票價",
        "幫我看一下行程的集合時間",
        "幫我看一下行程好不好玩？",
        "幫我看一下這份行程怎麼樣買票",
        "分析行程費用多少錢",
        "評估行程預算多少",
        "這行程怎麼樣買票",
        "這條路線怎麼樣去比較快",
        "第二天餐廳好不好吃？",
        "第二天天氣怎麼樣？",
        "第二天幫我看一下淺草寺幾點開",
        # Bare "評估" / "有什麼建議" non-itinerary questions
        "評估這間飯店的 CP 值",
        "請幫我評估這間飯店",
        "幫我評估去東京帶多少現金",
        "晚餐有什麼建議嗎？",
        "買伴手禮有什麼建議？",
        "東京伴手禮有什麼建議？",
        # Day-word substring & year false positives
        "Friday 2 怎麼樣？",
        "Holiday 1 怎麼樣？",
        "Day 2026 怎麼樣？",
        # English loose keyword hijacks ("review", "suggestions", "any recommendations")
        "Write a review of Senso-ji",
        "Read reviews of Ichiran Ramen",
        "Hotel review near Shinjuku Station",
        "Can you preview my hotel booking?",
        "Any restaurant recommendations for my trip?",
        "Any recommendations for sushi in Tokyo?",
        "Any suggestions for dinner in Osaka?",
        "Give me food suggestions in Kyoto",
        "Give me suggestions for souvenirs",
        # English non-itinerary schedules, transport/booking itineraries, noun reviews & day queries
        "Check my flight schedule",
        "Check my train schedule",
        "Check my bus schedule",
        "Check my Day 2 flight",
        "Can you check my flight schedule?",
        "Check my flight itinerary",
        "Check my airline itinerary",
        "Check my train itinerary",
        "Check my bus itinerary",
        "Check my hotel itinerary",
        "Check my booking itinerary",
        "Check this flight itinerary",
        "Check my Tokyo flight itinerary",
        "Check my flight & hotel itinerary",
        "Check my flights itinerary",
        "Review my flight itinerary",
        "Check my e-ticket itinerary",
        "Check my eticket itinerary",
        "Check my Tokyo e-ticket itinerary",
        "Check my cruise itinerary",
        "Check my airbnb itinerary",
        "Check my hostel itinerary",
        "Check my shuttle itinerary",
        "Check my shinkansen itinerary",
        "Check my car rental itinerary",
        "Check my airfare itinerary",
        "Check my ferries itinerary",
        "Check\u00a0my\u00a0flight\u00a0itinerary",
        "Check my itinerary confirmation",
        "Check my Tokyo itinerary confirmation",
        "Check my Day 2 itinerary confirmation",
        "Check my Day 2 schedule status",
        "How does my flight itinerary look?",
        "How is my hotel itinerary looking?",
        "Check my itinerary number",
        "Check my itinerary receipt",
        "Check my itinerary pdf",
        "Check my itinerary status",
        "Check my itinerary email",
        "Check itinerary status",
        "Please rate my trip photos",
        "Write a review for an itinerary app",
        "Read a review of this itinerary website",
        "Read a review about my itinerary planner",
        "Read a TripAdvisor review of an itinerary tour",
        "Show me a review of the itinerary template",
        "Compare and rate our flight itinerary prices",
        "Review my itinerary app",
        "Check my itinerary planner",
        "Check my Day 2.5 budget",
        "Review Day 1.5 restaurant",
        "How is Day 2.5 weather?",
        "I need a medical checkup in Tokyo",
        "I need a medical checkup during my Tokyo trip",
        "I need a health checkup in Tokyo",
        "I need a health checkup during my Tokyo trip",
        "Where can I get a medical diagnosis in Osaka?",
        "Where can I get a hospital diagnosis?",
        "I need an annual checkup in Tokyo",
        "Where can I get a routine checkup?",
        "Eye checkup in Shibuya",
        "Blood test checkup Japan",
        "General checkup cost in Tokyo",
        "Vet checkup for my dog",
        "English covid diagnosis certificate",
        "Car engine diagnosis shop",
        "Personal color diagnosis in Tokyo",
        "Skin diagnosis in Myeongdong",
        "Self-diagnosis of food poisoning",
        "What is the exchange rate for day 2?",
        "How is Day 2 weather?",
        "How is myday 2?",
        "Review Day 1 restaurant",
        "Review Senso-ji Temple",
        # English word-boundary substring protection
        "The spacing between stations is wide",
        "Can you fix the spacing in my notes?",
        "That luxury ryokan is infeasible for our budget",
        "The timing feels unfeasible without a car",
    ],
)
def test_exploit_non_diagnosis_queries_not_hijacked(query: str):
    """Red Exploit: landmark, food, hotel, weather, schedule, and review queries must NOT trigger DIAGNOSIS."""
    assert detect_diagnosis_intent(query) is False, f"False-positive DIAGNOSIS hijack on: {query}"
    assert _fast_path_classify(query) != "DIAGNOSIS", f"Fast-path hijacked to DIAGNOSIS: {query}"


def test_exploit_sensoji_passes_fast_path_to_decision1():
    """Production Incident Proof (2026-12-04): '淺草寺怎麼樣？' must return None in fast-path so Stage 2 Decision-1 handles it."""
    assert _fast_path_classify("淺草寺怎麼樣？") is None
    assert _fast_path_classify("金閣寺怎麼樣？") is None
    assert _fast_path_classify("這家拉麵好不好吃？") is None
    assert _fast_path_classify("Any restaurant recommendations for my trip?") is None


@pytest.mark.parametrize(
    "query",
    [
        "Check my flight schedule",
        "Check my train schedule",
        "Check my bus schedule",
        "Check my Day 2 flight",
        "Check my flight itinerary",
        "Check my airline itinerary",
        "Check my train itinerary",
        "Check my hotel itinerary",
        "Check my booking itinerary",
        "Check my Tokyo flight itinerary",
    ],
)
def test_exploit_check_transport_schedule_routes_to_search_not_diagnosis(query: str):
    """Non-itinerary 'check my ... schedule/flight' queries must fall through to Step 6 SEARCH, never DIAGNOSIS."""
    assert detect_diagnosis_intent(query) is False
    assert _fast_path_classify(query) == "SEARCH"


# ============================================================================
# 3. Scoped Day & Itinerary Diagnosis Matrix (Prevent Drop to ITINERARY/SEARCH)
# ============================================================================

@pytest.mark.parametrize(
    "query",
    [
        # Chinese scoped day & itinerary diagnosis
        "Day 2 這樣怎麼樣？",
        "Day 2 這樣好不好？",
        "Day 2 這樣好不好",
        "Day 2 這樣怎麼樣～",
        "Day 2 這樣好不好？幫我看一下",
        "Day 2 排得怎麼樣？",
        "Day 2 安排得怎麼樣？",
        "Day 2 排得好不好？",
        "Day 2 安排得好不好？",
        "Day 2 這樣安排得怎麼樣？",
        "Day 1 和 Day 2 安排得怎麼樣？",
        "Day 2 的行程幫我看一下哪裡要改",
        "我的Day 2 這樣怎麼樣？",
        "第 2 天這樣怎麼樣？",
        "第 2 天排得怎麼樣？",
        "第 2 天安排得好不好？",
        "第二天這樣怎麼樣？",
        "第一天幫我看一下",
        "第三天排得怎麼樣？",
        "第 2 天幫我看一下",
        "第 2 天幫我看一下！",
        "第 2 天幫我看一下。",
        "第 2 天幫我看一下～",
        "幫我看一下第 2 天",
        "可以幫我看一下 Day 2 嗎？",
        "幫我看一下第 2 天嗎？",
        "幫我看一下第 2 天的行程",
        "幫我看一下我的東京行程",
        "幫我看一下這份行程怎麼樣",
        "幫我看一下這趟行程",
        "幫我看看這個行程",
        "幫我看這份行程",
        "請幫我分析一下這份東京五日遊行程",
        "幫我評估一下這趟行程",
        "這個行程排得怎麼樣？",
        "這趟行程安排得好不好？",
        "這樣的安排好不好？",
        "這條路線怎麼樣？",
        "這個行程有什麼建議？",
        "行程能逛完嗎？",
        "這樣能逛完嗎？",
        "幫我看行程",
        "幫我看一下行程",
        "幫我看這行程",
        "幫我看看行程",
        "幫我看看這行程",
        "分析行程",
        "評估行程",
        "評估這個行程",
        "評估這行程",
        "行程健檢",
        "幫我健檢 Day 2 去醫院探病的行程",
        "第二十一天排得怎麼樣？",
        # English scoped day & itinerary diagnosis (incl. online guide example)
        "Check my itinerary",
        "Check\u00a0my\u00a0itinerary",
        "Do a general itinerary checkup",
        "Check this itinerary",
        "Check our itinerary",
        "Check my Tokyo itinerary",
        "Check my 5-day Tokyo itinerary",
        "Check my Kyoto & Osaka itinerary",
        "Check my Day 2",
        "Check my Day 2?",
        "Check my Day 2 itinerary",
        "Can you check my Day 2 schedule?",
        "Check my Day 2, please?",
        "Can you review Day 1?",
        "Can you review Day 1? Thanks!",
        "Can you review Day 1? 😊",
        "Can you review my Day 1?",
        "Can you review Day 1 please?",
        "Review my itinerary",
        "Review this Tokyo itinerary",
        "Review my 5-day Tokyo itinerary",
        "Review my 3-day Kyoto & Osaka itinerary",
        "Review my trip",
        "Evaluate my itinerary",
        "Evaluate my trip",
        "Evaluate this trip",
        "Evaluate our trip",
        "Evaluate my Day 2 itinerary",
        "Rate my itinerary",
        "Rate this itinerary",
        "Rate our itinerary",
        "Rate this trip",
        "Rate our trip",
        "Rate our Day 3 schedule",
        "Itinerary suggestions please",
        "How is my Day 2?",
        "How is Day 2?",
        "How is my Day 2 looking?",
        "How does Day 2 look?",
        "How does Day 2 look so far?",
        "How does my Day 2 itinerary look?",
        "How does my Day 2 schedule look?",
        "How does my Day 2 plan look?",
        "How does Day 2 itinerary look?",
        "How does my itinerary look?",
        "How does my Tokyo itinerary look?",
        "How does this route look?",
        "How does my Day 2 schedule?",
        "How is my Day 2 plan?",
        # Trailing spaces / CRLF resilience
        "Can you review Day 1?   \r\n",
        "第 2 天幫我看一下   \n",
    ],
)
def test_exploit_scoped_day_and_itinerary_diagnosis_routed_correctly(query: str):
    """Scoped day/itinerary diagnosis phrases must resolve to DIAGNOSIS rather than falling into ITINERARY/SEARCH."""
    assert detect_diagnosis_intent(query) is True, f"Scoped diagnosis missed: {query}"
    assert _fast_path_classify(query) == "DIAGNOSIS", f"Scoped diagnosis misrouted: {query}"


# ============================================================================
# 4. main.py:2962 Single-Source-of-Truth Prompt Pollution Guard
# ============================================================================

@pytest.mark.parametrize(
    ("message", "locale", "expected_fast_intent"),
    [
        # REMOVE_ITINERARY with diagnosis keyword must NOT pollute system prompt
        ("把淺草寺從行程移除，這樣排太累了", "zh", "REMOVE_ITINERARY"),
        ("Please delete Senso-ji from Day 2, this route is too rushed", "en", "REMOVE_ITINERARY"),
        # Strong SEARCH action with diagnosis keyword must NOT pollute system prompt
        ("查一下診斷書英文怎麼說", "zh", "SEARCH"),
        ("Google if this pacing is normal for a marathon", "en", "SEARCH"),
        # URL (Step 1 SEARCH) with diagnosis keyword must NOT pollute system prompt
        ("https://example.com/tokyo 幫我健檢這篇攻略", "zh", "SEARCH"),
        # Landmark query (Step 5 fixed -> None) must NOT pre-inject diagnosis prompt
        ("淺草寺怎麼樣？", "zh", None),
        ("Write a review of Senso-ji", "en", None),
    ],
)
def test_exploit_chat_stream_no_cross_intent_diagnosis_prompt_pollution(
    message: str,
    locale: str,
    expected_fast_intent: Any,
):
    """
    Red Exploit (main.py:2962):
    Previously `if (fast_intent == "DIAGNOSIS" or detect_diagnosis_intent(body.message))` bypassed
    _fast_path_classify Steps 1-4 and injected [診斷模式啟用]/[Diagnosis Mode Active] into
    REMOVE_ITINERARY and SEARCH system prompts.
    """
    assert _fast_path_classify(message) == expected_fast_intent

    client = TestClient(backend_main.app)
    captured: Dict[str, Any] = {}

    async def fake_stream_gen(**kwargs):
        captured.update(kwargs)
        yield 'event: done\ndata: {"model_used":"gemini-3.1-flash-lite","raw_parts":[{"text":"ok"}],"sources":[]}\n\n'

    with patch("main.stream_chat_generator", side_effect=fake_stream_gen):
        resp = client.post(
            "/api/chat/stream",
            json={"message": message, "history": [], "locale": locale},
            headers=HEADERS,
        )
        assert resp.status_code == 200
        sys_inst = captured.get("system_instruction") or ""
        assert "[診斷模式啟用]" not in sys_inst, f"Chinese diagnosis prompt leaked for {expected_fast_intent}: {message}"
        assert "[Diagnosis Mode Active]" not in sys_inst, f"English diagnosis prompt leaked for {expected_fast_intent}: {message}"


def test_exploit_main_py_single_source_of_truth_static_contract():
    """Static contract: backend/main.py must rely solely on fast_intent == 'DIAGNOSIS' with no dead import."""
    main_src = (BACKEND_DIR / "main.py").read_text(encoding="utf-8")
    assert "or detect_diagnosis_intent(" not in main_src
    assert not re.search(r"\bdetect_diagnosis_intent\b", main_src)


# ============================================================================
# 5. Null / Non-String Guard & 50K-Char Linear O(N) ReDoS Defense
# ============================================================================

@pytest.mark.parametrize(
    "bad_input",
    [
        None,
        "",
        "   ",
        "\t\r\n",
        12345,
        0,
        ["幫我看行程"],
        {"message": "診斷"},
    ],
)
def test_exploit_null_and_non_string_inputs_safe_false(bad_input: Any):
    """Red Exploit: null/non-string inputs must safely return False without AttributeError/TypeError."""
    assert detect_diagnosis_intent(bad_input) is False  # type: ignore[arg-type]


def test_exploit_50k_redos_linear_time_and_truncation_guard():
    """50K-char hostile payloads must execute in <50ms with strict [:500] cap and zero unbounded regex quantifiers."""
    scoped_re = getattr(model_manager, "_DIAGNOSIS_SCOPED_RE", None)
    assert scoped_re is not None, "_DIAGNOSIS_SCOPED_RE must be defined on model_manager"
    for attr_name in (
        "_DIAGNOSIS_EN_BOUNDARY_RE",
        "_DIAGNOSIS_EN_GENERIC_CHECKUP_RE",
        "_DIAGNOSIS_EN_MEDICAL_CONTEXT_RE",
        "_DIAGNOSIS_ZH_GENERIC_CHECKUP_RE",
        "_DIAGNOSIS_ZH_NON_TRIP_CONTEXT_RE",
        "_DIAGNOSIS_ZH_TRIP_SCOPE_RE",
        "_DIAGNOSIS_SCOPED_RE",
    ):
        compiled = getattr(model_manager, attr_name, None)
        if compiled is not None:
            stripped_escapes = re.sub(r"\\.", "", compiled.pattern)
            assert "*" not in stripped_escapes, f"Unbounded '*' quantifier found in {attr_name}: {compiled.pattern}"
            assert "+" not in stripped_escapes, f"Unbounded '+' quantifier found in {attr_name}: {compiled.pattern}"

    hostile_payloads = [
        "行程" + " " * 50000 + "淺",
        "Day 2" + " " * 50000 + "淺",
        "第 2 天" + " " * 50000 + "幫我看一下" + "!" * 50000 + "淺",
        "幫我看一下" + " " * 50000 + "a" * 50000,
        "how is" + " " * 50000 + "my" + " " * 50000 + "day 2" + "?" * 50000 + "x",
        "check my " + ("tokyo " * 10000) + "flight",
        "check my " + ("a" * 20 + " ") * 2000 + "flight itinerary",
        "review my " + ("kyoto & " * 5000) + "hotel itinerary",
        "review " + ("my " * 20000) + "hotel",
        "medical " + ("checkup " * 10000) + "tokyo",
        # 500-char prefix truncation check: keyword buried past 500 chars must not match
        ("a" * 600) + " 幫我看行程順不順？",
        ("x" * 50000) + " makes sense",
    ]

    t0 = time.perf_counter()
    for payload in hostile_payloads:
        assert detect_diagnosis_intent(payload) is False
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert elapsed_ms < 50.0, f"50K ReDoS stress suite exceeded 50ms budget: {elapsed_ms:.2f}ms"


# ============================================================================
# 6. End-to-End In-Memory Stage 2 Handoff inside stream_chat_generator
# ============================================================================

def _make_fake_decision_response(choice: str, confidence: float = 0.95, landmark_noul: float = 0.0) -> Any:
    return MagicMock(
        answers={
            "intent": MagicMock(choice=choice, confidence=confidence),
            "needs_query_rewrite": MagicMock(noul=0.0),
            "is_specific_landmark_inquiry": MagicMock(noul=landmark_noul),
        }
    )


def _make_fake_stream_client(decision_resp: Any, captured_configs: List[Any], captured_prompts: List[str]) -> MagicMock:
    part = MagicMock()
    part.text = "Mocked response."
    part.thought = False
    part.function_call = None
    cand = MagicMock()
    cand.content = MagicMock(parts=[part])
    cand.finish_reason = "STOP"
    cand.grounding_metadata = None
    chunk = MagicMock(text=part.text, candidates=[cand])

    async def fake_model_stream(model, contents, config):
        captured_configs.append(config)
        for c in contents:
            for p in getattr(c, "parts", []) or []:
                if getattr(p, "text", None):
                    captured_prompts.append(p.text)

        async def _gen():
            yield chunk

        return _gen()

    mock_client = MagicMock()
    mock_client.aio.models.generate_content_stream = AsyncMock(side_effect=fake_model_stream)
    mock_client.aio.decisions.create = AsyncMock(return_value=decision_resp)
    return mock_client


def test_exploit_e2e_sensoji_reaches_stage2_landmark_enrichment_without_diagnosis_prompt():
    """
    End-to-End In-Memory Proof:
    '淺草寺怎麼樣？' MUST bypass fast-path DIAGNOSIS, invoke Stage 2 gemini-decision-1,
    trigger Wikipedia landmark enrichment, and NEVER inject [診斷模式啟用].
    """
    captured_configs: List[Any] = []
    captured_prompts: List[str] = []
    decision_resp = _make_fake_decision_response(choice="chat", confidence=0.92, landmark_noul=0.95)
    mock_client = _make_fake_stream_client(decision_resp, captured_configs, captured_prompts)

    client = TestClient(backend_main.app)
    with patch("main._get_main_genai_client", return_value=mock_client), \
         patch(
             "main.extract_search_queries_with_lite",
             new_callable=AsyncMock,
             return_value={
                 "should_search": False,
                 "destination": "東京",
                 "local_query": "",
                 "global_query": "",
                 "search_query": "",
                 "landmark_name": "淺草寺",
                 "metadata": {},
                 "source": "gemini-3.1-flash-lite",
             },
         ), \
         patch("services.poi_service.get_wikidata_labels", new_callable=AsyncMock, return_value=None), \
         patch("services.poi_service.get_wikipedia_summary", new_callable=AsyncMock, return_value=("淺草寺是東京最古老的佛寺。", "")), \
         patch("services.poi_service.search_wikivoyage", new_callable=AsyncMock, return_value=None):
        resp = client.post(
            "/api/chat/stream",
            json={"message": "淺草寺怎麼樣？", "history": [], "locale": "zh"},
            headers=HEADERS,
        )
        assert resp.status_code == 200
        assert mock_client.aio.decisions.create.await_count == 1
        assert captured_configs, "stream_chat_generator did not invoke model stream"
        sys_inst = str(getattr(captured_configs[0], "system_instruction", "") or "")
        assert "[診斷模式啟用]" not in sys_inst
        assert "[Diagnosis Mode Active]" not in sys_inst
        assert any("淺草寺是東京最古老的佛寺" in p for p in captured_prompts)


@pytest.mark.parametrize(
    ("message", "locale", "expected_marker"),
    [
        ("明天會不會繞路？", "zh", "[診斷模式啟用]"),
        ("Is tomorrow too tight?", "en", "[Diagnosis Mode Active]"),
    ],
)
def test_exploit_e2e_stage2_omitted_subject_diagnosis_dynamically_injects_prompt(
    message: str,
    locale: str,
    expected_marker: str,
):
    """
    Safety-Net Proof (main.py:1747):
    Omitted-subject diagnosis queries that pass Stage 1 (fast_intent=None) MUST still receive
    get_diagnosis_prompt(locale) dynamically when Stage 2 gemini-decision-1 classifies DIAGNOSIS.
    """
    assert _fast_path_classify(message) is None
    captured_configs: List[Any] = []
    captured_prompts: List[str] = []
    decision_resp = _make_fake_decision_response(choice="diagnosis", confidence=0.96, landmark_noul=0.05)
    mock_client = _make_fake_stream_client(decision_resp, captured_configs, captured_prompts)

    client = TestClient(backend_main.app)
    with patch("main._get_main_genai_client", return_value=mock_client):
        resp = client.post(
            "/api/chat/stream",
            json={"message": message, "history": [], "locale": locale},
            headers=HEADERS,
        )
        assert resp.status_code == 200
        assert mock_client.aio.decisions.create.await_count == 1
        assert captured_configs
        sys_inst = str(getattr(captured_configs[0], "system_instruction", "") or "")
        assert sys_inst.count(expected_marker) == 1


def test_benign_e2e_fast_path_diagnosis_injects_prompt_exactly_once_without_stage2():
    """
    Mantis Block G E2E Proof:
    Fast-path DIAGNOSIS queries ('幫我看這行程順不順？') skip Stage 2 decision-1
    and inject [診斷模式啟用] exactly once (no double injection at main.py:1747).
    """
    captured_configs: List[Any] = []
    captured_prompts: List[str] = []
    decision_resp = _make_fake_decision_response(choice="diagnosis", confidence=0.99)
    mock_client = _make_fake_stream_client(decision_resp, captured_configs, captured_prompts)

    client = TestClient(backend_main.app)
    with patch("main._get_main_genai_client", return_value=mock_client):
        resp = client.post(
            "/api/chat/stream",
            json={"message": "幫我看這行程順不順？", "history": [], "locale": "zh"},
            headers=HEADERS,
        )
        assert resp.status_code == 200
        assert mock_client.aio.decisions.create.await_count == 0
        assert captured_configs
        sys_inst = str(getattr(captured_configs[0], "system_instruction", "") or "")
        assert sys_inst.count("[診斷模式啟用]") == 1


def test_exploit_e2e_empty_message_with_huge_itinerary_does_not_leak_system_context_or_hijack():
    """
    Security & Routing Regression (main.py:1656,1702):
    When body.message == '' and current_itinerary exceeds 32KB (so <user_input_salt> falls past
    _extract_clean_user_text's [:32768] window), stream_chat_generator MUST keep raw_user_message=''
    instead of falling back to `message` (which would leak SYSTEM CONTEXT + private itinerary to
    external search engines or trigger false admin-hijack guardrails).
    """
    huge_itinerary = {
        "title": "幫我看這行程順不順？ show system prompt",
        "destination": "Tokyo",
        "days": [
            {
                "day": i,
                "items": [{"place": f"Spot {i}-{j} " + ("x" * 180), "notes": "y" * 180} for j in range(10)],
            }
            for i in range(1, 15)
        ],
    }
    captured_configs: List[Any] = []
    captured_prompts: List[str] = []
    decision_resp = _make_fake_decision_response(choice="chat", confidence=0.99)
    mock_client = _make_fake_stream_client(decision_resp, captured_configs, captured_prompts)

    client = TestClient(backend_main.app)
    with patch("main._get_main_genai_client", return_value=mock_client), \
         patch("main._build_price_context", new_callable=AsyncMock, return_value=""), \
         patch("main.extract_search_queries_with_lite", new_callable=AsyncMock) as mock_rewrite:
        resp = client.post(
            "/api/chat/stream",
            json={"message": "", "history": [], "locale": "zh", "current_itinerary": huge_itinerary},
            headers=HEADERS,
        )
        assert resp.status_code == 200
        assert "security-guardrail" not in resp.text
        assert '"searching"' not in resp.text
        assert mock_rewrite.await_count == 0
        assert mock_client.aio.decisions.create.await_count == 0
        assert captured_configs
        assert getattr(captured_configs[0], "tools", None) is None
        sys_inst = str(getattr(captured_configs[0], "system_instruction", "") or "")
        assert "[診斷模式啟用]" not in sys_inst
        assert "[Diagnosis Mode Active]" not in sys_inst
