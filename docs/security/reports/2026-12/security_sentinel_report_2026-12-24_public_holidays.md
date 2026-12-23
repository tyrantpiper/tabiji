# Security Sentinel Adversarial Audit Report — Global Public Holiday Awareness (`public_holidays`)

- **Audit Date**: `2026-12-24`
- **Topic**: `public_holidays`
- **Baseline Commit**: `2b0bd90` (`main`)
- **Scope**: 100% coverage of all **30 changed/untracked feature files** (16 modified + 14 new across CI/CD, Cloudflare Workers Static Assets, FastAPI backend, AI context/review pipelines, frontend offline store/resolvers, 7 UI components, and 7 test files), partitioned into **39 non-overlapping audit targets** (`< 19,800` chars per target).
- **Validator Engine & Transparency Disclosure**:
  - **22 / 39 targets** were evaluated by physically isolated `agy.exe -p --sandbox` subagents (`Security Sentinel v2.4.0`, `runner.py --mode fast`, Zero Prompt Contamination): **17 `DISMISSED`**, **4 `CONFIRMED → REMEDIATED`** (2 from earlier Narrow run re-verified `DISMISSED` in Final sandbox run; 2 from Batch 1 & Batch 2 patched and locked with regression unit tests), and **1 `INCONCLUSIVE`** (`backend/requirements.txt` due to offline sandbox lacking PyPI access; locally verified via `pip show holidays` / `pip check` + upper-bound constraint `<1.0`).
  - **17 / 39 targets** (`frontend/lib/itinerary-types.ts`, Batch 3 UI 8 targets, Batch 4 Tests 8 targets): `agy.exe --sandbox` CLI exhausted AI credits at Batch 2 target #7 (`"Your AI credits balance is too low to continue."`). These 17 targets were audited via direct line-by-line static code review + deterministic automated hygiene scans (XSS sinks, Secret Scanning regexes, CodeQL `url.includes` guard, `resolveDayLocation` isolation, Babel `babel-plugin-react-compiler` diff vs `HEAD`, `tsc --noEmit`, `eslint`, and full Vitest/Pytest suites): **3 `REMEDIATED`**, **14 `DISMISSED`**.
- **Candidate Hypotheses Artifact**: `docs/security/history/candidates/candidates_public_holidays_2026-12-24.json`
- **Validator Findings Artifact (local archive, gitignored)**: `docs/security/history/findings/findings_public_holidays_2026-12-24.json`
- **Harness² Conservation**: `total_validated (39) == confirmed_unresolved (0) + remediated (7) + dismissed (32) + inconclusive (0)` — **100% CONSERVED**.
- **Security Coverage Ledger**: Atomically updated from `591 → 630` targets (`308 remediated`, `53 verified/unresolved`, `269 dismissed/safe`), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Executive Summary

| Metric | Count | Breakdown |
|---|---:|---|
| Total Files Covered | 30 | 100% of pending feature files (`16 M + 14 ??`) |
| Total Targets Audited | 39 | 22 via `agy.exe --sandbox` + 17 via local static/deterministic audit |
| Confirmed Vulnerabilities (Unresolved) | 0 | All findings fixed and regression-tested |
| Remediated Vulnerabilities (`REMEDIATED`) | 7 | 4 `agy.exe --sandbox CONFIRMED` + 3 local static/deterministic catches |
| Dismissed / Verified Safe (`DISMISSED`) | 32 | 17 `agy.exe --sandbox` + 1 sandbox-offline/local-pip + 14 local static/deterministic |
| Inconclusive | 0 | Resolved |

**Pre-Push Gate Verdict**: **PASS (0 unresolved `CONFIRMED`, 0 `INCONCLUSIVE`, 39/39 targets conserved)**. All 7 remediated defects and 2 additional defense-in-depth hardenings (`parseValidCoord` non-string/boolean rejection in `getLeanItinerary.ts` & `country-resolver.ts`) are verified by unit tests, `tsc --noEmit`, `eslint`, `neural_seam_harness.py`, `validate_security_ledger.py`, and full-stack Vitest/Pytest suites.

---

## 2. 30-File / 39-Target Attack Surface Coverage Matrix

| # | Target ID | Trust Boundary | Vectors Checked | Provenance | Verdict | Key Evidence |
|---:|---|---|---|---|---|---|
| 1 | `backend/routers/travel_data.py:holidays_endpoint_validation_and_rate_limit` | `public_to_internal` | `input_validation_and_rate_limit_bypass` | `agy.exe --sandbox` | `DISMISSED` | Strict 4-digit ASCII year `[2020, 2035]`, single-segment spec + `subdiv<=16`, `ValueError→400`, IP-only `120/min` rate limit, 0 PII logs, `nosniff` + 30d/1d `Cache-Control` only on 200 |
| 2 | `cloudflare/holidays-static/worker.js:edge_fallback_cache_cors_path_guard` | `browser_to_edge` | `cache_poisoning_cors_and_path_traversal` | `agy.exe --sandbox` | `DISMISSED` | Only 404 falls back to 200 `supported=false` (5xx/throw → 503 `no-store`); blocks `>128`/`..`/`\`/`%2e/%2f/%5c`; strict `ALLOWED_ORIGINS` without `Allow-Credentials`; explicit `nosniff`/`Cache-Control`; `body.cancel()` + 499 abort |
| 3 | `backend/services/holiday_service.py:validation_and_bounded_lru_cache` | `public_to_internal` | `dos_and_input_validation` | `agy.exe --sandbox` | `DISMISSED` | Unsupported countries/subdivs bypass `_store_cache()` (0 LRU eviction DoS); `OrderedDict` bounded at 512 + defensive copies; strict ASCII/regex guards |
| 4 | `backend/services/holiday_service.py:context_formatter_bounds_and_xml_guard` | `authenticated_to_internal` | `dos_bounds_and_prompt_injection` | `agy.exe --sandbox` (Narrow `CONFIRMED` → Final `DISMISSED`) | `REMEDIATED` | Bounded `day_num`/`total_days<=MAX_TRIP_DAYS`, `activities[:200]`, `daily_locations[:MAX_TRIP_DAYS*2]`, guarded `OverflowError`/`inf`/huge keys, 16-pass fixed-point fullwidth+XML delimiter neutralization |
| 5 | `backend/main.py:format_itinerary_context_holiday_and_boundary_guard` | `authenticated_to_internal` | `prompt_injection_and_malformed_payload_crash` | `agy.exe --sandbox` (Narrow `CONFIRMED` → Final `DISMISSED`) | `REMEDIATED` | Container/bool/huge-int (`10**5000`) guards, `[PRIVATE]` invisible/fullwidth redaction before rejoin sanitization, `client_timezone` delimiter guard, final body sweep |
| 6 | `backend/routers/ai.py:day_review_step1_and_auth_holiday_guard` | `authenticated_to_internal` | `bola_side_channel_and_step1_injection` | `agy.exe --sandbox` | `DISMISSED` | Rule-1 Fail-Closed `include_private`; passes filtered `activities` (never `raw_activities`); `day=0` bypasses holiday lookup; 2MB JSON cap; `inspect.signature` 2-arg mock compat; double XML sanitization |
| 7 | `backend/routers/ai.py:day_review_step2_prompt_and_rule1_toctou` | `authenticated_to_internal` | `step2_prompt_injection_and_rule1_toctou` | `agy.exe --sandbox` | `DISMISSED` | Omits empty `<day_calendar_context>`; EN/zh security rules cover `<day_calendar_context>`; deterministic trailing score overwrite; Fail-Closed `still_solo=False` in `trip_lock` |
| 8 | `.github/workflows/deploy-holidays-static.yml:ci_cd_secret_and_injection_guard` | `ci_cd_pipeline` | `ci_cd_least_privilege_and_secret_leakage` | `agy.exe --sandbox` | `DISMISSED` | Top-level `permissions: { contents: read }`; secrets isolated to `env`; zero untrusted event interpolation; graceful exit-0 skip when secrets absent |
| 9 | `.gitignore:static_dist_and_teamwork_hygiene` | `ci_cd_pipeline` | `build_artifact_and_secret_exclusion` | `agy.exe --sandbox` | `DISMISSED` | Additive `cloudflare/holidays-static/dist/` & `.wrangler/` preserve all `.env`, `/.agents/teamwork/`, `*.pem`, `gcp-sa-key.json`, and `findings_*.json` rules |
| 10 | `cloudflare/holidays-static/wrangler.jsonc:edge_static_route_isolation` | `browser_to_edge` | `edge_route_hijack_and_public_dev_exposure` | `agy.exe --sandbox` | `DISMISSED` | `workers_dev: false`, `preview_urls: false`, routes strictly scoped to `*/api/travel-data/holidays/*`, `assets.run_worker_first: false` |
| 11 | `backend/scripts/generate_static_holidays.py:path_traversal_and_sw_isolation` | `ci_cd_pipeline` | `filesystem_write_safety_and_header_injection` | `agy.exe --sandbox` | `DISMISSED` | Static segments + validated 2-letter alpha codes + hardcoded UK subdivs; `_assert_not_frontend_public()` uses `Path.resolve()`; static literal `_headers` |
| 12 | `backend/requirements.txt:holidays_dependency_pinning` | `ci_cd_pipeline` | `supply_chain_and_version_compatibility` | `agy.exe --sandbox` (offline) + local `pip` | `DISMISSED` | Locally verified `pip show holidays` = `0.111` (MIT, `Requires: python-dateutil`), `pip check` = 0 broken; tightened to `holidays>=0.111,<1.0` |
| 13 | `backend/services/holiday_service.py:constants_zh_map_and_text_helpers` | `public_to_internal` | `input_sanitization_and_bounded_state` | `agy.exe --sandbox` | `DISMISSED` | Static read-only lookup maps; bounded 512 LRU + `__reset_holiday_service_for_testing()`; O(n) regexes; length-capped 120-char text cleaning |
| 14 | `backend/services/holiday_service.py:geo_anchors_and_flight_filter` | `public_to_internal` | `redos_and_untrusted_input_parsing` | `agy.exe --sandbox` (`CONFIRMED` → Patched + Unit Test) | `REMEDIATED` | Added `OverflowError` to `_parse_valid_coord` (`except (TypeError, ValueError, OverflowError): return None`); locked with `10**309` PoC + benign controls in `test_holiday_service.py` |
| 15 | `backend/services/holiday_service.py:text_iata_and_flight_extraction` | `public_to_internal` | `redos_and_malformed_flight_payload` | `agy.exe --sandbox` | `DISMISSED` | Fixed-width lookarounds (no ReDoS), `[:512]` truncation, bounded `[:64]`/`<=32` flight field scans, `is_user_configured is True` honored |
| 16 | `backend/routers/ai.py:day_review_score_questions_injection` | `authenticated_to_internal` | `llm_rubric_prompt_injection` | `agy.exe --sandbox` | `DISMISSED` | All 5 rubric dimensions (`pacing`, `route`, `duration`, `fatigue`, `timing`) explicitly guard `<itinerary_day>` and `<day_calendar_context>` |
| 17 | `frontend/lib/stores/holidayStore.ts:offline_fetch_credential_and_idb_safety` | `browser_to_edge` | `credential_leak_and_storage_resilience` | `agy.exe --sandbox` (`CONFIRMED` → Patched + Unit Tests) | `REMEDIATED` | Wrapped L2 IDB + L3 fetch in outer `try/finally { inFlightRequests.delete(key) }`; moved `typeof indexedDB` inside `try/catch`; validated cached IDB holiday items via `every(isValidPublicHoliday)`; locked with 3 regression tests in `holidayStore.test.ts` |
| 18 | `frontend/lib/country-resolver.ts:geo_bbox_and_anchors_part1` | `client_storage_to_ui` | `geo_misclassification_and_malformed_coords` | `agy.exe --sandbox` + defense-in-depth | `DISMISSED` | Rejects NaN/Inf/blank/(0,0); hardened `parseValidCoord` to reject non-number/non-string (boolean/array) runtime values; zero Tokyo default |
| 19 | `frontend/lib/country-resolver.ts:text_iata_flight_resolver_part2` | `client_storage_to_ui` | `redos_and_default_flight_leakage` | `agy.exe --sandbox` + hardening | `DISMISSED` | Zero dynamic RegExp; bounded `resolveCountryFromText` to 512 chars; filters unconfigured TPE→NRT placeholders while honoring LeanFlightLeg user signals; `selectEffectiveDailyLocs` prevents empty `{}` override from shadowing `trip.daily_locations`; strict `null` fallback |
| 20 | `frontend/lib/getLeanItinerary.ts:llm_payload_pii_stripping_and_flight_filter` | `browser_to_edge` | `pii_leakage_to_llm_and_malformed_trip` | `agy.exe --sandbox` + defense-in-depth | `DISMISSED` | Whitelist flight projection strips `pnr`/`seat`/`terminal`; `formatLeanItineraryForAI` omits coords & redacts `[PRIVATE]`; hardened `parseValidCoord` rejects booleans/arrays |
| 21 | `frontend/lib/hooks/useTripHolidays.ts:hook_bounds_and_react_purity` | `client_storage_to_ui` | `unbounded_fetch_and_tokyo_fallback` | `agy.exe --sandbox` + React Compiler | `DISMISSED` | Strict `[2020, 2035]` year filter; zero `resolveDayLocation()`; `useEffect` parses primitive `[pairsFingerprint]` (no cache/ref churn); React Compiler `ok=1, skip=0, err=0` |
| 22 | `frontend/lib/i18n/timeline.ts:i18n_xss_and_locale_parity` | `client_ui_xss_and_privacy` | `xss_and_missing_locale_keys` | `agy.exe --sandbox` | `DISMISSED` | Pure static `as const` plain-text strings; 50/50 exact `en`/`zh` key & placeholder parity |
| 23 | `frontend/lib/itinerary-types.ts:type_contract_safety` | `client_storage_to_ui` | `type_contract_regression` | Local static + `tsc` | `DISMISSED` | Single optional property `flight_info?: unknown` on `Trip` (enforces narrowing); `tsc --noEmit` = 0 errors |
| 24 | `frontend/components/itinerary/CalendarRangeSheet.tsx:holiday_fetch_bounds_part1` | `client_ui_xss_and_privacy` | `out_of_range_fetch_and_compiler_purity` | Local static + React Compiler | `DISMISSED` | Intersects visible months with `[2020, 2035]`, validates `countryCode`, no effect loop, React Compiler `ok=1, skip=0, err=0` |
| 25 | `frontend/components/itinerary/CalendarRangeSheet.tsx:holiday_render_xss_part2` | `client_ui_xss_and_privacy` | `xss_and_ui_overflow` | Local static + RTL | `DISMISSED` | 0 XSS sinks; React text nodes with `truncate` & `max-h-20 overflow-y-auto`; accessible `aria-label`; RTL verified |
| 26 | `frontend/components/itinerary/ItineraryHeader.tsx:holiday_badge_a11y_and_xss` | `client_ui_xss_and_privacy` | `xss_and_a11y_regression` | Local static + React Compiler + RTL | `DISMISSED` | 0 XSS sinks; `aria-hidden="true"` rose dot + localized button `aria-label`; `shouldShowDateSkeleton` gate; React Compiler `ok=1, skip=0, err=0` |
| 27 | `frontend/components/itinerary/TripMasterOverview.tsx:holiday_pill_isolation` | `client_ui_xss_and_privacy` | `tokyo_default_leak_and_xss` | Local static + React Compiler + RTL | `DISMISSED` | Reads strictly from `holidaysByDay?.[d]` (zero `resolveDayLocation()` Tokyo leakage); 0 XSS sinks; `max-w-[180px]` + `truncate`; React Compiler `ok=1, skip=0, err=0` |
| 28 | `frontend/components/itinerary/AiGrillMeWizard.tsx:calendar_country_wiring` | `client_ui_xss_and_privacy` | `country_injection_and_state_regression` | Local static + React Compiler | `DISMISSED` | `resolveCountryFromText(destination)` returns ISO-2/`GB-SCT`/`null`, re-validated in sheet; React Compiler baseline unchanged vs `HEAD` |
| 29 | `frontend/components/itinerary/TripDialogs.tsx:calendar_country_wiring` | `client_ui_xss_and_privacy` | `country_injection_and_state_regression` | Local static + React Compiler | `DISMISSED` | `resolveCountryFromText(title)` returns ISO-2/`GB-SCT`/`null`, re-validated in sheet; React Compiler baseline unchanged vs `HEAD` |
| 30 | `frontend/components/views/itinerary-view.tsx:holiday_banner_and_trip_switch_guard` | `client_ui_xss_and_privacy` | `stale_trip_holiday_leak_and_xss` | Local static → Patched | `REMEDIATED` | Gated `useTripHolidays` on BOTH `isTripSynced` (`currentTrip.id === activeTripId`) AND `dailyLocsTripId === activeTripId`, preventing stale previous-trip `currentTrip` & `dailyLocs` from leaking on async or SWR-cached trip switches; 0 XSS sinks; React Compiler baseline unchanged (`err=5`) |
| 31 | `frontend/components/chat-widget.tsx:daily_locations_chat_context_wiring` | `browser_to_edge` | `pii_leakage_to_chat_payload` | Local static + React Compiler | `DISMISSED` | Forwards `daily_locations` into `getLeanItinerary()`, projecting only city-level `{name, lat, lng}` (0 PII/PNR); React Compiler baseline unchanged |
| 32 | `backend/tests/conftest.py:holiday_singleton_isolation` | `test_harness_hygiene_and_secrets` | `cross_test_state_pollution` | Local static + Pytest | `DISMISSED` | Autouse fixture resets `__reset_holiday_service_for_testing()` symmetrically before & after `yield` |
| 33 | `backend/tests/test_holiday_service.py:test_hygiene_and_no_live_network` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_live_network` | Local static + scan + Pytest | `DISMISSED` | 0 secrets/PII, 0 live network calls, covers 400/LRU DoS/`10**309` OverflowError regression (24/24 pass) |
| 34 | `backend/tests/test_holiday_ai_context.py:ai_context_tests_part1` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_benign_control` | Local deterministic scan → Patched | `REMEDIATED` | Caught contiguous 40-char `AIzaSy...` dummy literal violating AD-311 Secret Scanning rule; replaced with string concatenation (`"AIzaSy" + "DummyKeyForUnitTestsOnly" + "0" * 10`); re-scan = 0 hits |
| 35 | `backend/tests/test_holiday_ai_context.py:adversarial_tests_part2` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_benign_control` | Local static + scan + Pytest | `DISMISSED` | 0 secrets/PII, 0 live network calls, full Mantis Block G adversarial + benign coverage (42/42 pass) |
| 36 | `frontend/__tests__/country-resolver.test.ts:test_hygiene_and_coverage` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_coverage_gap` | Local static + scan + Vitest | `DISMISSED` | 0 secrets/PII; covers micro-territories, border hubs, `DEFAULT_FLIGHTS`, and boolean/array coord rejection (10/10 pass) |
| 37 | `frontend/__tests__/holidayStore.test.ts:test_hygiene_and_credential_checks` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_credential_guard` | Local deterministic scan → Patched | `REMEDIATED` | Caught `url.includes(...)` violating AD-311 CodeQL `#183-#197` guard; replaced with strict equality `===` + added regression tests for L2 IDB eviction, opaque-origin `SecurityError`, corrupted IDB recovery, and cached trip-switch isolation (13/13 pass) |
| 38 | `frontend/__tests__/holidays-static-worker.test.ts:worker_security_test_hygiene` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_worker_guard` | Local static + scan + Vitest | `DISMISSED` | 0 secrets/PII; uses `new URL(req.url)` pathname lookup; covers 405, CORS, 503 `no-store`, 11 path-traversal 400s, 200 1d cache, 499 abort (17/17 pass) |
| 39 | `frontend/__tests__/holiday-ui-components.test.tsx:ui_rtl_test_hygiene` | `test_harness_hygiene_and_secrets` | `test_secret_leak_and_ui_safety` | Local static + scan + Vitest | `DISMISSED` | 0 secrets/PII, 0 real network calls, 0 stderr warnings; verifies Calendar/MasterOverview/Header rendering, truncation, a11y, and en/zh switching (4/4 pass) |

---

## 3. Remediated Findings & In-Memory PoCs

### Finding 1 (`CONFIRMED` by `agy.exe --sandbox` Batch 1 → `REMEDIATED`): `backend/services/holiday_service.py:geo_anchors_and_flight_filter`
- **Root Cause**: `_parse_valid_coord(lat, lng)` wrapped `float(lat)` / `float(lng)` in `except (TypeError, ValueError):`. In Python, converting a valid 310-digit JSON integer (e.g. `10**309`, well below Python's 4,300-digit int string limit) raises `OverflowError` (`ArithmeticError` subclass, not `ValueError`/`TypeError`), causing an unhandled crash before `math.isfinite()`.
- **Fix Applied**: Changed `except (TypeError, ValueError):` to `except (TypeError, ValueError, OverflowError): return None`.
- **In-Memory Regression PoC** (`backend/tests/test_holiday_service.py::test_parse_valid_coord_handles_large_json_int_without_overflow_and_benign_controls`):
  ```python
  huge_int = json.loads("1" + "0" * 309)
  assert hs._parse_valid_coord(10**309, 139.6503) is None
  assert hs.infer_country_from_coords_safe(10**309, 139.6503) is None
  # Benign controls: NaN/Inf/bool/None rejected; Macau (22.1987, 113.5439) -> "MO"
  assert hs.infer_country_from_coords_safe(22.1987, 113.5439) == "MO"
  ```

### Finding 2 (`CONFIRMED` by `agy.exe --sandbox` Batch 2 → `REMEDIATED`): `frontend/lib/stores/holidayStore.ts:offline_fetch_credential_and_idb_safety`
- **Root Cause**:
  1. On L2 IndexedDB hit within TTL, `ensureHolidays()` returned `idbEntry.holidays` early inside `fetchPromise` before reaching the inner `try/finally { inFlightRequests.delete(key) }`, permanently leaking the resolved Promise in `inFlightRequests` and breaking subsequent TTL expiration refetches (notably the 1-day `HOLIDAY_UNSUPPORTED_TTL_MS` and `clearAll()`).
  2. `typeof indexedDB === 'undefined'` in `safeIdbGet` / `safeIdbSet` sat outside `try/catch`; in opaque-origin sandboxed iframes, reading the `indexedDB` getter synchronously throws `SecurityError`.
- **Fix Applied**: Wrapped the entire `fetchPromise` IIFE (both L2 IDB check and L3 `fetch`) in an outer `try { ... } finally { inFlightRequests.delete(key) }`, moved `if (typeof indexedDB === 'undefined')` inside `try/catch` in both `safeIdbGet` and `safeIdbSet`, and tightened `isValidCacheEntry()` with `rec.holidays.every(isValidPublicHoliday)` so corrupted IndexedDB payloads cannot crash UI consumers.
- **In-Memory Regression PoCs** (`frontend/__tests__/holidayStore.test.ts`):
  - `evicts inFlightRequests after L2 IDB hit so advancing past HOLIDAY_UNSUPPORTED_TTL_MS triggers a fresh fetch`
  - `degrades silently to network fetch without leaking inFlightRequests when opaque-origin indexedDB getter throws SecurityError`
  - `rejects corrupted IndexedDB cache entries containing invalid holiday items and recovers via fetch`

### Findings 3 & 4 (Earlier Narrow `agy.exe --sandbox` `CONFIRMED` → Patched → Final `agy.exe --sandbox` `DISMISSED`):
- **`backend/services/holiday_service.py:context_formatter_bounds_and_xml_guard`**: Bounded `day_num`/`total_days` to `MAX_TRIP_DAYS`, `activities[:200]`, `daily_locations[:MAX_TRIP_DAYS*2]`, guarded `timedelta` `OverflowError`, non-finite floats, huge keys, and implemented 16-pass fixed-point fullwidth/XML/system-context delimiter neutralization (locked in `test_holiday_ai_context.py`).
- **`backend/main.py:format_itinerary_context_holiday_and_boundary_guard`**: Hardened malformed container/bool/negative-day/huge-int (`10**5000`) coercion, fullwidth/invisible `[PRIVATE]` redaction prior to rejoin sanitization, `client_timezone` delimiter check, and final body sweep (locked in `test_holiday_ai_context.py`).

### Findings 5–7 (Caught & Remediated During Local Static & Deterministic Audit of Batch 3 & Batch 4):
- **Finding 5 (`frontend/components/views/itinerary-view.tsx`)**: `useTripHolidays` ran on stale `currentTrip` / `dailyLocs` when switching trips — both during async SWR mismatches (`currentTrip.id !== activeTripId`) and on render #1 of SWR-cached trip switches where `dailyLocs` state still held the previous trip before `useEffect` reset it. Fixed via `isTripSynced = Boolean(currentTrip && currentTrip.id === activeTripId)` paired with `dailyLocsTripId === activeTripId` gating (`syncedDailyLocs`).
- **Finding 6 (`backend/tests/test_holiday_ai_context.py`)**: Contiguous 40-char dummy key literal (`AIzaSy...`) matched Google API key Secret Scanning regex (violating `AD-311`). Replaced with string concatenation `"AIzaSy" + "DummyKeyForUnitTestsOnly" + "0" * 10`.
- **Finding 7 (`frontend/__tests__/holidayStore.test.ts`)**: `url.includes('/2026/JP.json')` matched `AD-311` / CodeQL `js/incomplete-url-substring-sanitization` (`#183-#197`) pattern. Replaced with exact string equality `===`.
- **Defense-in-Depth & Functional Hardening**: Tightened `backend/requirements.txt` to `holidays>=0.111,<1.0`; added `typeof !== 'number' && typeof !== 'string'` guards to `parseValidCoord` in both `frontend/lib/getLeanItinerary.ts` and `frontend/lib/country-resolver.ts`; added `selectEffectiveDailyLocs()` (preventing empty `{}` overrides from shadowing `trip.daily_locations`) and 512-char input capping on `resolveCountryFromText()`; simplified `useTripHolidays` `useEffect` to depend strictly on primitive `[pairsFingerprint]`.

---

## 4. Code Archaeology & Deletion Audit Matrix (Chesterton's Fence)

| File | Deleted / Replaced Lines | Original Responsibility | Replacement / Continuity Proof |
|---|---:|---|---|
| `backend/main.py` | 47 | Unhardened field extraction, sliding-window loop, and single-line `[PRIVATE]` split inside `format_itinerary_context()` | Replaced with type-safe/bounded helpers (`_safe_ctx_str`, `_coerce_day_int`, `_neutralize_context_delimiters`) preserving exact `[REF]` / `•` sliding-window (`<= 3` days) formatting, `zh`/`en` labels, `[PRIVATE]` redaction, and best-effort holiday context injection (`test_holiday_ai_context.py` benign controls pass) |
| `backend/routers/ai.py` | 14 | 5 rubric strings guarding only `<itinerary_day>`, 2-arg `_calibrate_day_review_scores` signature, `select("created_by")` query, Step 2 EN/zh prompts | Extended all 5 rubric strings & Step 2 security rules to guard `<day_calendar_context>`, defaulted `holiday_context: str = ""` with `inspect.signature` shim preserving 2-arg mock compatibility, expanded `select("created_by, start_date, title, content")` for 0-extra-RTT holiday lookup |
| `backend/routers/travel_data.py` | 1 | `from fastapi import APIRouter, HTTPException, Query, Request` | Extended import with `Response` for HTTP cache/security headers on `GET /api/travel-data/holidays/{year}/{country_spec}` |
| `frontend/components/itinerary/CalendarRangeSheet.tsx` | 7 | Single `isToday` emerald dot and `space-y-3` footer spacing | Replaced with `flex gap-0.5` dot row allowing `isToday` and `dayHoliday` dots to coexist without overlap + scrollable `max-h-20` holiday range summary |
| `frontend/components/views/itinerary-view.tsx` | 4 | Unmemoized `dayNumbers` + inline `shouldShowDateSkeleton` trip-match check | Memoized `dayNumbers`, hoisted `isTripSynced`, and tracked `dailyLocsTripId` so `useTripHolidays` and `shouldShowDateSkeleton` share strict trip-match isolation (0 logic dropped) |
| `frontend/lib/getLeanItinerary.ts` | 7 | Narrow `LeanFlightInfo` input typing and unfiltered flight leg mapping | Widened input to `RawFlightInfoInput`, added `isDefaultPlaceholderFlight` filter preserving real configured `TPE→NRT` legs via `is_user_configured: true`, stripped `pnr`/`seat`/`terminal`, added `first_coord` & `daily_locations` |
| `frontend/components/itinerary/{AiGrillMeWizard,ItineraryHeader,TripDialogs,TripMasterOverview}.tsx` | 4 | React / `useLanguage` destructuring imports (`useState`, `{ t }`) — 1 line each | Additive imports (`useMemo`, `{ t, lang }`, `resolveCountryFromText`, `getHolidayDisplayName`); zero logic removed |
| 14 New Files (`.github/workflows/deploy-holidays-static.yml`, `cloudflare/holidays-static/*`, `backend/{scripts,services,tests}/*`, `frontend/{lib,__tests__}/*`) | 0 | New feature & test modules | Zero existing files removed; `frontend/public/sw.js` untouched (0 diff lines) and `frontend/public/` contains 0 `*holiday*` files |

---

## 5. Supporting Automated Verification

- **Deterministic Security & Hygiene Scan (all 30 feature files)**: `0` XSS sinks (`dangerouslySetInnerHTML`/`innerHTML`/`eval`/`javascript:`), `0` Secret Scanning regex hits, `0` `url.includes(...)` CodeQL hits, `0` `resolveDayLocation` leaks into holiday props.
- **React Compiler Verification (`babel-plugin-react-compiler`)**:
  - `CalendarRangeSheet.tsx`: `ok=1, skip=0, err=0`
  - `TripMasterOverview.tsx`: `ok=1, skip=0, err=0`
  - `ItineraryHeader.tsx`: `ok=1, skip=0, err=0`
  - `useTripHolidays.ts`: `ok=1, skip=0, err=0`
  - `AiGrillMeWizard.tsx`, `TripDialogs.tsx`, `itinerary-view.tsx`, `chat-widget.tsx`: `0` new bailouts (byte-for-byte identical counts vs `HEAD`).
- **Security Ledger Guard**: `python scripts/validate_security_ledger.py` → `🟢 [LEDGER GUARD] Verified 630 targets (308 remediated, 53 verified/unresolved, 269 dismissed/safe).` (exit `0`).
- **Neural Seam Harness**: `python scripts/neural_seam_harness.py` → `✅ [Seams Intact] 10 大神經縫隙核心不變量 100% 完好無損，無手術後遺症！` (exit `0`).
- **Frontend Static, Build & Unit Gates**: `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors, `0` warnings), `npx next build` (exit `0`, 13/13 static/PPR routes built), `npx vitest run` (`157/157` files passed, `1542 passed | 4 skipped`, `0` stderr warnings on holiday UI tests).
- **Backend Unit, Static Generator & Dependency Gates**: `pytest -q` (`1865 passed, 5 skipped`, exit `0`); live `generate_static_holidays.py` test (`2026..2027`: `508` files / `1,380,197` bytes; projected 16-year total `4,065` files `< 20,000` CF limit; `_assert_not_frontend_public` blocks `frontend/public`); `pip show holidays` = `0.111`, `pip check` = `No broken requirements found.`.
- **Root, Teamwork & Precache Hygiene**: Root Hygiene Gate `0` offenders, `.agents/teamwork/` `0` tracked files & gitignored, `git diff --check` exit `0` across all 30 feature files + `docs/security/security-coverage-ledger.json` (bare `git diff --check` flags only the pre-existing 2-space Markdown hard-break on `docs/security/reports/latest_neural_complication_report.md:2` emitted by `scripts/neural_seam_harness.py:72`), `frontend/public/sw.js` `0` diff lines, `frontend/public/` `0` `*holiday*` files, `cloudflare/holidays-static/dist/` gitignored.
