"""
Partner Trips Router
--------------------
Provides Scheme B (領取閉環) endpoint `POST /api/trips/claim-partner` for `/pt/[slug]`.

Key Invariants (PT-SEC-01 .. PT-SEC-06):
- Zero DB Migration: reuses `itineraries`, `itinerary_items`, `trip_members`.
- `created_by = "PARTNER"` → exempt from user's 3-trip quota and isolated from `SYSTEM` sample trip.
- `share_code = None` → cannot be joined via room code.
- `PT-SEC-02`: Never writes `/pt/[slug]` Cloudinary URLs to `cover_image`, `image_url`,
  `image_urls`, or `preview_metadata` (prevents `webhook_cleanup_cloudinary` destruction).
- `PT-SEC-01`: Per-(user_id, slug) async lock + deterministic `created_at ASC, id ASC` ordering +
  post-insert deduplication rollback + optional `Idempotency-Key`.
- `PT-SEC-03`: Per-user hashed rate limit (`10/minute`) + relaxed shared-WiFi IP guardrail (`120/minute`).
"""

import copy
import hashlib
import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from models.base import validate_cover_image_url
from routers.trips import (
    _contains_private_marker,
    _rollback_created_trip,
    _sanitize_item_links,
    _sanitize_public_sub_items,
    _strip_private_lines,
    resolve_trip_currency,
)
from services.temporal_service import safe_get_zoneinfo
from utils.concurrency import trip_lock
from utils.deps import get_supabase, get_verified_user
from utils.helpers import calculate_trip_days, ensure_user_exists, generate_public_id
from utils.idempotency import get_idempotent_response, store_idempotent_response
from utils.limiter import get_public_ip_rate_limit_key, limiter

logger = logging.getLogger("ryan-travel-api")
router = APIRouter(prefix="/api/trips", tags=["partner-trips"])

_PARTNER_SLUG_RE = re.compile(r"^[a-z0-9-]{1,32}$")
_LINKED_PUBLIC_ID_RE = re.compile(r"^pub_[a-z0-9]{8}$")
_PARTNER_DEDUP_CHUNK_SIZE = 50


class ClaimPartnerTripRequest(BaseModel):
    slug: str = Field(..., min_length=1, max_length=64)
    lang: Optional[Literal["zh", "en", "ja", "ko"]] = None


# ═══════════════════════════════════════════════════════════════════════════════
# 🌙 Partner Itinerary Templates (PT-SEC-02: Zero Cloudinary Asset References)
# ═══════════════════════════════════════════════════════════════════════════════

PARTNER_TRIP_TEMPLATES: Dict[str, Dict[str, Any]] = {
    "fumu": {
        "claimable": True,
        "linked_env": "PARTNER_FUMU_LINKED_PUBLIC_ID",
        "meta": {
            "title": "浮暮咖啡・高醫深夜散步地圖",
            "start_date": "2026-12-25",
            "end_date": "2026-12-25",
            "status": "active",
            "creator_name": "Tabiji × 浮暮咖啡",
            "created_by": "PARTNER",
            "share_code": None,
            "public_id": None,
            "cover_image": None,
            "content": {
                "is_partner": True,
                "partner_slug": "fumu",
                "currency": "TWD",
                "daily_locations": {
                    "1": {
                        "name": "高雄・復興一路 205 巷",
                        "lat": 22.6378855,
                        "lng": 120.3081576,
                    }
                },
            },
        },
        "items": [
            {
                "day_number": 1,
                "time_slot": "19:30",
                "place_name": "熱河一街美食街",
                "category": "food",
                "notes": "晚餐起點，沿吉林街／復興一路往南步行約 11 分鐘（788 m）至 205 巷口。",
                "address": "高雄市三民區熱河一街",
                "location_lat": 22.6427,
                "location_lng": 120.3052,
                "tags": ["三民區", "晚餐"],
                "image_url": None,
                "image_urls": [],
                "preview_metadata": {},
            },
            {
                "day_number": 1,
                "time_slot": "20:00",
                "place_name": "復興一路 205 巷口",
                "category": "sightseeing",
                "notes": "過九如二路後左轉進 205 巷靜巷，直走約 40 公尺即抵達浮暮咖啡。夜間請放輕音量。",
                "address": "高雄市三民區復興一路 205 巷口",
                "location_lat": 22.6378,
                "location_lng": 120.3078,
                "tags": ["進巷指引"],
                "image_url": None,
                "image_urls": [],
                "preview_metadata": {},
            },
            {
                "day_number": 1,
                "time_slot": "20:15",
                "place_name": "浮暮咖啡 Fumu Coffee",
                "category": "food",
                "notes": "三民區 205 巷老宅深夜咖啡。手沖、拿鐵、安靜座位；當週營業與公休見 @fumu_coffee。",
                "address": "高雄市三民區復興一路 205 巷 18 號",
                "location_lat": 22.6378855,
                "location_lng": 120.3081576,
                "link_url": "https://www.google.com/maps/dir/?api=1&destination=22.6378855,120.3081576&travelmode=walking",
                "website_link": "https://www.instagram.com/fumu_coffee/",
                "sub_items": [
                    {
                        "name": "Instagram (@fumu_coffee)",
                        "link": "https://www.instagram.com/fumu_coffee/",
                    }
                ],
                "tags": ["深夜咖啡", "浮暮", "Tabiji Partner"],
                "is_highlight": True,
                "image_url": None,
                "image_urls": [],
                "preview_metadata": {},
            },
            {
                "day_number": 1,
                "time_slot": "23:30",
                "place_name": "台鐵民族站（返程）",
                "category": "transport",
                "notes": "步行約 10.5 分鐘（787 m）抵達台鐵民族站。",
                "address": "高雄市三民區凱旋一路 260 號",
                "location_lat": 22.6392,
                "location_lng": 120.3149,
                "tags": ["台鐵", "返程"],
                "image_url": None,
                "image_urls": [],
                "preview_metadata": {},
            },
            {
                "day_number": 1,
                "time_slot": "23:45",
                "place_name": "高雄車站 R11（捷運／台鐵）",
                "category": "transport",
                "notes": "步行約 10.9 分鐘（812 m），可銜接高雄捷運紅線 R11 與台鐵。",
                "address": "高雄市三民區建國二路 318 號",
                "location_lat": 22.6396,
                "location_lng": 120.3021,
                "tags": ["捷運紅線", "高雄車站"],
                "image_url": None,
                "image_urls": [],
                "preview_metadata": {},
            },
        ],
        "localized_templates": {
            "en": {
                "meta": {
                    "title": "Fumu Coffee · Kaohsiung Night Walk",
                    "start_date": "2026-12-25",
                    "end_date": "2026-12-25",
                    "status": "active",
                    "creator_name": "Tabiji × Fumu Coffee",
                    "created_by": "PARTNER",
                    "share_code": None,
                    "public_id": None,
                    "cover_image": None,
                    "content": {
                        "is_partner": True,
                        "partner_slug": "fumu",
                        "currency": "TWD",
                        "daily_locations": {
                            "1": {
                                "name": "Kaohsiung · Ln. 205, Fuxing 1st Rd.",
                                "lat": 22.6378855,
                                "lng": 120.3081576,
                            }
                        },
                    },
                },
                "items": [
                    {
                        "day_number": 1,
                        "time_slot": "19:30",
                        "place_name": "Rehe 1st St. (熱河一街)",
                        "category": "food",
                        "notes": "Local dinner street — 11 min walk (788 m) south to Lane 205.",
                        "address": "Rehe 1st St., Sanmin Dist., Kaohsiung (高雄市三民區熱河一街)",
                        "location_lat": 22.6427,
                        "location_lng": 120.3052,
                        "tags": ["Dinner", "Sanmin"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "20:00",
                        "place_name": "Lane 205 Entrance (復興一路 205 巷口)",
                        "category": "sightseeing",
                        "notes": "South on Fuxing 1st Rd. past Jiuru 2nd Rd., turn left into Lane 205 and walk 40 m. Quiet residential lane.",
                        "address": "Ln. 205, Fuxing 1st Rd., Sanmin Dist., Kaohsiung",
                        "location_lat": 22.6378,
                        "location_lng": 120.3078,
                        "tags": ["Wayfinding"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "20:15",
                        "place_name": "Fumu Coffee (浮暮咖啡)",
                        "category": "food",
                        "notes": "Late-night pour-over and quiet seats in a Sanmin alleyway house. Check @fumu_coffee for weekly hours.",
                        "address": "No. 18, Ln. 205, Fuxing 1st Rd., Sanmin Dist., Kaohsiung (高雄市三民區復興一路 205 巷 18 號)",
                        "location_lat": 22.6378855,
                        "location_lng": 120.3081576,
                        "link_url": "https://www.google.com/maps/dir/?api=1&destination=22.6378855,120.3081576&travelmode=walking",
                        "website_link": "https://www.instagram.com/fumu_coffee/",
                        "sub_items": [
                            {
                                "name": "Instagram (@fumu_coffee)",
                                "link": "https://www.instagram.com/fumu_coffee/",
                            }
                        ],
                        "tags": ["Coffee", "Fumu", "Tabiji Partner"],
                        "is_highlight": True,
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "23:30",
                        "place_name": "TRA Minzu Station (台鐵民族站)",
                        "category": "transport",
                        "notes": "10.5 min walk (787 m) to TRA Minzu Station.",
                        "address": "No. 260, Kaixuan 1st Rd., Sanmin Dist., Kaohsiung",
                        "location_lat": 22.6392,
                        "location_lng": 120.3149,
                        "tags": ["Rail"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "23:45",
                        "place_name": "Kaohsiung Station R11 (高雄車站)",
                        "category": "transport",
                        "notes": "10.9 min walk (812 m) to MRT Red Line R11 and TRA rail.",
                        "address": "No. 318, Jianguo 2nd Rd., Sanmin Dist., Kaohsiung",
                        "location_lat": 22.6396,
                        "location_lng": 120.3021,
                        "tags": ["MRT Red Line"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                ],
            },
            "ja": {
                "meta": {
                    "title": "浮暮コーヒー・高雄深夜散歩マップ",
                    "start_date": "2026-12-25",
                    "end_date": "2026-12-25",
                    "status": "active",
                    "creator_name": "Tabiji × 浮暮コーヒー",
                    "created_by": "PARTNER",
                    "share_code": None,
                    "public_id": None,
                    "cover_image": None,
                    "content": {
                        "is_partner": True,
                        "partner_slug": "fumu",
                        "currency": "TWD",
                        "daily_locations": {
                            "1": {
                                "name": "高雄・復興一路205巷",
                                "lat": 22.6378855,
                                "lng": 120.3081576,
                            }
                        },
                    },
                },
                "items": [
                    {
                        "day_number": 1,
                        "time_slot": "19:30",
                        "place_name": "熱河一街 (グルメ通り)",
                        "category": "food",
                        "notes": "夕食エリア。南へ徒歩約 11 分（788 m）で 205 巷入口へ。",
                        "address": "高雄市三民區熱河一街",
                        "location_lat": 22.6427,
                        "location_lng": 120.3052,
                        "tags": ["グルメ", "三民区"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "20:00",
                        "place_name": "復興一路 205 巷 入口",
                        "category": "sightseeing",
                        "notes": "九如二路を越えて 205 巷へ左折し、静かな路地を約 40 m 直進。",
                        "address": "高雄市三民區復興一路 205 巷口",
                        "location_lat": 22.6378,
                        "location_lng": 120.3078,
                        "tags": ["路地案内"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "20:15",
                        "place_name": "浮暮コーヒー (浮暮咖啡)",
                        "category": "food",
                        "notes": "三民区の路地裏にある古民家・深夜コーヒー。今週の営業は @fumu_coffee を確認。",
                        "address": "高雄市三民區復興一路 205 巷 18 號",
                        "location_lat": 22.6378855,
                        "location_lng": 120.3081576,
                        "link_url": "https://www.google.com/maps/dir/?api=1&destination=22.6378855,120.3081576&travelmode=walking",
                        "website_link": "https://www.instagram.com/fumu_coffee/",
                        "sub_items": [
                            {
                                "name": "Instagram (@fumu_coffee)",
                                "link": "https://www.instagram.com/fumu_coffee/",
                            }
                        ],
                        "tags": ["深夜コーヒー", "浮暮", "Tabiji Partner"],
                        "is_highlight": True,
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "23:30",
                        "place_name": "台鉄 民族駅",
                        "category": "transport",
                        "notes": "徒歩約 10.5 分（787 m）。",
                        "address": "高雄市三民區凱旋一路 260 號",
                        "location_lat": 22.6392,
                        "location_lng": 120.3149,
                        "tags": ["台鉄"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "23:45",
                        "place_name": "高雄駅 R11 (MRT / 台鉄)",
                        "category": "transport",
                        "notes": "徒歩約 10.9 分（812 m）。MRT レッドライン R11 接続。",
                        "address": "高雄市三民區建國二路 318 號",
                        "location_lat": 22.6396,
                        "location_lng": 120.3021,
                        "tags": ["MRT", "高雄駅"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                ],
            },
            "ko": {
                "meta": {
                    "title": "푸무 커피 · 가오슝 심야 산책 지도",
                    "start_date": "2026-12-25",
                    "end_date": "2026-12-25",
                    "status": "active",
                    "creator_name": "Tabiji × 푸무 커피",
                    "created_by": "PARTNER",
                    "share_code": None,
                    "public_id": None,
                    "cover_image": None,
                    "content": {
                        "is_partner": True,
                        "partner_slug": "fumu",
                        "currency": "TWD",
                        "daily_locations": {
                            "1": {
                                "name": "가오슝 · 푸싱1로 205골목",
                                "lat": 22.6378855,
                                "lng": 120.3081576,
                            }
                        },
                    },
                },
                "items": [
                    {
                        "day_number": 1,
                        "time_slot": "19:30",
                        "place_name": "러허 1가 먹자골목 (熱河一街)",
                        "category": "food",
                        "notes": "저녁 식사 후 남쪽으로 도보 약 11분(788 m) 이동하면 205골목 입구입니다.",
                        "address": "高雄市三民區熱河一街",
                        "location_lat": 22.6427,
                        "location_lng": 120.3052,
                        "tags": ["식사", "싼민구"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "20:00",
                        "place_name": "푸싱1로 205골목 입구 (復興一路 205 巷口)",
                        "category": "sightseeing",
                        "notes": "주루2로를 지나 205골목으로 좌회전 후 조용한 골목으로 40 m 직진하세요.",
                        "address": "高雄市三民區復興一路 205 巷口",
                        "location_lat": 22.6378,
                        "location_lng": 120.3078,
                        "tags": ["골목 안내"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "20:15",
                        "place_name": "푸무 커피 (浮暮咖啡)",
                        "category": "food",
                        "notes": "싼민구 골목 옛집의 심야 커피. 주간 영업시간은 @fumu_coffee 공지를 확인하세요.",
                        "address": "高雄市三民區復興一路 205 巷 18 號",
                        "location_lat": 22.6378855,
                        "location_lng": 120.3081576,
                        "link_url": "https://www.google.com/maps/dir/?api=1&destination=22.6378855,120.3081576&travelmode=walking",
                        "website_link": "https://www.instagram.com/fumu_coffee/",
                        "sub_items": [
                            {
                                "name": "Instagram (@fumu_coffee)",
                                "link": "https://www.instagram.com/fumu_coffee/",
                            }
                        ],
                        "tags": ["심야 커피", "푸무", "Tabiji Partner"],
                        "is_highlight": True,
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "23:30",
                        "place_name": "대만철도 민쭈역 (台鐵民族站)",
                        "category": "transport",
                        "notes": "도보 약 10.5분(787 m).",
                        "address": "高雄市三民區凱旋一路 260 號",
                        "location_lat": 22.6392,
                        "location_lng": 120.3149,
                        "tags": ["기차"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                    {
                        "day_number": 1,
                        "time_slot": "23:45",
                        "place_name": "가오슝역 R11 (高雄車站)",
                        "category": "transport",
                        "notes": "도보 약 10.9분(812 m). MRT 레드라인 R11 및 기차역 연결.",
                        "address": "高雄市三民區建國二路 318 號",
                        "location_lat": 22.6396,
                        "location_lng": 120.3021,
                        "tags": ["MRT", "가오슝역"],
                        "image_url": None,
                        "image_urls": [],
                        "preview_metadata": {},
                    },
                ],
            },
        },
    }
}


def _partner_claim_user_rate_limit_key(request: Request) -> str:
    """Hash authenticated user_id for per-user rate limiting without café Wi-Fi false 429s."""
    uid = getattr(request.state, "verified_user_id", None)
    if isinstance(uid, str) and uid.strip():
        digest = hashlib.sha256(uid.strip().lower().encode("utf-8")).hexdigest()[:24]
        return f"uid:{digest}"
    return get_public_ip_rate_limit_key(request)


async def _bind_verified_user_for_partner_claim(
    request: Request,
    user_id: str = Depends(get_verified_user),
) -> str:
    request.state.verified_user_id = user_id
    return user_id


def _is_cloudinary_url(url: Optional[str]) -> bool:
    if not isinstance(url, str) or not url.strip():
        return False
    try:
        host = (urlparse(url.strip()).hostname or "").lower().rstrip(".")
        return host == "res.cloudinary.com" or host.endswith(".cloudinary.com")
    except Exception:
        return False


def _sanitize_non_cloudinary_cover(raw_cover: Any) -> Optional[str]:
    """Validate optional cover_image URL and strip any Cloudinary URL to protect shared assets."""
    if not isinstance(raw_cover, str) or not raw_cover.strip():
        return None
    try:
        cleaned = validate_cover_image_url(raw_cover)
    except ValueError:
        return None
    if not cleaned or _is_cloudinary_url(cleaned):
        return None
    return cleaned


def _parse_content_dict(raw_content: Any) -> Dict[str, Any]:
    if isinstance(raw_content, dict):
        return raw_content
    if isinstance(raw_content, str):
        try:
            parsed = json.loads(raw_content)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _resolve_partner_template_sync(
    supabase: Any,
    slug: str,
    template: Dict[str, Any],
    lang: Optional[str] = None,
) -> tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Resolve dual-track template: localized built-in variant, verified public master, or zh fallback."""
    localized_variants = template.get("localized_templates")
    if (
        isinstance(lang, str)
        and lang in ("en", "ja", "ko")
        and isinstance(localized_variants, dict)
        and isinstance(localized_variants.get(lang), dict)
    ):
        variant = localized_variants[lang]
        return copy.deepcopy(variant["meta"]), copy.deepcopy(variant["items"])

    fallback_meta = copy.deepcopy(template["meta"])
    fallback_items = copy.deepcopy(template["items"])

    env_name = template.get("linked_env")
    linked_pub_id = (os.getenv(env_name) or "").strip() if isinstance(env_name, str) and env_name else ""
    if not linked_pub_id or not _LINKED_PUBLIC_ID_RE.fullmatch(linked_pub_id):
        return fallback_meta, fallback_items

    try:
        trip_res = supabase.table("itineraries").select("*").eq("public_id", linked_pub_id).execute()
        trip_rows = getattr(trip_res, "data", None)
        if not isinstance(trip_rows, list) or not trip_rows:
            return fallback_meta, fallback_items

        master_trip = trip_rows[0]
        if not isinstance(master_trip, dict) or not master_trip.get("id"):
            return fallback_meta, fallback_items

        items_res = (
            supabase.table("itinerary_items")
            .select("*")
            .eq("itinerary_id", master_trip["id"])
            .order("day_number")
            .order("sort_order")
            .order("time_slot")
            .execute()
        )
        raw_items = getattr(items_res, "data", None)
        if not isinstance(raw_items, list) or not raw_items:
            return fallback_meta, fallback_items

        sanitized_items: List[Dict[str, Any]] = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            if item.get("is_private") is True:
                continue

            raw_place = item.get("place_name")
            if not isinstance(raw_place, str) or _contains_private_marker(raw_place):
                continue
            clean_place = _strip_private_lines(raw_place)
            if not clean_place or not clean_place.strip():
                continue

            clean_notes = _strip_private_lines(item.get("notes")) if isinstance(item.get("notes"), str) else None
            clean_address = _strip_private_lines(item.get("address")) if isinstance(item.get("address"), str) else None
            clean_sub_raw = _sanitize_public_sub_items(item.get("sub_items"))
            clean_link_url, clean_website_link, clean_sub_items = _sanitize_item_links(
                item.get("link_url"),
                item.get("website_link"),
                clean_sub_raw,
            )

            raw_tags = item.get("tags") or []
            clean_tags = [str(t) for t in raw_tags if t is not None] if isinstance(raw_tags, list) else []

            raw_time = item.get("time_slot")
            clean_time = raw_time[:5] if isinstance(raw_time, str) and raw_time.strip() else "00:00"

            row: Dict[str, Any] = {
                "day_number": item.get("day_number") if isinstance(item.get("day_number"), int) else 1,
                "time_slot": clean_time,
                "place_name": clean_place.strip(),
                "category": item.get("category") or "sightseeing",
                "notes": clean_notes,
                "address": clean_address,
                "location_lat": item.get("location_lat"),
                "location_lng": item.get("location_lng"),
                "link_url": clean_link_url,
                "website_link": clean_website_link,
                "sub_items": clean_sub_items,
                "tags": clean_tags,
                "memo": "",
                "reservation_code": "",
                "is_private": False,
                "is_highlight": bool(item.get("is_highlight", False)),
                "hide_navigation": bool(item.get("hide_navigation", False)),
                # PT-SEC-02: Strip all Cloudinary image references from copied PARTNER items
                "image_url": None,
                "image_urls": [],
                "preview_metadata": {},
            }
            if isinstance(item.get("sort_order"), int):
                row["sort_order"] = item["sort_order"]
            sanitized_items.append(row)

        if not sanitized_items:
            return fallback_meta, fallback_items

        master_content = _parse_content_dict(master_trip.get("content"))
        clean_daily_locations = copy.deepcopy(master_content.get("daily_locations") or {})
        if not isinstance(clean_daily_locations, dict):
            clean_daily_locations = copy.deepcopy(fallback_meta["content"]["daily_locations"])

        clean_title = _strip_private_lines(master_trip.get("title")) if isinstance(master_trip.get("title"), str) else None
        clean_creator = _strip_private_lines(master_trip.get("creator_name")) if isinstance(master_trip.get("creator_name"), str) else None

        resolved_meta: Dict[str, Any] = {
            "title": (clean_title or "").strip() or fallback_meta["title"],
            "start_date": master_trip.get("start_date"),
            "end_date": master_trip.get("end_date"),
            "status": "active",
            "creator_name": (clean_creator or "").strip() or fallback_meta["creator_name"],
            "created_by": "PARTNER",
            "share_code": None,
            "public_id": None,
            "cover_image": _sanitize_non_cloudinary_cover(master_trip.get("cover_image")),
            "content": {
                "is_partner": True,
                "partner_slug": slug,
                "currency": resolve_trip_currency(master_trip, master_content),
                "daily_locations": clean_daily_locations,
            },
        }
        return resolved_meta, sanitized_items
    except Exception as exc:
        print(f"⚠️ [Partner Trip] Linked master fetch fallback ({type(exc).__name__})")
        return fallback_meta, fallback_items


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _compute_partner_claim_date_range(
    trip_meta: Dict[str, Any],
    items_template: List[Dict[str, Any]],
) -> tuple[str, str]:
    """Compute Asia/Taipei claim start_date..end_date preserving multi-day template spans (AD-297)."""
    taipei_tz = safe_get_zoneinfo("Asia/Taipei", fallback="Asia/Taipei")
    start_date = _now_utc().astimezone(taipei_tz).date()
    max_day = max(
        (
            it["day_number"]
            for it in items_template
            if isinstance(it, dict)
            and isinstance(it.get("day_number"), int)
            and not isinstance(it.get("day_number"), bool)
            and it["day_number"] > 0
        ),
        default=0,
    )
    span_days = calculate_trip_days(trip_meta, max_item_day=max_day)
    end_date = start_date + timedelta(days=span_days - 1)
    return start_date.isoformat(), end_date.isoformat()


def _log_partner_claim_outcome(
    *,
    partner_slug: str,
    status: str,
    start_date: Optional[str],
    end_date: Optional[str],
    lang: Optional[str],
) -> None:
    """Emit zero-PII structured backend telemetry log for partner trip claim verification."""
    try:
        payload = {
            "event": "partner_trip_claim",
            "partner_slug": partner_slug,
            "status": status,
            "start_date": str(start_date) if start_date is not None else None,
            "end_date": str(end_date) if end_date is not None else None,
            "lang": lang or "zh",
        }
        logger.info(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    except Exception:
        pass


def _find_user_partner_trips_sync(
    supabase: Any,
    user_id: str,
    slug: str,
) -> List[Dict[str, Any]]:
    """Deterministically list a user's claimed PARTNER trips for a slug (oldest first)."""
    member_res = (
        supabase.table("trip_members")
        .select("itinerary_id")
        .eq("user_id", user_id)
        .execute()
    )
    member_rows = getattr(member_res, "data", None)
    if not isinstance(member_rows, list) or not member_rows:
        return []

    member_trip_ids = list(
        dict.fromkeys(
            str(m["itinerary_id"])
            for m in member_rows
            if isinstance(m, dict) and m.get("itinerary_id")
        )
    )
    if not member_trip_ids:
        return []

    matched: List[Dict[str, Any]] = []
    for idx in range(0, len(member_trip_ids), _PARTNER_DEDUP_CHUNK_SIZE):
        chunk = member_trip_ids[idx : idx + _PARTNER_DEDUP_CHUNK_SIZE]
        partner_res = (
            supabase.table("itineraries")
            .select("id, title, start_date, end_date, created_by, created_at, content")
            .in_("id", chunk)
            .eq("created_by", "PARTNER")
            .order("created_at")
            .order("id")
            .execute()
        )
        rows = getattr(partner_res, "data", None)
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict) or not row.get("id"):
                continue
            if row.get("created_by") != "PARTNER":
                continue
            content = _parse_content_dict(row.get("content"))
            if content.get("partner_slug") == slug:
                matched.append(row)

    matched.sort(key=lambda r: (str(r.get("created_at") or ""), str(r.get("id") or "")))
    return matched


@router.post("/claim-partner")
@limiter.limit("120/minute", key_func=get_public_ip_rate_limit_key)
@limiter.limit("10/minute", key_func=_partner_claim_user_rate_limit_key)
async def claim_partner_trip(
    request: Request,
    body: ClaimPartnerTripRequest,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: str = Depends(_bind_verified_user_for_partner_claim),
    supabase=Depends(get_supabase),
):
    """🌙 Scheme B: Claim a whitelisted Partner spatial guide into the user's Tabiji trips."""
    slug = body.slug.strip()
    if not _PARTNER_SLUG_RE.fullmatch(slug):
        raise HTTPException(status_code=404, detail="找不到此合作夥伴行程")

    template = PARTNER_TRIP_TEMPLATES.get(slug) if slug in PARTNER_TRIP_TEMPLATES else None
    if not template or not template.get("claimable", False):
        raise HTTPException(status_code=404, detail="找不到此合作夥伴行程")

    if supabase is None:
        raise HTTPException(status_code=503, detail="資料庫服務暫時無法使用")

    if idempotency_key:
        cached = get_idempotent_response("claim_partner_trip", user_id, idempotency_key)
        if isinstance(cached, dict) and cached.get("partner_slug") == slug:
            return cached

    try:
        await ensure_user_exists(supabase, user_id)

        def _fetch_user_name_sync() -> str:
            try:
                user_res = supabase.table("users").select("name").eq("id", user_id).limit(1).execute()
                rows = getattr(user_res, "data", None)
                if isinstance(rows, list) and rows and isinstance(rows[0], dict):
                    raw_name = rows[0].get("name")
                    if isinstance(raw_name, str) and raw_name.strip():
                        return raw_name.strip()[:64]
            except Exception:
                pass
            return "Explorer"

        user_name = await run_in_threadpool(_fetch_user_name_sync)
        default_title = str(template["meta"]["title"])

        async with trip_lock(f"partner-claim:{user_id}:{slug}"):
            def _claim_under_lock_sync() -> Dict[str, Any]:
                existing = _find_user_partner_trips_sync(supabase, user_id, slug)
                if existing:
                    oldest = existing[0]
                    _log_partner_claim_outcome(
                        partner_slug=slug,
                        status="already_claimed",
                        start_date=oldest.get("start_date"),
                        end_date=oldest.get("end_date"),
                        lang=body.lang,
                    )
                    return {
                        "status": "already_claimed",
                        "trip_id": oldest["id"],
                        "partner_slug": slug,
                        "title": oldest.get("title") or default_title,
                    }

                trip_meta, items_template = _resolve_partner_template_sync(
                    supabase, slug, template, lang=body.lang
                )
                claim_start_date, claim_end_date = _compute_partner_claim_date_range(
                    trip_meta, items_template
                )
                trip_payload = copy.deepcopy(trip_meta)
                trip_payload["start_date"] = claim_start_date
                trip_payload["end_date"] = claim_end_date
                trip_payload["created_by"] = "PARTNER"
                trip_payload["share_code"] = None
                trip_payload["status"] = "active"
                trip_payload["public_id"] = generate_public_id()
                trip_payload["cover_image"] = _sanitize_non_cloudinary_cover(trip_payload.get("cover_image"))

                trip_res = supabase.table("itineraries").insert(trip_payload).execute()
                trip_rows = getattr(trip_res, "data", None)
                if not isinstance(trip_rows, list) or not trip_rows or not isinstance(trip_rows[0], dict) or not trip_rows[0].get("id"):
                    raise HTTPException(status_code=500, detail="領取合作夥伴行程失敗，請稍後重試")

                new_trip_id = trip_rows[0]["id"]
                resolved_title = trip_rows[0].get("title") or trip_payload["title"]

                try:
                    items_payload = []
                    for item in items_template:
                        row = copy.deepcopy(item)
                        row["itinerary_id"] = new_trip_id
                        row["image_url"] = None
                        row["image_urls"] = []
                        row["preview_metadata"] = {}
                        row["memo"] = ""
                        row["reservation_code"] = ""
                        row["is_private"] = False
                        row.pop("private_owner_id", None)
                        items_payload.append(row)

                    if items_payload:
                        supabase.table("itinerary_items").insert(items_payload).execute()

                    supabase.table("trip_members").insert(
                        {
                            "itinerary_id": new_trip_id,
                            "user_id": user_id,
                            "user_name": user_name,
                        }
                    ).execute()
                except Exception:
                    _rollback_created_trip(supabase, new_trip_id)
                    raise

                # PT-SEC-01: Post-insert dedup across multi-instance Cloud Run containers
                post_existing = _find_user_partner_trips_sync(supabase, user_id, slug)
                if len(post_existing) > 1:
                    oldest = post_existing[0]
                    if oldest["id"] != new_trip_id:
                        _rollback_created_trip(supabase, new_trip_id)
                        _log_partner_claim_outcome(
                            partner_slug=slug,
                            status="already_claimed",
                            start_date=oldest.get("start_date"),
                            end_date=oldest.get("end_date"),
                            lang=body.lang,
                        )
                        return {
                            "status": "already_claimed",
                            "trip_id": oldest["id"],
                            "partner_slug": slug,
                            "title": oldest.get("title") or default_title,
                        }

                _log_partner_claim_outcome(
                    partner_slug=slug,
                    status="claimed",
                    start_date=claim_start_date,
                    end_date=claim_end_date,
                    lang=body.lang,
                )
                return {
                    "status": "claimed",
                    "trip_id": new_trip_id,
                    "partner_slug": slug,
                    "title": resolved_title,
                }

            result_payload = await run_in_threadpool(_claim_under_lock_sync)

        if idempotency_key:
            store_idempotent_response("claim_partner_trip", user_id, idempotency_key, result_payload)

        return result_payload

    except HTTPException:
        raise
    except Exception as exc:
        print(f"🔥 [Partner Trip] Claim Error ({type(exc).__name__})")
        raise HTTPException(status_code=500, detail="領取合作夥伴行程失敗，請稍後重試")
