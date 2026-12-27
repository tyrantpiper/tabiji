# -*- coding: utf-8 -*-
"""
🛡️ Security & Regression Test Suite: MCP OAuth 2.1 Sliding Refresh Token & Credential Version Revocation
Covers:
1. Distinct 30-day access_token (device_session) vs 180-day sliding refresh_token (mcp_refresh) with real users.credential_version
2. Day 29 proactive refresh sliding 180-day TTL forward + rotation (distinct jti & token)
3. Day 35 expired access_token recovery via still-valid 180-day mcp_refresh
4. Strict token confusion defense: mcp_refresh rejected on /api/mcp, /api/trips, /api/auth/credential, /api/auth/rotate,
   get_verified_user (0 Supabase calls), get_optional_verified_user, and /api/oauth/authorize client_id
5. Strict rejection of wrong-type (including device_session access_token), expired (Day 181), tampered, alg=none,
   invalid-ver, oversized, and deeply nested JSON DoS refresh_token inputs
6. credential_version sync, rotation revocation (token_ver != db_ver -> 400), GDPR user deletion (not_found -> 400),
   dirty DB data resilience (None -> 1), and Fail-Closed 503 on DB outage or missing prod Supabase
7. Optional client_id binding (body + Basic Auth + Day-35 expired Connection Token JWT tolerance)
"""

import base64
import hashlib
import json
import time
import urllib.parse
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from main import app
from routers import mcp as mcp_router
from routers.mcp import (
    MCP_ACCESS_TOKEN_TTL_SECONDS,
    MCP_REFRESH_TOKEN_TTL_SECONDS,
    OAUTH_CODES,
    CONSUMED_OAUTH_CODES,
)
from utils import deps
from utils.deps import get_session_secret

client = TestClient(app)

# Strictly synthetic RFC 4122 v4 UUIDs (AD-254 / FP-180: never embed production user UUIDs)
ALICE_UUID = "00000000-0000-4000-8000-0000000000a1"
MALLORY_UUID = "00000000-0000-4000-8000-0000000000b2"
# RFC 4648 §3.5 canonical base64url synthetic signature (AD-284 / PyJWT >= 2.15.1)
_CANONICAL_FAKE_SIG = base64.urlsafe_b64encode(b"synthetic_signature_bytes").rstrip(b"=").decode("ascii")


def _make_pkce_pair(verifier: str = "mcp_sliding_refresh_verifier_2026_secure_01"):
    h = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(h).decode("ascii").rstrip("=")
    return verifier, challenge


def _b64url_json(obj: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(obj).encode("utf-8")).rstrip(b"=").decode("ascii")


def _make_mock_supabase(users_rows=None, raise_exc: Exception | None = None, itineraries_rows=None):
    """Build a lightweight mock Supabase client supporting users + itineraries + trip_members."""
    mock_sb = MagicMock()

    def _table_router(table_name: str):
        tbl = MagicMock()
        tbl.select.return_value = tbl
        tbl.eq.return_value = tbl
        tbl.or_.return_value = tbl
        tbl.in_.return_value = tbl
        tbl.limit.return_value = tbl
        if table_name == "users":
            if raise_exc is not None:
                tbl.execute.side_effect = raise_exc
            else:
                tbl.execute.return_value = MagicMock(data=users_rows if users_rows is not None else [])
        elif table_name == "itineraries":
            tbl.execute.return_value = MagicMock(data=itineraries_rows if itineraries_rows is not None else [])
        elif table_name == "trip_members":
            tbl.execute.return_value = MagicMock(data=[])
        else:
            tbl.execute.return_value = MagicMock(data=[])
        return tbl

    mock_sb.table.side_effect = _table_router
    return mock_sb


def _authorize_and_exchange(
    user_id: str = ALICE_UUID,
    mock_sb=None,
    redirect_uri: str = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp",
):
    verifier, challenge = _make_pkce_pair(f"verifier_{user_id}_{time.time_ns()}")
    resp_auth = client.get(
        "/api/oauth/authorize",
        params={
            "client_id": user_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "state": "state_sliding_test",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        },
        follow_redirects=False,
    )
    assert resp_auth.status_code == 302
    auth_code = urllib.parse.parse_qs(urllib.parse.urlparse(resp_auth.headers["location"]).query)["code"][0]

    patch_ctx = patch("routers.mcp.get_supabase", return_value=mock_sb) if mock_sb is not None else patch(
        "routers.mcp.get_supabase", return_value=None
    )
    with patch_ctx:
        resp_tok = client.post(
            "/api/oauth/token",
            data={
                "grant_type": "authorization_code",
                "code": auth_code,
                "redirect_uri": redirect_uri,
                "client_id": user_id,
                "code_verifier": verifier,
            },
        )
    return resp_tok


def test_oauth_authorize_issues_distinct_30d_access_and_180d_sliding_refresh_with_db_ver():
    """authorization_code reads users.credential_version and issues separated 30d access + 180d mcp_refresh tokens."""
    OAUTH_CODES.clear()
    CONSUMED_OAUTH_CODES.clear()
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 3}])

    resp = _authorize_and_exchange(ALICE_UUID, mock_sb=mock_sb)
    assert resp.status_code == 200
    assert resp.headers.get("cache-control") == "no-store"
    assert resp.headers.get("pragma") == "no-cache"

    body = resp.json()
    assert body["token_type"] == "Bearer"
    assert body["expires_in"] == MCP_ACCESS_TOKEN_TTL_SECONDS == 30 * 86400
    assert body["access_token"] != body["refresh_token"]

    secret = get_session_secret()
    access_claims = jwt.decode(body["access_token"], secret, algorithms=["HS256"], issuer="tabiji-core")
    refresh_claims = jwt.decode(body["refresh_token"], secret, algorithms=["HS256"], issuer="tabiji-core")

    assert access_claims["sub"] == ALICE_UUID
    assert access_claims["type"] == "device_session"
    assert access_claims["ver"] == 3
    assert access_claims["exp"] - access_claims["iat"] == MCP_ACCESS_TOKEN_TTL_SECONDS

    assert refresh_claims["sub"] == ALICE_UUID
    assert refresh_claims["type"] == "mcp_refresh"
    assert refresh_claims["ver"] == 3
    assert refresh_claims["exp"] - refresh_claims["iat"] == MCP_REFRESH_TOKEN_TTL_SECONDS == 180 * 86400
    assert isinstance(refresh_claims.get("jti"), str) and len(refresh_claims["jti"]) >= 16


def test_day_29_proactive_refresh_slides_180d_window_and_rotates_token():
    """Day 29 proactive refresh rotates mcp_refresh (new jti) and slides expiry forward to now + 180 days."""
    secret = get_session_secret()
    now_int = int(time.time())
    day0_iat = now_int - (29 * 86400)
    old_refresh_exp = day0_iat + MCP_REFRESH_TOKEN_TTL_SECONDS

    day0_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": day0_iat,
            "exp": old_refresh_exp,
            "ver": 2,
            "type": "mcp_refresh",
            "jti": "initial_day0_jti_1234567890",
        },
        secret,
        algorithm="HS256",
    )

    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        resp = client.post(
            "/api/oauth/token",
            data={
                "grant_type": "refresh_token",
                "refresh_token": day0_refresh,
            },
        )

    assert resp.status_code == 200
    assert resp.headers.get("cache-control") == "no-store"
    assert resp.headers.get("pragma") == "no-cache"

    data = resp.json()
    assert data["token_type"] == "Bearer"
    assert data["expires_in"] == MCP_ACCESS_TOKEN_TTL_SECONDS
    assert data["refresh_token"] != day0_refresh
    assert data["access_token"] != data["refresh_token"]

    new_access = jwt.decode(data["access_token"], secret, algorithms=["HS256"], issuer="tabiji-core")
    new_refresh = jwt.decode(data["refresh_token"], secret, algorithms=["HS256"], issuer="tabiji-core")

    assert new_access["sub"] == ALICE_UUID
    assert new_access["type"] == "device_session"
    assert new_access["ver"] == 2
    assert new_access["exp"] - new_access["iat"] == MCP_ACCESS_TOKEN_TTL_SECONDS

    assert new_refresh["sub"] == ALICE_UUID
    assert new_refresh["type"] == "mcp_refresh"
    assert new_refresh["ver"] == 2
    assert new_refresh["jti"] != "initial_day0_jti_1234567890"
    assert new_refresh["exp"] - new_refresh["iat"] == MCP_REFRESH_TOKEN_TTL_SECONDS
    # Sliding renewal extended expiry by ~29 days
    assert new_refresh["exp"] >= old_refresh_exp + (28 * 86400)

    # Same-second follow-up rotation still yields a distinct refresh_token (via unique jti)
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        resp2 = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": data["refresh_token"]},
        )
    assert resp2.status_code == 200
    assert resp2.json()["refresh_token"] != data["refresh_token"]


@pytest.mark.asyncio
async def test_day_35_expired_access_token_recovers_via_valid_mcp_refresh():
    """On Day 35, expired 30d access_token is rejected on /api/mcp, while 180d mcp_refresh seamlessly mints a valid pair."""
    secret = get_session_secret()
    now_int = int(time.time())
    day0_iat = now_int - (35 * 86400)

    expired_access = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": day0_iat,
            "exp": day0_iat + MCP_ACCESS_TOKEN_TTL_SECONDS,  # expired 5 days ago
            "ver": 1,
            "type": "device_session",
        },
        secret,
        algorithm="HS256",
    )
    still_valid_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": day0_iat,
            "exp": day0_iat + MCP_REFRESH_TOKEN_TTL_SECONDS,  # still valid for 145 days
            "ver": 1,
            "type": "mcp_refresh",
            "jti": "day0_jti_day35_recovery",
        },
        secret,
        algorithm="HS256",
    )

    mock_sb = _make_mock_supabase(
        users_rows=[{"credential_version": 1}],
        itineraries_rows=[
            {
                "id": "11111111-1111-4111-8111-111111111111",
                "title": "京都秋季旅",
                "start_date": "2026-11-01",
                "end_date": "2026-11-05",
                "created_by": ALICE_UUID,
                "user_id": None,
                "content": {},
            }
        ],
    )

    # 1. Expired access_token must fail both get_verified_user and /api/mcp
    mock_req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))
    with pytest.raises(HTTPException) as exc_info:
        await deps.get_verified_user(request=mock_req, auth_header=f"Bearer {expired_access}")
    assert exc_info.value.status_code == 401

    resp_mcp_expired = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {expired_access}"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "list_user_trips", "arguments": {}}},
    )
    assert resp_mcp_expired.status_code == 200
    assert resp_mcp_expired.json()["error"]["code"] == -32000

    # 2. Valid 180-day mcp_refresh restores access on Day 35
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        resp_refresh = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": still_valid_refresh},
        )
    assert resp_refresh.status_code == 200
    recovered = resp_refresh.json()

    # 3. Freshly minted access_token immediately works on /api/mcp
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        resp_mcp_ok = client.post(
            "/api/mcp",
            headers={"Authorization": f"Bearer {recovered['access_token']}"},
            json={"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "list_user_trips", "arguments": {}}},
        )
    assert resp_mcp_ok.status_code == 200
    assert "error" not in resp_mcp_ok.json()
    assert "京都秋季旅" in resp_mcp_ok.json()["result"]["content"][0]["text"]


@pytest.mark.asyncio
async def test_mcp_refresh_token_rejected_on_all_api_bearer_endpoints():
    """Dedicated type='mcp_refresh' JWT MUST NOT grant access as an API Bearer token anywhere."""
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 1}])
    resp_tok = _authorize_and_exchange(ALICE_UUID, mock_sb=mock_sb)
    assert resp_tok.status_code == 200
    refresh_token = resp_tok.json()["refresh_token"]

    # 1. Direct get_verified_user -> 401 with ZERO external Supabase Auth fallback calls (both valid and expired mcp_refresh)
    mock_req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))
    with pytest.raises(HTTPException) as exc_info:
        await deps.get_verified_user(request=mock_req, auth_header=f"Bearer {refresh_token}")
    assert exc_info.value.status_code == 401
    mock_sb.auth.get_user.assert_not_called()

    expired_refresh_for_deps = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": int(time.time()) - 7200,
            "exp": int(time.time()) - 3600,
            "ver": 1,
            "type": "mcp_refresh",
            "jti": "expired_refresh_deps_check",
        },
        get_session_secret(),
        algorithm="HS256",
    )
    with pytest.raises(HTTPException) as exc_exp_info:
        await deps.get_verified_user(request=mock_req, auth_header=f"Bearer {expired_refresh_for_deps}")
    assert exc_exp_info.value.status_code == 401
    mock_sb.auth.get_user.assert_not_called()

    # 2. Direct get_optional_verified_user -> None
    opt_uid = await deps.get_optional_verified_user(request=mock_req, auth_header=f"Bearer {refresh_token}")
    assert opt_uid is None

    # 3. POST /api/mcp tools/call -> JSON-RPC -32000 Unauthorized
    resp_mcp = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {refresh_token}"},
        json={"jsonrpc": "2.0", "id": 10, "method": "tools/call", "params": {"name": "list_user_trips", "arguments": {}}},
    )
    assert resp_mcp.status_code == 200
    assert resp_mcp.json()["error"]["code"] == -32000

    # 4. Regular REST API protected by get_verified_user (GET /api/trips) -> 401
    resp_trips = client.get("/api/trips", headers={"Authorization": f"Bearer {refresh_token}"})
    assert resp_trips.status_code == 401

    # 5. Auth vault / rotation endpoints (get_verified_session_with_grace) -> 401
    resp_cred = client.get("/api/auth/credential", headers={"Authorization": f"Bearer {refresh_token}"})
    assert resp_cred.status_code == 401

    resp_rot = client.post("/api/auth/rotate", headers={"Authorization": f"Bearer {refresh_token}"})
    assert resp_rot.status_code == 401

    # 6. Cannot be passed as client_id JWT in /api/oauth/authorize
    _, challenge = _make_pkce_pair()
    resp_auth = client.get(
        "/api/oauth/authorize",
        params={
            "client_id": refresh_token,
            "redirect_uri": "https://gemini.google.com/callback",
            "code_challenge": challenge,
        },
        follow_redirects=False,
    )
    assert resp_auth.status_code == 400
    assert "Invalid client_id" in resp_auth.json()["detail"]


def test_refresh_grant_rejects_wrong_type_expired_tampered_and_malformed_tokens(monkeypatch):
    """grant_type=refresh_token strictly rejects access_token, wrong types, expired, tampered, bad ver, and DoS tokens."""
    secret = get_session_secret()
    now_int = int(time.time())
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 1}])

    # Real 30-day access_token must NEVER be accepted as refresh_token (prevents privilege extension to 180d)
    access_token = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_ACCESS_TOKEN_TTL_SECONDS,
            "ver": 1,
            "type": "device_session",
        },
        secret,
        algorithm="HS256",
    )

    wrong_type_tokens = [
        access_token,
        jwt.encode({"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "session"}, secret, algorithm="HS256"),
        jwt.encode({"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "mcp_session"}, secret, algorithm="HS256"),
        jwt.encode({"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "refresh_token"}, secret, algorithm="HS256"),
    ]
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        for bad_tok in wrong_type_tokens:
            res = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": bad_tok})
            assert res.status_code == 400
            assert "Invalid refresh_token type" in res.json()["detail"]

    # Expired Day-181 mcp_refresh -> 400
    expired_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int - (181 * 86400),
            "exp": now_int - 60,
            "ver": 1,
            "type": "mcp_refresh",
            "jti": "expired_181d",
        },
        secret,
        algorithm="HS256",
    )
    # Tampered signature
    valid_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
            "ver": 1,
            "type": "mcp_refresh",
            "jti": "tamper_base",
        },
        secret,
        algorithm="HS256",
    )
    parts = valid_refresh.split(".")
    tampered_refresh = f"{parts[0]}.{parts[1]}.{'A' * len(parts[2])}"

    # Wrong signing secret
    wrong_secret_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
            "ver": 1,
            "type": "mcp_refresh",
        },
        "completely-wrong-secret-key-0123456789abcdef",
        algorithm="HS256",
    )

    # alg=none
    alg_none_refresh = (
        f"{_b64url_json({'alg': 'none', 'typ': 'JWT'})}."
        f"{_b64url_json({'sub': ALICE_UUID, 'iss': 'tabiji-core', 'iat': now_int, 'exp': now_int + 3600, 'type': 'mcp_refresh'})}."
        f"{_CANONICAL_FAKE_SIG}"
    )

    # Wrong issuer (oauth code token)
    wrong_iss_tok = jwt.encode(
        {"sub": ALICE_UUID, "iss": "tabiji-oauth-code", "iat": now_int, "exp": now_int + 300, "type": "mcp_refresh"},
        secret,
        algorithm="HS256",
    )

    # Missing required exp claim
    missing_exp_tok = jwt.encode(
        {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "type": "mcp_refresh"},
        secret,
        algorithm="HS256",
    )

    # Invalid subject (non-UUID)
    bad_sub_tok = jwt.encode(
        {"sub": "not-a-uuid", "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "mcp_refresh"},
        secret,
        algorithm="HS256",
    )

    # Invalid ver claims (0, -1, True, "2")
    bad_ver_tokens = [
        jwt.encode(
            {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "ver": bad_ver, "type": "mcp_refresh"},
            secret,
            algorithm="HS256",
        )
        for bad_ver in (0, -1, True, "2")
    ]

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        for bad_tok in (
            expired_refresh,
            tampered_refresh,
            wrong_secret_refresh,
            alg_none_refresh,
            wrong_iss_tok,
            missing_exp_tok,
            bad_sub_tok,
            *bad_ver_tokens,
        ):
            res = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": bad_tok})
            assert res.status_code == 400, f"Expected 400 for invalid token, got {res.status_code}: {res.text}"

        # Missing / blank / non-string refresh_token
        for payload in (
            {"grant_type": "refresh_token"},
            {"grant_type": "refresh_token", "refresh_token": ""},
            {"grant_type": "refresh_token", "refresh_token": "   "},
            {"grant_type": "refresh_token", "refresh_token": 12345},
            {"grant_type": "refresh_token", "refresh_token": ["list"]},
        ):
            res = client.post("/api/oauth/token", json=payload)
            assert res.status_code == 400

    # Deeply nested JSON DoS payload, oversized >16KB token, and invalid base64url length (len%4==1) MUST fast-fail BEFORE jwt.decode
    deep_payload = base64.urlsafe_b64encode(b'{"a":' + b"[" * 5000 + b"]" * 5000 + b"}").rstrip(b"=").decode("ascii")
    deep_jwt = f"{_b64url_json({'alg': 'HS256', 'typ': 'JWT'})}.{deep_payload}.{_CANONICAL_FAKE_SIG}"
    oversized_jwt = f"{_b64url_json({'alg': 'HS256'})}.{_b64url_json({'pad': 'a' * 20000})}.{_CANONICAL_FAKE_SIG}"

    assert mcp_router._is_safe_compact_jws("a.b.c") is False

    decode_spy = MagicMock(side_effect=AssertionError("jwt.decode must not run on unsafe compact JWS"))
    monkeypatch.setattr(mcp_router.jwt, "decode", decode_spy)
    for dos_tok in (deep_jwt, oversized_jwt, "a.b.c", "not.a.valid.four.part"):
        res = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": dos_tok})
        assert res.status_code == 400
    decode_spy.assert_not_called()


def test_credential_version_revocation_dirty_data_and_fail_closed(monkeypatch):
    """Verifies rotation revocation, GDPR account deletion revocation, dirty None version coercion, and 503 Fail-Closed."""
    secret = get_session_secret()
    now_int = int(time.time())

    # 1. Authorize when credential_version == 1
    sb_v1 = _make_mock_supabase(users_rows=[{"credential_version": 1}])
    resp_init = _authorize_and_exchange(ALICE_UUID, mock_sb=sb_v1)
    assert resp_init.status_code == 200
    v1_refresh = resp_init.json()["refresh_token"]

    # 2. User rotates key (DB credential_version -> 2): old v1 refresh MUST be revoked (400)
    sb_v2 = _make_mock_supabase(users_rows=[{"credential_version": 2}])
    with patch("routers.mcp.get_supabase", return_value=sb_v2):
        resp_revoked = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": v1_refresh})
    assert resp_revoked.status_code == 400
    assert "revoked" in resp_revoked.json()["detail"].lower()

    # 3. Anomalous token_ver > db_ver (e.g. ver=3 when DB is 1) -> rejected (400)
    future_ver_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
            "ver": 3,
            "type": "mcp_refresh",
        },
        secret,
        algorithm="HS256",
    )
    with patch("routers.mcp.get_supabase", return_value=sb_v1):
        resp_anom = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": future_ver_refresh})
    assert resp_anom.status_code == 400
    assert "revoked" in resp_anom.json()["detail"].lower()

    # 4. GDPR deletion (users row absent -> []) -> refresh revoked (400)
    sb_deleted = _make_mock_supabase(users_rows=[])
    with patch("routers.mcp.get_supabase", return_value=sb_deleted):
        resp_gdpr = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": v1_refresh})
    assert resp_gdpr.status_code == 400
    assert "revoked" in resp_gdpr.json()["detail"].lower()

    # 5. Dirty DB data (credential_version = None) safely coerces to 1 on both authorize and refresh
    sb_dirty_none = _make_mock_supabase(users_rows=[{"credential_version": None}])
    resp_dirty_auth = _authorize_and_exchange(ALICE_UUID, mock_sb=sb_dirty_none)
    assert resp_dirty_auth.status_code == 200
    dirty_refresh = resp_dirty_auth.json()["refresh_token"]
    assert jwt.decode(dirty_refresh, secret, algorithms=["HS256"], issuer="tabiji-core")["ver"] == 1
    with patch("routers.mcp.get_supabase", return_value=sb_dirty_none):
        resp_dirty_ref = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": dirty_refresh})
    assert resp_dirty_ref.status_code == 200
    assert jwt.decode(resp_dirty_ref.json()["access_token"], secret, algorithms=["HS256"], issuer="tabiji-core")["ver"] == 1

    # 6. DB outage Fail-Closed -> 503 on BOTH refresh_token and authorization_code (never bypasses revocation)
    sb_err = _make_mock_supabase(raise_exc=RuntimeError("PostgREST timeout"))
    with patch("routers.mcp.get_supabase", return_value=sb_err):
        resp_ref_503 = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": v1_refresh})
    assert resp_ref_503.status_code == 503

    resp_auth_503 = _authorize_and_exchange(ALICE_UUID, mock_sb=sb_err)
    assert resp_auth_503.status_code == 503

    # 7. Production env with missing Supabase client -> Fail-Closed 503 on both grants
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("SESSION_SECRET_KEY", secret)
    with patch("routers.mcp.get_supabase", return_value=None):
        resp_prod_ref = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": v1_refresh})
        assert resp_prod_ref.status_code == 503
    resp_prod_auth = _authorize_and_exchange(ALICE_UUID, mock_sb=None)
    assert resp_prod_auth.status_code == 503


def test_refresh_grant_optional_client_id_binding_and_expired_jwt_tolerance():
    """Verifies optional client_id binding (body + Basic Auth), expired Connection Token JWT tolerance, and mismatch rejection."""
    secret = get_session_secret()
    now_int = int(time.time())
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])

    resp_init = _authorize_and_exchange(ALICE_UUID, mock_sb=mock_sb)
    assert resp_init.status_code == 200
    refresh_tok = resp_init.json()["refresh_token"]

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        # 1. Matching uppercase UUID in body -> 200
        res_uuid = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": refresh_tok, "client_id": ALICE_UUID.upper()},
        )
        assert res_uuid.status_code == 200

        # 2. Matching HTTP Basic Auth -> 200
        valid_basic = base64.b64encode(f"{ALICE_UUID}:ignored_secret".encode("ascii")).decode("ascii")
        res_basic = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic {valid_basic}"},
            data={"grant_type": "refresh_token", "refresh_token": refresh_tok},
        )
        assert res_basic.status_code == 200

        # 3. Matching EXPIRED Connection Token JWT in client_id (Day 35 scenario) -> 200
        expired_conn_jwt = jwt.encode(
            {
                "sub": ALICE_UUID,
                "iss": "tabiji-core",
                "iat": now_int - (35 * 86400),
                "exp": now_int - (5 * 86400),
                "ver": 2,
                "type": "device_session",
            },
            secret,
            algorithm="HS256",
        )
        res_exp_cid = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": refresh_tok, "client_id": expired_conn_jwt},
        )
        assert res_exp_cid.status_code == 200

        # 4. Mismatched UUID in body -> 400
        res_bad_body = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": refresh_tok, "client_id": MALLORY_UUID},
        )
        assert res_bad_body.status_code == 400
        assert "client_id mismatch" in res_bad_body.json()["detail"]

        # 5. Mismatched Basic Auth even when body client_id matches -> 400
        bad_basic = base64.b64encode(f"{MALLORY_UUID}:secret".encode("ascii")).decode("ascii")
        res_bad_basic = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic {bad_basic}"},
            data={"grant_type": "refresh_token", "refresh_token": refresh_tok, "client_id": ALICE_UUID},
        )
        assert res_bad_basic.status_code == 400
        assert "client_id mismatch" in res_bad_basic.json()["detail"]

        # 6. mcp_refresh passed as client_id -> 400
        res_rt_as_cid = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": refresh_tok, "client_id": refresh_tok},
        )
        assert res_rt_as_cid.status_code == 400

        # 7. Non-string client_id in JSON -> 400 (no 500 crash)
        res_non_str = client.post(
            "/api/oauth/token",
            json={"grant_type": "refresh_token", "refresh_token": refresh_tok, "client_id": ["bad"]},
        )
        assert res_non_str.status_code == 400
        assert res_non_str.json()["error"] == "invalid_client"
        assert res_non_str.headers.get("cache-control") == "no-store"


def test_adversarial_hardening_allowlist_rfc6749_errors_basic_auth_and_coercion(monkeypatch):
    """Covers allowlist token-type check, float/inf coercion, RFC 6749 error payloads, malformed Basic Auth, case normalization, and prod not_found."""
    secret = get_session_secret()
    now_int = int(time.time())
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])

    # 1. _coerce_credential_version resilience (no OverflowError on inf/nan or non-ASCII digits)
    assert mcp_router._coerce_credential_version(None) == 1
    assert mcp_router._coerce_credential_version(True) == 1
    assert mcp_router._coerce_credential_version(False) == 1
    assert mcp_router._coerce_credential_version(0) == 1
    assert mcp_router._coerce_credential_version(-7) == 1
    assert mcp_router._coerce_credential_version(float("inf")) == 1
    assert mcp_router._coerce_credential_version(float("-inf")) == 1
    assert mcp_router._coerce_credential_version(float("nan")) == 1
    assert mcp_router._coerce_credential_version(2.5) == 1
    assert mcp_router._coerce_credential_version(2.0) == 2
    assert mcp_router._coerce_credential_version(" 5 ") == 5
    assert mcp_router._coerce_credential_version("٢") == 1  # Arabic-Indic digit must not coerce
    assert mcp_router._coerce_credential_version("9" * 5000) == 1  # >4300-digit string must not raise ValueError

    # 2. Allowlist on Connection Token JWTs (missing type / unknown type rejected, device_session allowed)
    for bad_type_payload in (
        {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600},
        {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": None},
        {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "internal_admin"},
        {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "mcp_refresh"},
    ):
        tok = jwt.encode(bad_type_payload, secret, algorithm="HS256")
        assert mcp_router.extract_valid_user_id(tok) is None
        assert mcp_router._client_id_matches_user(tok, ALICE_UUID, secret) is False

    # 3. Missing `ver` or float `ver` on mcp_refresh -> 400 invalid_grant + no-store headers
    for bad_rt in (
        jwt.encode(
            {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "mcp_refresh"},
            secret,
            algorithm="HS256",
        ),
        jwt.encode(
            {"sub": ALICE_UUID, "iss": "tabiji-core", "iat": now_int, "exp": now_int + 3600, "type": "mcp_refresh", "ver": 1.5},
            secret,
            algorithm="HS256",
        ),
    ):
        with patch("routers.mcp.get_supabase", return_value=mock_sb):
            res = client.post("/api/oauth/token", data={"grant_type": "refresh_token", "refresh_token": bad_rt})
        assert res.status_code == 400
        assert res.json()["error"] == "invalid_grant"
        assert res.headers.get("cache-control") == "no-store"
        assert res.headers.get("pragma") == "no-cache"

    # 4. Malformed Authorization: Basic headers -> 400 invalid_client (never silently ignored)
    valid_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
            "ver": 2,
            "type": "mcp_refresh",
            "jti": "malformed_basic_test",
        },
        secret,
        algorithm="HS256",
    )
    no_colon_b64 = base64.b64encode(ALICE_UUID.encode("ascii")).decode("ascii")
    empty_user_b64 = base64.b64encode(b":secret_only").decode("ascii")
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        for bad_hdr in ("Basic !!!not-base64!!!", f"Basic {no_colon_b64}", f"Basic {empty_user_b64}", "Basic", "Basic   "):
            res = client.post(
                "/api/oauth/token",
                headers={"Authorization": bad_hdr},
                data={"grant_type": "refresh_token", "refresh_token": valid_refresh},
            )
            assert res.status_code == 400, f"Expected 400 for malformed header {bad_hdr!r}, got {res.status_code}"
            assert res.json()["error"] == "invalid_client"
            assert res.headers.get("cache-control") == "no-store"

    # 5. Uppercase UUID in authorize -> lowercase UUID in token + canonical lowercase sub + uppercase Content-Type
    verifier, challenge = _make_pkce_pair("upper_uuid_case_norm_verifier_01")
    cb = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp"
    resp_auth = client.get(
        "/api/oauth/authorize",
        params={
            "client_id": ALICE_UUID.upper(),
            "redirect_uri": cb,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        },
        follow_redirects=False,
    )
    assert resp_auth.status_code == 302
    code_upper = urllib.parse.parse_qs(urllib.parse.urlparse(resp_auth.headers["location"]).query)["code"][0]

    form_body = urllib.parse.urlencode(
        {
            "grant_type": "authorization_code",
            "code": code_upper,
            "redirect_uri": cb,
            "client_id": ALICE_UUID.lower(),
            "code_verifier": verifier,
        }
    )
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        resp_upper_ct = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "Application/X-WWW-Form-Urlencoded; charset=UTF-8"},
            content=form_body,
        )
    assert resp_upper_ct.status_code == 200
    tok_claims = jwt.decode(resp_upper_ct.json()["access_token"], secret, algorithms=["HS256"], issuer="tabiji-core")
    assert tok_claims["sub"] == ALICE_UUID.lower()

    # 6. Dual client_id mismatch on authorization_code (valid body + mismatched Basic Auth) -> 400 invalid_client
    verifier2, challenge2 = _make_pkce_pair("dual_cid_auth_code_verifier_02")
    resp_auth2 = client.get(
        "/api/oauth/authorize",
        params={"client_id": ALICE_UUID, "redirect_uri": cb, "code_challenge": challenge2},
        follow_redirects=False,
    )
    code_dual = urllib.parse.parse_qs(urllib.parse.urlparse(resp_auth2.headers["location"]).query)["code"][0]
    bad_basic = base64.b64encode(f"{MALLORY_UUID}:secret".encode("ascii")).decode("ascii")
    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        res_dual = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic {bad_basic}"},
            data={
                "grant_type": "authorization_code",
                "code": code_dual,
                "redirect_uri": cb,
                "client_id": ALICE_UUID,
                "code_verifier": verifier2,
            },
        )
    assert res_dual.status_code == 400
    assert res_dual.json()["error"] == "invalid_client"

    # 7. Non-string JSON fields & unsupported grant_type without `code` -> clean 400 (no 500)
    res_unsupported = client.post("/api/oauth/token", json={"grant_type": "client_credentials"})
    assert res_unsupported.status_code == 400
    assert res_unsupported.json()["error"] == "unsupported_grant_type"

    resp_auth3 = client.get(
        "/api/oauth/authorize",
        params={"client_id": ALICE_UUID, "redirect_uri": cb, "code_challenge": challenge2},
        follow_redirects=False,
    )
    code_nonstr = urllib.parse.parse_qs(urllib.parse.urlparse(resp_auth3.headers["location"]).query)["code"][0]
    res_bad_verifier_type = client.post(
        "/api/oauth/token",
        json={"grant_type": "authorization_code", "code": code_nonstr, "code_verifier": 12345},
    )
    assert res_bad_verifier_type.status_code == 400
    assert res_bad_verifier_type.json()["error"] == "invalid_request"

    # 8. Production authorization_code rejects GDPR-deleted / non-existent user (not_found -> 400 invalid_grant)
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("SESSION_SECRET_KEY", secret)
    sb_deleted = _make_mock_supabase(users_rows=[])
    resp_prod_not_found = _authorize_and_exchange(ALICE_UUID, mock_sb=sb_deleted)
    assert resp_prod_not_found.status_code == 400
    assert resp_prod_not_found.json()["error"] == "invalid_grant"
    assert resp_prod_not_found.headers.get("cache-control") == "no-store"


def test_oauth_token_hpp_json_bounds_basic_auth_and_cache_reset(monkeypatch):
    """Blocks HPP duplicate form params, oversized/deeply-nested/NaN JSON bodies, oversized Basic Auth, and verifies cache reset hook."""
    secret = get_session_secret()
    now_int = int(time.time())
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])
    cb = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp"

    valid_refresh = jwt.encode(
        {
            "sub": ALICE_UUID,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
            "ver": 2,
            "type": "mcp_refresh",
            "jti": "hpp_json_bounds_test_jti",
        },
        secret,
        algorithm="HS256",
    )

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        # 1. HPP duplicate client_id on refresh_token (MALLORY then ALICE) -> 400 invalid_request
        res_hpp_cid = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            content=f"grant_type=refresh_token&refresh_token={valid_refresh}&client_id={MALLORY_UUID}&client_id={ALICE_UUID}",
        )
        assert res_hpp_cid.status_code == 400
        assert res_hpp_cid.json()["error"] == "invalid_request"
        assert res_hpp_cid.headers.get("cache-control") == "no-store"

        # 2. HPP duplicate grant_type -> 400 invalid_request
        res_hpp_gt = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            content=f"grant_type=client_credentials&grant_type=refresh_token&refresh_token={valid_refresh}",
        )
        assert res_hpp_gt.status_code == 400
        assert res_hpp_gt.json()["error"] == "invalid_request"

        # 3. HPP duplicate client_id on authorization_code -> 400 invalid_request
        verifier, challenge = _make_pkce_pair("hpp_auth_code_verifier_01")
        ra = client.get(
            "/api/oauth/authorize",
            params={"client_id": ALICE_UUID, "redirect_uri": cb, "code_challenge": challenge},
            follow_redirects=False,
        )
        assert ra.status_code == 302
        auth_code = urllib.parse.parse_qs(urllib.parse.urlparse(ra.headers["location"]).query)["code"][0]
        res_hpp_auth = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            content=(
                f"grant_type=authorization_code&code={auth_code}&redirect_uri={urllib.parse.quote(cb, safe='')}"
                f"&code_verifier={verifier}&client_id={MALLORY_UUID}&client_id={ALICE_UUID}"
            ),
        )
        assert res_hpp_auth.status_code == 400
        assert res_hpp_auth.json()["error"] == "invalid_request"

        # 4. Excessive form fields (>64) -> 400 invalid_request
        many_fields = "&".join(f"f{i}=1" for i in range(80))
        res_many = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            content=f"grant_type=refresh_token&refresh_token={valid_refresh}&{many_fields}",
        )
        assert res_many.status_code == 400
        assert res_many.json()["error"] == "invalid_request"

        # 5. Oversized JSON body (>64KB) -> 400 invalid_request (previously bypassed body bound)
        res_big_json = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/json"},
            content=json.dumps({"grant_type": "refresh_token", "refresh_token": valid_refresh, "pad": "x" * 70000}),
        )
        assert res_big_json.status_code == 400
        assert res_big_json.json()["error"] == "invalid_request"
        assert res_big_json.headers.get("cache-control") == "no-store"

        # 6. Non-RFC-8259 JSON NaN constant -> 400 invalid_request
        res_nan = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/json"},
            content='{"grant_type": "refresh_token", "refresh_token": NaN}',
        )
        assert res_nan.status_code == 400
        assert res_nan.json()["error"] == "invalid_request"

        # 7. Oversized Authorization: Basic header (>32KB) -> 400 invalid_client
        oversized_basic = base64.b64encode((f"{ALICE_UUID}:" + "s" * 30000).encode("ascii")).decode("ascii")
        res_big_basic = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic {oversized_basic}"},
            data={"grant_type": "refresh_token", "refresh_token": valid_refresh},
        )
        assert res_big_basic.status_code == 400
        assert res_big_basic.json()["error"] == "invalid_client"

        # 8. RFC 6749 §2.3.1 '+'-encoded whitespace in Basic Auth client_id -> accepted (200)
        plus_padded_basic = base64.b64encode(f"+{ALICE_UUID}+:secret".encode("ascii")).decode("ascii")
        res_plus_basic = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic {plus_padded_basic}"},
            data={"grant_type": "refresh_token", "refresh_token": valid_refresh},
        )
        assert res_plus_basic.status_code == 200

    # 9. Deeply nested JSON body (500 levels) MUST fast-fail BEFORE json.loads()
    loads_spy = MagicMock(side_effect=AssertionError("json.loads must not run on deeply nested JSON body"))
    with patch.object(mcp_router.json, "loads", loads_spy):
        res_deep_body = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/json"},
            content='{"a":' + "[" * 500 + "]" * 500 + "}",
        )
    loads_spy.assert_not_called()
    assert res_deep_body.status_code == 400
    assert res_deep_body.json()["error"] == "invalid_request"

    # 10. Module singleton reset hook clears both OAUTH_CODES & CONSUMED_OAUTH_CODES (memory.md Invariant #5)
    OAUTH_CODES["synthetic_code"] = {"expires_at": time.time() + 60}
    CONSUMED_OAUTH_CODES["synthetic_consumed"] = time.time() + 60
    mcp_router.__reset_mcp_oauth_caches_for_testing()
    assert len(OAUTH_CODES) == 0
    assert len(CONSUMED_OAUTH_CODES) == 0

    # 11. Synthetic test UUIDs never collide with production MAIN_USER_SHA256 (AD-254 / FP-180)
    main_user_sha256 = "1b9110f155d92fc3cee7dba9833489dd1e29c5ee57b54fafb7d7ed6b5e100d2d"
    for uid in (ALICE_UUID, MALLORY_UUID):
        assert hashlib.sha256(uid.lower().encode("utf-8")).hexdigest() != main_user_sha256


_B64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"


def _mutate_hs256_sig_trailing_bits(token_or_code: str, xor_mask: int) -> str:
    """Flip the 2 unused trailing bits (xor_mask in 1..3) of a 43-char base64url HS256 signature."""
    assert xor_mask in (1, 2, 3)
    prefix = "tbj_code_" if token_or_code.startswith("tbj_code_") else ""
    raw_jws = token_or_code[len(prefix):]
    hdr, payload, sig = raw_jws.split(".", 2)
    assert len(sig) == 43
    idx = _B64URL_ALPHABET.index(sig[-1])
    mutated_last = _B64URL_ALPHABET[idx ^ xor_mask]
    return f"{prefix}{hdr}.{payload}.{sig[:-1]}{mutated_last}"


def _canonical_tbj_replay_key(auth_code: str) -> str:
    hdr, payload, _ = auth_code[len("tbj_code_"):].split(".", 2)
    return f"tbj_jws:{hashlib.sha256(f'{hdr}.{payload}'.encode('utf-8')).hexdigest()}"


def _issue_auth_code(
    user_id: str = ALICE_UUID,
    redirect_uri: str = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp",
    verifier_seed: str = "malleability_seed",
) -> tuple[str, str, str]:
    verifier, challenge = _make_pkce_pair(f"{verifier_seed}_{time.time_ns()}")
    resp = client.get(
        "/api/oauth/authorize",
        params={
            "client_id": user_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "state": "state_sentinel_authcode",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        },
        follow_redirects=False,
    )
    assert resp.status_code == 302
    code = urllib.parse.parse_qs(urllib.parse.urlparse(resp.headers["location"]).query)["code"][0]
    return code, verifier, redirect_uri


def test_hs256_jws_signature_malleability_replay_blocked_in_both_orderings():
    """
    [Security Sentinel Confirmed Fix 1 + Mantis Block G]
    Blocks HS256 base64url trailing-bit signature malleability (4x single-instance replay)
    in BOTH orderings (original -> mutated AND mutated -> original), across both stateful
    OAUTH_CODES and stateless fallback paths, and enforces max(now+300, exp) replay retention.
    """
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])
    secret = get_session_secret()

    # --- Ordering 1: original -> mutated (stateful OAUTH_CODES path) ---
    auth_code, verifier, cb = _issue_auth_code(verifier_seed="orig_to_mut_stateful")
    raw_jws = auth_code[len("tbj_code_"):]
    assert mcp_router._is_safe_compact_jws(raw_jws) is True

    # Confirm all 3 bit-flipped variants decode to identical 32-byte digest yet fail canonical JWS check
    orig_sig = raw_jws.rsplit(".", 1)[1]
    orig_sig_bytes = base64.urlsafe_b64decode(orig_sig + "=")
    mutated_variants = [_mutate_hs256_sig_trailing_bits(auth_code, m) for m in (1, 2, 3)]
    for mv in mutated_variants:
        assert mv != auth_code
        mv_sig = mv[len("tbj_code_"):].rsplit(".", 1)[1]
        assert base64.urlsafe_b64decode(mv_sig + "=") == orig_sig_bytes
        assert mcp_router._is_safe_compact_jws(mv[len("tbj_code_"):]) is False

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        res_orig = client.post(
            "/api/oauth/token",
            data={
                "grant_type": "authorization_code",
                "code": auth_code,
                "redirect_uri": cb,
                "client_id": ALICE_UUID,
                "code_verifier": verifier,
            },
        )
        assert res_orig.status_code == 200

        # Canonical replay key stored (not raw code)
        expected_key = _canonical_tbj_replay_key(auth_code)
        assert expected_key in CONSUMED_OAUTH_CODES
        assert auth_code not in CONSUMED_OAUTH_CODES

        # Exact replay and all 3 malleable trailing-bit variants MUST fail with 400 invalid_grant
        for replay_cand in (auth_code, *mutated_variants):
            res_rep = client.post(
                "/api/oauth/token",
                data={
                    "grant_type": "authorization_code",
                    "code": replay_cand,
                    "redirect_uri": cb,
                    "client_id": ALICE_UUID,
                    "code_verifier": verifier,
                },
            )
            assert res_rep.status_code == 400
            assert res_rep.json()["error"] == "invalid_grant"
            assert res_rep.headers.get("cache-control") == "no-store"

    # --- Ordering 1b: original -> mutated (stateless fallback path + max(now+300, exp) retention) ---
    now = time.time()
    long_exp = int(now) + 600
    verifier_sl, challenge_sl = _make_pkce_pair(f"stateless_long_exp_{time.time_ns()}")
    long_jwt = jwt.encode(
        {
            "cid": ALICE_UUID,
            "uid": ALICE_UUID,
            "ruri": cb,
            "cc": challenge_sl,
            "jti": "long_exp_jti_001",
            "iat": int(now),
            "exp": long_exp,
            "iss": "tabiji-oauth-code",
        },
        secret,
        algorithm="HS256",
    )
    long_code = f"tbj_code_{long_jwt}"
    OAUTH_CODES.clear()

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        res_sl_ok = client.post(
            "/api/oauth/token",
            data={
                "grant_type": "authorization_code",
                "code": long_code,
                "redirect_uri": cb,
                "client_id": ALICE_UUID,
                "code_verifier": verifier_sl,
            },
        )
        assert res_sl_ok.status_code == 200

        long_key = _canonical_tbj_replay_key(long_code)
        assert long_key in CONSUMED_OAUTH_CODES
        # Must retain at least until JWT exp (600s), not truncated to now + 300
        assert CONSUMED_OAUTH_CODES[long_key] >= float(long_exp)

        for m in (1, 2, 3):
            res_sl_mut = client.post(
                "/api/oauth/token",
                data={
                    "grant_type": "authorization_code",
                    "code": _mutate_hs256_sig_trailing_bits(long_code, m),
                    "redirect_uri": cb,
                    "client_id": ALICE_UUID,
                    "code_verifier": verifier_sl,
                },
            )
            assert res_sl_mut.status_code == 400
            assert res_sl_mut.json()["error"] == "invalid_grant"

    # --- Ordering 2: mutated -> original (non-canonical variant attempted FIRST) ---
    auth_code_m2o, verifier_m2o, cb_m2o = _issue_auth_code(verifier_seed="mut_to_orig")
    assert auth_code_m2o in OAUTH_CODES

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        # All 3 mutated variants sent FIRST MUST be rejected with 400 invalid_grant (zero redemptions)
        for m in (1, 2, 3):
            res_mut_first = client.post(
                "/api/oauth/token",
                data={
                    "grant_type": "authorization_code",
                    "code": _mutate_hs256_sig_trailing_bits(auth_code_m2o, m),
                    "redirect_uri": cb_m2o,
                    "client_id": ALICE_UUID,
                    "code_verifier": verifier_m2o,
                },
            )
            assert res_mut_first.status_code == 400
            assert res_mut_first.json()["error"] == "invalid_grant"

        # Defense-in-depth: even if replay_key is already in CONSUMED_OAUTH_CODES while original
        # remains in OAUTH_CODES, original MUST still be rejected with 400 invalid_grant and popped
        m2o_key = _canonical_tbj_replay_key(auth_code_m2o)
        CONSUMED_OAUTH_CODES[m2o_key] = time.time() + 300
        res_orig_blocked = client.post(
            "/api/oauth/token",
            data={
                "grant_type": "authorization_code",
                "code": auth_code_m2o,
                "redirect_uri": cb_m2o,
                "client_id": ALICE_UUID,
                "code_verifier": verifier_m2o,
            },
        )
        assert res_orig_blocked.status_code == 400
        assert res_orig_blocked.json()["error"] == "invalid_grant"
        assert auth_code_m2o not in OAUTH_CODES

        # Stateless mutated-first MUST reject BEFORE jwt.decode is ever invoked
        auth_code_sl_mut, verifier_sl_mut, cb_sl_mut = _issue_auth_code(verifier_seed="stateless_mut_first")
        OAUTH_CODES.clear()
        decode_spy = MagicMock(side_effect=AssertionError("jwt.decode must not run on non-canonical HS256 sig"))
        with patch.object(mcp_router.jwt, "decode", decode_spy):
            for m in (1, 2, 3):
                res_sl_mut_first = client.post(
                    "/api/oauth/token",
                    data={
                        "grant_type": "authorization_code",
                        "code": _mutate_hs256_sig_trailing_bits(auth_code_sl_mut, m),
                        "redirect_uri": cb_sl_mut,
                        "client_id": ALICE_UUID,
                        "code_verifier": verifier_sl_mut,
                    },
                )
                assert res_sl_mut_first.status_code == 400
                assert res_sl_mut_first.json()["error"] == "invalid_grant"
        decode_spy.assert_not_called()

        # Non-canonical HS256 signature on refresh_token is also rejected before jwt.decode
        valid_rt = jwt.encode(
            {
                "sub": ALICE_UUID,
                "iss": "tabiji-core",
                "iat": int(now),
                "exp": int(now) + MCP_REFRESH_TOKEN_TTL_SECONDS,
                "ver": 2,
                "type": "mcp_refresh",
                "jti": "rt_malleability_check",
            },
            secret,
            algorithm="HS256",
        )
        mutated_rt = _mutate_hs256_sig_trailing_bits(valid_rt, 1)
        assert mcp_router._is_safe_compact_jws(mutated_rt) is False
        res_mut_rt = client.post(
            "/api/oauth/token",
            data={"grant_type": "refresh_token", "refresh_token": mutated_rt},
        )
        assert res_mut_rt.status_code == 400
        assert res_mut_rt.json()["error"] == "invalid_grant"


def test_oauth_explicit_empty_redirect_uri_and_client_id_rejected_with_benign_control():
    """
    [Security Sentinel Confirmed Fix 2 + Mantis Block G Benign Control]
    1. Explicit redirect_uri="" / "   " (JSON and form-urlencoded) MUST fail with 400 invalid_grant.
    2. Explicit client_id="" / "   " without Basic Auth MUST fail with 400 invalid_client (both grants).
    3. Benign Control (Chesterton's Fence): valid canonical tbj_code_ exchange, legitimate omitted
       client_id (None) with valid PKCE, legitimate omitted redirect_uri (None), and empty body
       client_id="" paired with valid Basic Auth MUST all succeed (200).
    """
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])
    secret = get_session_secret()

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        # 1a. Explicit JSON redirect_uri="" -> 400 invalid_grant
        code1, ver1, _ = _issue_auth_code(verifier_seed="empty_ruri_json")
        res_empty_ruri_json = client.post(
            "/api/oauth/token",
            json={
                "grant_type": "authorization_code",
                "code": code1,
                "redirect_uri": "",
                "client_id": ALICE_UUID,
                "code_verifier": ver1,
            },
        )
        assert res_empty_ruri_json.status_code == 400
        assert res_empty_ruri_json.json()["error"] == "invalid_grant"
        assert "redirect_uri mismatch" in res_empty_ruri_json.json()["detail"]
        assert res_empty_ruri_json.headers.get("cache-control") == "no-store"

        # 1b. Explicit form-urlencoded redirect_uri= -> 400 invalid_grant
        code2, ver2, _ = _issue_auth_code(verifier_seed="empty_ruri_form")
        res_empty_ruri_form = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            content=f"grant_type=authorization_code&code={code2}&redirect_uri=&client_id={ALICE_UUID}&code_verifier={ver2}",
        )
        assert res_empty_ruri_form.status_code == 400
        assert res_empty_ruri_form.json()["error"] == "invalid_grant"
        assert "redirect_uri mismatch" in res_empty_ruri_form.json()["detail"]

        # 2a. Explicit whitespace JSON client_id="   " without Basic Auth -> 400 invalid_client
        code3, ver3, cb3 = _issue_auth_code(verifier_seed="ws_cid_json")
        res_ws_cid_json = client.post(
            "/api/oauth/token",
            json={
                "grant_type": "authorization_code",
                "code": code3,
                "redirect_uri": cb3,
                "client_id": "   ",
                "code_verifier": ver3,
            },
        )
        assert res_ws_cid_json.status_code == 400
        assert res_ws_cid_json.json()["error"] == "invalid_client"
        assert "client_id mismatch" in res_ws_cid_json.json()["detail"]
        assert res_ws_cid_json.headers.get("cache-control") == "no-store"

        # 2b. Explicit empty JSON client_id="" without Basic Auth -> 400 invalid_client
        code4, ver4, cb4 = _issue_auth_code(verifier_seed="empty_cid_json")
        res_empty_cid_json = client.post(
            "/api/oauth/token",
            json={
                "grant_type": "authorization_code",
                "code": code4,
                "redirect_uri": cb4,
                "client_id": "",
                "code_verifier": ver4,
            },
        )
        assert res_empty_cid_json.status_code == 400
        assert res_empty_cid_json.json()["error"] == "invalid_client"

        # 2c. Explicit form-urlencoded client_id=%20%20 without Basic Auth -> 400 invalid_client
        code5, ver5, cb5 = _issue_auth_code(verifier_seed="ws_cid_form")
        res_ws_cid_form = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            content=(
                f"grant_type=authorization_code&code={code5}"
                f"&redirect_uri={urllib.parse.quote(cb5, safe='')}&client_id=%20%20&code_verifier={ver5}"
            ),
        )
        assert res_ws_cid_form.status_code == 400
        assert res_ws_cid_form.json()["error"] == "invalid_client"

        # 2d. Explicit whitespace client_id on refresh_token without Basic Auth -> 400 invalid_client
        now_int = int(time.time())
        valid_rt = jwt.encode(
            {
                "sub": ALICE_UUID,
                "iss": "tabiji-core",
                "iat": now_int,
                "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
                "ver": 2,
                "type": "mcp_refresh",
                "jti": "empty_cid_rt_test",
            },
            secret,
            algorithm="HS256",
        )
        res_rt_ws_cid = client.post(
            "/api/oauth/token",
            json={"grant_type": "refresh_token", "refresh_token": valid_rt, "client_id": "   "},
        )
        assert res_rt_ws_cid.status_code == 400
        assert res_rt_ws_cid.json()["error"] == "invalid_client"

        # 3a. [Benign Control] Valid canonical tbj_code_ exchange succeeds (200)
        code_ok, ver_ok, cb_ok = _issue_auth_code(verifier_seed="benign_canonical_ok")
        res_ok = client.post(
            "/api/oauth/token",
            data={
                "grant_type": "authorization_code",
                "code": code_ok,
                "redirect_uri": cb_ok,
                "client_id": ALICE_UUID,
                "code_verifier": ver_ok,
            },
        )
        assert res_ok.status_code == 200
        assert res_ok.json()["token_type"] == "Bearer"
        assert res_ok.json()["access_token"] != res_ok.json()["refresh_token"]

        # 3b. [Benign Control / Chesterton's Fence] Legitimate omitted client_id (None) with valid PKCE succeeds (200)
        code_omit_cid, ver_omit_cid, cb_omit_cid = _issue_auth_code(verifier_seed="benign_omit_cid")
        res_omit_cid = client.post(
            "/api/oauth/token",
            json={
                "grant_type": "authorization_code",
                "code": code_omit_cid,
                "redirect_uri": cb_omit_cid,
                "code_verifier": ver_omit_cid,
            },
        )
        assert res_omit_cid.status_code == 200
        claims_omit = jwt.decode(
            res_omit_cid.json()["access_token"], secret, algorithms=["HS256"], issuer="tabiji-core"
        )
        assert claims_omit["sub"] == ALICE_UUID

        # 3c. [Benign Control / Chesterton's Fence] Empty body client_id="" with valid Basic Auth succeeds (200)
        code_basic_empty, ver_basic_empty, cb_basic_empty = _issue_auth_code(verifier_seed="benign_basic_empty_cid")
        valid_basic = base64.b64encode(f"{ALICE_UUID}:secret".encode("ascii")).decode("ascii")
        res_basic_empty = client.post(
            "/api/oauth/token",
            headers={
                "Authorization": f"Basic {valid_basic}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            content=(
                f"grant_type=authorization_code&code={code_basic_empty}"
                f"&redirect_uri={urllib.parse.quote(cb_basic_empty, safe='')}&client_id=&code_verifier={ver_basic_empty}"
            ),
        )
        assert res_basic_empty.status_code == 200

        # 3d. Empty body client_id="" with MISMATCHED Basic Auth MUST still fail (400 invalid_client)
        code_basic_bad, ver_basic_bad, cb_basic_bad = _issue_auth_code(verifier_seed="bad_basic_empty_cid")
        bad_basic = base64.b64encode(f"{MALLORY_UUID}:secret".encode("ascii")).decode("ascii")
        res_basic_bad = client.post(
            "/api/oauth/token",
            headers={
                "Authorization": f"Basic {bad_basic}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            content=(
                f"grant_type=authorization_code&code={code_basic_bad}"
                f"&redirect_uri={urllib.parse.quote(cb_basic_bad, safe='')}&client_id=&code_verifier={ver_basic_bad}"
            ),
        )
        assert res_basic_bad.status_code == 400
        assert res_basic_bad.json()["error"] == "invalid_client"


def test_oauth_json_hpp_basic_header_smuggling_and_canonical_jws_all_segments():
    """
    [Adversarial Review Remediation + Mantis Block G]
    1. JSON duplicate-key parameter pollution (client_id / redirect_uri / grant_type) rejected with 400 invalid_request.
    2. _is_safe_compact_jws rejects non-canonical RFC 4648 §3.5 base64url trailing bits on ALL 3 segments
       (header, payload, and signature) before jwt.decode.
    3. Authorization header smuggling (Basic<TAB>..., duplicate Authorization headers with Basic) rejected with
       400 invalid_client (never silently ignored).
    4. Full mutated -> original -> mutated -> original sequence enforces at-most-once redemption without DoS on valid code.
    5. Benign controls verify valid single-key JSON and single standard Basic Auth still succeed (200).
    """
    mock_sb = _make_mock_supabase(users_rows=[{"credential_version": 2}])
    good_basic = base64.b64encode(f"{ALICE_UUID}:secret".encode("ascii")).decode("ascii")
    bad_basic = base64.b64encode(f"{MALLORY_UUID}:secret".encode("ascii")).decode("ascii")

    with patch("routers.mcp.get_supabase", return_value=mock_sb):
        # 1. JSON duplicate-key HPP (client_id & redirect_uri) -> 400 invalid_request
        code_hpp, ver_hpp, cb_hpp = _issue_auth_code(verifier_seed="json_hpp_dup")
        dup_json = (
            '{"grant_type":"authorization_code","code":"' + code_hpp +
            '","redirect_uri":"https://evil.example/cb","redirect_uri":"' + cb_hpp +
            '","client_id":"' + MALLORY_UUID + '","client_id":"' + ALICE_UUID +
            '","code_verifier":"' + ver_hpp + '"}'
        )
        res_dup_json = client.post(
            "/api/oauth/token",
            headers={"Content-Type": "application/json"},
            content=dup_json,
        )
        assert res_dup_json.status_code == 400
        assert res_dup_json.json()["error"] == "invalid_request"
        assert res_dup_json.headers.get("cache-control") == "no-store"

        # 2. _is_safe_compact_jws rejects non-canonical header AND payload trailing bits (not just signature)
        h_canon = base64.urlsafe_b64encode(b'{"alg": "HS256"}').decode("ascii").rstrip("=")  # 22 chars (mod4=2)
        p_canon = base64.urlsafe_b64encode(b'{"sub":"a"}').decode("ascii").rstrip("=")       # 15 chars (mod4=3)
        s_canon = base64.urlsafe_b64encode(b"x" * 32).decode("ascii").rstrip("=")            # 43 chars (mod4=3)
        assert mcp_router._is_safe_compact_jws(f"{h_canon}.{p_canon}.{s_canon}") is True

        h_mut = h_canon[:-1] + _B64URL_ALPHABET[_B64URL_ALPHABET.index(h_canon[-1]) ^ 1]
        p_mut = p_canon[:-1] + _B64URL_ALPHABET[_B64URL_ALPHABET.index(p_canon[-1]) ^ 1]
        s_mut = s_canon[:-1] + _B64URL_ALPHABET[_B64URL_ALPHABET.index(s_canon[-1]) ^ 1]
        assert mcp_router._is_safe_compact_jws(f"{h_mut}.{p_canon}.{s_canon}") is False
        assert mcp_router._is_safe_compact_jws(f"{h_canon}.{p_mut}.{s_canon}") is False
        assert mcp_router._is_safe_compact_jws(f"{h_canon}.{p_canon}.{s_mut}") is False

        # 3a. Authorization: Basic<TAB><MALLORY> MUST be rejected with 400 invalid_client (not silently ignored)
        code_tab, ver_tab, cb_tab = _issue_auth_code(verifier_seed="basic_tab_smuggle")
        res_tab = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic\t{bad_basic}"},
            data={
                "grant_type": "authorization_code",
                "code": code_tab,
                "redirect_uri": cb_tab,
                "code_verifier": ver_tab,
            },
        )
        assert res_tab.status_code == 400
        assert res_tab.json()["error"] == "invalid_client"

        # 3b. Duplicate Authorization headers (Bearer + Basic MALLORY) -> 400 invalid_client
        code_dup_hdr1, ver_dup_hdr1, cb_dup_hdr1 = _issue_auth_code(verifier_seed="dup_auth_hdr_bearer_basic")
        res_dup_hdr1 = client.post(
            "/api/oauth/token",
            headers=[("Authorization", "Bearer ignore"), ("Authorization", f"Basic {bad_basic}")],
            data={
                "grant_type": "authorization_code",
                "code": code_dup_hdr1,
                "redirect_uri": cb_dup_hdr1,
                "code_verifier": ver_dup_hdr1,
            },
        )
        assert res_dup_hdr1.status_code == 400
        assert res_dup_hdr1.json()["error"] == "invalid_client"

        # 3c. Duplicate Authorization headers (Basic ALICE + Basic MALLORY) -> 400 invalid_client
        code_dup_hdr2, ver_dup_hdr2, cb_dup_hdr2 = _issue_auth_code(verifier_seed="dup_auth_hdr_two_basic")
        res_dup_hdr2 = client.post(
            "/api/oauth/token",
            headers=[("Authorization", f"Basic {good_basic}"), ("Authorization", f"Basic {bad_basic}")],
            data={
                "grant_type": "authorization_code",
                "code": code_dup_hdr2,
                "redirect_uri": cb_dup_hdr2,
                "code_verifier": ver_dup_hdr2,
            },
        )
        assert res_dup_hdr2.status_code == 400
        assert res_dup_hdr2.json()["error"] == "invalid_client"

        # 3d. Plain-dict request.headers compatibility in _parse_basic_auth_client_id
        assert mcp_router._parse_basic_auth_client_id(SimpleNamespace(headers={"authorization": f"Basic {good_basic}"})) == (True, ALICE_UUID)
        assert mcp_router._parse_basic_auth_client_id(SimpleNamespace(headers={"authorization": f"Basic\t{good_basic}"})) == (True, None)
        assert mcp_router._parse_basic_auth_client_id(SimpleNamespace(headers={"authorization": "Bearer some_token"})) == (False, None)

        # 4. Full mutated -> original -> mutated -> original enforces at-most-once redemption (400, 200, 400, 400)
        code_seq, ver_seq, cb_seq = _issue_auth_code(verifier_seed="mut_orig_mut_orig_seq")
        mut_seq = _mutate_hs256_sig_trailing_bits(code_seq, 2)
        res_seq_1 = client.post(
            "/api/oauth/token",
            data={"grant_type": "authorization_code", "code": mut_seq, "redirect_uri": cb_seq, "client_id": ALICE_UUID, "code_verifier": ver_seq},
        )
        res_seq_2 = client.post(
            "/api/oauth/token",
            data={"grant_type": "authorization_code", "code": code_seq, "redirect_uri": cb_seq, "client_id": ALICE_UUID, "code_verifier": ver_seq},
        )
        res_seq_3 = client.post(
            "/api/oauth/token",
            data={"grant_type": "authorization_code", "code": mut_seq, "redirect_uri": cb_seq, "client_id": ALICE_UUID, "code_verifier": ver_seq},
        )
        res_seq_4 = client.post(
            "/api/oauth/token",
            data={"grant_type": "authorization_code", "code": code_seq, "redirect_uri": cb_seq, "client_id": ALICE_UUID, "code_verifier": ver_seq},
        )
        assert (res_seq_1.status_code, res_seq_2.status_code, res_seq_3.status_code, res_seq_4.status_code) == (400, 200, 400, 400)

        # 5. [Benign Control] Single-key JSON and single standard Basic Auth still succeed (200)
        code_ok_json, ver_ok_json, cb_ok_json = _issue_auth_code(verifier_seed="benign_single_json_basic")
        res_ok = client.post(
            "/api/oauth/token",
            headers={"Authorization": f"Basic {good_basic}"},
            json={
                "grant_type": "authorization_code",
                "code": code_ok_json,
                "redirect_uri": cb_ok_json,
                "code_verifier": ver_ok_json,
            },
        )
        assert res_ok.status_code == 200


def test_oauth_token_rate_limit_and_basic_mixed_whitespace_hardening():
    """Step 0 (3.3): /api/oauth/token enforces 60/minute trusted-IP limit with no-store + Retry-After, and rejects Basic + tab."""
    good_basic = base64.b64encode(f"{ALICE_UUID}:secret".encode("ascii")).decode("ascii")

    # 1. Mixed whitespace after 'Basic ' (e.g. Basic \t<b64> or double space) -> 400 invalid_client, returns 2-tuple (True, None)
    assert mcp_router._parse_basic_auth_client_id(
        SimpleNamespace(headers={"authorization": f"Basic \t{good_basic}"})
    ) == (True, None)
    assert mcp_router._parse_basic_auth_client_id(
        SimpleNamespace(headers={"authorization": f"Basic  {good_basic}"})
    ) == (True, None)

    res_tab = client.post(
        "/api/oauth/token",
        headers={
            "Authorization": f"Basic \t{good_basic}",
            "X-Forwarded-For": "198.51.100.71",
        },
        json={"grant_type": "refresh_token", "refresh_token": "not_a_token"},
    )
    assert res_tab.status_code == 400
    assert res_tab.json()["error"] == "invalid_client"

    # 2. Trusted public IP rate limit: 60 requests allowed within 1 minute, 61st returns 429 + Cache-Control: no-store + Retry-After
    burst_ip = "198.51.100.72"
    for i in range(60):
        res = client.post(
            "/api/oauth/token",
            headers={"X-Forwarded-For": burst_ip},
            json={"grant_type": "unsupported_grant"},
        )
        assert res.status_code == 400, f"Request #{i + 1} unexpectedly returned {res.status_code}"

    res_61 = client.post(
        "/api/oauth/token",
        headers={"X-Forwarded-For": burst_ip},
        json={"grant_type": "unsupported_grant"},
    )
    assert res_61.status_code == 429
    assert "no-store" in res_61.headers.get("cache-control", "").lower()
    retry_after = res_61.headers.get("retry-after", "")
    assert retry_after.isdigit() and int(retry_after) >= 1

    # 3. [Benign Control] Distinct trusted IP is not affected by burst_ip's bucket
    res_other_ip = client.post(
        "/api/oauth/token",
        headers={"X-Forwarded-For": "198.51.100.73"},
        json={"grant_type": "unsupported_grant"},
    )
    assert res_other_ip.status_code == 400

