"""
AI Configuration Constants (Next-Gen Architecture v5.0)
-------------------------------------------------------
Centralized AI model configuration with intelligent multi-tier routing.

Routing Strategies:
- DAILY_ROUTING:  日常對話、意圖解析、記憶萃取、POI 推薦、驗證
  → 首選 gemini-3.5-flash-lite (0.7s) → gemini-3.1-flash-lite → gemini-3.6-flash
- HEAVY_ROUTING:  行程生成、Markdown 重構、深度規劃
  → 首選 gemini-3.5-flash-lite → gemini-3.1-flash-lite → gemini-3.6-flash → gemini-3.8-flash
- WORKHORSE_MODEL: 地理引擎（翻譯、國家判斷、摘要）
  → 首選 gemini-3.5-flash-lite (0.7s) → gemini-3.6-flash → gemini-3.1-flash-lite

Reference:
  https://ai.google.dev/gemini-api/docs/models?hl=zh-tw
"""

import os
import re
from typing import List, Optional

# ═══════════════════════════════════════════════════════════════
# 🎯 Decision API Model Configuration (v1beta /v1beta/decisions)
# ═══════════════════════════════════════════════════════════════

_DEFAULT_DECISION_MODEL: str = "gemini-decision-2"
_VALID_DECISION_MODEL_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")


def _validate_decision_model_name(raw: Optional[str]) -> Optional[str]:
    candidate = (raw or "").strip()
    if candidate and _VALID_DECISION_MODEL_RE.fullmatch(candidate):
        return candidate
    return None


DECISION_MODEL: str = _validate_decision_model_name(os.getenv("DECISION_MODEL")) or _DEFAULT_DECISION_MODEL
DECISION_MODEL_SOURCES: frozenset[str] = frozenset({"gemini-decision-2", "gemini-decision-1"})
DECISION_CONFIDENCE_THRESHOLD: float = 0.55


def get_decision_model() -> str:
    """Resolve active Decision model with strict validation and instant env-var rollback support."""
    env_val = os.getenv("DECISION_MODEL")
    if env_val is not None:
        validated = _validate_decision_model_name(env_val)
        return validated or _DEFAULT_DECISION_MODEL
    return _validate_decision_model_name(DECISION_MODEL) or _DEFAULT_DECISION_MODEL


def is_decision_model_source(source: Optional[str]) -> bool:
    """Return True if a routing metadata source belongs to known or currently configured Decision models."""
    if not isinstance(source, str) or not source:
        return False
    return source in DECISION_MODEL_SOURCES or source == get_decision_model()

# ═══════════════════════════════════════════════════════════════
# 🧭 Routing Strategies (Ordered: Primary → Fallback 1 → Fallback 2)
# ═══════════════════════════════════════════════════════════════

DAILY_ROUTING: List[str] = [
    "gemini-3.5-flash-lite",          # 🆕 首選實測最穩定 (0.7s, 500 RPD Map Grounding)
    "gemini-3.1-flash-lite",          # ⚡ 500 RPD, GA — 極速次選（對齊 PLANNING_ROUTING，避開慢思考 3.6-flash 首字長停頓）
    "gemini-3.6-flash",               # 🚀 穩定旗艦備援，具備 Grounding (取代已棄用別名 gemini-3.5-flash)
    "gemini-4-hydrogen",              # 🚀 次世代旗艦備援（低 RPM 保護，Flash-Lite 優先後接入）
    "gemini-3.8-flash",               # 🚀 1M tokens 超長上下文 / 64K 輸出 SOTA 推論旗艦 (取代別名 gemini-3.7-flash)
    "gemini-3-flash-preview",         # 20 RPD, 全能型
]

HEAVY_ROUTING: List[str] = [
    "gemini-3.5-flash-lite",          # 🆕 3.5 Lite: 快速低延遲首選 (0.7s)
    "gemini-3.1-flash-lite",          # ⚡ 500 RPD, 高額度極速次選
    "gemini-3.6-flash",               # 3.6 穩定備援 (取代已棄用別名 gemini-3.5-flash)
    "gemini-4-hydrogen",              # 🚀 次世代旗艦推論備援（避免 Free Tier 同步阻塞）
    "gemini-3.8-flash",               # 🚀 3.8: 1M Tokens 超長上下文 / 64K 輸出 (取代別名 gemini-3.7-flash)
    "gemini-3-flash-preview",         # 20 RPD
]

PLANNING_ROUTING: List[str] = [
    "gemini-3.5-flash-lite",          # 🆕 500 RPD 穩定首選（保護免費 Key 與同步代理不逾時）
    "gemini-3.1-flash-lite",          # 500 RPD 極速次選
    "gemini-4-hydrogen",              # 🚀 次世代旗艦規劃引擎（Flash-Lite 受限時優先接手）
    "gemini-3.6-flash",               # 3.6 穩定旗艦
    "gemini-3.8-flash",               # 🚀 3.8: 1M Tokens / 64K 輸出旗艦
    "gemini-3-flash-preview",         # 20 RPD
]

QUERY_REWRITE_ROUTING: List[str] = [
    "gemini-3.1-flash-lite",          # 500 RPD, GA — 搜尋詞提煉與槽位萃取專用 (thinking=minimal)
    "gemini-3.5-flash-lite",          # 500 RPD 快速備援
    "gemini-3.6-flash",               # 次級備援
]

# 🧾 收據解析與 OCR 專屬極速視覺路由 (優先 500 RPD Flash-Lite，杜絕 1M Context 逾時)
EXTRACTION_ROUTING: List[str] = [
    "gemini-3.5-flash-lite",          # 🆕 500 RPD, 首選極速視覺結構化提取 (0.7s)
    "gemini-3.1-flash-lite",          # ⚡ 500 RPD, 極速次選
    "gemini-3.6-flash",               # 穩定備援
    "gemini-3.8-flash",               # 次世代 SOTA 旗艦備援 (取代別名 gemini-3.7-flash)
]

# ═══════════════════════════════════════════════════════════════
# 🐴 Workhorse Model (升級為 3.5-flash-lite / 3.6-flash，消除 Gemma 53s 逾時)
# ═══════════════════════════════════════════════════════════════

WORKHORSE_MOE: str = "gemma-4-26b-a4b-it"         # 高效混合專家 (4B Active, 1100+ tps)
WORKHORSE_PENULTIMATE: str = "gemma-4-31b-it"     # 31B 稠密模型

WORKHORSE_ROUTING: List[str] = [
    "gemini-3.5-flash-lite",          # 🚀 首選主要路由 (實測 0.7s 極速穩定)
    "gemini-3.6-flash",               # 穩定次選
    "gemini-3.1-flash-lite",          # 500 RPD 極速保底
]

WORKHORSE_MODEL: str = WORKHORSE_ROUTING[0]

GEOCODE_ROUTING: List[str] = WORKHORSE_ROUTING

# ═══════════════════════════════════════════════════════════════
# 🔗 Backward-Compatible Aliases (Phase 3 清除後可移除)
# ═══════════════════════════════════════════════════════════════

PRIMARY_MODEL = DAILY_ROUTING[0]
CREATIVE_MODEL = HEAVY_ROUTING[0]
SEARCH_MODEL = "gemini-3.6-flash"      # 顯式鎖定搜尋備援旗艦別名，不隨 DAILY_ROUTING 順位漂移
LITE_MODEL = DAILY_ROUTING[0]          # gemini-3.5-flash-lite
SMART_NO_TOOL_MODEL = DAILY_ROUTING[0]
REASONING_MODEL = WORKHORSE_MODEL
FALLBACK_MODEL = WORKHORSE_MODEL
