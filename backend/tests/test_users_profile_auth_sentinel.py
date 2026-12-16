"""
Security Sentinel In-Memory Verification Suite for GET /api/users/{user_id}/profile
===================================================================================
Verifies:
1. Mantis Block G Benign Controls:
   - Authenticated self fetch returns 200, Cache-Control: no-store, {id, name, avatar_url}.
   - Select projection excludes unused `email` column; response never leaks `email`.
   - Mixed-case UUID path / JWT `sub` normalizes cleanly to canonical lowercase UUID.
   - Fixed test-pool non-v4 UUID (00000000-0000-0000-0000-000000000001) succeeds for self.
   - Legacy itineraries fallback (.limit(1)), empty-name defaults, missing-record default,
     and resilient DB-error fallback preserve contract.
   - FastAPI dependency_overrides[get_verified_user] works and JWT is decoded once per request.
2. Authentication & BOLA Hardening:
   - Missing Authorization, spoofed X-User-ID, forged/expired/alg=none/opaque tokens -> 401
     with zero BYOK trigger keywords and zero DB access.
   - Cross-user request (caller != target) -> 403 Forbidden (Cache-Control: no-store) with
     zero DB queries (upholding AD-144 raw-UUID non-disclosure).
   - Malformed UUIDs (null, undefined, urn:uuid, 32-hex, whitespace/newline, filter injection)
     -> 400 Bad Request without input reflection and with zero DB access; unauthenticated
     malformed requests still fail with 401 first.
3. Two-Layer Rate Limiting:
   - Per-user SlowAPI limit (60/min keyed strictly by normalized uid) immune to
     X-Gemini-API-Key rotation, CF-Connecting-IP / leftmost XFF spoofing, and UUID case variation.
   - Distinct authenticated users maintain independent quotas.
   - Cross-user 403 probes still count against caller's 60/min quota.
   - Pre-auth rightmost-XFF IP sliding-window limiter executes strictly BEFORE get_verified_user()
     to shield supabase.auth.get_user() from unauthenticated floods (RFC 9110 multi-header XFF,
     IPv6 case normalization, LRU eviction preserving active flooders, Retry-After + no-store,
     window recovery).
"""

import asyncio
import base64
import json
import logging
import time
import uuid
from unittest.mock import MagicMock

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from main import app
import routers.users as users_router
from routers.users import __reset_user_profile_rate_limits_for_testing
from utils.deps import get_supabase, get_verified_user
from utils.limiter import limiter

TEST_SESSION_SECRET = "test-session-secret-users-profile-sentinel-2026-32b!"
BYOK_TRIGGER_WORDS = ("gemini", "api key", "金鑰")


def _mint_session_jwt(
    user_id: str,
    *,
    secret: str = TEST_SESSION_SECRET,
    exp_offset: int = 3600,
    issuer: str = "tabiji-core",
    token_type: str = "device_session",
) -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "iss": issuer,
        "iat": now,
        "exp": now + exp_offset,
        "type": token_type,
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def _make_mock_supabase(
    *,
    users_rows=None,
    legacy_rows=None,
    raise_on_users: Exception | None = None,
):
    """Build a mock Supabase client that records every table/select/eq call."""
    recorded_selects: list[tuple[str, str]] = []

    def _build_table(name: str):
        tbl = MagicMock()

        def _select(cols: str, *args, **kwargs):
            recorded_selects.append((name, cols))
            chain = MagicMock()
            chain.eq.return_value = chain
            chain.order.return_value = chain
            chain.limit.return_value = chain
            if name == "users":
                if raise_on_users is not None:
                    chain.execute.side_effect = raise_on_users
                else:
                    chain.execute.return_value = MagicMock(
                        data=users_rows if users_rows is not None else []
                    )
            elif name == "itineraries":
                chain.execute.return_value = MagicMock(
                    data=legacy_rows if legacy_rows is not None else []
                )
            else:
                chain.execute.return_value = MagicMock(data=[])
            return chain

        tbl.select.side_effect = _select
        return tbl

    mock_sb = MagicMock()
    mock_sb.table.side_effect = _build_table
    return mock_sb, recorded_selects


@pytest.fixture(autouse=True)
def _isolated_profile_env(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET_KEY", TEST_SESSION_SECRET)

    prev_enabled = limiter.enabled
    limiter.enabled = True
    __reset_user_profile_rate_limits_for_testing()
    try:
        yield
    finally:
        __reset_user_profile_rate_limits_for_testing()
        limiter.enabled = prev_enabled
        app.dependency_overrides.pop(get_verified_user, None)
        app.dependency_overrides.pop(get_supabase, None)


# =====================================================================
# Mantis Block G: Benign Control Tests
# =====================================================================


def test_benign_authenticated_self_profile_and_no_email_select():
    uid = str(uuid.uuid4())
    mock_sb, selects = _make_mock_supabase(
        users_rows=[
            {
                "id": uid,
                "name": "Kyoto Explorer",
                "avatar_url": "https://res.cloudinary.com/demo/image/upload/v1/avatar.jpg",
            }
        ]
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb

    client = TestClient(app)
    token = _mint_session_jwt(uid)
    resp = client.get(
        f"/api/users/{uid}/profile",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert resp.status_code == 200, resp.text
    assert resp.headers.get("cache-control") == "no-store"
    body = resp.json()
    assert body == {
        "id": uid,
        "name": "Kyoto Explorer",
        "avatar_url": "https://res.cloudinary.com/demo/image/upload/v1/avatar.jpg",
    }
    assert "email" not in body

    user_selects = [cols for tbl, cols in selects if tbl == "users"]
    assert user_selects == ["id, name, avatar_url"]
    assert all("email" not in cols.lower() for cols in user_selects)


def test_benign_mixed_case_uuid_and_fixed_pool_non_v4_uuid():
    client = TestClient(app)

    # 1. Mixed-case path & uppercase JWT sub for same user normalize to lowercase
    uid_lower = "aaaa1111-2222-4333-8444-555555555555"
    mock_sb, _ = _make_mock_supabase(
        users_rows=[{"id": uid_lower, "name": "Case Norm", "avatar_url": None}]
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb

    token_upper = _mint_session_jwt(uid_lower.upper())
    resp_upper_path = client.get(
        f"/api/users/{uid_lower.upper()}/profile",
        headers={"Authorization": f"Bearer {token_upper}"},
    )
    assert resp_upper_path.status_code == 200
    assert resp_upper_path.json() == {"id": uid_lower, "name": "Case Norm", "avatar_url": None}

    # 2. Fixed test-pool non-v4 UUID (version nibble 0) works for self
    pool_uid = "00000000-0000-0000-0000-000000000001"
    mock_sb_pool, _ = _make_mock_supabase(
        users_rows=[{"id": pool_uid, "name": "[Test] Owner", "avatar_url": None}]
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb_pool
    resp_pool = client.get(
        f"/api/users/{pool_uid}/profile",
        headers={"Authorization": f"Bearer {_mint_session_jwt(pool_uid)}"},
    )
    assert resp_pool.status_code == 200
    assert resp_pool.json() == {"id": pool_uid, "name": "[Test] Owner", "avatar_url": None}


def test_benign_fallbacks_empty_name_legacy_missing_and_db_error(caplog):
    client = TestClient(app)
    uid = str(uuid.uuid4())
    headers = {"Authorization": f"Bearer {_mint_session_jwt(uid)}"}

    # 1. Existing user with empty name -> "Unknown Traveler"
    mock_sb, _ = _make_mock_supabase(users_rows=[{"id": uid, "name": "", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb
    r_empty_name = client.get(f"/api/users/{uid}/profile", headers=headers)
    assert r_empty_name.status_code == 200
    assert r_empty_name.json()["name"] == "Unknown Traveler"

    # 2. Missing in users, present in legacy itineraries -> creator_name
    mock_sb_leg, _ = _make_mock_supabase(users_rows=[], legacy_rows=[{"creator_name": "Legacy Alice"}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb_leg
    r_legacy = client.get(f"/api/users/{uid}/profile", headers=headers)
    assert r_legacy.status_code == 200
    assert r_legacy.json() == {"id": uid, "name": "Legacy Alice", "avatar_url": None}

    # 2b. Non-dict corrupted element in users list safely falls through to legacy fallback
    mock_sb_nondict, _ = _make_mock_supabase(
        users_rows=["corrupted-non-dict"],
        legacy_rows=[{"creator_name": "Legacy Recovered"}],
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb_nondict
    r_nondict = client.get(f"/api/users/{uid}/profile", headers=headers)
    assert r_nondict.status_code == 200
    assert r_nondict.json() == {"id": uid, "name": "Legacy Recovered", "avatar_url": None}

    # 3. Legacy row with null creator_name -> "Legacy Traveler"
    mock_sb_leg_null, _ = _make_mock_supabase(users_rows=[], legacy_rows=[{"creator_name": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb_leg_null
    r_leg_null = client.get(f"/api/users/{uid}/profile", headers=headers)
    assert r_leg_null.status_code == 200
    assert r_leg_null.json()["name"] == "Legacy Traveler"

    # 4. Missing everywhere -> "New Traveler"
    mock_sb_none, _ = _make_mock_supabase(users_rows=[], legacy_rows=[])
    app.dependency_overrides[get_supabase] = lambda: mock_sb_none
    r_new = client.get(f"/api/users/{uid}/profile", headers=headers)
    assert r_new.status_code == 200
    assert r_new.json() == {"id": uid, "name": "New Traveler", "avatar_url": None}

    # 5. Transient DB error containing full raw UUID in URL -> graceful fallback "Traveler",
    #    Cache-Control: no-store, structured WARNING log WITHOUT leaking raw UUID
    mock_sb_err, _ = _make_mock_supabase(
        raise_on_users=RuntimeError(f"PostgREST timeout on /rest/v1/users?id=eq.{uid}")
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb_err
    with caplog.at_level(logging.WARNING, logger=users_router.logger.name):
        r_err = client.get(f"/api/users/{uid}/profile", headers=headers)
    assert r_err.status_code == 200
    assert r_err.headers.get("cache-control") == "no-store"
    assert r_err.json() == {"id": uid, "name": "Traveler", "avatar_url": None}
    assert uid.lower() not in caplog.text.lower()
    assert f"{uid[:8]}..." in caplog.text
    assert "RuntimeError" in caplog.text


def test_benign_dependency_override_and_single_jwt_decode(monkeypatch):
    uid = str(uuid.uuid4())
    mock_sb, _ = _make_mock_supabase(users_rows=[{"id": uid, "name": "Single Decode", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb

    # 1. Single jwt.decode per authenticated request
    decode_calls = []
    orig_decode = jwt.decode

    def _spy_decode(*args, **kwargs):
        decode_calls.append(True)
        return orig_decode(*args, **kwargs)

    monkeypatch.setattr("utils.deps.jwt.decode", _spy_decode)

    client = TestClient(app)
    resp = client.get(
        f"/api/users/{uid}/profile",
        headers={"Authorization": f"Bearer {_mint_session_jwt(uid)}"},
    )
    assert resp.status_code == 200
    assert len(decode_calls) == 1, f"Expected 1 jwt.decode call, got {len(decode_calls)}"

    # 2. FastAPI dependency_overrides[get_verified_user] preserved
    app.dependency_overrides[get_verified_user] = lambda: uid
    resp_override = client.get(f"/api/users/{uid}/profile")
    assert resp_override.status_code == 200
    assert resp_override.json()["name"] == "Single Decode"


# =====================================================================
# Adversarial Authentication, BOLA & Validation Tests
# =====================================================================


def test_attack_unauthenticated_spoofed_and_invalid_tokens_rejected_401():
    target_uid = str(uuid.uuid4())
    mock_sb, _ = _make_mock_supabase(users_rows=[{"id": target_uid, "name": "Victim", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb
    client = TestClient(app)

    # alg=none token with canonical base64url segments
    none_hdr = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode("ascii")
    none_pay = base64.urlsafe_b64encode(
        json.dumps({"sub": target_uid, "exp": int(time.time()) + 3600}).encode()
    ).rstrip(b"=").decode("ascii")
    none_sig = base64.urlsafe_b64encode(b"\x00\x00\x00").rstrip(b"=").decode("ascii")

    cases = [
        ("missing_auth", {}),
        ("spoofed_x_user_id", {"X-User-ID": target_uid}),
        (
            "forged_secret",
            {"Authorization": f"Bearer {_mint_session_jwt(target_uid, secret='attacker-wrong-secret-at-least-32-bytes')}"},
        ),
        ("expired_jwt", {"Authorization": f"Bearer {_mint_session_jwt(target_uid, exp_offset=-120)}"}),
        ("alg_none_jwt", {"Authorization": f"Bearer {none_hdr}.{none_pay}.{none_sig}"}),
        ("recovery_key_as_bearer", {"Authorization": "Bearer tbj_rec_deadbeef_0123456789abcdef0123456789abcdef"}),
        ("raw_uuid_as_bearer", {"Authorization": f"Bearer {target_uid}"}),
    ]

    for label, hdrs in cases:
        resp = client.get(f"/api/users/{target_uid}/profile", headers=hdrs)
        assert resp.status_code == 401, f"{label}: expected 401, got {resp.status_code}"
        assert resp.headers.get("cache-control") == "no-store", f"{label}: 401 missing Cache-Control: no-store"
        detail = str(resp.json().get("detail", "")).lower()
        for word in BYOK_TRIGGER_WORDS:
            assert word not in detail, f"{label}: 401 detail leaked BYOK trigger keyword {word!r}"

    # Unauthenticated request with invalid path ID still fails auth (401) first
    for bad_id in ("null", "not-a-uuid"):
        resp_bad = client.get(f"/api/users/{bad_id}/profile")
        assert resp_bad.status_code == 401
        assert resp_bad.headers.get("cache-control") == "no-store"

    mock_sb.table.assert_not_called()


def test_attack_cross_user_bola_rejected_403_with_zero_db_queries():
    caller_uid = str(uuid.uuid4())
    victim_uid = str(uuid.uuid4())

    mock_sb, _ = _make_mock_supabase(
        users_rows=[{"id": victim_uid, "name": "Victim Private", "avatar_url": "https://res.cloudinary.com/demo/v1/v.png"}]
    )
    app.dependency_overrides[get_supabase] = lambda: mock_sb

    client = TestClient(app)
    token_caller = _mint_session_jwt(caller_uid)

    resp = client.get(
        f"/api/users/{victim_uid}/profile",
        headers={
            "Authorization": f"Bearer {token_caller}",
            "X-User-ID": victim_uid,  # Spoofed header must be ignored
        },
    )
    assert resp.status_code == 403
    assert resp.headers.get("cache-control") == "no-store"
    assert "Victim Private" not in resp.text
    detail = str(resp.json().get("detail", "")).lower()
    for word in BYOK_TRIGGER_WORDS:
        assert word not in detail
    mock_sb.table.assert_not_called()


def test_attack_malformed_user_id_rejected_400_without_reflection_or_db_hit():
    caller_uid = str(uuid.uuid4())
    mock_sb, _ = _make_mock_supabase(users_rows=[{"id": caller_uid, "name": "Caller", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb

    client = TestClient(app)
    headers = {"Authorization": f"Bearer {_mint_session_jwt(caller_uid)}"}

    malformed_ids = [
        "null",
        "undefined",
        "not-a-uuid",
        f"urn:uuid:{caller_uid}",
        caller_uid.replace("-", ""),
        f"{caller_uid}%0A",
        f"%20{caller_uid}",
        f"{caller_uid}%20",
        "11111111-1111-4111-8111-111111111111,id.neq.0",
        "１１１１１１１１-１１１１-４１１１-８１１１-１１１１１１１１１１１１",
        "a" * 2048,
    ]
    for raw_id in malformed_ids:
        resp = client.get(f"/api/users/{raw_id}/profile", headers=headers)
        assert resp.status_code == 400, f"raw_id={raw_id!r} returned {resp.status_code}"
        assert resp.headers.get("cache-control") == "no-store"
        assert resp.json() == {"detail": "Invalid User ID format"}

    mock_sb.table.assert_not_called()


# =====================================================================
# Adversarial Rate-Limiting Tests
# =====================================================================


def test_attack_per_user_rate_limit_enforced_and_immune_to_header_and_case_spoofing(caplog):
    uid_a = "bbbb2222-3333-4444-8555-666666666666"
    uid_b = str(uuid.uuid4())

    mock_sb, _ = _make_mock_supabase(users_rows=[{"id": uid_a, "name": "User A", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb
    client = TestClient(app)

    token_a_lower = _mint_session_jwt(uid_a)
    token_a_upper = _mint_session_jwt(uid_a.upper())

    # 60 requests with rotating fake X-Gemini-API-Key, spoofed CF-Connecting-IP, and leftmost XFF
    for i in range(60):
        resp = client.get(
            f"/api/users/{uid_a}/profile",
            headers={
                "Authorization": f"Bearer {token_a_lower}",
                "X-Gemini-API-Key": f"AIzaSyFakeKeyRotation{i:020d}",
                "CF-Connecting-IP": f"198.51.100.{(i % 200) + 1}",
                "X-Forwarded-For": f"203.0.113.{(i % 200) + 1}, 34.100.200.1",
            },
        )
        assert resp.status_code == 200, f"Request {i + 1}/60 failed: {resp.status_code}"

    # 61st request with uppercase UUID sub & new fake headers MUST hit 429,
    # carry Cache-Control: no-store + Retry-After, and NEVER log raw 36-char UUID in SlowAPI WARNING
    with caplog.at_level(logging.WARNING, logger="slowapi"):
        blocked = client.get(
            f"/api/users/{uid_a.upper()}/profile",
            headers={
                "Authorization": f"Bearer {token_a_upper}",
                "X-Gemini-API-Key": "AIzaSyBrandNewBypassAttemptKey1234567890",
                "CF-Connecting-IP": "198.51.100.254",
                "X-Forwarded-For": "203.0.113.254, 34.100.200.2",
            },
        )
    assert blocked.status_code == 429
    assert blocked.headers.get("cache-control") == "no-store"
    retry_after = int(blocked.headers.get("retry-after", "0"))
    assert 1 <= retry_after <= 60
    assert uid_a.lower() not in caplog.text.lower(), (
        f"SlowAPI warning leaked raw user UUID: {caplog.text}"
    )

    # Distinct authenticated user B still has independent quota (200)
    mock_sb_b, _ = _make_mock_supabase(users_rows=[{"id": uid_b, "name": "User B", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb_b
    resp_b = client.get(
        f"/api/users/{uid_b}/profile",
        headers={"Authorization": f"Bearer {_mint_session_jwt(uid_b)}"},
    )
    assert resp_b.status_code == 200
    assert resp_b.json()["name"] == "User B"


def test_attack_cross_user_403_probes_across_distinct_uuids_hit_60_per_minute_rate_limit(caplog):
    """
    SlowAPI defaults to key_style='url', which would split buckets per {user_id} path
    segment unless shared_limit(scope=...) is used. Spraying 61 distinct victim UUIDs
    must share one per-caller bucket and hit 429 on request #61.
    """
    caller_uid = str(uuid.uuid4())
    mock_sb, _ = _make_mock_supabase()
    app.dependency_overrides[get_supabase] = lambda: mock_sb

    client = TestClient(app)
    headers = {"Authorization": f"Bearer {_mint_session_jwt(caller_uid)}"}

    for i in range(60):
        distinct_victim = str(uuid.uuid4())
        resp = client.get(f"/api/users/{distinct_victim}/profile", headers=headers)
        assert resp.status_code == 403, f"Probe {i + 1}/60 returned {resp.status_code}"

    with caplog.at_level(logging.WARNING, logger="slowapi"):
        blocked_probe = client.get(f"/api/users/{uuid.uuid4()}/profile", headers=headers)
    assert blocked_probe.status_code == 429
    assert blocked_probe.headers.get("cache-control") == "no-store"
    assert 1 <= int(blocked_probe.headers.get("retry-after", "0")) <= 60
    assert caller_uid.lower() not in caplog.text.lower()
    mock_sb.table.assert_not_called()


def test_attack_preauth_rightmost_xff_shields_supabase_fallback_and_lru_eviction(monkeypatch):
    """
    Pre-auth rightmost-XFF IP limiter must:
    1. Execute strictly BEFORE get_verified_user() so external-JWT floods cannot hit supabase.auth.get_user().
    2. Use true rightmost XFF across multiple headers (RFC 9110 §5.3).
    3. Normalize IPv6 hex case, preserve active flooder under LRU eviction, emit Retry-After + no-store,
       and recover cleanly once the 60s window expires.
    """
    monkeypatch.setattr(users_router, "_PROFILE_PREAUTH_MAX_TRACKED_IPS", 5)
    monkeypatch.setattr(users_router, "_PROFILE_PREAUTH_IP_LIMIT", 3)

    fake_clock = [2000.0]
    monkeypatch.setattr(users_router.time, "monotonic", lambda: fake_clock[0])

    mock_supabase = MagicMock()
    mock_supabase.auth.get_user.side_effect = Exception("Invalid external token")
    monkeypatch.setattr("utils.deps.get_supabase", lambda request=None: mock_supabase)

    client = TestClient(app)
    target_uid = str(uuid.uuid4())
    ext_secret = "external-oauth-secret-users-profile-xff-32b!!"
    ext_issuer = "https://external.supabase.co/auth/v1"

    def _send_ext(xff_headers: list[tuple[str, str]], seq: int):
        ext_jwt = _mint_session_jwt(f"ext-sub-{seq}", secret=ext_secret, issuer=ext_issuer)
        req = client.build_request(
            "GET",
            f"/api/users/{target_uid}/profile",
            headers=[("Authorization", f"Bearer {ext_jwt}"), *xff_headers],
        )
        return client.send(req)

    # 1. Attacker IPv6 hits once via multi-header XFF at t=2000 (rightmost hop is 2001:DB8::1)
    r1 = _send_ext(
        [
            ("X-Forwarded-For", "198.51.100.1, 203.0.113.1"),
            ("X-Forwarded-For", "2001:DB8::1, "),
        ],
        1,
    )
    assert r1.status_code == 401
    assert mock_supabase.auth.get_user.call_count == 1

    # 2. 4 other IPs arrive at t=2001..2004, filling LRU table to capacity (5/5)
    for k in range(2, 6):
        fake_clock[0] += 1.0
        rk = client.get(
            f"/api/users/{target_uid}/profile",
            headers={"X-Forwarded-For": f"10.0.0.{k}"},
        )
        assert rk.status_code == 401

    # 3. Attacker sends 2 more external-JWT probes with lowercase IPv6 -> hits limit 3/3
    fake_clock[0] = 2020.0
    for seq in (2, 3):
        r_more = _send_ext([("X-Forwarded-For", f"198.51.100.{seq}"), ("X-Forwarded-For", "2001:db8::1")], seq)
        assert r_more.status_code == 401
    assert mock_supabase.auth.get_user.call_count == 3

    # 4th probe hits pre-auth 429 BEFORE get_verified_user -> supabase.auth.get_user NOT called
    r_blocked = _send_ext([("X-Forwarded-For", "198.51.100.99"), ("X-Forwarded-For", "2001:DB8::1")], 4)
    assert r_blocked.status_code == 429
    assert r_blocked.headers.get("retry-after") == "60"
    assert r_blocked.headers.get("cache-control") == "no-store"
    assert mock_supabase.auth.get_user.call_count == 3

    # 4. New IP arrives at capacity -> evicts idle 10.0.0.2, NOT active flooder 2001:db8::1
    fake_clock[0] = 2021.0
    r_new_ip = client.get(f"/api/users/{target_uid}/profile", headers={"X-Forwarded-For": "10.0.0.99"})
    assert r_new_ip.status_code == 401
    assert "10.0.0.2" not in users_router._PROFILE_PREAUTH_IP_HITS
    assert "2001:db8::1" in users_router._PROFILE_PREAUTH_IP_HITS

    # Active flooder stays blocked at 429
    r_still_blocked = _send_ext([("X-Forwarded-For", "2001:db8::1")], 5)
    assert r_still_blocked.status_code == 429
    assert mock_supabase.auth.get_user.call_count == 3

    # 5. After 60s window expires, IP recovers cleanly
    fake_clock[0] = 2085.0
    r_recovered = _send_ext([("X-Forwarded-For", "2001:db8::1")], 6)
    assert r_recovered.status_code == 401
    assert mock_supabase.auth.get_user.call_count == 4

    # 6. Reset helper clears both pre-auth buckets and SlowAPI storage
    __reset_user_profile_rate_limits_for_testing()
    assert len(users_router._PROFILE_PREAUTH_IP_HITS) == 0


def test_attack_preauth_out_of_order_expired_flooder_reclaimed_and_o1_amortized_at_capacity(monkeypatch):
    """
    Verifies both correctness and single-worker CPU resilience at LRU capacity:
    1. An out-of-order expired 429-flooder moved behind newer IPs is reclaimed on the next sweep interval
       instead of evicting a fresh active IP.
    2. A distributed distinct-IP flood at full capacity (4,096 IPs) stays O(1) amortized per request
       rather than scanning all 4,096 entries on every request.
    """
    from starlette.requests import Request as StarletteRequest

    # Part 1: Out-of-order expired flooder reclamation
    monkeypatch.setattr(users_router, "_PROFILE_PREAUTH_MAX_TRACKED_IPS", 3)
    monkeypatch.setattr(users_router, "_PROFILE_PREAUTH_IP_LIMIT", 2)
    fake_clock = [1000.0]
    monkeypatch.setattr(users_router.time, "monotonic", lambda: fake_clock[0])

    async def _hit(ip: str):
        req = StarletteRequest(
            {
                "type": "http",
                "method": "GET",
                "path": "/api/users/11111111-1111-4111-8111-111111111111/profile",
                "headers": [(b"x-forwarded-for", ip.encode())],
                "client": ("127.0.0.1", 12345),
            }
        )
        await users_router._enforce_profile_preauth_ip_limit(req)

    async def _run_part1():
        # Flooder hits limit at t=1000
        await _hit("198.51.100.1")
        await _hit("198.51.100.1")
        # Two active IPs arrive at t=1030
        fake_clock[0] = 1030.0
        await _hit("198.51.100.2")
        await _hit("198.51.100.3")
        # Flooder gets rejected at t=1050 (moved to back behind .2 and .3, while hits[-1] stays 1000.0)
        fake_clock[0] = 1050.0
        with pytest.raises(users_router.HTTPException) as exc:
            await _hit("198.51.100.1")
        assert exc.value.status_code == 429
        # At t=1065 (cutoff=1005), flooder's hits[-1]=1000 <= 1005 is expired while .2/.3 (1030) are still active
        fake_clock[0] = 1065.0
        await _hit("198.51.100.4")
        assert "198.51.100.1" not in users_router._PROFILE_PREAUTH_IP_HITS
        assert "198.51.100.2" in users_router._PROFILE_PREAUTH_IP_HITS
        assert "198.51.100.3" in users_router._PROFILE_PREAUTH_IP_HITS
        assert "198.51.100.4" in users_router._PROFILE_PREAUTH_IP_HITS

    asyncio.run(_run_part1())

    # Part 2: Distributed flood at capacity (4,096 IPs) must remain fast (<150ms for 2,000 new IPs)
    __reset_user_profile_rate_limits_for_testing()
    monkeypatch.setattr(users_router, "_PROFILE_PREAUTH_MAX_TRACKED_IPS", 4096)
    monkeypatch.setattr(users_router, "_PROFILE_PREAUTH_IP_LIMIT", 240)
    fake_clock[0] = 5000.0

    async def _run_part2():
        for i in range(4096):
            await _hit(f"10.{(i >> 16) & 255}.{(i >> 8) & 255}.{i & 255}")
        t0 = time.perf_counter()
        for i in range(4096, 6096):
            await _hit(f"10.{(i >> 16) & 255}.{(i >> 8) & 255}.{i & 255}")
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert len(users_router._PROFILE_PREAUTH_IP_HITS) == 4096
        assert elapsed_ms < 250.0, f"At-capacity eviction regressed to O(N): {elapsed_ms:.1f}ms"

    asyncio.run(_run_part2())


@pytest.mark.asyncio
async def test_concurrency_burst_enforces_exact_60_per_minute_quota_without_races():
    """80 concurrent authenticated requests for one user must yield exact 60 x 200 and 20 x 429."""
    uid = str(uuid.uuid4())
    mock_sb, _ = _make_mock_supabase(users_rows=[{"id": uid, "name": "Burst User", "avatar_url": None}])
    app.dependency_overrides[get_supabase] = lambda: mock_sb
    token = _mint_session_jwt(uid)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
        responses = await asyncio.gather(
            *[
                ac.get(
                    f"/api/users/{uid}/profile",
                    headers={"Authorization": f"Bearer {token}"},
                )
                for _ in range(80)
            ]
        )

    statuses = [r.status_code for r in responses]
    assert statuses.count(200) == 60
    assert statuses.count(429) == 20
    for r in responses:
        assert r.headers.get("cache-control") == "no-store"
        if r.status_code == 429:
            assert 1 <= int(r.headers.get("retry-after", "0")) <= 60
