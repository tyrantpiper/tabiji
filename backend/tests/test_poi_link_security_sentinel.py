"""
Test POI Link Security Sentinel
Verifies SSRF prevention, URL sanitization, and input safety for the POI extraction pipeline.
"""

import logging
import re
from urllib.parse import urlparse
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from utils.url_safety import is_safe_url, get_safe_ip
from services import link_resolver

def test_url_safety_blocks_loopback_and_metadata():
    # 1. Loopback addresses
    assert not is_safe_url("http://127.0.0.1:8000/internal")
    assert not is_safe_url("http://localhost:3000")
    assert not is_safe_url("http://0.0.0.0")

    # 2. Cloud metadata link-local
    assert not is_safe_url("http://169.254.169.254/computeMetadata/v1/")
    assert not is_safe_url("http://169.254.1.1")

    # 3. Private LAN addresses
    assert not is_safe_url("http://192.168.1.1/admin")
    assert not is_safe_url("http://10.0.0.1/secret")
    assert not is_safe_url("http://172.16.0.1/db")

    # 4. Dangerous / non-HTTP protocols
    assert not is_safe_url("file:///etc/passwd")
    assert not is_safe_url("gopher://127.0.0.1:6379")
    assert not is_safe_url("javascript:alert(1)")


def test_url_safety_allows_public_maps():
    assert is_safe_url("https://maps.app.goo.gl/ABC123XYZ")
    assert is_safe_url("https://www.google.com/maps/place/Tokyo+Tower")
    assert is_safe_url("https://maps.google.com/?cid=123456")


def test_mobile_share_sanitization():
    # Simulate iOS/Android Google Maps share clipboard text
    raw_inputs = [
        "東京拉麵私房地圖 https://maps.app.goo.gl/TestToken123",
        "Check out this place on Google Maps: 伏見稻荷大社 https://maps.app.goo.gl/TestToken456。",
        "https://www.google.com/maps/placelists/list/1a2b3c4d5e! Click here!",
        "隨手記 https://goo.gl/maps/ShortToken?entry=ttu..."
    ]

    expected_clean = [
        "https://maps.app.goo.gl/TestToken123",
        "https://maps.app.goo.gl/TestToken456",
        "https://www.google.com/maps/placelists/list/1a2b3c4d5e",
        "https://goo.gl/maps/ShortToken?entry=ttu"
    ]

    for raw, expected in zip(raw_inputs, expected_clean):
        match = re.search(r'(https?://[^\s]+)', raw)
        assert match is not None
        clean = match.group(1).rstrip('.,!?:;"\'。，！？')
        assert clean == expected


def test_poi_link_ssrf_security_guard():
    # Direct validation of SSRF defense without reliance on obsolete router
    assert not is_safe_url("http://127.0.0.1:8008/api/trips")
    assert not is_safe_url("http://169.254.169.254/latest/meta-data/")
    assert not is_safe_url("http://metadata.google.internal/computeMetadata/v1/")


@pytest.mark.asyncio
async def test_link_resolver_no_coords_logs_sanitized_and_never_creates_audit_file(tmp_path, monkeypatch, caplog):
    """Mantis Block G Exploit PoC: unresolved link emits sanitized structured log and writes 0 files."""
    monkeypatch.chdir(tmp_path)
    hostile_final_url = (
        "https://user:pass@maps.example.com/place/\x1b[31mred\x1b[0m\r\ntitle=FORGED/"
        + ("p" * 80)
        + "?secret=123&api_key=leak#frag"
    )
    hostile_title = (
        "Hostile\r\n[INFO] forged=1 \x1b[31mALERT\x1b[0m\x1b]0;PWNED\x07"
        "\x1b]8;;https://evil.example\x1b\\link\x00 " + ("T" * 160)
    )

    mock_tracer = MagicMock()
    mock_tracer.trace_full_chain_smart = AsyncMock(return_value={"final_url": hostile_final_url})

    with caplog.at_level(logging.INFO, logger="ryan-travel-api"), \
         patch.object(link_resolver, "get_smart_tracer", return_value=mock_tracer), \
         patch.object(link_resolver, "resolve_via_gas", new_callable=AsyncMock, return_value=None), \
         patch("services.geocode_service.geocode_place", new_callable=AsyncMock, return_value=None), \
         patch.object(
             link_resolver,
             "fetch_og_metadata",
             new_callable=AsyncMock,
             return_value={"title": hostile_title, "image": None, "description": None, "site_name": None},
         ):
        res = await link_resolver.resolve_google_maps_link("https://maps.app.goo.gl/TestNoCoords")

    # 1. Never writes semantic_fallback_audit.log or any file in cwd
    assert not (tmp_path / "semantic_fallback_audit.log").exists()
    assert list(tmp_path.iterdir()) == []

    # 2. Structured log emitted on ryan-travel-api with CRLF / CSI+OSC ANSI / query / userinfo stripped & bounded
    audit_records = [
        r for r in caplog.records
        if r.name == "ryan-travel-api" and "semantic_fallback_no_coords" in r.getMessage()
    ]
    assert len(audit_records) == 1
    msg = audit_records[0].getMessage()
    assert "\r" not in msg
    assert "\n" not in msg
    assert "\x1b" not in msg
    assert "[31m" not in msg
    assert "PWNED" not in msg
    assert "evil.example" not in msg
    assert "\x00" not in msg
    assert "secret=123" not in msg
    assert "api_key=leak" not in msg
    assert "#frag" not in msg
    assert "user:pass" not in msg

    # Extract url=... and title=... tokens to verify strict parsed URL structure, no whitespace spoofing & truncation caps
    m_log = re.search(r"url=(\S+) title=(.*)$", msg)
    assert m_log is not None
    logged_url, logged_title = m_log.group(1), m_log.group(2)
    assert " " not in logged_url
    parsed_url = urlparse(logged_url)
    assert parsed_url.scheme == "https"
    assert parsed_url.hostname == "maps.example.com"
    assert parsed_url.port is None
    assert parsed_url.username is None
    assert parsed_url.password is None
    assert parsed_url.path.startswith("/place/")
    assert len(parsed_url.path) <= 64
    assert parsed_url.query == ""
    assert parsed_url.fragment == ""
    assert len(logged_title) <= 120

    # 3. No-coords return contract preserved
    assert res["lat"] is None
    assert res["lng"] is None
    assert isinstance(res["metadata"], dict)
    assert "address" in res


@pytest.mark.asyncio
async def test_benign_link_resolver_no_coords_contract_and_sanitizer_edge_cases(tmp_path, monkeypatch, caplog):
    """Mantis Block G Benign Control: normal unresolved/resolved links preserve contracts & sanitizer closes fallback leaks."""
    monkeypatch.chdir(tmp_path)

    # Confirm zero circular import with web_search_engine
    import services.web_search_engine  # noqa: F401

    with caplog.at_level(logging.INFO, logger="ryan-travel-api"), \
         patch("services.geocode_service.geocode_place", new_callable=AsyncMock, return_value=None), \
         patch.object(
             link_resolver,
             "fetch_og_metadata",
             new_callable=AsyncMock,
             return_value={"title": "Kyoto Station", "image": None, "description": None, "site_name": "Google Maps"},
         ):
        res = await link_resolver.resolve_google_maps_link(
            "https://www.google.com/maps/place/Kyoto+Station?hl=zh-TW&secret=123"
        )

    assert not (tmp_path / "semantic_fallback_audit.log").exists()
    assert res["lat"] is None
    assert res["lng"] is None
    assert res["metadata"]["title"] == "Kyoto Station"
    assert res["address"] is None

    audit_records = [
        r for r in caplog.records
        if r.name == "ryan-travel-api" and "semantic_fallback_no_coords" in r.getMessage()
    ]
    assert len(audit_records) == 1
    m_benign = re.search(r"url=(\S+) title=(.*)$", audit_records[0].getMessage())
    assert m_benign is not None
    parsed_benign = urlparse(m_benign.group(1))
    assert parsed_benign.scheme == "https"
    assert parsed_benign.hostname == "www.google.com"
    assert parsed_benign.port is None
    assert parsed_benign.path == "/maps/place/Kyoto+Station"
    assert parsed_benign.query == ""
    assert parsed_benign.fragment == ""
    assert m_benign.group(2) == "Kyoto Station"

    # Resolved-coords control: must NOT emit semantic_fallback_no_coords when coordinates succeed
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="ryan-travel-api"), \
         patch.object(
             link_resolver,
             "fetch_og_metadata",
             new_callable=AsyncMock,
             return_value={"title": "Tokyo Tower", "image": None, "description": None, "site_name": "Google Maps"},
         ), \
         patch("services.geocode_service.reverse_geocode_with_photon", new_callable=AsyncMock, return_value=None):
        res_ok = await link_resolver.resolve_google_maps_link(
            "https://www.google.com/maps/place/Tokyo+Tower/@35.6585805,139.7454329,17z"
        )
    assert res_ok["lat"] == pytest.approx(35.6585805)
    assert res_ok["lng"] == pytest.approx(139.7454329)
    assert not any("semantic_fallback_no_coords" in r.getMessage() for r in caplog.records)

    # Helper edge cases: None, empty, IPv6, userinfo (incl. malformed IPv6, protocol-relative, schemeless),
    # OSC/DCS ANSI escapes, Google Maps @lat,lng path preservation, and oversized input
    assert link_resolver._sanitize_log_text(None) == ""
    assert link_resolver._sanitize_log_text("") == ""
    assert link_resolver._sanitize_log_url(None) == ""
    assert link_resolver._sanitize_log_url("") == ""
    assert link_resolver._sanitize_log_url("https://admin:pw@example.com/a/b?secret=123#f") == "https://example.com/a/b"
    assert link_resolver._sanitize_log_url("http://[2001:db8::1]/path?q=1") == "http://[2001:db8::1]/path"
    assert link_resolver._sanitize_log_url(
        "https://www.google.com/maps/place/Tokyo/@35.68,139.76,17z?hl=zh-TW"
    ) == "https://www.google.com/maps/place/Tokyo/@35.68,139.76,17z"

    for leaking_input in (
        "https://admin:supersecret@[::1/place?token=abc#frag",
        "//admin:supersecret@maps.example.com/place?token=abc#frag",
        "user:supersecret@maps.example.com/place?token=abc",
    ):
        cleaned = link_resolver._sanitize_log_url(leaking_input)
        assert "supersecret" not in cleaned
        assert "admin:" not in cleaned
        assert "user:" not in cleaned
        assert "token=abc" not in cleaned
        assert "#frag" not in cleaned
        assert " " not in cleaned

    osc_cleaned = link_resolver._sanitize_log_text("\x1b]0;PWNED\x07hello\x1b]8;;https://evil.com\x1b\\click\x1bP1$r\x1b\\")
    assert "PWNED" not in osc_cleaned and "evil.com" not in osc_cleaned and "\x1b" not in osc_cleaned
    assert "hello" in osc_cleaned and "click" in osc_cleaned

    malformed = link_resolver._sanitize_log_url("not-a-url\r\n\x1b[31m?secret=123#frag")
    assert "\r" not in malformed and "\n" not in malformed and "\x1b" not in malformed and "secret=123" not in malformed
    assert len(link_resolver._sanitize_log_text("x" * 5000, max_len=120)) == 120


@pytest.mark.asyncio
async def test_sanitize_log_url_strips_malformed_userinfo_and_control_bypass_vectors(tmp_path, monkeypatch, caplog):
    """Mantis Block G Exploit PoC: all malformed scheme/slash/backslash/nested/BOM/ANSI URLs must never leak userinfo."""
    malformed_userinfo_vectors = [
        # Multi-slash & single-slash scheme / protocol-relative prefixes
        "https:///user:s3cr3t@host/path?q=1#f",
        "https:////user:s3cr3t@host/path?q=1#f",
        "///user:s3cr3t@host/path?q=1#f",
        "////user:s3cr3t@host/path?q=1#f",
        "https:/user:s3cr3t@host/path?q=1#f",
        "http:/user:s3cr3t@host/path",
        ":/user:s3cr3t@host/path",
        ":///user:s3cr3t@host/path",
        # Backslash variants
        "https:\\/user:s3cr3t@host/path",
        "https:/\\user:s3cr3t@host/path",
        "https:\\\\user:s3cr3t@host/path",
        "https:\\user:s3cr3t@host/path",
        "\\/user:s3cr3t@host/path",
        "\\\\/user:s3cr3t@host/path",
        "\\//user:s3cr3t@host/path",
        "/\\user:s3cr3t@host/path",
        "\\\\user:s3cr3t@host/path",
        "\\user:s3cr3t@host/path",
        ":\\/user:s3cr3t@host/path",
        # Backslash inside userinfo (domain\user) — single-'/' authority split must strip full userinfo
        "//CORP\\alice:s3cr3t@host",
        "//CORP\\alice:s3cr3t@host/path?q=1#f",
        "https://CORP\\alice:s3cr3t@[::1/place?q=1#f",
        "https:///CORP\\alice:s3cr3t@host/place",
        # Nested schemes
        "view-source:https://user:s3cr3t@host/path",
        "view-source:https:///user:s3cr3t@host/path",
        "view-source:https:/user:s3cr3t@host/path",
        "blob:https://user:s3cr3t@host/path",
        "blob:https:///user:s3cr3t@host/path",
        "feed:https://user:s3cr3t@host/path",
        "feed:https:/user:s3cr3t@host/path",
        "view-source:blob:feed:https:///user:s3cr3t@host/path",
        "blob:null/https:///user:s3cr3t@host/path",
        "blob:null/https://\u00a0/user:s3cr3t@host/path",
        # BOM / zero-width / BiDi invisible format prefixes & interleaving
        "\ufeffhttps:/user:s3cr3t@host/path",
        "\ufeffhttps://user:s3cr3t@host/path",
        "\u200bhttps:/user:s3cr3t@host/path",
        "\u202ehttps:/user:s3cr3t@host/path",
        "https:\ufeff//user:s3cr3t@host/path",
        # ANSI / CR / LF / NUL / whitespace interleaved around scheme/slashes/userinfo
        "https:\r\n//user:s3cr3t@host/path",
        "https:/\r\n/user:s3cr3t@host/path",
        "https:\x00//user:s3cr3t@host/path",
        "ht\x00tps:/user:s3cr3t@host/path",
        "/\x00/user:s3cr3t@host/path",
        "/\r\n/user:s3cr3t@host/path",
        "\x1b[31mhttps:/user:s3cr3t@host/path",
        "\x1b[\x0031mhttps:/user:s3cr3t@host/path",
        "\x9b31mhttps:/user:s3cr3t@host/path",
        "https://\x1b]0;foo/bar\x07user:s3cr3t@host/path",
        "https://user:s3cr3t\x1b]0;foo/bar\x07@host/path",
        "https://user:s3cr3t\x1b]0;foo?bar#baz\x07@host/path",
        "https: //user:s3cr3t@host/path",
        "https:/ /user:s3cr3t@host/path",
        "https :/user:s3cr3t@host/path",
        "Share text https:/user:s3cr3t@host/path",
        "foo bar:https:/user:s3cr3t@host/path",
        "/ /user:s3cr3t@host/path",
        "123:/user:s3cr3t@host/path",
        # Malformed IPv6 / empty host / schemeless
        "https://user:s3cr3t@[invalid::ipv6]/path",
        "https://user:s3cr3t@::1/path",
        "https://user:s3cr3t@/path",
        "https://user:s3cr3t@",
        "http:user:s3cr3t@host/path",
        "user:s3cr3t@host:/path",
        "user:s3cr3t@host/x://y",
        "https:user:s3cr3t@host/x://y",
        "mailto:user:s3cr3t@host/https://other",
        "user1:s3cr3t@host1/https://user2:s3cr3t@host2/path",
        # Compound slash/backslash + scheme prefixes & clipboard share text with '@'
        "//https://user:s3cr3t@host/path",
        "///https://user:s3cr3t@host/path",
        "//https:/user:s3cr3t@host/path",
        "///https:/user:s3cr3t@host/path",
        "/\\https://user:s3cr3t@host/path",
        "\\/https://user:s3cr3t@host/path",
        "\\\\https:/user:s3cr3t@host/path",
        "\\\\https://user:s3cr3t@host/path",
        "\\\\\\https://user:s3cr3t@host/path",
        "/https:/user:s3cr3t@host/path",
        "/https://user:s3cr3t@host/path",
        "foo@bar https:/user:s3cr3t@host/path",
        # Path-embedded & WHATWG-backslash nested URLs and double-@ segments
        "a://[bad/c://user:s3cr3t@host/path",
        "https://evil.example/https://user:s3cr3t@host/path",
        "blob:https://origin/https://user:s3cr3t@host/path",
        "https://evil.example//user:s3cr3t@host/path",
        "https://evil.example/http:/user:s3cr3t@host/path",
        "https://foo.example\\https://user:s3cr3t@host/path",
        "https://[::1]/@user:s3cr3t@host",
        "https://user1:s3cr3t@host1\\https://user2:s3cr3t@host2/path",
        "//user1:s3cr3t@host1/https://user2:s3cr3t@host2/path",
        "foo:bar:baz/user:s3cr3t@host",
        # ANSI sequences consuming or embedding the '@' delimiter
        "https://s3cr3t_tok\x1b@host/path",
        "https://user:s3cr3t\x1b@host/path",
        "https:///user:s3cr3t\x1b@host/path",
        "https:///user:s3cr3t\x1b[1@host/path",
        "https:///user:s3cr3t\x9b1@host/path",
        "https://user:s3cr3t\x1b@[::1/path",
        "https://s3cr3t_tok\x1b]0;decoy@host\x07/path",
        "https://user:s3cr3t\x90foo@bar\x9c/path",
        # 8-bit C1 DCS/SOS/PM/APC payloads & BiDi ALM
        "https://\x90s3cr3t_dcs\x9chost/path",
        "https://\x98s3cr3t_sos\x9chost/path",
        "https://\x9es3cr3t_pm\x9chost/path",
        "https://\x9fs3cr3t_apc\x9chost/path",
        "\u061chttps:/user:s3cr3t@host/path",
        # Truncation-boundary (>2048 chars & >128-char path) userinfo padding
        "https:///user:s3cr3t_" + ("a" * 2040) + "@host/path",
        "https://s3cr3t_" + ("a" * 2040) + "@host/path",
        "https://evil.example/https://user:s3cr3t_" + ("a" * 130) + "@host/path",
        "https://evil.example/https://user:s3cr3t_" + ("a" * 2040) + "@host/path",
        "s3cr3t_" + ("a" * 2040) + "@host",
        "https://user:s3cr3t" + ("\x00" * 2040) + "@host/path",
        # Unterminated / truncated OSC, DCS, C1, CSI-?, and BOM-split CSI carrying decoy '?' before byte-2048 cutoff
        "https://s3cr3t_tok\x1b]0;foo?bar" + ("a" * 2040) + "\x07@host/path",
        "https:///user:s3cr3t\x1b]0;foo?bar" + ("a" * 2040) + "\x07@host/path",
        "https://s3cr3t_tok\x1b]0;foo?bar\x1b[31m" + ("a" * 2040) + "@host/path",
        "https://s3cr3t_tok\x9d0;foo?bar" + ("a" * 2040) + "\x9c@host/path",
        "https://s3cr3t_tok\x1bPfoo?bar" + ("a" * 2040) + "\x1b\\@host/path",
        "https://s3cr3t_tok\x90foo?bar" + ("a" * 2040) + "\x9c@host/path",
        "https://s3cr3t_tok\x1b[?" + ("0" * 2040) + "h@host/path",
        "https://s3cr3t_tok\x9b?" + ("0" * 2040) + "h@host/path",
        "https://s3cr3t_tok\x1b\ufeff[?" + ("0" * 2040) + "h@host/path",
        "https://s3cr3t_tok\x1b[" + (" " * 17) + "?foo" + ("a" * 2040) + "@host/path",
        "https://s3cr3t_tok\x1b[" + (" " * 17) + "/bar" + ("a" * 2040) + "@host/path",
        "https://s3cr3t_tok\x1bPfoo\x1bbar?baz" + ("a" * 2040) + "@host/path",
        "https://s3cr3t_tok\x1bPfoo\x1bbar/baz" + ("a" * 2040) + "@host/path",
        # Short-URL (<=2048 chars) ECMA-48 nF/Fp, CSI csi_ignore, BEL/ST-split CSI, inner-ESC OSC/DCS, and Unicode Cf/CGJ bypasses
        "https://s3cr3t_tok\x1b/m@host/path",
        "https://s3cr3t_tok\x1b?@host/path",
        "https://s3cr3t_tok\x1b#8@host/path",
        "https://s3cr3t_tok\x1b(?@host/path",
        "https://s3cr3t_tok\x1b(/x@host/path",
        "https://s3cr3t_tok\x1b(\x07?@host/path",
        "https://s3cr3t_tok\x1b[0 0?foo@host/path",
        "https://s3cr3t_tok\x1b[0 0/foo@host/path",
        "https://s3cr3t_tok\x9b0 0?foo@host/path",
        "https://s3cr3t_tok\x9b0 0/foo@host/path",
        "https://s3cr3t_tok\x1bPfoo\x1b/bar\x1b\\@host/path",
        "https://s3cr3t_tok\x1bPfoo\x1b?bar\x1b\\@host/path",
        "https://s3cr3t_tok\x1b]0;foo\x1b/bar\x07@host/path",
        "https://s3cr3t_tok\x1b]0;foo\x1b?bar\x07@host/path",
        "https://s3cr3t_tok\x1bPfoo\x1bbar?baz\x1b\\@host/path",
        "https://s3cr3t_tok\x1bPfoo\x1bbar/baz\x1b\\@host/path",
        "https://s3cr3t_tok\x1b[\x07?0h@host/path",
        "https://s3cr3t_tok\x1b[\x07/foo@host/path",
        "https://s3cr3t_tok\x1b[\x9c?0h@host/path",
        "https://s3cr3t_tok\x1b[\x9c/foo@host/path",
        "https://s3cr3t_tok\x1b\x07[?0h@host/path",
        "https://s3cr3t_tok\x1b\x9c[?0h@host/path",
        "https://s3cr3t_tok\x9d0;foo\x1bbar/baz\x9c@host/path",
        "https://s3cr3t_tok\x90foo\x1bbar/baz\x9c@host/path",
        "https://s3cr3t_tok\x9d0;foo\x1bbar?baz\x9c@host/path",
        "https://s3cr3t_tok\x90foo\x1bbar?baz\x9c@host/path",
        "https://s3cr3t_tok\x1b\u00ad[?0h@host/path",
        "https://s3cr3t_tok\x1b\U000e0020[?0h@host/path",
        "https://s3cr3t_tok\x1b\u034f[?0h@host/path",
        "https://s3cr3t_tok\x1b\u180e[?0h@host/path",
        "https://user:s3cr3t@[fe80::1%25eth0]/path?q=1#f",
        "\u3000https://user:s3cr3t\u00a0@host/path?q=1#f",
        # ANSI escapes consuming '?' or '#' query/fragment delimiters (CSI, nF/Fp, OSC, DCS) must never leak secrets
        "https://maps.google.com/place\x1b[?api_key=s3cr3t_query",
        "https://example.com/callback\x1b[#access_token=s3cr3t_frag",
        "https://example.com/place\x1b[?@&api_key=s3cr3t_query",
        "https://maps.google.com/place\x1b?api_key=s3cr3t_query",
        "https://example.com/callback\x1b#access_token=s3cr3t_frag",
        "https://maps.google.com/place\x1b]0;x?api_key=s3cr3t_query\x07&extra=s3cr3t_extra",
        "https://maps.google.com/place\x1bP?api_key=s3cr3t_query\x1b\\&extra=s3cr3t_extra",
        "https://s3cr3t_tok\x1b[?25l@evil.com/path",
    ]

    for vector in malformed_userinfo_vectors:
        cleaned = link_resolver._sanitize_log_url(vector)
        assert "s3cr3t" not in cleaned, f"userinfo leaked for {vector!r} -> {cleaned!r}"
        assert "user:" not in cleaned, f"username leaked for {vector!r} -> {cleaned!r}"
        assert "CORP" not in cleaned, f"domain user leaked for {vector!r} -> {cleaned!r}"
        assert "alice" not in cleaned, f"domain user leaked for {vector!r} -> {cleaned!r}"
        assert "q=1" not in cleaned, f"query leaked for {vector!r} -> {cleaned!r}"
        assert "#f" not in cleaned, f"fragment leaked for {vector!r} -> {cleaned!r}"
        assert "pi_key" not in cleaned, f"query key leaked for {vector!r} -> {cleaned!r}"
        assert "ccess_token" not in cleaned, f"fragment token leaked for {vector!r} -> {cleaned!r}"
        for forbidden in ("\r", "\n", "\x1b", "\x00", "\x90", "\x98", "\x9b", "\x9c", "\x9d", "\x9e", "\x9f", "\ufeff", "\u00ad", "\u034f", "\u061c", "\u180e", "\u200b", "\u202e", "\U000e0020", " "):
            assert forbidden not in cleaned, f"control/space {forbidden!r} leaked for {vector!r} -> {cleaned!r}"

    # 8-bit C1 DCS/SOS/PM/APC, 7-bit OSC+C1 ST, ECMA-48 RIS/nF/Fp, NUL-in-CSI & Unicode Cf/Tag stripping in _sanitize_log_text
    cleaned_c1_text = link_resolver._sanitize_log_text(
        "\ufeff\u061c\u200e\u200f\x90DCS_LEAK\x9c\x98SOS_LEAK\x9c\x9ePM_LEAK\x9c\x9fAPC_LEAK\x9cSafe Title"
    )
    assert cleaned_c1_text == "Safe Title"
    assert link_resolver._sanitize_log_text("hello\x1b]0;PWNED\x9cworld") == "hello world"
    assert link_resolver._sanitize_log_text("\x1bcPWNED\x1b(0hello\x1b7world") == "PWNED hello world"
    assert link_resolver._sanitize_log_text("\x1b[\x0031mALERT\x1b[0m") == "ALERT"
    assert link_resolver._sanitize_log_text("safe\u00ad\U000e0001\U000e0041title") == "safetitle"

    # Standalone helper guard: leading whitespace passed directly to _strip_authority_userinfo
    assert "s3cr3t" not in link_resolver._strip_authority_userinfo("  https:/user:s3cr3t@host/path")
    assert "s3cr3t" not in link_resolver._strip_authority_userinfo("\t///user:s3cr3t@host/path")
    assert "s3cr3t" not in link_resolver._strip_authority_userinfo("//https://user:s3cr3t@host/path")

    # End-to-end verification through resolve_google_maps_link structured log sink
    monkeypatch.chdir(tmp_path)
    mock_tracer = MagicMock()
    mock_tracer.trace_full_chain_smart = AsyncMock(
        return_value={"final_url": "\ufeffhttps:/CORP\\alice:s3cr3t@maps.example.com/place/x?token=leak#frag"}
    )
    with caplog.at_level(logging.INFO, logger="ryan-travel-api"), \
         patch.object(link_resolver, "get_smart_tracer", return_value=mock_tracer), \
         patch.object(link_resolver, "resolve_via_gas", new_callable=AsyncMock, return_value=None), \
         patch("services.geocode_service.geocode_place", new_callable=AsyncMock, return_value=None), \
         patch.object(
             link_resolver,
             "fetch_og_metadata",
             new_callable=AsyncMock,
             return_value={"title": "\ufeff\u202eSafe Place", "image": None, "description": None, "site_name": None},
         ):
        await link_resolver.resolve_google_maps_link("https://maps.app.goo.gl/TestMalformedUserinfo")

    assert not (tmp_path / "semantic_fallback_audit.log").exists()
    audit_records = [
        r for r in caplog.records
        if r.name == "ryan-travel-api" and "semantic_fallback_no_coords" in r.getMessage()
    ]
    assert len(audit_records) == 1
    msg = audit_records[0].getMessage()
    assert "s3cr3t" not in msg
    assert "CORP" not in msg
    assert "alice" not in msg
    assert "token=leak" not in msg
    assert "\ufeff" not in msg
    assert "\u202e" not in msg
    m_malformed = re.search(r"url=(\S+) title=(.*)$", msg)
    assert m_malformed is not None
    assert m_malformed.group(1) == "https:/maps.example.com/place/x"
    assert m_malformed.group(2) == "Safe Place"

    # Bounded O(N) performance guard against pathological ReDoS payloads
    for pathological in (
        "a : " * 512 + "x",
        ": " * 1024 + "x",
        "a:" * 1024 + "x",
        "/" + " " * 2046 + "x",
        "\x1b]" + "a" * 2045,
        "\x1b]a" * 682,
        "\x1b" + "\x07" * 2047,
        "\x1b" + "(" * 2047,
        "\x1b]" + "\x1b" * 2046,
        "\x9d" + "a" * 2045,
        "\x9da" * 1024,
        "\x90\x98\x9e\x9f" * 512,
        "a@" * 1024,
    ):
        assert "\x1b" not in link_resolver._sanitize_log_url(pathological)
        assert "\x1b" not in link_resolver._sanitize_log_text(pathological)


@pytest.mark.asyncio
async def test_benign_sanitize_log_url_preserves_paths_coords_and_maps_urls(tmp_path, monkeypatch, caplog):
    """Mantis Block G Benign Control: legitimate relative/Google Maps URLs and coord-resolved links remain intact."""
    benign_cases = [
        ("/maps/place/Tokyo/@35.68,139.76,17z", "/maps/place/Tokyo/@35.68,139.76,17z"),
        ("/maps/place/Cafe:1/@35.68,139.76", "/maps/place/Cafe:1/@35.68,139.76"),
        ("maps/place/Cafe:1/@35.68,139.76", "maps/place/Cafe:1/@35.68,139.76"),
        (
            "https://maps.google.com/maps/place/Tokyo/@35.68,139.76,17z?hl=zh-TW",
            "https://maps.google.com/maps/place/Tokyo/@35.68,139.76,17z",
        ),
        (
            "https://maps.google.com/maps/place/Tokyo/@35.68,139.76,17z?q=" + ("a" * 2500),
            "https://maps.google.com/maps/place/Tokyo/@35.68,139.76,17z",
        ),
        (
            "https://www.google.com/maps/place/Kyoto+Station?entry=ttu",
            "https://www.google.com/maps/place/Kyoto+Station",
        ),
        (
            "//www.google.com/maps/place/Tokyo/@35.68,139.76,17z",
            "//www.google.com/maps/place/Tokyo/@35.68,139.76,17z",
        ),
        (
            "http://[2001:db8::1]/maps/place/@35.68,139.76?q=1",
            "http://[2001:db8::1]/maps/place/@35.68,139.76",
        ),
        (
            "http://[fe80::1%25eth0]/maps/place/Tokyo?hl=ja",
            "http://[fe80::1%25eth0]/maps/place/Tokyo",
        ),
        (
            "https://maps.google.com/maps/place/東京鐵塔/@35.6586,139.7454?hl=zh-TW",
            "https://maps.google.com/maps/place/東京鐵塔/@35.6586,139.7454",
        ),
    ]
    for raw_url, expected in benign_cases:
        assert link_resolver._sanitize_log_url(raw_url) == expected
    # ZWJ emoji sequences and CJK/Japanese titles remain intact in _sanitize_log_text while Cf/BiDi/BOM controls are stripped
    assert link_resolver._sanitize_log_text("Tokyo \U0001f468\u200d\U0001f469\u200d\U0001f467") == "Tokyo \U0001f468\u200d\U0001f469\u200d\U0001f467"
    assert link_resolver._sanitize_log_text("東京タワー・伏見稲荷大社") == "東京タワー・伏見稲荷大社"

    # Resolved coordinates must succeed and produce 0 semantic_fallback_no_coords audit logs
    monkeypatch.chdir(tmp_path)
    with caplog.at_level(logging.INFO, logger="ryan-travel-api"), \
         patch.object(
             link_resolver,
             "fetch_og_metadata",
             new_callable=AsyncMock,
             return_value={"title": "Shibuya Crossing", "image": None, "description": None, "site_name": "Google Maps"},
         ), \
         patch("services.geocode_service.reverse_geocode_with_photon", new_callable=AsyncMock, return_value=None):
        res = await link_resolver.resolve_google_maps_link(
            "https://maps.google.com/maps/place/Shibuya+Crossing/@35.6594945,139.7005536,17z"
        )
    assert res["lat"] == pytest.approx(35.6594945)
    assert res["lng"] == pytest.approx(139.7005536)
    assert not any("semantic_fallback_no_coords" in r.getMessage() for r in caplog.records)
    assert not (tmp_path / "semantic_fallback_audit.log").exists()



