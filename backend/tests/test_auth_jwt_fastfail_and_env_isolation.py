# -*- coding: utf-8 -*-
"""
Regression & Edge-Case Tests for:
1. `utils.deps.get_verified_user` non-3-segment & malformed JWT fast-fail
   (prevents unnecessary Supabase Auth 403 `bad_jwt` round-trips).
2. `backend/tests/conftest.py` global isolation of `backend/.env`
   Supabase and Cloudflare Search Proxy URLs / secrets.
"""

import base64
import json
import os
import time
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import jwt
import pytest
from dotenv import load_dotenv
from fastapi import HTTPException

from services import web_search_engine
from utils import deps


def _b64url_json(obj: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(obj).encode("utf-8")).rstrip(b"=").decode("ascii")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad_token",
    [
        "",
        "tbj_rec_12345678_1234567890abcdef1234567890abcdef",
        "invalid_garbage_token",
        "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        "AIzaSy" + "A" * 34,
        "only.two",
        "one.two.three.four",
        "..",
        ".mid.sig",
        "hdr..sig",
        "hdr.mid.",
        pytest.param(
            f"{_b64url_json({'alg': 'none', 'typ': 'JWT'})}.{_b64url_json({'sub': 'x'})}.",
            id="alg_none_empty_sig",
        ),
        pytest.param("hdr\t1.payload.sig", id="embedded_tab"),
        pytest.param("hdr.payload\r\n.sig", id="embedded_crlf"),
        pytest.param("." * 50000, id="dot_flood_50k"),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1'})}.中文簽章",
            id="unicode_signature",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1'})}.\ud800",
            id="surrogate_signature",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}===.{_b64url_json({'sub': '1'})}.sig",
            id="padded_base64url_header",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1'})}.a+b/c",
            id="std_base64_chars_in_sig",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1', 'pad': 'a' * 20000})}.sig",
            id="oversized_jwt_over_16kb",
        ),
        pytest.param(
            f" {_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1'})}.sig",
            id="double_space_after_bearer",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1'})}.sig trailing_garbage",
            id="trailing_garbage_token",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256'})}.{_b64url_json({'sub': '1'})}.sig\r\n",
            id="trailing_crlf",
        ),
    ],
)
async def test_get_verified_user_fast_fails_non_jwt_shape_before_decode_and_supabase(
    bad_token: str,
    monkeypatch: pytest.MonkeyPatch,
):
    mock_sb = MagicMock()
    mock_request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))
    decode_spy = MagicMock(side_effect=AssertionError("jwt.decode must not run on non-3-segment tokens"))
    monkeypatch.setattr(deps.jwt, "decode", decode_spy)

    with pytest.raises(HTTPException) as exc_info:
        await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {bad_token}")

    assert exc_info.value.status_code == 401
    decode_spy.assert_not_called()
    mock_sb.auth.get_user.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bogus_three_part",
    [
        "foo.bar.baz",
        "1.2.3",
        "not_b64!.still_not!.sig",
        pytest.param(
            f"{_b64url_json({'alg': 'none', 'typ': 'JWT'})}.{_b64url_json({'sub': '1'})}.fakesig",
            id="alg_none_nonempty_sig",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'NONE', 'typ': 'JWT'})}.{_b64url_json({'sub': '1'})}.fakesig",
            id="alg_upper_none_nonempty_sig",
        ),
        pytest.param(
            f"{_b64url_json({'typ': 'JWT'})}.{_b64url_json({'sub': '1'})}.fakesig",
            id="missing_alg_nonempty_sig",
        ),
        pytest.param(
            f"{_b64url_json({'alg': '   '})}.{_b64url_json({'sub': '1'})}.fakesig",
            id="blank_alg_nonempty_sig",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 123})}.{_b64url_json({'sub': '1'})}.fakesig",
            id="non_string_alg_nonempty_sig",
        ),
        pytest.param(
            f"{_b64url_json({'alg': 'RS256', 'typ': 'JWT'})}."
            + base64.urlsafe_b64encode(b'{"a":' + b"[" * 5000 + b"]" * 5000 + b"}").rstrip(b"=").decode("ascii")
            + ".sig",
            id="deeply_nested_json_recursion_guard",
        ),
    ],
)
async def test_get_verified_user_fast_fails_undecodable_three_segment_tokens_without_supabase(
    bogus_three_part: str,
):
    mock_sb = MagicMock()
    mock_request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))

    with pytest.raises(HTTPException) as exc_info:
        await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {bogus_three_part}")

    assert exc_info.value.status_code == 401
    mock_sb.auth.get_user.assert_not_called()


@pytest.mark.asyncio
async def test_get_verified_user_rejects_trailing_garbage_and_local_non_session_tokens(
    monkeypatch: pytest.MonkeyPatch,
):
    secret = "unit-test-session-secret-key-0123456789abcdef"
    monkeypatch.setenv("SESSION_SECRET_KEY", secret)
    mock_sb = MagicMock()
    mock_request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))
    uid = str(uuid.uuid4())
    now = int(time.time())

    valid_local = jwt.encode(
        {"sub": uid, "iss": "tabiji-core", "iat": now, "exp": now + 3600, "type": "device_session"},
        secret,
        algorithm="HS256",
    )
    # Benign: trailing HTTP OWS (spaces/tabs) still accepted
    assert await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {valid_local}  \t") == uid

    # Malformed: trailing extra token or CRLF must NOT be accepted
    for bad_header in (f"Bearer {valid_local} EXTRA_GARBAGE", f"Bearer {valid_local}\r\n", f"Bearer  {valid_local}"):
        with pytest.raises(HTTPException) as exc_info:
            await deps.get_verified_user(request=mock_request, auth_header=bad_header)
        assert exc_info.value.status_code == 401

    # Local non-session JWTs must never leak to external supabase.auth.get_user()
    oauth_code_jwt = jwt.encode(
        {"sub": uid, "iss": "tabiji-oauth-code", "iat": now, "exp": now + 300},
        secret,
        algorithm="HS256",
    )
    oauth_code_wrong_secret = jwt.encode(
        {"sub": uid, "iss": "tabiji-oauth-code", "iat": now, "exp": now + 300},
        "wrong-rotated-session-secret-0123456789abcdef",
        algorithm="HS256",
    )
    local_wrong_type = jwt.encode(
        {"sub": uid, "exp": now + 3600, "type": "refresh_token"},
        secret,
        algorithm="HS256",
    )
    for local_tok in (f"tbj_code_{oauth_code_jwt}", oauth_code_jwt, oauth_code_wrong_secret, local_wrong_type):
        with pytest.raises(HTTPException) as exc_info:
            await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {local_tok}")
        assert exc_info.value.status_code == 401

    mock_sb.auth.get_user.assert_not_called()


@pytest.mark.asyncio
async def test_get_verified_user_benign_local_and_external_jwt_paths(monkeypatch: pytest.MonkeyPatch):
    secret = "unit-test-session-secret-key-0123456789abcdef"
    monkeypatch.setenv("SESSION_SECRET_KEY", secret)
    mock_sb = MagicMock()
    mock_request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))

    # 1. Valid local tabiji-core device_session JWT -> 1 jwt.decode, 0 Supabase calls
    uid_local = str(uuid.uuid4())
    now = int(time.time())
    local_jwt = jwt.encode(
        {"sub": uid_local, "iss": "tabiji-core", "iat": now, "exp": now + 3600, "type": "device_session"},
        secret,
        algorithm="HS256",
    )
    decode_calls = []
    orig_decode = jwt.decode

    def _spy_decode(*args, **kwargs):
        decode_calls.append(True)
        return orig_decode(*args, **kwargs)

    monkeypatch.setattr(deps.jwt, "decode", _spy_decode)
    assert await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {local_jwt}") == uid_local
    assert len(decode_calls) == 1
    mock_sb.auth.get_user.assert_not_called()

    # 2. Valid lenient session JWT (no iss) -> succeeds without Supabase call
    uid_session = str(uuid.uuid4())
    session_jwt = jwt.encode(
        {"sub": uid_session, "exp": now + 3600, "type": "session"},
        secret,
        algorithm="HS256",
    )
    assert await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {session_jwt}") == uid_session
    mock_sb.auth.get_user.assert_not_called()

    # 3. Stale tabiji-core JWT signed with wrong secret -> 401 without Supabase call
    stale_jwt = jwt.encode(
        {"sub": uid_local, "iss": "tabiji-core", "iat": now, "exp": now + 3600, "type": "device_session"},
        "wrong-rotated-session-secret-0123456789abcdef",
        algorithm="HS256",
    )
    with pytest.raises(HTTPException) as exc_info:
        await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {stale_jwt}")
    assert exc_info.value.status_code == 401
    mock_sb.auth.get_user.assert_not_called()

    # 4. External RS256 3-segment JWT (e.g. Supabase GoTrue OAuth) -> delegates to supabase.auth.get_user
    uid_ext = str(uuid.uuid4())
    ext_sig = base64.urlsafe_b64encode(b"synthetic-rsa-signature-bytes").rstrip(b"=").decode("ascii")
    ext_rs256_jwt = (
        f"{_b64url_json({'alg': 'RS256', 'typ': 'JWT'})}."
        f"{_b64url_json({'sub': uid_ext, 'iss': 'https://example.supabase.co/auth/v1', 'exp': now + 3600})}."
        f"{ext_sig}"
    )
    mock_sb.auth.get_user.return_value = SimpleNamespace(user=SimpleNamespace(id=uid_ext))
    resolved = await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {ext_rs256_jwt}")
    assert resolved == uid_ext
    mock_sb.auth.get_user.assert_called_once_with(ext_rs256_jwt)


@pytest.mark.asyncio
async def test_get_verified_user_enforces_deterministic_json_nesting_depth_guard(
    monkeypatch: pytest.MonkeyPatch,
):
    """Mantis Block G: deterministic O(n) depth guard rejects >32 nesting across Python 3.11-3.14+ without harming benign strings."""
    mock_sb = MagicMock()
    mock_request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(supabase=mock_sb)))
    sig = base64.urlsafe_b64encode(b"canonical-rs256-sig").rstrip(b"=").decode("ascii")
    rs256_hdr = _b64url_json({"alg": "RS256", "typ": "JWT"})
    max_depth = deps._MAX_JWT_JSON_DEPTH

    # Exploit: header or payload exceeding max_depth (33 & 5001) fast-fails BEFORE jwt.decode and Supabase
    over_nested_payload = (
        base64.urlsafe_b64encode(b'{"a":' + b"[" * max_depth + b"]" * max_depth + b"}")
        .rstrip(b"=")
        .decode("ascii")
    )
    over_nested_header = (
        base64.urlsafe_b64encode(b'{"alg":"RS256","x":' + b"[" * max_depth + b"]" * max_depth + b"}")
        .rstrip(b"=")
        .decode("ascii")
    )
    deep_5k_payload = (
        base64.urlsafe_b64encode(b'{"a":' + b"[" * 5000 + b"]" * 5000 + b"}")
        .rstrip(b"=")
        .decode("ascii")
    )
    decode_spy = MagicMock(side_effect=AssertionError("jwt.decode must not run when JSON nesting exceeds max_depth"))
    monkeypatch.setattr(deps.jwt, "decode", decode_spy)
    for bad_jwt in (
        f"{rs256_hdr}.{over_nested_payload}.{sig}",
        f"{over_nested_header}.{_b64url_json({'sub': '1'})}.{sig}",
        f"{rs256_hdr}.{deep_5k_payload}.{sig}",
    ):
        with pytest.raises(HTTPException) as exc_info:
            await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {bad_jwt}")
        assert exc_info.value.status_code == 401
    decode_spy.assert_not_called()
    mock_sb.auth.get_user.assert_not_called()

    # Restore jwt.decode for benign controls
    monkeypatch.undo()
    uid_ext = str(uuid.uuid4())
    mock_sb.auth.get_user.return_value = SimpleNamespace(user=SimpleNamespace(id=uid_ext))

    # Benign 1: exact boundary nesting depth (1 outer object + 31 nested arrays == 32) passes to Supabase
    boundary_payload = (
        base64.urlsafe_b64encode(b'{"a":' + b"[" * (max_depth - 1) + b"]" * (max_depth - 1) + b"}")
        .rstrip(b"=")
        .decode("ascii")
    )
    boundary_jwt = f"{rs256_hdr}.{boundary_payload}.{sig}"
    assert await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {boundary_jwt}") == uid_ext

    # Benign 2: brackets, escaped quotes, trailing escaped backslash, and CJK UTF-8 inside JSON string values
    tricky_payload = _b64url_json(
        {
            "sub": uid_ext,
            "iss": "https://example.supabase.co/auth/v1",
            "exp": int(time.time()) + 3600,
            "user_metadata": {
                "nickname": "東京旅途\\",
                "bio": '"quoted" ' + ("[{]}" * 40),
            },
        }
    )
    tricky_jwt = f"{rs256_hdr}.{tricky_payload}.{sig}"
    assert await deps.get_verified_user(request=mock_request, auth_header=f"Bearer {tricky_jwt}") == uid_ext
    assert mock_sb.auth.get_user.call_count == 2


def test_conftest_isolates_prod_supabase_and_cf_env_against_dotenv(tmp_path):
    for key in ("SUPABASE_URL", "SUPABASE_KEY", "CF_WORKER_SEARCH_URL", "CF_PROXY_SECRET"):
        assert key in os.environ
        assert os.environ[key] == ""

    assert web_search_engine.CF_WORKER_SEARCH_URL == ""
    assert web_search_engine.CF_PROXY_SECRET == ""
    assert deps.get_supabase() is None

    # Default load_dotenv(override=False) must NOT re-populate empty isolated keys
    fake_env = tmp_path / ".env"
    fake_env.write_text(
        "SUPABASE_URL=https://should-not-load.supabase.co\n"
        "SUPABASE_KEY=sb_secret_should_not_load\n"
        "CF_WORKER_SEARCH_URL=https://should-not-load.workers.dev\n"
        "CF_PROXY_SECRET=should_not_load\n",
        encoding="utf-8",
    )
    load_dotenv(fake_env, override=False)
    for key in ("SUPABASE_URL", "SUPABASE_KEY", "CF_WORKER_SEARCH_URL", "CF_PROXY_SECRET"):
        assert os.environ[key] == ""
    assert deps.get_supabase() is None


@pytest.mark.asyncio
async def test_conftest_blocks_default_cf_worker_even_when_env_deleted_and_allows_explicit_mock(
    monkeypatch: pytest.MonkeyPatch,
):
    # Even if a test deletes CF_WORKER_SEARCH_URL, module default must stay isolated ("")
    monkeypatch.delenv("CF_WORKER_SEARCH_URL", raising=False)
    with patch.object(
        web_search_engine,
        "get_search_client",
        side_effect=AssertionError("Must not touch HTTP client when CF worker is isolated"),
    ):
        assert await web_search_engine._search_cloudflare_edge("東京景點") == []

    # Explicit per-test monkeypatch override still works cleanly
    monkeypatch.setenv("CF_WORKER_SEARCH_URL", "https://mock-cf-proxy.example.com")
    monkeypatch.setenv("CF_PROXY_SECRET", "mock-secret")
    mock_resp = MagicMock(status_code=200)
    mock_resp.json.return_value = {
        "source": "mock",
        "results": [{"title": "Tokyo", "snippet": "Guide", "url": "https://example.com/tokyo"}],
    }
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    with patch.object(web_search_engine, "get_search_client", return_value=mock_client), \
         patch.object(web_search_engine, "is_safe_url_async", new_callable=AsyncMock, return_value=True):
        results = await web_search_engine._search_cloudflare_edge("東京景點")
    assert len(results) == 1
    assert mock_client.get.await_args.args[0] == "https://mock-cf-proxy.example.com/search"


def test_conftest_clears_leaked_app_state_supabase_after_testclient_lifespan_step1(
    monkeypatch: pytest.MonkeyPatch,
):
    """Step 1: simulate a test entering TestClient(app) with temporary Supabase env vars."""
    from fastapi.testclient import TestClient
    from main import app

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_KEY", "sb_secret_dummy_lifespan_leak_check")
    with TestClient(app):
        assert app.state.supabase is not None
    # Lifespan leaves a closed client on app.state.supabase; conftest teardown must clear it.
    assert app.state.supabase is not None


def test_conftest_clears_leaked_app_state_supabase_after_testclient_lifespan_step2():
    """Step 2: verify the next test observes a clean isolated app.state.supabase (None)."""
    from main import app

    assert getattr(app.state, "supabase", None) is None
    assert deps.get_supabase(SimpleNamespace(app=app)) is None
