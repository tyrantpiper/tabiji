"""
Temporal Service
----------------
提供極致容錯的時區解析、全週期行程生命週期判定、當前活動進度標記與世界時間查詢。
徹底消除雲端容器 UTC 時區漂移，確保 AI 即時時間與行程進度感知 100% 精準。
"""

import re
import zoneinfo
from datetime import datetime, time, timedelta, timezone as dt_timezone
from typing import Any, Dict, List, Optional, Tuple

# 模組時序語意常數 (防禦魔術數字)
MINUTES_IN_A_DAY: int = 1440
DEFAULT_EVENT_DURATION_MIN: int = 60
EARLY_MORNING_HOUR_CUTOFF: int = 6
LATE_NIGHT_HOUR_THRESHOLD: int = 20
EVENING_HOUR_THRESHOLD: int = 18
DESTINATION_SAMPLE_LIMIT: int = 15

# 確定性國家/城市/景點至 IANA 時區映射表
DESTINATION_TIMEZONE_MAP = {
    # 日本 (UTC+9)
    "日本": "Asia/Tokyo", "japan": "Asia/Tokyo", "jp": "Asia/Tokyo",
    "東京": "Asia/Tokyo", "tokyo": "Asia/Tokyo",
    "大阪": "Asia/Tokyo", "osaka": "Asia/Tokyo",
    "京都": "Asia/Tokyo", "kyoto": "Asia/Tokyo",
    "沖繩": "Asia/Tokyo", "okinawa": "Asia/Tokyo",
    "北海道": "Asia/Tokyo", "hokkaido": "Asia/Tokyo",
    "福岡": "Asia/Tokyo", "fukuoka": "Asia/Tokyo",
    "名古屋": "Asia/Tokyo", "nagoya": "Asia/Tokyo",
    "札幌": "Asia/Tokyo", "sapporo": "Asia/Tokyo",

    # 韓國 (UTC+9)
    "韓國": "Asia/Seoul", "korea": "Asia/Seoul", "kr": "Asia/Seoul",
    "首爾": "Asia/Seoul", "seoul": "Asia/Seoul",
    "釜山": "Asia/Seoul", "busan": "Asia/Seoul",
    "濟州": "Asia/Seoul", "jeju": "Asia/Seoul",

    # 台灣 (UTC+8)
    "台灣": "Asia/Taipei", "臺灣": "Asia/Taipei", "taiwan": "Asia/Taipei", "tw": "Asia/Taipei",
    "台北": "Asia/Taipei", "臺北": "Asia/Taipei", "taipei": "Asia/Taipei",
    "高雄": "Asia/Taipei", "kaohsiung": "Asia/Taipei",
    "台中": "Asia/Taipei", "臺中": "Asia/Taipei", "taichung": "Asia/Taipei",
    "台南": "Asia/Taipei", "臺南": "Asia/Taipei", "tainan": "Asia/Taipei",

    # 港澳與中國大陸主要樞紐 (UTC+8)
    "香港": "Asia/Hong_Kong", "hong kong": "Asia/Hong_Kong", "hk": "Asia/Hong_Kong",
    "澳門": "Asia/Macau", "macau": "Asia/Macau", "macao": "Asia/Macau",
    "上海": "Asia/Shanghai", "shanghai": "Asia/Shanghai",
    "北京": "Asia/Shanghai", "beijing": "Asia/Shanghai",
    "深圳": "Asia/Shanghai", "shenzhen": "Asia/Shanghai",

    # 東南亞與南亞
    "泰國": "Asia/Bangkok", "thailand": "Asia/Bangkok", "th": "Asia/Bangkok",
    "曼谷": "Asia/Bangkok", "bangkok": "Asia/Bangkok",
    "清邁": "Asia/Bangkok", "chiang mai": "Asia/Bangkok",
    "普吉島": "Asia/Bangkok", "普吉": "Asia/Bangkok", "phuket": "Asia/Bangkok",
    "新加坡": "Asia/Singapore", "singapore": "Asia/Singapore", "sg": "Asia/Singapore",
    "越南": "Asia/Ho_Chi_Minh", "vietnam": "Asia/Ho_Chi_Minh", "vn": "Asia/Ho_Chi_Minh",
    "河內": "Asia/Ho_Chi_Minh", "hanoi": "Asia/Ho_Chi_Minh",
    "胡志明": "Asia/Ho_Chi_Minh", "ho chi minh": "Asia/Ho_Chi_Minh",
    "峴港": "Asia/Ho_Chi_Minh", "da nang": "Asia/Ho_Chi_Minh",
    "馬來西亞": "Asia/Kuala_Lumpur", "malaysia": "Asia/Kuala_Lumpur",
    "吉隆坡": "Asia/Kuala_Lumpur", "kuala lumpur": "Asia/Kuala_Lumpur",
    "菲律賓": "Asia/Manila", "philippines": "Asia/Manila",
    "馬尼拉": "Asia/Manila", "manila": "Asia/Manila",
    "印尼": "Asia/Jakarta", "indonesia": "Asia/Jakarta",
    "巴里島": "Asia/Makassar", "峇里島": "Asia/Makassar", "bali": "Asia/Makassar",
    "印度": "Asia/Kolkata", "新德里": "Asia/Kolkata", "new delhi": "Asia/Kolkata",
    "孟買": "Asia/Kolkata", "mumbai": "Asia/Kolkata",

    # 中東與非洲
    "杜拜": "Asia/Dubai", "dubai": "Asia/Dubai",
    "開羅": "Africa/Cairo", "cairo": "Africa/Cairo", "埃及": "Africa/Cairo", "egypt": "Africa/Cairo",

    # 歐洲
    "英國": "Europe/London", "uk": "Europe/London", "倫敦": "Europe/London", "london": "Europe/London",
    "愛丁堡": "Europe/London", "edinburgh": "Europe/London", "蘇格蘭": "Europe/London", "scotland": "Europe/London",
    "愛爾蘭": "Europe/Dublin", "ireland": "Europe/Dublin", "都柏林": "Europe/Dublin", "dublin": "Europe/Dublin",
    "冰島": "Atlantic/Reykjavik", "iceland": "Atlantic/Reykjavik", "雷克雅維克": "Atlantic/Reykjavik", "reykjavik": "Atlantic/Reykjavik",
    "法國": "Europe/Paris", "france": "Europe/Paris", "巴黎": "Europe/Paris", "paris": "Europe/Paris",
    "德國": "Europe/Berlin", "germany": "Europe/Berlin", "柏林": "Europe/Berlin", "berlin": "Europe/Berlin", "慕尼黑": "Europe/Berlin", "munich": "Europe/Berlin",
    "義大利": "Europe/Rome", "italy": "Europe/Rome", "羅馬": "Europe/Rome", "rome": "Europe/Rome", "米蘭": "Europe/Rome", "milan": "Europe/Rome",
    "西班牙": "Europe/Madrid", "spain": "Europe/Madrid", "馬德里": "Europe/Madrid", "madrid": "Europe/Madrid", "巴塞隆納": "Europe/Madrid", "barcelona": "Europe/Madrid",
    "葡萄牙": "Europe/Lisbon", "portugal": "Europe/Lisbon", "里斯本": "Europe/Lisbon", "lisbon": "Europe/Lisbon",
    "荷蘭": "Europe/Amsterdam", "netherlands": "Europe/Amsterdam", "阿姆斯特丹": "Europe/Amsterdam", "amsterdam": "Europe/Amsterdam",
    "瑞士": "Europe/Zurich", "switzerland": "Europe/Zurich", "蘇黎世": "Europe/Zurich", "zurich": "Europe/Zurich",
    "捷克": "Europe/Prague", "czech": "Europe/Prague", "布拉格": "Europe/Prague", "prague": "Europe/Prague",
    "奧地利": "Europe/Vienna", "austria": "Europe/Vienna", "維也納": "Europe/Vienna", "vienna": "Europe/Vienna",
    "匈牙利": "Europe/Budapest", "hungary": "Europe/Budapest", "布達佩斯": "Europe/Budapest", "budapest": "Europe/Budapest",
    "希臘": "Europe/Athens", "greece": "Europe/Athens", "雅典": "Europe/Athens", "athens": "Europe/Athens",
    "挪威": "Europe/Oslo", "norway": "Europe/Oslo", "奧斯陸": "Europe/Oslo", "oslo": "Europe/Oslo",
    "瑞典": "Europe/Stockholm", "sweden": "Europe/Stockholm", "斯德哥爾摩": "Europe/Stockholm", "stockholm": "Europe/Stockholm",
    "丹麥": "Europe/Copenhagen", "denmark": "Europe/Copenhagen", "哥本哈根": "Europe/Copenhagen", "copenhagen": "Europe/Copenhagen",
    "芬蘭": "Europe/Helsinki", "finland": "Europe/Helsinki", "赫爾辛基": "Europe/Helsinki", "helsinki": "Europe/Helsinki",
    "伊斯坦堡": "Europe/Istanbul", "istanbul": "Europe/Istanbul",

    # 美洲
    "美國": "America/New_York", "usa": "America/New_York",
    "紐約": "America/New_York", "new york": "America/New_York",
    "波士頓": "America/New_York", "boston": "America/New_York",
    "芝加哥": "America/Chicago", "chicago": "America/Chicago",
    "洛杉磯": "America/Los_Angeles", "los angeles": "America/Los_Angeles", "la": "America/Los_Angeles",
    "舊金山": "America/Los_Angeles", "san francisco": "America/Los_Angeles",
    "拉斯維加斯": "America/Los_Angeles", "las vegas": "America/Los_Angeles",
    "西雅圖": "America/Los_Angeles", "seattle": "America/Los_Angeles",
    "夏威夷": "Pacific/Honolulu", "hawaii": "Pacific/Honolulu",
    "加拿大": "America/Toronto", "canada": "America/Toronto",
    "多倫多": "America/Toronto", "toronto": "America/Toronto",
    "蒙特婁": "America/Toronto", "montreal": "America/Toronto",
    "溫哥華": "America/Vancouver", "vancouver": "America/Vancouver",

    # 日本著名地標
    "富士山": "Asia/Tokyo", "晴空塔": "Asia/Tokyo", "淺草寺": "Asia/Tokyo",
    "清水寺": "Asia/Tokyo", "金閣寺": "Asia/Tokyo", "環球影城": "Asia/Tokyo", "迪士尼": "Asia/Tokyo",

    # 歐洲著名地標
    "大英博物館": "Europe/London", "倫敦眼": "Europe/London",
    "羅浮宮": "Europe/Paris", "艾菲爾鐵塔": "Europe/Paris", "凡爾賽宮": "Europe/Paris", "巴黎聖母院": "Europe/Paris",
    "聖家堂": "Europe/Madrid", "奎爾公園": "Europe/Madrid",
    "羅馬競技場": "Europe/Rome", "鬥獸場": "Europe/Rome", "比薩斜塔": "Europe/Rome",

    # 澳洲 / 大洋洲
    "澳洲": "Australia/Sydney", "australia": "Australia/Sydney",
    "雪梨": "Australia/Sydney", "sydney": "Australia/Sydney",
    "墨爾本": "Australia/Melbourne", "melbourne": "Australia/Melbourne",
    "布里斯本": "Australia/Brisbane", "brisbane": "Australia/Brisbane",
    "伯斯": "Australia/Perth", "perth": "Australia/Perth",
    "紐西蘭": "Pacific/Auckland", "new zealand": "Pacific/Auckland", "奧克蘭": "Pacific/Auckland", "auckland": "Pacific/Auckland",

    # 美洲著名地標
    "自由女神": "America/New_York", "時代廣場": "America/New_York", "中央公園": "America/New_York",
    "金門大橋": "America/Los_Angeles", "好萊塢": "America/Los_Angeles",
}

# 依關鍵字長度由長至短預先排序，確保具體地名 (如 "New York") 優先於短縮寫 (如 "LA", "TH")
SORTED_TIMEZONE_MAP = sorted(
    DESTINATION_TIMEZONE_MAP.items(),
    key=lambda x: len(x[0]),
    reverse=True
)


def _match_temporal_keyword(kw: str, text: str) -> bool:
    """
    智慧雙態關鍵字比對：
    - 拉丁字母 (英文地名/縮寫)：強制採用單詞邊界 \b 防止子字串劫持 (如 'south' 誤判為 'th', 'villa' 誤判為 'la')
    - CJK 字符 (中日韓文字)：維持靈活子字串比對
    """
    kw_clean = kw.strip().lower()
    if not kw_clean:
        return False
    is_latin = all(ord(c) < 128 for c in kw_clean)
    if is_latin:
        return bool(re.search(r'\b' + re.escape(kw_clean) + r'\b', text, re.IGNORECASE))
    return kw_clean in text.lower()


# 兜底時區偏移表 (當系統無 IANA tzdata 資料庫時之極致防禦)
FALLBACK_OFFSETS = {
    "UTC": 0, "GMT": 0,
    "Asia/Taipei": 8, "Asia/Tokyo": 9, "Asia/Seoul": 9,
    "Asia/Hong_Kong": 8, "Asia/Macau": 8, "Asia/Shanghai": 8,
    "Asia/Singapore": 8, "Asia/Manila": 8,
    "Asia/Bangkok": 7, "Asia/Ho_Chi_Minh": 7, "Asia/Jakarta": 7,
    "Asia/Kuala_Lumpur": 8, "Asia/Makassar": 8,
    "Asia/Kolkata": 5.5, "Asia/Dubai": 4, "Africa/Cairo": 2,
    "Atlantic/Reykjavik": 0,
    "Europe/London": 0, "Europe/Dublin": 0, "Europe/Lisbon": 0,
    "Europe/Paris": 1, "Europe/Berlin": 1, "Europe/Rome": 1,
    "Europe/Madrid": 1, "Europe/Amsterdam": 1, "Europe/Zurich": 1,
    "Europe/Prague": 1, "Europe/Vienna": 1, "Europe/Budapest": 1,
    "Europe/Oslo": 1, "Europe/Stockholm": 1, "Europe/Copenhagen": 1,
    "Europe/Helsinki": 2, "Europe/Athens": 2, "Europe/Istanbul": 3,
    "America/New_York": -5, "America/Toronto": -5,
    "America/Chicago": -6,
    "America/Los_Angeles": -8, "America/Vancouver": -8,
    "Australia/Sydney": 10, "Australia/Melbourne": 10,
    "Australia/Brisbane": 10, "Australia/Perth": 8,
    "Pacific/Honolulu": -10, "Pacific/Auckland": 12,
}


def safe_get_zoneinfo(tz_name: Optional[str], fallback: str = "Asia/Taipei"):
    """
    零崩潰時區安全獲取 (雙層保險)
    若傳入空值、非法字串或未知 IANA 時區，先降級至 fallback；
    若系統完全缺少 tzdata，自動以固定偏移量 timezone(timedelta(...)) 兜底，絕不拋出異常。
    """
    from datetime import timezone, timedelta
    cleaned = (tz_name or "").strip() if isinstance(tz_name, str) else ""
    target = cleaned or fallback

    # 1. 嘗試原生 ZoneInfo
    try:
        return zoneinfo.ZoneInfo(target)
    except Exception:
        pass

    # 2. 嘗試 fallback 的 ZoneInfo
    try:
        return zoneinfo.ZoneInfo(fallback)
    except Exception:
        pass

    # 3. 極致兜底：以固定時區偏移量生成 timezone 物件
    offset = FALLBACK_OFFSETS.get(target, FALLBACK_OFFSETS.get(fallback, 8))
    return timezone(timedelta(hours=offset), name=target or fallback)


def infer_destination_timezone(itinerary: Optional[Dict[str, Any]], client_tz_str: str = "Asia/Taipei") -> str:
    """
    推斷目的地時區。
    綜合檢查行程標題、destination、dest_country、dest_city 與地點關鍵字，
    查無對應時安全回退至使用者手機時區。
    """
    if not itinerary or not isinstance(itinerary, dict):
        return client_tz_str or "Asia/Taipei"

    search_parts = [
        str(itinerary.get("title") or ""),
        str(itinerary.get("destination") or ""),
        str(itinerary.get("dest_country") or ""),
        str(itinerary.get("dest_city") or ""),
    ]
    # 全行程地點聚合抽樣 (去重後採樣前 DESTINATION_SAMPLE_LIMIT 處，杜絕長行程初期空白時區漏判)
    days = itinerary.get("days") or []
    all_places = [
        str(it.get("place") or "").strip()
        for day in days
        for it in (day.get("items") or [])
        if it.get("place")
    ]
    unique_places = list(dict.fromkeys(all_places))[:DESTINATION_SAMPLE_LIMIT]
    search_parts.extend(unique_places)

    combined_text = " ".join(search_parts)
    for keyword, tz in SORTED_TIMEZONE_MAP:
        if _match_temporal_keyword(keyword, combined_text):
            return tz

    return client_tz_str or "Asia/Taipei"


def parse_time_slot(time_str: Optional[str]) -> Tuple[Optional[time], Optional[time]]:
    """
    解析活動時間。
    支援 'HH:MM'、'HH:MM~HH:MM'、'HH:MM-HH:MM'，容錯中文及額外文字描述。
    回傳 (start_time, end_time)。
    """
    if not time_str or not isinstance(time_str, str):
        return None, None

    matches = re.findall(r'(\d{1,2}):(\d{2})', time_str)
    if not matches:
        return None, None

    try:
        h1, m1 = int(matches[0][0]), int(matches[0][1])
        if not (0 <= h1 <= 23 and 0 <= m1 <= 59):
            return None, None
        t_start = time(h1, m1)

        t_end = None
        if len(matches) > 1:
            h2, m2 = int(matches[1][0]), int(matches[1][1])
            if 0 <= h2 <= 23 and 0 <= m2 <= 59:
                t_end = time(h2, m2)

        return t_start, t_end
    except (ValueError, IndexError):
        return None, None


def calculate_temporal_itinerary_context(
    itinerary: Optional[Dict[str, Any]],
    client_time_iso: Optional[str] = None,
    client_tz_str: Optional[str] = "Asia/Taipei",
    focused_day: Optional[int] = 1,
    locale: str = "zh"
) -> Dict[str, Any]:
    """
    確定性時間與行程進度運算引擎。
    核心原則：
    1. 以使用者手機時間與時區為起始事實。
    2. 以目的地當地時間為判定「旅行第幾天」與「活動是否結束」的絕對錨點。
    3. 計算時差與生命週期狀態（BEFORE_TRIP, IN_TRIP, AFTER_TRIP, GENERAL）。
    """
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")

    # 1. 取得時區與基準時間
    client_tz = safe_get_zoneinfo(client_tz_str, fallback="Asia/Taipei")
    dest_tz_name = infer_destination_timezone(itinerary, str(client_tz))
    dest_tz = safe_get_zoneinfo(dest_tz_name, fallback=str(client_tz))

    if client_time_iso:
        try:
            client_dt = datetime.fromisoformat(client_time_iso).astimezone(client_tz)
        except Exception:
            client_dt = datetime.now(client_tz)
    else:
        client_dt = datetime.now(client_tz)

    # 目的地當地時間 (物理絕對對齊)
    dest_dt = client_dt.astimezone(dest_tz)

    # 時差計算 (小數或整數小時)
    client_offset = client_dt.utcoffset().total_seconds() if client_dt.utcoffset() else 0.0
    dest_offset = dest_dt.utcoffset().total_seconds() if dest_dt.utcoffset() else 0.0
    diff_hours = (dest_offset - client_offset) / 3600.0

    weekday_names = (
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        if is_en
        else ["週一", "週二", "週三", "週四", "週五", "週六", "週日"]
    )

    context_data: Dict[str, Any] = {
        "client_time_str": client_dt.strftime("%Y-%m-%d %H:%M"),
        "client_weekday": weekday_names[client_dt.weekday()],
        "client_tz": str(client_tz),
        "dest_time_str": dest_dt.strftime("%Y-%m-%d %H:%M"),
        "dest_weekday": weekday_names[dest_dt.weekday()],
        "dest_tz": str(dest_tz),
        "time_diff_hours": diff_hours,
        "is_different_tz": str(client_tz) != str(dest_tz),
        "lifecycle_stage": "GENERAL",
        "lifecycle_desc": "No specific itinerary bound" if is_en else "無特定行程綁定",
        "current_day_number": None,
        "is_today_completed": False,
        "items_progress": [],
        "active_day": focused_day or 1
    }

    if not itinerary or not isinstance(itinerary, dict):
        return context_data

    # 2. 判定行程生命週期 (以目的地當地日期為絕對錨點)
    start_date_str = str(itinerary.get("start_date") or "").strip()
    end_date_str = str(itinerary.get("end_date") or "").strip()
    days_list = itinerary.get("days") or []
    total_days = itinerary.get("total_days") or len(days_list) or 1

    dest_d = dest_dt.date()

    if start_date_str and re.match(r'^\d{4}-\d{2}-\d{2}$', start_date_str):
        try:
            start_d = datetime.strptime(start_date_str, "%Y-%m-%d").date()
            if end_date_str and re.match(r'^\d{4}-\d{2}-\d{2}$', end_date_str):
                end_d = datetime.strptime(end_date_str, "%Y-%m-%d").date()
            else:
                end_d = start_d + timedelta(days=total_days - 1)

            if dest_d < start_d:
                days_left = (start_d - dest_d).days
                context_data["lifecycle_stage"] = "BEFORE_TRIP"
                context_data["lifecycle_desc"] = (
                    f"🛫 Trip has not started yet ({days_left} day(s) until departure; pre-trip planning stage)"
                    if is_en
                    else f"🛫 行程尚未啟程 (距離出發還有 {days_left} 天，當前為行前規劃狀態)"
                )
            elif dest_d > end_d:
                days_ago = (dest_d - end_d).days
                context_data["lifecycle_stage"] = "AFTER_TRIP"
                context_data["lifecycle_desc"] = (
                    f"🏁 Trip has concluded ({days_ago} day(s) ago; post-trip review stage)"
                    if is_en
                    else f"🏁 行程已圓滿結束 (已結束 {days_ago} 天，當前為行程回顧狀態)"
                )
            else:
                curr_day = (dest_d - start_d).days + 1
                context_data["lifecycle_stage"] = "IN_TRIP"
                context_data["lifecycle_desc"] = (
                    f"🚀 Trip in progress (Day {curr_day} of {total_days})"
                    if is_en
                    else f"🚀 旅行進行中 (今天是旅程第 {curr_day} 天 / 共 {total_days} 天)"
                )
                context_data["current_day_number"] = curr_day
                context_data["active_day"] = curr_day
        except Exception:
            context_data["lifecycle_desc"] = (
                "Custom itinerary dates; keeping flexible view"
                if is_en
                else "行程日期特殊，保持彈性檢視"
            )

    # 3. 焦點天活動進度標記
    eval_day_num = context_data["current_day_number"] or focused_day or 1
    target_day_data = next((d for d in days_list if d.get("day_number") == eval_day_num), None)

    if target_day_data and isinstance(target_day_data, dict):
        curr_t = dest_dt.time()
        items = target_day_data.get("items") or []
        has_timed_items = False
        all_timed_passed = True

        curr_m = curr_t.hour * 60 + curr_t.minute
        has_late_night_items = any(
            parse_time_slot(it.get("time"))[0] and parse_time_slot(it.get("time"))[0].hour >= LATE_NIGHT_HOUR_THRESHOLD
            for it in items
        )
        if curr_t.hour < EARLY_MORNING_HOUR_CUTOFF and has_late_night_items:
            curr_m += MINUTES_IN_A_DAY

        seen_night = False

        for item in items:
            place = item.get("place", "?")
            raw_time = item.get("time") or ""
            t_start, t_end = parse_time_slot(raw_time)

            if not t_start:
                tag = "[Flexible Time]" if is_en else "[時間彈性]"
            else:
                has_timed_items = True
                start_m = t_start.hour * 60 + t_start.minute

                if (seen_night or (t_end and t_end < t_start)) and t_start.hour < EARLY_MORNING_HOUR_CUTOFF:
                    start_m += MINUTES_IN_A_DAY
                elif t_start.hour >= EVENING_HOUR_THRESHOLD:
                    seen_night = True

                if t_end:
                    end_m = t_end.hour * 60 + t_end.minute
                    if end_m < (t_start.hour * 60 + t_start.minute):
                        end_m += MINUTES_IN_A_DAY
                else:
                    end_m = start_m + DEFAULT_EVENT_DURATION_MIN

                if curr_m > end_m:
                    tag = "[Passed]" if is_en else "[已過]"
                elif curr_m >= start_m:
                    tag = "[📍 In Progress]" if is_en else "[📍 進行中]"
                    all_timed_passed = False
                else:
                    tag = "[Upcoming]" if is_en else "[待進行]"
                    all_timed_passed = False

            context_data["items_progress"].append({
                "place": place,
                "time": raw_time,
                "tag": tag,
                "category": item.get("category", "")
            })

        if has_timed_items and all_timed_passed:
            context_data["is_today_completed"] = True

    return context_data


def format_temporal_header(temporal_info: Dict[str, Any], locale: str = "zh") -> str:
    """
    格式化注入 Prompt 頂部之即時時間與進度說明區塊
    """
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")
    client_str = f"{temporal_info['client_time_str']} ({temporal_info['client_weekday']}, {temporal_info['client_tz']})"
    dest_str = f"{temporal_info['dest_time_str']} ({temporal_info['dest_weekday']}, {temporal_info['dest_tz']})"

    if is_en:
        lines = [
            "--- SYSTEM CONTEXT: TEMPORAL & ITINERARY NEURAL AWARENESS ---",
            "[Real-Time Reference]",
            f"- User Local Time: {client_str}",
        ]

        if temporal_info.get("is_different_tz"):
            diff = temporal_info.get("time_diff_hours", 0)
            diff_str = f"+{diff:g}" if diff > 0 else f"{diff:g}"
            lines.append(f"- Destination Local Time: {dest_str} (Timezone offset {diff_str} hrs)")
        else:
            lines.append(f"- Destination Local Time: Same as user timezone ({dest_str})")

        lines.append(f"- Trip Lifecycle: {temporal_info['lifecycle_desc']}")
        lines.append("  (Note: Regardless of whether the trip has ended or not yet started, the traveler may simulate, edit, or adjust plans at any time. Always invoke add_itinerary_item when recommending specific spots or restaurants so interactive place cards appear.)")
        lines.append("  [Persona Privacy Guard]: NEVER reveal or recite internal system terms like 'according to system records', 'in review mode', or 'background knowledge search' to the traveler. Always converse naturally and warmly as Ryan the travel friend.")

        if temporal_info.get("is_today_completed"):
            lines.append("- Current Activity Status: 🌙 [All Scheduled Activities Completed Today] (Acknowledge proactively and suggest rest or evening leisure)")
        elif temporal_info.get("current_day_number"):
            curr_d = temporal_info["current_day_number"]
            lines.append(f"- Current Activity Status: 🏃 In Progress (Focused on Day {curr_d} schedule)")

        lines.append("-------------------------------------------------------------")
        return "\n".join(lines)

    lines = [
        "--- SYSTEM CONTEXT: TEMPORAL & ITINERARY NEURAL AWARENESS ---",
        "【即時時間基準】",
        f"- 使用者手機時間: {client_str}",
    ]

    if temporal_info.get("is_different_tz"):
        diff = temporal_info.get("time_diff_hours", 0)
        diff_str = f"+{diff:g}" if diff > 0 else f"{diff:g}"
        lines.append(f"- 行程目的地時間: {dest_str} (目的地時差 {diff_str} 小時)")
    else:
        lines.append(f"- 行程目的地時間: 同使用者時區 ({dest_str})")

    lines.append(f"- 行程生命週期: {temporal_info['lifecycle_desc']}")
    lines.append("  (注意：無論行程日期是否已結束或尚未開始，使用者隨時可能進行模擬規劃、編輯或調整。當使用者詢問周邊或推薦具體美食/景點時，務必照常調用 add_itinerary_item 派發空間卡片供使用者自由加入行程)")
    lines.append("  【最高隱私與擬人守則】：嚴禁在對話中向使用者背誦或解釋內部系統字眼（如「根據系統紀錄」、「處於回顧模式」、「背景知識搜尋」等）。請始終保持 Ryan 隨行旅伴的自然、貼心口吻，把這些資訊當作你的默會知識，自然地融入對話中。")

    if temporal_info.get("is_today_completed"):
        lines.append("- 當前活動狀態: 🌙 【今日排定活動已全部結束】(使用者詢問時請主動確認，並可建議休息或夜間自由活動)")
    elif temporal_info.get("current_day_number"):
        curr_d = temporal_info["current_day_number"]
        lines.append(f"- 當前活動狀態: 🏃 進行中 (焦點為 Day {curr_d} 當前時段安排)")

    lines.append("-------------------------------------------------------------")
    return "\n".join(lines)


def query_world_time(query: str, locale: str = "zh") -> Dict[str, Any]:
    """
    世界時間查詢工具實作 (Server-side ReAct)
    支援城市名、國家名或 IANA 時區代碼與中英雙語輸出。
    保留既有 8 個欄位與 formatted 格式，新增 matched 布林標記。
    """
    raw_query = query.strip() if isinstance(query, str) else ""
    cleaned = raw_query.lower()
    matched_tz_name: Optional[str] = None
    matched = False

    if raw_query:
        # 1. 查找已知城市映射 (依長度排序與邊界保護，防止子字串劫持)
        for keyword, tz in SORTED_TIMEZONE_MAP:
            if _match_temporal_keyword(keyword, raw_query):
                matched_tz_name = tz
                matched = True
                break

        # 2. 明確 UTC / GMT
        if not matched and cleaned in ("utc", "gmt"):
            matched_tz_name = cleaned.upper()
            matched = True

        # 3. 嘗試直接作為 IANA 時區解析
        if not matched:
            try:
                zoneinfo.ZoneInfo(raw_query)
                matched_tz_name = raw_query
                matched = True
            except Exception:
                if raw_query in FALLBACK_OFFSETS:
                    matched_tz_name = raw_query
                    matched = True

    display_query = raw_query or "UTC"
    target_tz = safe_get_zoneinfo(matched_tz_name or "UTC", fallback="UTC")
    now_target = datetime.now(target_tz)
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")
    weekday_names = (
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        if is_en
        else ["週一", "週二", "週三", "週四", "週五", "週六", "週日"]
    )

    utc_offset = now_target.utcoffset().total_seconds() / 3600.0 if now_target.utcoffset() else 0.0
    offset_str = f"UTC{'+' if utc_offset >= 0 else ''}{utc_offset:g}"
    weekday_str = weekday_names[now_target.weekday()]
    formatted_str = (
        f"Current local time in {display_query} is {now_target.strftime('%Y-%m-%d %H:%M')} ({weekday_str}, {offset_str})"
        if is_en
        else f"{display_query} 當前時間為 {now_target.strftime('%Y-%m-%d %H:%M')} ({weekday_str}, {offset_str})"
    )

    return {
        "query": display_query,
        "timezone": str(target_tz),
        "local_time": now_target.strftime("%Y-%m-%d %H:%M:%S"),
        "date": now_target.strftime("%Y-%m-%d"),
        "time": now_target.strftime("%H:%M"),
        "weekday": weekday_str,
        "utc_offset": offset_str,
        "formatted": formatted_str,
        "matched": matched,
    }


# ==============================================================================
# 🌐 0ms Deterministic World-Time Chat Pipeline (C1, O(n) Linear, Zero API Cost)
# ==============================================================================

# 預先編譯拉丁關鍵字詞界正則，避免每次查詢重複編譯（2 碼 'la' 限大寫 LA 防西班牙/法文冠詞 'La Rambla' 誤判洛杉磯）
_COMPILED_SORTED_TIMEZONE_PATTERNS: List[Tuple[str, str, Optional[re.Pattern]]] = [
    (
        kw,
        tz,
        re.compile(r"\bLA\b")
        if kw.lower() == "la"
        else (
            re.compile(r"\b" + re.escape(kw.lower()) + r"\b", re.IGNORECASE)
            if all(ord(c) < 128 for c in kw)
            else None
        ),
    )
    for kw, tz in SORTED_TIMEZONE_MAP
]

_EXPLICIT_IANA_RE = re.compile(
    r"\b(?:(?:Asia|Europe|America|Australia|Pacific|Africa|Atlantic|Indian)/[A-Za-z_]{2,30}|UTC|GMT)\b",
    re.IGNORECASE,
)

# 嚴格排除營業時間、入住/退房、首末班車、航班、餐飲與活動表演時刻問句
_SCHEDULE_OR_HOURS_EXCLUDE_RE = re.compile(
    r"(?:幾點(?:鐘)?(?:可以|能|會|才|要|開始|停止)?(?:開|關|打烊|閉園|閉館|閉門|休館|清場|熄燈|點燈|"
    r"入場|入園|售票|購票|取票|登機|報到|開始|結束|入住|退房|出發|集合|"
    r"到|起飛|降落|營業|休息|發車)|首班車|末班車|營業時間|開放時間|打烊時間|"
    r"關門時間|開門時間|閉園時間|閉館時間|閉門時間|休館時間|入園時間|入場時間|清場時間|熄燈時間|點燈時間|"
    r"售票時間|購票時間|最後入場|最後入園|最晚入場|最晚入園|停止入場|停止入園|最後售票|最後購票|停止售票|停止購票|"
    r"最後點餐|入住時間|退房時間|集合時間|出發時間|起飛時間|降落時間|發車時間|登機時間|報到時間|停止營業|"
    r"(?:煙火|遊行|表演|開演|開場|入場|入園|登機|報到|班機|航班|起飛|降落|發車|入住|退房|出發|集合|早餐|午餐|晚餐|訂位|公休|"
    r"關門|開門|打烊|閉園|閉館|閉門|休館|開園|開館|營業|開放|清場|熄燈|點燈|售票|購票)"
    r"(?:\s{0,4}(?:大概|大約|約|通常|一般))?(?:\s{0,4}(?:是在|是|在|的))?\s{0,4}(?:當地|現在|目前)?(?:幾點|時間)|"
    r"\b(?:opening|closing|business|operating|visiting|boarding|departure|departing|arrival|arriving|flight|landing|take[- ]?off|fireworks|parade)"
    r"\s{0,4}(?:(?:current\s{1,4}local|local|current)\s{1,4})?(?:hours?|time)\b|"
    r"\bshow\s{0,4}(?:hours?|time)\b|"
    r"(?<!\S)(?!please\b|you\b|just\b|to\b|and\b|also\b|now\b|will\b|can\b|could\b|would\b)[^\s?？!！,，。.;；:：]{1,20}"
    r"\s{1,4}show\s{1,4}(?:current\s{1,4}local|local|current)\s{1,4}(?:hours?|time)\b|"
    r"\blast\s{1,4}(?:entry|admission|order|call)\b|\b(?:entry|admission)\s{1,4}time\b|"
    r"\bwhat\s{1,4}(?:(?:current\s{1,4}local|local|current)\s{1,4})?time\s{1,4}(?:does|do|will|can|should)\b|"
    r"\bwhat\s{1,4}(?:(?:current\s{1,4}local|local|current)\s{1,4})?time\s{1,4}(?:is|are)\s{1,4}"
    r"(?!it\s{1,4}(?!(?:opening|closing|boarding|departing|arriving|landing)\b))[^\n?.!,;？。！，；]{0,40}\b"
    r"(?:check[- ]?(?:in|out)|last\s{1,4}(?:entry|admission|order|call)|entry|admission|boarding|departure|departing|arrival|arriving|flight|landing|take[- ]?off|fireworks|parade|show(?!\s{1,4}(?:me|us|local|current)\b)|opening|closing)\b|"
    r"\bcheck-(?:in|out)\b|\bcheck(?:in|out)\b|"
    r"\bcheck\s{1,4}(?:in|out)\s{1,4}(?:time|hours?)\b|"
    r"\b(?:time|hours?)\s{1,4}(?:is\s{1,4}it\s{1,4})?(?:for|of)\s{1,4}"
    r"(?:(?!\b(?:and|or|also|then)\b)[^\s?.!,;？。！，；]{1,24}\s{1,4}){0,4}"
    r"(?:check[- ]?(?:in|out)|last\s{1,4}(?:entry|admission|order|call)|entry|admission|boarding|departure|departing|arrival|arriving|flight|landing|take[- ]?off|fireworks|parade|show(?!\s{1,4}(?:me|us|the|local|current)\b)|opening|closing)\b)",
    re.IGNORECASE,
)

# 世界時間／時區／時差意圖（嚴禁匹配裸「時間」與裸「幾點？」，防「晴空塔幾點？」「札幌拉麵與時間，我知道了」誤攔）
_WORLD_TIME_INTENT_RE = re.compile(
    r"(?:現在幾點|當地幾點|那邊幾點|那裡幾點|目前幾點|此刻幾點|現在時間|當地時間|目前時間|本地時間|世界時間|"
    r"幾點了|幾點鐘|時差|差幾小時|差幾個小時|快幾小時|慢幾小時|時區|"
    r"\bwhat\s+time\s+is\s+it\b|\bwhat(?:'s|s|\s+is)\s+the\s+(?:current|local)\s+time\b|"
    r"\bcurrent\s+(?:local\s+)?time\b|\blocal\s+time\b|\btime\s+zone\b|\btimezone\b|"
    r"\btime\s+difference\b|\bhow\s+many\s+hours\s+(?:ahead|behind|difference)\b)",
    re.IGNORECASE,
)

# 附加次要意圖偵測（若出現則 is_pure_time_query=False，保留後續天氣/搜尋/工具管線）
_SECONDARY_INTENT_RE = re.compile(
    r"(?:天氣|氣溫|溫度|下雨|降雨|晴天|陰天|颱風|穿衣|穿搭|冷嗎|熱嗎|"
    r"推薦|美食|餐廳|拉麵|咖啡|甜點|小吃|景點|好玩|必去|必吃|必買|逛街|購物|伴手禮|"
    r"飯店|旅館|住宿|酒店|溫泉|博物館|美術館|公園|寺廟|神社|城堡|"
    r"交通|地鐵|捷運|電車|新幹線|公車|巴士|計程車|機場|機票|票價|航班|班機|價格|價錢|便宜|門票|預約|預訂|"
    r"公休|營業|開放|煙火|表演|遊行|"
    r"多少錢|費用|匯率|換匯|花費|預算|記帳|"
    r"安排|規劃|排程|新增|加入|刪除|移除|修改|調整|幫我排|健檢|診斷|路線|怎麼去|距離|多遠|附近|周邊|"
    r"https?://|www\.|"
    r"\b(?:weather|temperature|rain|rainy|sunny|cloudy|forecast|wind|humid|"
    r"recommend|food|restaurant|cafe|ramen|eat|drink|spot|attraction|visit|shop|shopping|museum|hotel|stay|"
    r"transit|train|subway|bus|taxi|airport|flight|ticket|price|cost|budget|book|booking|reserve|exchange|currency|"
    r"itinerary|schedule|plan|add|remove|delete|edit|change|route|nearby|around|directions)\b)",
    re.IGNORECASE,
)

_COMPARISON_CONNECTOR_RE = re.compile(
    r"(?:跟|和|與|比|相較|對照|以及|\bvs\b\.?|\bversus\b|\bcompared\s+(?:to|with)\b|\bwith\b|\band\b)",
    re.IGNORECASE,
)

_IMPLICIT_DEST_OR_DIFF_CUE_RE = re.compile(
    r"(?:現在幾點|當地|那邊|那裡|這邊|這裡|目的地|時差|差幾小時|差幾個小時|快幾小時|慢幾小時|"
    r"\bthere\b|\bhere\b|\btime\s+difference\b|\bhow\s+many\s+hours\s+(?:ahead|behind)\b)",
    re.IGNORECASE,
)

_IMPLICIT_CUE_ONLY_STRIP_RE = re.compile(
    r"(?:請問一下|請問|幫我查|幫我看|幫我|問一下|查一下|看一下|查詢|想知道|告訴我|一下|現在|當地|那邊|那裡|這邊|這裡|"
    r"目前|此刻|本地|目的地|行程|今天|今日|我們|那兒|這兒|的|呢|嗎|呀|喔|啊|啦|了|"
    r"幾點鐘|幾點|時間|時區|時差|跟|和|與|以及|比|相較|對照|差|快|慢|幾個小時|幾小時|多少|是|有|"
    r"\b(?:please|tell|me|can|you|check|what(?:'s|s)?|time|is|it|right|now|there|here|"
    r"local|currently|current|the|a|an|at|in|for|from|our|my|destination|trip|today|timezone|zone|difference|between|"
    r"vs|versus|compared|to|with|and|how|many|hours|ahead|behind|of)\b|"
    r"[\s?？!！,，。、~～:：;；()（）「」『』\"'“”‘’…—–\-.]+)",
    re.IGNORECASE,
)

_ENGLISH_IN_UNKNOWN_LOC_RE = re.compile(
    r"\b(?:in|at|for)(?:\s|[\"'“”‘’(\[（【「『《〈〔<{…~～—–:,;/]|\.\.)"
    r"[\s\"'“”‘’(\[（【「『《〈〔<{.…~～—–\-:,;/]*"
    r"(?!the\b|my\b|our\b|this\b|that\b|there\b|here\b|now\b|today\b|destination\b|trip\b)[a-zA-Z]{2,}",
    re.IGNORECASE,
)

_ASCII_DISPLAY_OVERRIDES: Dict[str, str] = {
    "uk": "UK",
    "usa": "USA",
    "la": "LA",
    "utc": "UTC",
    "gmt": "GMT",
    "jp": "Japan",
    "tw": "Taiwan",
    "kr": "Korea",
    "hk": "Hong Kong",
    "sg": "Singapore",
    "th": "Thailand",
    "vn": "Vietnam",
}

_TZ_TO_EN_FALLBACK_NAME: Dict[str, str] = {
    "Asia/Tokyo": "Tokyo",
    "Asia/Seoul": "Seoul",
    "Asia/Taipei": "Taipei",
    "Asia/Hong_Kong": "Hong Kong",
    "Asia/Macau": "Macau",
    "Asia/Shanghai": "Shanghai",
    "Asia/Bangkok": "Bangkok",
    "Asia/Singapore": "Singapore",
    "Asia/Ho_Chi_Minh": "Ho Chi Minh City",
    "Asia/Kuala_Lumpur": "Kuala Lumpur",
    "Asia/Manila": "Manila",
    "Asia/Jakarta": "Jakarta",
    "Asia/Makassar": "Bali",
    "Asia/Kolkata": "India",
    "Asia/Dubai": "Dubai",
    "Africa/Cairo": "Cairo",
    "Atlantic/Reykjavik": "Reykjavik",
    "Europe/London": "London",
    "Europe/Dublin": "Dublin",
    "Europe/Lisbon": "Lisbon",
    "Europe/Paris": "Paris",
    "Europe/Berlin": "Berlin",
    "Europe/Rome": "Rome",
    "Europe/Madrid": "Madrid",
    "Europe/Amsterdam": "Amsterdam",
    "Europe/Zurich": "Zurich",
    "Europe/Prague": "Prague",
    "Europe/Vienna": "Vienna",
    "Europe/Budapest": "Budapest",
    "Europe/Athens": "Athens",
    "Europe/Oslo": "Oslo",
    "Europe/Stockholm": "Stockholm",
    "Europe/Copenhagen": "Copenhagen",
    "Europe/Helsinki": "Helsinki",
    "Europe/Istanbul": "Istanbul",
    "America/New_York": "New York",
    "America/Toronto": "Toronto",
    "America/Chicago": "Chicago",
    "America/Los_Angeles": "Los Angeles",
    "America/Vancouver": "Vancouver",
    "Australia/Sydney": "Sydney",
    "Australia/Melbourne": "Melbourne",
    "Australia/Brisbane": "Brisbane",
    "Australia/Perth": "Perth",
    "Pacific/Honolulu": "Hawaii",
    "Pacific/Auckland": "Auckland",
    "UTC": "UTC",
    "GMT": "GMT",
}


def _format_city_display_name(matched_keyword: str, tz_name: str, is_en: bool) -> str:
    kw = matched_keyword.strip()
    if not kw:
        return _TZ_TO_EN_FALLBACK_NAME.get(tz_name, tz_name)
    if all(ord(c) < 128 for c in kw):
        low = kw.lower()
        if low in _ASCII_DISPLAY_OVERRIDES:
            return _ASCII_DISPLAY_OVERRIDES[low]
        if "/" in kw:
            return _TZ_TO_EN_FALLBACK_NAME.get(tz_name, kw.split("/")[-1].replace("_", " "))
        return kw.title()
    if is_en:
        return _TZ_TO_EN_FALLBACK_NAME.get(tz_name, kw)
    return kw


def _validate_iana_timezone(tz_name: Optional[str]) -> Optional[str]:
    if not tz_name or not isinstance(tz_name, str):
        return None
    cleaned = tz_name.strip()
    if not cleaned or len(cleaned) > 64:
        return None
    if cleaned in ("UTC", "GMT") or cleaned in FALLBACK_OFFSETS:
        return cleaned
    try:
        zoneinfo.ZoneInfo(cleaned)
        return cleaned
    except Exception:
        return None


def _extract_explicit_time_locations_with_spans(
    text: str, is_en: bool
) -> Tuple[List[Tuple[str, str]], List[Tuple[int, int]]]:
    """
    O(n) 擷取文字中明確提及的所有已知城市/時區與其字元區間：
    - 長詞優先佔位（防 'los angeles' 與 'la' 重疊）
    - 保留文字出現順序（e.g. '倫敦現在幾點？跟東京差幾小時？' -> [倫敦, 東京]）
    - 依 IANA 時區去重
    """
    raw = text[:500]
    raw_low = raw.lower()
    accepted: List[Tuple[int, int, str, str]] = []  # (start, end, display_name, tz)

    def _overlaps(start: int, end: int) -> bool:
        for s, e, _, _ in accepted:
            if start < e and end > s:
                return True
        return False

    # 1. Explicit IANA / UTC / GMT tokens first
    for m in _EXPLICIT_IANA_RE.finditer(raw):
        token = m.group(0)
        valid_tz = _validate_iana_timezone(token.upper() if token.lower() in ("utc", "gmt") else token)
        if valid_tz and not _overlaps(m.start(), m.end()):
            accepted.append((m.start(), m.end(), _format_city_display_name(token, valid_tz, is_en), valid_tz))

    # 2. Known cities/countries (longest-first greedy span claim; record repeated occurrences so residual masking is exact)
    for kw, tz, pat in _COMPILED_SORTED_TIMEZONE_PATTERNS:
        if pat is not None:
            for m in pat.finditer(raw):
                if not _overlaps(m.start(), m.end()):
                    accepted.append((m.start(), m.end(), _format_city_display_name(kw, tz, is_en), tz))
        else:
            kw_low = kw.lower()
            if not kw_low:
                continue
            search_pos = 0
            while True:
                idx = raw_low.find(kw_low, search_pos)
                if idx == -1:
                    break
                end_idx = idx + len(kw_low)
                if not _overlaps(idx, end_idx):
                    accepted.append((idx, end_idx, _format_city_display_name(kw, tz, is_en), tz))
                    search_pos = end_idx
                else:
                    search_pos = idx + 1

    # Sort by text order and deduplicate by IANA timezone
    accepted.sort(key=lambda item: item[0])
    deduped: List[Tuple[str, str]] = []
    spans: List[Tuple[int, int]] = []
    seen_tzs = set()
    for s, e, display_name, tz in accepted:
        spans.append((s, e))
        if tz not in seen_tzs:
            seen_tzs.add(tz)
            deduped.append((display_name, tz))
    return deduped, spans


def _extract_explicit_time_locations(text: str, is_en: bool) -> List[Tuple[str, str]]:
    deduped, _ = _extract_explicit_time_locations_with_spans(text, is_en=is_en)
    return deduped


def _residual_after_masking_spans(raw_text: str, spans: List[Tuple[int, int]]) -> str:
    """移除已匹配城市區間與通用時間問句詞後，回傳殘留字串（用於偵測伴隨未知城市如 '倫敦跟烏蘭巴托'）。"""
    if not spans:
        masked = raw_text
    else:
        pieces: List[str] = []
        cursor = 0
        for s, e in sorted(spans):
            if s > cursor:
                pieces.append(raw_text[cursor:s])
            pieces.append(" ")
            cursor = max(cursor, e)
        if cursor < len(raw_text):
            pieces.append(raw_text[cursor:])
        masked = "".join(pieces)
    return _IMPLICIT_CUE_ONLY_STRIP_RE.sub("", masked)


_IMPLICIT_CONJUNCTION_RE = re.compile(
    r"\b(?:and|or|also|plus|then)\b|"
    r"順便|順道|還有|另外|以及|同時|並且|而且|然後|再幫我|再查|再看|再問|也幫我|也查|也問|也看|還想|"
    r"幫我查|幫我看|幫我|查一下|看一下|查詢|想知道|告訴我|(?<!請)問一下|[?？,，、。!！;；…]\s{0,4}請問(?:一下)?",
    re.IGNORECASE,
)
_IMPLICIT_TRAILING_ELLIPSIS_RE = re.compile(r"(?:\.{2,}|…)\s*$")
_IMPLICIT_URL_CHAR = r"[A-Za-z0-9_\-/@+=&%#$*]"
_IMPLICIT_URL_PATH_SEG = (
    rf"(?:{_IMPLICIT_URL_CHAR}|[.:](?={_IMPLICIT_URL_CHAR})|!(?=\d)|"
    rf",(?=-?\d)|(?<=/)~(?=[A-Za-z0-9_\-]))+"
)
_IMPLICIT_URL_QUERY_SEG = (
    rf"(?:{_IMPLICIT_URL_CHAR}|[.:](?={_IMPLICIT_URL_CHAR})|!(?=\d)|"
    rf",(?=-?\d)|[;?](?=[A-Za-z0-9_\-.]{{1,32}}=)){{1,256}}"
)
_IMPLICIT_URL_NORM_RE = re.compile(
    rf"(?:https?://|\bwww\.){_IMPLICIT_URL_PATH_SEG}(?:\?{_IMPLICIT_URL_QUERY_SEG})?",
    re.IGNORECASE,
)
_IMPLICIT_CLAUSE_AFTER_SPLIT_RE = re.compile(
    r"[?？,，、。!！;；：&＆|｜／\\·•—–…~～()（）\[\]【】「」『』\"“”‘’<>《》〈〉〔〕{}\t\r\n]|"
    r"(?<![a-zA-Z])'|'(?!(?:s|t|re|ve|ll|d|m)\b)|:(?!//url\b)|(?<!https:)(?<!https:/)/+|\.{2,}|(?<!\d)\.|\.(?!\d)|"
    r"(?:\s{1,4}-(?!\d)|-\s{1,4})|\b(?:and|or|also|plus|then)\b|"
    r"順便|順道|還有|另外|以及|同時|並且|而且|然後|再幫我|再查|再看|再問|也幫我|也查|也問|也看|還想|"
    r"幫我查|幫我看|幫我|查一下|看一下|查詢|想知道|告訴我|請問(?:一下)?|問一下",
    re.IGNORECASE,
)
_IMPLICIT_TRAILING_CLAUSE_SPLIT_RE = re.compile(
    r"[?？,，、。!！;；：&＆|｜／\\·•—–…~～()（）\[\]【】「」『』\"“”‘’<>《》〈〉〔〕{}\t\r\n]+|"
    r"(?<![a-zA-Z])'|'(?!(?:s|t|re|ve|ll|d|m)\b)|:(?!//url\b)|(?<!https:)(?<!https:/)/+|\.{2,}|(?<!\d)\.|\.(?!\d)|"
    r"(?:\s{1,4}-(?!\d)|-\s{1,4})|\b(?:and|or|also|plus|then)\b|"
    r"順便|順道|還有|另外|以及|同時|並且|而且|然後|再幫我|再查|再看|再問|也幫我|也查|也問|也看|還想|"
    r"幫我查|幫我看|幫我|查一下|看一下|查詢|想知道|告訴我|請問(?:一下)?|問一下",
    re.IGNORECASE,
)


def _has_dangling_trailing_conjunction(trailing_for_split: str) -> bool:
    """
    偵測時間問句尾端懸空連接詞、未完省略號或裸中文請求尾（如「現在幾點了？順便」「東京現在幾點...」「東京現在幾點？查一下」），
    同時保留「between here and there」「between Tokyo and Taipei」等含隱式地點詞或顯式城市之合法對照問句，
    以及已具合法次要意圖（如 URL 連結結尾帶省略號）之複合問句。
    """
    if (
        _IMPLICIT_TRAILING_ELLIPSIS_RE.search(trailing_for_split)
        and not _SECONDARY_INTENT_RE.search(trailing_for_split)
    ):
        return True
    conj_matches = list(_IMPLICIT_CONJUNCTION_RE.finditer(trailing_for_split))
    if not conj_matches:
        return False
    last_conj = conj_matches[-1]
    after_last_conj = trailing_for_split[last_conj.end():]
    if _IMPLICIT_CUE_ONLY_STRIP_RE.sub("", after_last_conj):
        return False
    last_conj_tok = last_conj.group(0).strip().lower()
    if last_conj_tok in ("and", "以及") and _IMPLICIT_DEST_OR_DIFF_CUE_RE.search(after_last_conj):
        if len(conj_matches) >= 2:
            gap_before_last = trailing_for_split[conj_matches[-2].end():last_conj.start()]
            if not _IMPLICIT_CUE_ONLY_STRIP_RE.sub("", gap_before_last):
                return True
        return False
    return True


def _is_implicit_time_phrasing(raw_text: str) -> bool:
    """
    判定零顯式城市時是否屬於純隱式指代（「現在幾點」「當地幾點」「那邊幾點」「what time is it there/now」）。
    若含未知顯式地名（如「烏蘭巴托現在幾點」「What time is it in Timbuktu?」），必回 False 避免錯退回 trip_dest。
    """
    raw_for_loc = _IMPLICIT_URL_NORM_RE.sub("https://url", raw_text)
    if _ENGLISH_IN_UNKNOWN_LOC_RE.search(raw_for_loc):
        return False
    # 檢查首個時間疑問詞之前，或是整句扣除次要子句後，是否殘留未知地點名詞
    m = _WORLD_TIME_INTENT_RE.search(raw_text)
    if not m:
        return False
    clause_before = raw_text[:m.start()]
    cleaned_before = _IMPLICIT_CUE_ONLY_STRIP_RE.sub("", clause_before)
    if cleaned_before:
        return False
    # 若為英文/混合句，檢查疑問詞之後第一個子句是否殘留未知地名（以標點或連接詞切斷；URL 先正規化避免切碎路徑）
    trailing = raw_text[m.end():]
    trailing_for_split = _IMPLICIT_URL_NORM_RE.sub("https://url", trailing)
    clause_after = _IMPLICIT_CLAUSE_AFTER_SPLIT_RE.split(trailing_for_split, maxsplit=1)[0]
    cleaned_after = _IMPLICIT_CUE_ONLY_STRIP_RE.sub("", clause_after)
    if cleaned_after:
        return False
    # 攔截懸空連接詞（如「現在幾點了？順便」「What time is it there? And」「現在幾點？順便查一下」），
    # 同時保留「between here and there」等含隱式地點詞的合法對照問句
    if _has_dangling_trailing_conjunction(trailing_for_split):
        return False
    # 逐子句檢查疑問詞之後的尾隨內容：切分句末標點、逗號/頓號/括號/引號/斜線/冒號與並列連接詞，
    # 防止「現在幾點？"烏蘭巴托" 天氣」「現在幾點？烏蘭巴托/天氣」藉次要意圖繞過未知城市檢查
    trailing_clauses = [c.strip() for c in _IMPLICIT_TRAILING_CLAUSE_SPLIT_RE.split(trailing_for_split) if c.strip()]
    for clause in trailing_clauses:
        cleaned_clause = _IMPLICIT_CUE_ONLY_STRIP_RE.sub("", clause)
        if cleaned_clause and not _SECONDARY_INTENT_RE.search(clause):
            return False
    return True


def _format_diff_desc(diff_hours: float, is_en: bool) -> str:
    if abs(diff_hours) < 1e-6:
        return "0 hours (same timezone)" if is_en else "0 小時（同時區）"
    sign = "+" if diff_hours > 0 else "-"
    abs_h = abs(diff_hours)
    if is_en:
        rel = "ahead" if diff_hours > 0 else "behind"
        return f"{sign}{abs_h:g} hours ({abs_h:g}h {rel})"
    rel = "快" if diff_hours > 0 else "慢"
    return f"{sign}{abs_h:g} 小時（{rel} {abs_h:g} 小時）"


def resolve_world_time_context(
    clean_user_text: Optional[str],
    trip_dest: Optional[str] = None,
    locale: str = "zh",
    client_timezone: Optional[str] = None,
) -> Dict[str, Any]:
    """
    O(n) 純函式世界時間上下文解算器（0ms、零外部 I/O）：
    - 嚴格截斷 [:500] 並排除營業時間／班次／入住退房問句
    - 嚴禁匹配裸「時間」
    - 支援雙城／多城 DST 精確時差、單城與有效 client_timezone 時差、純隱式指代回退 trip_dest
    - 未知顯式城市（如「烏蘭巴托現在幾點」）回 matched=False，絕不誤退 trip_dest 或 UTC
    """
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")
    empty_res: Dict[str, Any] = {
        "matched": False,
        "is_pure_time_query": False,
        "display_name": "",
        "cities": [],
        "context_block": "",
        "thought_message": "",
    }
    if not clean_user_text or not isinstance(clean_user_text, str):
        return empty_res

    raw_text = clean_user_text.strip()[:500]
    if not raw_text:
        return empty_res

    if _SCHEDULE_OR_HOURS_EXCLUDE_RE.search(raw_text):
        return empty_res

    time_intent_match = _WORLD_TIME_INTENT_RE.search(raw_text)
    if not time_intent_match:
        return empty_res

    resolved_locs, matched_spans = _extract_explicit_time_locations_with_spans(raw_text, is_en=is_en)
    has_unresolved_companion_city = False
    if not resolved_locs:
        # 零顯式城市：僅限純隱式指代才回退 trip_dest
        if not _is_implicit_time_phrasing(raw_text):
            return empty_res
        if trip_dest and isinstance(trip_dest, str) and trip_dest.strip():
            trip_matches = _extract_explicit_time_locations(trip_dest.strip()[:120], is_en=is_en)
            if trip_matches:
                resolved_locs = [trip_matches[0]]
        if not resolved_locs:
            return empty_res
    else:
        residual = _residual_after_masking_spans(raw_text, matched_spans)
        has_cmp = bool(_COMPARISON_CONNECTOR_RE.search(raw_text))
        if residual:
            # 句中殘留未識別地名、地標或非純時間語句（例如「倫敦、烏蘭巴托現在幾點？」「東京迪士尼現在幾點閉園？」）：
            # 保留已知城市時間注入，但不短路聯網搜尋，讓模型仍可查詢未知城市或地標資訊
            has_unresolved_companion_city = True
        elif (
            len(resolved_locs) == 1
            and has_cmp
            and not residual
            and _IMPLICIT_DEST_OR_DIFF_CUE_RE.search(raw_text)
            and trip_dest
            and isinstance(trip_dest, str)
            and trip_dest.strip()
        ):
            # 單一比較城市 + 隱式目的地指代/時差（如東京行程問「現在幾點？跟台灣差幾小時？」）：
            # 將行程目的地置前組成雙城時差，避免只回台灣時間漏掉目的地
            trip_matches = _extract_explicit_time_locations(trip_dest.strip()[:120], is_en=is_en)
            if trip_matches and trip_matches[0][1] != resolved_locs[0][1]:
                resolved_locs = [trip_matches[0], resolved_locs[0]]

    # Limit to top 4 distinct zones to keep context concise
    resolved_locs = resolved_locs[:4]

    now_utc = datetime.now(dt_timezone.utc)
    weekday_names = (
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        if is_en
        else ["週一", "週二", "週三", "週四", "週五", "週六", "週日"]
    )

    city_entries: List[Dict[str, Any]] = []
    for disp_name, tz_name in resolved_locs:
        tz_obj = safe_get_zoneinfo(tz_name, fallback="UTC")
        dt_local = now_utc.astimezone(tz_obj)
        off_sec = dt_local.utcoffset().total_seconds() if dt_local.utcoffset() else 0.0
        off_hrs = off_sec / 3600.0
        off_str = f"UTC{'+' if off_hrs >= 0 else ''}{off_hrs:g}"
        wday = weekday_names[dt_local.weekday()]
        city_entries.append({
            "display_name": disp_name,
            "timezone": str(tz_obj),
            "date": dt_local.strftime("%Y-%m-%d"),
            "time": dt_local.strftime("%H:%M"),
            "local_time": dt_local.strftime("%Y-%m-%d %H:%M"),
            "weekday": wday,
            "utc_offset": off_str,
            "offset_hours": off_hrs,
        })

    display_joined = (" & " if is_en else " 與 ").join(c["display_name"] for c in city_entries[:2])
    if len(city_entries) > 2:
        display_joined = (", " if is_en else "、").join(c["display_name"] for c in city_entries)

    thought_msg = (
        f"Checking local time and timezone for {display_joined}..."
        if is_en
        else f"正在查詢 {display_joined} 當前時間與時區..."
    )

    lines: List[str] = ["[CURRENT TIME]"]
    for c in city_entries:
        if is_en:
            lines.append(
                f"- {c['display_name']} ({c['timezone']}): {c['local_time']} ({c['weekday']}, {c['utc_offset']})"
            )
        else:
            lines.append(
                f"- {c['display_name']}（{c['timezone']}）：{c['local_time']}（{c['weekday']}，{c['utc_offset']}）"
            )

    if len(city_entries) >= 2:
        c0, c1 = city_entries[0], city_entries[1]
        diff_1_vs_0 = c1["offset_hours"] - c0["offset_hours"]
        if is_en:
            lines.append(
                f"- Time Difference ({c1['display_name']} vs {c0['display_name']}): {_format_diff_desc(diff_1_vs_0, True)}"
            )
        else:
            lines.append(
                f"- 時差（{c1['display_name']} 相較 {c0['display_name']}）：{_format_diff_desc(diff_1_vs_0, False)}"
            )
    else:
        valid_client_tz = _validate_iana_timezone(client_timezone)
        if valid_client_tz:
            client_tz_obj = safe_get_zoneinfo(valid_client_tz, fallback="UTC")
            c0 = city_entries[0]
            if str(client_tz_obj) != c0["timezone"]:
                dt_client = now_utc.astimezone(client_tz_obj)
                client_off_hrs = (dt_client.utcoffset().total_seconds() / 3600.0) if dt_client.utcoffset() else 0.0
                client_off_str = f"UTC{'+' if client_off_hrs >= 0 else ''}{client_off_hrs:g}"
                diff_vs_client = c0["offset_hours"] - client_off_hrs
                if is_en:
                    lines.append(
                        f"- User Local Time ({client_tz_obj}): {dt_client.strftime('%Y-%m-%d %H:%M')} ({weekday_names[dt_client.weekday()]}, {client_off_str})"
                    )
                    lines.append(
                        f"- Time Difference ({c0['display_name']} vs User): {_format_diff_desc(diff_vs_client, True)}"
                    )
                else:
                    lines.append(
                        f"- 使用者當地時間（{client_tz_obj}）：{dt_client.strftime('%Y-%m-%d %H:%M')}（{weekday_names[dt_client.weekday()]}，{client_off_str}）"
                    )
                    lines.append(
                        f"- 時差（{c0['display_name']} 相較使用者當地）：{_format_diff_desc(diff_vs_client, False)}"
                    )

    if is_en:
        lines.append("Answer using the exact verified local time and DST-adjusted offset above.")
    else:
        lines.append("請直接依據上方已精確換算（含夏令時間 DST）之即時當地時間與時差回答。")
    lines.append("[/CURRENT TIME]")

    trailing_for_conj = _IMPLICIT_URL_NORM_RE.sub("https://url", raw_text[time_intent_match.end():])
    has_dangling_conj = _has_dangling_trailing_conjunction(trailing_for_conj)
    is_pure = (
        (not has_unresolved_companion_city)
        and (not has_dangling_conj)
        and (not bool(_SECONDARY_INTENT_RE.search(raw_text)))
    )

    return {
        "matched": True,
        "is_pure_time_query": is_pure,
        "display_name": display_joined,
        "cities": city_entries,
        "context_block": "\n".join(lines),
        "thought_message": thought_msg,
    }
