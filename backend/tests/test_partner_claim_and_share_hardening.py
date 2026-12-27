"""
Security Sentinel & Functional Regression Tests for:
- POST /api/trips/claim-partner (M1 Scheme B, PT-SEC-01..06)
- POST /api/trips/{trip_id}/leave & DELETE /api/user/{user_id}/data PARTNER orphan cleanup (PT-SEC-04)
- GET /api/trips/share/{public_id} hardening (PT-SEC-07..09)
- Mantis Block G benign controls (3-trip quota exemption, SYSTEM isolation, shared-WiFi multi-user, safe URLs)
"""

import asyncio
import copy
import json
import logging
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request as StarletteRequest

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import app
import routers.partner_trips as partner_trips_router
import routers.trips as trips_router
import routers.sample_trip as sample_trip_router
from utils.concurrency import __reset_locks_for_testing
from utils.deps import get_supabase, get_verified_user
from utils.idempotency import __reset_idempotency_cache_for_testing


USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"


class InMemoryQuery:
    def __init__(self, store, table_name, on_delete=None, on_insert=None):
        self.store = store
        self.table_name = table_name
        self._on_delete = on_delete
        self._on_insert = on_insert
        self._op = "select"
        self._payload = None
        self._filters = []
        self._orders = []
        self._limit = None
        self._single = False

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col, vals):
        self._filters.append(("in", col, list(vals)))
        return self

    def order(self, col, desc=False):
        self._orders.append((col, desc))
        return self

    def limit(self, n):
        self._limit = n
        return self

    def single(self):
        self._single = True
        return self

    def _matches(self, row):
        for kind, col, val in self._filters:
            if kind == "eq" and row.get(col) != val:
                return False
            if kind == "in" and row.get(col) not in val:
                return False
        return True

    def execute(self):
        delay = float(self.store.get("_slow_delay", 0.0) or 0.0)
        if delay > 0:
            time.sleep(delay)

        if self.store.get("_raise_on_table") == self.table_name and self._op == self.store.get("_raise_on_op", "insert"):
            raise RuntimeError("SECRET_DB_INTERNAL_CONNECTION_STRING_LEAK")

        rows = self.store.setdefault(self.table_name, [])

        if self._op == "select":
            matched = [dict(r) for r in rows if self._matches(r)]
            for col, desc in reversed(self._orders):
                matched.sort(key=lambda r: str(r.get(col) or ""), reverse=bool(desc))
            if self._limit is not None:
                matched = matched[: self._limit]
            if self._single:
                if len(matched) != 1:
                    raise RuntimeError("PGRST116 JSON object requested, multiple (or no) rows returned")
                return MagicMock(data=matched[0])
            return MagicMock(data=matched)

        if self._op == "insert":
            if self._on_insert:
                self._on_insert(self.table_name, self._payload)
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for entry in items:
                rec = dict(entry)
                if not rec.get("id"):
                    rec["id"] = str(uuid.uuid4())
                if "created_at" not in rec:
                    seq = self.store.get("_seq", 0) + 1
                    self.store["_seq"] = seq
                    rec["created_at"] = f"2026-12-25T00:00:{seq:02d}Z"
                rows.append(rec)
                inserted.append(dict(rec))
            return MagicMock(data=inserted)

        if self._op == "update":
            updated = []
            for r in rows:
                if self._matches(r):
                    r.update(self._payload)
                    updated.append(dict(r))
            return MagicMock(data=updated)

        if self._op == "delete":
            if self._on_delete:
                self._on_delete(self.table_name, list(self._filters))
            # Enforce simulated FK from expenses/itinerary_items -> itineraries if configured
            if self.table_name == "itineraries" and self.store.get("_enforce_fk", False):
                to_delete_ids = {r.get("id") for r in rows if self._matches(r)}
                for child_tbl in ("expenses", "itinerary_items"):
                    for child in self.store.get(child_tbl, []):
                        if child.get("itinerary_id") in to_delete_ids:
                            raise RuntimeError(f"23503 update or delete on table itineraries violates foreign key constraint on {child_tbl}")
            kept = []
            deleted = []
            for r in rows:
                if self._matches(r):
                    deleted.append(dict(r))
                else:
                    kept.append(r)
            self.store[self.table_name] = kept
            return MagicMock(data=deleted)

        return MagicMock(data=[])


class InMemorySupabase:
    def __init__(self, store=None):
        self.store = store if store is not None else {}
        self.delete_log = []
        self.insert_log = []

    def table(self, name):
        return InMemoryQuery(
            self.store,
            name,
            on_delete=lambda tbl, flt: self.delete_log.append((tbl, flt)),
            on_insert=lambda tbl, pay: self.insert_log.append((tbl, pay)),
        )


@pytest.fixture(autouse=True)
def _reset_state():
    __reset_locks_for_testing()
    __reset_idempotency_cache_for_testing()
    yield
    app.dependency_overrides.clear()
    __reset_locks_for_testing()
    __reset_idempotency_cache_for_testing()


def _make_base_store():
    return {
        "users": [{"id": USER_A, "name": "Alice", "avatar_url": None}],
        "itineraries": [],
        "itinerary_items": [],
        "trip_members": [],
        "expenses": [],
        "trip_capsule_entries": [],
        "user_preferences": [],
        "notifications": [],
        "push_subscriptions": [],
        "_enforce_fk": True,
    }


def _make_client(store, user_id_ref):
    db = InMemorySupabase(store)
    app.dependency_overrides[get_supabase] = lambda: db
    if callable(user_id_ref):
        app.dependency_overrides[get_verified_user] = user_id_ref
    else:
        app.dependency_overrides[get_verified_user] = lambda: user_id_ref
    return TestClient(app), db


# ═══════════════════════════════════════════════════════════════════════════════
# 1. Scheme B: POST /api/trips/claim-partner
# ═══════════════════════════════════════════════════════════════════════════════


def test_claim_partner_fumu_first_claim_and_idempotent_reclaim():
    store = _make_base_store()
    client, _ = _make_client(store, USER_A)

    res1 = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["status"] == "claimed"
    assert body1["partner_slug"] == "fumu"
    assert body1["title"] == "浮暮咖啡・高醫深夜散步地圖"
    trip_id = body1["trip_id"]
    assert trip_id

    # Verify DB invariants & PT-SEC-02 zero Cloudinary URLs
    assert len(store["itineraries"]) == 1
    trip_row = store["itineraries"][0]
    assert trip_row["created_by"] == "PARTNER"
    assert trip_row["share_code"] is None
    assert trip_row["cover_image"] is None
    assert trip_row["public_id"].startswith("pub_")
    assert trip_row["content"]["is_partner"] is True
    assert trip_row["content"]["partner_slug"] == "fumu"

    items = store["itinerary_items"]
    assert len(items) == 5
    for it in items:
        assert it["image_url"] is None
        assert it["image_urls"] == []
        assert it["preview_metadata"] == {}
        assert "後驛" not in (it.get("place_name") or "")
        assert "後驛" not in (it.get("notes") or "")

    # Second claim returns already_claimed with exact same trip_id
    res2 = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res2.status_code == 200
    body2 = res2.json()
    assert body2["status"] == "already_claimed"
    assert body2["trip_id"] == trip_id
    assert len(store["itineraries"]) == 1

    # Walking Google Maps URL & zero hardcoded unverified 01:00 closing time
    fumu_item = next(it for it in items if "浮暮" in (it.get("place_name") or ""))
    assert "travelmode=walking" in (fumu_item.get("link_url") or "")
    assert "01:00" not in (fumu_item.get("notes") or "")


@pytest.mark.parametrize(
    ("lang", "expected_title_substr"),
    [
        ("en", "Fumu Coffee"),
        ("ja", "浮暮コーヒー"),
        ("ko", "푸무 커피"),
    ],
)
def test_claim_partner_fumu_localized_foreign_guest_templates(lang, expected_title_substr):
    store = _make_base_store()
    client, _ = _make_client(store, USER_A)

    res = client.post("/api/trips/claim-partner", json={"slug": "fumu", "lang": lang})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "claimed"
    assert expected_title_substr in body["title"]

    items = store["itinerary_items"]
    assert len(items) == 5
    for it in items:
        assert it["image_url"] is None
        assert it["image_urls"] == []
        assert it["preview_metadata"] == {}
        assert "後驛" not in (it.get("place_name") or "")
        assert "01:00" not in (it.get("notes") or "")
    highlight = next(it for it in items if it.get("is_highlight"))
    assert "travelmode=walking" in (highlight.get("link_url") or "")


def test_claim_partner_rejects_invalid_lang():
    store = _make_base_store()
    client, _ = _make_client(store, USER_A)
    res = client.post("/api/trips/claim-partner", json={"slug": "fumu", "lang": "fr"})
    assert res.status_code == 422
    assert len(store["itineraries"]) == 0


def test_claim_partner_unknown_and_prototype_slug_return_404():
    store = _make_base_store()
    client, _ = _make_client(store, USER_A)

    for bad_slug in ("unknown", "constructor", "toString", "__proto__", "../etc", "fumu\nfoo", "FUMU", "fumu/x"):
        res = client.post("/api/trips/claim-partner", json={"slug": bad_slug})
        assert res.status_code == 404, f"Expected 404 for {bad_slug!r}, got {res.status_code}"
    assert len(store["itineraries"]) == 0


def test_claim_partner_exempt_from_3_trip_quota_and_isolated_from_system():
    store = _make_base_store()
    # User already owns 3 regular trips (free-tier cap)
    for i in range(3):
        tid = f"owned-{i}"
        store["itineraries"].append(
            {
                "id": tid,
                "title": f"My Trip {i}",
                "created_by": USER_A,
                "start_date": "2026-10-01",
                "end_date": "2026-10-03",
                "content": {},
            }
        )
        store["trip_members"].append({"itinerary_id": tid, "user_id": USER_A, "user_name": "Alice"})

    client, db = _make_client(store, USER_A)

    # 1. User at 3-trip cap can still claim PARTNER trip
    res_partner = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res_partner.status_code == 200
    assert res_partner.json()["status"] == "claimed"

    # 2. Benign control: seed_sample_trip still seeds SYSTEM trip without colliding with PARTNER
    res_sample = sample_trip_router.seed_sample_trip(user_id=USER_A, supabase=db)
    assert res_sample["status"] == "success"
    assert res_sample["is_sample"] is True

    # 3. Verify total trips = 3 owned + 1 PARTNER + 1 SYSTEM
    assert len(store["itineraries"]) == 5
    # And reclaiming PARTNER still deterministically finds PARTNER, ignoring SYSTEM
    res_reclaim = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res_reclaim.status_code == 200
    assert res_reclaim.json()["status"] == "already_claimed"
    assert res_reclaim.json()["trip_id"] == res_partner.json()["trip_id"]


@pytest.mark.asyncio
async def test_claim_partner_concurrent_toctou_and_post_insert_dedup_rollback():
    store = _make_base_store()
    store["_slow_delay"] = 0.02
    db = InMemorySupabase(store)

    def _req():
        return StarletteRequest(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/trips/claim-partner",
                "headers": [],
                "client": ("127.0.0.1", 10001),
            }
        )

    # 1. Two concurrent claims under per-(user_id, slug) lock -> 1 claimed, 1 already_claimed
    r1, r2 = await asyncio.gather(
        partner_trips_router.claim_partner_trip(
            _req(),
            partner_trips_router.ClaimPartnerTripRequest(slug="fumu"),
            idempotency_key=None,
            user_id=USER_A,
            supabase=db,
        ),
        partner_trips_router.claim_partner_trip(
            _req(),
            partner_trips_router.ClaimPartnerTripRequest(slug="fumu"),
            idempotency_key=None,
            user_id=USER_A,
            supabase=db,
        ),
    )
    statuses = sorted([r1["status"], r2["status"]])
    assert statuses == ["already_claimed", "claimed"]
    assert r1["trip_id"] == r2["trip_id"]
    assert len(store["itineraries"]) == 1

    # 2. Multi-instance post-insert dedup simulation (another container inserted an older row right before member insert)
    store2 = _make_base_store()
    older_id = "00000000-0000-4000-8000-000000000001"

    class MultiInstanceRaceSupabase(InMemorySupabase):
        def table(self, name):
            q = super().table(name)
            orig_exec = q.execute

            def _wrapped_exec():
                res = orig_exec()
                if name == "trip_members" and q._op == "insert":
                    # Inject an older competing PARTNER trip created concurrently on instance #2
                    store2["itineraries"].append(
                        {
                            "id": older_id,
                            "title": "浮暮咖啡・高醫深夜散步地圖",
                            "created_by": "PARTNER",
                            "created_at": "2026-12-24T23:59:59Z",
                            "content": {"is_partner": True, "partner_slug": "fumu"},
                        }
                    )
                    store2["trip_members"].append({"itinerary_id": older_id, "user_id": USER_A, "user_name": "Alice"})
                return res

            q.execute = _wrapped_exec
            return q

    race_db = MultiInstanceRaceSupabase(store2)
    r_race = await partner_trips_router.claim_partner_trip(
        _req(),
        partner_trips_router.ClaimPartnerTripRequest(slug="fumu"),
        idempotency_key=None,
        user_id=USER_A,
        supabase=race_db,
    )
    assert r_race["status"] == "already_claimed"
    assert r_race["trip_id"] == older_id
    # Newer duplicate was rolled back; only the older row remains
    assert [t["id"] for t in store2["itineraries"]] == [older_id]


def test_claim_partner_idempotency_key_and_error_sanitization():
    store = _make_base_store()
    client, _ = _make_client(store, USER_A)

    res1 = client.post(
        "/api/trips/claim-partner",
        json={"slug": "fumu"},
        headers={"Idempotency-Key": "claim-key-123"},
    )
    assert res1.status_code == 200
    assert res1.json()["status"] == "claimed"

    # Simulate DB outage; idempotency replay returns cached response cleanly
    store["_raise_on_table"] = "itineraries"
    res2 = client.post(
        "/api/trips/claim-partner",
        json={"slug": "fumu"},
        headers={"Idempotency-Key": "claim-key-123"},
    )
    assert res2.status_code == 200
    assert res2.json() == res1.json()

    # Fresh claim by another user hitting DB insert outage must NOT leak str(e)
    app.dependency_overrides[get_verified_user] = lambda: USER_B
    res_err = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res_err.status_code == 500
    assert "SECRET_DB_INTERNAL_CONNECTION_STRING_LEAK" not in res_err.text


def test_claim_partner_linked_master_strips_private_secrets_and_cloudinary(monkeypatch):
    store = _make_base_store()
    master_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    store["itineraries"].append(
        {
            "id": master_id,
            "public_id": "pub_fumu2026",
            "title": "浮暮咖啡母版\n[PRIVATE] 內部筆記",
            "creator_name": "Tabiji × 浮暮",
            "created_by": USER_B,
            "start_date": "2026-12-25",
            "end_date": "2026-12-25",
            "share_code": "SECRET_MASTER_JOIN",
            "cover_image": "https://res.cloudinary.com/demo/image/upload/v1/partners/fumu/hero.jpg",
            "content": {
                "currency": "TWD",
                "daily_locations": {"1": {"name": "浮暮", "lat": 22.6378855, "lng": 120.3081576}},
                "day_notes": {"1": "PRIVATE_DAY_NOTE"},
                "day_costs": {"1": [{"item": "SECRET_COST", "amount": 999}]},
                "credit_cards": [{"id": "c1", "name": "SECRET_CARD"}],
            },
        }
    )
    store["itinerary_items"].extend(
        [
            {
                "id": "m-priv-flag",
                "itinerary_id": master_id,
                "day_number": 1,
                "sort_order": 0,
                "time_slot": "19:00",
                "place_name": "Private Staff Room",
                "is_private": True,
            },
            {
                "id": "m-priv-title",
                "itinerary_id": master_id,
                "day_number": 1,
                "sort_order": 1,
                "time_slot": "19:30",
                "place_name": "［ＰＲＩＶＡＴＥ］\u200b秘密倉儲",
                "is_private": False,
            },
            {
                "id": "m-public",
                "itinerary_id": master_id,
                "day_number": 1,
                "sort_order": 2,
                "time_slot": "20:15:00",
                "place_name": "浮暮咖啡 Fumu Coffee",
                "category": "food",
                "notes": "手沖咖啡很棒\n[\u200bPRIVATE] 後台密碼 1234",
                "address": "高雄市三民區復興一路 205 巷 18 號\u2028[PRIVATE] 房東手機",
                "location_lat": 22.6378855,
                "location_lng": 120.3081576,
                "link_url": "https://www.google.com/maps/search/?api=1&query=22.6378855,120.3081576",
                "website_link": "https://www.instagram.com/fumu_coffee/",
                "sub_items": [
                    {"name": "合法連結", "link": "https://www.instagram.com/fumu_coffee/"},
                    {"name": "惡意腳本", "link": "javascript:alert(1)"},
                    {"name": "[PRIVATE] 隱藏備忘", "desc": "secret"},
                ],
                "memo": "SECRET_MEMO_DO_NOT_COPY",
                "reservation_code": "SECRET_PNR_999",
                "image_url": "https://res.cloudinary.com/demo/image/upload/v1/partners/fumu/cup.jpg",
                "image_urls": ["https://res.cloudinary.com/demo/image/upload/v1/partners/fumu/cup2.jpg"],
                "preview_metadata": {"og_image": "https://res.cloudinary.com/demo/image/upload/v1/partners/fumu/og.jpg"},
                "is_private": False,
            },
        ]
    )

    monkeypatch.setenv("PARTNER_FUMU_LINKED_PUBLIC_ID", "pub_fumu2026")
    client, _ = _make_client(store, USER_A)
    res = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res.status_code == 200
    claimed_id = res.json()["trip_id"]

    claimed_trip = next(t for t in store["itineraries"] if t["id"] == claimed_id)
    assert claimed_trip["title"] == "浮暮咖啡母版"
    assert claimed_trip["cover_image"] is None  # PT-SEC-02: Cloudinary URL stripped!
    assert claimed_trip["share_code"] is None
    assert "day_notes" not in claimed_trip["content"]
    assert "day_costs" not in claimed_trip["content"]
    assert "credit_cards" not in claimed_trip["content"]

    claimed_items = [it for it in store["itinerary_items"] if it["itinerary_id"] == claimed_id]
    assert len(claimed_items) == 1
    it = claimed_items[0]
    assert it["place_name"] == "浮暮咖啡 Fumu Coffee"
    assert it["notes"] == "手沖咖啡很棒"
    assert it["address"] == "高雄市三民區復興一路 205 巷 18 號"
    assert it["memo"] == ""
    assert it["reservation_code"] == ""
    assert it["image_url"] is None
    assert it["image_urls"] == []
    assert it["preview_metadata"] == {}
    assert it["link_url"] == "https://www.google.com/maps/search/?api=1&query=22.6378855,120.3081576"
    assert it["website_link"] == "https://www.instagram.com/fumu_coffee/"
    sub_links = [s.get("link") for s in it["sub_items"] if "link" in s]
    assert "https://www.instagram.com/fumu_coffee/" in sub_links
    assert all("javascript:" not in str(s) for s in it["sub_items"])
    assert all("[PRIVATE]" not in str(s) for s in it["sub_items"])

    # Invalid env format falls back cleanly to built-in template
    store_fallback = _make_base_store()
    monkeypatch.setenv("PARTNER_FUMU_LINKED_PUBLIC_ID", "../invalid")
    client2, _ = _make_client(store_fallback, USER_A)
    res_fb = client2.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res_fb.status_code == 200
    assert len(store_fallback["itinerary_items"]) == 5


def test_claim_partner_dynamic_taipei_date_utc_rollover_multiday_and_logging(monkeypatch, caplog):
    """Point 1 hardening: Asia/Taipei dynamic dates, UTC 16:30 day rollover, multi-day preservation,
    already_claimed immutability, module constant immutability, and zero-PII structured backend logs.
    """
    template_snapshot = copy.deepcopy(partner_trips_router.PARTNER_TRIP_TEMPLATES)

    # 1. UTC 16:30 -> Asia/Taipei (UTC+8) is 00:30 NEXT calendar day (2026-12-28)
    monkeypatch.setattr(
        partner_trips_router,
        "_now_utc",
        lambda: datetime(2026, 12, 27, 16, 30, 0, tzinfo=timezone.utc),
    )

    uid_rollover = "33333333-3333-4333-8333-333333333333"
    store = _make_base_store()
    store["users"].append({"id": uid_rollover, "name": "SecretNicknamePII", "avatar_url": None})
    client, _ = _make_client(store, uid_rollover)

    with caplog.at_level(logging.INFO, logger="ryan-travel-api"):
        res_claim = client.post("/api/trips/claim-partner", json={"slug": "fumu", "lang": "en"})
    assert res_claim.status_code == 200
    body_claim = res_claim.json()
    assert body_claim["status"] == "claimed"
    assert len(store["itineraries"]) == 1
    claimed_row = store["itineraries"][0]
    assert claimed_row["start_date"] == "2026-12-28"
    assert claimed_row["end_date"] == "2026-12-28"

    # Verify structured zero-PII log for claimed outcome
    claim_logs = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "ryan-travel-api" and '"partner_trip_claim"' in r.getMessage()
    ]
    assert len(claim_logs) == 1
    assert claim_logs[0] == {
        "event": "partner_trip_claim",
        "partner_slug": "fumu",
        "status": "claimed",
        "start_date": "2026-12-28",
        "end_date": "2026-12-28",
        "lang": "en",
    }
    raw_log_text = "\n".join(r.getMessage() for r in caplog.records)
    assert uid_rollover not in raw_log_text
    assert "SecretNicknamePII" not in raw_log_text

    # 2. already_claimed on a later date must NEVER overwrite the user's original claimed dates
    monkeypatch.setattr(
        partner_trips_router,
        "_now_utc",
        lambda: datetime(2027, 1, 10, 4, 0, 0, tzinfo=timezone.utc),
    )
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="ryan-travel-api"):
        res_reclaim = client.post("/api/trips/claim-partner", json={"slug": "fumu", "lang": "ja"})
    assert res_reclaim.status_code == 200
    assert res_reclaim.json()["status"] == "already_claimed"
    assert res_reclaim.json()["trip_id"] == body_claim["trip_id"]
    assert store["itineraries"][0]["start_date"] == "2026-12-28"
    assert store["itineraries"][0]["end_date"] == "2026-12-28"

    reclaim_logs = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "ryan-travel-api" and '"partner_trip_claim"' in r.getMessage()
    ]
    assert len(reclaim_logs) == 1
    assert reclaim_logs[0] == {
        "event": "partner_trip_claim",
        "partner_slug": "fumu",
        "status": "already_claimed",
        "start_date": "2026-12-28",
        "end_date": "2026-12-28",
        "lang": "ja",
    }
    assert uid_rollover not in "\n".join(r.getMessage() for r in caplog.records)

    # 3. Linked master missing end_date with a Day 3 item preserves a full 3-day span (AD-297)
    monkeypatch.setattr(
        partner_trips_router,
        "_now_utc",
        lambda: datetime(2026, 12, 27, 16, 30, 0, tzinfo=timezone.utc),
    )
    uid_multiday = "44444444-4444-4444-8444-444444444444"
    store_multi = _make_base_store()
    store_multi["users"].append({"id": uid_multiday, "name": "MultiDayUser", "avatar_url": None})
    master_id = "99999999-9999-4999-8999-999999999999"
    store_multi["itineraries"].append(
        {
            "id": master_id,
            "public_id": "pub_multi333",
            "title": "高雄三日咖啡散步母版",
            "creator_name": "Tabiji × 浮暮",
            "created_by": USER_B,
            "start_date": "2026-01-01",
            "end_date": None,
            "content": {"currency": "TWD", "daily_locations": {"1": {"name": "高雄"}}},
        }
    )
    store_multi["itinerary_items"].extend(
        [
            {
                "id": "md-1",
                "itinerary_id": master_id,
                "day_number": 1,
                "sort_order": 0,
                "time_slot": "19:30",
                "place_name": "熱河一街",
                "is_private": False,
            },
            {
                "id": "md-3",
                "itinerary_id": master_id,
                "day_number": 3,
                "sort_order": 1,
                "time_slot": "20:15",
                "place_name": "浮暮咖啡",
                "is_private": False,
            },
        ]
    )
    monkeypatch.setenv("PARTNER_FUMU_LINKED_PUBLIC_ID", "pub_multi333")
    client_multi, _ = _make_client(store_multi, uid_multiday)
    res_multi = client_multi.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res_multi.status_code == 200
    multi_claimed = next(t for t in store_multi["itineraries"] if t["id"] == res_multi.json()["trip_id"])
    assert multi_claimed["start_date"] == "2026-12-28"
    assert multi_claimed["end_date"] == "2026-12-30"

    # 4. Explicit multi-day date span (even with only Day 1 items) & year-end rollover
    monkeypatch.setattr(
        partner_trips_router,
        "_now_utc",
        lambda: datetime(2026, 12, 30, 12, 0, 0, tzinfo=timezone.utc),
    )
    start_span, end_span = partner_trips_router._compute_partner_claim_date_range(
        {"start_date": "2026-05-01", "end_date": "2026-05-04", "content": {}},
        [{"day_number": 1}],
    )
    assert start_span == "2026-12-30"
    assert end_span == "2027-01-02"

    # 5. Upper bound guard: >365-day item clamped to 365 days (AD-297)
    monkeypatch.setattr(
        partner_trips_router,
        "_now_utc",
        lambda: datetime(2026, 12, 27, 16, 30, 0, tzinfo=timezone.utc),
    )
    start_cap, end_cap = partner_trips_router._compute_partner_claim_date_range(
        {"start_date": None, "end_date": None, "content": {}},
        [{"day_number": 999}],
    )
    assert start_cap == "2026-12-28"
    assert end_cap == "2027-12-27"

    # 6. Module constant PARTNER_TRIP_TEMPLATES remains completely unmutated
    assert partner_trips_router.PARTNER_TRIP_TEMPLATES == template_snapshot
    assert partner_trips_router.PARTNER_TRIP_TEMPLATES["fumu"]["meta"]["start_date"] == "2026-12-25"
    assert partner_trips_router.PARTNER_TRIP_TEMPLATES["fumu"]["meta"]["end_date"] == "2026-12-25"


def test_claim_partner_rate_limit_per_user_and_cafe_wifi_benign_control():
    store = _make_base_store()
    current_uid = {"val": USER_A}
    client, _ = _make_client(store, lambda: current_uid["val"])
    shared_cafe_headers = {"X-Forwarded-For": "203.0.113.55"}

    # 1. Benign control: 15 distinct students behind the SAME café Wi-Fi IP all succeed
    for i in range(15):
        uid = f"00000000-0000-4000-8000-{i+1:012d}"
        current_uid["val"] = uid
        store["users"].append({"id": uid, "name": f"Student{i}", "avatar_url": None})
        r = client.post("/api/trips/claim-partner", json={"slug": "fumu"}, headers=shared_cafe_headers)
        assert r.status_code == 200, f"Shared Wi-Fi user #{i} blocked unexpectedly: {r.status_code}"

    # 2. Same user flooding >10/minute triggers 429
    current_uid["val"] = USER_A
    for i in range(10):
        r = client.post("/api/trips/claim-partner", json={"slug": "fumu"}, headers=shared_cafe_headers)
        assert r.status_code == 200
    r_11 = client.post("/api/trips/claim-partner", json={"slug": "fumu"}, headers=shared_cafe_headers)
    assert r_11.status_code == 429


# ═══════════════════════════════════════════════════════════════════════════════
# 2. Orphan Cleanup: leave_trip & gdpr.py (PT-SEC-04)
# ═══════════════════════════════════════════════════════════════════════════════


def test_leave_partner_trip_cleans_expenses_and_orphan_without_destroying_shared_assets():
    store = _make_base_store()
    client, _ = _make_client(store, USER_A)

    res = client.post("/api/trips/claim-partner", json={"slug": "fumu"})
    assert res.status_code == 200
    trip_id = res.json()["trip_id"]

    # User adds an expense and a capsule photo on the claimed PARTNER trip
    store["expenses"].append({"id": "exp-1", "itinerary_id": trip_id, "created_by": USER_A, "title": "Latte"})
    store["trip_capsule_entries"].append(
        {
            "id": "cap-1",
            "trip_id": trip_id,
            "author_id": USER_A,
            "photo_url": "https://res.cloudinary.com/demo/image/upload/v1/user_caps/pic.jpg",
        }
    )

    with patch("routers.trips.destroy_cloudinary_assets", new=AsyncMock(return_value=1)) as mock_destroy:
        leave_res = client.post(f"/api/trips/{trip_id}/leave")
        assert leave_res.status_code == 200
        assert leave_res.json()["message"] == "Successfully left the trip"
        mock_destroy.assert_awaited_once_with(
            {"https://res.cloudinary.com/demo/image/upload/v1/user_caps/pic.jpg"}
        )

    # FK-safe cleanup completed: 0 orphan rows left
    assert store["expenses"] == []
    assert store["itinerary_items"] == []
    assert store["trip_capsule_entries"] == []
    assert store["itineraries"] == []


def test_leave_partner_trip_preserves_trip_when_other_member_remains_and_normal_trip_benign():
    store = _make_base_store()
    partner_tid = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    normal_tid = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    store["itineraries"].extend(
        [
            {"id": partner_tid, "created_by": "PARTNER", "title": "Shared Partner", "content": {"partner_slug": "fumu"}},
            {"id": normal_tid, "created_by": USER_B, "title": "Normal Shared Trip", "content": {}},
        ]
    )
    store["trip_members"].extend(
        [
            {"itinerary_id": partner_tid, "user_id": USER_A},
            {"itinerary_id": partner_tid, "user_id": USER_B},
            {"itinerary_id": normal_tid, "user_id": USER_A},
        ]
    )
    store["itinerary_items"].append({"id": "it-n1", "itinerary_id": normal_tid, "place_name": "Spot"})

    client, _ = _make_client(store, USER_A)
    assert client.post(f"/api/trips/{partner_tid}/leave").status_code == 200
    assert client.post(f"/api/trips/{normal_tid}/leave").status_code == 200

    # Both itineraries remain intact!
    assert {t["id"] for t in store["itineraries"]} == {partner_tid, normal_tid}


def test_gdpr_delete_reclaims_solo_partner_trip_with_foreign_expenses_and_keeps_shared():
    store = _make_base_store()
    solo_pt = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
    shared_pt = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
    store["itineraries"].extend(
        [
            {"id": solo_pt, "created_by": "PARTNER", "title": "Solo Partner", "content": {"partner_slug": "fumu"}},
            {"id": shared_pt, "created_by": "PARTNER", "title": "Shared Partner", "content": {"partner_slug": "fumu"}},
        ]
    )
    store["trip_members"].extend(
        [
            {"itinerary_id": solo_pt, "user_id": USER_A},
            {"itinerary_id": shared_pt, "user_id": USER_A},
            {"itinerary_id": shared_pt, "user_id": USER_B},
        ]
    )
    store["itinerary_items"].extend(
        [
            {"id": "pi-1", "itinerary_id": solo_pt, "place_name": "Fumu"},
            {"id": "pi-2", "itinerary_id": shared_pt, "place_name": "Fumu"},
        ]
    )
    # Former member left an expense in solo_pt (created_by != USER_A) -> tests FK 23503 prevention!
    store["expenses"].append({"id": "pe-1", "itinerary_id": solo_pt, "created_by": USER_B, "title": "Coffee"})

    client, _ = _make_client(store, USER_A)
    with patch("routers.gdpr.destroy_cloudinary_assets", new=AsyncMock(return_value=0)):
        res = client.delete(f"/api/user/{USER_A}/data")
    assert res.status_code == 200
    assert {t["id"] for t in store["itineraries"]} == {shared_pt}
    assert [i["id"] for i in store["itinerary_items"]] == ["pi-2"]
    assert store["expenses"] == []


# ═══════════════════════════════════════════════════════════════════════════════
# 3. GET /api/trips/share/{public_id} Hardening (PT-SEC-07..09)
# ═══════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize(
    "bad_url",
    [
        "https://@evil.com",
        "https://user:pass@evil.com",
        "https://example.com:99999",
        "https://example.com:0",
        "https://example.com:080",
        "https://example.com/\x00",
        "https://example.com/\x7f",
        "https://example.com/<script>",
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "https://example.com/" + "a" * 2040,
        "",
        None,
    ],
)
def test_is_safe_http_url_blocks_attack_vectors(bad_url):
    assert trips_router._is_safe_http_url(bad_url) is False


@pytest.mark.parametrize(
    "good_url",
    [
        "https://www.instagram.com/fumu_coffee/",
        "https://maps.app.goo.gl/OsakaHokkai123",
        "https://www.google.com/maps/search/?api=1&query=國立故宮博物院",
        "http://example.com:8080/path?q=1",
    ],
)
def test_is_safe_http_url_allows_benign_urls(good_url):
    assert trips_router._is_safe_http_url(good_url) is True


def test_share_endpoint_hardens_null_private_homoglyph_urls_and_rate_limit():
    store = _make_base_store()
    trip_id = "ffffffff-ffff-4fff-8fff-ffffffffffff"
    store["itineraries"].append(
        {
            "id": trip_id,
            "public_id": "pub_fumu8888",
            "title": "高雄散步\n［ＰＲＩＶＡＴＥ］ 內部草稿",
            "creator_name": "Tabiji",
            "created_by": USER_A,
            "start_date": "2026-12-25",
            "end_date": "2026-12-25",
            "share_code": "DO_NOT_LEAK_JOIN",
            "cover_image": "https://@evil.com/cover.jpg",
            "content": {"currency": "TWD", "daily_locations": {"1": {"name": "高雄", "lat": 22.63, "lng": 120.30}}},
        }
    )
    store["itinerary_items"].extend(
        [
            {
                "id": "s-priv-title",
                "itinerary_id": trip_id,
                "day_number": 1,
                "sort_order": 0,
                "time_slot": "19:00",
                "place_name": "[\u200bPRIVATE] Secret Spot",
                "is_private": False,
            },
            {
                "id": "s-pub",
                "itinerary_id": trip_id,
                "day_number": 1,
                "sort_order": 1,
                "time_slot": "20:15:00",
                "place_name": "浮暮咖啡 Fumu Coffee",
                "category": "food",
                "notes": "手沖咖啡\u2028［ＰＲＩＶＡＴＥ］ 後台密碼\n安靜讀書好去處",
                "address": "復興一路 205 巷 18 號\u2029[\u200bPRIVATE] 私密門禁",
                "location_lat": 22.6378855,
                "location_lng": 120.3081576,
                "image_url": "javascript:alert(1)",
                "image_urls": None,
                "tags": None,
                "link_url": "https://www.google.com/maps/search/?api=1&query=22.6378855,120.3081576",
                "website_link": "https://example.com:99999/bad",
                "sub_items": None,
                "preview_metadata": {
                    "title": "Fumu\n[PRIVATE] Secret",
                    "description": "深夜咖啡",
                    "url": "https://www.instagram.com/fumu_coffee/",
                    "og_image": "https://@evil.com/og.png",
                    "secret_token": "MUST_DROP",
                },
                "reservation_code": "SECRET_RES_123",
                "memo": "SECRET_MEMO_123",
                "is_private": False,
            },
            {
                "id": "s-sub",
                "itinerary_id": trip_id,
                "day_number": 1,
                "sort_order": 2,
                "time_slot": "21:00",
                "place_name": "熱河一街",
                "category": "food",
                "notes": "美食街",
                "sub_items": [
                    {"name": "合法 IG", "desc": "推薦\n[PRIVATE] 帳密", "link": "https://www.instagram.com/fumu_coffee/", "extra": "drop"},
                    {"name": "惡意外鏈", "link": "https://example.com:0/evil"},
                    {"name": "[\u200bPRIVATE] 整筆移除", "desc": "hidden"},
                ],
                "is_private": False,
            },
        ]
    )

    client, _ = _make_client(store, USER_A)

    # 1. Trailing newline bypass blocked by re.fullmatch -> 400
    r_nl = client.get("/api/trips/share/pub_fumu8888%0A")
    assert r_nl.status_code == 400

    # 2. Valid request verifies full sanitization
    r_ok = client.get("/api/trips/share/pub_fumu8888")
    assert r_ok.status_code == 200
    data = r_ok.json()
    raw_json = json.dumps(data, ensure_ascii=False)
    for secret in ("DO_NOT_LEAK_JOIN", "SECRET_RES_123", "SECRET_MEMO_123", "Secret Spot", "後台密碼", "私密門禁", "MUST_DROP", "evil.com"):
        assert secret not in raw_json

    assert data["title"] == "高雄散步"
    assert data["cover_image"] is None

    acts = data["days"][0]["activities"]
    assert len(acts) == 2

    a0 = acts[0]
    assert a0["notes"] == "手沖咖啡\n安靜讀書好去處"
    assert a0["address"] == "復興一路 205 巷 18 號"
    assert a0["image_url"] is None
    assert a0["image_urls"] == []
    assert a0["tags"] == []
    assert a0["sub_items"] == []
    assert a0["link_url"] == "https://www.google.com/maps/search/?api=1&query=22.6378855,120.3081576"
    assert a0["website_link"] is None
    assert a0["preview_metadata"] == {
        "title": "Fumu",
        "description": "深夜咖啡",
        "url": "https://www.instagram.com/fumu_coffee/",
    }

    a1 = acts[1]
    assert a1["sub_items"] == [
        {"name": "合法 IG", "desc": "推薦", "link": "https://www.instagram.com/fumu_coffee/"},
        {"name": "惡意外鏈"},
    ]

    # 3. Rate limit: 60/minute per IP -> 61st request returns 429
    for _ in range(59):
        r_loop = client.get("/api/trips/share/pub_fumu8888")
        assert r_loop.status_code == 200
    r_61 = client.get("/api/trips/share/pub_fumu8888")
    assert r_61.status_code == 429


@pytest.mark.asyncio
async def test_partner_claim_and_leave_do_not_block_event_loop():
    store = _make_base_store()
    store["_slow_delay"] = 0.05
    db = InMemorySupabase(store)

    async def _measure_ticks(coro):
        done = False
        ticks = 0

        async def _hb():
            nonlocal ticks
            while not done:
                await asyncio.sleep(0.01)
                ticks += 1

        task = asyncio.create_task(_hb())
        try:
            res = await coro
        finally:
            done = True
            await task
        assert ticks >= 3, f"Event loop blocked (only {ticks} ticks)"
        return res

    req = StarletteRequest(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/trips/claim-partner",
            "headers": [],
            "client": ("127.0.0.1", 10002),
        }
    )
    claim_res = await _measure_ticks(
        partner_trips_router.claim_partner_trip(
            req,
            partner_trips_router.ClaimPartnerTripRequest(slug="fumu"),
            idempotency_key=None,
            user_id=USER_A,
            supabase=db,
        )
    )
    tid = claim_res["trip_id"]
    with patch("routers.trips.destroy_cloudinary_assets", new=AsyncMock(return_value=0)):
        leave_res = await _measure_ticks(trips_router.leave_trip(tid, user_id=USER_A, supabase=db))
    assert leave_res["message"] == "Successfully left the trip"
