# Security Sentinel Adversarial Audit Report — MCP Sliding Refresh Token & Semver Override (`mcp_refresh_semver`)

- **Audit Date**: `2026-12-25`
- **Topic**: `mcp_refresh_semver` (Item 1: MCP OAuth 2.1 180-Day Sliding `mcp_refresh` + Real DB `credential_version` Revocation & Hardening + Item 2A: Version-Scoped `semver@^7.0.0` Override for Dependabot `#130` / `CVE-2026-137201`)
- **Baseline Commit**: `19d1e6e` (`main`)
- **Scope**: `5` modified tracked files (`backend/routers/mcp.py`, `backend/tests/conftest.py`, `frontend/package.json`, `frontend/package-lock.json`, `docs/security/reports/latest_neural_complication_report.md`) + `1` new sentinel test suite (`backend/tests/test_mcp_sliding_refresh_token_sentinel.py`), with **5 canonical security targets** audited by physically isolated `agy.exe -p --sandbox` subagents (`Security Sentinel v2.4.0`).
- **Validator Engine & Transparency Disclosure**:
  - **Round 1 (`findings_mcp_refresh_semver_2026-12-25.json`)**: 2 `DISMISSED` (`mcp_oauth_refresh_token_separation_and_revocation`, `deps_rejects_mcp_refresh_as_bearer`), 1 `INCONCLUSIVE` timeout on combined `authorization_code` slice (split for Round 2), 1 `INCONCLUSIVE` on `frontend/package.json` requesting lockfile & runtime CLI verification (closed 100% empirically via its 5-step `validation_plan`).
  - **Round 2 (`findings_mcp_authcode_retry_2026-12-25.json`)**: Split `authorization_code` into 2 focused slices -> `mcp_oauth_authorize_and_basic_auth` **`DISMISSED`**, and `mcp_oauth_authorization_code_exchange_and_pkce` **`CONFIRMED`** (caught HS256 base64url trailing-bit 4x single-instance replay + explicit empty-string `redirect_uri=""` / whitespace `client_id` bypass).
  - **Remediation & Bonus Adversarial Hardening**: Remediated the Round 2 `CONFIRMED` findings (canonical `tbj_jws:sha256(header.payload)` replay key checked before `OAUTH_CODES`, RFC 4648 §3.5 canonical base64url verification on all 3 JWS segments, `math.isfinite(exp_ts)` + `max(now + 300, exp_ts)`, explicit empty-string `redirect_uri`/`client_id` rejection while preserving Chesterton's Fence `None` omission compatibility) plus 4 additional edge-case defenses (JSON duplicate-key HPP via `object_pairs_hook`, `Basic\t` whitespace smuggling, duplicate `Authorization` header smuggling via `getlist`).
  - **Round 3 (`findings_mcp_post_remediation_2026-12-25.json`)**: Re-audited both remediated slices via isolated `agy.exe -p --sandbox` -> **2 / 2 `DISMISSED`**, **0 `CONFIRMED`**, **0 `INCONCLUSIVE`**.
- **Candidate Hypotheses Artifact**: `docs/security/history/candidates/candidates_mcp_refresh_semver_2026-12-25.json`
- **Validator Findings Artifacts (local archive, gitignored)**:
  - `docs/security/history/findings/findings_mcp_refresh_semver_2026-12-25.json`
  - `docs/security/history/findings/findings_mcp_authcode_retry_2026-12-25.json`
  - `docs/security/history/findings/findings_mcp_post_remediation_2026-12-25.json`
- **Harness² Conservation**: `total_validated (5) == confirmed_unresolved (0) + remediated_verified (4) + dismissed (1)` — **100% CONSERVED**.
- **Security Coverage Ledger**: Atomically updated from `636 → 641` targets (`+4 REMEDIATED`, `+1 DISMISSED`, 0 historical entries altered), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Executive Summary

| Metric | Count | Breakdown |
|---|---:|---|
| Canonical Sentinel Targets Audited | 5 | 4 backend OAuth/JWT trust-boundary targets + 1 frontend supply-chain override target |
| Unresolved `CONFIRMED` Vulnerabilities | 0 | Round 2 `CONFIRMED` defect patched & re-verified `DISMISSED` in Round 3 |
| Final `REMEDIATED` Ledger Entries Added | 4 | `mcp_oauth_refresh_token_separation_and_revocation`, `mcp_oauth_authorize_and_basic_auth`, `mcp_oauth_authorization_code_exchange_and_pkce`, `semver_v7_scoped_override_integrity` |
| Final `DISMISSED` Ledger Entries Added | 1 | `backend/utils/deps.py:deps_rejects_mcp_refresh_as_bearer` |
| Unresolved `INCONCLUSIVE` | 0 | `semver` 5-step empirical validation plan 100% satisfied (`npm ls semver --all`, `npm audit --omit=dev == 0`, 0 vendored semver) |

**Security Gate Verdict**: **PASS (0 unresolved `CONFIRMED`, 0 `INCONCLUSIVE`, 1,885 backend tests passed, 1,561 frontend tests passed, `tsc=0`, `eslint=0`, `next build=0`, `npm audit --omit=dev=0`, `neural_seam_harness=10/10`, Cloud Run `ENV=production` verified)**.

---

## 2. 5-Target Attack Surface Coverage Matrix

| # | Target ID | Trust Boundary | Vectors Checked | Round 1–2 (`agy.exe`) | Round 3 / Empirical Close | Ledger Status | Key Evidence |
|---:|---|---|---|---|---|---|---|
| 1 | `backend/routers/mcp.py:mcp_oauth_refresh_token_separation_and_revocation` | `public_to_authenticated` | `oauth_refresh_token_forgery_type_confusion_revocation_bypass_hpp_and_dos` | R1 `DISMISSED` | R3 `DISMISSED` (post JSON HPP & Basic hardening) | `REMEDIATED` | Enforces `type == "mcp_refresh"` (180d sliding rotation + fresh `jti`), verifies DB `users.credential_version` (`400 invalid_grant` on mismatch/not_found, `503` on error/prod-unavailable), blocks form & JSON duplicate-key HPP, >64KB/deep-nested JSON/NaN, and malformed JWS |
| 2 | `backend/routers/mcp.py:mcp_oauth_authorize_and_basic_auth` | `public_to_authenticated` | `oauth_open_redirect_jwt_client_id_bypass_and_basic_auth_smuggling` | R2 `DISMISSED` | R3 `DISMISSED` (`Basic\t` & multi-header hardened) | `REMEDIATED` | Strict redirect allowlist + `urlunsplit` reconstruction; `extract_valid_user_id` allows only `_ALLOWED_CONNECTION_TOKEN_TYPES`; bounded `OAUTH_CODES` (`<=10,000`); `_parse_basic_auth_client_id` uses `getlist("authorization")`, rejects multi-header Basic smuggling, `Basic\t`, >32KB Base64, and parses RFC 6749 §2.3.1 `unquote_plus` |
| 3 | `backend/routers/mcp.py:mcp_oauth_authorization_code_exchange_and_pkce` | `public_to_authenticated` | `oauth_code_replay_pkce_bypass_and_revoked_account_token_minting` | R2 **`CONFIRMED`** | R3 `DISMISSED` | `REMEDIATED` | Round 2 caught HS256 base64url trailing-bit 4x replay & explicit `""` param bypass; fixed via canonical `tbj_jws:sha256(header.payload)` replay key checked before `OAUTH_CODES`, RFC 4648 §3.5 canonical base64url check on all 3 JWS segments, `math.isfinite(exp_ts)` + `max(now+300, exp_ts)`, explicit empty `redirect_uri`/`client_id` rejection, constant-time PKCE S256, and prod Fail-Closed DB check |
| 4 | `backend/utils/deps.py:deps_rejects_mcp_refresh_as_bearer` | `public_to_authenticated` | `token_type_confusion_privilege_escalation` | R1 `DISMISSED` | — | `DISMISSED` | `get_verified_user()` & `get_optional_verified_user()` enforce strict allowlists (`device_session`/`session`/`mcp_session`) and `_LOCAL_JWT_ISSUERS` fail-fast 401/None with 0 external Supabase Auth network calls for `type="mcp_refresh"` |
| 5 | `frontend/package.json:semver_v7_scoped_override_integrity` | `supply_chain_build` | `dependency_override_major_version_breakage_or_redos_residual` | R1 `INCONCLUSIVE` (static package.json only) | Empirical 5-step plan `PASS` | `REMEDIATED` | Version-scoped `"semver@^7.0.0": "^7.8.6"` unifies all 5 `7.x` edges (`@serwist/next`, `@serwist/turbopack`, `is-bun-module`, `@typescript-eslint/typescript-estree`, `sharp`) to single root `7.8.6`, leaves all 5 `6.x` edges untouched at `6.3.1`, eliminates Dependabot `#130` (`npm audit --omit=dev == 0`), 0 vendored semver in `@serwist/*`, and 0 `semver` refs in compiled `public/sw.js` |

---

## 3. Remediated Findings & Adversarial PoCs

### Finding 1 (Item 1 Core — 30-Day Shared-Token Expiry & Hardcoded `ver: 1` → `REMEDIATED`)
- **Root Cause**: `backend/routers/mcp.py` previously issued the identical 30-day `device_session` JWT as both `access_token` and `refresh_token` with hardcoded `"ver": 1`, and returned the unrotated old `refresh_token` on refresh—causing guaranteed HTTP 400 expiry at Day 30 (evidenced by 15x 45-byte `{"detail":"Invalid or expired refresh_token"}` responses to Google `OpenAuth` on 2026-12-24).
- **Fix Applied**: Separated 30-day `device_session` access tokens from 180-day sliding `mcp_refresh` tokens (rotated with fresh `jti` on every refresh), fetched live `users.credential_version` from Supabase with fail-closed production handling (`ENV=production` verified on Cloud Run), added RFC 6749 §5.2 `error`/`error_description` + FastAPI `detail` parity with `Cache-Control: no-store` / `Pragma: no-cache`, and registered `__reset_mcp_oauth_caches_for_testing()` in `backend/tests/conftest.py`.

### Finding 2 (Round 2 `CONFIRMED` → `REMEDIATED` → Round 3 `DISMISSED`)
- **Root Cause**:
  1. `CONSUMED_OAUTH_CODES` keyed by raw `code` allowed flipping the 2 unused trailing bits of the 43-char HS256 base64url signature to produce 3 alternate strings accepted by PyJWT 2.13 (`4x` single-instance replay; redeeming mutated first also left original redeemable in `OAUTH_CODES`).
  2. Explicit empty strings `redirect_uri=""` and `client_id="   "` bypassed truthiness checks (`if redirect_uri and ...`).
  3. Subsequent adversarial probing also uncovered JSON duplicate-key HPP, non-canonical base64url header/payload segments, `Basic\t` whitespace bypass, and duplicate `Authorization` header smuggling.
- **Fix Applied**: Canonical `tbj_jws:sha256(header.payload)` replay key checked before `OAUTH_CODES`, RFC 4648 §3.5 canonical unpadded base64url validation on all 3 JWS segments, `math.isfinite(exp_ts)` + `max(now + 300, exp_ts)`, `_reject_duplicate_json_keys` `object_pairs_hook`, `_parse_basic_auth_client_id` `getlist("authorization")` + strict `0x20` space check, and explicit empty-string `redirect_uri`/`client_id` rejection.
- **In-Memory PoC Coverage**: `backend/tests/test_mcp_sliding_refresh_token_sentinel.py` (all scenarios + Mantis Block G benign controls, verified across `1,885 passed, 5 skipped`).

### Finding 3 (Item 2A — Dependabot `#130` / `CVE-2026-137201` on `semver@7.8.5` → `REMEDIATED`)
- **Fix Applied**: Added `"semver@^7.0.0": "^7.8.6"` to `frontend/package.json` `"overrides"` and regenerated `frontend/package-lock.json`.
- **Empirical Verification**: `npm ls semver --all` confirms 5/5 `7.x` edges deduped to `7.8.6` and 5/5 `6.x` edges untouched at `6.3.1`; `npm audit --omit=dev` reports `0 vulnerabilities`; `frontend/public/sw.js` contains `0` `semver` references.

---

## 4. Code Archaeology & Deliberate Trade-Offs (Chesterton's Fence)

| Area | Preserved Deliberate Behavior | Rationale & Continuity |
|---|---|---|
| `None` omission of `redirect_uri` / `client_id` on `/api/oauth/token` | Omitted (`None`) fields remain tolerated when PKCE S256 & signed code succeed; only explicit `""` / whitespace / mismatched values are rejected | Preserves compatibility with non-conformant MCP clients & existing Perplexity/real-router contracts (`test_mcp_perplexity_oauth_sentinel.py#L171`, `test_mcp_real_router.py#L497,L644,L666`) |
| Stateless `tbj_code_` cross-instance fallback | Process-local `CONSUMED_OAUTH_CODES` + 300s TTL + PKCE S256 (no new DB table added) | Respects zero-unapproved-schema-change rule (Layer 0) and Cloud Run stateless multi-instance OAuth handoff |
| Stateless `mcp_refresh` rotation | Revoked immediately via DB `users.credential_version` bump + 180d TTL (no server-side `jti` blacklist table) | Matches AD-255/AD-305 stateless architecture; full revocation remains one click via recovery key rotation |
| `Basic \t<b64>` (space followed by tab) | Noted as optional defense-in-depth by Round 3 Sentinel (`DISMISSED`); header is still parsed and strictly validated (zero smuggling or bypass) | Acceptable marginal capability; `Basic\t<b64>` without space is strictly blocked with `400 invalid_client` |

---

## 5. Verification Gates Summary
- **Backend**: `cd backend; pytest -q` → **`1,885 passed, 5 skipped`** (0 failed)
- **Neural Seams**: `python scripts/neural_seam_harness.py` → **`10/10 HEALTHY`**, 0 sequelae
- **Frontend**: `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npx vitest run` (`160 files / 1,561 passed | 4 skipped`), `npx next build` (`0`), `npm ls semver --all` (7.x → `7.8.6`, 6.x → `6.3.1`), `npm audit --omit=dev` (`0 vulnerabilities`)
- **Cloud Run Production Verification**: `gcloud run services describe antigravity-backend` confirmed `ENV=production` active in production container spec.
- **Security Ledger Integrity**: `python scripts/validate_security_ledger.py` → **`641` targets conserved (exit `0`)**.
