"""
Shared Helper Functions
-----------------------
Centralized utility functions for use across all routers.
"""

import json
import random
import string
import re
from datetime import date
from typing import Any, Dict, Optional

MAX_TRIP_DAYS = 365


def parse_trip_date_span(trip: Optional[Dict[str, Any]]) -> int:
    """解析行程起迄日期跨度（同時相容 'T' 與空白分隔之 ISO 時間戳；起迄皆合法但倒置時保底 1 天；缺任一日期回傳 0）"""
    if not isinstance(trip, dict):
        return 0
    start = trip.get("start_date")
    end = trip.get("end_date")
    if not start or not end:
        return 0
    try:
        start_ymd = str(start).strip().split("T")[0].split(" ")[0]
        end_ymd = str(end).strip().split("T")[0].split(" ")[0]
        d1 = date.fromisoformat(start_ymd)
        d2 = date.fromisoformat(end_ymd)
        return max(1, (d2 - d1).days + 1)
    except Exception:
        return 0


def calculate_trip_days(trip: Optional[Dict[str, Any]], max_item_day: int = 0) -> int:
    """計算行程總天數（有明確起迄日時排除陳舊 daily_locations；保底 1、上限 365，維持 test_def02 契約）"""
    safe_item_day = 0
    try:
        if max_item_day and not isinstance(max_item_day, bool):
            safe_item_day = int(max_item_day)
    except (ValueError, TypeError):
        safe_item_day = 0

    if not isinstance(trip, dict):
        return min(MAX_TRIP_DAYS, max(1, safe_item_day))

    date_span = parse_trip_date_span(trip)

    daily_locations_max = 0
    if date_span == 0:
        content = trip.get("content")
        if isinstance(content, str):
            try:
                content = json.loads(content)
            except Exception:
                content = {}

        daily_locs = None
        if isinstance(content, dict) and content.get("daily_locations") is not None:
            daily_locs = content.get("daily_locations")
        elif trip.get("daily_locations") is not None:
            daily_locs = trip.get("daily_locations")

        if isinstance(daily_locs, dict):
            pos_keys = []
            for k in daily_locs.keys():
                k_str = str(k).strip()
                # Strictly ASCII digits to avoid ValueError on Unicode superscripts like '²'
                if k_str.isascii() and k_str.isdigit():
                    k_int = int(k_str)
                    if k_int >= 1:
                        pos_keys.append(k_int)
            if pos_keys:
                daily_locations_max = max(pos_keys)
        elif isinstance(daily_locs, list):
            daily_locations_max = len(daily_locs)

    explicit_total_days = 0
    try:
        raw_td = trip.get("total_days")
        if raw_td is not None and not isinstance(raw_td, bool):
            explicit_total_days = int(raw_td)
    except (ValueError, TypeError):
        pass

    return min(
        MAX_TRIP_DAYS,
        max(date_span, daily_locations_max, explicit_total_days, safe_item_day, 1),
    )


def generate_room_code() -> str:
    """
    產生 6 位數房間代碼 (系統兼容 4~6 位數)
    
    用於行程分享功能，讓用戶可以透過房間碼加入行程。
    
    Returns:
        str: 6 位數的隨機數字字串 (e.g., "123456", "098765")
    """
    return ''.join(random.choices(string.digits, k=6))

def generate_public_id() -> str:
    """
    產生隨機公開 ID (URL 使用)
    格式: pub_ 加上 8 位英數混合字串
    """
    chars = string.ascii_lowercase + string.digits
    suffix = ''.join(random.choices(chars, k=8))
    return f"pub_{suffix}"

async def ensure_user_exists(supabase, user_id: str, name: str = None):
    """🛡️ 帳號自動啟用 (Auto-Activation)
    
    確保使用者在 public.users 表中存在，以滿足外鍵約束。
    這是為了解決匿名使用者 (只有 UUID) 第一次登入後尚未更新 Profile 就執行寫入操作導致的失敗。
    """
    if not user_id or user_id.lower() in ["null", "undefined"]:
        return

    from starlette.concurrency import run_in_threadpool

    def _sync_ensure():
        # 1. 檢查是否存在 (用 select 比直接 upsert 安全，可避免觸發 sync trigger)
        res = supabase.table("users").select("id, name").eq("id", user_id).execute()
        
        if not res.data:
            # 2. 不存在則建立基本檔案
            print(f"🪄 User Auto-Activation: Registering {user_id} as '{name or 'Traveler'}'")
            supabase.table("users").insert({
                "id": user_id,
                "name": name or "Traveler",
                "avatar_url": None
            }).execute()
        elif name and (not res.data[0].get("name") or res.data[0].get("name") == "Traveler"):
            # 3. 存在但名字是預設值，且現在有提供名字，則更新它
            supabase.table("users").update({"name": name}).eq("id", user_id).execute()

    try:
        await run_in_threadpool(_sync_ensure)
    except Exception as e:
        # 僅記錄錯誤而不拋出，以免主流程中斷 (容錯設計)
        print(f"⚠️ Auto-Activation failed for {user_id}: {e}")

def resolve_payer_name(expense: dict, member_map: dict) -> str:
    """
    統一付款人名稱解析邏輯
    Priority:
    1. Member lookup by payer_id (群組成員)
    2. Explicit payer_name column (訪客名稱)
    3. Legacy [Payer: xxx] tag in notes (舊資料相容)
    4. Creator name (記帳者即墊款者)
    5. "訪客" (最終 Fallback)
    """
    payer_id = expense.get("payer_id")
    if payer_id and payer_id in member_map:
        return member_map[payer_id]
    
    payer_name = expense.get("payer_name")
    if payer_name and isinstance(payer_name, str) and payer_name.strip() and payer_name.strip() != "未知付款人":
        return payer_name.strip()
    
    notes = expense.get("notes") or ""
    match = re.search(r'\[Payer:\s*(.+?)\]', notes)
    if match:
        return match.group(1).strip()
    
    creator = expense.get("creator_name")
    if creator:
        return creator
    
    return "訪客"

