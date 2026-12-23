"""
Travel Data Router (Phase 2A - Production Configured)
-----------------------------
Proxy for Travelpayouts Data API.
Provides cached flight price data to the frontend.
Token is server-side only — configured via TP_API_TOKEN environment variable.
"""

from collections import OrderedDict
from datetime import date as _date
import os
import posixpath
import re
import time
import logging
import urllib.parse
from fastapi import APIRouter, HTTPException, Query, Request, Response
import httpx
from services.holiday_service import (
    MAX_HOLIDAY_YEAR,
    MIN_HOLIDAY_YEAR,
    get_public_holidays,
    parse_country_spec,
)
from utils.limiter import limiter, get_public_ip_rate_limit_key

logger = logging.getLogger("ryan-travel-api")
router = APIRouter(prefix="/api/travel-data", tags=["travel-data"])

TP_BASE = "https://api.travelpayouts.com"
TP_TOKEN = os.getenv("TP_API_TOKEN", "").strip()
_INITIAL_TP_TOKEN = TP_TOKEN

# Bounded in-memory LRU cache (TTL: 1 hour, cap: 512 entries to protect 1Gi Cloud Run memory)
MAX_PRICE_CACHE_ENTRIES = 512
_price_cache: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()
CACHE_TTL = 3600  # seconds

_IATA_PARAM_RE = re.compile(r"^[A-Za-z]{2,4}$")
_DEPARTURE_AT_RE = re.compile(r"^(\d{4})-(\d{2})(?:-(\d{2}))?$")
_CURRENCY_RE = re.compile(r"^[A-Za-z]{3}$")
_LOCALE_RE = re.compile(r"^[A-Za-z]{2}(?:-[A-Za-z]{2,4})?$")
_SAFE_AVIASALES_LINK_RE = re.compile(r"^/search/[A-Za-z0-9._~/%?&+=-]{1,1024}$")
_LINK_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f-\x9f\ufffd]")


def __reset_travel_data_cache_for_testing() -> None:
    """Explicit cache reset helper for deterministic pytest isolation."""
    _price_cache.clear()


def _get_tp_token() -> str:
    if TP_TOKEN != _INITIAL_TP_TOKEN:
        return (TP_TOKEN or "").strip()
    return (os.getenv("TP_API_TOKEN") or "").strip()


def _is_valid_departure_at(value: str) -> bool:
    m = _DEPARTURE_AT_RE.match(value)
    if not m:
        return False
    year, month = int(m.group(1)), int(m.group(2))
    day = int(m.group(3)) if m.group(3) else 1
    try:
        _date(year, month, day)
        return True
    except ValueError:
        return False


def _sanitize_flight_link(raw_link: object) -> str | None:
    """Retain Aviasales relative single-flight link only if strictly matching safe /search/ pattern after bounded percent-decoding."""
    if not isinstance(raw_link, str):
        return None
    link = raw_link.strip()
    if not link or not _SAFE_AVIASALES_LINK_RE.match(link):
        return None

    decoded = link
    for _ in range(5):
        nxt = urllib.parse.unquote(decoded)
        if nxt == decoded:
            break
        decoded = nxt
    else:
        if urllib.parse.unquote(decoded) != decoded:
            return None

    for candidate in (link, decoded):
        if (
            _LINK_CONTROL_CHAR_RE.search(candidate)
            or "://" in candidate
            or "//" in candidate
            or "\\" in candidate
            or ".." in candidate
        ):
            return None

    raw_path = urllib.parse.urlsplit(link).path
    decoded_path = urllib.parse.urlsplit(decoded).path
    for p in (raw_path, decoded_path):
        norm = posixpath.normpath(p)
        if not norm.startswith("/search/"):
            return None

    return link


def _get_cached(key: str) -> dict | None:
    """Check cache and return data if still valid."""
    if key in _price_cache:
        ts, data = _price_cache[key]
        if time.time() - ts < CACHE_TTL:
            if data.get("prices"):
                _price_cache.move_to_end(key)
                return data
        del _price_cache[key]
    return None


def _set_cached(key: str, data: dict) -> None:
    """Store entry with bounded LRU eviction."""
    now = time.time()
    _price_cache[key] = (now, data)
    _price_cache.move_to_end(key)
    while len(_price_cache) > MAX_PRICE_CACHE_ENTRIES:
        _price_cache.popitem(last=False)


@router.get("/flight-prices")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def get_flight_prices(
    request: Request,
    origin: str = Query(..., min_length=2, max_length=4, description="IATA code (e.g. TPE)"),
    destination: str = Query(..., min_length=2, max_length=4, description="IATA code (e.g. NRT)"),
    departure_at: str | None = Query(None, max_length=10, description="YYYY-MM or YYYY-MM-DD"),
    currency: str = Query("twd", min_length=3, max_length=3),
):
    """
    🔍 Query lowest flight prices between two airports.
    Data source: Travelpayouts /aviasales/v3/prices_for_dates
    Results are cached for 1 hour to reduce API calls.
    """
    effective_token = _get_tp_token()
    if not effective_token:
        raise HTTPException(503, "Travel data API not configured")

    origin = origin.strip().upper()
    destination = destination.strip().upper()
    currency = currency.strip().lower()
    if not _IATA_PARAM_RE.match(origin) or not _IATA_PARAM_RE.match(destination):
        raise HTTPException(400, "Invalid IATA airport code")
    if not _CURRENCY_RE.match(currency):
        raise HTTPException(400, "Invalid currency code")
    if departure_at is not None:
        departure_at = departure_at.strip()
        if departure_at and not _is_valid_departure_at(departure_at):
            raise HTTPException(400, "Invalid departure_at format (expected YYYY-MM or YYYY-MM-DD)")
        if not departure_at:
            departure_at = None

    # 🛡️ 同城起降防衛 (Same-city short circuit): 境內同城無需查詢航班
    if origin == destination:
        return {
            "origin": origin,
            "destination": destination,
            "currency": currency.upper(),
            "prices": [],
            "lowest_price": None,
            "cached": False,
        }

    # Check cache first
    cache_key = f"{origin}-{destination}-{departure_at}-{currency}"
    cached = _get_cached(cache_key)
    if cached:
        logger.info(f"[TP] Cache HIT: {cache_key}")
        return cached

    # Build request params
    params = {
        "origin": origin,
        "destination": destination,
        "currency": currency,
        "sorting": "price",
        "limit": 5,
        "unique": "false",
    }
    if departure_at:
        params["departure_at"] = departure_at

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=3.0)) as client:
            resp = await client.get(
                f"{TP_BASE}/aviasales/v3/prices_for_dates",
                params=params,
                headers={"X-Access-Token": effective_token},
            )
            resp.raise_for_status()
            raw = resp.json()
    except httpx.HTTPStatusError as e:
        logger.error(f"[TP] API Error {e.response.status_code}: {e.response.text[:200]}")
        raise HTTPException(502, f"Travelpayouts API error: {e.response.status_code}")
    except Exception as e:
        logger.error(f"[TP] Request failed: {e}")
        raise HTTPException(502, "Failed to fetch flight prices")

    # Transform response (defensive against non-dict / non-list upstream JSON)
    raw_data = raw.get("data", []) if isinstance(raw, dict) else []
    prices = [p for p in raw_data if isinstance(p, dict)] if isinstance(raw_data, list) else []

    # 🛡️ 彈性降級 (Resilient Fallback): 若特定出發日期無快取報價，自動退回航線近期最優惠報價
    if departure_at and not prices:
        try:
            fallback_params = {
                "origin": origin,
                "destination": destination,
                "currency": currency,
                "sorting": "price",
                "limit": 5,
                "unique": "false",
            }
            async with httpx.AsyncClient(timeout=httpx.Timeout(4.0, connect=2.5)) as client:
                fb_resp = await client.get(
                    f"{TP_BASE}/aviasales/v3/prices_for_dates",
                    params=fallback_params,
                    headers={"X-Access-Token": effective_token},
                )
                if fb_resp.status_code == 200:
                    fb_raw = fb_resp.json()
                    fb_data = fb_raw.get("data", []) if isinstance(fb_raw, dict) else []
                    prices = [p for p in fb_data if isinstance(p, dict)] if isinstance(fb_data, list) else []
                    logger.info(f"[TP] Specific date had no prices, fallback retrieved {len(prices)} general route prices")
        except Exception as fb_err:
            logger.warning(f"[TP] Fallback route query skipped: {fb_err}")

    result = {
        "origin": origin,
        "destination": destination,
        "currency": currency.upper(),
        "prices": [
            {
                "price": p.get("price"),
                "airline": p.get("airline"),
                "gate": p.get("gate"),
                "departure_at": p.get("departure_at"),
                "return_at": p.get("return_at"),
                "transfers": p.get("transfers", 0),
                "flight_number": p.get("flight_number"),
                "duration": p.get("duration"),
                "link": _sanitize_flight_link(p.get("link")),
            }
            for p in prices[:5]
        ],
        "lowest_price": prices[0].get("price") if prices else None,
        "cached": False,
    }

    # Store in bounded LRU cache only if prices exist
    if prices:
        _set_cached(cache_key, {**result, "cached": True})
    logger.info(f"[TP] Fetched {len(prices)} prices for {origin}→{destination}")
    return result


@router.get("/airport-search")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def search_airports(
    request: Request,
    query: str = Query(..., min_length=1, max_length=50, description="City, country, or airport name"),
    locale: str = Query("en", max_length=10),
):
    """
    🔍 Autocomplete airports & cities worldwide (Tier 2 Dynamic Fallback).
    Data source: Travelpayouts places2 API
    """
    clean_locale = locale.strip()
    if not _LOCALE_RE.match(clean_locale):
        clean_locale = "en"

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.5)) as client:
            resp = await client.get(
                "https://autocomplete.travelpayouts.com/places2",
                params={
                    "term": query,
                    "locale": clean_locale,
                    "types[]": ["airport", "city"],
                },
            )
            if resp.status_code == 200:
                raw = resp.json()
                results = []
                if isinstance(raw, list):
                    for item in raw[:6]:
                        if not isinstance(item, dict):
                            continue
                        code = item.get("code")
                        if not code or not isinstance(code, str):
                            continue
                        name = item.get("name", code)
                        city_name = item.get("city_name")
                        country_name = item.get("country_name")
                        results.append({
                            "code": code.upper(),
                            "name": name,
                            "city_name": city_name,
                            "country_name": country_name,
                        })
                return {"query": query, "airports": results}
    except Exception as e:
        logger.warning(f"[TP] Autocomplete search failed for '{query}': {e}")

    return {"query": query, "airports": []}


@router.get("/holidays/{year}/{country_spec}")
@limiter.limit("120/minute", key_func=get_public_ip_rate_limit_key)
async def get_holidays(
    request: Request,
    response: Response,
    year: str,
    country_spec: str,
    subdiv: str | None = Query(None, max_length=16, description="Optional subdivision code (e.g. SCT, ENG)"),
):
    """
    Public holiday calendar endpoint (zero external network, backed by python-holidays).
    Compatible with both `/holidays/2026/JP.json` and `/holidays/2026/JP?subdiv=...`.
    """
    clean_year = year.strip()
    if year != clean_year or not clean_year.isascii() or not clean_year.isdigit() or len(clean_year) != 4:
        raise HTTPException(400, f"Invalid year (expected {MIN_HOLIDAY_YEAR}-{MAX_HOLIDAY_YEAR})")
    year_int = int(clean_year)
    if year_int < MIN_HOLIDAY_YEAR or year_int > MAX_HOLIDAY_YEAR:
        raise HTTPException(400, f"Year out of range ({MIN_HOLIDAY_YEAR}-{MAX_HOLIDAY_YEAR})")

    try:
        country, resolved_subdiv = parse_country_spec(country_spec, subdiv_param=subdiv)
    except ValueError:
        raise HTTPException(400, "Invalid country specification")

    payload = get_public_holidays(year_int, country, resolved_subdiv)
    max_age = 2592000 if payload.get("supported") else 86400
    response.headers["Cache-Control"] = f"public, max-age={max_age}, s-maxage={max_age}"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Holiday-Source"] = "fastapi-python-holidays"
    return payload

