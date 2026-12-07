"""
In-Memory Security Sentinel Regression Suite: cover_image Stored DOM XSS & Dockerignore Hygiene
Verifies:
1. validate_cover_image_url() rejects javascript:/data:/vbscript:/file:/ftp:/blob:,
   protocol-relative/relative URLs, HTML attribute breakouts (", ', <, >),
   backslashes, control chars, internal whitespace, userinfo (@), malformed hosts/ports,
   and overlong (>2048) inputs while preserving benign http:// / https:// URLs and
   normalizing None / "" / ASCII-spaces to None.
2. SaveItineraryRequest, CreateManualTripRequest, UpdateCoverRequest enforce strict validation.
3. Router handlers (POST /api/trips/create-manual, PATCH /api/trips/{trip_id}/cover,
   POST /api/trips/save-itinerary) return HTTP 422 on malicious cover_image via FastAPI AND
   enforce defense-in-depth HTTPException(422) on direct calls using model_construct().
4. Existing IDOR (403 non-member) and cover reset / fallback behaviors remain intact.
5. backend/.dockerignore excludes tests/ so test files are not bundled by COPY . .
"""

import sys
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
for _p in (str(BACKEND_DIR), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from main import app  # noqa: E402
from models.base import (  # noqa: E402
    CreateManualTripRequest,
    SaveItineraryRequest,
    UpdateCoverRequest,
    validate_cover_image_url,
)
from routers.trips import (  # noqa: E402
    create_manual_trip,
    save_itinerary,
    update_trip_cover,
)
from services.cover_service import PRE_CURATED_COVERS  # noqa: E402
from utils.deps import get_supabase, get_verified_user  # noqa: E402


MALICIOUS_COVER_URLS = [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(document.domain)",
    "java\tscript:alert(1)",
    "java\nscript:alert(1)",
    "\x01javascript:alert(1)",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "data:image/png;base64,iVBORw0KGgo=",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com/cover.jpg",
    "blob:https://www.tabijiapp.com/1234-5678",
    "//evil.com/cover.jpg",
    "/images/local-cover.jpg",
    "http:example.com/cover.jpg",
    "https:/example.com/cover.jpg",
    'https://evil.com/x.jpg" onerror="alert(1)',
    "https://evil.com/x.jpg' onerror='alert(1)",
    "https://evil.com/x.jpg><img src=x onerror=alert(1)>",
    "https://evil.com/x.jpg<script>alert(1)</script>",
    "https://evil.com\\@good.com/cover.jpg",
    "https://evil.com/cover.jpg\r\nX-Injected: 1",
    "https://evil.com/cover.jpg\x00.png",
    "https://evil.com/cover.jpg\x7f.png",
    "https://evil.com/cover.jpg\u0085.png",
    "https://user:pass@evil.com/cover.jpg",
    "https://@evil.com/cover.jpg",
    "https://evil.com/cover.jpg onerror=alert(1)",
    "https://evil.com/cover\u00a0img.jpg",
    "https://.evil.com/cover.jpg",
    "https://..evil.com/cover.jpg",
    "https://evil.com../cover.jpg",
    "https://-evil.com/cover.jpg",
    "https://evil-.com/cover.jpg",
    "https://evil!host/cover.jpg",
    "https://evil.com:/cover.jpg",
    "https://evil.com:0/cover.jpg",
    "https://evil.com:00443/cover.jpg",
    "https://evil.com:99999/cover.jpg",
    "https://[::1/cover.jpg",
    "https://[1.2.3.4]/cover.jpg",
    "https://[::1.]/cover.jpg",
    "https://[fe80::1%eth0]/cover.jpg",
    "https://[fe80::1%25eth0]/cover.jpg",
    "https://[2001:db8::1%25foo:bar]/cover.jpg",
    "https://[2001:db8::1%25]/cover.jpg",
    "\u00a0",
    "\u00a0https://example.com/cover.jpg",
    "https://example.com/cover.jpg\u00a0",
    "\u3000",
    "\u3000https://example.com/cover.jpg",
    "\u2028https://example.com/cover.jpg",
    "https://example.com/cover\u2028img.jpg",
    "\ufeffhttps://example.com/cover.jpg",
    "https://example.com/cover\ufeffimg.jpg",
    "https://evil.com\u3002/cover.jpg",
    "https://evil.com\uff0e/cover.jpg",
    "https://evil.com\uff61/cover.jpg",
    "https://1.2.3.256/cover.jpg",
    "https://999.999.999.999/cover.jpg",
    "https://08.0.0.1/cover.jpg",
    "https://0177.0.0.1/cover.jpg",
    "https://2130706433/cover.jpg",
    "https://0x7f000001/cover.jpg",
    "https://0x/cover.jpg",
    "https://127.1/cover.jpg",
    "https://1.2.3.4.5/cover.jpg",
    "https://1.2.3.4./cover.jpg",
    "https://1.2.3\u30024/cover.jpg",
    "https://\uff11.\uff12.\uff13.\uff14/cover.jpg",
    "https://example.123/cover.jpg",
    "https://example.0x/cover.jpg",
    "https://example.0x1/cover.jpg",
    "https://example%2ecom/cover.jpg",
    "https://ex%61mple.com/cover.jpg",
    "https://foo\u200dbar.com/cover.jpg",
    "https://foo\u200cbar.com/cover.jpg",
    "https://\u200bexample.com/cover.jpg",
    "https://ex\u00adample.com/cover.jpg",
    "https://example.com/\ud800.jpg",
    "https://example.com/\udfff.jpg",
    "https://",
    "http://",
    "null",
    "undefined",
    "\t",
    "\r\n",
    "https://example.com/" + ("a" * 2029),  # 2049 chars (> 2048)
    " " * 2049,
    (" " * 10000) + "https://example.com/cover.jpg",
]

BENIGN_COVER_URLS = [
    (
        "https://images.unsplash.com/photo-1503899036084-c55cdd92da26?w=1200&q=80&auto=format&fit=crop",
        "https://images.unsplash.com/photo-1503899036084-c55cdd92da26?w=1200&q=80&auto=format&fit=crop",
    ),
    (
        "https://res.cloudinary.com/demo/image/upload/v1/sample.jpg",
        "https://res.cloudinary.com/demo/image/upload/v1/sample.jpg",
    ),
    (
        "  https://res.cloudinary.com/demo/image/upload/v1/tokyo.webp  ",
        "https://res.cloudinary.com/demo/image/upload/v1/tokyo.webp",
    ),
    (
        "http://example.com/cover.jpg",
        "http://example.com/cover.jpg",
    ),
    (
        "HTTPS://EXAMPLE.COM/cover.jpg",
        "HTTPS://EXAMPLE.COM/cover.jpg",
    ),
    (
        "https://example.com:8443/img@2x.png?a=1&b=2#hero",
        "https://example.com:8443/img@2x.png?a=1&b=2#hero",
    ),
    (
        "https://custom.cover/tokyo.jpg",
        "https://custom.cover/tokyo.jpg",
    ),
    (
        "https://1.2.3.4/cover.jpg",
        "https://1.2.3.4/cover.jpg",
    ),
    (
        "https://[2001:db8::1]:8080/cover.jpg",
        "https://[2001:db8::1]:8080/cover.jpg",
    ),
    (
        "https://日本語.jp/cover.jpg",
        "https://日本語.jp/cover.jpg",
    ),
    (
        "https://example.com./cover.jpg",
        "https://example.com./cover.jpg",
    ),
    (
        "https://123.example.com/cover.jpg",
        "https://123.example.com/cover.jpg",
    ),
    (
        "https://example.123a/cover.jpg",
        "https://example.123a/cover.jpg",
    ),
    (
        "https://example.0xg/cover.jpg",
        "https://example.0xg/cover.jpg",
    ),
    (
        "https://example.com/🗼.jpg",
        "https://example.com/🗼.jpg",
    ),
    (
        "https://example.com/" + ("a" * 2028),  # Exact 2048-char boundary
        "https://example.com/" + ("a" * 2028),
    ),
]


@pytest.mark.parametrize("bad_url", MALICIOUS_COVER_URLS)
def test_exploit_validate_cover_image_url_rejects_unsafe_inputs(bad_url: str):
    with pytest.raises(ValueError):
        validate_cover_image_url(bad_url)


@pytest.mark.parametrize("bad_type", [123, True, ["https://example.com/a.jpg"], {"url": "https://example.com/a.jpg"}])
def test_exploit_validate_cover_image_url_rejects_non_string(bad_type):
    with pytest.raises(ValueError):
        validate_cover_image_url(bad_type)  # type: ignore[arg-type]


@pytest.mark.parametrize("empty_val", [None, "", "   "])
def test_benign_validate_cover_image_url_normalizes_empty_to_none(empty_val):
    assert validate_cover_image_url(empty_val) is None


@pytest.mark.parametrize("raw_url,expected", BENIGN_COVER_URLS)
def test_benign_validate_cover_image_url_preserves_valid_http_urls(raw_url: str, expected: str):
    assert validate_cover_image_url(raw_url) == expected


@pytest.mark.parametrize(
    "bad_url",
    [
        "javascript:alert(1)",
        "data:image/svg+xml,<svg onload=alert(1)>",
        'https://evil.com/x.jpg" onerror="alert(1)',
        "//evil.com/cover.jpg",
        "https://user:pass@evil.com/cover.jpg",
        "null",
    ],
)
def test_exploit_pydantic_cover_models_reject_unsafe_urls(bad_url: str):
    with pytest.raises(ValidationError):
        UpdateCoverRequest(cover_image=bad_url)

    with pytest.raises(ValidationError):
        CreateManualTripRequest(
            title="東京 5 日遊",
            start_date="2026-10-15",
            end_date="2026-10-19",
            creator_name="Ryan",
            user_id="00000000-0000-4000-8000-000000000001",
            cover_image=bad_url,
        )

    with pytest.raises(ValidationError):
        SaveItineraryRequest(
            title="東京 5 日遊",
            creator_name="Ryan",
            user_id="00000000-0000-4000-8000-000000000001",
            cover_image=bad_url,
        )


def test_benign_pydantic_cover_models_accept_valid_and_empty_values():
    url = "  https://images.unsplash.com/photo-1503899036084-c55cdd92da26?w=1200&q=80  "
    expected = url.strip()

    assert UpdateCoverRequest(cover_image=url).cover_image == expected
    assert UpdateCoverRequest(cover_image="").cover_image is None
    assert UpdateCoverRequest(cover_image="   ").cover_image is None
    assert UpdateCoverRequest(cover_image=None).cover_image is None

    manual = CreateManualTripRequest(
        title="東京",
        start_date="2026-10-15",
        end_date="2026-10-19",
        creator_name="Ryan",
        user_id="00000000-0000-4000-8000-000000000001",
        cover_image=url,
    )
    assert manual.cover_image == expected
    assert (
        CreateManualTripRequest(
            title="東京",
            start_date="2026-10-15",
            end_date="2026-10-19",
            creator_name="Ryan",
            user_id="00000000-0000-4000-8000-000000000001",
            cover_image="   ",
        ).cover_image
        is None
    )

    saved = SaveItineraryRequest(
        title="東京",
        creator_name="Ryan",
        user_id="00000000-0000-4000-8000-000000000001",
        cover_image=url,
    )
    assert saved.cover_image == expected
    assert (
        SaveItineraryRequest(
            title="東京",
            creator_name="Ryan",
            user_id="00000000-0000-4000-8000-000000000001",
            cover_image="",
        ).cover_image
        is None
    )


@pytest.fixture
def mock_supabase():
    return MagicMock()


@pytest.fixture
def client(mock_supabase):
    app.dependency_overrides[get_supabase] = lambda: mock_supabase
    app.dependency_overrides[get_verified_user] = lambda: "00000000-0000-4000-8000-000000000001"
    test_client = TestClient(app)
    yield test_client
    app.dependency_overrides.clear()


@pytest.mark.parametrize(
    "bad_url",
    [
        "javascript:alert(1)",
        'https://evil.com/x.jpg" onerror="alert(1)',
        "data:image/svg+xml,<svg onload=alert(1)>",
    ],
)
def test_exploit_trip_endpoints_return_422_on_malicious_cover(client, mock_supabase, bad_url: str):
    res_cover = client.patch(
        "/api/trips/00000000-0000-4000-8000-000000000099/cover",
        json={"cover_image": bad_url},
    )
    assert res_cover.status_code == 422

    res_manual = client.post(
        "/api/trips/create-manual",
        json={
            "title": "東京 5 日遊",
            "start_date": "2026-10-15",
            "end_date": "2026-10-19",
            "creator_name": "Ryan",
            "user_id": "00000000-0000-4000-8000-000000000001",
            "cover_image": bad_url,
        },
    )
    assert res_manual.status_code == 422

    res_save = client.post(
        "/api/trips/save-itinerary",
        json={
            "title": "東京 5 日遊",
            "creator_name": "Ryan",
            "user_id": "00000000-0000-4000-8000-000000000001",
            "cover_image": bad_url,
        },
    )
    assert res_save.status_code == 422

    mock_supabase.table.assert_not_called()


def test_benign_update_trip_cover_accepts_https_empty_and_keeps_idor_403(client, mock_supabase):
    # Member update with valid trimmed HTTPS URL
    mock_supabase.table().select().eq().eq().execute.return_value = MagicMock(
        data=[{"user_id": "00000000-0000-4000-8000-000000000001"}]
    )
    mock_supabase.table().update().eq().execute.return_value = MagicMock(data=[{"id": "trip-1"}])

    res_ok = client.patch(
        "/api/trips/trip-1/cover",
        json={"cover_image": "  https://res.cloudinary.com/demo/image/upload/v1/ok.webp  "},
    )
    assert res_ok.status_code == 200
    assert res_ok.json() == {
        "status": "success",
        "cover_image": "https://res.cloudinary.com/demo/image/upload/v1/ok.webp",
    }

    # Member reset with whitespace-only string normalizes to None
    res_reset = client.patch("/api/trips/trip-1/cover", json={"cover_image": "   "})
    assert res_reset.status_code == 200
    assert res_reset.json() == {"status": "success", "cover_image": None}

    # Non-member still gets 403 on valid URL
    mock_supabase.table().select().eq().eq().execute.return_value = MagicMock(data=[])
    res_forbidden = client.patch(
        "/api/trips/trip-1/cover",
        json={"cover_image": "https://res.cloudinary.com/demo/image/upload/v1/ok.webp"},
    )
    assert res_forbidden.status_code == 403


def test_benign_create_manual_trip_empty_cover_falls_back_to_destination(client, mock_supabase):
    itineraries_table = MagicMock()
    itineraries_table.select().eq().execute.return_value = MagicMock(count=0, data=[])
    itineraries_table.insert.return_value.execute.return_value = MagicMock(data=[{"id": "new-trip-1"}])

    members_table = MagicMock()
    members_table.insert.return_value.execute.return_value = MagicMock(data=[{"id": "mem-1"}])

    mock_supabase.table.side_effect = lambda name: itineraries_table if name == "itineraries" else members_table

    with patch("routers.trips.ensure_user_exists", AsyncMock(return_value=None)):
        res = client.post(
            "/api/trips/create-manual",
            json={
                "title": "東京 5 日自由行",
                "start_date": "2026-10-15",
                "end_date": "2026-10-19",
                "creator_name": "Ryan",
                "user_id": "00000000-0000-4000-8000-000000000001",
                "cover_image": "   ",
            },
        )
    assert res.status_code == 200
    inserted_payload = itineraries_table.insert.call_args.args[0]
    assert inserted_payload["cover_image"] == PRE_CURATED_COVERS["tokyo"]


def test_exploit_direct_handler_update_trip_cover_rejects_unvalidated_model_construct():
    sb = MagicMock()
    sb.table().select().eq().eq().execute.return_value = MagicMock(data=[{"user_id": "member-1"}])
    bypassed_req = UpdateCoverRequest.model_construct(cover_image='https://evil.com/x.jpg" onerror="alert(1)')

    with pytest.raises(HTTPException) as exc_info:
        update_trip_cover("trip-1", bypassed_req, user_id="member-1", supabase=sb)

    assert exc_info.value.status_code == 422
    sb.table().update.assert_not_called()


@pytest.mark.asyncio
async def test_exploit_direct_handler_create_manual_trip_rejects_unvalidated_model_construct():
    sb = MagicMock()
    sb.table().select().eq().execute.return_value = MagicMock(count=0, data=[])
    bypassed_req = CreateManualTripRequest.model_construct(
        title="東京 5 日遊",
        start_date="2026-10-15",
        end_date="2026-10-19",
        creator_name="Ryan",
        user_id="user-1",
        cover_image="javascript:alert(1)",
    )

    with pytest.raises(HTTPException) as exc_info:
        await create_manual_trip(bypassed_req, idempotency_key=None, user_id="user-1", supabase=sb)

    assert exc_info.value.status_code == 422
    sb.table().insert.assert_not_called()


@pytest.mark.asyncio
async def test_exploit_direct_handler_save_itinerary_rejects_unvalidated_model_construct():
    sb = MagicMock()
    sb.table().select().eq().execute.return_value = MagicMock(count=0, data=[])
    bypassed_req = SaveItineraryRequest.model_construct(
        title="東京 5 日遊",
        creator_name="Ryan",
        user_id="user-1",
        cover_image="data:image/svg+xml,<svg onload=alert(1)>",
        items=[],
        start_date="2026-10-15",
        end_date="2026-10-19",
        daily_locations={},
        day_notes={},
        day_costs={},
        day_tickets={},
        day_checklists={},
        ai_review=None,
        public_id=None,
        currency="TWD",
    )

    mock_heal = AsyncMock(return_value=([], {}))
    with patch("services.geocode_service.verify_and_heal_itinerary_coords", mock_heal):
        with pytest.raises(HTTPException) as exc_info:
            await save_itinerary(bypassed_req, idempotency_key=None, user_id="user-1", supabase=sb)

    assert exc_info.value.status_code == 422
    mock_heal.assert_not_awaited()
    sb.table().insert.assert_not_called()


def test_exploit_lone_surrogate_and_non_finite_json_return_422_with_cors_headers(mock_supabase):
    app.dependency_overrides[get_supabase] = lambda: mock_supabase
    app.dependency_overrides[get_verified_user] = lambda: "00000000-0000-4000-8000-000000000001"
    test_client = TestClient(app)
    origin = "https://travel-pwa-five.vercel.app"
    headers = {"Content-Type": "application/json", "Origin": origin}
    try:
        for raw_body in (
            b'{"cover_image": "https://example.com/\\ud800.jpg"}',
            b'{"cover_image": "https://example.com/\\udfff.jpg"}',
            b'{"cover_image": ["\\ud800"]}',
            b'{"cover_image": {"\\ud800": 1}}',
            b'{"cover_image": NaN}',
            b'{"cover_image": Infinity}',
            b'{"cover_image": -Infinity}',
        ):
            res = test_client.patch("/api/trips/trip-1/cover", content=raw_body, headers=headers)
            assert res.status_code == 422, f"Expected 422 for {raw_body!r}, got {res.status_code}: {res.text}"
            assert res.headers.get("access-control-allow-origin") == origin
            assert res.headers.get("x-content-type-options") == "nosniff"
            payload = res.json()
            assert isinstance(payload.get("detail"), list) and len(payload["detail"]) >= 1
            assert payload["detail"][0]["loc"][-1] == "cover_image"

        # Also verify create-manual and save-itinerary return strict 422 on lone surrogate
        res_manual = test_client.post(
            "/api/trips/create-manual",
            content=(
                b'{"title":"Tokyo","start_date":"2026-10-15","end_date":"2026-10-19",'
                b'"creator_name":"Ryan","user_id":"00000000-0000-4000-8000-000000000001",'
                b'"cover_image":"https://example.com/\\ud800.jpg"}'
            ),
            headers=headers,
        )
        assert res_manual.status_code == 422
        assert res_manual.headers.get("access-control-allow-origin") == origin

        res_save = test_client.post(
            "/api/trips/save-itinerary",
            content=(
                b'{"title":"Tokyo","creator_name":"Ryan",'
                b'"user_id":"00000000-0000-4000-8000-000000000001",'
                b'"cover_image":"https://example.com/\\ud800.jpg"}'
            ),
            headers=headers,
        )
        assert res_save.status_code == 422
        assert res_save.headers.get("access-control-allow-origin") == origin

        # Deeply nested malformed payload returns bounded 422 instead of RecursionError 500
        deep_body = b'{"cover_image": ' + (b"[" * 80) + b'"\\ud800"' + (b"]" * 80) + b"}"
        res_deep = test_client.patch("/api/trips/trip-1/cover", content=deep_body, headers=headers)
        assert res_deep.status_code == 422
        assert res_deep.headers.get("access-control-allow-origin") == origin

        mock_supabase.table.assert_not_called()
    finally:
        app.dependency_overrides.clear()

    # Direct Pydantic & handler layers also deterministically reject lone surrogates
    with pytest.raises(ValidationError):
        UpdateCoverRequest(cover_image="https://example.com/\ud800.jpg")

    sb = MagicMock()
    sb.table().select().eq().eq().execute.return_value = MagicMock(data=[{"user_id": "member-1"}])
    with pytest.raises(HTTPException) as exc_info:
        update_trip_cover(
            "trip-1",
            UpdateCoverRequest.model_construct(cover_image="https://example.com/\ud800.jpg"),
            user_id="member-1",
            supabase=sb,
        )
    assert exc_info.value.status_code == 422
    sb.table().update.assert_not_called()


def test_benign_save_itinerary_preserves_valid_cover_and_falls_back_on_empty(client, mock_supabase):
    itineraries_table = MagicMock()
    itineraries_table.select().eq().execute.return_value = MagicMock(count=0, data=[])
    itineraries_table.insert.return_value.execute.return_value = MagicMock(data=[{"id": "saved-trip-1"}])

    members_table = MagicMock()
    members_table.insert.return_value.execute.return_value = MagicMock(data=[{"id": "mem-1"}])

    mock_supabase.table.side_effect = lambda name: itineraries_table if name == "itineraries" else members_table

    with (
        patch("services.geocode_service.verify_and_heal_itinerary_coords", AsyncMock(return_value=([], {}))),
        patch("routers.trips.ensure_user_exists", AsyncMock(return_value=None)),
    ):
        res_empty = client.post(
            "/api/trips/save-itinerary",
            json={
                "title": "京都賞楓 4 日遊",
                "creator_name": "Ryan",
                "user_id": "00000000-0000-4000-8000-000000000001",
                "cover_image": "",
            },
        )
        assert res_empty.status_code == 200
        assert itineraries_table.insert.call_args.args[0]["cover_image"] == PRE_CURATED_COVERS["kyoto"]

        custom = "https://res.cloudinary.com/demo/image/upload/v1/kyoto.webp"
        res_valid = client.post(
            "/api/trips/save-itinerary",
            json={
                "title": "京都賞楓 4 日遊",
                "creator_name": "Ryan",
                "user_id": "00000000-0000-4000-8000-000000000001",
                "cover_image": f"  {custom}  ",
            },
        )
        assert res_valid.status_code == 200
        assert itineraries_table.insert.call_args.args[0]["cover_image"] == custom


def test_dockerignore_excludes_backend_tests_directory():
    dockerignore_path = BACKEND_DIR / ".dockerignore"
    lines = [line.strip() for line in dockerignore_path.read_text(encoding="utf-8").splitlines()]
    assert "tests/" in lines
