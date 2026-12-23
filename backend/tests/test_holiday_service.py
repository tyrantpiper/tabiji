# -*- coding: utf-8 -*-
"""
Unit, Property-Based, and Security Tests for Holiday Service & Public API (Slice 1)
Covers AC-PBT-1, AC-Accuracy-2, AC-Resolver-3, AC-Security-4, and Stage 1 Safety-Net Fixes.
"""

from fastapi.testclient import TestClient
import json
import pytest

from main import app
from services import holiday_service as hs


POPULAR_30_SPECS = (
    "TW", "JP", "KR", "TH", "VN", "MY", "MO", "HK", "SG", "CN",
    "US", "GB", "GB-SCT", "FR", "DE", "IT", "ES", "CH", "NL", "AU",
    "NZ", "CA", "AE", "IS", "AT", "CZ", "PT", "GR", "SE", "NO",
)


# ==================== AC-PBT-1: Monotonic Date & Invariant Conservation ====================

def test_pbt_monotonic_dates_non_empty_names_across_2020_2035():
    for year in range(hs.MIN_HOLIDAY_YEAR, hs.MAX_HOLIDAY_YEAR + 1):
        for spec in POPULAR_30_SPECS:
            cc, sub = hs.parse_country_spec(spec)
            payload = hs.get_public_holidays(year, cc, sub)
            assert payload["supported"] is True, f"{year}/{spec} must be supported"
            assert payload["year"] == year
            assert payload["country"] == cc
            assert payload["source"] == "python-holidays"
            items = payload["holidays"]
            assert isinstance(items, list) and len(items) > 0, f"{year}/{spec} unexpectedly empty"

            prev_date = ""
            for h in items:
                d_str = h["date"]
                assert d_str.startswith(f"{year}-"), f"{year}/{spec} out-of-year date {d_str}"
                if prev_date:
                    assert prev_date < d_str, f"{year}/{spec} dates not strictly ascending: {prev_date} >= {d_str}"
                prev_date = d_str
                for field in ("local_name", "name", "display_name_zh", "display_name_en"):
                    assert isinstance(h[field], str) and h[field].strip(), f"{year}/{spec} {d_str} empty {field}"
                # Stage 1 safety-net: concise display_name_zh (never unbounded 235-char soup)
                assert len(h["display_name_zh"]) <= 120, f"{year}/{spec} {d_str} bloated zh: {h['display_name_zh']}"


def test_lru_cache_returns_defensive_copies_and_resets():
    p1 = hs.get_public_holidays(2026, "JP")
    p1["holidays"][0]["display_name_zh"] = "MUTATED"
    p2 = hs.get_public_holidays(2026, "JP")
    assert p2["holidays"][0]["display_name_zh"] != "MUTATED"
    assert len(hs._HOLIDAY_CACHE) >= 1
    hs.__reset_holiday_service_for_testing()
    assert len(hs._HOLIDAY_CACHE) == 0


# ==================== AC-Accuracy-2: 2026 Key Tourist Destinations ====================

def test_2026_tw_new_five_holidays_and_little_nye():
    payload = hs.get_public_holidays(2026, "TW")
    by_date = {h["date"]: h for h in payload["holidays"]}
    # Stage 1 fix: consecutive "農曆除夕" (02-15 & 02-16) normalizes earlier day to 小年夜
    assert "2026-02-15" in by_date
    assert by_date["2026-02-15"]["display_name_zh"] == "小年夜"
    assert by_date["2026-02-15"]["display_name_en"] == "Little New Year's Eve"
    assert by_date["2026-02-16"]["display_name_zh"] == "農曆除夕"
    # New statutory holidays
    assert "勞動節" in by_date["2026-05-01"]["display_name_zh"]
    assert "孔子" in by_date["2026-09-28"]["display_name_zh"]
    assert "光復" in by_date["2026-10-25"]["display_name_zh"]
    assert "行憲" in by_date["2026-12-25"]["display_name_zh"]


def test_2026_jp_golden_week_and_silver_week():
    payload = hs.get_public_holidays(2026, "JP")
    by_date = {h["date"]: h for h in payload["holidays"]}
    assert by_date["2026-05-03"]["display_name_zh"] == "憲法記念日"
    assert by_date["2026-05-03"]["display_name_en"] == "Constitution Day"
    assert by_date["2026-05-06"]["display_name_zh"] == "振替休日"
    assert by_date["2026-09-22"]["display_name_zh"] == "国民の休日"


def test_2026_cn_uses_traditional_chinese():
    payload = hs.get_public_holidays(2026, "CN")
    by_date = {h["date"]: h for h in payload["holidays"]}
    assert "春節" in by_date["2026-02-17"]["display_name_zh"]
    assert "國慶節" in by_date["2026-10-01"]["display_name_zh"]
    # Must NOT emit Simplified characters for display_name_zh
    assert "春节" not in by_date["2026-02-17"]["display_name_zh"]
    assert "国庆节" not in by_date["2026-10-01"]["display_name_zh"]


def test_2026_th_vn_gb_and_gb_sct():
    th = {h["date"]: h for h in hs.get_public_holidays(2026, "TH")["holidays"]}
    assert "潑水節" in th["2026-04-13"]["display_name_zh"]
    assert "Songkran" in th["2026-04-13"]["display_name_en"]
    # TH 2026-12-05 stays concise (<= 120 chars, not 235-char raw concatenation)
    assert len(th["2026-12-05"]["display_name_zh"]) <= 120

    vn = {h["date"]: h for h in hs.get_public_holidays(2026, "VN")["holidays"]}
    assert "2026-02-17" in vn
    assert "春節" in vn["2026-02-17"]["display_name_zh"]

    gb_default = hs.get_public_holidays(2026, "GB")
    assert gb_default["subdiv"] == "ENG"
    gb_dates = {h["date"]: h for h in gb_default["holidays"]}
    assert "2026-04-06" in gb_dates  # Easter Monday
    assert "2026-08-31" in gb_dates  # Late Summer Bank Holiday

    gb_sct = hs.get_public_holidays(2026, "GB", "SCT")
    assert gb_sct["subdiv"] == "SCT"
    sct_dates = {h["date"]: h for h in gb_sct["holidays"]}
    assert "2026-01-02" in sct_dates  # New Year Holiday (Scotland)
    assert "2026-11-30" in sct_dates
    assert sct_dates["2026-11-30"]["display_name_en"] == "Saint Andrew's Day"
    assert "聖安德魯日" in sct_dates["2026-11-30"]["display_name_zh"]


def test_nationwide_only_for_us_de_au_my():
    for cc in ("US", "DE", "AU", "MY"):
        p = hs.get_public_holidays(2026, cc)
        assert p["subdiv"] is None
        assert p["supported"] is True
        assert all(h["is_global"] is True for h in p["holidays"])


# ==================== AC-Resolver-3: Anti-Misclassification & Safety-Net Coords ====================

def test_text_resolver_anti_misclassification():
    assert hs.infer_country_from_text("Central Park New York") == "US"
    assert hs.infer_country_from_text("Venice Italy") == "IT"
    assert hs.infer_country_from_text("Have a nice trip") is None
    assert hs.infer_country_from_text("Europe 101") is None
    assert hs.infer_country_from_text("Come with us 2026") is None
    assert hs.infer_country_from_text("US Road Trip") == "US"
    assert hs.infer_country_from_text("Shinjuku & Ikebukuro") == "JP"
    assert hs.infer_country_from_text("Edinburgh 5-day trip") == "GB-SCT"
    assert hs.infer_country_from_text("愛丁堡蘇格蘭高地之旅") == "GB-SCT"
    assert hs.infer_country_from_text("London 5-day trip") == "GB"
    assert hs.infer_country_from_text("uk trip") == "GB"
    assert hs.infer_country_from_text("尼斯南法海灘") == "FR"
    assert hs.infer_country_from_text("澳門威尼斯人") == "MO"
    assert hs.infer_country_from_text("Belfast Northern Ireland") == "GB-NIR"
    assert hs.infer_country_from_text("神秘小島之旅") is None


def test_coord_resolver_micro_territories_and_scotland_refinement():
    # Macau MUST NOT be hijacked to HK by HK's 150km city anchor
    assert hs.infer_country_from_coords_safe(22.1987, 113.5439) == "MO"
    # Hong Kong (incl. Sheung Shui) vs Shenzhen CBD (must NOT be hijacked to HK)
    assert hs.infer_country_from_coords_safe(22.3193, 114.1694) == "HK"
    assert hs.infer_country_from_coords_safe(22.5010, 114.1280) == "HK"
    assert hs.infer_country_from_coords_safe(22.5431, 114.0579) == "CN"
    # Singapore vs Johor Bahru (must NOT be hijacked to SG)
    assert hs.infer_country_from_coords_safe(1.3521, 103.8198) == "SG"
    assert hs.infer_country_from_coords_safe(1.4927, 103.7414) == "MY"
    # US non-contiguous tourist states (Hawaii & Alaska) & Canadian hubs (must NOT be hijacked to US)
    assert hs.infer_country_from_coords_safe(21.3069, -157.8583) == "US"
    assert hs.infer_country_from_coords_safe(61.2181, -149.9003) == "US"
    assert hs.infer_country_from_coords_safe(49.2827, -123.1207) == "CA"
    assert hs.infer_country_from_coords_safe(43.6532, -79.3832) == "CA"
    assert hs.infer_country_from_coords_safe(45.5017, -73.5673) == "CA"
    # European & Asian border hubs (prevents smaller neighboring BBox hijacks)
    assert hs.infer_country_from_coords_safe(33.5902, 130.4017) == "JP"  # Fukuoka
    assert hs.infer_country_from_coords_safe(33.2655, 131.3550) == "JP"  # Yufuin
    assert hs.infer_country_from_coords_safe(48.1351, 11.5820) == "DE"  # Munich
    assert hs.infer_country_from_coords_safe(48.2082, 16.3738) == "AT"  # Vienna
    assert hs.infer_country_from_coords_safe(43.7102, 7.2620) == "FR"  # Nice
    assert hs.infer_country_from_coords_safe(48.5734, 7.7521) == "FR"  # Strasbourg
    assert hs.infer_country_from_coords_safe(41.0082, 28.9784) == "TR"  # Istanbul
    # Scotland positive cases
    assert hs.infer_country_from_coords_safe(55.9533, -3.1883) == "GB-SCT"  # Edinburgh
    assert hs.infer_country_from_coords_safe(55.8642, -4.2518) == "GB-SCT"  # Glasgow
    # England & Northern Ireland negative cases (must NEVER be misclassified as GB-SCT or IE)
    assert hs.infer_country_from_coords_safe(51.5074, -0.1278) == "GB"  # London
    assert hs.infer_country_from_coords_safe(54.9783, -1.6178) == "GB"  # Newcastle
    assert hs.infer_country_from_coords_safe(55.7000, -2.0000) == "GB"  # Berwick/Northumberland
    assert hs._is_scotland_coord(54.9966, -7.3086) is False  # Derry
    assert hs._is_scotland_coord(55.2408, -6.5116) is False  # Giant's Causeway
    assert hs.infer_country_from_coords_safe(54.5973, -5.9301) == "GB-NIR"  # Belfast
    assert hs.infer_country_from_coords_safe(54.9966, -7.3086) == "GB-NIR"  # Derry
    assert hs.infer_country_from_coords_safe(55.2408, -6.5116) == "GB-NIR"  # Giant's Causeway
    assert hs.infer_country_from_coords_safe(53.3498, -6.2603) == "IE"  # Dublin
    # Zero/invalid coords strictly None
    assert hs.infer_country_from_coords_safe(0, 0) is None
    assert hs.infer_country_from_coords_safe(None, None) is None
    assert hs.infer_country_from_coords_safe("bad", "coord") is None


def test_parse_valid_coord_handles_large_json_int_without_overflow_and_benign_controls():
    # Regression for Batch 1 CONFIRMED finding: 310-digit JSON int exceeds float64 (~1.797e308)
    huge_int = json.loads("1" + "0" * 309)
    assert huge_int == 10**309
    assert hs._parse_valid_coord(10**309, 139.6503) is None
    assert hs._parse_valid_coord(35.6762, -(10**309)) is None
    assert hs._parse_valid_coord(huge_int, 139.6503) is None
    assert hs.infer_country_from_coords_safe(10**309, 139.6503) is None
    assert hs.infer_country_from_coords_safe(35.6762, -huge_int) is None

    # Mantis Block G benign controls: NaN/Inf/bool/None rejected; valid Macau coords preserved
    assert hs._parse_valid_coord(float("nan"), 139.6503) is None
    assert hs._parse_valid_coord(float("inf"), 139.6503) is None
    assert hs._parse_valid_coord(float("-inf"), 139.6503) is None
    assert hs._parse_valid_coord("1e309", 139.6503) is None
    assert hs._parse_valid_coord(True, 139.6503) is None
    assert hs._parse_valid_coord(False, 139.6503) is None
    assert hs._parse_valid_coord(None, 139.6503) is None
    assert hs._parse_valid_coord(22.1987, 113.5439) == (22.1987, 113.5439)
    assert hs.infer_country_from_coords_safe(22.1987, 113.5439) == "MO"


def test_default_placeholder_flight_filtered_but_real_tpe_nrt_preserved():
    default_flight = {
        "outbound": [
            {
                "dep_airport": "TPE",
                "arr_airport": "NRT",
                "airline": "",
                "code": "",
                "dep_date": "",
                "dep_time": "",
            }
        ]
    }
    assert hs.extract_valid_arrival_airport(default_flight) is None
    assert hs.resolve_day_country_spec(
        day_num=1,
        trip_title="神秘小島之旅",
        flight_info=default_flight,
    ) is None

    # Real user-configured TPE -> NRT tagged by getLeanItinerary.ts must be preserved
    real_tpe_nrt = {
        "outbound": [
            {
                "dep_airport": "TPE",
                "arr_airport": "NRT",
                "is_user_configured": True,
            }
        ]
    }
    assert hs.extract_valid_arrival_airport(real_tpe_nrt) == "NRT"
    assert hs.resolve_day_country_spec(
        day_num=1,
        trip_title="神秘小島之旅",
        flight_info=real_tpe_nrt,
    ) == "JP"

    # IATA Scotland & Taiwan airports
    assert hs.infer_country_from_iata("EDI") == "GB-SCT"
    assert hs.infer_country_from_iata("TPE") == "TW"
    assert hs.infer_country_from_iata("TSA") == "TW"
    assert hs.infer_country_from_iata("KHH") == "TW"
    assert hs.infer_country_from_iata("RMQ") == "TW"


# ==================== AC-Security-4: FastAPI Endpoint Validation & Caching ====================

def test_holidays_api_valid_and_subdiv_routes():
    client = TestClient(app)

    res_jp = client.get("/api/travel-data/holidays/2026/JP.json")
    assert res_jp.status_code == 200
    assert res_jp.headers["cache-control"] == "public, max-age=2592000, s-maxage=2592000"
    assert res_jp.headers["x-content-type-options"] == "nosniff"
    body_jp = res_jp.json()
    assert body_jp["supported"] is True
    assert body_jp["country"] == "JP"
    assert body_jp["subdiv"] is None

    # Extensionless + lowercase + GB default ENG parity
    res_gb = client.get("/api/travel-data/holidays/2026/gb")
    assert res_gb.status_code == 200
    assert res_gb.json()["country"] == "GB"
    assert res_gb.json()["subdiv"] == "ENG"

    # GB-SCT path & query parity
    res_sct_path = client.get("/api/travel-data/holidays/2026/GB-SCT.json")
    res_sct_query = client.get("/api/travel-data/holidays/2026/GB?subdiv=SCT")
    assert res_sct_path.status_code == 200
    assert res_sct_query.status_code == 200
    assert res_sct_path.json() == res_sct_query.json()
    assert res_sct_path.json()["subdiv"] == "SCT"


@pytest.mark.parametrize(
    "path",
    [
        "/api/travel-data/holidays/1999/JP.json",
        "/api/travel-data/holidays/2099/JP.json",
        "/api/travel-data/holidays/abc/JP.json",
        "/api/travel-data/holidays/2026/JPN.json",
        "/api/travel-data/holidays/2026/1A.json",
        "/api/travel-data/holidays/2026/JP.xml",
        "/api/travel-data/holidays/2026/GB-SCT?subdiv=ENG",
        "/api/travel-data/holidays/2026/GB?subdiv=BAD!SUB",
        "/api/travel-data/holidays/%202026/JP.json",
        "/api/travel-data/holidays/2026/%20JP.json",
    ],
)
def test_holidays_api_rejects_invalid_inputs_with_400(path: str):
    client = TestClient(app)
    res = client.get(path)
    assert res.status_code == 400


def test_holidays_api_unsupported_country_or_subdiv_returns_200_never_500():
    client = TestClient(app)

    for path in (
        "/api/travel-data/holidays/2026/XX.json",
        "/api/travel-data/holidays/2026/GB-INVALID.json",
    ):
        res = client.get(path)
        assert res.status_code == 200
        assert res.headers["cache-control"] == "public, max-age=86400, s-maxage=86400"
        body = res.json()
        assert body["supported"] is False
        assert body["holidays"] == []


def test_unsupported_queries_do_not_evict_valid_lru_entries():
    hs.__reset_holiday_service_for_testing()
    hs.get_public_holidays(2026, "JP")
    assert (2026, "JP", None) in hs._HOLIDAY_CACHE

    # Flood >512 invalid subdivs: valid JP entry MUST remain cached (zero LRU eviction DoS)
    for idx in range(hs.MAX_HOLIDAY_CACHE_ENTRIES + 16):
        res = hs.get_public_holidays(2026, "GB", f"BAD{idx:04d}")
        assert res["supported"] is False
    assert (2026, "JP", None) in hs._HOLIDAY_CACHE
    assert len(hs._HOLIDAY_CACHE) == 1
