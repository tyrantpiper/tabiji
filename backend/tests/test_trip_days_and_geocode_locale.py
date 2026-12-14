"""
Phase 2 Tests:
1. Shared `calculate_trip_days` (preserving `routers.mcp.calculate_trip_days` & positive integer keys)
2. `GET /api/trips`, `GET /api/trips/{trip_id}`, `GET /api/itinerary/latest` expose accurate `total_days`
3. `POST /api/trips/items` enforces `ge=1, le=365`, trip date upper bound, dirty-trip compatibility,
   draft-trip freedom, zero `private_owner_id` select (no Postgres 42703), and Private Item Oracle defense
4. `POST /api/geocode/search` & `smart_geocode_logic` propagate `locale` (`en` -> Photon `lang=en`,
   Nominatim `Accept-Language: en,zh-TW;q=0.5`, English LANDMARKS_DB name, skip Chinese overwrite;
   `zh` -> zero extra Photon kwargs preserving existing `fake_photon` sentinels)
"""

import json
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from httpx import AsyncClient, ASGITransport

from main import app
from utils.helpers import calculate_trip_days
from routers.mcp import calculate_trip_days as mcp_calculate_trip_days
from services import geocode_service


OWNER_ID = "11111111-1111-1111-1111-111111111111"
COLLAB_ID = "22222222-2222-2222-2222-222222222222"
TRIP_ID = "b260f84f-cdea-4a00-a5f1-91564d31d966"


# ═══════════════════════════════════════════════════════════════════════════════
# 1. Shared calculate_trip_days
# ═══════════════════════════════════════════════════════════════════════════════


def test_calculate_trip_days_shared_and_positive_int_keys():
    assert calculate_trip_days is mcp_calculate_trip_days

    assert calculate_trip_days({"start_date": "2026-05-01", "end_date": "2026-05-03"}) == 3
    assert calculate_trip_days({"start_date": "2026-05-01", "end_date": "2026-05-01"}) == 1
    assert calculate_trip_days({}) == 1

    # Non-positive / non-numeric / Unicode superscript keys in daily_locations must NOT crash or inflate total_days
    assert calculate_trip_days({"content": {"daily_locations": {"0": {}, "-1": {}, "meta": {}, "²": {}, "³": {}}}}) == 1
    assert calculate_trip_days({"content": {"daily_locations": {"0": {}, "4": {}}}}) == 4

    # Space-separated ISO timestamps (e.g. Postgres timestamptz text) parse accurately
    assert calculate_trip_days({"start_date": "2026-05-01 00:00:00", "end_date": "2026-05-03 00:00:00"}) == 3

    # Shortened trip with explicit dates ignores stale higher daily_locations keys
    assert calculate_trip_days({
        "start_date": "2026-05-01",
        "end_date": "2026-05-03",
        "content": {"daily_locations": {"1": {}, "5": {}}},
    }) == 3

    # Capped at 365
    assert calculate_trip_days({"start_date": "2026-01-01", "end_date": "2029-01-01"}) == 365
    assert calculate_trip_days({"total_days": 999}) == 365
    assert calculate_trip_days({}, max_item_day=6) == 6


# ═══════════════════════════════════════════════════════════════════════════════
# 2. GET /api/trips, GET /api/trips/{trip_id}, GET /api/itinerary/latest
# ═══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_trip_read_endpoints_include_total_days():
    from utils.deps import get_supabase, get_verified_user

    trip_row = {
        "id": TRIP_ID,
        "title": "3 Day Kyoto",
        "creator_name": "Ryan",
        "created_by": OWNER_ID,
        "user_id": OWNER_ID,
        "start_date": "2026-05-01",
        "end_date": "2026-05-03",
        # Stale Day 5 daily_locations after shortening MUST NOT inflate total_days on any read endpoint
        "content": {"daily_locations": {"1": {"name": "Kyoto"}, "5": {"name": "Stale"}}},
        "share_code": "123456",
        "public_id": "pub_12345678",
    }

    mock_sb = MagicMock()

    def table_side_effect(name):
        tbl = MagicMock()
        if name == "user_trips_view":
            tbl.select.return_value.eq.return_value.execute.return_value.data = [trip_row]
            tbl.select.return_value.eq.return_value.order.return_value.limit.return_value.execute.return_value.data = [trip_row]
        elif name == "itineraries":
            tbl.select.return_value.eq.return_value.execute.return_value.data = [trip_row]
        elif name == "trip_members":
            tbl.select.return_value.eq.return_value.execute.return_value.data = [
                {"id": "mem-1", "user_id": OWNER_ID, "user_name": "Ryan", "user_avatar": None}
            ]
        elif name == "itinerary_items":
            chain = tbl.select.return_value.eq.return_value.order.return_value.order.return_value.order.return_value
            chain.execute.return_value.data = []
        return tbl

    mock_sb.table.side_effect = table_side_effect
    app.dependency_overrides[get_supabase] = lambda: mock_sb
    app.dependency_overrides[get_verified_user] = lambda: OWNER_ID

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            r_list = await client.get("/api/trips", headers={"X-User-ID": OWNER_ID})
            assert r_list.status_code == 200
            assert r_list.json()[0]["total_days"] == 3

            r_detail = await client.get(f"/api/trips/{TRIP_ID}", headers={"X-User-ID": OWNER_ID})
            assert r_detail.status_code == 200
            assert r_detail.json()["total_days"] == 3

            r_latest = await client.get("/api/trips/itinerary/latest", headers={"X-User-ID": OWNER_ID})
            assert r_latest.status_code == 200
            assert r_latest.json()["total_days"] == 3
    finally:
        app.dependency_overrides.clear()


# ═══════════════════════════════════════════════════════════════════════════════
# 3. POST /api/trips/items Day Bounds, Benign Control & Private Item Oracle
# ═══════════════════════════════════════════════════════════════════════════════


def _make_create_item_sb(
    *,
    start_date="2026-05-01",
    end_date="2026-05-03",
    existing_items=None,
    member_user_id=OWNER_ID,
):
    select_calls = []
    inserted_rows = []
    mock_sb = MagicMock()

    def table_side_effect(name):
        tbl = MagicMock()
        if name == "trip_members":
            tbl.select.return_value.eq.return_value.eq.return_value.execute.return_value.data = [
                {"user_id": member_user_id}
            ]
        elif name == "itineraries":
            def capture_select(cols):
                select_calls.append(("itineraries", cols))
                m = MagicMock()
                m.eq.return_value.execute.return_value.data = [
                    {
                        "id": TRIP_ID,
                        "title": "3 Day Kyoto",
                        "start_date": start_date,
                        "end_date": end_date,
                        "created_by": OWNER_ID,
                        "content": {},
                    }
                ]
                return m

            tbl.select.side_effect = capture_select
        elif name == "itinerary_items":
            def capture_select(cols):
                select_calls.append(("itinerary_items", cols))
                m = MagicMock()
                m.eq.return_value.execute.return_value.data = existing_items if existing_items is not None else []
                return m

            tbl.select.side_effect = capture_select

            def capture_insert(payload):
                inserted_rows.append(payload)
                m = MagicMock()
                m.execute.return_value.data = [{**payload, "id": "item-new"}]
                return m

            tbl.insert.side_effect = capture_insert
        return tbl

    mock_sb.table.side_effect = table_side_effect
    return mock_sb, inserted_rows, select_calls


@pytest.mark.asyncio
async def test_create_item_rejects_invalid_and_out_of_bounds_days_and_allows_valid():
    from utils.deps import get_supabase, get_verified_user

    mock_sb, inserted, select_calls = _make_create_item_sb(
        start_date="2026-05-01",
        end_date="2026-05-03",
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb
    app.dependency_overrides[get_verified_user] = lambda: OWNER_ID

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            # 1. Pydantic bounds: day_number < 1 or > 365 -> 422
            for bad_day in (0, -2, 366):
                r_bad = await client.post(
                    "/api/trips/items",
                    json={
                        "itinerary_id": TRIP_ID,
                        "day_number": bad_day,
                        "time_slot": "10:00",
                        "place_name": "Kiyomizu-dera",
                        "category": "sightseeing",
                        "lat": 34.9949,
                        "lng": 135.785,
                        "preserve_coords": True,
                    },
                )
                assert r_bad.status_code == 422

            # 2. Out-of-bounds for 3-day trip -> 400
            r_oob = await client.post(
                "/api/trips/items",
                json={
                    "itinerary_id": TRIP_ID,
                    "day_number": 9,
                    "time_slot": "10:00",
                    "place_name": "Kiyomizu-dera",
                    "category": "sightseeing",
                    "lat": 34.9949,
                    "lng": 135.785,
                    "preserve_coords": True,
                },
            )
            assert r_oob.status_code == 400
            assert "3 天" in r_oob.json()["detail"]
            assert len(inserted) == 0

            # 3. Benign Control: Day 3 on 3-day trip -> 200
            r_ok = await client.post(
                "/api/trips/items",
                json={
                    "itinerary_id": TRIP_ID,
                    "day_number": 3,
                    "time_slot": "10:00",
                    "place_name": "Kiyomizu-dera",
                    "category": "sightseeing",
                    "lat": 34.9949,
                    "lng": 135.785,
                    "preserve_coords": True,
                },
            )
            assert r_ok.status_code == 200
            assert inserted[0]["day_number"] == 3

            # 4. SQL safety: NEVER select non-existent `private_owner_id` column on itinerary_items
            for tbl_name, cols in select_calls:
                if tbl_name == "itinerary_items":
                    assert "private_owner_id" not in cols
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_create_item_private_item_oracle_and_draft_trip_compatibility():
    from utils.deps import get_supabase, get_verified_user

    # 3-day trip with owner's PRIVATE Day 5 item
    private_day5_items = [
        {"day_number": 5, "place_name": "Secret Ring Shop", "location_lat": 35.0, "location_lng": 135.7, "is_private": True}
    ]

    # Collaborator MUST NOT learn about owner's private Day 5 (sees max=3 -> 400)
    mock_sb_collab, _, _ = _make_create_item_sb(
        start_date="2026-05-01",
        end_date="2026-05-03",
        existing_items=private_day5_items,
        member_user_id=COLLAB_ID,
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb_collab
    app.dependency_overrides[get_verified_user] = lambda: COLLAB_ID
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            r_probe = await client.post(
                "/api/trips/items",
                json={
                    "itinerary_id": TRIP_ID,
                    "day_number": 5,
                    "time_slot": "10:00",
                    "place_name": "Probe Place",
                    "category": "sightseeing",
                    "lat": 35.0,
                    "lng": 135.7,
                    "preserve_coords": True,
                },
            )
            assert r_probe.status_code == 400
            assert "3 天" in r_probe.json()["detail"]
    finally:
        app.dependency_overrides.clear()

    # Owner CAN still add to legacy Day 5, but NOT Day 6
    mock_sb_owner, inserted_owner, _ = _make_create_item_sb(
        start_date="2026-05-01",
        end_date="2026-05-03",
        existing_items=private_day5_items,
        member_user_id=OWNER_ID,
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb_owner
    app.dependency_overrides[get_verified_user] = lambda: OWNER_ID
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            r_day5 = await client.post(
                "/api/trips/items",
                json={
                    "itinerary_id": TRIP_ID,
                    "day_number": 5,
                    "time_slot": "11:00",
                    "place_name": "Dinner",
                    "category": "food",
                    "lat": 35.0,
                    "lng": 135.7,
                    "preserve_coords": True,
                },
            )
            assert r_day5.status_code == 200
            assert len(inserted_owner) == 1

            r_day6 = await client.post(
                "/api/trips/items",
                json={
                    "itinerary_id": TRIP_ID,
                    "day_number": 6,
                    "time_slot": "11:00",
                    "place_name": "Ghost Day",
                    "category": "food",
                    "lat": 35.0,
                    "lng": 135.7,
                    "preserve_coords": True,
                },
            )
            assert r_day6.status_code == 400
    finally:
        app.dependency_overrides.clear()

    # Draft trip with NO dates is not locked to Day 1
    mock_sb_draft, inserted_draft, _ = _make_create_item_sb(
        start_date=None,
        end_date=None,
        existing_items=[],
        member_user_id=OWNER_ID,
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb_draft
    app.dependency_overrides[get_verified_user] = lambda: OWNER_ID
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            r_draft = await client.post(
                "/api/trips/items",
                json={
                    "itinerary_id": TRIP_ID,
                    "day_number": 5,
                    "time_slot": "10:00",
                    "place_name": "Draft Spot",
                    "category": "sightseeing",
                    "lat": 35.0,
                    "lng": 135.7,
                    "preserve_coords": True,
                },
            )
            assert r_draft.status_code == 200
            assert inserted_draft[0]["day_number"] == 5
    finally:
        app.dependency_overrides.clear()

    # Space-separated timestamps and inverted explicit dates still enforce upper bound (no bypass!)
    for s_date, e_date, bad_day, expected_max in (
        ("2026-05-01 00:00:00", "2026-05-03 00:00:00", 5, "3 天"),
        ("2026-05-05", "2026-05-01", 5, "1 天"),
    ):
        mock_sb_edge, inserted_edge, _ = _make_create_item_sb(
            start_date=s_date,
            end_date=e_date,
            existing_items=[],
            member_user_id=OWNER_ID,
        )
        app.dependency_overrides[get_supabase] = lambda: mock_sb_edge
        app.dependency_overrides[get_verified_user] = lambda: OWNER_ID
        try:
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://testserver") as client:
                r_edge = await client.post(
                    "/api/trips/items",
                    json={
                        "itinerary_id": TRIP_ID,
                        "day_number": bad_day,
                        "time_slot": "10:00",
                        "place_name": "Out of Range Spot",
                        "category": "sightseeing",
                        "lat": 35.0,
                        "lng": 135.7,
                        "preserve_coords": True,
                    },
                )
                assert r_edge.status_code == 400
                assert expected_max in r_edge.json()["detail"]
                assert len(inserted_edge) == 0
        finally:
            app.dependency_overrides.clear()


# ═══════════════════════════════════════════════════════════════════════════════
# 4. Geocode locale propagation (Photon lang=en, Nominatim Accept-Language, LANDMARKS_DB)
# ═══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_geocode_locale_en_and_zh_propagation():
    # 1. LANDMARKS_DB instant return switches between EN search and ZH display
    res_en_lm = await geocode_service.smart_geocode_logic("Tokyo Tower", locale="en")
    assert res_en_lm["source"] == "landmarks_db"
    assert res_en_lm["results"][0]["name"] == "Tokyo Tower"

    res_zh_lm = await geocode_service.smart_geocode_logic("Tokyo Tower", locale="zh")
    assert res_zh_lm["source"] == "landmarks_db"
    assert res_zh_lm["results"][0]["name"] == "東京鐵塔"

    # 2. Parenthetical instant return preserves English name when locale="en"
    res_en_paren = await geocode_service.smart_geocode_logic("淺草寺 (雷門拍照)", locale="en")
    assert res_en_paren["source"] == "landmarks_db"
    assert res_en_paren["results"][0]["name"] == "Senso-ji"
    assert res_en_paren["results"][0]["name"] != "淺草寺"

    res_zh_paren = await geocode_service.smart_geocode_logic("淺草寺 (雷門拍照)", locale="zh")
    assert res_zh_paren["source"] == "landmarks_db"
    assert res_zh_paren["results"][0]["name"] == "淺草寺"

    # 3. Photon receives lang="en" ONLY in EN mode; Nominatim receives locale-matched Accept-Language
    captured_photon_kwargs = []
    captured_nominatim_headers = []

    async def fake_photon(q, limit=25, lat=None, lng=None, zoom=None, location_bias_scale=None, osm_tag=None, country_code=None, bbox=None, **kwargs):
        captured_photon_kwargs.append(kwargs)
        return []

    class FakeResp:
        status_code = 200

        def json(self):
            return [
                {
                    "lat": "35.6895",
                    "lon": "139.6917",
                    "display_name": "Shinjuku, Tokyo, Japan",
                    "name": "Shinjuku",
                    "type": "suburb",
                    "class": "place",
                    "osm_type": "node",
                    "osm_id": 12345,
                }
            ]

    async def fake_get(self, url, params=None, headers=None, **kwargs):
        if "nominatim" in str(url):
            captured_nominatim_headers.append(headers or {})
        return FakeResp()

    with (
        patch("services.geocode_service.geocode_with_photon", side_effect=fake_photon),
        patch("httpx.AsyncClient.get", new=fake_get),
    ):
        await geocode_service.smart_geocode_logic("Unknown Cafe XYZ", allow_overpass=False, locale="en")
        assert any(kw.get("lang") == "en" for kw in captured_photon_kwargs)
        assert captured_nominatim_headers[-1].get("Accept-Language") == "en,zh-TW;q=0.5"

        captured_photon_kwargs.clear()
        await geocode_service.smart_geocode_logic("Unknown Cafe XYZ", allow_overpass=False, locale="zh")
        # In ZH mode, NO extra `lang` kwarg is passed (keeps all 9 legacy `fake_photon` sentinels passing!)
        assert all("lang" not in kw for kw in captured_photon_kwargs)
        assert captured_nominatim_headers[-1].get("Accept-Language") == "zh-TW,zh,en"


@pytest.mark.asyncio
async def test_geocode_with_photon_sets_lang_param_only_for_en():
    captured_params = []

    class FakePhotonResp:
        status_code = 200

        def __init__(self, data=None):
            self._data = data if data is not None else {
                "features": [
                    {
                        "properties": {"name": "Shibuya", "country": "Japan", "osm_value": "suburb"},
                        "geometry": {"coordinates": [139.7016, 35.658]},
                    }
                ]
            }
            self.content = json.dumps(self._data).encode("utf-8")

        def json(self):
            return self._data

    async def fake_get(self, url, params=None, **kwargs):
        captured_params.append(dict(params or {}))
        return FakePhotonResp()

    with patch("httpx.AsyncClient.get", new=fake_get):
        res_en = await geocode_service.geocode_with_photon("Shibuya", lang="en")
        assert captured_params[-1].get("lang") == "en"
        assert res_en and res_en[0]["name"] == "Shibuya"

        res_zh = await geocode_service.geocode_with_photon("Shibuya", lang="zh")
        assert "lang" not in captured_params[-1]
        assert res_zh and res_zh[0]["name"] == "Shibuya"

        res_default = await geocode_service.geocode_with_photon("Shibuya")
        assert "lang" not in captured_params[-1]
        assert res_default and res_default[0]["name"] == "Shibuya"


@pytest.mark.asyncio
async def test_geocode_router_converges_locale_and_enforces_max_length():
    captured_calls = []

    async def fake_smart_geocode(*args, **kwargs):
        captured_calls.append(kwargs)
        return {"results": [], "source": "none"}

    with patch("routers.geocode.smart_geocode_logic", side_effect=fake_smart_geocode):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            # CRLF-polluted en locale converges cleanly to "en"
            r_en = await client.post(
                "/api/geocode/search",
                json={"query": "Shibuya", "locale": "en-US\r\nINJECT"},
            )
            assert r_en.status_code == 200
            assert captured_calls[-1]["locale"] == "en"

            # Over-long locale (> 32 chars) rejected by Pydantic max_length=32
            r_long = await client.post(
                "/api/geocode/search",
                json={"query": "Shibuya", "locale": "e" * 33},
            )
            assert r_long.status_code == 422


@pytest.mark.asyncio
async def test_geocode_en_skips_chinese_display_overwrite_after_rerank():
    """Verify L5830 `not is_en` guard prevents overwriting Photon EN name with chinese_display."""
    no_coord_landmark = {
        "aliases": ["meiji shrine"],
        "search": "Meiji Shrine",
        "display": "明治神宮",
        "country": "JP",
    }

    async def fake_photon(q, limit=25, lat=None, lng=None, zoom=None, location_bias_scale=None, osm_tag=None, country_code=None, bbox=None, **kwargs):
        return [
            {
                "lat": 35.6764,
                "lng": 139.6993,
                "name": "Meiji Shrine",
                "display_name": "Meiji Shrine, Shibuya, Tokyo, Japan",
                "address": "Shibuya, Tokyo, Japan",
                "country": "JP",
                "type": "tourism",
                "osm_type": "way",
                "osm_id": 999001,
            }
        ]

    class EmptyNominatimResp:
        status_code = 200

        def json(self):
            return []

    async def fake_http_get(self, url, params=None, headers=None, **kwargs):
        return EmptyNominatimResp()

    with (
        patch("services.geocode_service.translate_famous_landmark", return_value=(["Meiji Shrine"], "明治神宮", no_coord_landmark)),
        patch("services.geocode_service.geocode_with_photon", side_effect=fake_photon),
        patch("httpx.AsyncClient.get", new=fake_http_get),
    ):
        res_en = await geocode_service.smart_geocode_logic("Meiji Shrine", lat=35.68, lng=139.70, allow_overpass=False, locale="en")
        assert res_en["results"][0]["name"] == "Meiji Shrine"

        res_zh = await geocode_service.smart_geocode_logic("Meiji Shrine", lat=35.68, lng=139.70, allow_overpass=False, locale="zh")
        assert res_zh["results"][0]["name"] == "明治神宮"


# ═══════════════════════════════════════════════════════════════════════════════
# 5. MCP manage_itinerary_node MAX_TRIP_DAYS & JSON-string content guards
# ═══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_mcp_manage_itinerary_node_draft_trip_max_days_and_json_string_content():
    def _build_mock_supabase(trip_row: dict):
        mock_sb = MagicMock()
        insert_mock = MagicMock()

        def _table(name: str):
            t = MagicMock()
            t.select.return_value = t
            t.eq.return_value = t
            t.order.return_value = t
            t.limit.return_value = t
            if name == "itineraries":
                t.execute.return_value = MagicMock(data=[trip_row])
            elif name == "itinerary_items":
                t.insert = insert_mock
                insert_chain = MagicMock()
                insert_chain.execute.return_value = MagicMock(data=[{"id": "item-new-1"}])
                insert_mock.return_value = insert_chain
                t.execute.return_value = MagicMock(data=[])
            else:
                t.execute.return_value = MagicMock(data=[])
            return t

        mock_sb.table.side_effect = _table
        return mock_sb, insert_mock

    async def _call_mcp(trip_row: dict, day_index: int):
        mock_sb, insert_mock = _build_mock_supabase(trip_row)
        transport = ASGITransport(app=app)
        with (
            patch("routers.mcp.get_verified_user", return_value=OWNER_ID),
            patch("routers.mcp.get_supabase", return_value=mock_sb),
        ):
            async with AsyncClient(transport=transport, base_url="http://testserver") as client:
                resp = await client.post(
                    "/api/mcp",
                    headers={"Authorization": "Bearer test-token"},
                    json={
                        "jsonrpc": "2.0",
                        "id": 99,
                        "method": "tools/call",
                        "params": {
                            "name": "manage_itinerary_node",
                            "arguments": {
                                "trip_id": TRIP_ID,
                                "day_index": day_index,
                                "action": "add",
                                "place_name": "Senso-ji",
                                "lat": 35.7148,
                                "lng": 139.7967,
                            },
                        },
                    },
                )
        return resp.json()["result"], insert_mock

    # 1. Draft trip (no dates, no daily_locations, no total_days): day 366 MUST be rejected
    draft_trip = {"id": TRIP_ID, "created_by": OWNER_ID, "title": "Draft Trip", "start_date": None, "end_date": None, "content": None}
    res_366, ins_366 = await _call_mcp(draft_trip, 366)
    assert res_366["isError"] is True
    assert "365" in res_366["content"][0]["text"]
    ins_366.assert_not_called()

    # 2. Draft trip: day 5 MUST be allowed
    res_5, ins_5 = await _call_mcp(draft_trip, 5)
    assert res_5.get("isError") is not True
    ins_5.assert_called_once()

    # 3. JSON-string content with daily_locations (2 days): day 3 MUST be rejected
    json_str_trip = {
        "id": TRIP_ID,
        "created_by": OWNER_ID,
        "title": "JSON Content Trip",
        "start_date": None,
        "end_date": None,
        "content": json.dumps({"daily_locations": {"1": {"name": "Tokyo"}, "2": {"name": "Kyoto"}}}),
    }
    res_json_oob, ins_json_oob = await _call_mcp(json_str_trip, 3)
    assert res_json_oob["isError"] is True
    assert "共 2 天" in res_json_oob["content"][0]["text"]
    ins_json_oob.assert_not_called()

    # 4. Malformed JSON-string content MUST NOT crash; still enforces MAX_TRIP_DAYS and allows valid days
    malformed_trip = {
        "id": TRIP_ID,
        "created_by": OWNER_ID,
        "title": "Malformed JSON Trip",
        "start_date": None,
        "end_date": None,
        "content": "{not-valid-json",
    }
    res_mal_oob, ins_mal_oob = await _call_mcp(malformed_trip, 366)
    assert res_mal_oob["isError"] is True
    assert "365" in res_mal_oob["content"][0]["text"]
    ins_mal_oob.assert_not_called()

    res_mal_ok, ins_mal_ok = await _call_mcp(malformed_trip, 2)
    assert res_mal_ok.get("isError") is not True
    ins_mal_ok.assert_called_once()

    # 5. Exact MAX_TRIP_DAYS boundary (365) on draft trip MUST be allowed
    res_365, ins_365 = await _call_mcp(draft_trip, 365)
    assert res_365.get("isError") is not True
    ins_365.assert_called_once()

    # 6. Boolean / non-positive day_index MUST be rejected cleanly
    for bad_day in (0, -1, True, False):
        res_bad, ins_bad = await _call_mcp(draft_trip, bad_day)
        assert res_bad["isError"] is True
        ins_bad.assert_not_called()

    # 7. Draft trip with non-positive / boolean / blank total_days MUST NOT falsely lock to 1 day
    for bogus_total in (0, -3, False, ""):
        bogus_td_trip = {**draft_trip, "total_days": bogus_total}
        res_ok2, ins_ok2 = await _call_mcp(bogus_td_trip, 2)
        assert res_ok2.get("isError") is not True
        ins_ok2.assert_called_once()
        res_oob366, ins_oob366 = await _call_mcp(bogus_td_trip, 366)
        assert res_oob366["isError"] is True
        ins_oob366.assert_not_called()

    # 8. Shortened explicit-date trip (3 days) with stale JSON-string daily_locations (5 days) MUST enforce 3 days
    shortened_trip = {
        "id": TRIP_ID,
        "created_by": OWNER_ID,
        "title": "Shortened Trip",
        "start_date": "2026-05-01",
        "end_date": "2026-05-03",
        "content": json.dumps({"daily_locations": {"1": {"name": "Tokyo"}, "5": {"name": "Stale"}}}),
    }
    res_short_oob, ins_short_oob = await _call_mcp(shortened_trip, 4)
    assert res_short_oob["isError"] is True
    assert "共 3 天" in res_short_oob["content"][0]["text"]
    ins_short_oob.assert_not_called()

    # 9. Non-positive daily_locations keys only ({"0": {}, "meta": "x"}) treated as draft (not locked to 1 day)
    non_pos_locs_trip = {
        "id": TRIP_ID,
        "created_by": OWNER_ID,
        "title": "Non-positive Locs Draft",
        "start_date": None,
        "end_date": None,
        "content": json.dumps({"daily_locations": {"0": {}, "meta": "x"}}),
    }
    res_non_pos_ok, ins_non_pos_ok = await _call_mcp(non_pos_locs_trip, 2)
    assert res_non_pos_ok.get("isError") is not True
    ins_non_pos_ok.assert_called_once()


