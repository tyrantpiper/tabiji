# -*- coding: utf-8 -*-
"""
Open-Meteo Backend Weather Service (C2)
---------------------------------------
提供零費用、具 SSRF 白名單與 30 分鐘有界 LRU 快取之全球即時／預報／同期氣候查詢服務，
支援聊天室跨城市、跨日期與無前端快取時之 2.5s 快速補全與純天氣問句免聯網搜尋短路。
"""

import asyncio
from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone as dt_timezone
import json
import math
import re
import time
from typing import Any, Dict, List, Optional, Tuple, Union
import zoneinfo

import httpx

from services.geocode_service import GLOBAL_CITY_ANCHORS
from services.temporal_service import (
    DESTINATION_TIMEZONE_MAP,
    FALLBACK_OFFSETS,
    safe_get_zoneinfo,
)
from utils.url_safety import create_safe_client

# ==============================================================================
# 🔒 SSRF Hardcoded Allowlist Literal Endpoints & Safety Bounds
# ==============================================================================
_OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
_OPEN_METEO_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"

_WEATHER_HTTP_TIMEOUT = httpx.Timeout(2.5, connect=1.5)
_MAX_WEATHER_RESPONSE_BYTES = 262144  # 256 KB hard response cap
_WEATHER_CACHE_MAX_SIZE = 256
_WEATHER_CACHE_TTL_SEC = 30 * 60.0  # 30 minutes
_WEATHER_SCAN_MAX_LEN = 500

# ==============================================================================
# 🧠 Event-Loop Bound Singleton Client & Bounded 30m LRU Cache
# ==============================================================================
_weather_client: Optional[httpx.AsyncClient] = None
_weather_client_loop: Optional[asyncio.AbstractEventLoop] = None
_WEATHER_CACHE: "OrderedDict[str, Tuple[float, Dict[str, Any]]]" = OrderedDict()


def get_weather_client() -> httpx.AsyncClient:
    """Return an event-loop-bound safe httpx.AsyncClient with redirect disabled."""
    global _weather_client, _weather_client_loop
    try:
        current_loop = asyncio.get_running_loop()
    except RuntimeError:
        current_loop = None

    is_loop_closed_fn = getattr(_weather_client_loop, "is_closed", None)
    loop_closed = bool(callable(is_loop_closed_fn) and is_loop_closed_fn())
    if (
        _weather_client is None
        or _weather_client.is_closed
        or loop_closed
        or (_weather_client_loop is not None and current_loop is not None and _weather_client_loop is not current_loop)
    ):
        _weather_client = create_safe_client(
            timeout=_WEATHER_HTTP_TIMEOUT,
            follow_redirects=False,
        )
        _weather_client_loop = current_loop
    elif _weather_client_loop is None and current_loop is not None:
        _weather_client_loop = current_loop
    return _weather_client


async def close_weather_client() -> None:
    """Gracefully close singleton httpx.AsyncClient during FastAPI shutdown."""
    global _weather_client, _weather_client_loop
    client = _weather_client
    _weather_client = None
    _weather_client_loop = None
    if client is not None and not client.is_closed:
        try:
            await client.aclose()
        except Exception:
            pass


def __reset_weather_service_for_testing() -> None:
    """Module singleton test reset hook (clears LRU cache and detaches loop-bound client)."""
    global _weather_client, _weather_client_loop
    _WEATHER_CACHE.clear()
    _weather_client = None
    _weather_client_loop = None


def is_valid_weather_coord(lat: Any, lng: Any) -> bool:
    """
    Validate geographic coordinates:
    - Rejects bool, NaN, Inf, out-of-range lat/lng, and Null Island (0, 0).
    - Preserves valid zero-meridian (Greenwich lng=0) and equator (Quito lat=0).
    """
    if isinstance(lat, bool) or isinstance(lng, bool):
        return False
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError, OverflowError):
        return False
    if not (math.isfinite(lat_f) and math.isfinite(lng_f)):
        return False
    if lat_f < -90.0 or lat_f > 90.0 or lng_f < -180.0 or lng_f > 180.0:
        return False
    if abs(lat_f) < 1e-5 and abs(lng_f) < 1e-5:
        return False
    return True


def _cache_get(key: str) -> Optional[Dict[str, Any]]:
    entry = _WEATHER_CACHE.get(key)
    if entry is None:
        return None
    expires_at, payload = entry
    if time.monotonic() >= expires_at:
        _WEATHER_CACHE.pop(key, None)
        return None
    _WEATHER_CACHE.move_to_end(key)
    return dict(payload)


def _cache_set(key: str, payload: Dict[str, Any]) -> None:
    _WEATHER_CACHE[key] = (time.monotonic() + _WEATHER_CACHE_TTL_SEC, dict(payload))
    _WEATHER_CACHE.move_to_end(key)
    while len(_WEATHER_CACHE) > _WEATHER_CACHE_MAX_SIZE:
        _WEATHER_CACHE.popitem(last=False)


# ==============================================================================
# 🌍 Read-Only Augmented City Anchor Table (Never Mutates GLOBAL_CITY_ANCHORS)
# ==============================================================================
_EXTRA_WEATHER_CITIES: Dict[str, Dict[str, Any]] = {
    "澳門": {"lat": 22.1987, "lng": 113.5439, "tz": "Asia/Macau", "en": "Macau"},
    "macau": {"lat": 22.1987, "lng": 113.5439, "tz": "Asia/Macau", "en": "Macau"},
    "macao": {"lat": 22.1987, "lng": 113.5439, "tz": "Asia/Macau", "en": "Macau"},
    "峇里島": {"lat": -8.4095, "lng": 115.1889, "tz": "Asia/Makassar", "en": "Bali"},
    "巴里島": {"lat": -8.4095, "lng": 115.1889, "tz": "Asia/Makassar", "en": "Bali"},
    "bali": {"lat": -8.4095, "lng": 115.1889, "tz": "Asia/Makassar", "en": "Bali"},
    "普吉島": {"lat": 7.8804, "lng": 98.3923, "tz": "Asia/Bangkok", "en": "Phuket"},
    "普吉": {"lat": 7.8804, "lng": 98.3923, "tz": "Asia/Bangkok", "en": "Phuket"},
    "phuket": {"lat": 7.8804, "lng": 98.3923, "tz": "Asia/Bangkok", "en": "Phuket"},
    "河內": {"lat": 21.0285, "lng": 105.8542, "tz": "Asia/Ho_Chi_Minh", "en": "Hanoi"},
    "hanoi": {"lat": 21.0285, "lng": 105.8542, "tz": "Asia/Ho_Chi_Minh", "en": "Hanoi"},
    "胡志明": {"lat": 10.8231, "lng": 106.6297, "tz": "Asia/Ho_Chi_Minh", "en": "Ho Chi Minh City"},
    "ho chi minh": {"lat": 10.8231, "lng": 106.6297, "tz": "Asia/Ho_Chi_Minh", "en": "Ho Chi Minh City"},
    "峴港": {"lat": 16.0544, "lng": 108.2022, "tz": "Asia/Ho_Chi_Minh", "en": "Da Nang"},
    "da nang": {"lat": 16.0544, "lng": 108.2022, "tz": "Asia/Ho_Chi_Minh", "en": "Da Nang"},
    "吉隆坡": {"lat": 3.1390, "lng": 101.6869, "tz": "Asia/Kuala_Lumpur", "en": "Kuala Lumpur"},
    "kuala lumpur": {"lat": 3.1390, "lng": 101.6869, "tz": "Asia/Kuala_Lumpur", "en": "Kuala Lumpur"},
    "馬尼拉": {"lat": 14.5995, "lng": 120.9842, "tz": "Asia/Manila", "en": "Manila"},
    "manila": {"lat": 14.5995, "lng": 120.9842, "tz": "Asia/Manila", "en": "Manila"},
    "夏威夷": {"lat": 21.3069, "lng": -157.8583, "tz": "Pacific/Honolulu", "en": "Hawaii"},
    "hawaii": {"lat": 21.3069, "lng": -157.8583, "tz": "Pacific/Honolulu", "en": "Hawaii"},
    "檀香山": {"lat": 21.3069, "lng": -157.8583, "tz": "Pacific/Honolulu", "en": "Honolulu"},
    "honolulu": {"lat": 21.3069, "lng": -157.8583, "tz": "Pacific/Honolulu", "en": "Honolulu"},
    "拉斯維加斯": {"lat": 36.1699, "lng": -115.1398, "tz": "America/Los_Angeles", "en": "Las Vegas"},
    "las vegas": {"lat": 36.1699, "lng": -115.1398, "tz": "America/Los_Angeles", "en": "Las Vegas"},
    "蒙特婁": {"lat": 45.5017, "lng": -73.5673, "tz": "America/Toronto", "en": "Montreal"},
    "montreal": {"lat": 45.5017, "lng": -73.5673, "tz": "America/Toronto", "en": "Montreal"},
    "布里斯本": {"lat": -27.4698, "lng": 153.0251, "tz": "Australia/Brisbane", "en": "Brisbane"},
    "brisbane": {"lat": -27.4698, "lng": 153.0251, "tz": "Australia/Brisbane", "en": "Brisbane"},
    "伯斯": {"lat": -31.9505, "lng": 115.8605, "tz": "Australia/Perth", "en": "Perth"},
    "perth": {"lat": -31.9505, "lng": 115.8605, "tz": "Australia/Perth", "en": "Perth"},
    "開羅": {"lat": 30.0444, "lng": 31.2357, "tz": "Africa/Cairo", "en": "Cairo"},
    "cairo": {"lat": 30.0444, "lng": 31.2357, "tz": "Africa/Cairo", "en": "Cairo"},
    "上海": {"lat": 31.2304, "lng": 121.4737, "tz": "Asia/Shanghai", "en": "Shanghai"},
    "shanghai": {"lat": 31.2304, "lng": 121.4737, "tz": "Asia/Shanghai", "en": "Shanghai"},
    "北京": {"lat": 39.9042, "lng": 116.4074, "tz": "Asia/Shanghai", "en": "Beijing"},
    "beijing": {"lat": 39.9042, "lng": 116.4074, "tz": "Asia/Shanghai", "en": "Beijing"},
    "深圳": {"lat": 22.5431, "lng": 114.0579, "tz": "Asia/Shanghai", "en": "Shenzhen"},
    "shenzhen": {"lat": 22.5431, "lng": 114.0579, "tz": "Asia/Shanghai", "en": "Shenzhen"},
    "杜拜": {"lat": 25.2048, "lng": 55.2708, "tz": "Asia/Dubai", "en": "Dubai"},
    "dubai": {"lat": 25.2048, "lng": 55.2708, "tz": "Asia/Dubai", "en": "Dubai"},
    "雷克雅維克": {"lat": 64.1466, "lng": -21.9426, "tz": "Atlantic/Reykjavik", "en": "Reykjavik"},
    "reykjavik": {"lat": 64.1466, "lng": -21.9426, "tz": "Atlantic/Reykjavik", "en": "Reykjavik"},
    "冰島": {"lat": 64.1466, "lng": -21.9426, "tz": "Atlantic/Reykjavik", "en": "Iceland"},
    "iceland": {"lat": 64.1466, "lng": -21.9426, "tz": "Atlantic/Reykjavik", "en": "Iceland"},
    "愛丁堡": {"lat": 55.9533, "lng": -3.1883, "tz": "Europe/London", "en": "Edinburgh"},
    "edinburgh": {"lat": 55.9533, "lng": -3.1883, "tz": "Europe/London", "en": "Edinburgh"},
    "都柏林": {"lat": 53.3498, "lng": -6.2603, "tz": "Europe/Dublin", "en": "Dublin"},
    "dublin": {"lat": 53.3498, "lng": -6.2603, "tz": "Europe/Dublin", "en": "Dublin"},
    "里斯本": {"lat": 38.7223, "lng": -9.1393, "tz": "Europe/Lisbon", "en": "Lisbon"},
    "lisbon": {"lat": 38.7223, "lng": -9.1393, "tz": "Europe/Lisbon", "en": "Lisbon"},
    "布拉格": {"lat": 50.0755, "lng": 14.4378, "tz": "Europe/Prague", "en": "Prague"},
    "prague": {"lat": 50.0755, "lng": 14.4378, "tz": "Europe/Prague", "en": "Prague"},
    "維也納": {"lat": 48.2082, "lng": 16.3738, "tz": "Europe/Vienna", "en": "Vienna"},
    "vienna": {"lat": 48.2082, "lng": 16.3738, "tz": "Europe/Vienna", "en": "Vienna"},
    "布達佩斯": {"lat": 47.4979, "lng": 19.0402, "tz": "Europe/Budapest", "en": "Budapest"},
    "budapest": {"lat": 47.4979, "lng": 19.0402, "tz": "Europe/Budapest", "en": "Budapest"},
    "雅典": {"lat": 37.9838, "lng": 23.7275, "tz": "Europe/Athens", "en": "Athens"},
    "athens": {"lat": 37.9838, "lng": 23.7275, "tz": "Europe/Athens", "en": "Athens"},
    "伊斯坦堡": {"lat": 41.0082, "lng": 28.9784, "tz": "Europe/Istanbul", "en": "Istanbul"},
    "istanbul": {"lat": 41.0082, "lng": 28.9784, "tz": "Europe/Istanbul", "en": "Istanbul"},
    "溫哥華": {"lat": 49.2827, "lng": -123.1207, "tz": "America/Vancouver", "en": "Vancouver"},
    "vancouver": {"lat": 49.2827, "lng": -123.1207, "tz": "America/Vancouver", "en": "Vancouver"},
    "多倫多": {"lat": 43.6532, "lng": -79.3832, "tz": "America/Toronto", "en": "Toronto"},
    "toronto": {"lat": 43.6532, "lng": -79.3832, "tz": "America/Toronto", "en": "Toronto"},
    "芝加哥": {"lat": 41.8781, "lng": -87.6298, "tz": "America/Chicago", "en": "Chicago"},
    "chicago": {"lat": 41.8781, "lng": -87.6298, "tz": "America/Chicago", "en": "Chicago"},
    "波士頓": {"lat": 42.3601, "lng": -71.0589, "tz": "America/New_York", "en": "Boston"},
    "boston": {"lat": 42.3601, "lng": -71.0589, "tz": "America/New_York", "en": "Boston"},
    "新德里": {"lat": 28.6139, "lng": 77.2090, "tz": "Asia/Kolkata", "en": "New Delhi"},
    "new delhi": {"lat": 28.6139, "lng": 77.2090, "tz": "Asia/Kolkata", "en": "New Delhi"},
    "孟買": {"lat": 19.0760, "lng": 72.8777, "tz": "Asia/Kolkata", "en": "Mumbai"},
    "mumbai": {"lat": 19.0760, "lng": 72.8777, "tz": "Asia/Kolkata", "en": "Mumbai"},
    "格林威治": {"lat": 51.4769, "lng": 0.0, "tz": "Europe/London", "en": "Greenwich"},
    "greenwich": {"lat": 51.4769, "lng": 0.0, "tz": "Europe/London", "en": "Greenwich"},
    "基多": {"lat": 0.0, "lng": -78.4678, "tz": "America/Guayaquil", "en": "Quito"},
    "quito": {"lat": 0.0, "lng": -78.4678, "tz": "America/Guayaquil", "en": "Quito"},
}


def _build_weather_city_registry() -> List[Tuple[str, Dict[str, Any], Optional[re.Pattern]]]:
    merged: Dict[str, Dict[str, Any]] = {}
    for k, v in GLOBAL_CITY_ANCHORS.items():
        if not isinstance(k, str) or not isinstance(v, dict):
            continue
        if not is_valid_weather_coord(v.get("lat"), v.get("lng")):
            continue
        # Exclude 1-2 char ASCII codes that could collide with English words
        if all(ord(c) < 128 for c in k) and len(k.strip()) <= 2:
            continue
        entry = {
            "lat": float(v["lat"]),
            "lng": float(v["lng"]),
            "en": v.get("en") or (k.title() if all(ord(c) < 128 for c in k) else k),
            "tz": DESTINATION_TIMEZONE_MAP.get(k) or DESTINATION_TIMEZONE_MAP.get(k.lower()),
        }
        merged[k] = entry

    for k, v in _EXTRA_WEATHER_CITIES.items():
        if k not in merged:
            merged[k] = dict(v)
        else:
            if not merged[k].get("tz") and v.get("tz"):
                merged[k]["tz"] = v["tz"]
            if (not merged[k].get("en") or merged[k]["en"] == k) and v.get("en"):
                merged[k]["en"] = v["en"]

    sorted_items = sorted(merged.items(), key=lambda kv: len(kv[0]), reverse=True)
    compiled: List[Tuple[str, Dict[str, Any], Optional[re.Pattern]]] = []
    for key, meta in sorted_items:
        if all(ord(c) < 128 for c in key):
            pat = re.compile(r"(?<![A-Za-z])" + re.escape(key) + r"(?![A-Za-z])", re.IGNORECASE)
            compiled.append((key, meta, pat))
        else:
            compiled.append((key, meta, None))
    return compiled


_COMPILED_WEATHER_CITIES = _build_weather_city_registry()


def _normalize_weather_cjk(text: str) -> str:
    """Normalize Traditional CJK variant '臺' -> '台' for city anchor parity with geocode_service."""
    return text.replace("臺", "台")


def _extract_explicit_weather_cities_with_spans(
    text: Optional[str], locale: str = "zh", limit: int = 2
) -> Tuple[List[Dict[str, Any]], List[Tuple[int, int]]]:
    """O(n) extract up to `limit` distinct (>25km apart) explicit cities plus all matched character spans in normalized text."""
    if not text or not isinstance(text, str):
        return [], []
    raw = _normalize_weather_cjk(text.strip()[:_WEATHER_SCAN_MAX_LEN])
    if not raw:
        return [], []
    raw_low = raw.lower()
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")
    accepted: List[Tuple[int, int, Dict[str, Any]]] = []

    def _overlaps(start: int, end: int) -> bool:
        for s, e, _ in accepted:
            if start < e and end > s:
                return True
        return False

    for key, meta, pat in _COMPILED_WEATHER_CITIES:
        display_name = meta.get("en") if is_en else key
        if not is_en and all(ord(c) < 128 for c in key):
            display_name = meta.get("en") or key.title()
        city_payload = {
            "name": str(display_name or key),
            "lat": float(meta["lat"]),
            "lng": float(meta["lng"]),
            "timezone": meta.get("tz"),
        }
        if pat is not None:
            for m in pat.finditer(raw):
                if not _overlaps(m.start(), m.end()):
                    accepted.append((m.start(), m.end(), dict(city_payload)))
        else:
            key_low = key.lower()
            if not key_low:
                continue
            search_pos = 0
            while True:
                idx = raw_low.find(key_low, search_pos)
                if idx == -1:
                    break
                end_idx = idx + len(key_low)
                if not _overlaps(idx, end_idx):
                    accepted.append((idx, end_idx, dict(city_payload)))
                    search_pos = end_idx
                else:
                    search_pos = idx + 1

    accepted.sort(key=lambda item: item[0])
    spans: List[Tuple[int, int]] = [(s, e) for s, e, _ in accepted]
    distinct: List[Dict[str, Any]] = []
    for _, _, city_obj in accepted:
        if all(_approx_km(city_obj["lat"], city_obj["lng"], prev["lat"], prev["lng"]) > 25.0 for prev in distinct):
            distinct.append(city_obj)
            if len(distinct) >= limit:
                break
    return distinct, spans


def _extract_explicit_weather_cities(text: Optional[str], locale: str = "zh", limit: int = 2) -> List[Dict[str, Any]]:
    """O(n) extract up to `limit` distinct (>25km apart) explicit cities in text order."""
    distinct, _ = _extract_explicit_weather_cities_with_spans(text, locale=locale, limit=limit)
    return distinct


def resolve_city_weather_anchor(text: Optional[str], locale: str = "zh") -> Optional[Dict[str, Any]]:
    """O(n) city -> (name, lat, lng, tz) resolver from augmented read-only anchor registry."""
    cities = _extract_explicit_weather_cities(text, locale=locale, limit=1)
    return cities[0] if cities else None


# ==============================================================================
# 🌦️ WMO Code Descriptions (zh / en)
# ==============================================================================
_WMO_ZH: Dict[int, str] = {
    0: "晴朗", 1: "大致晴朗", 2: "局部多雲", 3: "陰天",
    45: "有霧", 48: "濃霧",
    51: "毛毛雨", 53: "小雨", 55: "陣毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨",
    66: "凍雨", 67: "強凍雨",
    71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
    80: "短暫陣雨", 81: "陣雨", 82: "強陣雨",
    85: "短暫陣雪", 86: "強陣雪",
    95: "雷雨", 96: "雷雨伴冰雹", 99: "強雷雨伴冰雹",
}

_WMO_EN: Dict[int, str] = {
    0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Depositing rime fog",
    51: "Light drizzle", 53: "Moderate drizzle", 55: "Dense drizzle",
    61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
    66: "Light freezing rain", 67: "Heavy freezing rain",
    71: "Slight snow", 73: "Moderate snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Slight rain showers", 81: "Moderate rain showers", 82: "Violent rain showers",
    85: "Slight snow showers", 86: "Heavy snow showers",
    95: "Thunderstorm", 96: "Thunderstorm with slight hail", 99: "Thunderstorm with heavy hail",
}


def describe_wmo_code(code: Any, locale: str = "zh") -> str:
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")
    if isinstance(code, bool):
        return "Unknown" if is_en else "多變"
    try:
        c = int(round(float(code)))
    except (TypeError, ValueError, OverflowError):
        return "Unknown" if is_en else "多變"
    table = _WMO_EN if is_en else _WMO_ZH
    return table.get(c, "Partly cloudy" if is_en else "局部多雲")


# ==============================================================================
# 🔎 O(n) Weather Query Detection & Date/City Extraction
# ==============================================================================
_WEATHER_INTENT_RE = re.compile(
    r"(?:天氣|氣溫|溫度|幾度|會不會下雨|會下雨嗎|降雨|下雨嗎|下雪嗎|晴天|陰天|颱風|"
    r"冷不冷|冷嗎|熱不熱|熱嗎|穿什麼|怎麼穿|穿衣|穿搭|帶傘|雨傘|紫外線|濕度|風大嗎|"
    r"\b(?:weather|forecast|temperature|rain|rainy|raining|snow|snowing|sunny|cloudy|"
    r"humid|humidity|windy|cold|chilly|hot|umbrella|what\s+to\s+wear)\b)",
    re.IGNORECASE,
)

_WEATHER_NON_PURE_SECONDARY_RE = re.compile(
    r"(?:推薦|美食|餐廳|拉麵|咖啡|甜點|小吃|景點|好玩|必去|必吃|必買|逛街|購物|伴手禮|"
    r"飯店|旅館|住宿|酒店|溫泉|博物館|美術館|公園|寺廟|神社|城堡|"
    r"交通|地鐵|捷運|電車|新幹線|公車|巴士|計程車|機場|機票|票價|航班|班機|價格|價錢|便宜|門票|預約|預訂|"
    r"公休|營業|開放|煙火|表演|遊行|"
    r"多少錢|費用|匯率|換匯|花費|預算|記帳|"
    r"安排|規劃|排程|新增|加入|刪除|移除|修改|調整|幫我排|健檢|診斷|路線|怎麼去|距離|多遠|附近|周邊|"
    r"現在幾點|當地幾點|那邊幾點|時差|時區|"
    r"https?://|www\.|"
    r"\b(?:recommend|food|restaurant|cafe|ramen|eat|drink|spot|attraction|visit|shop|shopping|museum|hotel|stay|"
    r"transit|train|subway|bus|taxi|airport|flight|ticket|price|cost|budget|book|booking|reserve|exchange|currency|"
    r"itinerary|schedule|plan|add|remove|delete|edit|change|route|nearby|around|directions|"
    r"what\s+time\s+is\s+it|timezone|time\s+zone|time\s+difference)\b)",
    re.IGNORECASE,
)

_EXPLICIT_ISO_DATE_RE = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b")
_EXPLICIT_MD_DATE_RE = re.compile(r"(?<!\d)(\d{1,2})\s*(?:月|/)\s*(\d{1,2})\s*日?(?!\d)")
_DAY_NUM_REF_RE = re.compile(r"(?:Day\s*(\d{1,2})|第\s*(\d{1,2})\s*天)", re.IGNORECASE)

_ENGLISH_WEATHER_UNKNOWN_LOC_RE = re.compile(
    r"\b(?:in|at|for|near)\s+"
    r"(?!the\b|my\b|our\b|this\b|that\b|there\b|here\b|now\b|today\b|tomorrow\b|yesterday\b|"
    r"day\b|morning\b|afternoon\b|evening\b|night\b|destination\b|trip\b)[A-Za-z]{2,}",
    re.IGNORECASE,
)

_IMPLICIT_WEATHER_CUE_STRIP_RE = re.compile(
    r"(?:\b\d{4}-\d{1,2}-\d{1,2}\b|(?<!\d)\d{1,2}\s*(?:月|/)\s*\d{1,2}\s*日?(?!\d)|"
    r"\bDay\s*\d{1,2}\b|第\s*\d{1,2}\s*天|"
    r"請問一下|請問|幫我查|查一下|查詢|想知道|告訴我|一下|可以|應該|需要|需不需要|要不要|適合|比較好|"
    r"今天|今日|明天|明日|後天|大後天|昨天|昨日|現在|目前|這幾天|這週|本週|下週|當天|那一天|那天|早上|上午|中午|下午|晚上|夜間|"
    r"當地|那邊|那裡|這邊|這裡|那兒|這兒|目的地|行程|我們|我|出門|出去|怕冷|怕熱|"
    r"天氣|氣溫|溫度|幾度|會不會下雨|會下雨嗎|會下雨|會不會|下雨|下雪|降雨機率|降雨|晴天|陰天|多雲|颱風|"
    r"冷不冷|冷嗎|熱不熱|熱嗎|涼嗎|很冷|很熱|會冷|會熱|溫差|風大嗎|風大|濕度|紫外線|體感|"
    r"穿什麼|怎麼穿|穿衣|穿搭|衣服|外套|厚外套|薄外套|雨具|雨傘|帶傘|防曬|"
    r"如何|怎麼樣|怎樣|好嗎|好不好|狀況|預報|大概|大約|左右|嗎|呢|啊|喔|呀|啦|了|的|是|有|會|要|帶|穿|"
    r"\b(?:please|tell|me|can|you|check|what(?:'s|s)?|how(?:'s|s)?|is|are|will|it|be|do|i|we|need|should|to|wear|bring|"
    r"the|a|an|there|here|today|tomorrow|yesterday|day|after|right|now|local|current|our|my|destination|trip|on|for|like|"
    r"weather|forecast|temperature|rain|rainy|raining|snow|snowing|sunny|cloudy|humid|humidity|windy|cold|chilly|hot|warm|"
    r"jacket|coat|clothes|umbrella|going|outside|this|week|morning|afternoon|evening|night)\b|"
    r"[\s?？!！,，。、~～:：;；()（）「」『』\"'\-.]+)",
    re.IGNORECASE,
)


_WEATHER_COMPARISON_RE = re.compile(
    r"(?:比較(?!好|適合)|對比|比一下|哪個|哪邊|哪裡比較|誰比較|差多少|差別|\bvs\b\.?|"
    r"\b(?:compare|comparison|versus|warmer|colder|hotter|cooler|wetter|drier|which\s+(?:city|one))\b)",
    re.IGNORECASE,
)
_WEATHER_CITY_CONJ_RE = re.compile(
    r"(?:跟|和|與|及|、|,|，|&|(?<!\d)/(?!\d)|還是|比(?!較好|較適合)|\b(?:and|or|than)\b)",
    re.IGNORECASE,
)


def _is_implicit_weather_phrasing(raw_text: str) -> bool:
    """
    判定零顯式城市時是否屬於純隱式天氣問句（如「今天天氣如何？」「明天會下雨嗎？」）。
    若天氣子句或非次要意圖子句殘留未知地名（如「烏蘭巴托明天天氣如何？」「烏蘭巴托，明天天氣如何？」
    「What is the weather in Timbuktu tomorrow?」「Timbuktu, what is the weather tomorrow?」），
    必回 False 以 Fail-Open 走聯網搜尋，絕不以行程目的地（例如東京）強行劫持。
    """
    if _ENGLISH_WEATHER_UNKNOWN_LOC_RE.search(raw_text):
        return False
    clauses = [c.strip() for c in re.split(r"[,，。!！?？;\n]+|\.(?=\s|$)", raw_text) if c.strip()]
    weather_clauses = [c for c in clauses if _WEATHER_INTENT_RE.search(c)]
    if not weather_clauses:
        return False
    for clause in clauses:
        residual = _IMPLICIT_WEATHER_CUE_STRIP_RE.sub("", clause)
        if not residual:
            continue
        if _WEATHER_INTENT_RE.search(clause):
            return False
        if not _WEATHER_NON_PURE_SECONDARY_RE.search(clause):
            return False
    return True


def _validate_tz_optional(tz_name: Optional[str]) -> Optional[str]:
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


def _parse_ymd_safe(raw: Any) -> Optional[date]:
    if not isinstance(raw, str):
        return None
    s = raw.strip().split("T")[0].split(" ")[0]
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def _approx_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dlat = (lat2 - lat1) * 111.0
    dlng = (lng2 - lng1) * 111.0 * math.cos(math.radians((lat1 + lat2) / 2.0))
    return math.hypot(dlat, dlng)


def _extract_trip_focused_location(
    itinerary: Optional[Dict[str, Any]],
    focused_day: Optional[int],
    locale: str = "zh",
) -> Optional[Dict[str, Any]]:
    if not isinstance(itinerary, dict):
        return None
    day_num = (
        focused_day
        if isinstance(focused_day, int) and not isinstance(focused_day, bool) and 1 <= focused_day <= 365
        else 1
    )

    # 1. daily_locations[day_num]
    daily_locs = itinerary.get("daily_locations")
    if isinstance(daily_locs, dict):
        loc_obj = daily_locs.get(day_num) or daily_locs.get(str(day_num))
        if isinstance(loc_obj, dict) and is_valid_weather_coord(loc_obj.get("lat"), loc_obj.get("lng")):
            raw_loc_name = loc_obj.get("name")
            loc_name = raw_loc_name.strip() if isinstance(raw_loc_name, str) else ""
            anchor = resolve_city_weather_anchor(loc_name, locale=locale) if loc_name else None
            return {
                "name": loc_name or (anchor["name"] if anchor else ""),
                "lat": float(loc_obj["lat"]),
                "lng": float(loc_obj["lng"]),
                "timezone": anchor.get("timezone") if anchor else None,
            }

    # 2. Focused day first_coord
    days = itinerary.get("days")
    if isinstance(days, list):
        for d in days:
            if isinstance(d, dict) and d.get("day_number") == day_num:
                fc = d.get("first_coord")
                if isinstance(fc, dict) and is_valid_weather_coord(fc.get("lat"), fc.get("lng")):
                    raw_title = itinerary.get("title")
                    title_str = raw_title if isinstance(raw_title, str) else ""
                    title_anchor = resolve_city_weather_anchor(title_str, locale=locale)
                    return {
                        "name": (title_anchor["name"] if title_anchor else title_str),
                        "lat": float(fc["lat"]),
                        "lng": float(fc["lng"]),
                        "timezone": title_anchor.get("timezone") if title_anchor else None,
                    }

    # 3. Title fallback
    title = itinerary.get("title")
    if isinstance(title, str) and title.strip():
        return resolve_city_weather_anchor(title, locale=locale)
    return None


def detect_weather_query(
    clean_user_text: Optional[str],
    *,
    itinerary: Optional[Dict[str, Any]] = None,
    trip_dest: Optional[str] = None,
    focused_day: Optional[int] = None,
    client_timezone: Optional[str] = None,
    locale: str = "zh",
) -> Dict[str, Any]:
    """
    0ms O(n) 天氣問句偵測與城市／日期解析（嚴格截斷 [:500]）：
    回傳是否命中天氣意圖、目標座標、目標日期、跨城／他日旗標與純天氣短路旗標。
    """
    raw_weather_ctx = itinerary.get("weather_context") if isinstance(itinerary, dict) else None
    empty: Dict[str, Any] = {
        "matched": False,
        "is_pure_weather_query": False,
        "is_cross_city_or_other_day": False,
        "has_frontend_weather": bool(isinstance(raw_weather_ctx, str) and raw_weather_ctx.strip()),
        "needs_backend_fetch": False,
        "city_name": "",
        "lat": None,
        "lng": None,
        "timezone": None,
        "target_date": None,
        "days_from_now": 0,
    }
    if not clean_user_text or not isinstance(clean_user_text, str):
        return empty
    raw_text = clean_user_text.strip()[:_WEATHER_SCAN_MAX_LEN]
    if not raw_text or not _WEATHER_INTENT_RE.search(raw_text):
        return empty

    explicit_cities, explicit_city_spans = _extract_explicit_weather_cities_with_spans(
        raw_text, locale=locale, limit=2
    )
    explicit_city = explicit_cities[0] if explicit_cities else None
    has_multiple_explicit_cities = len(explicit_cities) >= 2
    trip_loc = _extract_trip_focused_location(itinerary, focused_day, locale=locale)
    if trip_loc is None and trip_dest:
        trip_loc = resolve_city_weather_anchor(trip_dest, locale=locale)

    if explicit_city is None:
        # 零顯式已知城市時，僅允許純隱式天氣問句退回行程目的地，防未知城市（如「烏蘭巴托明天天氣」）誤用東京並封鎖搜尋
        if not _is_implicit_weather_phrasing(raw_text):
            return empty
        target_loc = trip_loc
    else:
        target_loc = explicit_city

    if target_loc is None or not is_valid_weather_coord(target_loc.get("lat"), target_loc.get("lng")):
        return empty

    # Determine cross-city condition early so M/D date parsing anchors properly
    is_cross_city = False
    if explicit_city is not None:
        if trip_loc is None:
            is_cross_city = True
        else:
            dist_km = _approx_km(explicit_city["lat"], explicit_city["lng"], trip_loc["lat"], trip_loc["lng"])
            if dist_km > 25.0:
                is_cross_city = True

    # Detect comparison or known+unknown companion-city queries so web search is not suppressed
    has_unrecognized_companion_city = False
    if explicit_city is not None and not has_multiple_explicit_cities:
        if _WEATHER_COMPARISON_RE.search(raw_text):
            has_unrecognized_companion_city = True
        elif _WEATHER_CITY_CONJ_RE.search(raw_text):
            norm_text = _normalize_weather_cjk(raw_text)
            if explicit_city_spans:
                pieces: List[str] = []
                cursor = 0
                for s, e in sorted(explicit_city_spans):
                    if s > cursor:
                        pieces.append(norm_text[cursor:s])
                    pieces.append(" ")
                    cursor = max(cursor, e)
                if cursor < len(norm_text):
                    pieces.append(norm_text[cursor:])
                stripped = "".join(pieces)
            else:
                stripped = norm_text
            # Replace with space (not empty string) across passes; run conj first so multi-char conj like '還是'
            # isn't split by single-char cue '是', while (?<!\d)/(?!\d) and 比(?!較好|較適合) preserve dates/phrases
            stripped = _WEATHER_CITY_CONJ_RE.sub(" ", stripped)
            stripped = _IMPLICIT_WEATHER_CUE_STRIP_RE.sub(" ", stripped)
            stripped = re.sub(r"\b(?:in|at|for|near)\b", " ", stripped, flags=re.IGNORECASE).strip()
            if stripped:
                has_unrecognized_companion_city = True

    # Resolve reference "today" using valid client_timezone or target city's timezone
    valid_client_tz = _validate_tz_optional(client_timezone)
    ref_tz_name = valid_client_tz or target_loc.get("timezone") or "Asia/Taipei"
    ref_tz = safe_get_zoneinfo(ref_tz_name, fallback="Asia/Taipei")
    today_d = datetime.now(dt_timezone.utc).astimezone(ref_tz).date()

    # Determine itinerary focused day date (if available, guarded against OverflowError)
    trip_start_d = _parse_ymd_safe(itinerary.get("start_date")) if isinstance(itinerary, dict) else None
    eff_day = (
        focused_day
        if isinstance(focused_day, int) and not isinstance(focused_day, bool) and 1 <= focused_day <= 365
        else 1
    )
    focused_date_d: Optional[date] = None
    if trip_start_d is not None:
        try:
            focused_date_d = trip_start_d + timedelta(days=eff_day - 1)
        except OverflowError:
            focused_date_d = None

    # Extract explicit or relative date from user message
    explicit_date_requested = False
    target_d: Optional[date] = None
    low = raw_text.lower()

    m_iso = _EXPLICIT_ISO_DATE_RE.search(raw_text)
    if m_iso:
        try:
            target_d = date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
            explicit_date_requested = True
        except ValueError:
            target_d = None

    if target_d is None:
        m_day_ref = _DAY_NUM_REF_RE.search(raw_text)
        if m_day_ref and trip_start_d is not None:
            d_idx = int(m_day_ref.group(1) or m_day_ref.group(2))
            if 1 <= d_idx <= 365:
                try:
                    target_d = trip_start_d + timedelta(days=d_idx - 1)
                    explicit_date_requested = True
                except OverflowError:
                    target_d = None

    if target_d is None:
        if "大後天" in raw_text:
            target_d = today_d + timedelta(days=3)
            explicit_date_requested = True
        elif "後天" in raw_text or "day after tomorrow" in low:
            target_d = today_d + timedelta(days=2)
            explicit_date_requested = True
        elif "明天" in raw_text or "明日" in raw_text or re.search(r"\btomorrow\b", low):
            target_d = today_d + timedelta(days=1)
            explicit_date_requested = True
        elif "昨天" in raw_text or "昨日" in raw_text or re.search(r"\byesterday\b", low):
            target_d = today_d - timedelta(days=1)
            explicit_date_requested = True
        elif any(k in raw_text for k in ("今天", "今日", "現在")) or re.search(r"\b(?:today|right now)\b", low):
            target_d = today_d
            explicit_date_requested = True
        else:
            m_md = _EXPLICIT_MD_DATE_RE.search(raw_text)
            if m_md:
                cand_m, cand_d = int(m_md.group(1)), int(m_md.group(2))
                use_trip_ref = (
                    (not is_cross_city)
                    and trip_start_d is not None
                    and (trip_start_d - today_d).days >= -30
                )
                ref_d = trip_start_d if use_trip_ref else today_d
                resolved_md: Optional[date] = None
                try:
                    cand_date = date(ref_d.year, cand_m, cand_d)
                    delta = (cand_date - ref_d).days
                    if delta < -30:
                        try:
                            next_yr_cand = date(ref_d.year + 1, cand_m, cand_d)
                            if 0 <= (next_yr_cand - ref_d).days <= 335:
                                cand_date = next_yr_cand
                        except ValueError:
                            pass
                    elif delta > 335:
                        try:
                            prev_yr_cand = date(ref_d.year - 1, cand_m, cand_d)
                            if -30 <= (prev_yr_cand - ref_d).days < 0:
                                cand_date = prev_yr_cand
                        except ValueError:
                            pass
                    resolved_md = cand_date
                except ValueError:
                    # Handle Feb 29 rollover when ref_d.year is not a leap year
                    for yr_offset, lo, hi in ((1, 0, 335), (-1, -30, -1)):
                        try:
                            alt_cand = date(ref_d.year + yr_offset, cand_m, cand_d)
                            if lo <= (alt_cand - ref_d).days <= hi:
                                resolved_md = alt_cand
                                break
                        except ValueError:
                            continue
                if resolved_md is not None:
                    target_d = resolved_md
                    explicit_date_requested = True

    if target_d is None:
        target_d = focused_date_d or today_d

    days_from_now = (target_d - today_d).days

    is_other_day = False
    if explicit_date_requested:
        if focused_date_d is not None:
            is_other_day = target_d != focused_date_d
        else:
            is_other_day = target_d != today_d

    is_cross_or_other = is_cross_city or is_other_day
    has_frontend_weather = empty["has_frontend_weather"]
    needs_backend_fetch = (not has_frontend_weather) or is_cross_or_other
    is_pure = (
        (not has_multiple_explicit_cities)
        and (not has_unrecognized_companion_city)
        and (not bool(_WEATHER_NON_PURE_SECONDARY_RE.search(raw_text)))
    )

    return {
        "matched": True,
        "is_pure_weather_query": is_pure,
        "is_cross_city_or_other_day": is_cross_or_other,
        "has_frontend_weather": has_frontend_weather,
        "needs_backend_fetch": needs_backend_fetch,
        "city_name": target_loc["name"],
        "lat": target_loc["lat"],
        "lng": target_loc["lng"],
        "timezone": target_loc.get("timezone") or ref_tz_name,
        "target_date": target_d.isoformat(),
        "days_from_now": days_from_now,
    }


# ==============================================================================
# 🌐 Bounded Open-Meteo HTTP Fetcher (SSRF-Allowlisted, 256KB Cap, 30m LRU)
# ==============================================================================
def _safe_last_year_iso(target_d: date) -> str:
    """Leap-day safe year-1 helper (02-29 -> 02-28; clamps year >= 1)."""
    prev_year = max(1, target_d.year - 1)
    if target_d.month == 2 and target_d.day == 29:
        return date(prev_year, 2, 28).isoformat()
    return date(prev_year, target_d.month, target_d.day).isoformat()


def _resolve_archive_query_date(target_d: date, days_from_now: int) -> str:
    """
    Resolve a guaranteed historical date for Open-Meteo Archive API in O(1):
    - Past dates (days_from_now < -5): query `target_d` directly (clamped >= 1940-01-01).
    - Future dates (days_from_now > 14): jump directly to the most recent same-month/day <= today_utc - 7d (leap-day safe, clamped >= 1940-01-01).
    """
    min_archive_d = date(1940, 1, 1)
    if days_from_now < -5:
        return max(target_d, min_archive_d).isoformat()
    if target_d.year <= 1940:
        return min_archive_d.isoformat()
    cutoff = datetime.now(dt_timezone.utc).date() - timedelta(days=7)
    cand_year = min(target_d.year - 1, cutoff.year)
    cand_day = 28 if (target_d.month == 2 and target_d.day == 29) else target_d.day
    cand = date(cand_year, target_d.month, cand_day)
    if cand > cutoff and cand_year > 1940:
        cand = date(cand_year - 1, target_d.month, cand_day)
    return max(cand, min_archive_d).isoformat()


async def _read_bounded_json_response(resp: httpx.Response) -> Optional[Dict[str, Any]]:
    if resp.status_code != 200:
        return None
    raw_cl = resp.headers.get("content-length")
    if raw_cl:
        raw_cl_s = raw_cl.strip()
        if raw_cl_s.isascii() and raw_cl_s.isdigit():
            if len(raw_cl_s) > 10 or int(raw_cl_s) > _MAX_WEATHER_RESPONSE_BYTES:
                return None

    buf = bytearray()
    async for chunk in resp.aiter_bytes(chunk_size=16384):
        if len(buf) + len(chunk) > _MAX_WEATHER_RESPONSE_BYTES:
            return None
        buf.extend(chunk)
    try:
        parsed = json.loads(buf.decode("utf-8"))
    except Exception:
        return None
    return parsed if isinstance(parsed, dict) else None


def _first_num(daily: Dict[str, Any], key: str) -> Optional[float]:
    arr = daily.get(key)
    if not isinstance(arr, list) or not arr:
        return None
    val = arr[0]
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return None
    try:
        num = float(val)
    except OverflowError:
        return None
    return num if math.isfinite(num) else None


async def fetch_open_meteo_weather(
    lat: float,
    lng: float,
    target_date: Optional[str] = None,
    days_from_now: int = 0,
    city_name: str = "",
) -> Optional[Dict[str, Any]]:
    """
    查詢 Open-Meteo 免費氣象 API（硬編碼白名單、2.5s 逾時、256KB 上限、30 分鐘有界快取）。
    任何錯誤或逾時皆 Fail-Open 回傳 None。
    """
    try:
        if not is_valid_weather_coord(lat, lng):
            return None
    except OverflowError:
        return None
    if isinstance(days_from_now, bool) or not isinstance(days_from_now, (int, float)):
        days_from_now = 0
    else:
        try:
            if not math.isfinite(days_from_now):
                days_from_now = 0
        except OverflowError:
            days_from_now = 0

    target_d = _parse_ymd_safe(target_date) if target_date else None
    use_archive = bool(target_d is not None and (days_from_now < -5 or days_from_now > 14))
    mode = "trend" if use_archive else ("live" if days_from_now == 0 else "forecast")

    query_date = _resolve_archive_query_date(target_d, days_from_now) if (use_archive and target_d is not None) else (target_d.isoformat() if target_d else None)
    cache_key = f"{float(lat):.2f}|{float(lng):.2f}|{query_date or 'today'}|{mode}"
    cached = _cache_get(cache_key)
    if cached is not None:
        if city_name:
            cached["city_name"] = city_name
        if target_d is not None:
            cached["target_date"] = target_d.isoformat()
        cached["cached"] = True
        return cached

    if use_archive and query_date:
        endpoint_url = _OPEN_METEO_ARCHIVE_URL
        params: Dict[str, Any] = {
            "latitude": round(float(lat), 4),
            "longitude": round(float(lng), 4),
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,wind_speed_10m_max",
            "timezone": "auto",
            "start_date": query_date,
            "end_date": query_date,
        }
    else:
        endpoint_url = _OPEN_METEO_FORECAST_URL
        params = {
            "latitude": round(float(lat), 4),
            "longitude": round(float(lng), 4),
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max",
            "timezone": "auto",
        }
        if query_date:
            params["start_date"] = query_date
            params["end_date"] = query_date
        else:
            params["forecast_days"] = 1

    try:
        client = get_weather_client()
        async with client.stream("GET", endpoint_url, params=params) as resp:
            data = await _read_bounded_json_response(resp)
    except asyncio.CancelledError:
        raise
    except Exception:
        return None

    if not isinstance(data, dict):
        return None
    daily = data.get("daily")
    if not isinstance(daily, dict):
        return None

    t_max = _first_num(daily, "temperature_2m_max")
    t_min = _first_num(daily, "temperature_2m_min")
    if t_max is None or t_min is None:
        return None

    dates_arr = daily.get("time")
    parsed_api_date = (
        _parse_ymd_safe(dates_arr[0])
        if isinstance(dates_arr, list) and dates_arr and isinstance(dates_arr[0], str)
        else None
    )
    resolved_api_date = parsed_api_date.isoformat() if parsed_api_date is not None else (query_date or "")
    w_code = _first_num(daily, "weather_code")
    app_max = _first_num(daily, "apparent_temperature_max")
    app_min = _first_num(daily, "apparent_temperature_min")
    precip_prob = _first_num(daily, "precipitation_probability_max")
    precip_sum = _first_num(daily, "precipitation_sum")
    uv_max = _first_num(daily, "uv_index_max")
    wind_max = _first_num(daily, "wind_speed_10m_max")

    result: Dict[str, Any] = {
        "city_name": city_name,
        "target_date": target_d.isoformat() if target_d else resolved_api_date,
        "source_date": resolved_api_date,
        "mode": mode,
        "weather_code": int(round(w_code)) if w_code is not None else 2,
        "temp_max": round(t_max, 1),
        "temp_min": round(t_min, 1),
        "apparent_max": round(app_max, 1) if app_max is not None else None,
        "apparent_min": round(app_min, 1) if app_min is not None else None,
        "precip_prob": int(round(precip_prob)) if precip_prob is not None else None,
        "precip_sum_mm": round(precip_sum, 1) if precip_sum is not None else None,
        "uv_max": round(uv_max, 1) if uv_max is not None else None,
        "wind_max_kmh": round(wind_max, 1) if wind_max is not None else None,
        "timezone": data.get("timezone").strip()[:64] if isinstance(data.get("timezone"), str) else "",
        "cached": False,
    }
    _cache_set(cache_key, result)
    return dict(result)


_WEATHER_CTRL_RE = re.compile(r"[\r\n\t\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+")
_WEATHER_DELIM_RE = re.compile(r"[\[\]［］<>＜＞【】〔〕〈〉《》]+")
_WEATHER_MULTI_SPACE_RE = re.compile(r"\s{2,}")
_WEATHER_INT_STR_RE = re.compile(r"^[+-]?\d{1,7}$")
_WEATHER_MAX_ABS_NUM = 1_000_000


def _sanitize_weather_text(value: Any, max_len: int, default: str = "") -> str:
    """Strip control/BiDi chars, newlines, and prompt delimiter brackets for safe single-line injection."""
    if isinstance(value, str):
        raw = value[:1024]
    elif isinstance(value, date):
        raw = value.isoformat()[:1024]
    else:
        return default
    cleaned = _WEATHER_CTRL_RE.sub(" ", raw)
    cleaned = _WEATHER_DELIM_RE.sub("", cleaned)
    cleaned = _WEATHER_MULTI_SPACE_RE.sub(" ", cleaned).strip()[:max_len]
    return cleaned or default


def _sanitize_weather_date(value: Any) -> str:
    """Strictly validate ISO YYYY-MM-DD dates for [WEATHER] prompt injection, rejecting arbitrary/injected strings."""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped or len(stripped) > 32 or _WEATHER_CTRL_RE.search(stripped) or _WEATHER_DELIM_RE.search(stripped) or " " in stripped:
            return ""
        parsed = _parse_ymd_safe(stripped)
        return parsed.isoformat() if parsed is not None else ""
    return ""


def _sanitize_weather_num(value: Any) -> Optional[Union[int, float]]:
    """Validate finite, bounded numeric weather fields while preserving int vs float formatting."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value if abs(value) <= _WEATHER_MAX_ABS_NUM else None
    if isinstance(value, float):
        return value if (math.isfinite(value) and abs(value) <= _WEATHER_MAX_ABS_NUM) else None
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped or len(stripped) > 24:
            return None
        if _WEATHER_INT_STR_RE.match(stripped):
            parsed_int = int(stripped)
            return parsed_int if abs(parsed_int) <= _WEATHER_MAX_ABS_NUM else None
        try:
            parsed = float(stripped)
        except ValueError:
            return None
        return parsed if (math.isfinite(parsed) and abs(parsed) <= _WEATHER_MAX_ABS_NUM) else None
    return None


def format_weather_context_block(weather: Dict[str, Any], locale: str = "zh") -> str:
    """Format Open-Meteo payload into a concise [WEATHER] system-injection block."""
    if not isinstance(weather, dict):
        return ""
    is_en = isinstance(locale, str) and locale.strip().lower().startswith("en")
    city = _sanitize_weather_text(
        weather.get("city_name"),
        64,
        default="Destination" if is_en else "目的地",
    )
    t_date = _sanitize_weather_date(weather.get("target_date"))
    s_date = _sanitize_weather_date(weather.get("source_date"))
    raw_mode = weather.get("mode")
    mode = raw_mode if isinstance(raw_mode, str) else "forecast"
    cond = _sanitize_weather_text(
        describe_wmo_code(weather.get("weather_code"), locale="en" if is_en else "zh"),
        64,
    )
    t_min = _sanitize_weather_num(weather.get("temp_min"))
    t_max = _sanitize_weather_num(weather.get("temp_max"))
    app_min = _sanitize_weather_num(weather.get("apparent_min"))
    app_max = _sanitize_weather_num(weather.get("apparent_max"))
    precip_prob = _sanitize_weather_num(weather.get("precip_prob"))
    precip_sum = _sanitize_weather_num(weather.get("precip_sum_mm"))
    uv_max = _sanitize_weather_num(weather.get("uv_max"))
    wind_max = _sanitize_weather_num(weather.get("wind_max_kmh"))

    if is_en:
        mode_label = (
            f"Historical Reference (same date last year: {s_date})"
            if mode == "trend" and s_date
            else (
                "Historical Reference"
                if mode == "trend"
                else ("Live Today" if mode == "live" else "Open-Meteo Forecast")
            )
        )
        loc_line = (
            f"- Location: {city} | Date: {t_date} ({mode_label})"
            if t_date
            else f"- Location: {city} ({mode_label})"
        )
        cond_line = (
            f"- Condition: {cond} | Temperature: {t_min}°C ~ {t_max}°C"
            if t_min is not None and t_max is not None
            else f"- Condition: {cond}"
        )
        lines = [
            "[WEATHER]",
            loc_line,
            cond_line,
        ]
        if app_min is not None and app_max is not None:
            lines.append(f"- Feels Like: {app_min}°C ~ {app_max}°C")
        extras: List[str] = []
        if precip_prob is not None:
            extras.append(f"Rain Prob: {precip_prob}%")
        elif precip_sum is not None:
            extras.append(f"Historical Precip: {precip_sum} mm")
        if uv_max is not None:
            extras.append(f"Max UV: {uv_max}")
        if wind_max is not None:
            extras.append(f"Max Wind: {wind_max} km/h")
        if extras:
            lines.append("- " + " | ".join(extras))
        lines.append("Answer naturally using this verified Open-Meteo weather data and practical clothing/umbrella tips.")
        lines.append("[/WEATHER]")
        return "\n".join(lines)

    mode_label = (
        f"去年同期氣候參考（{s_date}）"
        if mode == "trend" and s_date
        else (
            "去年同期氣候參考"
            if mode == "trend"
            else ("當日即時預報" if mode == "live" else "Open-Meteo 精準預報")
        )
    )
    loc_line_zh = (
        f"- 地點：{city}｜日期：{t_date}（{mode_label}）"
        if t_date
        else f"- 地點：{city}（{mode_label}）"
    )
    cond_line_zh = (
        f"- 天氣概況：{cond}｜氣溫：{t_min}°C ~ {t_max}°C"
        if t_min is not None and t_max is not None
        else f"- 天氣概況：{cond}"
    )
    lines = [
        "[WEATHER]",
        loc_line_zh,
        cond_line_zh,
    ]
    if app_min is not None and app_max is not None:
        lines.append(f"- 體感溫度：{app_min}°C ~ {app_max}°C")
    extras_zh: List[str] = []
    if precip_prob is not None:
        extras_zh.append(f"降雨機率：{precip_prob}%")
    elif precip_sum is not None:
        extras_zh.append(f"同期降水量：{precip_sum} mm")
    if uv_max is not None:
        extras_zh.append(f"最高紫外線：{uv_max}")
    if wind_max is not None:
        extras_zh.append(f"最大風速：{wind_max} km/h")
    if extras_zh:
        lines.append("- " + "｜".join(extras_zh))
    lines.append("請依據上方即時 Open-Meteo 氣象資料，自然且貼心地回答天氣與穿搭／攜帶雨具建議。")
    lines.append("[/WEATHER]")
    return "\n".join(lines)
