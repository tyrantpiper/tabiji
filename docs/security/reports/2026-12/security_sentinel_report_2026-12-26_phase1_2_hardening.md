# Security Sentinel Adversarial Audit Report — Phase 1 + Phase 2 Hardening & Pre-Push Full Audit (`phase1_2_hardening`)

- **Audit Date**: `2026-12-26`
- **Topic**: `phase1_2_hardening` (Next.js `16.5.3` 5 HIGH / 3 MOD upgrade + PR `#54` decomposition + `@serwist/next` removal + Cloudflare `edge-shield`/`poi-service` JWT type/iss/canonical/no-store hardening + Cloud Run pure Uvicorn `Dockerfile` + VPS `Dockerfile.prod` parity + `.dockerignore` secret hygiene + `MAIN_USER`/`PIG`/`AIMEE` SHA-256 redaction & expanded sentinel lock + 4 timing-test de-flakes + `tw-animate-css 1.5.0`)
- **Baseline Commit**: `d18d17a` (`main`)
- **Scope**: Complete pre-push adversarial audit across all **29 modified tracked files** (plus security report & candidate artifacts) covering **12 unique canonical security targets** evaluated via physically isolated `agy.exe -p --sandbox` subagents (`Security Sentinel v2.4.0`) across 6 rounds.
- **Validator Engine & Transparency Disclosure**:
  - **Round 1 (`findings_phase1_2_hardening_2026-12-26.json`, 5 targets)**:
    - `cloudflare/edge-shield/worker.js:edge_shield_jwt_type_iss_canonical_and_nostore` → **`DISMISSED`**
    - `backend/Dockerfile:cloudrun_uvicorn_keepalive_graceful_and_nonroot` → **`DISMISSED`**
    - `cloudflare/poi-service/worker.js:poi_service_jwt_fallback_normalization_and_nostore` → `INCONCLUSIVE` (excerpt truncated at `L165`, resolved `DISMISSED` in Round 2 with full ranges `[[1, 175], [400, 571]]`)
    - `frontend/components/expense-dialog.tsx:expense_dialog_async_rate_mounted_guard` → **`CONFIRMED`** (unhandled rejection on `getExchangeRate` / `getAllSupportedCurrencies`)
    - `frontend/__tests__/partner-portal-sentinel.test.tsx:partner_isolation_regex_and_uuid_guard` → **`CONFIRMED`** (missed relative `./partners/*`, `/api/partners`, SW regex routes, and `Partner*` symbols)
  - **Round 2–4 (`findings_phase1_2_reverify_2026-12-26.json`, `findings_phase1_2_r3_partner_2026-12-26.json`, `findings_phase1_2_r4_partner_2026-12-26.json`)**:
    - `cloudflare/poi-service/worker.js:poi_service_jwt_fallback_normalization_and_nostore` → **`DISMISSED`**
    - `frontend/components/expense-dialog.tsx:expense_dialog_async_rate_mounted_guard` → **`DISMISSED`** (remediated with `runAsyncTask` + `Array.isArray(list)` + `isMounted` + `clearTimeout` + 3-currency race test)
    - `frontend/__tests__/partner-portal-sentinel.test.tsx:partner_isolation_regex_and_uuid_guard` → Round 3 caught quadratic backtracking on `PARTNER_*k+x`; remediated with lookahead-guarded $O(n)$ regexes verified zero-ReDoS in Round 4.
  - **Round 5 — Pre-Push Full-Diff Gap Audit (`findings_phase1_2_prepush_gap_2026-12-26.json`, 8 targets)**:
    - `frontend/app/sw.ts:sw_serwist_turbopack_worker_api_and_fallback_isolation` → **`DISMISSED`**
    - `.github/dependabot.yml:dependabot_maplibre_exclude_and_group_scope` → **`DISMISSED`**
    - `frontend/package.json:frontend_deps_nextjs_1653_overrides_and_maplibre_pin` → `INCONCLUSIVE` solely due to single-file static sandbox lacking lockfile/CLI; **all 4 `validation_plan` steps empirically closed 100%** (lockfile `sha512`, `0` install scripts, `npm audit --omit=dev == 0`, `npm ls semver --all`, `tsc=0`, `eslint=0`, `161/161 vitest`, `Next.js 16.5.3 build exit 0`, Chrome E2E `0` errors).
    - **5 `CONFIRMED` pre-push gaps caught and approved by Human Gate for remediation**:
      1. `backend/tests/test_capsules_security_sentinel.py` (residual `Pig`/`Aimee` non-synthetic UUIDs)
      2. `backend/tests/test_test_user_pool_sentinel.py` (`docs/security`, `supabase/migrations`, `cloudflare` scan blindspots + `PIG_USER_SHA256` / `AIMEE_USER_SHA256`)
      3. `backend/Dockerfile.prod` (root execution, hardcoded port `8000`, missing `--timeout-graceful-shutdown 8` & `--no-access-log`)
      4. `backend/.dockerignore` (missing `.env.*`, `**/.env*`, `*.pem`, `*.key`)
      5. `frontend/__tests__/partner-portal-sentinel.test.tsx` (whitespace bracket/optional-chain & `searchParams?.get` / `tabiji:pt` / `data-pt` / `x-pt` gaps + flaky `<10ms` cold timing check)
  - **Round 6 — Post-Remediation Isolated Re-Verification (`findings_phase1_2_prepush_reverify_2026-12-26.json`, 5 targets)**:
    - **All 5/5 remediated targets verified `DISMISSED` (`confirmed_count: 0`, `dismissed_count: 5`, `inconclusive_count: 0`, exit `0`)**.
- **Candidate Hypotheses Artifacts**:
  - `docs/security/history/candidates/candidates_phase1_2_hardening_2026-12-26.json`
  - `docs/security/history/candidates/candidates_phase1_2_prepush_reverify_2026-12-26.json`
- **Validator Findings Artifacts (local archive, gitignored)**:
  - `docs/security/history/findings/findings_phase1_2_hardening_2026-12-26.json`
  - `docs/security/history/findings/findings_phase1_2_reverify_2026-12-26.json`
  - `docs/security/history/findings/findings_phase1_2_r3_partner_2026-12-26.json`
  - `docs/security/history/findings/findings_phase1_2_r4_partner_2026-12-26.json`
  - `docs/security/history/findings/findings_phase1_2_prepush_gap_2026-12-26.json`
  - `docs/security/history/findings/findings_phase1_2_prepush_reverify_2026-12-26.json`
- **Harness² Conservation**:
  - Round 6 Re-Verify: `total_validated (5) == confirmed (0) + dismissed (5) + inconclusive (0)` — **100% CONSERVED**.
  - Total Unique Canonical Targets: `12 == confirmed_unresolved (0) + remediated_verified (9) + dismissed (3)` — **100% CONSERVED**.
- **Security Coverage Ledger**: Atomically updated from `659 → 671` targets (`+9 REMEDIATED`, `+3 DISMISSED`, 0 historical entries altered), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Executive Summary

| Metric | Count | Breakdown |
|---|---:|---|
| Unique Canonical Sentinel Targets Audited | 12 | 2 Cloudflare Edge Workers + 2 Dockerfiles + 1 `.dockerignore` + 1 Service Worker + 1 Frontend Component + 2 Supply-Chain Configs + 3 Security Sentinel Tests |
| Unresolved `CONFIRMED` Vulnerabilities | 0 | 100% of Round 1 / Round 3 / Round 4 / Round 5 findings remediated and re-verified `DISMISSED` |
| Ledger Entries Added (`REMEDIATED`) | 9 | `edge-shield`, `poi-service`, `expense-dialog`, `partner-portal-sentinel`, `package.json`, `test_capsules_security_sentinel`, `test_test_user_pool_sentinel`, `Dockerfile.prod`, `.dockerignore` |
| Ledger Entries Added (`DISMISSED`) | 3 | `backend/Dockerfile`, `frontend/app/sw.ts`, `.github/dependabot.yml` |
| Unresolved `INCONCLUSIVE` | 0 | `poi-service` closed `DISMISSED` in R2; `package.json` 4-step `validation_plan` closed 100% empirically |

---

## 2. 12-Target Attack Surface Coverage Matrix

| # | Target ID | Trust Boundary | Final Verdict | Ledger Status | Key Evidence |
|---:|---|---|---|---|---|
| 1 | `cloudflare/edge-shield/worker.js:edge_shield_jwt_type_iss_canonical_and_nostore` | `browser_to_edge` | R1 `DISMISSED` | `REMEDIATED` | Blocks `mcp_refresh`/`tabiji-oauth-code`, RFC 4648 §3.5 canonical base64url + exact 32-byte sig, O(n) `jsonNestingExceeds(32)`, HMAC before `JSON.parse`, `exp`/`nbf` via `hasOwnProperty`, strict `Bearer `, `Cache-Control: no-store` on 401/503 |
| 2 | `cloudflare/poi-service/worker.js:poi_service_jwt_fallback_normalization_and_nostore` | `browser_to_edge` | R2 `DISMISSED` | `REMEDIATED` | Hardened `verifyJwtSub` when `SESSION_SECRET` set (zero `X-User-ID` fallback), lowercase normalization on JWT & Service-Binding fallback, `Cache-Control: no-store` via `jsonResponse()` |
| 3 | `backend/Dockerfile:cloudrun_uvicorn_keepalive_graceful_and_nonroot` | `authenticated_to_internal` | R1 `DISMISSED` | `DISMISSED` | Shell-form `CMD exec uvicorn` expands `${PORT}` & forwards PID 1 `SIGTERM`, `--timeout-keep-alive 65` (`SEAM-09`), `--timeout-graceful-shutdown 8`, `--no-access-log`, non-root `appuser` |
| 4 | `frontend/components/expense-dialog.tsx:expense_dialog_async_rate_mounted_guard` | `browser_runtime` | R1 `CONFIRMED` → R2 `DISMISSED` | `REMEDIATED` | `runAsyncTask` explicit error callbacks, `Array.isArray(list)` guard, per-effect closure `isMounted`, `clearTimeout(timer)`, `0` extra React Compiler bailouts, verified in Chrome E2E |
| 5 | `frontend/__tests__/partner-portal-sentinel.test.tsx:partner_isolation_regex_and_uuid_guard` | `ci_security_gate` | R1/R3/R4/R5 `CONFIRMED` → R6 `DISMISSED` | `REMEDIATED` | Lookahead-guarded O(n) dual regexes (27 adversarial inputs `0.03ms–0.94ms`), covers whitespace bracket/optional-chain, `searchParams?.get`/`params.get`, `tabiji:pt`/`data-pt`/`x-pt` (excluding `pt-br`), 18 zero-FP safe samples, min-of-3 `< 250ms` `measureMinMs` |
| 6 | `frontend/app/sw.ts:sw_serwist_turbopack_worker_api_and_fallback_isolation` | `browser_to_edge` | R5 `DISMISSED` | `DISMISSED` | `@serwist/turbopack/worker` swap preserves `isSensitiveOrDynamicApiRequest -> NetworkOnly` before `...defaultCache`, `purgeLegacyApiCaches`, `cleanResponse`, and `sanitizePushLink` |
| 7 | `.github/dependabot.yml:dependabot_maplibre_exclude_and_group_scope` | `ci_security_gate` | R5 `DISMISSED` | `DISMISSED` | Valid Dependabot v2 `exclude-patterns: ["maplibre-gl"]` isolates MapLibre into dedicated PR without suppressing version or security updates |
| 8 | `frontend/package.json:frontend_deps_nextjs_1653_overrides_and_maplibre_pin` | `ci_security_gate` | R5 `INCONCLUSIVE` → Empirically Closed | `REMEDIATED` | Next.js `16.5.3` (5 HIGH + 3 MOD patches) + 20 safe deps + `tw-animate-css 1.5.0`; `npm audit --omit=dev == 0`; `semver` 7.x→`7.8.6`/6.x→`6.3.1`; `maplibre-gl` pinned `6.22.0`; `tsc=0`, `eslint=0`, `161/161` vitest, `next build=0`, Chrome E2E `0` errors |
| 9 | `backend/tests/test_capsules_security_sentinel.py:residual_protected_user_uuids_in_unit_test` | `ci_security_gate` | R5 `CONFIRMED` → R6 `DISMISSED` | `REMEDIATED` | Replaced residual `Pig`/`Aimee` protected UUIDs with synthetic RFC 4122 v4 `...0007`/`...0008` placeholders; full-repo sweep verified zero tracked leaks |
| 10 | `backend/tests/test_test_user_pool_sentinel.py:forbidden_uuid_sentinel_coverage_and_blindspots` | `ci_security_gate` | R5 `CONFIRMED` → R6 `DISMISSED` | `REMEDIATED` | Added `PIG_USER_SHA256`/`AIMEE_USER_SHA256`, expanded `scan_roots` to `docs/security`, `supabase/migrations`, `cloudflare`, pruned `os.walk`, scoped `findings_*.json` skip matching `.gitignore:80`, allowlisted only immutable `20261014_standardize_test_users.sql` (`13/13` mutation tests pass) |
| 11 | `backend/Dockerfile.prod:dockerfile_prod_python314_hardening_parity` | `authenticated_to_internal` | R5 `CONFIRMED` → R6 `DISMISSED` | `REMEDIATED` | Added non-root `appuser` + `COPY --chown=appuser:appuser` + `USER appuser` + `exec uvicorn ... --port ${PORT:-8000} --timeout-keep-alive 65 --timeout-graceful-shutdown 8 --no-access-log` |
| 12 | `backend/.dockerignore:dockerignore_build_context_secret_and_log_exclusion` | `ci_security_gate` | R5 `CONFIRMED` → R6 `DISMISSED` | `REMEDIATED` | Expanded `.env.*`, `**/.env*`, `*.pem`, `**/*.pem`, `*.key`, `**/*.key` with trailing `!.env.example` negation (`20/20` Moby patternmatcher simulation pass) |

---

## 3. Final Pre-Push Verification Gates

- **Backend Pytest**: `1,918 passed, 5 skipped` (exit `0`), including expanded `test_test_user_pool_sentinel.py` (with `13/13` negative/positive leak-mutation assertions) and `test_capsules_security_sentinel.py`.
- **Frontend Static & Unit Gates**: `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors / `0` warnings), `npx vitest run` (`161/161` files, `1,590 passed | 4 skipped`), `Next.js 16.5.3 build` (exit `0`), `npm audit --omit=dev == 0`.
- **Browser Real-DOM E2E (Chrome DevTools MCP)**: Live `https://www.tabijiapp.com` (BEFORE) vs local `127.0.0.1:3000` (AFTER) across `1280×800` & `390×844` Light/Dark modes: `0` hydration warnings, `0` JS errors, `0` broken images, `0` overflow, `/sw.js` `200`, `maplibre-gl-worker-6.22.0.mjs` `200`.
- **Neural Seam & Ledger Guards**: `python scripts/neural_seam_harness.py` (`10/10 HEALTHY`), `python scripts/validate_security_ledger.py` (`671` targets conserved, exit `0`).
- **Residual Shallow-Verification Note**: `docker` CLI is not installed on this Windows host, so `backend/Dockerfile.prod` & `backend/.dockerignore` were verified by exact static/sentinel analysis and Moby `patternmatcher` simulation rather than a live local `docker build`.
