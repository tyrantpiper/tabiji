# -*- coding: utf-8 -*-
"""
Security Sentinel & Affiliate Safety Net Comprehensive Verification Suite
Covers:
- Mantis Block G Benign Controls
- Banned marker 602410 elimination + whitespace/banned/import-time non-shadowing
- Dot-syntax marker.{sub_id} + &sub_id= + optional trs regex validation
- Trip.com 25 Chrome-verified cityIds (incl. Naha 92573, Busan 253, Jeju 737; Hokkaido not forced to Sapporo), bilingual hosts (tw/www), /trains/europe/
- 5-round fixed-point percent-decoding, C0/C1 control chars, traversal, length caps, internal param stripping, Cache-Control: no-store
- travel_data.py bounded OrderedDict LRU eviction, non-dict/list JSON resilience, sanitized Aviasales link (up to 1024 chars), input validation, 429 public IP rate limit
- flight_pricing_service.py HTTP 401/403 short-circuit + no outbound 602410
"""

import asyncio
import urllib.parse
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
import routers.affiliate as affiliate_router
import routers.travel_data as travel_data_router
import routers.agents as agents_router
import services.flight_pricing_service as fps

client = TestClient(app)


# ==============================================================================
# Mantis Block G Benign Controls
# ==============================================================================

def test_benign_affiliate_open_redirect_baseline_defense():
    """Existing Open Redirect defense on /go/{partner} must remain intact."""
    assert client.get("/go/klook/https://evil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/klook///evil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/unknown/test", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/\\evil.com", follow_redirects=False).status_code == 400


def _extract_redirect_target_hostname(location: str) -> str | None:
    parsed = urllib.parse.urlparse(location)
    if parsed.hostname == "tp.media":
        target = urllib.parse.parse_qs(parsed.query).get("u", [""])[0]
        return urllib.parse.urlparse(target).hostname
    return parsed.hostname


def test_benign_affiliate_klook_redirect_still_reaches_klook():
    """Legitimate /go/klook search (including safe punctuation like Doge's Palace) 302 redirects to klook.com."""
    resp = client.get("/go/klook/東京?item=東京晴空塔", follow_redirects=False)
    assert resp.status_code == 302
    loc = resp.headers["location"]
    assert _extract_redirect_target_hostname(loc) == "www.klook.com"

    resp_punct = client.get("/go/klook/Venice?item=Doge's Palace (Express)", follow_redirects=False)
    assert resp_punct.status_code == 302
    assert _extract_redirect_target_hostname(resp_punct.headers["location"]) == "www.klook.com"


def test_benign_travel_data_same_city_short_circuit(monkeypatch):
    """Same-city flight price lookup returns empty list without hitting Travelpayouts."""
    monkeypatch.setenv("TP_API_TOKEN", "dummy-token")
    resp = client.get("/api/travel-data/flight-prices?origin=TPE&destination=TPE")
    assert resp.status_code == 200
    data = resp.json()
    assert data["origin"] == "TPE"
    assert data["destination"] == "TPE"
    assert data["prices"] == []


def test_benign_agents_antileak_still_strips_602410():
    """Chesterton's Fence: agents.py anti-leak sanitizer MUST keep stripping [602410] from LLM text."""
    text = "Recommended flights [602410] （分潤標記追蹤碼: 602410）"
    cleaned = agents_router._strip_leaked_tracking_marker(text)
    assert "602410" not in cleaned
    assert "Recommended flights" in cleaned


# ==============================================================================
# Exploit PoCs & Round 2 Adversarial Safety Nets
# ==============================================================================

def test_exploit_1_affiliate_no_banned_602410_and_non_shadowing_env_loop(monkeypatch):
    """Unset, whitespace, or banned env values must never emit 602410 or shadow a valid fallback env var."""
    monkeypatch.delenv("NEXT_PUBLIC_TP_MARKER", raising=False)
    monkeypatch.delenv("TP_MARKER", raising=False)
    assert affiliate_router.TP_MARKER != "602410"
    url_unset = affiliate_router.build_affiliate_url("klook", destination="東京", item="晴空塔")
    assert "602410" not in url_unset
    assert url_unset.startswith("https://www.klook.com/")

    # Whitespace in NEXT_PUBLIC_TP_MARKER must NOT shadow valid TP_MARKER
    monkeypatch.setenv("NEXT_PUBLIC_TP_MARKER", "   ")
    monkeypatch.setenv("TP_MARKER", "724189")
    url_ws = affiliate_router.build_affiliate_url("klook", destination="東京", sub_id="mcp_tool")
    assert "marker=724189.mcp_tool" in url_ws
    assert "&sub_id=mcp_tool" in url_ws

    # Banned 602410 in NEXT_PUBLIC_TP_MARKER must NOT shadow valid TP_MARKER
    monkeypatch.setenv("NEXT_PUBLIC_TP_MARKER", "602410")
    monkeypatch.setenv("TP_MARKER", "724189")
    url_banned_primary = affiliate_router.build_affiliate_url("klook", destination="東京")
    assert "marker=724189" in url_banned_primary
    assert "602410" not in url_banned_primary


def test_exploit_2_affiliate_rejects_banned_602410_and_validates_trs(monkeypatch):
    """Banned marker fails open; invalid trs is dropped while valid numeric trs is emitted."""
    monkeypatch.setenv("TP_MARKER", "602410")
    monkeypatch.delenv("NEXT_PUBLIC_TP_MARKER", raising=False)
    url = affiliate_router.build_affiliate_url("klook", destination="東京", item="晴空塔")
    assert "602410" not in url
    assert url.startswith("https://www.klook.com/")

    # Invalid trs must be omitted (prevents site-wide HTTP 400); valid numeric trs passes
    monkeypatch.setenv("TP_MARKER", "724189")
    monkeypatch.setenv("TP_TRS", "invalid_abc")
    url_bad_trs = affiliate_router.build_tp_media_url("724189", 4110, "https://www.klook.com/", sub_id="chk_esim")
    assert "trs=" not in url_bad_trs
    assert "marker=724189.chk_esim" in url_bad_trs
    assert "&sub_id=chk_esim" in url_bad_trs

    monkeypatch.setenv("TP_TRS", "456789")
    url_good_trs = affiliate_router.build_tp_media_url("724189", 4110, "https://www.klook.com/")
    assert "&trs=456789" in url_good_trs


def test_exploit_3_affiliate_no_dead_c84_c121_and_tripcom_25_cities_and_bilingual_hosts(monkeypatch):
    """Booking/Trip.com fail open without c84/c121; Trip.com enforces 25 verified cityIds, tw/www hosts, and /trains/europe/."""
    monkeypatch.setenv("TP_MARKER", "724189")
    monkeypatch.delenv("NEXT_PUBLIC_BOOKING_AID", raising=False)
    monkeypatch.delenv("BOOKING_AID", raising=False)
    monkeypatch.delenv("NEXT_PUBLIC_TRIP_ALLIANCEID", raising=False)
    monkeypatch.delenv("TRIP_ALLIANCEID", raising=False)
    monkeypatch.delenv("NEXT_PUBLIC_TRIP_SID", raising=False)
    monkeypatch.delenv("TRIP_SID", raising=False)

    booking_url = affiliate_router.build_affiliate_url("booking", destination="東京")
    assert "c84.travelpayouts.com" not in booking_url
    assert booking_url.startswith("https://www.booking.com/")

    # Verified cityIds: Kyoto 734, Okinawa/Naha 92573 (never 11059), Busan 253 (never 759), Jeju 737
    assert "city=734" in affiliate_router.build_affiliate_url("tripcom", destination="京都")
    okinawa_url = affiliate_router.build_affiliate_url("tripcom", destination="沖繩")
    assert "city=92573" in okinawa_url and "city=11059" not in okinawa_url
    busan_url = affiliate_router.build_affiliate_url("tripcom", destination="釜山")
    assert "city=253" in busan_url and "city=759" not in busan_url
    assert "city=737" in affiliate_router.build_affiliate_url("tripcom", destination="濟州")
    # Province-level Hokkaido must NOT be forced to Sapporo (641)
    hokkaido_url = affiliate_router.build_affiliate_url("tripcom", destination="北海道 函館")
    assert "city=641" not in hokkaido_url
    assert "tw.trip.com/hotels/?" in hokkaido_url

    # Bilingual host switching (zh -> tw.trip.com, en -> www.trip.com) + /trains/europe/
    en_hotel = affiliate_router.build_affiliate_url("tripcom", destination="Tokyo", lang="en")
    assert en_hotel.startswith("https://www.trip.com/hotels/list?city=228&locale=en-US")
    eu_train = affiliate_router.build_affiliate_url("tripcom", destination="Rome", service_type="train", lang="en")
    assert eu_train.startswith("https://www.trip.com/trains/europe/")
    jp_train = affiliate_router.build_affiliate_url("tripcom", destination="Fukuoka", service_type="train", lang="zh")
    assert "/trains/europe/" not in jp_train and jp_train.startswith("https://tw.trip.com/trains/?")

    # Direct Allianceid + SID + trip_sub1
    monkeypatch.setenv("NEXT_PUBLIC_TRIP_ALLIANCEID", "8222075")
    monkeypatch.setenv("NEXT_PUBLIC_TRIP_SID", "311160081")
    direct_trip = affiliate_router.build_affiliate_url("tripcom", destination="東京", sub_id="empty_hotel")
    assert "Allianceid=8222075" in direct_trip
    assert "SID=311160081" in direct_trip
    assert "trip_sub1=empty_hotel" in direct_trip
    assert "c121.travelpayouts.com" not in direct_trip


def test_exploit_4_affiliate_triple_encoded_control_chars_length_caps_and_internal_param_stripping(monkeypatch):
    """Block triple-encoded redirects, C0/C1 control chars, traversal, oversize params, and strip internal params."""
    monkeypatch.setenv("TP_MARKER", "724189")

    # Double, triple, and 6-round over-encoded scheme / double-slash bypasses
    assert client.get("/go/klook/tokyo?url=https%3A%2F%2Fevil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?url=https%25253A%25252F%25252Fevil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?url=https%25252525253A%25252525252F%25252525252Fevil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/activity/%25252e%25252e%25252fadmin", follow_redirects=False).status_code == 400

    # Path query/fragment injection (%3F / %23) and decoded userinfo '@' (%40 / %2540) must be blocked
    assert client.get("/go/booking/hotel/jp/test%3Faid=999999", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/activity/123%3Fsub_id=evil", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/activity/123%2523fragment", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/activity%40evil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/activity%2540evil.com", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?item=cafe%40evil.com", follow_redirects=False).status_code == 400

    # Defense-in-depth: explicit destination host allowlist blocks any off-whitelist/non-https/userinfo/port/params/fragment/backslash URL
    for hostile_dest in (
        "https://evil.com/phish",
        "http://www.klook.com/zh-TW/",
        "https://user@www.klook.com/zh-TW/",
        "https://www.klook.com:8443/zh-TW/",
        "https://www.klook.com//evil.com",
        "https://www.klook.com/zh-TW/item;sid=123",
        "https://www.klook.com/zh-TW/item#injected",
        "https://tp.media/r?p=4110&u=a\\b",
    ):
        with patch.object(affiliate_router, "build_affiliate_url", return_value=hostile_dest):
            assert client.get("/go/klook/tokyo", follow_redirects=False).status_code == 400

    # Control characters (raw LF rejected at ASGI 404; triple-encoded LF & double-encoded CR/NUL/C1 reach handler -> 400)
    assert client.get("/go/klook/tokyo%0d%0aSet-Cookie:a=b", follow_redirects=False).status_code in (400, 404)
    assert client.get("/go/klook/tokyo%25250aHeader", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo%250dHeader", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo%2500Header", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?item=test%0d%0aheader", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?item=test%250aheader", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?item=test%00null", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?item=test%25c2%2585c1ctrl", follow_redirects=False).status_code == 400
    assert client.get("/go/klook/tokyo?item=test%2585badbyte", follow_redirects=False).status_code == 400

    # Length limits (>512 target, >1024 query)
    assert client.get(f"/go/klook/{'a' * 520}", follow_redirects=False).status_code == 400
    assert client.get(f"/go/klook/tokyo?item={'b' * 1030}", follow_redirects=False).status_code == 400

    # Internal query params stripped on Klook path forwarding + Cache-Control: no-store
    resp_ok = client.get("/go/klook/activity/123-tower?sub_id=share_footer&currency=TWD", follow_redirects=False)
    assert resp_ok.status_code == 302
    assert "no-store" in resp_ok.headers.get("cache-control", "").lower()
    loc = resp_ok.headers["location"]
    assert "marker=724189.share_footer" in loc
    assert "&sub_id=share_footer" in loc
    decoded_u = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)["u"][0]
    assert "sub_id=" not in decoded_u
    assert "currency=TWD" in decoded_u


def test_exploit_5_travel_data_bounded_lru_sanitized_link_non_dict_json_and_rate_limit(monkeypatch):
    """Verify travel_data.py LRU eviction, link sanitization (up to 1024 chars), non-dict JSON guard, and 429 rate limit."""
    travel_data_router.__reset_travel_data_cache_for_testing()
    monkeypatch.setenv("TP_API_TOKEN", "test-token-123")

    # Input validation
    assert client.get("/api/travel-data/flight-prices?origin=123&destination=NRT").status_code == 400
    assert client.get("/api/travel-data/flight-prices?origin=TPE&destination=NRT&departure_at=not-a-date").status_code == 400
    assert client.get("/api/travel-data/flight-prices?origin=TPE&destination=NRT&departure_at=2026-02-31").status_code == 400

    # LRU eviction cap verification
    assert isinstance(travel_data_router.MAX_PRICE_CACHE_ENTRIES, int)
    assert 0 < travel_data_router.MAX_PRICE_CACHE_ENTRIES <= 1024
    for i in range(travel_data_router.MAX_PRICE_CACHE_ENTRIES + 25):
        travel_data_router._set_cached(f"k-{i}", {"prices": [{"price": i}]})
    assert len(travel_data_router._price_cache) == travel_data_router.MAX_PRICE_CACHE_ENTRIES
    assert "k-0" not in travel_data_router._price_cache
    travel_data_router.__reset_travel_data_cache_for_testing()

    # Sanitized link retention (including long multi-leg links up to 1024 chars) & hostile link rejection
    long_valid_link = "/search/TPE1711NRT1?" + ("t=BR1234567890&" * 30)  # ~400+ chars
    assert len(long_valid_link) > 350
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.raise_for_status = MagicMock()
    mock_resp.json.return_value = {
        "data": [
            {"price": 9800, "airline": "BR", "departure_at": "2026-11-17", "transfers": 0, "link": long_valid_link},
            {"price": 9900, "airline": "CI", "departure_at": "2026-11-17", "transfers": 0, "link": "https://evil.com/phish"},
            {"price": 10000, "airline": "JX", "departure_at": "2026-11-17", "transfers": 0, "link": "/search//evil.com"},
            {"price": 10100, "airline": "NH", "departure_at": "2026-11-17", "transfers": 0, "link": "/search/..\\secret"},
            {"price": 10200, "airline": "JL", "departure_at": "2026-11-17", "transfers": 0, "link": "/search/%2e%2e/evil"},
            {"price": 10300, "airline": "SQ", "departure_at": "2026-11-17", "transfers": 0, "link": "/search/TPE1711NRT1?t=BR1%0d%0aSet-Cookie:a=b"},
        ]
    }
    with patch("httpx.AsyncClient.get", new=AsyncMock(return_value=mock_resp)):
        resp = client.get("/api/travel-data/flight-prices?origin=TPE&destination=NRT&departure_at=2026-11-17")
    assert resp.status_code == 200
    prices = resp.json()["prices"]
    assert prices[0]["link"] == long_valid_link
    assert prices[1]["link"] is None
    assert prices[2]["link"] is None
    assert prices[3]["link"] is None
    assert prices[4]["link"] is None
    assert travel_data_router._sanitize_flight_link("/search/%2e%2e/evil") is None
    assert travel_data_router._sanitize_flight_link("/search/TPE1711NRT1?t=BR1%0d%0aSet-Cookie:a=b") is None

    # Non-dict JSON from upstream must NOT raise 500
    travel_data_router.__reset_travel_data_cache_for_testing()
    bad_json_resp = MagicMock()
    bad_json_resp.status_code = 200
    bad_json_resp.raise_for_status = MagicMock()
    bad_json_resp.json.return_value = ["unexpected-list"]
    with patch("httpx.AsyncClient.get", new=AsyncMock(return_value=bad_json_resp)):
        resp_non_dict = client.get("/api/travel-data/flight-prices?origin=TPE&destination=KIX")
    assert resp_non_dict.status_code == 200
    assert resp_non_dict.json()["prices"] == []

    # Public IP 429 rate-limit check on /go/klook
    hit_429 = False
    for _ in range(65):
        r = client.get("/go/klook/tokyo", headers={"X-Forwarded-For": "203.0.113.77"}, follow_redirects=False)
        if r.status_code == 429:
            hit_429 = True
            break
    assert hit_429, "Expected 429 rate-limit response on /go/{partner} after 60 requests/min"


def test_exploit_6_agents_and_flight_pricing_no_outbound_602410_and_401_short_circuit(monkeypatch):
    """No outbound 602410 in agents/flight_pricing_service, and HTTP 401/403 short-circuits without firing fallback."""
    monkeypatch.delenv("NEXT_PUBLIC_TP_MARKER", raising=False)
    monkeypatch.delenv("TP_MARKER", raising=False)
    monkeypatch.setattr(agents_router, "TP_MARKER", "")

    mock_prices = [{"price": 12000, "airline": "BR", "departure_at": "2026-10-01", "transfers": 0}]
    with patch.object(fps, "resolve_iata_code", new=AsyncMock(side_effect=["TPE", "TYO"])), \
         patch.object(fps, "fetch_flight_prices", new=AsyncMock(return_value=mock_prices)):
        ctx = asyncio.run(
            fps.build_flight_price_context(
                origin="TPE",
                destination="東京",
                locale="zh",
                token="dummy-token",
                marker=None,
                include_marker=True,
            )
        )
    assert "602410" not in ctx
    assert "分潤標記追蹤碼" not in ctx

    # Verify HTTP 401/403 short-circuits immediately (only 1 HTTP call, NO second fallback call)
    for status in (401, 403):
        fps.__reset_flight_pricing_for_testing()
        fake_client = MagicMock()
        auth_err_resp = MagicMock()
        auth_err_resp.status_code = status
        fake_client.get = AsyncMock(return_value=auth_err_resp)
        with patch.object(fps, "get_flight_pricing_client", return_value=fake_client):
            res = asyncio.run(
                fps.fetch_flight_prices(
                    "TPE",
                    "NRT",
                    departure_at="2026-11-01",
                    token="expired-token",
                    timeout=2.0,
                )
            )
        assert res == []
        assert fake_client.get.await_count == 1
