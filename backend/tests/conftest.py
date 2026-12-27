import os
import sys
import pytest

# 🛡️ 全域測試環境隔離：在任何測試模組 import `main`（觸發 `load_dotenv()`）或
# `services.web_search_engine`（讀取預設 CF Worker URL）之前，將線上 Supabase 與
# Cloudflare Search Proxy 連線變數鎖定為空字串（`load_dotenv(override=False)` 不會覆蓋已存在之空字串）。
_ISOLATED_PROD_ENV_VARS = (
    "SUPABASE_URL",
    "SUPABASE_KEY",
    "CF_WORKER_SEARCH_URL",
    "CF_PROXY_SECRET",
)
for _env_key in _ISOLATED_PROD_ENV_VARS:
    os.environ[_env_key] = ""


def _clear_supabase_state_for_testing() -> None:
    """Close/clear fallback Supabase pools and any leaked `app.state.supabase` (including dual `backend.*` imports)."""
    for deps_name in ("utils.deps", "backend.utils.deps"):
        deps_mod = sys.modules.get(deps_name)
        reset_fn = getattr(deps_mod, "__reset_supabase_fallback_for_testing", None)
        if callable(reset_fn):
            reset_fn()
    for main_name in ("main", "backend.main"):
        main_mod = sys.modules.get(main_name)
        mod_app = getattr(main_mod, "app", None)
        state = getattr(mod_app, "state", None)
        if state is not None and getattr(state, "supabase", None) is not None:
            http_client = getattr(state, "supabase_http_client", None)
            if http_client is not None:
                try:
                    http_client.close()
                except Exception:
                    pass
                state.supabase_http_client = None
            state.supabase = None


@pytest.fixture(autouse=True)
def _isolate_prod_supabase_and_cf_env(monkeypatch):
    """
    Globally isolate production Supabase and Cloudflare Search Proxy config from `backend/.env`
    and `web_search_engine` module-level defaults across every test, while allowing individual
    tests to opt into mock endpoints via `monkeypatch.setenv(...)` or `app.dependency_overrides`.
    """
    from services import web_search_engine  # noqa: F401
    from utils import deps as _deps  # noqa: F401

    for key in _ISOLATED_PROD_ENV_VARS:
        monkeypatch.setenv(key, "")
    for wse_name in ("services.web_search_engine", "backend.services.web_search_engine"):
        wse_mod = sys.modules.get(wse_name)
        if wse_mod is not None:
            monkeypatch.setattr(wse_mod, "CF_WORKER_SEARCH_URL", "")
            monkeypatch.setattr(wse_mod, "CF_PROXY_SECRET", "")
    _clear_supabase_state_for_testing()
    yield
    _clear_supabase_state_for_testing()


@pytest.fixture(autouse=True)
def _prevent_accidental_prod_supabase_in_agents(monkeypatch):
    """
    Prevent unit tests that do not explicitly override `get_supabase`
    from reading/writing production Supabase `agent_fallback_tasks` via `.env`.
    """
    from main import app
    from utils.deps import get_supabase
    import routers.agents as agents_router

    orig_resolve = agents_router._resolve_supabase

    def _safe_resolve(request=None):
        if get_supabase in app.dependency_overrides:
            return orig_resolve(request)
        if request is not None:
            req_app = getattr(request, "app", None)
            overrides = getattr(req_app, "dependency_overrides", None)
            if isinstance(overrides, dict) and get_supabase in overrides:
                return orig_resolve(request)
        return None

    monkeypatch.setattr(agents_router, "_resolve_supabase", _safe_resolve)


@pytest.fixture(autouse=True)
def _isolate_agents_live_research_network(monkeypatch):
    """
    Per-leaf network isolation for Deep Research v2 live news & web search:
    - Isolates `agents_router.fetch_google_news_rss` and `agents_router.execute_web_search` independently.
    - Passes through a leaf ONLY when that leaf (or its underlying `web_search_engine` target) is explicitly
      overridden by a test.
    - When neither leaf is overridden, short-circuits `_fetch_live_research_intelligence` before calling
      `_build_research_news_query` so existing offline tests never leak network requests or consume
      `mock_client.aio.models.generate_content.side_effect`.
    """
    import routers.agents as agents_router
    from services import web_search_engine

    orig_fetch_intel = agents_router._fetch_live_research_intelligence
    orig_wse_rss = web_search_engine.fetch_google_news_rss
    orig_wse_web = web_search_engine.execute_web_search
    orig_wse_client = web_search_engine.get_search_client

    async def _guarded_rss(*args, **kwargs):
        if (
            web_search_engine.fetch_google_news_rss is not orig_wse_rss
            or web_search_engine.get_search_client is not orig_wse_client
        ):
            return await web_search_engine.fetch_google_news_rss(*args, **kwargs)
        return []

    async def _guarded_web(*args, **kwargs):
        if web_search_engine.execute_web_search is not orig_wse_web:
            return await web_search_engine.execute_web_search(*args, **kwargs)
        return []

    def _is_rss_overridden() -> bool:
        return (
            agents_router.fetch_google_news_rss is not _guarded_rss
            or web_search_engine.fetch_google_news_rss is not orig_wse_rss
            or web_search_engine.get_search_client is not orig_wse_client
        )

    def _is_web_overridden() -> bool:
        return (
            agents_router.execute_web_search is not _guarded_web
            or web_search_engine.execute_web_search is not orig_wse_web
        )

    async def _guarded_fetch_intel(*args, **kwargs):
        if not _is_rss_overridden() and not _is_web_overridden():
            return "", []
        return await orig_fetch_intel(*args, **kwargs)

    monkeypatch.setattr(agents_router, "fetch_google_news_rss", _guarded_rss)
    monkeypatch.setattr(agents_router, "execute_web_search", _guarded_web)
    monkeypatch.setattr(agents_router, "_fetch_live_research_intelligence", _guarded_fetch_intel)


@pytest.fixture(autouse=True)
def _isolate_live_weather_network(monkeypatch):
    """
    Prevent accidental live Open-Meteo HTTP calls in offline test suites.
    Passes through ONLY when a test explicitly monkeypatches `weather_service.get_weather_client`
    or replaces `weather_service.fetch_open_meteo_weather` directly.
    """
    from services import weather_service

    orig_fetch = weather_service.fetch_open_meteo_weather
    orig_get_client = weather_service.get_weather_client

    async def _guarded_fetch(*args, **kwargs):
        if weather_service.get_weather_client is not orig_get_client:
            return await orig_fetch(*args, **kwargs)
        return None

    monkeypatch.setattr(weather_service, "fetch_open_meteo_weather", _guarded_fetch)


@pytest.fixture(autouse=True)
def _isolate_web_search_and_gas_caches():
    """Reset module-level caches, route state, flight pricing, Overpass cooldown, and GAS dead caches between tests."""
    from services.web_search_engine import __reset_web_search_cache_for_testing
    from services.link_resolver import __reset_link_resolver_caches_for_testing
    from services.flight_pricing_service import __reset_flight_pricing_for_testing
    from routers.travel_data import __reset_travel_data_cache_for_testing
    from services.poi_service import __reset_overpass_state_for_testing
    from routers.route import __reset_route_state_for_testing
    from routers.users import __reset_user_profile_rate_limits_for_testing
    from services.model_manager import __reset_circuit_state_for_testing
    from services.memory_service import __reset_memory_cache_for_testing
    from services.holiday_service import __reset_holiday_service_for_testing
    from services.weather_service import __reset_weather_service_for_testing
    from routers.mcp import __reset_mcp_oauth_caches_for_testing
    from services import geocode_service
    from utils.limiter import limiter

    def _reset_limiter_buckets() -> None:
        storage = getattr(limiter, "_storage", None)
        reset_fn = getattr(storage, "reset", None)
        if callable(reset_fn):
            reset_fn()

    __reset_web_search_cache_for_testing()
    __reset_link_resolver_caches_for_testing()
    __reset_flight_pricing_for_testing()
    __reset_travel_data_cache_for_testing()
    __reset_overpass_state_for_testing()
    __reset_route_state_for_testing()
    __reset_user_profile_rate_limits_for_testing()
    __reset_circuit_state_for_testing()
    __reset_memory_cache_for_testing()
    __reset_holiday_service_for_testing()
    __reset_weather_service_for_testing()
    __reset_mcp_oauth_caches_for_testing()
    geocode_service.__reset_geocode_runtime_state_for_testing()
    _reset_limiter_buckets()
    yield
    __reset_web_search_cache_for_testing()
    __reset_link_resolver_caches_for_testing()
    __reset_flight_pricing_for_testing()
    __reset_travel_data_cache_for_testing()
    __reset_overpass_state_for_testing()
    __reset_route_state_for_testing()
    __reset_user_profile_rate_limits_for_testing()
    __reset_circuit_state_for_testing()
    __reset_memory_cache_for_testing()
    __reset_holiday_service_for_testing()
    __reset_weather_service_for_testing()
    __reset_mcp_oauth_caches_for_testing()
    geocode_service.__reset_geocode_runtime_state_for_testing()
    _reset_limiter_buckets()
