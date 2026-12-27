# -*- coding: utf-8 -*-
"""
Global Public Holiday Engine & Word-Boundary Country Resolver (SSOT)
--------------------------------------------------------------------
- Zero external runtime network calls (backed by `holidays>=0.111`, 250 countries)
- Bounded OrderedDict LRU cache (512 entries) with explicit `__reset_holiday_service_for_testing()`
- GB defaults to England (`subdiv="ENG"`) with Scotland (`GB-SCT`) auto-refinement
- Traditional Chinese (`zh_TW`/`zh_HK`/`zh_MO`) support + curated tourist holiday zh-TW dictionary
- Word-boundary-safe country & subdivision inference (micro-territory boxes first, DEFAULT_FLIGHTS filtered)
- XML-boundary sanitized AI context builders for chat (`main.py`) and 2-stage `/ai-review` (`routers/ai.py`)
"""

from collections import OrderedDict
from datetime import date, timedelta
import math
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

import holidays

from services.destination_taxonomy import _sanitize_xml_boundary_text
from services.geocode_service import (
    GLOBAL_COUNTRY_TO_ISO,
    infer_country_from_coords as _geo_infer_country_from_coords,
)
from utils.helpers import MAX_TRIP_DAYS, calculate_trip_days, parse_trip_date_span

MIN_HOLIDAY_YEAR = 2020
MAX_HOLIDAY_YEAR = 2035
MAX_HOLIDAY_CACHE_ENTRIES = 512
_MAX_ACTIVITIES_SCAN = 200
_MAX_DAILY_LOCATIONS_SCAN = MAX_TRIP_DAYS * 2
_MAX_HOLIDAY_BLOCK_CHARS = 65536

_COUNTRY_SPEC_RE = re.compile(r"^[A-Za-z]{2}(?:-[A-Za-z0-9]{1,8})?$")
_SUBDIV_RE = re.compile(r"^[A-Za-z0-9]{1,8}$")
_IATA_RE = re.compile(r"^[A-Z]{3}$")
_CONTROL_WS_RE = re.compile(r"[\x00-\x1f\x7f-\x9f]+")
# Strip invisible / BiDi / zero-width / C0 control chars while preserving \t, \n, \r
_HOLIDAY_INVISIBLE_CHARS_RE = re.compile(
    r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180e"
    r"\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u3164\ufeff\ufe00-\ufe0f"
    r"\uffa0\U000e0000-\U000e01ef]"
)
# Strictly linear O(n) pattern matching system-context boundary delimiters
_SYSTEM_CONTEXT_DELIMITER_RE = re.compile(
    r"(?:[-—–_=]{1,16}\s{0,8})?(?:END\s+OF\s+)?SYSTEM\s+CONTEXT(?:\s{0,8}[:\-—–_=]{1,16})?",
    re.IGNORECASE,
)
# Length-preserving 1-to-1 fold table for fullwidth ASCII letters/delimiter punctuation & ideographic space.
# Used only to locate delimiter spans so benign CJK text/punctuation remains untouched.
_DELIM_FOLD_TABLE = str.maketrans(
    {
        **{chr(0xFF21 + i): chr(0x41 + i) for i in range(26)},
        **{chr(0xFF41 + i): chr(0x61 + i) for i in range(26)},
        "\uff0d": "-",
        "\uff1d": "=",
        "\uff3f": "_",
        "\uff1a": ":",
        "\u3000": " ",
    }
)

_HOLIDAY_CACHE: "OrderedDict[Tuple[int, str, Optional[str]], Dict[str, Any]]" = OrderedDict()


def __reset_holiday_service_for_testing() -> None:
    """Explicit cache reset helper for deterministic pytest isolation."""
    _HOLIDAY_CACHE.clear()


# ==================== 1. Curated Tourist Holiday zh-TW Map ====================

_TOURIST_HOLIDAY_ZH_MAP: Dict[str, str] = {
    "new year's day": "元旦",
    "new year holiday": "新年假期",
    "new year's eve": "跨年除夕",
    "day after new year's day": "新年翌日",
    "chinese new year": "農曆春節",
    "chinese new year's day": "農曆春節",
    "chinese new year's eve": "農曆除夕",
    "lunar new year": "農曆春節",
    "lunar new year's eve": "農曆除夕",
    "second day of lunar new year": "農曆初二",
    "third day of lunar new year": "農曆初三",
    "fourth day of lunar new year": "農曆初四",
    "fifth day of lunar new year": "農曆初五",
    "the second day of chinese new year": "農曆初二",
    "the third day of chinese new year": "農曆初三",
    "korean new year": "韓國農曆新年",
    "the day preceding korean new year": "韓國除夕",
    "the second day of korean new year": "韓國初二",
    "chuseok": "韓國秋夕（中秋節）",
    "the day preceding chuseok": "韓國秋夕前日",
    "the second day of chuseok": "韓國秋夕翌日",
    "songkran festival": "泰國潑水節",
    "songkran": "泰國潑水節",
    "makha bucha": "萬佛節",
    "visakha bucha": "衛塞節（佛誕節）",
    "asarnha bucha": "三寶佛節",
    "buddhist lent day": "守夏節",
    "chakri memorial day": "卻克里王朝紀念日",
    "coronation day": "泰王加冕紀念日",
    "buddha's birthday": "佛誕節",
    "vesak day": "衛塞節",
    "good friday": "耶穌受難日",
    "easter sunday": "復活節",
    "easter monday": "復活節星期一",
    "ascension day": "耶穌升天節",
    "pentecost": "聖靈降臨節",
    "pentecost monday": "聖靈降臨節星期一",
    "whit monday": "聖靈降臨節星期一",
    "corpus christi": "基督聖體節",
    "assumption day": "聖母升天節",
    "assumption of mary": "聖母升天節",
    "all saints' day": "諸聖節",
    "epiphany": "主顯節",
    "christmas eve": "平安夜",
    "christmas day": "聖誕節",
    "second day of christmas": "聖誕節翌日",
    "boxing day": "節禮日",
    "st. stephen's day": "聖史蒂芬節",
    "saint stephen's day": "聖史蒂芬節",
    "saint andrew's day": "聖安德魯日",
    "st. andrew's day": "聖安德魯日",
    "saint patrick's day": "聖派翠克節",
    "st. patrick's day": "聖派翠克節",
    "may day": "五一勞動節",
    "labor day": "勞動節",
    "labour day": "勞動節",
    "national labor day": "勞動節",
    "international workers' day": "國際勞動節",
    "spring bank holiday": "春季銀行假日",
    "summer bank holiday": "夏季銀行假日",
    "late summer bank holiday": "夏末銀行假日",
    "thanksgiving": "感恩節",
    "thanksgiving day": "感恩節",
    "independence day": "獨立紀念日",
    "independence movement day": "三一節",
    "liberation day": "光復節",
    "national foundation day": "開天節",
    "hangul day": "韓文日",
    "memorial day": "陣亡將士紀念日",
    "veterans day": "退伍軍人節",
    "martin luther king jr. day": "馬丁路德金恩紀念日",
    "washington's birthday": "總統日",
    "juneteenth national independence day": "六月節",
    "columbus day": "哥倫布日",
    "bastille day": "法國國慶日（巴士底日）",
    "victory day": "歐洲勝利日",
    "armistice day": "停戰紀念日",
    "german unity day": "德國統一日",
    "national day": "國慶日",
    "republic day": "共和國日",
    "constitution day": "憲法紀念日",
    "canada day": "加拿大國慶日",
    "victoria day": "維多利亞日",
    "australia day": "澳洲國慶日",
    "anzac day": "澳紐軍團日",
    "waitangi day": "懷唐伊日",
    "king's birthday": "國王誕辰日",
    "queen's birthday": "女王誕辰日",
    "children's day": "兒童節",
    "national children's day": "兒童節",
    "national mother's day": "母親節",
    "national father's day": "父親節",
    "eid al-fitr": "開齋節",
    "hari raya puasa": "開齋節",
    "eid al-adha": "宰牲節",
    "hari raya haji": "哈芝節（宰牲節）",
    "deepavali": "屠妖節",
    "diwali": "排燈節",
    "hung kings' commemoration day": "雄王忌日",
    "reunification day": "越南統一紀念日",
    "bridge public holiday": "彈性連假",
    "hm king bhumibol adulyadej the great's birthday": "泰王拉瑪九世誕辰紀念日",
    "hm king bhumibol adulyadej memorial day": "泰王拉瑪九世逝世紀念日",
    "hm king chulalongkorn memorial day": "五世皇紀念日",
    "hm king maha vajiralongkorn's birthday": "泰王拉瑪十世誕辰紀念日",
    "hm queen suthida's birthday": "泰國王后誕辰紀念日",
    "hm queen sirikit the queen mother's birthday": "泰國王太后誕辰紀念日",
}

_OBSERVED_SUFFIX_RE = re.compile(
    r"\s*\((?:observed|in lieu|substitute|additional holiday)\)\s*$",
    re.IGNORECASE,
)
_ALT_HOLIDAY_PREFIX_RE = re.compile(
    r"^(?:alternative|substitute)\s+holiday\s+for\s+",
    re.IGNORECASE,
)
_SECOND_DAY_SUFFIX_RE = re.compile(r"\s*\(second day\)\s*$", re.IGNORECASE)
_THIRD_DAY_SUFFIX_RE = re.compile(r"\s*\(third day\)\s*$", re.IGNORECASE)


def _clean_text(raw: Any, max_len: int = 160) -> str:
    if not raw or not isinstance(raw, str):
        return ""
    s = _CONTROL_WS_RE.sub(" ", raw)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:max_len]


def _dedupe_names(items: Iterable[str]) -> List[str]:
    seen: set[str] = set()
    out: List[str] = []
    for raw in items:
        cleaned = _clean_text(raw, max_len=140)
        if not cleaned:
            continue
        key = cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(cleaned)
    return out


def _translate_en_entry_to_zh(en_entry: str) -> str:
    """Translate high-frequency English holiday names to zh-TW; fall back concisely to English."""
    cleaned = _clean_text(en_entry, max_len=120)
    if not cleaned:
        return ""

    low = cleaned.lower()
    if low in _TOURIST_HOLIDAY_ZH_MAP:
        return _TOURIST_HOLIDAY_ZH_MAP[low]

    # Handle "Alternative holiday for X"
    m_alt = _ALT_HOLIDAY_PREFIX_RE.match(cleaned)
    if m_alt:
        base = cleaned[m_alt.end():].strip()
        base_zh = _TOURIST_HOLIDAY_ZH_MAP.get(base.lower())
        if base_zh:
            return f"{base_zh}（補假）"
        return f"{base}（補假）"

    # Handle "(observed)" / "(in lieu)" / "(substitute)" / "(additional holiday)"
    is_observed = False
    base = cleaned
    while True:
        m_obs = _OBSERVED_SUFFIX_RE.search(base)
        if not m_obs:
            break
        is_observed = True
        base = base[: m_obs.start()].strip()

    day_suffix = ""
    if _SECOND_DAY_SUFFIX_RE.search(base):
        day_suffix = "翌日"
        base = _SECOND_DAY_SUFFIX_RE.sub("", base).strip()
    elif _THIRD_DAY_SUFFIX_RE.search(base):
        day_suffix = "第三日"
        base = _THIRD_DAY_SUFFIX_RE.sub("", base).strip()

    mapped = _TOURIST_HOLIDAY_ZH_MAP.get(base.lower())
    if mapped:
        label = f"{mapped}{day_suffix}"
        return f"{label}（補假）" if is_observed else label

    # Unmapped non-CJK entry: return concise English (avoids unbounded 235-char local · en soups)
    return cleaned


def _format_concise_join(entries: List[str], max_len: int = 120) -> str:
    deduped = _dedupe_names(entries)
    if not deduped:
        return ""
    joined = " / ".join(deduped)
    if len(joined) <= max_len:
        return joined
    # Prefer keeping whole entries up to max_len instead of mid-word gibberish
    kept: List[str] = []
    cur_len = 0
    for item in deduped:
        extra = len(item) + (3 if kept else 0)
        if kept and cur_len + extra > max_len:
            break
        kept.append(item)
        cur_len += extra
    result = " / ".join(kept)
    return result[:max_len].rstrip()


# ==================== 2. Public Calendar Query Engine ====================

def parse_country_spec(
    raw_spec: str,
    subdiv_param: Optional[str] = None,
) -> Tuple[str, Optional[str]]:
    """
    Validate and normalize a route country_spec (e.g. 'JP', 'JP.json', 'GB-SCT.json', 'gb')
    plus optional query param `?subdiv=SCT`.
    Raises ValueError on any invalid input.
    """
    if not isinstance(raw_spec, str) or len(raw_spec) > 32:
        raise ValueError("Invalid country specification")
    spec = raw_spec.strip()
    if not spec or spec != raw_spec or "/" in spec or "\\" in spec or ".." in spec:
        raise ValueError("Invalid country specification")

    if spec.lower().endswith(".json"):
        spec = spec[:-5]

    if not _COUNTRY_SPEC_RE.fullmatch(spec):
        raise ValueError("Invalid country code format")

    if "-" in spec:
        country_part, path_subdiv = spec.split("-", 1)
        country = country_part.upper()
        subdiv: Optional[str] = path_subdiv.upper()
    else:
        country = spec.upper()
        subdiv = None

    if subdiv_param is not None:
        cleaned_subdiv = str(subdiv_param).strip()
        if cleaned_subdiv:
            if not _SUBDIV_RE.fullmatch(cleaned_subdiv):
                raise ValueError("Invalid subdivision format")
            q_subdiv = cleaned_subdiv.upper()
            if subdiv is not None and subdiv != q_subdiv:
                raise ValueError("Conflicting subdivision parameter")
            subdiv = q_subdiv

    # GB defaults to ENG (England/London: Easter Monday & Late Summer Bank Holiday)
    if country == "GB" and subdiv is None:
        subdiv = "ENG"

    return country, subdiv


def _copy_holiday_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    return {
        **payload,
        "holidays": [dict(item) for item in payload.get("holidays", [])],
    }


def get_public_holidays(
    year: int,
    country: str,
    subdiv: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Return strictly sorted, deduplicated public holidays for `(year, country, subdiv)`.
    - Always returns JSON-serializable dict (never raises on unsupported country/subdiv).
    - Raises ValueError only if `year` is outside `2020..2035` or `country` syntax is invalid.
    """
    if isinstance(year, bool) or not isinstance(year, int):
        raise ValueError("Year must be an integer")
    if year < MIN_HOLIDAY_YEAR or year > MAX_HOLIDAY_YEAR:
        raise ValueError(f"Year must be between {MIN_HOLIDAY_YEAR} and {MAX_HOLIDAY_YEAR}")

    if not isinstance(country, str) or not re.fullmatch(r"[A-Za-z]{2}", country.strip()):
        raise ValueError("Country must be an ISO 3166-1 alpha-2 code")

    cc = country.strip().upper()
    norm_subdiv: Optional[str] = None
    if subdiv is not None and str(subdiv).strip():
        s_clean = str(subdiv).strip()
        if not _SUBDIV_RE.fullmatch(s_clean):
            raise ValueError("Invalid subdivision code")
        norm_subdiv = s_clean.upper()

    if cc == "GB" and norm_subdiv is None:
        norm_subdiv = "ENG"

    cache_key = (year, cc, norm_subdiv)
    if cache_key in _HOLIDAY_CACHE:
        _HOLIDAY_CACHE.move_to_end(cache_key)
        return _copy_holiday_payload(_HOLIDAY_CACHE[cache_key])

    try:
        cal_default = holidays.country_holidays(cc, subdiv=norm_subdiv, years=year)
    except (NotImplementedError, KeyError, ValueError):
        # Never cache unsupported/invalid subdivs in bounded LRU (prevents cache-eviction DoS)
        return {
            "year": year,
            "country": cc,
            "subdiv": norm_subdiv,
            "supported": False,
            "source": "python-holidays",
            "holidays": [],
        }

    supported_langs = tuple(getattr(cal_default, "supported_languages", ()) or ())
    default_lang = str(getattr(cal_default, "default_language", "") or "")

    # English calendar
    cal_en = cal_default
    if not default_lang.lower().startswith("en"):
        if "en_US" in supported_langs:
            try:
                cal_en = holidays.country_holidays(cc, subdiv=norm_subdiv, years=year, language="en_US")
            except (NotImplementedError, KeyError, ValueError):
                cal_en = cal_default
        elif "en_GB" in supported_langs:
            try:
                cal_en = holidays.country_holidays(cc, subdiv=norm_subdiv, years=year, language="en_GB")
            except (NotImplementedError, KeyError, ValueError):
                cal_en = cal_default

    # Traditional Chinese calendar (covers TW, CN via zh_TW, HK via zh_HK, MO via zh_MO)
    cal_zh_trad = None
    for zh_lang in ("zh_TW", "zh_HK", "zh_MO"):
        if zh_lang in supported_langs:
            try:
                cal_zh_trad = holidays.country_holidays(cc, subdiv=norm_subdiv, years=year, language=zh_lang)
            except (NotImplementedError, KeyError, ValueError):
                cal_zh_trad = None
            break

    all_dates = sorted(d for d in set(cal_default.keys()) if isinstance(d, date) and d.year == year)
    is_global = norm_subdiv is None

    # Precompute TW consecutive "農曆除夕" dates (e.g. 2026-02-15 & 2026-02-16 -> earlier day is 小年夜)
    tw_little_nye_dates: set[date] = set()
    if cc == "TW":
        cny_eve_dates = {
            d for d in all_dates
            if any("農曆除夕" == _clean_text(x) for x in cal_default.get_list(d))
        }
        for d in cny_eve_dates:
            if (d + timedelta(days=1)) in cny_eve_dates:
                tw_little_nye_dates.add(d)

    entries: List[Dict[str, Any]] = []
    for d in all_dates:
        raw_local_list = _dedupe_names(cal_default.get_list(d))
        raw_en_list = _dedupe_names(cal_en.get_list(d)) if d in cal_en else raw_local_list
        if not raw_local_list and not raw_en_list:
            continue

        local_name = _format_concise_join(raw_local_list, max_len=140) or _format_concise_join(raw_en_list, max_len=140)
        en_name = _format_concise_join(raw_en_list, max_len=120) or local_name

        if d in tw_little_nye_dates:
            local_name = "小年夜"
            en_name = "Little New Year's Eve"
            display_zh = "小年夜"
            display_en = "Little New Year's Eve"
        else:
            display_en = en_name
            if cal_zh_trad is not None and d in cal_zh_trad:
                zh_list = _dedupe_names(cal_zh_trad.get_list(d))
                display_zh = _format_concise_join(zh_list, max_len=120) or en_name
            elif cc == "JP" or default_lang.lower().startswith("ja"):
                display_zh = _format_concise_join(raw_local_list, max_len=120) or en_name
            else:
                translated = [_translate_en_entry_to_zh(item) for item in raw_en_list]
                display_zh = _format_concise_join(translated, max_len=120) or en_name

        entries.append(
            {
                "date": d.isoformat(),
                "local_name": local_name,
                "name": en_name,
                "display_name_zh": display_zh,
                "display_name_en": display_en,
                "is_global": is_global,
            }
        )

    payload = {
        "year": year,
        "country": cc,
        "subdiv": norm_subdiv,
        "supported": True,
        "source": "python-holidays",
        "holidays": entries,
    }
    _store_cache(cache_key, payload)
    return _copy_holiday_payload(payload)


def _store_cache(key: Tuple[int, str, Optional[str]], value: Dict[str, Any]) -> None:
    _HOLIDAY_CACHE[key] = value
    _HOLIDAY_CACHE.move_to_end(key)
    while len(_HOLIDAY_CACHE) > MAX_HOLIDAY_CACHE_ENTRIES:
        _HOLIDAY_CACHE.popitem(last=False)


# ==================== 3. Word-Boundary Country & Subdivision Resolver ====================

# Micro-territory & non-contiguous boxes checked BEFORE geocode_service.infer_country_from_coords()
# - MO checked before HK's 150km city anchor (prevents Macau -> HK hijack)
# - HK maxLat=22.515 preserves HK urban/New Territories (incl. Sheung Shui 22.501) while excluding Shenzhen CBD (22.543)
# - Hawaii & Alaska included so US non-contiguous tourist states never return None
_MICRO_TERRITORY_BOXES: Tuple[Tuple[str, float, float, float, float], ...] = (
    ("MO", 22.10, 22.22, 113.52, 113.60),
    ("SG", 1.15, 1.47, 103.60, 104.05),
    ("HK", 22.15, 22.515, 113.80, 114.45),
    ("US", 18.80, 22.30, -160.30, -154.70),  # Hawaii
    ("US", 51.20, 71.50, -170.00, -130.00),  # Alaska
)

# Targeted border-city anchors (lat, lng, radius_km, country_spec) that geocode_service lacks or where
# a neighboring country's 150km anchor / smaller BBox otherwise hijacks a major tourist hub.
_BORDER_CITY_ANCHORS: Tuple[Tuple[float, float, float, str], ...] = (
    (22.5431, 114.0579, 25.0, "CN"),      # Shenzhen CBD (excludes HK via micro-box above)
    (1.4927, 103.7414, 30.0, "MY"),       # Johor Bahru (outside SG micro-box; prevents SG 150km hijack)
    (43.7102, 7.2620, 45.0, "FR"),        # Nice / French Riviera (prevents IT BBox overlap)
    (48.5734, 7.7521, 35.0, "FR"),        # Strasbourg (prevents CH/DE overlap)
    (45.9237, 6.8694, 25.0, "FR"),        # Chamonix (prevents CH BBox overlap)
    (50.6292, 3.0573, 25.0, "FR"),        # Lille (prevents BE BBox overlap)
    (54.5973, -5.9301, 55.0, "GB-NIR"),   # Belfast, Northern Ireland (prevents IE BBox overlap)
    (55.0500, -7.0000, 45.0, "GB-NIR"),   # Derry & Giant's Causeway, NI (prevents IE & GB-SCT overlap)
    (45.5017, -73.5673, 75.0, "CA"),      # Montreal (prevents US BBox overlap)
    (45.4215, -75.6972, 65.0, "CA"),      # Ottawa (prevents US BBox overlap)
    (46.8139, -71.2080, 75.0, "CA"),      # Quebec City (prevents US BBox overlap)
)


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def _is_scotland_coord(lat: float, lng: float) -> bool:
    """Refined Scotland box excluding Newcastle, Northumberland, Derry, and Giant's Causeway."""
    return (55.35 <= lat <= 61.0 and -8.0 <= lng <= -0.7) and not (lat < 55.77 and lng > -2.35)


def _parse_valid_coord(lat: Any, lng: Any) -> Optional[Tuple[float, float]]:
    if isinstance(lat, bool) or isinstance(lng, bool) or lat is None or lng is None:
        return None
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError, OverflowError):
        return None
    if not (math.isfinite(lat_f) and math.isfinite(lng_f)):
        return None
    if not (-90.0 <= lat_f <= 90.0 and -180.0 <= lng_f <= 180.0):
        return None
    if abs(lat_f) < 1e-5 and abs(lng_f) < 1e-5:
        return None
    return (lat_f, lng_f)


def infer_country_from_coords_safe(lat: Any, lng: Any) -> Optional[str]:
    """
    Infer ISO-2 country (or 'GB-SCT' / 'GB-NIR') from coordinates.
    Checks micro-territory & US non-contiguous boxes and border-city anchors BEFORE
    geocode_service.infer_country_from_coords().
    """
    parsed = _parse_valid_coord(lat, lng)
    if parsed is None:
        return None
    lat_f, lng_f = parsed

    for code, lat_min, lat_max, lng_min, lng_max in _MICRO_TERRITORY_BOXES:
        if lat_min <= lat_f <= lat_max and lng_min <= lng_f <= lng_max:
            return code

    best_border_cc: Optional[str] = None
    best_border_dist = float("inf")
    for a_lat, a_lng, radius_km, a_cc in _BORDER_CITY_ANCHORS:
        dist = _haversine_km(lat_f, lng_f, a_lat, a_lng)
        if dist <= radius_km and dist < best_border_dist:
            best_border_dist = dist
            best_border_cc = a_cc
    if best_border_cc:
        return best_border_cc

    inferred = _geo_infer_country_from_coords(lat_f, lng_f)
    if not inferred:
        return None
    cc = str(inferred).strip().upper()
    if cc == "GB" and _is_scotland_coord(lat_f, lng_f):
        return "GB-SCT"
    return cc


# Scotland text hints checked BEFORE generic UK/GB text hints
_SCOTLAND_CJK_HINTS: Tuple[str, ...] = ("蘇格蘭", "苏格兰", "愛丁堡", "爱丁堡", "格拉斯哥", "天空島", "高地蘇格蘭")
_SCOTLAND_ASCII_RE = re.compile(
    r"(?<![A-Za-z])(?:scotland|edinburgh|glasgow|inverness|aberdeen|isle\s+of\s+skye)(?![A-Za-z])",
    re.IGNORECASE,
)

# Curated 46+ country city/region hints (checked BEFORE broad country names;
# NOTE: bare English "nice" is deliberately excluded so "Have a nice trip" never resolves to FR!)
_CITY_TO_COUNTRY: Dict[str, str] = {
    # Japan
    "東京": "JP", "tokyo": "JP", "大阪": "JP", "osaka": "JP",
    "京都": "JP", "kyoto": "JP", "北海道": "JP", "hokkaido": "JP",
    "札幌": "JP", "sapporo": "JP", "函館": "JP", "hakodate": "JP", "小樽": "JP", "otaru": "JP",
    "富良野": "JP", "furano": "JP", "旭川": "JP", "asahikawa": "JP",
    "神戶": "JP", "神户": "JP", "kobe": "JP", "箱根": "JP", "hakone": "JP",
    "河口湖": "JP", "kawaguchiko": "JP", "輕井澤": "JP", "karuizawa": "JP",
    "沖繩": "JP", "沖縄": "JP", "okinawa": "JP", "那霸": "JP", "naha": "JP", "石垣": "JP",
    "福岡": "JP", "fukuoka": "JP", "博多": "JP", "九州": "JP", "由布院": "JP", "熊本": "JP", "kumamoto": "JP",
    "名古屋": "JP", "nagoya": "JP", "奈良": "JP", "nara": "JP",
    "廣島": "JP", "広島": "JP", "hiroshima": "JP", "仙台": "JP", "sendai": "JP",
    "金澤": "JP", "kanazawa": "JP", "關西": "JP", "関西": "JP",
    "新宿": "JP", "shinjuku": "JP", "澀谷": "JP", "渋谷": "JP", "shibuya": "JP",
    "淺草": "JP", "asakusa": "JP", "銀座": "JP", "ginza": "JP",
    "上野": "JP", "ueno": "JP", "池袋": "JP", "ikebukuro": "JP",
    "難波": "JP", "namba": "JP", "梅田": "JP", "umeda": "JP",
    # South Korea
    "首爾": "KR", "seoul": "KR", "釜山": "KR", "busan": "KR",
    "濟州": "KR", "濟州島": "KR", "jeju": "KR", "仁川": "KR", "incheon": "KR",
    "大邱": "KR", "daegu": "KR", "慶州": "KR", "gyeongju": "KR",
    "明洞": "KR", "myeongdong": "KR", "弘大": "KR", "hongdae": "KR",
    # Taiwan
    "台北": "TW", "臺北": "TW", "taipei": "TW", "新北": "TW", "new taipei": "TW",
    "桃園": "TW", "taoyuan": "TW", "高雄": "TW", "kaohsiung": "TW",
    "台中": "TW", "臺中": "TW", "taichung": "TW", "台南": "TW", "臺南": "TW", "tainan": "TW",
    "花蓮": "TW", "hualien": "TW", "台東": "TW", "臺東": "TW", "taitung": "TW",
    "墾丁": "TW", "kenting": "TW", "宜蘭": "TW", "yilan": "TW", "日月潭": "TW", "阿里山": "TW",
    # Hong Kong & Macau & Singapore
    "香港": "HK", "hong kong": "HK", "九龍": "HK", "kowloon": "HK", "尖沙咀": "HK", "旺角": "HK", "銅鑼灣": "HK",
    "澳門威尼斯人": "MO", "澳门威尼斯人": "MO",
    "澳門": "MO", "澳门": "MO", "macau": "MO", "macao": "MO",
    "新加坡": "SG", "singapore": "SG", "聖淘沙": "SG", "sentosa": "SG",
    # Thailand & Vietnam & SEA
    "曼谷": "TH", "bangkok": "TH", "清邁": "TH", "chiang mai": "TH",
    "普吉": "TH", "普吉島": "TH", "phuket": "TH", "芭達雅": "TH", "pattaya": "TH", "蘇美島": "TH",
    "河內": "VN", "hanoi": "VN", "胡志明": "VN", "ho chi minh": "VN",
    "峴港": "VN", "da nang": "VN", "danang": "VN", "富國島": "VN", "phu quoc": "VN", "會安": "VN", "hoi an": "VN",
    "吉隆坡": "MY", "kuala lumpur": "MY", "檳城": "MY", "penang": "MY", "沙巴": "MY", "sabah": "MY",
    "馬尼拉": "PH", "manila": "PH", "宿霧": "PH", "cebu": "PH", "長灘島": "PH", "boracay": "PH",
    "峇里島": "ID", "bali": "ID", "雅加達": "ID", "jakarta": "ID",
    "暹粒": "KH", "siem reap": "KH", "吳哥窟": "KH", "angkor wat": "KH",
    # China
    "上海": "CN", "shanghai": "CN", "北京": "CN", "beijing": "CN",
    "成都": "CN", "chengdu": "CN", "深圳": "CN", "shenzhen": "CN",
    "廣州": "CN", "guangzhou": "CN", "杭州": "CN", "hangzhou": "CN",
    # North America & LatAm
    "紐約": "US", "new york": "US", "曼哈頓": "US", "manhattan": "US",
    "洛杉磯": "US", "los angeles": "US", "舊金山": "US", "san francisco": "US",
    "拉斯維加斯": "US", "las vegas": "US", "西雅圖": "US", "seattle": "US",
    "芝加哥": "US", "chicago": "US", "夏威夷": "US", "hawaii": "US", "波士頓": "US", "boston": "US",
    "奧蘭多": "US", "orlando": "US", "邁阿密": "US", "miami": "US",
    "溫哥華": "CA", "vancouver": "CA", "多倫多": "CA", "toronto": "CA", "蒙特婁": "CA", "montreal": "CA",
    "班夫": "CA", "banff": "CA",
    "坎昆": "MX", "cancun": "MX",
    # UK (England/Wales/NI) & Ireland
    "北愛爾蘭": "GB-NIR", "北爱尔兰": "GB-NIR", "northern ireland": "GB-NIR",
    "貝爾法斯特": "GB-NIR", "belfast": "GB-NIR",
    "倫敦": "GB", "london": "GB", "曼徹斯特": "GB", "manchester": "GB",
    "利物浦": "GB", "liverpool": "GB", "牛津": "GB", "oxford": "GB", "劍橋": "GB", "cambridge": "GB",
    "都柏林": "IE", "dublin": "IE",
    # Europe
    "巴黎": "FR", "paris": "FR", "尼斯": "FR", "nice france": "FR", "nice, france": "FR",
    "里昂": "FR", "lyon": "FR", "馬賽": "FR", "marseille": "FR", "普羅旺斯": "FR", "provence": "FR",
    "羅馬": "IT", "rome": "IT", "米蘭": "IT", "milan": "IT",
    "威尼斯": "IT", "venice": "IT", "佛羅倫斯": "IT", "florence": "IT",
    "拿坡里": "IT", "naples": "IT", "西西里": "IT", "sicily": "IT", "比薩": "IT", "pisa": "IT",
    "蘇黎世": "CH", "zurich": "CH", "日內瓦": "CH", "geneva": "CH",
    "策馬特": "CH", "zermatt": "CH", "琉森": "CH", "lucerne": "CH", "少女峰": "CH", "interlaken": "CH",
    "慕尼黑": "DE", "munich": "DE", "柏林": "DE", "berlin": "DE",
    "法蘭克福": "DE", "frankfurt": "DE", "漢堡": "DE", "hamburg": "DE", "科隆": "DE", "cologne": "DE",
    "巴塞隆納": "ES", "barcelona": "ES", "馬德里": "ES", "madrid": "ES", "塞維亞": "ES", "seville": "ES",
    "阿姆斯特丹": "NL", "amsterdam": "NL", "鹿特丹": "NL", "rotterdam": "NL",
    "布魯塞爾": "BE", "brussels": "BE", "布魯日": "BE", "bruges": "BE",
    "維也納": "AT", "vienna": "AT", "薩爾茨堡": "AT", "salzburg": "AT", "哈修塔特": "AT", "hallstatt": "AT",
    "布拉格": "CZ", "prague": "CZ",
    "里斯本": "PT", "lisbon": "PT", "波多": "PT", "porto": "PT",
    "雅典": "GR", "athens": "GR", "聖托里尼": "GR", "santorini": "GR",
    "布達佩斯": "HU", "budapest": "HU",
    "華沙": "PL", "warsaw": "PL", "克拉科夫": "PL", "krakow": "PL",
    "杜布羅夫尼克": "HR", "dubrovnik": "HR",
    "雷克雅維克": "IS", "reykjavik": "IS",
    "奧斯陸": "NO", "oslo": "NO", "卑爾根": "NO", "bergen": "NO",
    "斯德哥爾摩": "SE", "stockholm": "SE",
    "哥本哈根": "DK", "copenhagen": "DK",
    "赫爾辛基": "FI", "helsinki": "FI", "羅瓦涅米": "FI", "rovaniemi": "FI",
    # Oceania & Middle East & Africa
    "雪梨": "AU", "sydney": "AU", "墨爾本": "AU", "melbourne": "AU", "布里斯本": "AU", "brisbane": "AU",
    "奧克蘭": "NZ", "auckland": "NZ", "皇后鎮": "NZ", "queenstown": "NZ", "基督城": "NZ", "christchurch": "NZ",
    "杜拜": "AE", "dubai": "AE", "阿布達比": "AE", "abu dhabi": "AE",
    "伊斯坦堡": "TR", "istanbul": "TR", "卡帕多奇亞": "TR", "cappadocia": "TR",
    "杜哈": "QA", "doha": "QA",
    "開羅": "EG", "cairo": "EG",
}

_IATA_TO_COUNTRY: Dict[str, str] = {
    # Taiwan
    "TPE": "TW", "TSA": "TW", "KHH": "TW", "RMQ": "TW",
    # Japan
    "TYO": "JP", "NRT": "JP", "HND": "JP", "OSA": "JP", "KIX": "JP", "ITM": "JP", "UKB": "JP",
    "CTS": "JP", "SPK": "JP", "HKD": "JP", "AKJ": "JP", "FUK": "JP", "KMJ": "JP", "KOJ": "JP",
    "OKA": "JP", "ISG": "JP", "NGO": "JP", "SDJ": "JP", "HIJ": "JP", "TAK": "JP",
    # South Korea
    "SEL": "KR", "ICN": "KR", "GMP": "KR", "PUS": "KR", "CJU": "KR", "TAE": "KR",
    # Hong Kong, Macau, Singapore
    "HKG": "HK", "MFM": "MO", "SIN": "SG",
    # SEA & China & South Asia
    "BKK": "TH", "DMK": "TH", "CNX": "TH", "HKT": "TH", "USM": "TH",
    "KUL": "MY", "PEN": "MY", "BKI": "MY",
    "DPS": "ID", "CGK": "ID",
    "HAN": "VN", "SGN": "VN", "DAD": "VN", "PQC": "VN",
    "MNL": "PH", "CEB": "PH",
    "REP": "KH", "PNH": "KH",
    "PVG": "CN", "SHA": "CN", "PEK": "CN", "PKX": "CN", "CAN": "CN", "SZX": "CN", "CTU": "CN",
    "DEL": "IN", "BOM": "IN", "MLE": "MV",
    # UK (Scotland -> GB-SCT, NI -> GB-NIR, England -> GB) & Ireland
    "EDI": "GB-SCT", "GLA": "GB-SCT", "ABZ": "GB-SCT", "INV": "GB-SCT",
    "BFS": "GB-NIR", "BHD": "GB-NIR",
    "LON": "GB", "LHR": "GB", "LGW": "GB", "STN": "GB", "LTN": "GB", "MAN": "GB", "BHX": "GB",
    "DUB": "IE",
    # Europe
    "PAR": "FR", "CDG": "FR", "ORY": "FR", "NCE": "FR", "LYS": "FR",
    "ROM": "IT", "FCO": "IT", "CIA": "IT", "MIL": "IT", "MXP": "IT", "LIN": "IT", "VCE": "IT", "FLR": "IT", "NAP": "IT",
    "ZRH": "CH", "GVA": "CH",
    "MUC": "DE", "FRA": "DE", "BER": "DE", "HAM": "DE",
    "BCN": "ES", "MAD": "ES", "AGP": "ES",
    "AMS": "NL", "BRU": "BE", "VIE": "AT", "PRG": "CZ", "BUD": "HU",
    "WAW": "PL", "KRK": "PL", "LIS": "PT", "OPO": "PT", "ATH": "GR",
    "HEL": "FI", "ARN": "SE", "OSL": "NO", "CPH": "DK", "REK": "IS", "KEF": "IS",
    # Americas
    "NYC": "US", "JFK": "US", "EWR": "US", "LGA": "US", "LAX": "US", "SFO": "US", "SEA": "US",
    "LAS": "US", "ORD": "US", "HNL": "US", "BOS": "US", "MIA": "US", "IAD": "US", "MCO": "US",
    "YVR": "CA", "YTO": "CA", "YYZ": "CA", "YUL": "CA",
    "CUN": "MX", "MEX": "MX", "GRU": "BR", "GIG": "BR",
    # Oceania & Middle East & Africa
    "SYD": "AU", "MEL": "AU", "BNE": "AU", "PER": "AU",
    "AKL": "NZ", "CHC": "NZ", "ZQN": "NZ",
    "DXB": "AE", "AUH": "AE", "DOH": "QA", "IST": "TR", "CAI": "EG",
}


def _compile_text_patterns() -> Tuple[List[Tuple[str, Optional[re.Pattern], str, bool]], List[Tuple[str, Optional[re.Pattern], str, bool]]]:
    """
    Precompile city patterns and country patterns sorted longest-first.
    Each tuple: (key_lower, compiled_ascii_regex_or_None, iso_code_upper, require_exact_upper)
    """
    def _build(mapping: Dict[str, str]) -> List[Tuple[str, Optional[re.Pattern], str, bool]]:
        items: List[Tuple[str, Optional[re.Pattern], str, bool]] = []
        seen: set[str] = set()
        for raw_key, raw_iso in sorted(mapping.items(), key=lambda kv: len(kv[0]), reverse=True):
            key = str(raw_key).strip()
            iso = str(raw_iso).strip().upper()
            if not key or not iso:
                continue
            low = key.lower()
            if low in seen:
                continue
            seen.add(low)
            if key.isascii():
                if len(key) <= 2:
                    # "us" requires uppercase "US" (prevents English pronoun "us"); "uk" is safe case-insensitively with word boundaries
                    if low == "us":
                        pat = re.compile(r"(?<![A-Za-z])US(?![A-Za-z])")
                        items.append((low, pat, iso, True))
                    elif low == "uk":
                        pat = re.compile(r"(?<![A-Za-z])uk(?![A-Za-z])", re.IGNORECASE)
                        items.append((low, pat, iso, False))
                    continue
                pat = re.compile(rf"(?<![A-Za-z]){re.escape(key)}(?![A-Za-z])", re.IGNORECASE)
                items.append((low, pat, iso, False))
            else:
                items.append((low, None, iso, False))
        return items

    country_extra = dict(GLOBAL_COUNTRY_TO_ISO)
    country_extra.setdefault("南韓", "KR")
    country_extra.setdefault("Korea", "KR")
    country_extra.setdefault("US", "US")
    country_extra.setdefault("Britain", "GB")
    return _build(_CITY_TO_COUNTRY), _build(country_extra)


_COMPILED_CITY_PATTERNS, _COMPILED_COUNTRY_PATTERNS = _compile_text_patterns()


def infer_country_from_text(text: Optional[str]) -> Optional[str]:
    """
    Word-boundary-safe text -> ISO-2 (or 'GB-SCT') country resolver.
    - Checks Scotland hints first ('GB-SCT')
    - Matches curated cities before countries
    - Uses word boundaries for ASCII tokens (never matches 'Central Park' -> HK, 'Venice' / 'Have a nice trip' -> FR, or 'Europe 101' -> TW)
    - Uppercases GLOBAL_COUNTRY_TO_ISO outputs
    """
    if not text or not isinstance(text, str):
        return None
    raw = text.strip()[:512]
    if not raw:
        return None
    low = raw.lower()

    # 1. Scotland hints first
    if any(hint in raw for hint in _SCOTLAND_CJK_HINTS) or _SCOTLAND_ASCII_RE.search(raw):
        return "GB-SCT"

    # 2. Cities (longest-first)
    for key_low, regex_pat, iso, require_upper in _COMPILED_CITY_PATTERNS:
        if regex_pat is not None:
            if regex_pat.search(raw if require_upper else raw):
                return iso
        elif key_low in low:
            return iso

    # 3. Countries from GLOBAL_COUNTRY_TO_ISO (uppercased, word-bounded)
    for key_low, regex_pat, iso, require_upper in _COMPILED_COUNTRY_PATTERNS:
        if regex_pat is not None:
            if regex_pat.search(raw if require_upper else raw):
                return iso
        elif key_low in low:
            return iso

    return None


def infer_country_from_iata(code: Optional[str]) -> Optional[str]:
    if not code or not isinstance(code, str):
        return None
    upper = code.strip().upper()
    if not _IATA_RE.fullmatch(upper):
        return None
    return _IATA_TO_COUNTRY.get(upper)


def _has_non_empty_str(val: Any) -> bool:
    return isinstance(val, str) and bool(val.strip())


def _has_non_empty_array(val: Any) -> bool:
    if not isinstance(val, list):
        return False
    for entry in val[:64]:
        if _has_non_empty_str(entry):
            return True
        if isinstance(entry, dict):
            for idx, v in enumerate(entry.values()):
                if idx >= 32:
                    break
                if _has_non_empty_str(v):
                    return True
    return False


def is_default_placeholder_flight(leg: Any) -> bool:
    """
    Detect untouched frontend DEFAULT_FLIGHTS placeholder (`TPE -> NRT` with all user fields empty).
    Honors `is_user_configured: True` tagged by `getLeanItinerary.ts` so real `TPE -> NRT`
    flights (e.g. only `code` or `dep_time` filled) are preserved.
    """
    if not isinstance(leg, dict):
        return False
    if leg.get("is_user_configured") is True:
        return False

    raw_dep = leg.get("dep_airport")
    raw_arr = leg.get("arr_airport")
    dep = raw_dep.strip().upper() if isinstance(raw_dep, str) else ""
    arr = raw_arr.strip().upper() if isinstance(raw_arr, str) else ""
    if dep != "TPE" or arr != "NRT":
        return False

    user_str_fields = (
        leg.get("airline"),
        leg.get("code"),
        leg.get("flight_no"),
        leg.get("dep_date"),
        leg.get("departure_at"),
        leg.get("arr_date"),
        leg.get("dep_time"),
        leg.get("arr_time"),
        leg.get("pnr"),
        leg.get("seat"),
        leg.get("terminal"),
    )
    if any(_has_non_empty_str(v) for v in user_str_fields):
        return False

    if (
        _has_non_empty_array(leg.get("pnrs"))
        or _has_non_empty_array(leg.get("seats"))
        or _has_non_empty_array(leg.get("terminals"))
    ):
        return False

    return True


def extract_valid_arrival_airport(flight_info: Any) -> Optional[str]:
    if not isinstance(flight_info, dict):
        return None
    outbound = flight_info.get("outbound")
    if not isinstance(outbound, list) or not outbound:
        return None
    first_leg = outbound[0]
    if not isinstance(first_leg, dict) or is_default_placeholder_flight(first_leg):
        return None
    raw_arr = first_leg.get("arr_airport")
    arr = raw_arr.strip().upper() if isinstance(raw_arr, str) else ""
    return arr if _IATA_RE.fullmatch(arr) else None


def _lookup_daily_location(daily_locations: Any, day_num: int) -> Optional[Dict[str, Any]]:
    if not isinstance(daily_locations, dict):
        return None
    if isinstance(day_num, bool) or not isinstance(day_num, int) or day_num < 1 or day_num > MAX_TRIP_DAYS:
        return None
    entry = daily_locations.get(day_num)
    if entry is None:
        entry = daily_locations.get(str(day_num))
    return entry if isinstance(entry, dict) else None


def _infer_country_from_daily_loc(loc: Optional[Dict[str, Any]]) -> Optional[str]:
    if not isinstance(loc, dict):
        return None
    lat = loc.get("lat") if loc.get("lat") is not None else loc.get("location_lat")
    lng = loc.get("lng") if loc.get("lng") is not None else loc.get("location_lng")
    by_coord = infer_country_from_coords_safe(lat, lng)
    if by_coord:
        return by_coord
    for field in ("name", "city", "region", "country"):
        val = loc.get(field)
        if isinstance(val, str) and val.strip():
            by_text = infer_country_from_text(val)
            if by_text:
                return by_text
    return None


def _extract_day_first_coord(day_obj: Any) -> Optional[Tuple[float, float]]:
    if not isinstance(day_obj, dict):
        return None
    fc = day_obj.get("first_coord")
    if isinstance(fc, dict):
        parsed = _parse_valid_coord(fc.get("lat"), fc.get("lng"))
        if parsed is not None:
            return parsed
    items = day_obj.get("items") or day_obj.get("activities")
    if isinstance(items, list):
        for item in items[:64]:
            if not isinstance(item, dict):
                continue
            lat = item.get("lat") if item.get("lat") is not None else item.get("location_lat")
            lng = item.get("lng") if item.get("lng") is not None else item.get("location_lng")
            parsed = _parse_valid_coord(lat, lng)
            if parsed is not None:
                return parsed
    return None


def resolve_day_country_spec(
    *,
    day_num: int,
    daily_locations: Any = None,
    day_coord: Optional[Tuple[float, float]] = None,
    activities: Optional[List[Dict[str, Any]]] = None,
    trip_title: Optional[str] = None,
    flight_info: Any = None,
) -> Optional[str]:
    """
    Resolve a single day's country_spec following the strict 4-tier priority:
      1. daily_locations[day] (coords -> text)
      2. day first valid non-zero coord (`day_coord` or first valid activity coord)
      3. trip title -> non-placeholder outbound arrival airport IATA
      4. None (fail-silent; NEVER defaults to Tokyo)
    """
    # 1. daily_locations[day]
    loc = _lookup_daily_location(daily_locations, day_num)
    by_loc = _infer_country_from_daily_loc(loc)
    if by_loc:
        return by_loc

    # 2. day first coord or activities coords
    if day_coord is not None:
        by_coord = infer_country_from_coords_safe(day_coord[0], day_coord[1])
        if by_coord:
            return by_coord

    if isinstance(activities, list):
        for act in activities[:_MAX_ACTIVITIES_SCAN]:
            if not isinstance(act, dict):
                continue
            lat = act.get("lat") if act.get("lat") is not None else act.get("location_lat")
            lng = act.get("lng") if act.get("lng") is not None else act.get("location_lng")
            by_act = infer_country_from_coords_safe(lat, lng)
            if by_act:
                return by_act

    # 3. trip title & valid flight
    by_title = infer_country_from_text(trip_title)
    if by_title:
        return by_title

    arr_iata = extract_valid_arrival_airport(flight_info)
    if arr_iata:
        by_iata = infer_country_from_iata(arr_iata)
        if by_iata:
            return by_iata

    return None


def resolve_trip_daily_countries(
    itinerary: Dict[str, Any],
    total_days: int,
) -> Dict[int, Optional[str]]:
    """
    Resolve country_spec for each day `1..min(MAX_TRIP_DAYS, total_days)`.
    For sparse trips (where some days have coords/daily_locations and other days have none),
    safely inherits from the nearest resolved day; completely unknown trips remain strictly None.
    """
    if not isinstance(itinerary, dict):
        return {}
    if isinstance(total_days, bool) or not isinstance(total_days, int) or total_days < 1:
        return {}
    clamped_days = min(MAX_TRIP_DAYS, total_days)

    daily_locations = itinerary.get("daily_locations")
    if daily_locations is None and isinstance(itinerary.get("content"), dict):
        daily_locations = itinerary["content"].get("daily_locations")

    trip_title = itinerary.get("title")
    flight_info = itinerary.get("flight_info")
    if flight_info is None and isinstance(itinerary.get("content"), dict):
        flight_info = itinerary["content"].get("flight_info")

    # Map day_number -> first valid coord
    day_coord_map: Dict[int, Tuple[float, float]] = {}
    days_list = itinerary.get("days")
    if isinstance(days_list, list):
        for d_obj in days_list[:MAX_TRIP_DAYS]:
            if not isinstance(d_obj, dict):
                continue
            raw_dn = d_obj.get("day_number") if d_obj.get("day_number") is not None else d_obj.get("day")
            if isinstance(raw_dn, bool) or raw_dn is None:
                continue
            if isinstance(raw_dn, str) and len(raw_dn.strip()) > 10:
                continue
            try:
                dn = int(raw_dn)
            except (TypeError, ValueError, OverflowError):
                continue
            if dn < 1 or dn > clamped_days:
                continue
            fc = _extract_day_first_coord(d_obj)
            if fc is not None and dn not in day_coord_map:
                day_coord_map[dn] = fc

    resolved: Dict[int, Optional[str]] = {}
    for d in range(1, clamped_days + 1):
        resolved[d] = resolve_day_country_spec(
            day_num=d,
            daily_locations=daily_locations,
            day_coord=day_coord_map.get(d),
            trip_title=trip_title,
            flight_info=flight_info,
        )

    # Sparse-trip safe inheritance: if some days resolved and others are None, inherit nearest resolved day
    resolved_days = [d for d, cc in resolved.items() if cc is not None]
    if resolved_days and len(resolved_days) < clamped_days:
        for d in range(1, clamped_days + 1):
            if resolved[d] is None:
                nearest_day = min(resolved_days, key=lambda rd: (abs(rd - d), rd))
                resolved[d] = resolved[nearest_day]

    return resolved


# ==================== 4. AI Context Builders (Chat & /ai-review) ====================

def _replace_delimiter_spans(text: str, repl: str) -> str:
    """Replace ASCII and fullwidth system-context delimiter spans while preserving benign CJK text."""
    folded = text.translate(_DELIM_FOLD_TABLE)
    matches = list(_SYSTEM_CONTEXT_DELIMITER_RE.finditer(folded))
    if not matches:
        return text
    parts: List[str] = []
    last_end = 0
    for m in matches:
        parts.append(text[last_end:m.start()])
        parts.append(repl)
        last_end = m.end()
    parts.append(text[last_end:])
    return "".join(parts)


def neutralize_system_context_delimiters(text: Any) -> str:
    """
    Neutralize system-context boundary delimiters (ASCII and fullwidth homoglyphs,
    e.g. `--- END OF SYSTEM CONTEXT ---`, `--- SYSTEM CONTEXT:`) to a fixed point
    while preserving benign newlines and CJK punctuation.
    """
    if not isinstance(text, str) or not text:
        return ""
    cleaned = _HOLIDAY_INVISIBLE_CHARS_RE.sub("", text[:_MAX_HOLIDAY_BLOCK_CHARS])
    for _ in range(16):
        updated = _replace_delimiter_spans(cleaned, " ")
        if updated == cleaned or len(updated) >= len(cleaned):
            return updated
        cleaned = updated
    # Deeply nested adversarial fallback: single-pass non-reassembling marker guarantees fixed point
    return _replace_delimiter_spans(cleaned, "[filtered-boundary]")


def _sanitize_holiday_text(raw: Any, max_len: int = 120) -> str:
    """XML-escape and strip system-context delimiter patterns from holiday metadata fields."""
    cleaned = _sanitize_xml_boundary_text(raw, max_len=max(max_len * 4, 1024))
    if not cleaned:
        return ""
    cleaned = neutralize_system_context_delimiters(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()[:max_len]


def _parse_iso_ymd(raw: Any) -> Optional[date]:
    if not raw or not isinstance(raw, str):
        return None
    ymd = raw[:64].strip().split("T")[0].split(" ")[0]
    try:
        return date.fromisoformat(ymd)
    except ValueError:
        return None


def _build_bounded_trip_days_view(itinerary: Dict[str, Any]) -> Dict[str, Any]:
    """Create a bounded shallow view of `itinerary` for `calculate_trip_days` so huge keys or inf cannot DoS/crash."""
    view: Dict[str, Any] = {}
    if isinstance(itinerary.get("start_date"), str):
        view["start_date"] = itinerary["start_date"][:64]
    if isinstance(itinerary.get("end_date"), str):
        view["end_date"] = itinerary["end_date"][:64]

    raw_td = itinerary.get("total_days")
    if raw_td is not None and not isinstance(raw_td, bool):
        if isinstance(raw_td, int):
            if 1 <= raw_td <= MAX_TRIP_DAYS:
                view["total_days"] = raw_td
            elif raw_td > MAX_TRIP_DAYS:
                view["total_days"] = MAX_TRIP_DAYS
        elif isinstance(raw_td, float) and math.isfinite(raw_td):
            if raw_td >= 1:
                view["total_days"] = min(MAX_TRIP_DAYS, int(raw_td))
        elif isinstance(raw_td, str):
            s_td = raw_td.strip()
            if s_td and len(s_td) <= 10 and s_td.isascii() and s_td.isdigit():
                view["total_days"] = min(MAX_TRIP_DAYS, int(s_td))

    raw_dl = itinerary.get("daily_locations")
    if raw_dl is None and isinstance(itinerary.get("content"), dict):
        raw_dl = itinerary["content"].get("daily_locations")
    if isinstance(raw_dl, dict):
        bounded_dl: Dict[str, Any] = {}
        for scanned, (k, v) in enumerate(raw_dl.items()):
            if scanned >= _MAX_DAILY_LOCATIONS_SCAN:
                break
            if isinstance(k, bool) or not isinstance(k, (int, str)):
                continue
            if isinstance(k, int):
                if 1 <= k <= MAX_TRIP_DAYS:
                    bounded_dl[str(k)] = v
            else:
                k_s = k.strip()
                if k_s and len(k_s) <= 10 and k_s.isascii() and k_s.isdigit():
                    k_i = int(k_s)
                    if 1 <= k_i <= MAX_TRIP_DAYS:
                        bounded_dl[k_s] = v
        if bounded_dl:
            view["daily_locations"] = bounded_dl
    elif isinstance(raw_dl, list):
        view["daily_locations"] = raw_dl[:MAX_TRIP_DAYS]
    return view


def get_trip_holidays_for_range(
    start_date_str: Optional[str],
    end_date_str: Optional[str],
    daily_countries: Dict[int, Optional[str]],
    *,
    total_days: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Expand `start_date..end_date` (via helpers.py SSOT) and return overlapping public holidays
    for each day `1..num_days` matched to that day's resolved `country_spec`.
    """
    if not isinstance(daily_countries, dict):
        return []
    start_d = _parse_iso_ymd(start_date_str)
    if start_d is None:
        return []

    span = parse_trip_date_span({"start_date": start_date_str, "end_date": end_date_str})
    if span > 0:
        num_days = min(MAX_TRIP_DAYS, span)
    elif isinstance(total_days, int) and not isinstance(total_days, bool) and total_days >= 1:
        num_days = min(MAX_TRIP_DAYS, total_days)
    else:
        num_days = 1

    # Cache lookup map per (year, country_spec)
    year_country_index: Dict[Tuple[int, str], Dict[str, Dict[str, Any]]] = {}
    hits: List[Dict[str, Any]] = []

    for day_num in range(1, num_days + 1):
        try:
            target_d = start_d + timedelta(days=day_num - 1)
        except OverflowError:
            break
        if target_d.year < MIN_HOLIDAY_YEAR or target_d.year > MAX_HOLIDAY_YEAR:
            continue
        spec = daily_countries.get(day_num)
        if not isinstance(spec, str) or not spec.strip():
            continue

        idx_key = (target_d.year, spec)
        if idx_key not in year_country_index:
            try:
                cc, sub = parse_country_spec(spec)
                data = get_public_holidays(target_d.year, cc, sub)
                raw_holidays = data.get("holidays", []) if isinstance(data, dict) else []
                year_country_index[idx_key] = {
                    h["date"]: h
                    for h in (raw_holidays if isinstance(raw_holidays, list) else [])
                    if isinstance(h, dict) and h.get("date")
                }
            except ValueError:
                year_country_index[idx_key] = {}

        iso_str = target_d.isoformat()
        matched = year_country_index[idx_key].get(iso_str)
        if matched:
            hits.append(
                {
                    "day_number": day_num,
                    "date": iso_str,
                    "country_spec": spec,
                    **matched,
                }
            )

    return hits


def build_itinerary_holidays_context(
    itinerary: Optional[Dict[str, Any]],
    locale: str = "zh",
) -> str:
    """
    0ms in-memory holiday context block for `main.py` (`format_itinerary_context()`).
    Covers 0-activity new trips, cross-year ranges, and multi-country itineraries.
    """
    if not isinstance(itinerary, dict):
        return ""
    start_str = itinerary.get("start_date")
    if not _parse_iso_ymd(start_str):
        return ""

    end_str = itinerary.get("end_date")
    date_span = parse_trip_date_span(itinerary)
    if date_span > 0:
        total_days = min(MAX_TRIP_DAYS, date_span)
    else:
        try:
            raw_total = calculate_trip_days(_build_bounded_trip_days_view(itinerary))
        except (ValueError, TypeError, OverflowError):
            raw_total = 1
        if isinstance(raw_total, int) and not isinstance(raw_total, bool) and raw_total >= 1:
            total_days = min(MAX_TRIP_DAYS, raw_total)
        else:
            total_days = 1

    daily_countries = resolve_trip_daily_countries(itinerary, total_days)
    hits = get_trip_holidays_for_range(
        start_str,
        end_str,
        daily_countries,
        total_days=total_days,
    )
    if not hits:
        return ""

    is_en = bool(locale and str(locale).strip().lower().startswith("en"))
    if is_en:
        lines = [
            "[HOLIDAYS] **Local Public Holidays During Trip:**",
            "(Factor closures, shortened hours, crowds, and advance reservations into recommendations.)",
        ]
    else:
        lines = [
            "[HOLIDAYS] **行程期間當地國定假日:**",
            "（規劃或回答建議時，請主動提醒可能的景點公休、提早打烊、交通壅塞與熱門餐廳預訂風險。）",
        ]

    for hit in hits:
        raw_label = hit.get("display_name_en") if is_en else hit.get("display_name_zh")
        safe_label = _sanitize_holiday_text(raw_label or hit.get("name") or "", max_len=120)
        safe_spec = _sanitize_holiday_text(hit.get("country_spec") or "", max_len=16)
        safe_date = _sanitize_holiday_text(hit.get("date") or "", max_len=16)
        if not safe_label:
            continue
        lines.append(f"- Day {hit['day_number']} ({safe_date}, {safe_spec}): {safe_label}")

    if len(lines) <= 2:
        return ""
    return neutralize_system_context_delimiters("\n".join(lines) + "\n")


def build_single_day_holiday_context(
    *,
    start_date_str: Optional[str],
    day_num: int,
    daily_locations: Any = None,
    activities: Optional[List[Dict[str, Any]]] = None,
    trip_title: Optional[str] = None,
    flight_info: Any = None,
    locale: str = "zh",
) -> str:
    """
    0ms single-day public holiday context for 2-stage `/ai-review` (`routers/ai.py`).
    Uses ONLY Rule-1 filtered `activities` (never `raw_activities`).
    Returns empty string if date/country cannot be resolved or date is not a holiday.
    """
    if isinstance(day_num, bool) or not isinstance(day_num, int) or day_num < 1 or day_num > MAX_TRIP_DAYS:
        return ""
    start_d = _parse_iso_ymd(start_date_str)
    if start_d is None:
        return ""
    try:
        target_d = start_d + timedelta(days=day_num - 1)
    except OverflowError:
        return ""
    if target_d.year < MIN_HOLIDAY_YEAR or target_d.year > MAX_HOLIDAY_YEAR:
        return ""

    bounded_activities = activities[:_MAX_ACTIVITIES_SCAN] if isinstance(activities, list) else None
    country_spec = resolve_day_country_spec(
        day_num=day_num,
        daily_locations=daily_locations,
        activities=bounded_activities,
        trip_title=trip_title,
        flight_info=flight_info,
    )
    # Sparse fallback: nearest resolved day inside daily_locations (never defaults to Tokyo)
    if country_spec is None and isinstance(daily_locations, dict):
        candidates: List[Tuple[int, str]] = []
        for scanned, (k, v) in enumerate(daily_locations.items()):
            if scanned >= _MAX_DAILY_LOCATIONS_SCAN:
                break
            if isinstance(k, bool) or not isinstance(k, (int, str)):
                continue
            if isinstance(k, int):
                k_int = k
            else:
                k_str = k.strip()
                if not k_str or len(k_str) > 10 or not (k_str.isascii() and k_str.isdigit()):
                    continue
                k_int = int(k_str)
            if 1 <= k_int <= MAX_TRIP_DAYS:
                cc = _infer_country_from_daily_loc(v if isinstance(v, dict) else None)
                if cc:
                    candidates.append((k_int, cc))
        if candidates:
            _, country_spec = min(candidates, key=lambda pair: (abs(pair[0] - day_num), pair[0]))

    if not country_spec:
        return ""

    try:
        cc, sub = parse_country_spec(country_spec)
        data = get_public_holidays(target_d.year, cc, sub)
    except ValueError:
        return ""

    iso_str = target_d.isoformat()
    raw_holidays = data.get("holidays", []) if isinstance(data, dict) else []
    matched = next(
        (h for h in (raw_holidays if isinstance(raw_holidays, list) else []) if isinstance(h, dict) and h.get("date") == iso_str),
        None,
    )
    if not matched:
        return ""

    is_en = bool(locale and str(locale).strip().lower().startswith("en"))
    raw_name = matched.get("display_name_en") if is_en else matched.get("display_name_zh")
    safe_name = _sanitize_holiday_text(raw_name or matched.get("name") or "", max_len=120)
    safe_spec = _sanitize_holiday_text(country_spec, max_len=16)
    if not safe_name:
        return ""

    if is_en:
        return (
            f"Date {iso_str} ({safe_spec}) is a local public holiday: {safe_name}. "
            "Check for museum/shop closures, early closing hours, heavy crowds, and transit delays."
        )
    return (
        f"當日 {iso_str}（{safe_spec}）為當地國定假日：{safe_name}。"
        "請評估景點或博物館可能公休、提早打烊、熱門排隊人潮與交通壅塞風險。"
    )


# ==============================================================================
# 🗓️ C4: Prompt / Wizard XML / Deep Research Date Range & Holiday Context (0ms)
# ==============================================================================

_PROMPT_SCAN_MAX_LEN = 16384
_PROMPT_HOLIDAY_MAX_DAYS = 30

_XML_DEST_TAG_RE = re.compile(r"<destination>\s*([^\s<](?:[^<]{0,198}[^\s<])?)\s*</destination>", re.IGNORECASE)
_XML_START_DATE_TAG_RE = re.compile(r"<start_date>\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*</start_date>", re.IGNORECASE)
_XML_END_DATE_TAG_RE = re.compile(r"<end_date>\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*</end_date>", re.IGNORECASE)
_XML_TOTAL_DAYS_TAG_RE = re.compile(r"<total_days>\s*(\d{1,3})\s*</total_days>", re.IGNORECASE)

_BOOKING_DATES_RANGE_RE = re.compile(
    r"\bDates:\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*(?:~|～|—|–|-|\bto\b|至|到)\s*(\d{4})-(\d{1,2})-(\d{1,2})\b",
    re.IGNORECASE,
)
_BOOKING_FLIGHT_RE = re.compile(r"\bFlight:\s*[A-Za-z]{3}\s*(?:->|→)\s*([A-Za-z]{3})\b")

_EXPLICIT_YMD_TO_YMD_RE = re.compile(
    r"(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?\s*(?:~|～|—|–|-|至|到|\bto\b)\s*(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?",
    re.IGNORECASE,
)
_EXPLICIT_YMD_TO_MD_RE = re.compile(
    r"(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?\s*(?:~|～|—|–|-|至|到|\bto\b)\s*(\d{1,2})[-/月.](\d{1,2})日?(?!\d)",
    re.IGNORECASE,
)
_EXPLICIT_YMD_TO_D_RE = re.compile(
    r"(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?\s*(?:~|～|—|–|-|至|到|\bto\b)\s*(\d{1,2})\s*(?:日|號)(?!\d)",
    re.IGNORECASE,
)
_EXPLICIT_SINGLE_YMD_RE = re.compile(r"(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?")
_DURATION_DAYS_RE = re.compile(r"(?<!\d)(?:共\s*)?(\d{1,3})\s*(?:天|日遊|\bdays?\b)", re.IGNORECASE)


def _valid_date_in_window(y: int, m: int, d: int) -> Optional[date]:
    if y < MIN_HOLIDAY_YEAR or y > MAX_HOLIDAY_YEAR:
        return None
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _finalize_clamped_range(start_d: date, end_d: date) -> Optional[Tuple[str, str]]:
    if end_d < start_d:
        return None
    if start_d.year < MIN_HOLIDAY_YEAR or start_d.year > MAX_HOLIDAY_YEAR:
        return None
    max_end = min(
        start_d + timedelta(days=_PROMPT_HOLIDAY_MAX_DAYS - 1),
        date(MAX_HOLIDAY_YEAR, 12, 31),
    )
    clamped_end = min(end_d, max_end)
    return start_d.isoformat(), clamped_end.isoformat()


def extract_date_range_from_text(text: Optional[str]) -> Optional[Tuple[str, str]]:
    """
    線性 O(n) 擷取文字中之明確 4 碼西元年日期區間（掃描上限 16,384 字元）：
    1. XML <start_date> / <end_date> / <total_days>（零改動接通 AiGrillMeWizard）
    2. booking_context `Dates: YYYY-MM-DD ~ YYYY-MM-DD`
    3. 明確 4 碼西元年區間（2020..2035）或單日 + N 天
    無明確 4 碼西元年、非法日曆日（如 2026-02-31）或 end < start 皆嚴格回傳 None；跨度夾限 1..30 天。
    """
    if not text or not isinstance(text, str):
        return None
    raw = text[:_PROMPT_SCAN_MAX_LEN]
    if not raw.strip():
        return None

    # 1. XML <start_date> / <end_date> / <total_days>
    m_xml_start = _XML_START_DATE_TAG_RE.search(raw)
    if m_xml_start:
        start_d = _valid_date_in_window(int(m_xml_start.group(1)), int(m_xml_start.group(2)), int(m_xml_start.group(3)))
        if start_d is None:
            return None
        m_xml_end = _XML_END_DATE_TAG_RE.search(raw)
        if m_xml_end:
            end_d = _valid_date_in_window(int(m_xml_end.group(1)), int(m_xml_end.group(2)), int(m_xml_end.group(3)))
            if end_d is None:
                return None
            return _finalize_clamped_range(start_d, end_d)
        m_xml_days = _XML_TOTAL_DAYS_TAG_RE.search(raw)
        if m_xml_days:
            days_val = max(1, min(_PROMPT_HOLIDAY_MAX_DAYS, int(m_xml_days.group(1))))
            return _finalize_clamped_range(start_d, start_d + timedelta(days=days_val - 1))
        return _finalize_clamped_range(start_d, start_d)

    # 2. Booking context `Dates: YYYY-MM-DD ~ YYYY-MM-DD`
    m_bk = _BOOKING_DATES_RANGE_RE.search(raw)
    if m_bk:
        start_d = _valid_date_in_window(int(m_bk.group(1)), int(m_bk.group(2)), int(m_bk.group(3)))
        end_d = _valid_date_in_window(int(m_bk.group(4)), int(m_bk.group(5)), int(m_bk.group(6)))
        if start_d is None or end_d is None:
            return None
        return _finalize_clamped_range(start_d, end_d)

    # 3a. Explicit YYYY-MM-DD ~ YYYY-MM-DD
    m_full = _EXPLICIT_YMD_TO_YMD_RE.search(raw)
    if m_full:
        start_d = _valid_date_in_window(int(m_full.group(1)), int(m_full.group(2)), int(m_full.group(3)))
        end_d = _valid_date_in_window(int(m_full.group(4)), int(m_full.group(5)), int(m_full.group(6)))
        if start_d is None or end_d is None:
            return None
        return _finalize_clamped_range(start_d, end_d)

    # 3b. Explicit YYYY-MM-DD ~ MM-DD (same year, or Dec -> Jan cross-year rollover)
    m_same_yr = _EXPLICIT_YMD_TO_MD_RE.search(raw)
    if m_same_yr:
        y = int(m_same_yr.group(1))
        m1, d1 = int(m_same_yr.group(2)), int(m_same_yr.group(3))
        m2, d2 = int(m_same_yr.group(4)), int(m_same_yr.group(5))
        start_d = _valid_date_in_window(y, m1, d1)
        end_y = y + 1 if (m1 == 12 and m2 == 1) else y
        end_d = _valid_date_in_window(end_y, m2, d2)
        if start_d is None or end_d is None:
            return None
        return _finalize_clamped_range(start_d, end_d)

    # 3c. Explicit YYYY年M月D日 ~ D日/號 (same month shorthand)
    m_same_mon = _EXPLICIT_YMD_TO_D_RE.search(raw)
    if m_same_mon:
        y = int(m_same_mon.group(1))
        m1, d1 = int(m_same_mon.group(2)), int(m_same_mon.group(3))
        d2 = int(m_same_mon.group(4))
        start_d = _valid_date_in_window(y, m1, d1)
        end_d = _valid_date_in_window(y, m1, d2)
        if start_d is None or end_d is None:
            return None
        return _finalize_clamped_range(start_d, end_d)

    # 3d. Single explicit 4-digit year date + optional N days (prefer duration after date token)
    m_single = _EXPLICIT_SINGLE_YMD_RE.search(raw)
    if m_single:
        start_d = _valid_date_in_window(int(m_single.group(1)), int(m_single.group(2)), int(m_single.group(3)))
        if start_d is None:
            return None
        days_val = 1
        m_dur = _DURATION_DAYS_RE.search(raw[m_single.end():]) or _DURATION_DAYS_RE.search(raw[:m_single.start()])
        if m_dur:
            parsed_days = int(m_dur.group(1))
            if parsed_days >= 1:
                days_val = min(_PROMPT_HOLIDAY_MAX_DAYS, parsed_days)
        return _finalize_clamped_range(start_d, start_d + timedelta(days=days_val - 1))

    return None


def _infer_country_from_long_prompt(text: Optional[str]) -> Optional[str]:
    """
    Bounded O(n) country resolver for prompts up to 16,384 chars without exceeding 3x512-char scans (<5ms):
    1. Head [:512]
    2. 512-char window centered on first explicit 4-digit date token (if beyond head)
    3. Tail [-512:] (where user prompt/destination sits after long preamble)
    """
    if not text or not isinstance(text, str):
        return None
    raw = text.strip()[:_PROMPT_SCAN_MAX_LEN]
    if not raw:
        return None
    cc = infer_country_from_text(raw[:512])
    if cc or len(raw) <= 512:
        return cc
    m_date = _EXPLICIT_SINGLE_YMD_RE.search(raw)
    if m_date and m_date.start() >= 256:
        win_start = max(0, m_date.start() - 256)
        cc = infer_country_from_text(raw[win_start:win_start + 512])
        if cc:
            return cc
    return infer_country_from_text(raw[-512:])


def _extract_xml_destination_tag(text: Optional[str]) -> Optional[str]:
    if not text or not isinstance(text, str):
        return None
    m = _XML_DEST_TAG_RE.search(text[:_PROMPT_SCAN_MAX_LEN])
    if not m:
        return None
    val = m.group(1).strip()
    return val or None


def _normalize_optional_country_spec(raw_cc: Any) -> Optional[str]:
    if not isinstance(raw_cc, str) or not raw_cc.strip():
        return None
    try:
        cc, sub = parse_country_spec(raw_cc)
        return f"{cc}-{sub}" if sub else cc
    except ValueError:
        return None


def _infer_country_from_pre_anchor_coords(pre_anchor: Any) -> Optional[str]:
    if not isinstance(pre_anchor, dict):
        return None
    lat = pre_anchor.get("lat")
    lng = pre_anchor.get("lng")
    cc = infer_country_from_coords_safe(lat, lng)
    if cc:
        return cc
    city_anchors = pre_anchor.get("city_anchors")
    if isinstance(city_anchors, list):
        for entry in city_anchors[:16]:
            if isinstance(entry, dict):
                ca_cc = infer_country_from_coords_safe(entry.get("lat"), entry.get("lng"))
                if ca_cc:
                    return ca_cc
    return None


def build_prompt_holidays_context(
    *,
    prompt: Optional[str] = None,
    destination: Optional[str] = None,
    booking_context: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    pre_anchor: Any = None,
    locale: str = "zh",
    is_trip_generation: Optional[bool] = None,
) -> str:
    """
    0ms 純本地國定假日上下文建構器（供 `/api/ai/generate-trip*` 與 `/api/agents/research*` 使用）：
    - 行程生成（is_trip_generation=True 或傳入 pre_anchor）：XML <destination> ➔ pre_anchor 座標/city_anchors (保 GB-SCT/GB-NIR/HK/MO) ➔ prompt ➔ pre_anchor.region/country
    - 深度研究（is_trip_generation=False 且無 pre_anchor）：prompt 顯式國家/城市優先 ➔ destination (IATA -> 文字) ➔ booking_context
    - 日期無明確 4 碼西元年或無法判國時回傳空字串；嚴守 AD-313 與雙重分隔符中和。
    """
    trip_gen_mode = bool(pre_anchor is not None) if is_trip_generation is None else bool(is_trip_generation)

    # 1. Resolve date range
    # - 深度研究 (not trip_gen_mode)：若 prompt 自身明確帶 4 碼西元年日期，優先採用，避免被背景行程日期蓋過
    # - 行程生成 (trip_gen_mode)：顯式 start_date/end_date 參數優先，其次 prompt / XML，最後 booking_context
    def _resolve_explicit_date_params() -> Tuple[Optional[Tuple[str, str]], bool]:
        if start_date and isinstance(start_date, str) and start_date.strip():
            start_d = _parse_iso_ymd(start_date)
            if start_d is None or not (MIN_HOLIDAY_YEAR <= start_d.year <= MAX_HOLIDAY_YEAR):
                return None, True
            if end_date and isinstance(end_date, str) and end_date.strip():
                end_d = _parse_iso_ymd(end_date)
                if end_d is None:
                    return None, True
                clamped = _finalize_clamped_range(start_d, end_d)
                return clamped, clamped is None
            days_val = 1
            if isinstance(prompt, str):
                m_td = _XML_TOTAL_DAYS_TAG_RE.search(prompt[:_PROMPT_SCAN_MAX_LEN])
                if m_td:
                    days_val = max(1, min(_PROMPT_HOLIDAY_MAX_DAYS, int(m_td.group(1))))
            clamped = _finalize_clamped_range(start_d, start_d + timedelta(days=days_val - 1))
            return clamped, clamped is None
        return None, False

    date_range: Optional[Tuple[str, str]] = None
    if not trip_gen_mode:
        date_range = extract_date_range_from_text(prompt)
        if date_range is None:
            explicit_range, explicit_invalid = _resolve_explicit_date_params()
            if explicit_invalid:
                return ""
            date_range = explicit_range
        if date_range is None:
            date_range = extract_date_range_from_text(booking_context)
    else:
        explicit_range, explicit_invalid = _resolve_explicit_date_params()
        if explicit_invalid:
            return ""
        date_range = explicit_range
        if date_range is None:
            date_range = extract_date_range_from_text(prompt)
        if date_range is None:
            date_range = extract_date_range_from_text(booking_context)
    if date_range is None:
        return ""

    resolved_start, resolved_end = date_range
    start_d_obj = _parse_iso_ymd(resolved_start)
    end_d_obj = _parse_iso_ymd(resolved_end)
    if start_d_obj is None or end_d_obj is None or end_d_obj < start_d_obj:
        return ""

    # 2. Resolve country spec
    country_spec: Optional[str] = None
    xml_dest = _extract_xml_destination_tag(prompt)

    if trip_gen_mode:
        # Trip generation priority: XML <destination> -> pre_anchor coords (preserves GB-SCT/GB-NIR/HK/MO) -> prompt -> destination -> pre_anchor region/country
        if xml_dest:
            country_spec = infer_country_from_iata(xml_dest) or infer_country_from_text(xml_dest)
        if not country_spec:
            country_spec = _infer_country_from_pre_anchor_coords(pre_anchor)
        if not country_spec and prompt:
            country_spec = _infer_country_from_long_prompt(prompt)
        if not country_spec and destination:
            country_spec = infer_country_from_iata(destination) or infer_country_from_text(destination)
        if not country_spec and isinstance(pre_anchor, dict):
            region_val = pre_anchor.get("region")
            if isinstance(region_val, str) and region_val.strip():
                country_spec = infer_country_from_text(region_val)
            if not country_spec:
                country_spec = _normalize_optional_country_spec(pre_anchor.get("country"))
    else:
        # Deep research priority: explicit country/city in prompt FIRST -> destination (IATA -> text) -> booking_context
        if xml_dest:
            country_spec = infer_country_from_iata(xml_dest) or infer_country_from_text(xml_dest)
        if not country_spec and prompt:
            country_spec = _infer_country_from_long_prompt(prompt)
        if not country_spec and destination:
            country_spec = infer_country_from_iata(destination) or infer_country_from_text(destination)
        if not country_spec and booking_context:
            country_spec = infer_country_from_text(booking_context)
            if not country_spec and isinstance(booking_context, str):
                m_flt = _BOOKING_FLIGHT_RE.search(booking_context[:_PROMPT_SCAN_MAX_LEN])
                if m_flt:
                    country_spec = infer_country_from_iata(m_flt.group(1))

    if not country_spec:
        return ""

    total_days = min(_PROMPT_HOLIDAY_MAX_DAYS, max(1, (end_d_obj - start_d_obj).days + 1))
    daily_countries = {d: country_spec for d in range(1, total_days + 1)}
    hits = get_trip_holidays_for_range(
        resolved_start,
        resolved_end,
        daily_countries,
        total_days=total_days,
    )
    if not hits:
        return ""

    is_en = bool(locale and str(locale).strip().lower().startswith("en"))
    if is_en:
        lines = [
            "[HOLIDAYS] **Local Public Holidays During Target Dates:**",
            "(Account for attraction/museum closures, shortened hours, crowds, surge pricing, and advance booking requirements.)",
        ]
    else:
        lines = [
            "[HOLIDAYS] **目標日期期間當地國定假日：**",
            "（規劃行程或深度研究時，請主動納入景點／博物館公休、提早打烊、連假人潮、票價波動與提前預訂風險。）",
        ]

    for hit in hits:
        raw_label = hit.get("display_name_en") if is_en else hit.get("display_name_zh")
        safe_label = _sanitize_holiday_text(raw_label or hit.get("name") or "", max_len=120)
        safe_spec = _sanitize_holiday_text(hit.get("country_spec") or "", max_len=16)
        safe_date = _sanitize_holiday_text(hit.get("date") or "", max_len=16)
        if not safe_label:
            continue
        lines.append(f"- Day {hit['day_number']} ({safe_date}, {safe_spec}): {safe_label}")

    if len(lines) <= 2:
        return ""

    print(f"🗓️ [Holiday] injected country={country_spec} range={resolved_start}..{resolved_end} hits={len(lines) - 2}")
    return neutralize_system_context_delimiters("\n".join(lines) + "\n")

