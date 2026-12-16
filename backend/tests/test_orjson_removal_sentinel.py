# -*- coding: utf-8 -*-
"""
Security Sentinel: Verify complete removal of unpatched `orjson` dependency
(CVE-2026-111182 / CVE-2026-111186 / CVE-2026-111189 / CVE-2026-120506)
and verify stdlib `json` UTF-8 bytes parity across users.py and geocode_service.py.
"""

import asyncio
import json
import re
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

import routers.users as users_router
import services.geocode_service as geocode_service
from models.base import UpdateProfileRequest

BACKEND_DIR = Path(__file__).resolve().parent.parent
_ORJSON_IMPORT_RE = re.compile(r"^\s*(?:import\s+orjson\b|from\s+orjson\b)", re.MULTILINE)


def _assert_min_package_version(req_lines: list[str], package_name: str, min_version: tuple[int, ...]) -> None:
    """Assert requirements.txt specifies a semantic floor >= min_version (allows Dependabot upgrades, blocks downgrades)."""
    pattern = re.compile(rf"^{re.escape(package_name)}(?:\[[^\]]+\])?\s*(?:>=|==)\s*(\d+(?:\.\d+)*)\b", re.IGNORECASE)
    for line in req_lines:
        m = pattern.match(line.strip())
        if m:
            parsed = tuple(int(part) for part in m.group(1).split("."))
            # Pad tuples to equal length for safe comparison
            max_len = max(len(parsed), len(min_version))
            padded_parsed = parsed + (0,) * (max_len - len(parsed))
            padded_min = min_version + (0,) * (max_len - len(min_version))
            assert padded_parsed >= padded_min, (
                f"{package_name} floor {m.group(1)} is below required security minimum {'.'.join(map(str, min_version))}"
            )
            return
    raise AssertionError(f"{package_name} with version floor >= {'.'.join(map(str, min_version))} missing from requirements.txt")


def test_requirements_and_dockerfile_exclude_orjson_and_pin_security_floors():
    req_text = (BACKEND_DIR / "requirements.txt").read_text(encoding="utf-8")
    req_lines = [line.strip() for line in req_text.splitlines() if line.strip() and not line.strip().startswith("#")]
    assert not any(re.match(r"^orjson\b", line, re.IGNORECASE) for line in req_lines), (
        "orjson must not appear in backend/requirements.txt"
    )
    _assert_min_package_version(req_lines, "google-genai", (3, 7, 0))
    _assert_min_package_version(req_lines, "rapidfuzz", (3, 14, 7))
    _assert_min_package_version(req_lines, "cryptography", (51, 0, 1))

    dockerfile_text = (BACKEND_DIR / "Dockerfile").read_text(encoding="utf-8")
    assert "orjson" not in dockerfile_text.lower()


def test_zero_runtime_orjson_imports_in_backend():
    offenders = []
    for py_file in BACKEND_DIR.rglob("*.py"):
        if "tests" in py_file.relative_to(BACKEND_DIR).parts:
            continue
        content = py_file.read_text(encoding="utf-8", errors="ignore")
        if _ORJSON_IMPORT_RE.search(content):
            offenders.append(str(py_file.relative_to(BACKEND_DIR)))
    assert offenders == [], f"Unexpected orjson import in backend runtime files: {offenders}"


def test_users_profile_update_sends_utf8_json_bytes_and_parses_bytes(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_KEY", "sb_secret_test_key")

    test_uid = "00000000-0000-4000-8000-000000000099"

    # Case 1: Existing user -> PATCH with UTF-8 CJK JSON bytes
    check_resp_existing = MagicMock(is_success=True, status_code=200)
    check_resp_existing.content = json.dumps([{"id": test_uid, "avatar_url": None}]).encode("utf-8")

    patch_resp = MagicMock(is_success=True, status_code=200)
    patch_resp.content = json.dumps([{"id": test_uid, "name": "東京旅人"}]).encode("utf-8")

    captured_patch = {}

    async def fake_patch(url, *, headers=None, content=None):
        captured_patch["url"] = url
        captured_patch["content"] = content
        return patch_resp

    with patch.object(users_router.HTTPX_CLIENT, "get", new=AsyncMock(return_value=check_resp_existing)), \
         patch.object(users_router.HTTPX_CLIENT, "patch", new=AsyncMock(side_effect=fake_patch)):
        res = asyncio.run(
            users_router.update_user_profile(
                request=UpdateProfileRequest(name="東京旅人"),
                user_id=test_uid,
                supabase=None,
            )
        )

    assert res["status"] == "success"
    assert res["data"]["name"] == "東京旅人"
    assert isinstance(captured_patch["content"], bytes)
    assert json.loads(captured_patch["content"].decode("utf-8")) == {"name": "東京旅人"}

    # Case 2: New user -> POST with UTF-8 CJK JSON bytes
    check_resp_empty = MagicMock(is_success=True, status_code=200)
    check_resp_empty.content = b"[]"

    post_resp = MagicMock(is_success=True, status_code=201)
    post_resp.content = json.dumps([{"id": test_uid, "name": "大阪美食家", "avatar_url": None}]).encode("utf-8")

    captured_post = {}

    async def fake_post(url, *, headers=None, content=None):
        captured_post["url"] = url
        captured_post["content"] = content
        return post_resp

    with patch.object(users_router.HTTPX_CLIENT, "get", new=AsyncMock(return_value=check_resp_empty)), \
         patch.object(users_router.HTTPX_CLIENT, "post", new=AsyncMock(side_effect=fake_post)):
        res_new = asyncio.run(
            users_router.update_user_profile(
                request=UpdateProfileRequest(name="大阪美食家"),
                user_id=test_uid,
                supabase=None,
            )
        )

    assert res_new["status"] == "success"
    assert res_new["data"]["name"] == "大阪美食家"
    assert isinstance(captured_post["content"], bytes)
    assert json.loads(captured_post["content"].decode("utf-8")) == {
        "id": test_uid,
        "name": "大阪美食家",
        "avatar_url": None,
    }


def test_geocode_service_parses_utf8_bytes_with_stdlib_json():
    brands = geocode_service.get_brands_db()
    assert isinstance(brands, dict)

    mock_photon = MagicMock()
    mock_photon.content = json.dumps({
        "features": [
            {
                "properties": {
                    "name": "東京駅",
                    "country": "Japan",
                    "city": "Tokyo",
                }
            }
        ]
    }).encode("utf-8")

    with patch.object(geocode_service.HTTPX_CLIENT, "get", new=AsyncMock(return_value=mock_photon)):
        rev = asyncio.run(geocode_service.reverse_geocode_with_photon(35.6812, 139.7671))

    assert rev == {"name": "東京駅", "address": "Japan, Tokyo"}
