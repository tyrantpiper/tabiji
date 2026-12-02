# -*- coding: utf-8 -*-
"""
🛡️ Five-Cloud Health Hardening & Safety-Net Verification Suite (Mantis Block G)
=============================================================================
Tracks covered:
- Track 1: Supabase Migration (3 indexes, 3 redundant index drops, zombie FK drop,
           webhook_cleanup_cloudinary safe no-op guards, reorder_itinerary_items_atomic RPC)
           + ReorderRequest max_length=500 + trips.py sync def atomic RPC with safe fallbacks.
- Track 2: HealthExemptTrustedHostMiddleware strict /health boundary,
           poi_service.search_overpass UA / async DNS bulkhead / structured logging /
           2-failure 120s cooldown & single half-open probe,
           deploy-backend.yml HTTP /health startup probe + --cpu-boost.
- Track 4: cleanup_broken_cloudinary_urls.py URL-level HEAD==404 cleanup, mixed-row 200 promotion,
           zero-200-loss hard assertion, redacted backup + rollback SQL, 15+12 throttled execution.
"""

from __future__ import annotations

import asyncio
import copy
import inspect
import json
import logging
import re
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError
from pydantic import ValidationError

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
for _p in (str(REPO_ROOT), str(BACKEND_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import main as backend_main  # noqa: E402
from models.base import ReorderItemRequest, ReorderRequest  # noqa: E402
from routers import trips as trips_router  # noqa: E402
from services import poi_service  # noqa: E402
from utils.deps import get_supabase, get_verified_user  # noqa: E402

OWNER_UID = "11111111-1111-4111-8111-111111111111"
COLLAB_UID = "22222222-2222-4222-8222-222222222222"
STRANGER_UID = "99999999-9999-4999-8999-999999999999"
TRIP_UUID = "33333333-3333-4333-8333-333333333333"
OTHER_TRIP_UUID = "44444444-4444-4444-8444-444444444444"
ITEM_UUID_1 = "aaaa1111-1111-4111-8111-111111111111"
ITEM_UUID_2 = "bbbb2222-2222-4222-8222-222222222222"
ITEM_UUID_PRIV = "cccc3333-3333-4333-8333-333333333333"

MIGRATION_PATH = (
    REPO_ROOT
    / "supabase"
    / "migrations"
    / "20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql"
)
DEPLOY_WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "deploy-backend.yml"
CONFTEST_PATH = REPO_ROOT / "backend" / "tests" / "conftest.py"


class _ReorderFakeQuery:
    def __init__(self, db: "_ReorderFakeSupabase", table_name: str):
        self.db = db
        self.table_name = table_name
        self._op = "select"
        self._payload = None
        self._filters: List[tuple] = []

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col, vals):
        self._filters.append(("in", col, list(vals)))
        return self

    def _matches(self, row: dict) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and row.get(col) != val:
                return False
            if op == "in" and row.get(col) not in val:
                return False
        return True

    def execute(self):
        rows = self.db.store.setdefault(self.table_name, [])
        if self._op == "select":
            return MagicMock(data=[copy.deepcopy(r) for r in rows if self._matches(r)])
        if self._op == "update":
            self.db.table_update_calls.append((self.table_name, copy.deepcopy(self._payload), list(self._filters)))
            updated = []
            for r in rows:
                if self._matches(r):
                    r.update(copy.deepcopy(self._payload))
                    updated.append(copy.deepcopy(r))
            return MagicMock(data=updated)
        return MagicMock(data=[])


class _ReorderFakeSupabase:
    """In-memory emulator supporting both legacy table updates and reorder_itinerary_items_atomic RPC."""

    def __init__(self, store: dict, *, rpc_mode: str = "atomic"):
        self.store = store
        self.rpc_mode = rpc_mode
        self.rpc_calls: List[tuple] = []
        self.table_update_calls: List[tuple] = []
        self.rpc_error_queue: List[Any] = []
        self.forced_rpc_response: Any = None

    def table(self, name: str):
        return _ReorderFakeQuery(self, name)

    def rpc(self, fn_name: str, params: dict):
        db = self

        class _Exec:
            def execute(self_inner):
                db.rpc_calls.append((fn_name, copy.deepcopy(params)))
                if db.rpc_error_queue:
                    err = db.rpc_error_queue.pop(0)
                    if err is not None:
                        raise err
                if db.forced_rpc_response is not None:
                    return MagicMock(data=copy.deepcopy(db.forced_rpc_response))
                if db.rpc_mode == "stub_missing_updated_ids":
                    return MagicMock(data={"status": "ok"})
                if fn_name != "reorder_itinerary_items_atomic":
                    return MagicMock(data={"status": "ok"})

                tid = str(params.get("p_itinerary_id") or "").strip()
                uid = str(params.get("p_user_id") or "").strip()
                items = params.get("p_items") or []
                adjust_times = bool(params.get("p_adjust_times", False))

                is_member = any(
                    m["itinerary_id"] == tid and m["user_id"] == uid
                    for m in db.store.get("trip_members", [])
                )
                if not is_member:
                    return MagicMock(data={"status": "forbidden"})
                trip = next((t for t in db.store.get("itineraries", []) if t["id"] == tid), None)
                if not trip:
                    return MagicMock(data={"status": "not_found"})
                is_owner = str(trip.get("created_by") or "").strip() == uid

                # Replicate SQL CTE dedupe: last sort_order + last non-empty time_slot per item_id
                dedup: Dict[str, Dict[str, Any]] = {}
                for entry in items:
                    iid = str(entry["item_id"]).strip()
                    prev = dedup.get(iid, {"sort_order": None, "time_slot": None})
                    prev["sort_order"] = int(entry["sort_order"])
                    ts = str(entry.get("time_slot") or "").strip()
                    if ts:
                        prev["time_slot"] = ts
                    dedup[iid] = prev

                matched_rows = [
                    r for r in db.store.get("itinerary_items", [])
                    if r["itinerary_id"] == tid and r["id"] in dedup
                ]
                if len(matched_rows) != len(dedup):
                    return MagicMock(data={"status": "not_found"})
                if any(r.get("is_private") for r in matched_rows) and not is_owner:
                    return MagicMock(data={"status": "forbidden_private"})

                updated_ids = []
                for r in matched_rows:
                    spec = dedup[r["id"]]
                    r["sort_order"] = spec["sort_order"]
                    if adjust_times and spec["time_slot"]:
                        r["time_slot"] = spec["time_slot"]
                    updated_ids.append(r["id"])
                return MagicMock(data={"status": "ok", "updated_ids": updated_ids})

        return _Exec()


def _base_reorder_store() -> dict:
    return {
        "itineraries": [{"id": TRIP_UUID, "created_by": OWNER_UID}],
        "trip_members": [
            {"itinerary_id": TRIP_UUID, "user_id": OWNER_UID},
            {"itinerary_id": TRIP_UUID, "user_id": COLLAB_UID},
        ],
        "itinerary_items": [
            {"id": ITEM_UUID_1, "itinerary_id": TRIP_UUID, "sort_order": 0, "time_slot": "08:00", "is_private": False},
            {"id": ITEM_UUID_2, "itinerary_id": TRIP_UUID, "sort_order": 1, "time_slot": "10:00", "is_private": False},
            {"id": ITEM_UUID_PRIV, "itinerary_id": TRIP_UUID, "sort_order": 2, "time_slot": "12:00", "is_private": True},
        ],
    }


# ==============================================================================
# Mantis Block G: Benign Controls (MUST pass BEFORE and AFTER patch)
# ==============================================================================


@pytest.mark.asyncio
async def test_benign_health_valid_hosts_succeed():
    """Benign Control: Standard GET/HEAD /health and /api/health with allowed hosts return 200."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=backend_main.app),
        base_url="http://testserver",
    ) as client:
        for path in ("/health", "/api/health"):
            r_get = await client.get(path, headers={"Host": "www.tabijiapp.com"})
            assert r_get.status_code == 200
            assert r_get.json()["status"] == "healthy"
            r_head = await client.head(path, headers={"Host": "testserver"})
            assert r_head.status_code == 200


def test_benign_reorder_items_preserves_auth_and_empty_behavior():
    """Benign Control: Empty reorder returns 200 [], stranger returns 403, collab private returns 403."""
    store = _base_reorder_store()
    db = _ReorderFakeSupabase(store, rpc_mode="stub_missing_updated_ids")
    backend_main.app.dependency_overrides[get_supabase] = lambda: db
    try:
        # 1. Empty payload -> 200 []
        backend_main.app.dependency_overrides[get_verified_user] = lambda: OWNER_UID
        client = TestClient(backend_main.app)
        r_empty = client.patch("/api/trips/items/reorder", json={"items": [], "adjust_times": False})
        assert r_empty.status_code == 200
        assert r_empty.json() == {"status": "success", "results": []}

        # 2. Stranger -> 403
        backend_main.app.dependency_overrides[get_verified_user] = lambda: STRANGER_UID
        r_stranger = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 5}], "adjust_times": False},
        )
        assert r_stranger.status_code == 403

        # 3. Collaborator attempting to reorder Owner's private item -> 403
        backend_main.app.dependency_overrides[get_verified_user] = lambda: COLLAB_UID
        r_priv = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": ITEM_UUID_PRIV, "sort_order": 0}], "adjust_times": False},
        )
        assert r_priv.status_code == 403

        # 4. Cross-itinerary -> 400
        store["itinerary_items"].append(
            {"id": "dddd4444-4444-4444-8444-444444444444", "itinerary_id": OTHER_TRIP_UUID, "sort_order": 0, "is_private": False}
        )
        backend_main.app.dependency_overrides[get_verified_user] = lambda: OWNER_UID
        r_cross = client.patch(
            "/api/trips/items/reorder",
            json={
                "items": [
                    {"item_id": ITEM_UUID_1, "sort_order": 0},
                    {"item_id": "dddd4444-4444-4444-8444-444444444444", "sort_order": 1},
                ],
                "adjust_times": False,
            },
        )
        assert r_cross.status_code == 400
    finally:
        backend_main.app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_benign_search_overpass_returns_sorted_pois_and_handles_unknown_category():
    """Benign Control: Normal Overpass 200 response returns distance-sorted OSM POIs."""
    assert await poi_service.search_overpass(35.6812, 139.7671, "nonexistent_cat") == []

    payload = {
        "elements": [
            {"id": 2, "lat": 35.685, "lon": 139.770, "tags": {"name": "Far Cafe"}},
            {"id": 1, "lat": 35.6813, "lon": 139.7672, "tags": {"name": "Near Cafe"}},
        ]
    }

    class _OkClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

        async def post(self, url, data=None, headers=None):
            req = httpx.Request("POST", url)
            return httpx.Response(200, json=payload, request=req)

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_OkClient), \
         patch("services.poi_service.is_safe_url", return_value=True):
        res = await poi_service.search_overpass(35.6812, 139.7671, "restaurant", radius=1000, timeout=2.5)

    assert len(res) == 2
    assert res[0]["name"] == "Near Cafe"
    assert res[1]["name"] == "Far Cafe"


def test_benign_deploy_workflow_zero_secret_coupling():
    """Benign Control: deploy-backend.yml never introduces --set-env-vars/--set-secrets/--allow-unauthenticated."""
    text = DEPLOY_WORKFLOW_PATH.read_text(encoding="utf-8")
    assert "--set-env-vars" not in text
    assert "--set-secrets" not in text
    assert "--allow-unauthenticated" not in text
    assert "--memory 1Gi" in text


# ==============================================================================
# Track 1 PoCs: SQL Migration, ReorderRequest max_length=500, Atomic Reorder RPC
# ==============================================================================


def test_poc_track1_migration_ddl_and_trigger_safety_net():
    """Track 1 PoC: Verify SQL migration contains all indexes, drops, safe trigger guards, and atomic reorder RPC."""
    assert MIGRATION_PATH.is_file(), f"Missing migration: {MIGRATION_PATH}"
    sql = MIGRATION_PATH.read_text(encoding="utf-8")
    sql_exec = "\n".join(line for line in sql.splitlines() if not line.lstrip().startswith("--"))

    # 1. Three high-impact B-Tree indexes
    assert re.search(
        r"CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_notifications_user_created\s+ON\s+public\.notifications\s*\(\s*user_id\s*,\s*created_at\s+DESC\s*\)",
        sql_exec,
        re.IGNORECASE,
    )
    assert re.search(
        r"CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_expenses_itinerary_id\s+ON\s+public\.expenses\s*\(\s*itinerary_id\s*\)",
        sql_exec,
        re.IGNORECASE,
    )
    assert re.search(
        r"CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_itineraries_created_by\s+ON\s+public\.itineraries\s*\(\s*created_by\s*\)",
        sql_exec,
        re.IGNORECASE,
    )

    # 2. Drop 3 redundant indexes + zombie itineraries_user_id_fkey
    for idx_name in ("idx_itineraries_public_id", "idx_user_preferences_user_id", "idx_capsule_trip_day"):
        assert re.search(
            rf"DROP\s+INDEX\s+IF\s+EXISTS\s+public\.{idx_name}\s*;",
            sql_exec,
            re.IGNORECASE,
        ), f"Missing redundant index drop: {idx_name}"
    assert re.search(
        r"ALTER\s+TABLE\s+public\.itineraries\s+DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+itineraries_user_id_fkey\s*;",
        sql_exec,
        re.IGNORECASE,
    )

    # 3. webhook_cleanup_cloudinary() safety net
    trig_m = re.search(
        r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.webhook_cleanup_cloudinary\s*\(\s*\).*?\$function\$;",
        sql_exec,
        re.IGNORECASE | re.DOTALL,
    )
    assert trig_m, "Missing public.webhook_cleanup_cloudinary() definition"
    trig = trig_m.group(0)
    assert "app.settings.service_role_key" not in trig, "Must NEVER reintroduce plaintext Bearer fallback"
    assert "'cleanup_webhook_secret'" in trig
    assert "extract_spot_cloudinary_ids" in trig
    assert "mapillary_thumb" in trig and "map_image" in trig and "og_image" in trig
    # Safety net: stringified JSONB check on itinerary_items + safe CASE jsonb_array_length
    assert "jsonb_typeof(v_old_json->'preview_metadata')" in trig
    assert "jsonb_typeof(v_old_json->'image_urls')" in trig
    assert "'string'" in trig
    assert re.search(
        r"CASE\s+WHEN\s+jsonb_typeof\(v_old_json->'image_urls'\)\s*=\s*'array'\s+THEN\s+jsonb_array_length\(v_old_json->'image_urls'\)\s*>\s*0\s+ELSE\s+false\s+END",
        trig,
        re.IGNORECASE,
    ), "Must guard jsonb_array_length with CASE WHEN jsonb_typeof(...) = 'array' to prevent 22023 on null/scalar"
    # Safety net: expenses case-insensitive cloudinary check on details + image_url/details diff
    assert "TG_TABLE_NAME = 'expenses'" in trig
    assert "lower(COALESCE(v_old_json->>'details', ''))" in trig
    assert "%cloudinary%" in trig
    # Safety net: itineraries DELETE empty cover_image early exit
    assert re.search(
        r"IF\s+TG_TABLE_NAME\s*=\s*'itineraries'\s+THEN",
        trig,
        re.IGNORECASE,
    ), "itineraries guard must cover both DELETE (empty cover_image) and UPDATE (unchanged cover_image)"

    # 4. reorder_itinerary_items_atomic RPC
    rpc_m = re.search(
        r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.reorder_itinerary_items_atomic\s*\((.*?)\).*?\$function\$;",
        sql_exec,
        re.IGNORECASE | re.DOTALL,
    )
    assert rpc_m, "Missing public.reorder_itinerary_items_atomic RPC"
    rpc_sig = rpc_m.group(1)
    rpc_body = rpc_m.group(0)
    assert re.search(r"p_itinerary_id\s+UUID", rpc_sig, re.IGNORECASE)
    assert re.search(r"p_user_id\s+TEXT", rpc_sig, re.IGNORECASE)
    assert re.search(r"p_items\s+JSONB", rpc_sig, re.IGNORECASE)
    assert re.search(r"p_adjust_times\s+BOOLEAN\s+DEFAULT\s+FALSE", rpc_sig, re.IGNORECASE)
    assert re.search(r"SECURITY\s+DEFINER", rpc_body, re.IGNORECASE)
    assert re.search(r"SET\s+search_path\s+TO\s+'public',\s*'pg_temp'", rpc_body, re.IGNORECASE)
    assert "set_config('lock_timeout', '3000ms', true)" in rpc_body
    assert "set_config('statement_timeout', '8000ms', true)" in rpc_body
    assert "500" in rpc_body
    assert "public.trip_members" in rpc_body
    assert "created_by" in rpc_body
    assert "is_private" in rpc_body
    assert "ORDER BY id" in rpc_body
    assert "FOR NO KEY UPDATE" in rpc_body
    assert "DISTINCT ON (item_id)" in rpc_body
    assert "'updated_ids'" in rpc_body
    assert "2147483647" in rpc_body and "-2147483648" in rpc_body
    assert "jsonb_typeof(elem->'time_slot') NOT IN ('null', 'string')" in rpc_body
    assert re.search(
        r"REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.reorder_itinerary_items_atomic\s*\(\s*UUID\s*,\s*TEXT\s*,\s*JSONB\s*,\s*BOOLEAN\s*\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated\s*;",
        sql_exec,
        re.IGNORECASE,
    )
    assert re.search(
        r"GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.reorder_itinerary_items_atomic\s*\(\s*UUID\s*,\s*TEXT\s*,\s*JSONB\s*,\s*BOOLEAN\s*\)\s+TO\s+service_role\s*;",
        sql_exec,
        re.IGNORECASE,
    )


def test_poc_track1_reorder_request_max_length_500():
    """Track 1 PoC: ReorderRequest.items enforces max_length=500 and int32 sort_order bounds."""
    ok_items = [ReorderItemRequest(item_id=f"item-{i}", sort_order=i) for i in range(500)]
    req_ok = ReorderRequest(items=ok_items)
    assert len(req_ok.items) == 500
    assert ReorderItemRequest(item_id="item-min", sort_order=-2147483648).sort_order == -2147483648
    assert ReorderItemRequest(item_id="item-max", sort_order=2147483647).sort_order == 2147483647

    with pytest.raises(ValidationError):
        ReorderItemRequest(item_id="item-overflow", sort_order=2147483648)
    with pytest.raises(ValidationError):
        ReorderItemRequest(item_id="item-underflow", sort_order=-2147483649)

    too_many = ok_items + [ReorderItemRequest(item_id="item-500", sort_order=500)]
    with pytest.raises(ValidationError):
        ReorderRequest(items=too_many)

    # HTTP route-level verification: 501 items or int32 overflow -> 422 before hitting DB
    mock_sb = MagicMock()
    backend_main.app.dependency_overrides[get_supabase] = lambda: mock_sb
    backend_main.app.dependency_overrides[get_verified_user] = lambda: OWNER_UID
    try:
        client = TestClient(backend_main.app)
        resp_501 = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": f"item-{i}", "sort_order": i} for i in range(501)]},
        )
        assert resp_501.status_code == 422
        resp_overflow = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 999999999999}]},
        )
        assert resp_overflow.status_code == 422
        mock_sb.table.assert_not_called()
    finally:
        backend_main.app.dependency_overrides.clear()


def test_poc_track1_reorder_items_atomic_rpc_dedupe_retry_and_fallbacks(monkeypatch):
    """Track 1 PoC: reorder_items stays sync def, calls atomic RPC once, handles duplicate last-wins,
    falls back on missing updated_ids or PGRST202, retries 55P03/40P01 once then maps to 409."""
    # 1. Must stay synchronous `def` to preserve Wave 3 zero-blocking async AST invariant
    assert not inspect.iscoroutinefunction(trips_router.reorder_items)

    # 2. Atomic RPC happy path + duplicate item_id last-wins sort_order & last non-empty time_slot
    store = _base_reorder_store()
    db = _ReorderFakeSupabase(store, rpc_mode="atomic")
    backend_main.app.dependency_overrides[get_supabase] = lambda: db
    backend_main.app.dependency_overrides[get_verified_user] = lambda: OWNER_UID
    try:
        client = TestClient(backend_main.app)
        res = client.patch(
            "/api/trips/items/reorder",
            json={
                "items": [
                    {"item_id": ITEM_UUID_1, "sort_order": 1, "time_slot": "09:15"},
                    {"item_id": ITEM_UUID_2, "sort_order": 0, "time_slot": "08:30"},
                    {"item_id": ITEM_UUID_1, "sort_order": 2, "time_slot": None},
                ],
                "adjust_times": True,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "success"
        # Output length and order must match request.items (3 entries)
        assert [r["id"] for r in body["results"]] == [ITEM_UUID_1, ITEM_UUID_2, ITEM_UUID_1]
        assert all(r["updated"] is True for r in body["results"])
        # Single atomic RPC call, zero per-row table.update calls!
        assert len(db.rpc_calls) == 1
        assert db.rpc_calls[0][0] == "reorder_itinerary_items_atomic"
        assert db.table_update_calls == []
        # Verify merged state persisted: ITEM_UUID_1 keeps sort_order=2 AND non-empty time_slot="09:15"
        row1 = next(r for r in store["itinerary_items"] if r["id"] == ITEM_UUID_1)
        row2 = next(r for r in store["itinerary_items"] if r["id"] == ITEM_UUID_2)
        assert row1["sort_order"] == 2
        assert row1["time_slot"] == "09:15"
        assert row2["sort_order"] == 0
        assert row2["time_slot"] == "08:30"

        # 3. FakeSupabase stub returning {"status": "ok"} without updated_ids list -> falls back to loop
        store_stub = _base_reorder_store()
        db_stub = _ReorderFakeSupabase(store_stub, rpc_mode="stub_missing_updated_ids")
        backend_main.app.dependency_overrides[get_supabase] = lambda: db_stub
        res_stub = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 7}], "adjust_times": False},
        )
        assert res_stub.status_code == 200
        assert len(db_stub.table_update_calls) == 1
        assert next(r for r in store_stub["itinerary_items"] if r["id"] == ITEM_UUID_1)["sort_order"] == 7

        # 4. PGRST202 -> safe fallback to loop
        store_pgrst = _base_reorder_store()
        db_pgrst = _ReorderFakeSupabase(store_pgrst, rpc_mode="atomic")
        db_pgrst.rpc_error_queue.append(APIError({"code": "PGRST202", "message": "Could not find the function"}))
        backend_main.app.dependency_overrides[get_supabase] = lambda: db_pgrst
        res_pgrst = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 9}], "adjust_times": False},
        )
        assert res_pgrst.status_code == 200
        assert len(db_pgrst.table_update_calls) == 1
        assert next(r for r in store_pgrst["itinerary_items"] if r["id"] == ITEM_UUID_1)["sort_order"] == 9

        # 5. Transient 55P03 once -> retries once and succeeds 200
        store_retry = _base_reorder_store()
        db_retry = _ReorderFakeSupabase(store_retry, rpc_mode="atomic")
        db_retry.rpc_error_queue.append(APIError({"code": "55P03", "message": "lock not available"}))
        backend_main.app.dependency_overrides[get_supabase] = lambda: db_retry
        with patch("routers.trips.time.sleep") as mock_sleep:
            res_retry = client.patch(
                "/api/trips/items/reorder",
                json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 4}], "adjust_times": False},
            )
        assert res_retry.status_code == 200
        assert len(db_retry.rpc_calls) == 2
        mock_sleep.assert_called_once()

        # 6. Persistent 40P01 deadlock twice -> returns HTTP 409 Conflict
        store_409 = _base_reorder_store()
        db_409 = _ReorderFakeSupabase(store_409, rpc_mode="atomic")
        db_409.rpc_error_queue.extend([
            APIError({"code": "40P01", "message": "deadlock detected"}),
            APIError({"code": "40P01", "message": "deadlock detected"}),
        ])
        backend_main.app.dependency_overrides[get_supabase] = lambda: db_409
        with patch("routers.trips.time.sleep"):
            res_409 = client.patch(
                "/api/trips/items/reorder",
                json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 4}], "adjust_times": False},
            )
        assert res_409.status_code == 409

        # 6b. PG 22003 numeric out-of-range maps cleanly to HTTP 400 (never 500)
        store_22003 = _base_reorder_store()
        db_22003 = _ReorderFakeSupabase(store_22003, rpc_mode="atomic")
        db_22003.rpc_error_queue.append(APIError({"code": "22003", "message": "integer out of range"}))
        backend_main.app.dependency_overrides[get_supabase] = lambda: db_22003
        res_22003 = client.patch(
            "/api/trips/items/reorder",
            json={"items": [{"item_id": ITEM_UUID_1, "sort_order": 4}], "adjust_times": False},
        )
        assert res_22003.status_code == 400

        # 7. Kill-switch ENABLE_ATOMIC_TRIP_RPC=0 bypasses RPC & fallback trims/ignores blank time_slot
        monkeypatch.setenv("ENABLE_ATOMIC_TRIP_RPC", "0")
        store_ks = _base_reorder_store()
        db_ks = _ReorderFakeSupabase(store_ks, rpc_mode="atomic")
        backend_main.app.dependency_overrides[get_supabase] = lambda: db_ks
        res_ks = client.patch(
            "/api/trips/items/reorder",
            json={
                "items": [
                    {"item_id": ITEM_UUID_1, "sort_order": 6, "time_slot": "   "},
                    {"item_id": ITEM_UUID_2, "sort_order": 7, "time_slot": " 11:45 "},
                ],
                "adjust_times": True,
            },
        )
        assert res_ks.status_code == 200
        assert db_ks.rpc_calls == []
        assert len(db_ks.table_update_calls) == 2
        assert next(r for r in store_ks["itinerary_items"] if r["id"] == ITEM_UUID_1)["time_slot"] == "08:00"
        assert next(r for r in store_ks["itinerary_items"] if r["id"] == ITEM_UUID_2)["time_slot"] == "11:45"
    finally:
        backend_main.app.dependency_overrides.clear()


# ==============================================================================
# Track 2 PoCs: HealthExemptTrustedHostMiddleware, Overpass Cooldown, Workflow
# ==============================================================================


@pytest.mark.asyncio
async def test_poc_track2_health_exempt_trusted_host_strict_boundary():
    """Track 2 PoC: Only HTTP GET/HEAD exact path '/health' with empty root_path bypasses ALLOWED_HOSTS."""
    assert hasattr(backend_main, "HealthExemptTrustedHostMiddleware")

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=backend_main.app),
        base_url="http://169.254.1.1:8080",
        follow_redirects=False,
    ) as client:
        # Allowed: exact GET/HEAD /health with Cloud Run internal Host
        assert (await client.get("/health", headers={"Host": "169.254.1.1:8080"})).status_code == 200
        assert (await client.head("/health", headers={"Host": "169.254.1.1:8080"})).status_code == 200

        # Blocked (400 Invalid host header): trailing slash /health/ (prevents 307 open redirect),
        # /api/health, /health/deep, POST/OPTIONS /health, /api/trips
        r_slash = await client.get("/health/", headers={"Host": "evil.attacker.example"})
        assert r_slash.status_code == 400
        assert "location" not in {k.lower() for k in r_slash.headers}

        assert (await client.get("/api/health", headers={"Host": "169.254.1.1:8080"})).status_code == 400
        assert (await client.get("/health/deep", headers={"Host": "169.254.1.1:8080"})).status_code == 400
        assert (await client.post("/health", headers={"Host": "169.254.1.1:8080"})).status_code == 400
        assert (await client.options("/health", headers={"Host": "169.254.1.1:8080"})).status_code == 400
        assert (await client.get("/api/trips", headers={"Host": "evil.attacker.example"})).status_code == 400

    # Direct ASGI boundary tests: non-empty root_path & websocket MUST NOT bypass TrustedHostMiddleware
    inner_called = []

    async def _inner(scope, receive, send):
        inner_called.append(scope)

    mw = backend_main.HealthExemptTrustedHostMiddleware(_inner, allowed_hosts=["www.tabijiapp.com"])
    sent_messages = []

    async def _send(msg):
        sent_messages.append(msg)

    async def _receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    # root_path="/sub" with path="/health" must be rejected 400
    await mw(
        {
            "type": "http",
            "method": "GET",
            "path": "/health",
            "root_path": "/sub",
            "headers": [(b"host", b"evil.example")],
        },
        _receive,
        _send,
    )
    assert inner_called == []
    assert any(m.get("status") == 400 for m in sent_messages)

    # websocket on /health with untrusted host must be rejected (never forwarded to inner app)
    sent_messages.clear()
    await mw(
        {
            "type": "websocket",
            "path": "/health",
            "root_path": "",
            "headers": [(b"host", b"evil.example")],
        },
        _receive,
        _send,
    )
    assert inner_called == []


@pytest.mark.asyncio
async def test_poc_track2_overpass_cooldown_ua_logging_and_async_dns(caplog):
    """Track 2 PoC: TABIJI_USER_AGENT, async DNS bulkhead, structured logger.warning,
    2-failure 120s cooldown, single half-open probe, and reset hook wiring."""
    assert hasattr(poi_service, "__reset_overpass_state_for_testing")
    assert "__reset_overpass_state_for_testing" in CONFTEST_PATH.read_text(encoding="utf-8")

    poi_service.__reset_overpass_state_for_testing()
    captured_headers: List[dict] = []
    call_count = 0

    class _TimeoutThenOkClient:
        mode = "timeout"

        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

        async def post(self, url, data=None, headers=None):
            nonlocal call_count
            call_count += 1
            captured_headers.append(dict(headers or {}))
            if self.mode == "timeout":
                raise httpx.ReadTimeout("")
            if self.mode == "400":
                return httpx.Response(400, request=httpx.Request("POST", url))
            return httpx.Response(
                200,
                json={"elements": [{"id": 99, "lat": 35.68, "lon": 139.76, "tags": {"name": "Recovered"}}]},
                request=httpx.Request("POST", url),
            )

    fake_clock = {"t": 1000.0}
    async_dns_spy = AsyncMock(return_value=True)

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_TimeoutThenOkClient), \
         patch("services.poi_service.is_safe_url_async", async_dns_spy), \
         patch("services.poi_service.time.monotonic", side_effect=lambda: fake_clock["t"]), \
         caplog.at_level(logging.WARNING, logger="poi-service"):
        # 1st timeout -> fails, logged with class name, does NOT trip cooldown yet
        r1 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert r1 == []
        assert call_count == 1
        assert captured_headers[0]["User-Agent"] == poi_service.TABIJI_USER_AGENT
        assert async_dns_spy.await_count == 1
        assert any("ReadTimeout" in rec.getMessage() for rec in caplog.records)

        # 2nd consecutive timeout -> trips 120s cooldown
        r2 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert r2 == []
        assert call_count == 2

        # 3rd call during cooldown (t=1050 < 1120) -> skipped immediately (0 HTTP calls)
        fake_clock["t"] = 1050.0
        r3 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert r3 == []
        assert call_count == 2

        # Cooldown expired (t=1121 >= 1120) -> single half-open probe fails -> re-enters 120s cooldown!
        fake_clock["t"] = 1121.0
        r4 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert r4 == []
        assert call_count == 3

        # Immediately after failed probe (t=1125 < 1241) -> skipped again!
        fake_clock["t"] = 1125.0
        r5 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert r5 == []
        assert call_count == 3

        # Cooldown expires again (t=1242) -> half-open probe succeeds -> resets failure count & cooldown
        fake_clock["t"] = 1242.0
        _TimeoutThenOkClient.mode = "ok"
        r6 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert len(r6) == 1 and r6[0]["name"] == "Recovered"
        assert call_count == 4

        # HTTP 400 (client error) must NOT trip cooldown even twice in a row
        _TimeoutThenOkClient.mode = "400"
        await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        _TimeoutThenOkClient.mode = "ok"
        r7 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert len(r7) == 1

    # Verify HTTP 429 + 502 consecutive errors also trip 120s cooldown
    poi_service.__reset_overpass_state_for_testing()
    status_calls = 0

    class _StatusErrorClient:
        statuses = [429, 502]

        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

        async def post(self, url, data=None, headers=None):
            nonlocal status_calls
            code = self.statuses[min(status_calls, len(self.statuses) - 1)]
            status_calls += 1
            return httpx.Response(code, request=httpx.Request("POST", url))

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_StatusErrorClient), \
         patch("services.poi_service.is_safe_url", return_value=True), \
         patch("services.poi_service.time.monotonic", return_value=5000.0):
        await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert status_calls == 2
        # 3rd call must be short-circuited by cooldown
        await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        assert status_calls == 2

    # Verify __resetNearbyPoiCacheForTesting clears Overpass cooldown state too
    poi_service._overpass_consecutive_failures = 2
    poi_service._overpass_cooldown_until = 9999999.0
    poi_service.__resetNearbyPoiCacheForTesting()
    assert poi_service._overpass_consecutive_failures == 0
    assert poi_service._overpass_cooldown_until == 0.0


@pytest.mark.asyncio
async def test_poc_track2_overpass_half_open_single_probe_prevents_stampede():
    """Track 2 PoC: When cooldown expires, concurrent calls allow ONLY 1 half-open probe."""
    poi_service.__reset_overpass_state_for_testing()
    poi_service._overpass_consecutive_failures = 2
    poi_service._overpass_cooldown_until = 100.0  # already expired

    in_flight_calls = 0
    probe_started = asyncio.Event()
    release_probe = asyncio.Event()

    class _SlowProbeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

        async def post(self, url, data=None, headers=None):
            nonlocal in_flight_calls
            in_flight_calls += 1
            probe_started.set()
            await release_probe.wait()
            return httpx.Response(
                200,
                json={"elements": [{"id": 7, "lat": 35.68, "lon": 139.76, "tags": {"name": "ProbeOK"}}]},
                request=httpx.Request("POST", url),
            )

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_SlowProbeClient), \
         patch("services.poi_service.is_safe_url", return_value=True), \
         patch("services.poi_service.time.monotonic", return_value=200.0):
        t1 = asyncio.create_task(poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5))
        await probe_started.wait()
        # Concurrent caller while probe is in-flight must short-circuit with []
        r2 = await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5)
        release_probe.set()
        r1 = await t1

    assert in_flight_calls == 1
    assert r2 == []
    assert len(r1) == 1 and r1[0]["name"] == "ProbeOK"
    assert poi_service._overpass_probe_in_flight is False


@pytest.mark.asyncio
async def test_poc_track2_overpass_half_open_renews_cooldown_on_html_remark_and_cancel():
    """Track 2 PoC: Half-open probe MUST renew 120s cooldown on HTTP 200 HTML (JSONDecodeError),
    HTTP 200 Overpass runtime error remark, and task cancellation (prevents perpetual half-open loop)."""
    # 1. HTTP 200 HTML error page during half-open probe -> renews 120s cooldown
    poi_service.__reset_overpass_state_for_testing()
    poi_service._overpass_consecutive_failures = 2
    poi_service._overpass_cooldown_until = 100.0
    html_calls = 0

    class _Html200Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, **kwargs):
            nonlocal html_calls
            html_calls += 1
            return httpx.Response(200, text="<html>Too many requests</html>", request=httpx.Request("POST", url))

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_Html200Client), \
         patch("services.poi_service.is_safe_url", return_value=True), \
         patch("services.poi_service.time.monotonic", return_value=200.0):
        assert await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5) == []
        assert poi_service._overpass_cooldown_until == 320.0
        assert poi_service._overpass_probe_in_flight is False
        # Immediate second request must short-circuit without issuing another HTTP call
        assert await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5) == []
        assert html_calls == 1

    # 2. HTTP 200 with Overpass runtime error remark -> counts as failure and renews 120s cooldown
    poi_service.__reset_overpass_state_for_testing()
    poi_service._overpass_consecutive_failures = 2
    poi_service._overpass_cooldown_until = 100.0

    class _Remark200Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, **kwargs):
            return httpx.Response(
                200,
                json={"remark": "runtime error: Query timed out in around", "elements": []},
                request=httpx.Request("POST", url),
            )

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_Remark200Client), \
         patch("services.poi_service.is_safe_url", return_value=True), \
         patch("services.poi_service.time.monotonic", return_value=400.0):
        assert await poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5) == []
        assert poi_service._overpass_consecutive_failures >= 2
        assert poi_service._overpass_cooldown_until == 520.0

    # 3. Task cancellation during half-open probe -> renews cooldown and releases in-flight lock
    poi_service.__reset_overpass_state_for_testing()
    poi_service._overpass_consecutive_failures = 2
    poi_service._overpass_cooldown_until = 100.0
    cancel_started = asyncio.Event()

    class _HangClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, **kwargs):
            cancel_started.set()
            await asyncio.sleep(60)

    with patch("services.poi_service.httpx.AsyncClient", side_effect=_HangClient), \
         patch("services.poi_service.is_safe_url", return_value=True), \
         patch("services.poi_service.time.monotonic", return_value=600.0):
        task = asyncio.create_task(poi_service.search_overpass(35.68, 139.76, "restaurant", timeout=2.5))
        await cancel_started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert poi_service._overpass_probe_in_flight is False
        assert poi_service._overpass_cooldown_until == 720.0


def test_poc_track2_deploy_workflow_startup_probe_and_cpu_boost():
    """Track 2 PoC: deploy-backend.yml configures HTTP /health startup probe and --cpu-boost."""
    text = DEPLOY_WORKFLOW_PATH.read_text(encoding="utf-8")
    assert "--cpu-boost" in text
    assert (
        "--startup-probe=httpGet.path=/health,httpGet.port=8080,"
        "initialDelaySeconds=2,periodSeconds=5,timeoutSeconds=3,failureThreshold=12"
    ) in text


# ==============================================================================
# Track 4 PoC: 30 Broken 404 Cloudinary URL Cleanup Script Safety Net
# ==============================================================================


def test_poc_track4_cleanup_broken_cloudinary_urls_safety_net():
    """Track 4 PoC: Verify URL-granularity HEAD==404 filter, mixed-row 200 promotion,
    fail-closed on 5xx/timeout, zero-200-loss hard assertion, redacted backup, and 15+12 throttling."""
    script_path = BACKEND_DIR / "scripts" / "cleanup_broken_cloudinary_urls.py"
    assert script_path.is_file(), f"Missing Track 4 script: {script_path}"

    from scripts import cleanup_broken_cloudinary_urls as cleaner

    url_404_a = "https://res.cloudinary.com/dnpcnwrcu/image/upload/v1/ryan_travel/spots/broken_a.jpg"
    url_404_b = "https://res.cloudinary.com/dnpcnwrcu/image/upload/v1/ryan_travel/spots/broken_b.jpg"
    url_200_ok = "https://res.cloudinary.com/dnpcnwrcu/image/upload/v1/ryan_travel/spots/valid_ok.jpg"
    url_500_unc = "https://res.cloudinary.com/dnpcnwrcu/image/upload/v1/ryan_travel/spots/uncertain_500.jpg"
    url_spoof = "https://evil-res.cloudinary.com/dnpcnwrcu/image/upload/v1/ryan_travel/spots/spoof.jpg"

    # 1. Strict Cloudinary host recognition (AD-271)
    assert cleaner.is_cloudinary_asset_url(url_404_a) is True
    assert cleaner.is_cloudinary_asset_url(url_spoof) is False
    assert cleaner.is_cloudinary_asset_url("javascript:alert(1)") is False

    statuses = {
        url_404_a: 404,
        url_404_b: 404,
        url_200_ok: 200,
        url_500_unc: 500,
    }

    # 2. Mixed row ([404, 200], image_url=404) -> preserves 200 AND promotes to image_url
    mixed_row = {
        "id": ITEM_UUID_1,
        "itinerary_id": TRIP_UUID,
        "day_number": 3,
        "place_name": "Mixed Spot",
        "image_url": url_404_a,
        "image_urls": [url_404_a, url_200_ok],
    }
    mixed_plan = cleaner.plan_row_cleanup(mixed_row, statuses)
    assert mixed_plan is not None
    assert mixed_plan["after"]["image_url"] == url_200_ok
    assert mixed_plan["after"]["image_urls"] == [url_200_ok]
    assert mixed_plan["removed_404_urls"] == [url_404_a]
    assert mixed_plan["preserved_live_urls"] == [url_200_ok]

    # 2b. Whitespace-only image_url + mixed [404, 500, 200] -> promotes confirmed 200 over uncertain 500 while preserving both!
    mixed_ws_row = {
        "id": ITEM_UUID_1,
        "itinerary_id": TRIP_UUID,
        "day_number": 3,
        "place_name": "Mixed Whitespace Priority Spot",
        "image_url": "   ",
        "image_urls": [url_404_a, url_500_unc, url_200_ok],
    }
    mixed_ws_plan = cleaner.plan_row_cleanup(mixed_ws_row, statuses)
    assert mixed_ws_plan is not None
    assert mixed_ws_plan["after"]["image_url"] == url_200_ok
    assert mixed_ws_plan["after"]["image_urls"] == [url_500_unc, url_200_ok]
    cleaner.assert_zero_live_url_loss([mixed_ws_plan], statuses)

    # 3. All-404 row -> image_url=None, image_urls=[]
    all404_row = {
        "id": ITEM_UUID_2,
        "itinerary_id": TRIP_UUID,
        "day_number": 1,
        "place_name": "Broken Spot",
        "image_url": url_404_b,
        "image_urls": [url_404_b],
    }
    all404_plan = cleaner.plan_row_cleanup(all404_row, statuses)
    assert all404_plan is not None
    assert all404_plan["after"]["image_url"] is None
    assert all404_plan["after"]["image_urls"] == []

    # 4. Uncertain HTTP 500 / non-Cloudinary URLs -> Fail-Closed (unchanged -> None)
    uncertain_row = {
        "id": ITEM_UUID_PRIV,
        "itinerary_id": TRIP_UUID,
        "day_number": 2,
        "place_name": "Uncertain Spot",
        "image_url": url_500_unc,
        "image_urls": [url_500_unc, url_spoof],
    }
    assert cleaner.plan_row_cleanup(uncertain_row, statuses) is None

    # 5. Pre-write hard assertion: passes for valid plans, aborts if ANY 200 URL would be dropped!
    cleaner.assert_zero_live_url_loss([mixed_plan, all404_plan], statuses)
    corrupted_plan = copy.deepcopy(mixed_plan)
    corrupted_plan["after"]["image_url"] = None
    corrupted_plan["after"]["image_urls"] = []
    with pytest.raises(RuntimeError, match="200"):
        cleaner.assert_zero_live_url_loss([corrupted_plan], statuses)

    # 6. Backup containment guard (blocks outside docs/migrations/backups) + rollback SQL + redaction
    with pytest.raises(ValueError):
        cleaner.validate_backup_path(REPO_ROOT / "escape_backup.json")

    tmp_backup = cleaner.BACKUPS_DIR / "_test_sentinel_cleanup_tmp.json"
    try:
        cleaner.write_redacted_backup(tmp_backup, [mixed_plan, all404_plan], statuses)
        backup_data = json.loads(tmp_backup.read_text(encoding="utf-8"))
        assert backup_data["total_rows"] == 2
        assert backup_data["total_removed_404_urls"] == 2
        assert "UPDATE public.itinerary_items SET" in backup_data["rows"][0]["rollback_sql"]
        assert ITEM_UUID_1 in backup_data["rows"][0]["rollback_sql"]
        assert TRIP_UUID in backup_data["rows"][0]["rollback_sql"]
        assert "user_id" not in json.dumps(backup_data)
    finally:
        tmp_backup.unlink(missing_ok=True)

    # 6b. Entire docs/migrations/backups/ directory (including .tmp / .sql) is protected by .gitignore
    import subprocess as _sp
    assert _sp.run(
        ["git", "check-ignore", "-q", "--", "docs/migrations/backups/broken_cloudinary_cleanup_20261202.json.tmp"],
        cwd=str(REPO_ROOT),
    ).returncode == 0

    # 7. Default dry-run makes 0 DB updates; --execute on 27 rows throttles 15 + 12 with 0.5s sleep!
    plans_27 = []
    for idx in range(27):
        plans_27.append({
            "id": f"00000000-0000-4000-8000-{idx:012d}",
            "itinerary_id": TRIP_UUID,
            "day_number": 1,
            "place_name": f"Spot {idx}",
            "before": {"image_url": url_404_a, "image_urls": [url_404_a]},
            "after": {"image_url": None, "image_urls": []},
            "removed_404_urls": [url_404_a],
            "preserved_live_urls": [],
        })

    mock_sb = MagicMock()
    mock_sb.table.return_value.update.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[{"id": "ok"}]
    )

    with patch("scripts.cleanup_broken_cloudinary_urls.time.sleep") as mock_sleep:
        res_exec = cleaner.execute_throttled_updates(mock_sb, plans_27, batch_size=15, batch_sleep=0.5)
    assert res_exec["updated_rows"] == 27
    assert res_exec["failed_rows"] == 0
    assert res_exec["batches"] == [15, 12]
    mock_sleep.assert_called_once_with(0.5)

    # 8. Live HEAD verifier with MockTransport (200, 404, 503, Timeout -> None fail-closed)
    def _head_handler(req: httpx.Request) -> httpx.Response:
        u = str(req.url)
        if u == url_404_a:
            return httpx.Response(404, request=req)
        if u == url_200_ok:
            return httpx.Response(200, request=req)
        if u == url_500_unc:
            raise httpx.ReadTimeout("slow head")
        return httpx.Response(503, request=req)

    with httpx.Client(transport=httpx.MockTransport(_head_handler)) as mock_http:
        verified = cleaner.verify_cloudinary_urls_head(
            [url_404_a, url_200_ok, url_500_unc, url_404_b, url_spoof],
            client=mock_http,
        )
    assert verified == {
        url_404_a: 404,
        url_200_ok: 200,
        url_500_unc: None,
        url_404_b: 503,
    }

    # 9. CLI main() defaults to dry-run (0 DB update calls), orders pagination by id, and rejects invalid CLI flags
    dry_sb = MagicMock()
    dry_sb.table.return_value.select.return_value.order.return_value.range.return_value.execute.return_value = MagicMock(
        data=[mixed_row]
    )
    tmp_dry_backup = cleaner.BACKUPS_DIR / "_test_sentinel_dry_run_tmp.json"
    try:
        with patch.object(cleaner, "_create_supabase_from_env", return_value=dry_sb), \
             patch.object(cleaner, "verify_cloudinary_urls_head", return_value=statuses):
            rc = cleaner.main(["--backup-path", str(tmp_dry_backup)])
        assert rc == 0
        dry_sb.table.return_value.select.return_value.order.assert_called_once_with("id")
        dry_sb.table.return_value.update.assert_not_called()
        assert tmp_dry_backup.is_file()
    finally:
        tmp_dry_backup.unlink(missing_ok=True)

    with pytest.raises(SystemExit) as exc_bad_cli:
        cleaner.main(["--batch-size", "0"])
    assert exc_bad_cli.value.code == 2
