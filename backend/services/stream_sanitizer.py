"""
Stream Lookahead Sanitizer (2026 Sentinel Shield)
--------------------------------------------------
1. 滑動前瞻緩衝區 (Sliding Lookahead Buffer, 30 chars safety window)
2. 跨 Chunk 思考思維鏈標籤撕裂過濾 (<thought>, <thinking>, 'Thinking Process:')
3. 輸出層內部協定 JSON 攔截 (中段出現之 items, day, place_name 等結構化資料)，
   無縫轉化為 FunctionCall，確保前端聊天氣泡 100% 純淨自然語言。
"""

import math
import re
import json
from typing import List, Tuple, Optional, Dict, Any

THOUGHT_START = ("<thought>", "<thinking>", "Thinking Process:")
THOUGHT_END = ("</thought>", "</thinking>")

# 攔截內部協定 JSON 開頭特徵（支援可選 markdown fence、頂層陣列 [{...}]、day_number 與全 Schema 任意鍵序；有界線性 O(N) 防 ReDoS）
JSON_TRIGGER_RE = re.compile(
    r'(?:```(?:json)?[ \t\r\n]{0,12})?(?:\[[ \t\r\n]{0,12})?\{[ \t\r\n]{0,12}"(?:'
    r'items|day|day_number|dayNumber|place_name|name|place|category|desc|description|'
    r'lat|lng|time_slot|timeSlot|duration|rating|estimated_cost|link_url|website_link|'
    r'sub_items|notes|address|amount|currency|title|payment_method'
    r')"[ \t\r\n]{0,12}:',
    re.IGNORECASE,
)

_CLOSING_FENCE_RE = re.compile(r'^[ \t\r\n]{0,8}```(?:json)?[ \t\r\n]{0,8}', re.IGNORECASE)
_PENDING_FENCE_PREFIX_RE = re.compile(r'^[ \t\r\n]{0,8}`{0,3}$')
_PARTIAL_TRIGGER_HOLDBACK_CHARS = 80

_ITINERARY_NAME_KEYS = ("place_name", "name", "place", "title")
_ITINERARY_STRUCT_KEYS = (
    "day",
    "day_number",
    "dayNumber",
    "place_name",
    "lat",
    "lng",
    "time_slot",
    "timeSlot",
    "category",
    "desc",
    "description",
    "duration",
    "rating",
    "estimated_cost",
    "link_url",
    "website_link",
    "sub_items",
    "notes",
    "address",
)
_MAX_JSON_ACCUMULATOR_CHARS = 65536


_ITINERARY_PARENT_CTX_KEYS = (
    "day",
    "day_number",
    "dayNumber",
    "place_name",
    "lat",
    "lng",
    "time_slot",
    "timeSlot",
    "estimated_cost",
    "sub_items",
)


def _is_finite_amount(val: Any) -> bool:
    if isinstance(val, bool) or val is None:
        return False
    if isinstance(val, (int, float)):
        try:
            return math.isfinite(val)
        except OverflowError:
            return False
    if isinstance(val, str):
        if len(val) > 64:
            return False
        cleaned = val.strip().replace(",", "")
        if not cleaned or len(cleaned) > 32:
            return False
        try:
            return math.isfinite(float(cleaned))
        except ValueError:
            return False
    return False


def _is_itinerary_item_dict(obj: Any, *, allow_name_only: bool = False) -> bool:
    if not isinstance(obj, dict):
        return False
    has_name = any(isinstance(obj.get(k), str) and bool(obj.get(k).strip()) for k in _ITINERARY_NAME_KEYS)
    if not has_name:
        return False
    if allow_name_only:
        return True
    return any(k in obj for k in _ITINERARY_STRUCT_KEYS)


def _is_expense_dict(obj: Any) -> bool:
    if not isinstance(obj, dict):
        return False
    if "amount" not in obj or not _is_finite_amount(obj.get("amount")):
        return False
    if "currency" in obj and isinstance(obj.get("currency"), str) and bool(obj["currency"].strip()):
        return True
    if (
        "title" in obj
        and isinstance(obj.get("title"), str)
        and bool(obj["title"].strip())
        and not any(k in obj for k in ("place_name", "lat", "lng", "items", "day_number"))
    ):
        return True
    return False


def _is_protocol_json(obj: Any) -> bool:
    """嚴格白名單檢驗解碼結果是否為系統行程／記帳協定 JSON，防止吞掉一般對話中的 JSON 範例。"""
    if isinstance(obj, dict):
        if "items" in obj and isinstance(obj["items"], list) and len(obj["items"]) > 0:
            has_parent_itinerary_ctx = any(
                k in obj and obj[k] is not None and (not isinstance(obj[k], str) or bool(obj[k].strip()))
                for k in _ITINERARY_PARENT_CTX_KEYS
            )
            return all(
                _is_itinerary_item_dict(item, allow_name_only=has_parent_itinerary_ctx)
                or (has_parent_itinerary_ctx and isinstance(item, str) and bool(item.strip()))
                for item in obj["items"]
            )
        if _is_expense_dict(obj):
            return True
        if _is_itinerary_item_dict(obj):
            return True
        return False
    if isinstance(obj, list) and len(obj) > 0:
        return all(_is_itinerary_item_dict(item) for item in obj)
    return False


def _find_earliest_json_start(text: str) -> int:
    idx_brace = text.find("{")
    idx_brack = text.find("[")
    if idx_brace == -1:
        return idx_brack
    if idx_brack == -1:
        return idx_brace
    return idx_brace if idx_brace < idx_brack else idx_brack


def _find_partial_trigger_holdback(buf: str, default_flush_end: int) -> int:
    """若尾端有界區間內出現 ``` / { / [ 開頭，保留完整潛在觸發前綴以免縮排 JSON 遭跨 chunk 切斷；純文字維持零延遲。"""
    scan_start = max(0, len(buf) - _PARTIAL_TRIGGER_HOLDBACK_CHARS)
    earliest = default_flush_end
    for marker in ("```", "{", "["):
        pos = buf.find(marker, scan_start)
        if pos != -1 and pos < earliest:
            earliest = pos
    return earliest


class StreamLookaheadSanitizer:
    """
    狀態化串流前瞻安全淨化器
    支援平衡大括號閉環偵測、跨 Chunk 思考標籤撕裂過濾、與中段 JSON 截獲後的自然語言接續。
    """
    def __init__(self, window_size: int = 30):
        self.window_size = window_size
        self.buffer = ""
        self.in_thought = False
        self.in_json = False
        self._awaiting_closing_fence = False
        self.json_accumulator = ""
        self.intercepted_jsons: List[Dict[str, Any]] = []
        self._decoder = json.JSONDecoder()

    def feed(self, chunk_text: str) -> List[str]:
        """
        輸入新的字串 chunk，回傳可以安全推送至前端之純淨文字清單 (event: text)
        """
        if not chunk_text:
            return []

        emitted_texts: List[str] = []

        if self.in_json:
            self.json_accumulator += chunk_text
            self._try_complete_json(emitted_texts)
        else:
            self.buffer += chunk_text

        # 若前一個協定 JSON 以 markdown fence 開頭且閉合 ``` 落於後續 chunk，於此剝除零殘留
        if self._awaiting_closing_fence and not self.in_json:
            if _CLOSING_FENCE_RE.match(self.buffer):
                self.buffer = _CLOSING_FENCE_RE.sub("", self.buffer, count=1)
                self._awaiting_closing_fence = False
            elif _PENDING_FENCE_PREFIX_RE.match(self.buffer):
                return emitted_texts
            else:
                self._awaiting_closing_fence = False

        # 狀態機持續處理緩衝區內的思維鏈標籤與 JSON 特徵
        while True:
            # 1. 思考標籤動態濾除 (支援跨 Chunk 撕裂)
            if self.in_thought:
                matched_end = None
                for e in THOUGHT_END:
                    if e in self.buffer:
                        matched_end = e
                        break
                if matched_end:
                    _, _, self.buffer = self.buffer.partition(matched_end)
                    self.in_thought = False
                    continue
                else:
                    # 仍處於思考標籤中，檢查尾端是否可能為閉合標籤的前綴 (如 "</th")
                    matched_prefix_len = 0
                    for e in THOUGHT_END:
                        for plen in range(min(len(e) - 1, len(self.buffer)), 0, -1):
                            if self.buffer.endswith(e[:plen]):
                                if plen > matched_prefix_len:
                                    matched_prefix_len = plen
                    if matched_prefix_len > 0:
                        self.buffer = self.buffer[-matched_prefix_len:]
                    else:
                        self.buffer = ""
                    break

            matched_start = None
            for t in THOUGHT_START:
                if t in self.buffer:
                    matched_start = t
                    break
            if matched_start:
                pre, _, post = self.buffer.partition(matched_start)
                if pre:
                    emitted_texts.append(pre)
                self.buffer = post
                self.in_thought = True
                continue

            # 2. 內部 JSON 協定動態攔截 (支援中段出現與跨 Chunk 拆裂)
            if not self.in_json:
                match = JSON_TRIGGER_RE.search(self.buffer)
                if match:
                    pre = self.buffer[:match.start()]
                    if pre:
                        emitted_texts.append(pre)
                    raw_json_start = self.buffer[match.start():]
                    self.buffer = ""
                    self.in_json = True
                    self.json_accumulator = raw_json_start
                    self._try_complete_json(emitted_texts)
                    # 若 JSON 已在當前 chunk 閉合，繼續迴圈處理後續字串
                    if not self.in_json:
                        if self._awaiting_closing_fence and _PENDING_FENCE_PREFIX_RE.match(self.buffer):
                            break
                        continue
                    else:
                        break
                else:
                    # 保留 window_size 字元防範跨 Chunk 標籤特徵拆裂，並動態保護縮排 fenced JSON 前綴
                    min_threshold = self.window_size + 5
                    if len(self.buffer) > min_threshold:
                        default_flush_end = len(self.buffer) - self.window_size
                        safe_flush_end = _find_partial_trigger_holdback(self.buffer, default_flush_end)
                        if safe_flush_end > 0:
                            flushable = self.buffer[:safe_flush_end]
                            self.buffer = self.buffer[safe_flush_end:]
                            emitted_texts.append(flushable)
                    break
            else:
                break

        return emitted_texts

    def _try_complete_json(self, emitted_texts: List[str]):
        """嘗試從 json_accumulator 中依最早 '{'/'[' 解碼完整 JSON，通過嚴格白名單才截獲，非協定 JSON 一律原樣吐回零吞字。"""
        s = self.json_accumulator
        if len(s) > _MAX_JSON_ACCUMULATOR_CHARS:
            emitted_texts.append(s)
            self.in_json = False
            self.json_accumulator = ""
            return

        start_idx = _find_earliest_json_start(s)
        if start_idx == -1:
            return

        try:
            obj, end_idx = self._decoder.raw_decode(s, start_idx)
            rest = s[end_idx:]
            if _is_protocol_json(obj):
                if isinstance(obj, dict):
                    self.intercepted_jsons.append(obj)
                elif isinstance(obj, list):
                    self.intercepted_jsons.append({"items": obj})
                # 剝除緊隨其後的 markdown closing code fence (如 ``` 或 ```\n)；若尚在下一 chunk 則標記待剝除
                opened_with_fence = s[:start_idx].lstrip().startswith("```")
                if _CLOSING_FENCE_RE.match(rest):
                    rest = _CLOSING_FENCE_RE.sub("", rest, count=1)
                    self._awaiting_closing_fence = False
                elif opened_with_fence and _PENDING_FENCE_PREFIX_RE.match(rest):
                    self._awaiting_closing_fence = True
                else:
                    self._awaiting_closing_fence = False
            else:
                # 非協定 JSON：原樣吐回文字，絕不吞字
                emitted_texts.append(s[:end_idx])
                self._awaiting_closing_fence = False

            self.in_json = False
            self.json_accumulator = ""
            # 將後續自然語言字串放回緩衝區供後續串流消費
            self.buffer = rest + self.buffer
        except (json.JSONDecodeError, ValueError):
            # JSON 仍在串流中，尚未接收到閉合括號，等待下一 chunk
            pass

    def flush(self) -> Tuple[List[str], Optional[Dict[str, Any]]]:
        """
        串流結束時調用，釋放尾端安全文字並解析截獲之 JSON 協定；
        若仍停留在 in_json 且解碼失敗或非協定 JSON，一律原樣吐回文字零吞字。
        """
        emitted_texts: List[str] = []

        if self.in_json and self.json_accumulator:
            raw_acc = self.json_accumulator
            start_idx = _find_earliest_json_start(raw_acc)
            intercepted = False
            if start_idx != -1:
                try:
                    data, end_idx = self._decoder.raw_decode(raw_acc, start_idx)
                    if _is_protocol_json(data):
                        if isinstance(data, dict):
                            self.intercepted_jsons.append(data)
                        elif isinstance(data, list):
                            self.intercepted_jsons.append({"items": data})
                        rest = raw_acc[end_idx:]
                        rest = _CLOSING_FENCE_RE.sub("", rest, count=1)
                        if rest:
                            self.buffer = rest + self.buffer
                        intercepted = True
                except (json.JSONDecodeError, ValueError):
                    intercepted = False
            if not intercepted:
                emitted_texts.append(raw_acc)
            self.in_json = False
            self.json_accumulator = ""

        if self._awaiting_closing_fence and self.buffer:
            self.buffer = _CLOSING_FENCE_RE.sub("", self.buffer, count=1)
            self._awaiting_closing_fence = False

        if self.buffer and not self.in_thought:
            emitted_texts.append(self.buffer)
            self.buffer = ""

        # 正規化截獲的 JSON 物件
        parsed_json: Optional[Dict[str, Any]] = None
        if self.intercepted_jsons:
            if len(self.intercepted_jsons) == 1:
                parsed_json = self.intercepted_jsons[0]
            else:
                # 合併多個物件為標準 batch items 格式（同時保留頂層地點、items[] 並繼承父層 day/day_number）
                flat_items: List[Any] = []
                for j in self.intercepted_jsons:
                    if not isinstance(j, dict):
                        continue
                    parent_day = (
                        j.get("day")
                        if j.get("day") is not None
                        else (j.get("day_number") if j.get("day_number") is not None else j.get("dayNumber"))
                    )
                    has_top_name = any(isinstance(j.get(k), str) and bool(j.get(k).strip()) for k in _ITINERARY_NAME_KEYS)
                    if has_top_name:
                        top_copy = {k: v for k, v in j.items() if k != "items"}
                        flat_items.append(top_copy)
                    if "items" in j and isinstance(j["items"], list):
                        for child in j["items"]:
                            if isinstance(child, dict):
                                if (
                                    parent_day is not None
                                    and "day" not in child
                                    and "day_number" not in child
                                    and "dayNumber" not in child
                                ):
                                    flat_items.append({"day": parent_day, **child})
                                else:
                                    flat_items.append(child)
                            elif isinstance(child, str) and child.strip():
                                if parent_day is not None:
                                    flat_items.append({"place_name": child.strip(), "day": parent_day})
                                else:
                                    flat_items.append(child)
                    elif not has_top_name:
                        flat_items.append(j)
                parsed_json = {"items": flat_items}

        return emitted_texts, parsed_json
