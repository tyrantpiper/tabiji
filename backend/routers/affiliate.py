# -*- coding: utf-8 -*-
"""
🛡️ Tabiji Affiliate Gateway Router
Provides cloaked 302 redirection & direct Travelpayouts attribution URL builder
for travel booking partners (Klook, KKday, Booking, Trip.com).
Defends against Open Redirect and SSRF attacks with strict partner domain whitelisting.
"""

import os
import re
import urllib.parse
from typing import Optional
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from utils.limiter import limiter, get_public_ip_rate_limit_key

router = APIRouter(prefix="/go", tags=["affiliate"])

BANNED_TP_MARKERS = frozenset({"602410"})
_TRS_RE = re.compile(r"^\d{1,12}$")
_SUB_ID_CLEAN_RE = re.compile(r"[^A-Za-z0-9_-]+")
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f-\x9f\ufffd]")
_INTERNAL_QUERY_PARAMS = frozenset({"sub_id", "item", "query", "destination", "service_type", "lang"})

MAX_TARGET_LENGTH = 512
MAX_QUERY_LENGTH = 1024
MAX_UNQUOTE_ROUNDS = 5


def _read_first_valid_env(names: tuple[str, ...], *, banned: frozenset[str] = frozenset()) -> str:
    """Loop over candidate env vars, stripping whitespace and skipping empty/banned values."""
    for name in names:
        val = (os.getenv(name) or "").strip()
        if val and val not in banned:
            return val
    return ""


TP_MARKER = _read_first_valid_env(("NEXT_PUBLIC_TP_MARKER", "TP_MARKER"), banned=BANNED_TP_MARKERS)
_INITIAL_TP_MARKER = TP_MARKER
BOOKING_AID = _read_first_valid_env(("NEXT_PUBLIC_BOOKING_AID", "BOOKING_AID"))
_INITIAL_BOOKING_AID = BOOKING_AID
TRIP_ALLIANCE_ID = _read_first_valid_env(("NEXT_PUBLIC_TRIP_ALLIANCEID", "TRIP_ALLIANCEID"))
_INITIAL_TRIP_ALLIANCE_ID = TRIP_ALLIANCE_ID
TRIP_SID = _read_first_valid_env(("NEXT_PUBLIC_TRIP_SID", "TRIP_SID"))
_INITIAL_TRIP_SID = TRIP_SID

# Chrome-verified Trip.com numeric cityId map (25 cities; exact city names only — Okinawa maps to Naha 92573)
TRIP_COM_CITY_ID_MAP = {
    # Japan (7)
    "東京": 228, "tokyo": 228,
    "大阪": 219, "osaka": 219,
    "京都": 734, "kyoto": 734,
    "沖繩": 92573, "那霸": 92573, "okinawa": 92573, "naha": 92573,
    "札幌": 641, "sapporo": 641,
    "福岡": 248, "fukuoka": 248,
    "名古屋": 360, "nagoya": 360,
    # South Korea (3)
    "首爾": 274, "seoul": 274,
    "釜山": 253, "busan": 253,
    "濟州": 737, "濟州島": 737, "jeju": 737,
    # Southeast Asia & Hong Kong (6)
    "曼谷": 359, "bangkok": 359,
    "清邁": 623, "chiang mai": 623,
    "新加坡": 73, "singapore": 73,
    "香港": 58, "hong kong": 58,
    "峴港": 1356, "da nang": 1356, "danang": 1356,
    "河內": 286, "hanoi": 286,
    # Europe (7)
    "巴黎": 192, "paris": 192,
    "倫敦": 338, "london": 338,
    "羅馬": 343, "rome": 343,
    "米蘭": 361, "milan": 361,
    "威尼斯": 688, "venice": 688,
    "佛羅倫斯": 687, "florence": 687,
    "蘇黎世": 434, "zurich": 434,
    # Americas (2)
    "紐約": 633, "new york": 633,
    "洛杉磯": 347, "los angeles": 347,
}

_EUROPE_TRAIN_RE = re.compile(
    r"義大利|法國|英國|德國|瑞士|西班牙|歐洲|奧地利|荷蘭|比利時|捷克|"
    r"羅馬|米蘭|威尼斯|佛羅倫斯|拿坡里|巴黎|尼斯|倫敦|愛丁堡|蘇黎世|日內瓦|慕尼黑|柏林|法蘭克福|馬德里|巴塞隆納|阿姆斯特丹|維也納|布拉格|"
    r"\b(?:Italy|France|UK|United Kingdom|Germany|Switzerland|Spain|Europe|Austria|Netherlands|Belgium|Czech|"
    r"Rome|Milan|Venice|Florence|Naples|Paris|Nice|London|Edinburgh|Zurich|Geneva|Munich|Berlin|Frankfurt|Madrid|Barcelona|Amsterdam|Vienna|Prague)\b",
    re.IGNORECASE,
)

ALLOWED_AFFILIATE_PARTNERS = {
    "klook": "https://www.klook.com/zh-TW/",
    "kkday": "https://www.kkday.com/zh-tw",
    "booking": "https://www.booking.com/",
    "tripcom": "https://www.trip.com/",
}

ALLOWED_REDIRECT_HOSTS = frozenset({
    "tp.media",
    "www.klook.com",
    "www.kkday.com",
    "www.booking.com",
    "www.trip.com",
    "tw.trip.com",
})

# Explicit single space instead of \s (blocks \r/\n/\t/\v/\f) + safe attraction punctuation ()',:
PARAM_REGEX = re.compile(r"^[\w\-\./\?=&%~+ ()',:]+$", re.UNICODE)
UUID_REGEX = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', re.IGNORECASE)


def _get_effective_tp_marker() -> str:
    """動態讀取有效 Travelpayouts Marker：迴圈跳過空白與封禁碼 602410，杜絕 import-time 殘留遮蔽。"""
    if TP_MARKER != _INITIAL_TP_MARKER:
        patched = (TP_MARKER or "").strip()
        return "" if not patched or patched in BANNED_TP_MARKERS else patched
    return _read_first_valid_env(("NEXT_PUBLIC_TP_MARKER", "TP_MARKER"), banned=BANNED_TP_MARKERS)


def _get_effective_tp_trs() -> str:
    """動態讀取並嚴格校驗 Travelpayouts trs (僅接受 1-12 位純數字，避免全站 HTTP 400)。"""
    for env_name in ("NEXT_PUBLIC_TP_TRS", "TP_TRS"):
        val = (os.getenv(env_name) or "").strip()
        if val and _TRS_RE.match(val):
            return val
    return ""


def _get_effective_booking_aid() -> str:
    if BOOKING_AID != _INITIAL_BOOKING_AID:
        return (BOOKING_AID or "").strip()
    return _read_first_valid_env(("NEXT_PUBLIC_BOOKING_AID", "BOOKING_AID"))


def _get_effective_trip_alliance() -> tuple[str, str]:
    aid = (
        (TRIP_ALLIANCE_ID or "").strip()
        if TRIP_ALLIANCE_ID != _INITIAL_TRIP_ALLIANCE_ID
        else _read_first_valid_env(("NEXT_PUBLIC_TRIP_ALLIANCEID", "TRIP_ALLIANCEID"))
    )
    sid = (
        (TRIP_SID or "").strip()
        if TRIP_SID != _INITIAL_TRIP_SID
        else _read_first_valid_env(("NEXT_PUBLIC_TRIP_SID", "TRIP_SID"))
    )
    return aid, sid


def _fixed_point_unquote(value: str, max_rounds: int = MAX_UNQUOTE_ROUNDS) -> tuple[str, bool]:
    """Bounded multi-round percent decoding; returns (decoded, converged) to reject >max_rounds nested encoding."""
    cur = value
    for _ in range(max_rounds):
        nxt = urllib.parse.unquote(cur)
        if nxt == cur:
            return cur, True
        cur = nxt
    return cur, urllib.parse.unquote(cur) == cur


def _has_unsafe_redirect_tokens(raw: str, decoded: str, *, block_traversal: bool = False) -> bool:
    """Check both raw and fully-decoded strings for control chars, scheme/protocol/userinfo injection, traversal, and path query/fragment injection."""
    for candidate in (raw, decoded):
        if _CONTROL_CHAR_RE.search(candidate):
            return True
        if "://" in candidate or "//" in candidate or "\\" in candidate or "@" in candidate:
            return True
        if block_traversal and (".." in candidate or "?" in candidate or "#" in candidate):
            return True
    return False


def _strip_internal_query_params(raw_query: str) -> str:
    """Strip Tabiji internal routing/attribution params before forwarding query strings to partner paths."""
    if not raw_query:
        return ""
    pairs = urllib.parse.parse_qsl(raw_query, keep_blank_values=False)
    filtered = [(k, v) for k, v in pairs if k.lower() not in _INTERNAL_QUERY_PARAMS]
    return urllib.parse.urlencode(filtered)


def resolve_tripcom_city_id(query: Optional[str]) -> Optional[int]:
    """解析 Trip.com Chrome 實測驗證數字 cityId（ASCII 鍵採單詞邊界，防子字串誤判）。"""
    if not query:
        return None
    cleaned = query.strip().lower()
    if not cleaned:
        return None
    if cleaned in TRIP_COM_CITY_ID_MAP:
        return TRIP_COM_CITY_ID_MAP[cleaned]
    for key, cid in sorted(TRIP_COM_CITY_ID_MAP.items(), key=lambda kv: len(kv[0]), reverse=True):
        if key.isascii():
            if re.search(rf"(?<![a-z]){re.escape(key)}(?![a-z])", cleaned):
                return cid
        elif key in cleaned:
            return cid
    return None


def sanitize_activity_query(destination: Optional[str] = None, activity_name: Optional[str] = None) -> str:
    """🛡️ 智慧複合查詢消毒器 (與前端 affiliate-config.ts sanitizeActivityQuery 對齊，防止重複疊詞)"""
    clean_dest = (destination or "").strip()
    clean_act = (activity_name or "").strip()
    if not clean_act:
        return clean_dest
    if not clean_dest or UUID_REGEX.match(clean_dest):
        return clean_act
    if clean_dest.lower() in clean_act.lower() or clean_act.lower() in clean_dest.lower():
        return clean_act
    return f"{clean_dest} {clean_act}"


def build_tp_media_url(
    marker: str,
    program_id: int,
    target_url: str,
    sub_id: str = "",
    trs: Optional[str] = None,
    campaign_id: Optional[int] = None,
) -> str:
    """建構官方 Travelpayouts tp.media 追蹤跳轉網址（支援 dot-syntax marker.sub_id + 雙帶 &sub_id= + trs 校驗，無效/封禁 marker 直連原址）"""
    clean_marker = (marker or "").strip()
    if not clean_marker or clean_marker in BANNED_TP_MARKERS:
        return target_url
    clean_sub = _SUB_ID_CLEAN_RE.sub("", (sub_id or "").strip())[:64]
    full_marker = f"{clean_marker}.{clean_sub}" if clean_sub else clean_marker
    encoded_marker = urllib.parse.quote(full_marker, safe=".")
    encoded_target = urllib.parse.quote(target_url, safe="")

    url = f"https://tp.media/r?marker={encoded_marker}&p={program_id}&u={encoded_target}"
    raw_trs = (trs if trs is not None else _get_effective_tp_trs()).strip()
    if raw_trs and _TRS_RE.match(raw_trs):
        url += f"&trs={raw_trs}"
    if campaign_id is not None:
        url += f"&campaign_id={int(campaign_id)}"
    if clean_sub:
        url += f"&sub_id={urllib.parse.quote(clean_sub, safe='')}"
    return url


def build_legacy_tp_url(marker: str, server_id: str, promo_id: int, target_url: str) -> str:
    """建構 Travelpayouts cXXX 傳統追蹤跳轉網址（缺省或封禁 marker 時安全回退直連原址）"""
    clean_marker = (marker or "").strip()
    if not clean_marker or clean_marker in BANNED_TP_MARKERS:
        return target_url
    encoded_marker = urllib.parse.quote(clean_marker, safe=".")
    encoded_target = urllib.parse.quote(target_url, safe="")
    return (
        f"https://{server_id}.travelpayouts.com/click?"
        f"shmarker={encoded_marker}&promo_id={promo_id}&source_type=customlink&type=click&custom_url={encoded_target}"
    )


def build_affiliate_url(
    partner: str,
    target_id: str = "",
    item: Optional[str] = None,
    destination: Optional[str] = None,
    raw_query: str = "",
    sub_id: str = "",
    lang: str = "zh",
    service_type: Optional[str] = None,
) -> str:
    """
    統一產生與前端 UI 訂購中心 (frontend/lib/affiliate-config.ts) 100% 一致的真實分潤連結。
    """
    p_key = (partner or "klook").strip().lower()
    clean_target = (target_id or "").strip()
    is_uuid_or_empty = (not clean_target) or bool(UUID_REGEX.match(clean_target))

    # 解析搜尋關鍵字
    item_val = (item or "").strip()
    dest_val = (destination or "").strip()
    if not dest_val and not is_uuid_or_empty and "/" not in clean_target:
        dest_val = clean_target

    combined_query = sanitize_activity_query(dest_val, item_val)
    active_marker = _get_effective_tp_marker()
    clean_sub = _SUB_ID_CLEAN_RE.sub("", (sub_id or "").strip())[:64]
    forwarded_query = _strip_internal_query_params(raw_query)
    is_en = (lang or "").strip().lower().startswith("en")

    if p_key == "klook":
        klook_lang = "en-US" if is_en else "zh-TW"
        if "/" in clean_target and not is_uuid_or_empty:
            target_url = f"https://www.klook.com/{klook_lang}/{clean_target.lstrip('/')}"
            if forwarded_query:
                sep = "&" if "?" in target_url else "?"
                target_url = f"{target_url}{sep}{forwarded_query}"
        elif combined_query:
            target_url = f"https://www.klook.com/{klook_lang}/search/result/?query={urllib.parse.quote(combined_query)}"
        else:
            target_url = f"https://www.klook.com/{klook_lang}/"
            if forwarded_query:
                target_url = f"{target_url}?{forwarded_query}"
        return build_tp_media_url(active_marker, 4110, target_url, sub_id=clean_sub)

    if p_key == "kkday":
        kkday_lang = "en" if is_en else "zh-tw"
        if "/" in clean_target and not is_uuid_or_empty:
            target_url = f"https://www.kkday.com/{kkday_lang}/{clean_target.lstrip('/')}"
            if forwarded_query:
                sep = "&" if "?" in target_url else "?"
                target_url = f"{target_url}{sep}{forwarded_query}"
        elif combined_query:
            target_url = f"https://www.kkday.com/{kkday_lang}/product/productlist?keyword={urllib.parse.quote(combined_query)}"
        else:
            target_url = f"https://www.kkday.com/{kkday_lang}"
            if forwarded_query:
                target_url = f"{target_url}?{forwarded_query}"
        return build_tp_media_url(active_marker, 9074, target_url, sub_id=clean_sub)

    if p_key == "booking":
        if combined_query:
            target_url = f"https://www.booking.com/searchresults.html?ss={urllib.parse.quote(combined_query)}"
        elif not is_uuid_or_empty:
            target_url = f"https://www.booking.com/{clean_target.lstrip('/')}"
        else:
            target_url = "https://www.booking.com/"
        booking_aid = _get_effective_booking_aid()
        if booking_aid:
            sep = "&" if "?" in target_url else "?"
            label_val = f"tabidachi_{clean_sub}" if clean_sub else "tabidachi_mcp"
            return f"{target_url}{sep}aid={urllib.parse.quote(booking_aid)}&label={urllib.parse.quote(label_val)}"
        # Safety Net: c84.travelpayouts.com returns HTTP 400 under active marker; fail open to clean direct URL
        return target_url

    if p_key == "tripcom":
        trip_host = "https://www.trip.com" if is_en else "https://tw.trip.com"
        trip_locale = "en-US" if is_en else "zh-TW"
        svc = (service_type or "").strip().lower()
        if svc == "train":
            is_europe = bool(_EUROPE_TRAIN_RE.search(combined_query or ""))
            train_path = "/trains/europe/" if is_europe else "/trains/"
            target_url = f"{trip_host}{train_path}?locale={trip_locale}&curr=TWD"
        else:
            city_id = resolve_tripcom_city_id(combined_query)
            if city_id is not None:
                target_url = f"{trip_host}/hotels/list?city={city_id}&locale={trip_locale}&curr=TWD"
            else:
                target_url = f"{trip_host}/hotels/?locale={trip_locale}&curr=TWD"

        alliance_id, sid = _get_effective_trip_alliance()
        if alliance_id and sid:
            sep = "&" if "?" in target_url else "?"
            url = f"{target_url}{sep}Allianceid={urllib.parse.quote(alliance_id)}&SID={urllib.parse.quote(sid)}"
            if clean_sub:
                url += f"&trip_sub1={urllib.parse.quote(clean_sub)}"
            return url
        # Safety Net (Q4): c121.travelpayouts.com returns HTTP 400; fail open to clean Trip.com URL
        return target_url

    raise HTTPException(status_code=400, detail="Disallowed affiliate partner")


@router.get("/{partner}")
@router.get("/{partner}/{target_id:path}")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def redirect_to_partner(partner: str, request: Request, target_id: str = ""):
    """
    分潤跳轉遮罩端點：
    防範 Open Redirect 漏洞，限制僅能跳轉至合作夥伴已授權之 Travelpayouts / 官方分潤網址。
    支援 Unicode 地區路徑與 Query String 安全轉發，並在缺乏目標或傳入內部 UUID 時優雅回退。
    """
    partner_key = (partner or "").strip().lower()
    if partner_key not in ALLOWED_AFFILIATE_PARTNERS:
        raise HTTPException(status_code=400, detail="Disallowed affiliate partner")

    raw_target = target_id or ""
    clean_target = raw_target.strip()

    # 嚴格禁止偽造 scheme、控制字元、雙斜線、反斜線、路徑穿越 (..)、路徑注入 (?/#)、超過 5 輪巢狀編碼與超長參數
    if raw_target:
        decoded_target, target_converged = _fixed_point_unquote(raw_target)
        if (
            len(raw_target) > MAX_TARGET_LENGTH
            or not clean_target
            or not target_converged
            or not PARAM_REGEX.match(clean_target)
            or _has_unsafe_redirect_tokens(raw_target, decoded_target, block_traversal=True)
        ):
            raise HTTPException(status_code=400, detail="Invalid target parameter detected")

    query = request.url.query if request else ""
    if query:
        decoded_query, query_converged = _fixed_point_unquote(query)
        if (
            len(query) > MAX_QUERY_LENGTH
            or not query_converged
            or not PARAM_REGEX.match(query)
            or _has_unsafe_redirect_tokens(query, decoded_query, block_traversal=False)
        ):
            raise HTTPException(status_code=400, detail="Invalid query parameter detected")

    item_param = (request.query_params.get("item") or request.query_params.get("query")) if request else None
    dest_param = request.query_params.get("destination") if request else None
    sub_id_param = request.query_params.get("sub_id") or "" if request else ""
    lang_param = request.query_params.get("lang") or "zh" if request else "zh"
    service_type_param = request.query_params.get("service_type") if request else None

    final_destination = build_affiliate_url(
        partner=partner_key,
        target_id=clean_target,
        item=item_param,
        destination=dest_param,
        raw_query=query,
        sub_id=sub_id_param,
        lang=lang_param,
        service_type=service_type_param,
    )
    parsed_dest = urllib.parse.urlparse(final_destination)
    dest_host = parsed_dest.hostname or ""
    if (
        _CONTROL_CHAR_RE.search(final_destination)
        or parsed_dest.scheme != "https"
        or dest_host not in ALLOWED_REDIRECT_HOSTS
        or parsed_dest.netloc != dest_host
        or not parsed_dest.path.startswith("/")
        or parsed_dest.path.startswith("//")
        or "\\" in parsed_dest.path
        or "\\" in parsed_dest.query
        or parsed_dest.params
        or parsed_dest.fragment
        or "@" in parsed_dest.netloc
    ):
        raise HTTPException(status_code=400, detail="Disallowed redirect destination")

    safe_path = parsed_dest.path.lstrip("/")
    suffix = f"{safe_path}?{parsed_dest.query}" if parsed_dest.query else safe_path
    if dest_host == "tp.media":
        safe_destination = "https://tp.media/" + suffix
    elif dest_host == "www.klook.com":
        safe_destination = "https://www.klook.com/" + suffix
    elif dest_host == "www.kkday.com":
        safe_destination = "https://www.kkday.com/" + suffix
    elif dest_host == "www.booking.com":
        safe_destination = "https://www.booking.com/" + suffix
    elif dest_host == "www.trip.com":
        safe_destination = "https://www.trip.com/" + suffix
    elif dest_host == "tw.trip.com":
        safe_destination = "https://tw.trip.com/" + suffix
    else:
        raise HTTPException(status_code=400, detail="Disallowed redirect destination")
    return RedirectResponse(
        url=safe_destination,
        status_code=302,
        headers={"Cache-Control": "no-store"},
    )

