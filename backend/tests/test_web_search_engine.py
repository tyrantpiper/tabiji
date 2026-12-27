import pytest
from unittest.mock import AsyncMock, MagicMock, patch
import httpx

from services.web_search_engine import (
    unwrap_ddg_redirect,
    is_safe_external_url,
    execute_web_search,
    fetch_jina_reader,
    _search_ddg_html_fallback,
)


def test_unwrap_ddg_redirect():
    # 1. DDG tracker redirect URL
    wrapped = "//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.tokyo-skytree.jp%2F&rut=123"
    assert unwrap_ddg_redirect(wrapped) == "https://www.tokyo-skytree.jp/"

    # 2. Fully qualified DDG tracker redirect URL
    wrapped_full = "https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpath%3Fa%3D1&rut=xyz"
    assert unwrap_ddg_redirect(wrapped_full) == "https://example.com/path?a=1"

    # 3. Direct URL without wrapping
    direct = "https://example.com/direct-link"
    assert unwrap_ddg_redirect(direct) == direct

    # 4. Empty or invalid input
    assert unwrap_ddg_redirect("") == ""
    assert unwrap_ddg_redirect("not-a-url") == "not-a-url"


def test_is_safe_external_url():
    # 1. Valid public HTTP/HTTPS URLs
    assert is_safe_external_url("https://www.tokyo-skytree.jp/") is True
    assert is_safe_external_url("http://example.com/page") is True

    # 2. Loopback and localhost (SSRF protection)
    assert is_safe_external_url("http://localhost:8008/api") is False
    assert is_safe_external_url("http://127.0.0.1:8000/secret") is False
    assert is_safe_external_url("http://0.0.0.0:80/") is False
    assert is_safe_external_url("http://[::1]/") is False

    # 3. Private / Cloud Metadata IP addresses (RFC1918 & AWS/GCP metadata)
    assert is_safe_external_url("http://192.168.1.1/admin") is False
    assert is_safe_external_url("http://10.0.0.1/") is False
    assert is_safe_external_url("http://172.16.0.1/") is False
    assert is_safe_external_url("http://169.254.169.254/latest/meta-data") is False

    # 4. Unsupported or dangerous protocols
    assert is_safe_external_url("file:///etc/passwd") is False
    assert is_safe_external_url("ftp://example.com/file") is False
    assert is_safe_external_url("javascript:alert(1)") is False
    assert is_safe_external_url("") is False


@pytest.mark.asyncio
async def test_execute_web_search_empty():
    results = await execute_web_search("   ")
    assert results == []


@pytest.mark.asyncio
async def test_execute_web_search_ddgs_success():
    mock_items = [
        {
            "title": "東京晴空塔 TOKYO SKYTREE",
            "href": "https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.tokyo-skytree.jp%2F&rut=1",
            "body": "營業時間：10:00 - 21:00，最終入場 20:00。"
        }
    ]

    mock_ddgs_instance = MagicMock()
    mock_ddgs_instance.text.return_value = mock_items
    mock_ddgs_instance.__enter__.return_value = mock_ddgs_instance
    mock_ddgs_instance.__exit__.return_value = None

    with patch("ddgs.DDGS", return_value=mock_ddgs_instance):
        results = await execute_web_search("晴空塔 營業時間")
        assert len(results) == 1
        assert results[0]["title"] == "東京晴空塔 TOKYO SKYTREE"
        assert results[0]["url"] == "https://www.tokyo-skytree.jp/"
        assert "10:00" in results[0]["snippet"]
        backend_arg = mock_ddgs_instance.text.call_args.kwargs.get("backend", "")
        assert "google" not in [b.strip() for b in backend_arg.split(",") if b.strip()]


@pytest.mark.asyncio
async def test_execute_web_search_fallback_on_ddgs_error():
    mock_fallback_results = [
        {
            "title": "備援端點結果",
            "url": "https://example.com/fallback",
            "snippet": "靜態端點搜尋內容"
        }
    ]

    with patch("ddgs.DDGS", side_effect=Exception("DDGS Cloud IP Block")):
        with patch("services.web_search_engine._search_cloudflare_edge", new_callable=AsyncMock) as mock_cf:
            mock_cf.return_value = []
            with patch("services.web_search_engine._search_ddg_html_fallback", new_callable=AsyncMock) as mock_html:
                mock_html.return_value = mock_fallback_results
                results = await execute_web_search("東京美食推薦")
                assert results == mock_fallback_results
                mock_cf.assert_called_once()
                mock_html.assert_called_once()


@pytest.mark.asyncio
async def test_fetch_jina_reader_ssrf_guard():
    # Private IP must be rejected immediately without calling external HTTP
    result = await fetch_jina_reader("http://127.0.0.1:8000/internal")
    assert result["status"] == "error"
    assert result["error_code"] == "INVALID_URL"
    assert result["markdown"] == ""


@pytest.mark.asyncio
async def test_fetch_jina_reader_success():
    mock_response = MagicMock(spec=httpx.Response)
    mock_response.status_code = 200
    mock_response.text = "# 東京晴空塔\n\n最新營業時間為 10:00 至 21:00。"

    with patch("services.web_search_engine.get_search_client") as mock_get_client:
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_response
        mock_get_client.return_value = mock_client

        result = await fetch_jina_reader("https://www.tokyo-skytree.jp/")
        assert result["status"] == "success"
        assert result["url"] == "https://www.tokyo-skytree.jp/"
        assert "東京晴空塔" in result["markdown"]


@pytest.mark.asyncio
async def test_fetch_jina_reader_401_graceful_fallback():
    mock_response = MagicMock(spec=httpx.Response)
    mock_response.status_code = 401
    mock_response.text = "Unauthorized - ASN reputation"

    with patch("services.web_search_engine.get_search_client") as mock_get_client:
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_response
        mock_get_client.return_value = mock_client

        result = await fetch_jina_reader("https://www.tokyo-skytree.jp/")
        assert result["status"] == "error"
        assert result["error_code"] == "READER_UNAVAILABLE"
        assert "搜尋摘要" in result["message"]
        assert result["markdown"] == ""


@pytest.mark.asyncio
async def test_fetch_jina_reader_timeout_graceful_fallback():
    with patch("services.web_search_engine.get_search_client") as mock_get_client:
        mock_client = AsyncMock()
        mock_client.get.side_effect = httpx.TimeoutException("Connection timed out")
        mock_get_client.return_value = mock_client

        result = await fetch_jina_reader("https://www.tokyo-skytree.jp/")
        assert result["status"] == "error"
        assert result["error_code"] == "TIMEOUT"
        assert "過慢" in result["message"]
        assert result["markdown"] == ""


@pytest.mark.asyncio
async def test_execute_web_search_cloudflare_edge_success():
    mock_cf_results = [
        {
            "title": "Cloudflare 邊緣結果",
            "url": "https://example.com/cf-edge",
            "snippet": "來自 Cloudflare Worker 的搜尋摘要"
        }
    ]

    with patch("services.web_search_engine._sync_ddgs_call", side_effect=Exception("DDGS 403")):
        with patch("services.web_search_engine._search_cloudflare_edge", new_callable=AsyncMock) as mock_cf:
            mock_cf.return_value = mock_cf_results
            results = await execute_web_search("東京景點推薦")
            assert results == mock_cf_results
            mock_cf.assert_called_once()


@pytest.mark.asyncio
async def test_execute_web_search_wikipedia_fallback_success():
    mock_wiki_results = [
        {
            "title": "東京 (維基百科)",
            "url": "https://zh.wikipedia.org/wiki/東京",
            "snippet": "關於 東京 的開放百科條目詳細資訊"
        }
    ]

    with patch("services.web_search_engine._sync_ddgs_call", side_effect=Exception("DDGS 403")):
        with patch("services.web_search_engine._search_cloudflare_edge", new_callable=AsyncMock) as mock_cf:
            mock_cf.return_value = []
            with patch("services.web_search_engine._search_ddg_html_fallback", new_callable=AsyncMock) as mock_html:
                mock_html.return_value = []
                with patch("services.web_search_engine._search_wikipedia_fallback", new_callable=AsyncMock) as mock_wiki:
                    mock_wiki.return_value = mock_wiki_results
                    results = await execute_web_search("東京")
                    assert results == mock_wiki_results
                    mock_wiki.assert_called_once()


@pytest.mark.asyncio
async def test_c3_prod_edge_http_200_empty_skips_duplicate_tier4_wiki(monkeypatch, capsys):
    """C3: Production + CF Edge HTTP 200 structured empty {results:[], source:'none'} skips duplicate Tier 4 Wiki."""
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CF_WORKER_SEARCH_URL", "https://edge-search.example.workers.dev")
    monkeypatch.setenv("CF_PROXY_SECRET", "test-secret")

    mock_resp = MagicMock(spec=httpx.Response)
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"results": [], "source": "none"}

    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp

    with patch("services.web_search_engine.get_search_client", return_value=mock_client):
        with patch("services.web_search_engine._search_wikipedia_fallback", new_callable=AsyncMock) as mock_wiki:
            mock_wiki.return_value = [{"title": "Should Not Run", "url": "https://zh.wikipedia.org/wiki/X", "snippet": "x"}]
            results = await execute_web_search("金閣寺")
            assert results == []
            mock_wiki.assert_not_called()

    captured = capsys.readouterr().out
    assert "Tier2 status=200 source=none count=0" in captured
    assert "Tier4 Wikipedia skipped" in captured


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "case_name,status_code,json_payload,raise_exc",
    [
        ("http_503", 503, None, None),
        ("timeout", None, None, httpx.TimeoutException("edge timeout")),
        ("root_path_health_json", 200, {"status": "Tabidachi Search Proxy Ready"}, None),
        ("blank_source", 200, {"results": [], "source": "   "}, None),
        ("non_json_200", 200, ValueError("not json"), None),
        ("non_list_results", 200, {"results": "invalid", "source": "none"}, None),
    ],
)
async def test_c3_prod_edge_failure_or_malformed_200_retains_tier4_wiki(
    monkeypatch, case_name, status_code, json_payload, raise_exc
):
    """C3: 503, timeout, root-path JSON, blank source, or non-JSON 200 MUST retain Tier 4 Wikipedia fallback."""
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CF_WORKER_SEARCH_URL", "https://edge-search.example.workers.dev")
    monkeypatch.setenv("CF_PROXY_SECRET", "test-secret")

    mock_client = AsyncMock()
    if raise_exc is not None:
        mock_client.get.side_effect = raise_exc
    else:
        mock_resp = MagicMock(spec=httpx.Response)
        mock_resp.status_code = status_code
        if isinstance(json_payload, Exception):
            mock_resp.json.side_effect = json_payload
        else:
            mock_resp.json.return_value = json_payload
        mock_client.get.return_value = mock_resp

    expected_wiki = [{"title": f"Wiki {case_name}", "url": "https://zh.wikipedia.org/wiki/Kyoto", "snippet": "ok"}]
    with patch("services.web_search_engine.get_search_client", return_value=mock_client):
        with patch("services.web_search_engine._search_wikipedia_fallback", new_callable=AsyncMock) as mock_wiki:
            mock_wiki.return_value = expected_wiki
            results = await execute_web_search(f"清水寺 {case_name}")
            assert results == expected_wiki
            mock_wiki.assert_called_once()


@pytest.mark.asyncio
async def test_c3_edge_skips_non_dict_result_elements_safely(monkeypatch):
    """C3: Non-dict items inside results list are skipped without raising AttributeError."""
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CF_WORKER_SEARCH_URL", "https://edge-search.example.workers.dev")
    monkeypatch.setenv("CF_PROXY_SECRET", "test-secret")

    mock_resp = MagicMock(spec=httpx.Response)
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "source": "tavily",
        "results": [
            "bad-string-item",
            None,
            123,
            {"title": "Good", "snippet": "Valid", "url": "https://example.com/good"},
        ],
    }
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp

    with patch("services.web_search_engine.get_search_client", return_value=mock_client):
        with patch("services.web_search_engine.is_safe_url_async", new_callable=AsyncMock, return_value=True):
            results = await execute_web_search("嵐山")
            assert len(results) == 1
            assert results[0]["url"] == "https://example.com/good"


@pytest.mark.asyncio
async def test_c3_monkeypatched_search_cloudflare_edge_preserves_tier4_compat(monkeypatch):
    """C3: Legacy tests monkeypatching _search_cloudflare_edge directly remain backward-compatible."""
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CF_WORKER_SEARCH_URL", "https://edge-search.example.workers.dev")
    monkeypatch.setenv("CF_PROXY_SECRET", "test-secret")

    expected_wiki = [{"title": "淺草寺 (維基百科)", "url": "https://zh.wikipedia.org/wiki/淺草寺", "snippet": "ok"}]
    with patch("services.web_search_engine._search_cloudflare_edge", new_callable=AsyncMock) as mock_cf:
        mock_cf.return_value = []
        with patch("services.web_search_engine._search_wikipedia_fallback", new_callable=AsyncMock) as mock_wiki:
            mock_wiki.return_value = expected_wiki
            results = await execute_web_search("淺草寺")
            assert results == expected_wiki
            mock_cf.assert_called_once()
            mock_wiki.assert_called_once()


@pytest.mark.asyncio
async def test_c3_all_non_dict_edge_results_retains_tier4_wiki_fallback(monkeypatch, capsys):
    """Stage 3 Sentinel: Non-empty edge results with zero valid dict items must return ([], False) and allow Tier 4 Wiki fallback."""
    from services import web_search_engine as wse

    wse._WEB_SEARCH_CACHE.clear()
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CF_WORKER_SEARCH_URL", "https://edge-search.example.workers.dev")
    monkeypatch.setenv("CF_PROXY_SECRET", "test-secret")

    mock_resp = MagicMock(spec=httpx.Response)
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "source": "cf_edge",
        "results": ["not-a-dict", 123, None],
    }
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp

    expected_wiki = [
        {
            "title": "清水寺 (維基百科)",
            "snippet": "京都著名古剎",
            "url": "https://zh.wikipedia.org/wiki/清水寺",
        }
    ]
    with patch("services.web_search_engine.get_search_client", return_value=mock_client):
        edge_results, edge_ok = await wse._search_cloudflare_edge_with_status("清水寺", max_results=3)
        assert edge_results == []
        assert edge_ok is False
        out = capsys.readouterr().out
        assert "Tier2 status=200 source=unexpected_result_items count=0" in out

        with patch("services.web_search_engine._search_wikipedia_fallback", new_callable=AsyncMock) as mock_wiki:
            mock_wiki.return_value = expected_wiki
            final_results = await execute_web_search("清水寺", max_results=3)
            assert final_results == expected_wiki
            mock_wiki.assert_awaited_once()


