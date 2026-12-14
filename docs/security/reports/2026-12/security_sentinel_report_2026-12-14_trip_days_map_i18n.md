# Security Sentinel Report — Trip Days Bounds & Map i18n Remediation (2026-12-14)

- **Audit Date**: `2026-12-14T08:35:00Z`
- **Audit Mode**: `sentinel-agy-adversarial` (`runner.py --mode fast --timeout 120` via `agy.exe --sandbox`)
- **Total Targets Validated**: `5`
- **Confirmed**: `0`
- **Dismissed (Verified Safe)**: `5`
- **Inconclusive**: `0`
- **Harness² Conservation Identity**: `0 + 5 + 0 == 5` (PASS)

---

## Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Attack Vector | Verdict | Findings Artifact |
|---|---|---|---|---|
| `backend/routers/trips.py:create_item_day_bounds_and_private_oracle` | `authenticated_to_internal` | `idor_private_oracle_and_day_bounds` | `DISMISSED` | `docs/security/history/findings/findings_trip_days_map_i18n_2026-12-14.json` |
| `backend/utils/helpers.py:calculate_trip_days_dos_and_unicode` | `authenticated_to_internal` | `input_sanitization_and_dos` | `DISMISSED` | `docs/security/history/findings/findings_helpers_retry_2026-12-14.json` |
| `backend/routers/geocode.py:locale_sanitization_and_log_injection` | `public_to_authenticated` | `crlf_log_injection_and_parameter_tampering` | `DISMISSED` | `docs/security/history/findings/findings_trip_days_map_i18n_2026-12-14.json` |
| `cloudflare/edge-shield/worker.js:geocode_cache_v2_3_locale_isolation` | `browser_to_edge` | `edge_cache_poisoning_and_cross_locale_leak` | `DISMISSED` | `docs/security/history/findings/findings_trip_days_map_i18n_2026-12-14.json` |
| `frontend/lib/map-localization.ts:style_transform_and_global_state_safety` | `browser_to_edge` | `maplibre_expression_safety_and_error_boundary` | `DISMISSED` | `docs/security/history/findings/findings_trip_days_map_i18n_2026-12-14.json` |

---

## Code Archaeology & Verification Summary

1. **`backend/routers/trips.py` (`create_item`)**: Explicit column projections (`id, title, start_date, end_date, content, created_by` and `day_number, place_name, location_lat, location_lng, is_private`) prevent Postgres `42703` failures; `_is_day_item_visible_to_user(it, user_id, is_owner_ctx)` blocks non-owner Private Item Oracle probing; `parse_trip_date_span` + `CreateItemRequest.day_number` (`ge=1, le=365`) enforces dated upper bounds (verified HTTP 400/422 in unit tests and live FastAPI).
2. **`backend/utils/helpers.py` (`parse_trip_date_span` & `calculate_trip_days`)**: `k_str.isascii() and k_str.isdigit()` prevents Unicode superscript `ValueError`; `.strip().split("T")[0].split(" ")[0]` and `max(1, ...)` close whitespace ISO and inverted-date bound bypasses; `MAX_TRIP_DAYS = 365` caps all return paths.
3. **`backend/routers/geocode.py` (`search_geocode`)**: `body.locale` (`max_length=32`) is canonicalized to strict binary allowlist `{"en", "zh"}` prior to `log_debug` and downstream `smart_geocode_logic` / `_timed_smart_search`, neutralizing CRLF log injection and upstream parameter tampering.
4. **`cloudflare/edge-shield/worker.js` (`/api/geocode/search` cache `v=2.3`)**: Cache key bumped to `v=2.3` with normalized `locale` parameter (`searchParams.set`) and `!hasGeminiKey` bypass, preventing stale `v=2.2` leaks and cross-locale/personalized cache poisoning.
5. **`frontend/lib/map-localization.ts`**: `isLocalizableNameLayer` protects `ref` highway shields; `buildNonEmptyTagChain` prevents empty-string OSM tag short-circuits; `syncMapLanguage` isolates all MapLibre calls with `try/catch` and O(1) `getGlobalState().lang === lang` early-return.
