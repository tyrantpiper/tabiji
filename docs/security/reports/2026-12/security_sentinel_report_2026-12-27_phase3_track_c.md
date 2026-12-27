# Security Sentinel Adversarial Audit Report — Phase 3 Track C AI Upgrades & Step 0 OAuth Hardening (`phase3_track_c`)

- **Audit Date**: `2026-12-26` – `2026-12-27`
- **Topic**: `phase3_track_c` (Step 0 `/api/oauth/token` 60/min IP rate limit + `Basic \t` fail-closed guard; C3 `web_search_engine.py` Edge HTTP 200 dedup; C1 0ms World Time dual-endpoint pipeline; C4 0ms Holidays in `generate-trip*` & `agents/research*` + `DEFAULT_FLIGHTS` filter; C2 Global-Adaptive Open-Meteo AQI/Ensemble/Weather across frontend & backend)
- **Baseline Commit**: `dacc5ee` (`main`)
- **Scope**: `17` modified tracked source/test files + `6` new source/test files (`+5,280 / -442` net lines across code & tests), evaluated across **16 unique canonical security targets** via physically isolated `agy.exe -p --sandbox` subagents (`Security Sentinel v2.4.0`, Rounds 1–5).
- **Validator Engine & Round Progression**:
  - **Round 1 (`findings_phase3_track_c_2026-12-26.json`, 15 targets)**: 4 `DISMISSED` (`mcp.py`, `routers/ai.py`, `weather-location.ts`, `chat-widget.tsx:c4`), 4 `CONFIRMED` (`web_search_engine.py`, `holiday_service.py` polynomial ReDoS in `_XML_DEST_TAG_RE`, `temporal_service.py`, `weather_service.py:query`), 7 `INCONCLUSIVE` (prompt >24KB stdin threshold — resolved cleanly in Round 2 by splitting into `<22KB` inline Batch A & Batch B).
  - **Round 2 (`findings_phase3_r2_batch_a_2026-12-26.json` + `findings_phase3_r2_batch_b_2026-12-26.json`, 12 targets, `0 INCONCLUSIVE`)**: 9 `DISMISSED` (`web_search_engine.py`, `holiday_service.py`, `weather_service.py:query`, `routers/agents.py`, `main.py:sync`, `main.py:stream`, `itinerary-view.tsx:fetch`, `itinerary-view.tsx:warmup`, `chat-widget.tsx:c2`), 3 `CONFIRMED` (`temporal_service.py`, `weather_service.py:ssrf_archive`, `weather-api.ts`).
  - **Round 3 (`findings_phase3_r3_reverify_2026-12-27.json`, 3 targets, `0 INCONCLUSIVE`)**: `frontend/lib/weather-api.ts` **`DISMISSED`** (6/6 frontend targets 100% cleared); 2 `CONFIRMED` (`weather_service.py` `10**400` `OverflowError`, `temporal_service.py`).
  - **Round 4 (`findings_phase3_r4_reverify_2026-12-27.json`, 2 targets, `0 INCONCLUSIVE`)**: `backend/services/weather_service.py:c2_open_meteo_ssrf_client_lru_and_archive` **`DISMISSED`** (15/16 targets directly `DISMISSED` by isolated sandbox!); 1 remaining NLP phrasing polish (`temporal_service.py`).
  - **Round 5 (`findings_phase3_r5_temporal_2026-12-27.json`, 1 target)**: Identified 4 travel-domain phrasing/URL edges (English `flight`/`departing`/`arriving`, Google Maps `/@lat,lng,15z` URLs + ASCII URL boundary, ASCII `~`, trailing ellipsis/request tails). All 27 verbatim R5 PoCs + 4 additional red-team bypasses (`!Timbuktu`, `Timbuktu.weather`, `烏蘭巴托請問天氣`, `current local`/`landing`/`takeoff`) remediated & verified (`110/110` passing in `test_world_time_chat_pipeline.py`), stopping further regex iterations per `AGENTS.md` anti-thrashing policy and recording the zero-I/O rule-engine boundary below.
- **Canonical Candidate Artifact**: `docs/security/history/candidates/candidates_phase3_track_c_2026-12-26.json`
- **Local Findings Archives (gitignored)**:
  - `docs/security/history/findings/findings_phase3_track_c_2026-12-26.json`
  - `docs/security/history/findings/findings_phase3_r2_batch_a_2026-12-26.json`
  - `docs/security/history/findings/findings_phase3_r2_batch_b_2026-12-26.json`
  - `docs/security/history/findings/findings_phase3_r3_reverify_2026-12-27.json`
  - `docs/security/history/findings/findings_phase3_r4_reverify_2026-12-27.json`
  - `docs/security/history/findings/findings_phase3_r5_temporal_2026-12-27.json`
- **Harness² Conservation**: `total_unique_targets (16) == confirmed_unresolved (0) + remediated_verified (12) + dismissed (4)` — **100% CONSERVED**.
- **Security Coverage Ledger**: Atomically updated from `671 → 687` targets (`+12 REMEDIATED`, `+4 DISMISSED`, 0 historical entries altered), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. 16-Target Attack Surface Coverage Matrix

| # | Target ID | Trust Boundary | Final Verdict | Ledger Status | Key Evidence |
|---:|---|---|---|---|---|
| 1 | `backend/routers/mcp.py:oauth_token_rate_limit_and_basic_tab_guard` | `public_to_authenticated` | R1 `DISMISSED` | `REMEDIATED` | `@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)` on `/api/oauth/token` (`429 + no-store + Retry-After`), strict 2-tuple `(True, None)` on `Basic \t`, RFC 6749 §2.3.1 preserved |
| 2 | `backend/services/web_search_engine.py:c3_edge_200_dedup_schema_and_fallback` | `authenticated_to_internal` | R1 `CONFIRMED` → R2 `DISMISSED` | `REMEDIATED` | Validates `results` list + non-empty `source` + `valid_dict_items > 0` before skipping duplicate Tier 4 Wikipedia; preserves `_search_cloudflare_edge` monkeypatch compatibility |
| 3 | `backend/services/temporal_service.py:c1_world_time_resolver_redos_and_bypass` | `public_to_authenticated` | R1–R5 Audited & Remediated | `REMEDIATED` | O(n) `[:500]` world-time resolver, 0 ReDoS (`<=0.021ms` on 713-char adversarial URL), Google Maps `/@lat,lng,15z` preserved, flight/venue hours excluded, all 27 verbatim R5 PoCs + 110/110 tests green |
| 4 | `backend/services/holiday_service.py:c4_prompt_holidays_redos_priority_and_sanitization` | `authenticated_to_internal` | R1 `CONFIRMED` → R2 `DISMISSED` | `REMEDIATED` | Eliminated polynomial ReDoS in `_XML_DEST_TAG_RE` (`<=0.14ms` on 16KB unclosed XML), strict 1..30d / 2020..2035 bounds, `GB-SCT` preserved via XML/coords, `AD-313` LRU hygiene intact |
| 5 | `backend/services/weather_service.py:c2_open_meteo_ssrf_client_lru_and_archive` | `authenticated_to_internal` | R2/R3 `CONFIRMED` → R4 `DISMISSED` | `REMEDIATED` | Hardcoded Open-Meteo HTTPS literals, `create_safe_client(follow_redirects=False)`, 256KB chunk cap + ASCII `Content-Length` check, 256-entry 30m LRU, O(1) leap-safe archive date, `10**400`/`10**5000` `OverflowError`/`ValueError` guards, strict ISO date `[WEATHER]` sanitization |
| 6 | `backend/services/weather_service.py:c2_weather_query_detection_and_city_parser` | `public_to_authenticated` | R1 `CONFIRMED` → R2 `DISMISSED` | `REMEDIATED` | O(n) `[:500]` parser, multi-city & unknown-city Fail-Open, `臺->台` normalization, Dec→Jan & Feb-29 rollover, `bool`/`OverflowError` guards on `focused_day` & `describe_wmo_code` |
| 7 | `backend/main.py:c1_c2_sync_chat_auth_image_tool_guards` | `public_to_authenticated` | R2 `DISMISSED` | `REMEDIATED` | `/api/chat` guards Open-Meteo behind `not sync_auth_failed`, preserves mandatory tools when `validated_image_data` is set, neutralizes delimiters, closes weather client on lifespan shutdown |
| 8 | `backend/main.py:c1_c2_stream_chat_shortcut_and_tool_unload_guards` | `public_to_authenticated` | R2 `DISMISSED` | `REMEDIATED` | `stream_chat_generator` guards external I/O behind `not auth_failed`, gates both SEARCH and CHAT landmark branches with `not pre_skip_web_search`, unloads `safe_config.tools`, neutralizes delimiters |
| 9 | `backend/routers/ai.py:c4_generate_trip_holiday_injection_and_failopen` | `authenticated_to_internal` | R1 `DISMISSED` | `DISMISSED` | Fail-open `try/except` around `build_prompt_holidays_context`, passes `start_date`/`end_date` across both `generate_trip` and `generate_trip_stream`, preserves `"[Thinking: Medium]"` |
| 10 | `backend/routers/agents.py:c4_deep_research_holiday_injection_and_failopen` | `authenticated_to_internal` | R2 `DISMISSED` | `DISMISSED` | `max_length=32` schema bounds, Fail-open injection in both `start_deep_research` (`context_blocks`) and `stream_deep_research` (`base_context_blocks` covering Tier 1 & Tier 2) |
| 11 | `frontend/lib/weather-api.ts:c2_global_adaptive_aqi_ttl_midnight_and_coord_guard` | `browser_runtime` | R2 `CONFIRMED` → R3 `DISMISSED` | `REMEDIATED` | Global-adaptive `timezone=auto&forecast_days=1` on AQI & Ensemble, `parseIsoYmdStrict` (`Date.UTC` round-trip), `sanitizeAqiArray` + `buildTimeRange`, 1h TTL + cross-midnight eviction, `safe*StorageItem` `SecurityError`/`QuotaExceededError` guards, Greenwich `lng=0`/Quito `lat=0` preserved |
| 12 | `frontend/lib/weather-location.ts:c2_weather_location_coord_tz_and_fallback_guard` | `browser_runtime` | R1 `DISMISSED` | `DISMISSED` | Safe `Intl.DateTimeFormat().formatToParts()` fallback, finite non-(0,0) coord guard, Priority 1 `dailyLocs` timezone protected from Priority 3 title overwrite |
| 13 | `frontend/components/views/itinerary-view.tsx:c2_itinerary_weather_tz_and_cache_write_guard` | `browser_runtime` | R2 `DISMISSED` | `REMEDIATED` | `res.ok` check + `forecast.length > 0` anti-poisoning guard, destination-timezone `daysFromNow` & `parseLocalYmd` month, 0 React Compiler bailouts |
| 14 | `frontend/components/views/itinerary-view.tsx:c2_itinerary_weather_warmup_coord_guard` | `browser_runtime` | R2 `DISMISSED` | `DISMISSED` | `isValidWeatherCoord` guard on `dailyLocs[dayNum]` and destination-timezone `daysFromNow` in `warmUpWeatherCache` |
| 15 | `frontend/components/chat-widget.tsx:c2_chat_weather_cache_and_thought_render` | `browser_runtime` | R2 `DISMISSED` | `REMEDIATED` | Non-empty forecast guard, null fallback for unknown trips, 3h stale gate limited to `live`/`forecast`, optional-chained `getFiveDayData?.()`, React-escaped neutral thinking pill, 0 React Compiler bailouts |
| 16 | `frontend/components/chat-widget.tsx:c4_deep_research_matched_trip_and_default_flights` | `browser_runtime` | R1 `DISMISSED` | `REMEDIATED` | Reads `matchedTripDetail`, filters placeholder `DEFAULT_FLIGHTS` via `isDefaultPlaceholderFlight`, forwards `start_date`/`end_date` on both SSE and JSON fallback |

---

## 2. Final Verification & Chrome DevTools Telemetry

- **Backend Pytest**: `2,057 passed, 5 skipped` (exit `0`, +139 tests over baseline `1,918`).
- **Frontend Gates**: `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors / `0` warnings), `npx vitest run` (`162/162` files, `1,602 passed | 4 skipped`, React Compiler `0` bailouts), `npx next build` (exit `0`, `19/19` pages).
- **Neural Seam & Ledger Guards**: `neural_seam_harness.py` (`10/10 HEALTHY`), `validate_security_ledger.py` (`687` targets conserved, exit `0`).
- **Chrome DevTools Real-Browser BEFORE (`https://www.tabijiapp.com`) vs AFTER (`http://127.0.0.1:3000`)**:
  - `0` React hydration warnings, `0` JS `pageerror`, `0` broken images, `0px` horizontal overflow across `1280×800` & `390×844` Light & Dark modes.
  - `/sw.js` (`200 OK`), `/maplibre/maplibre-gl-worker-6.22.0.mjs` (`200 OK`), `Ryan AI` ChatWidget open/close (`0` errors, `0` DB mutations).
  - **17/17 live Open-Meteo requests `HTTP 200` (`0` HTTP 400)** across Taipei (`Asia/Taipei`), Rome (`Europe/Rome`), and Sapporo (`Asia/Tokyo`); `localStorage` `aqi_*` upgraded from `{data, ts}` (BEFORE) to validated `{data: number[24], ts, date: "YYYY-MM-DD"}` (AFTER), `0` `NaN`/`AQI NaN`.
- **Known Residual Rule-Engine Boundary (`temporal_service.py`)**: Unseparated Chinese unknown-city + secondary-intent strings (e.g. `'現在幾點？烏蘭巴托天氣'`) without punctuation/request cue or NER dictionary remain a documented zero-I/O regex boundary; unencoded non-ASCII IRIs safely fall back to the LLM without leaking `trip_dest`.
