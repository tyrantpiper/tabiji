# Security Sentinel Adversarial Audit Report — Option 1 Dependency Governance, Dev Advisories & MapLibre `6.23.1` (`option1_deps_maplibre`)

- **Audit Date**: `2026-12-28` (UTC+8)
- **Baseline Commit**: `465ee58` (`main`, uncommitted working tree pending human push gate)
- **Audit Engine**: `security-sentinel` v2.4.0 (`agy.exe -p --sandbox`, `runner.py --mode fast`, physically isolated subagents) + Phase 0 isolated `git worktree` spike
- **Final Verdict**: **PASS (`0` `CONFIRMED` / `0` `INCONCLUSIVE` / `3/3` targets verified `DISMISSED`)**
- **Candidate Artifact**: [candidates_option1_deps_maplibre_2026-12-28.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_option1_deps_maplibre_2026-12-28.json)
- **Security Coverage Ledger**: Atomically updated from `703 → 706` targets (`408 remediated, 0 verified/unresolved, 298 dismissed/safe`, `+3 DISMISSED`), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Executive Summary & Harness² Conservation

| Round | Mode | Total Targets | Confirmed | Dismissed | Inconclusive | Conservation Check |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Round 1** (`findings_option1_deps_maplibre.json`) | `fast` (isolated, 3 parallel, 90s) | 3 | 0 | 1 | 2 (`package.json`, `maplibre-worker.ts` 90s CLI timeout) | `0 + 1 + 2 = 3` ✅ |
| **Round 1b Retry** (`findings_option1_retry_pkg.json`) | `fast` (isolated, sequential, 150s) | 1 | 0 | 1 | 0 | `0 + 1 + 0 = 1` ✅ |
| **Round 1b Retry** (`findings_option1_retry_worker.json`) | `fast` (isolated, sequential, 150s) | 1 | 0 | 1 | 0 | `0 + 1 + 0 = 1` ✅ |
| **Round 2 Re-verify** (`findings_option1_retry_worker_r2.json`) | `fast` (isolated, post-trim hardening, 150s) | 1 | 0 | 1 | 0 | `0 + 1 + 0 = 1` ✅ |
| **Round 3 Re-verify** (`findings_option1_retry_worker_r3.json`) | `fast` (isolated, post-prerelease/length hardening, 150s) | 1 | 0 | 1 | 0 | `0 + 1 + 0 = 1` ✅ |
| **Final Net** | — | **3** | **0** | **3** | **0** | **`0 + 3 + 0 = 3` ✅** |

> **Target ID Normalization Note**: Sequential single-target retries emitted bare file paths (`"frontend/package.json"`, `"frontend/lib/maplibre-worker.ts"`). Upon archival into `security-coverage-ledger.json`, IDs are normalized to canonical `<path>:<slug>` matching `candidates_option1_deps_maplibre_2026-12-28.json`.
> **Defense-in-Depth Tightening Applied (R1b → R2 → R3)**: Round 1b noted that stripping disallowed characters prior to regex check in `resolveMapLibreWorkerVersion()` could coerce malformed strings like `"6.23.1-rc?v=1"` into `"6.23.1-rcv1"` instead of falling back (fixed in R2 via `.trim()` + strict regex). Reviewer audit (R2 → R3) further discovered that `(?:-[0-9A-Za-z.-]+)?` still allowed trailing-dot prereleases (`"6.23.1-rc."`, `"6.23.1-."`) to synthesize `..mjs` filenames, allowed malformed prereleases (`"6.23.1-.rc"`, `"6.23.1--rc"`), and had no length cap; tightened to `MAX_MAPLIBRE_VERSION_LEN = 64` + structured linear regex `/^[0-9]+(?:\.[0-9]+){1,2}(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/`, locked by unit tests, and re-validated in Round 3 (`DISMISSED`).

---

## 2. 3-Target Attack Surface Coverage Matrix

| # | Canonical Ledger Target ID | Trust Boundary | R1 Verdict | Final Verdict | Key Evidence |
|---:|---|---|:-:|:-:|---|
| 1 | `.github/dependabot.yml:option1_wave_a_semver_major_ignore_preserves_security_updates` | `public_to_authenticated` | `DISMISSED` | `DISMISSED` | Uses `update-types` exclusively (`version-update:semver-major` for `"*"`, `version-update:semver-minor` for `"lucide-react"`) with zero `versions:` keys so Dependabot Security Updates stay 100% active; preserves `"maplibre-gl"` and `"react-map-gl"` in `groups.npm-dependencies.exclude-patterns`. |
| 2 | `frontend/package.json:option1_wave_b1_c_scoped_overrides_dotenv_removal_maplibre_6231` | `browser_runtime` | `INCONCLUSIVE` (90s timeout) | `DISMISSED` (R1b Retry) | Disjoint version-scoped overrides `semver@^6.0.0` (`^6.3.2`), `semver@^7.0.0` (`^7.8.6`), and `parse5@^8.0.0` (`^8.1.1`) eliminate both dev advisories (`npm audit=0`, `npm audit --omit=dev=0`) without colliding; retains `eslint-plugin-react-hooks@7.0.1` and `react-map-gl@8.1.3`; removes zero-reference `dotenv`; exact-pins `maplibre-gl@6.23.1`. |
| 3 | `frontend/lib/maplibre-worker.ts:option1_wave_c_versioned_worker_6231_fallback_sanitization` | `browser_runtime` | `INCONCLUSIVE` (90s timeout) | `DISMISSED` (R3 Re-verify) | `resolveMapLibreWorkerVersion()` trims, enforces `<=64` chars, and validates against structured anchored linear regex `SAFE_MAPLIBRE_VERSION_RE` plus `!trimmed.includes("..")`, rejecting `../`, `?v=`, trailing-dot `..mjs` (`6.23.1-rc.`, `6.23.1-.`), malformed prereleases (`6.23.1-.rc`, `6.23.1--rc`, `6.23.1-rc?v=1`), oversized inputs, and empty/whitespace env values to `"6.23.1"`; imports only `setWorkerUrl` (zero `maplibre-gl/package.json` bundle leak). |

---

## 3. Code Archaeology & Regression Guard Matrix

| Modified / Removed Logic | `legacy_function` | `design_intent` | `regression_risk` & Replacement Coverage |
| :--- | :--- | :--- | :--- |
| `.github/dependabot.yml` `/frontend` `ignore:` | Allowed all routine major PRs and `lucide-react` minor PRs, exhausting the 10-PR quota (`#56–#65`) | Weekly routine maintenance with map packages excluded from group PRs | Using `versions:` would suppress Security Updates; fixed via `update-types: ["version-update:semver-major"]` + `lucide-react` `semver-minor` while keeping `maplibre-gl`/`react-map-gl` in `exclude-patterns`, guarded by `wave2-auth-and-refresh-storm-sentinel.test.ts`. |
| `frontend/package.json` `dotenv` removal + scoped `overrides` | Declared `dotenv@^17.4.2` in `devDependencies`; only scoped `semver@^7.0.0` override | Legacy leftover from early local tooling; `semver@^7.0.0` preserved `@babel`/`eslint` `semver@6` | Full-repo scan confirmed 0 `frontend/` imports of `dotenv` (Python `python-dotenv` in `backend/` untouched). Adding `semver@^6.0.0: ^6.3.2` and `parse5@^8.0.0: ^8.1.1` closes `GHSA-rfgr-cjwv-66j6` and `GHSA-wp8c-jm64-5g84` (`npm audit=0`) with zero drift in `semver@7.8.6` or `react-map-gl@8.1.3`. |
| `frontend/lib/maplibre-worker.ts` + `public/sw.js` (`6.22.0 → 6.23.1`) | Hardcoded `FALLBACK_MAPLIBRE_VERSION = "6.22.0"` and stripped chars without strict regex rejection | Physical versioned worker URL avoids Serwist `?v=` miss and `#9268` `_mult` mismatch | Updated fallback to `6.23.1`, replaced strip-then-use with `.trim()` + anchored semver regex + `..` guard, rebuilt `public/maplibre/maplibre-gl-worker-6.23.1.mjs` (`506,788 B`, 0 `sourceMappingURL`) and `public/sw.js` (`47.79 KiB`). Post-deploy Cloudflare single-URL purge of `https://www.tabijiapp.com/sw.js` required to close 4h edge cache window. |

---

## 4. Verification Evidence (Sandbox + Live Workspace + Local Chrome)

- **Phase 0 Isolated Git Worktree Spike**: Fresh `npm install`, `npm audit=0`, `npm audit --omit=dev=0`, `tsc=0`, `eslint=0`, `vitest` `165/165` (`1,637 passed | 4 skipped`), `next build` `19/19`, exact lockfile diff verified (`0` added, `1` removed `dotenv`, `11` version updates only), worktree cleanly removed.
- **Live Workspace Final Gates**: `npm audit=0`, `npm audit --omit=dev=0`, `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npm run test:run` (`165/165` files, `1,637 passed | 4 skipped`), `npm run build` (Turbopack `19/19`), backend sentinel `pytest` (`37/37` passed).
- **Local Production Runtime (`next start` + Chrome headless WebGL)**: `/maplibre/maplibre-gl-worker-6.23.1.mjs` HTTP `200` (`506,508` chars, 0 `sourceMappingURL`), `/sw.js` HTTP `200` (contains `6.23.1`, 0 `6.22.0`), `/pt/fumu` rendered `canvas.maplibregl-canvas` (`1`) with `0` `pageErrors` and `0` `maplibreErrors`.
- **Pre-Push Live 5-Cloud Baseline (`2026-12-28`)**: Cloud Run `antigravity-backend-00295-bfl` `/health` `200` (`error_logs: 0` in 24h), GitHub CodeQL `0 open`, `www.tabijiapp.com/sw.js` vs `travel-pwa-five.vercel.app/sw.js` ETag aligned (`75794939d3cf02e84cd1e274fd23e1e3`), `www` `Cache-Control: public, max-age=14400, must-revalidate`.
