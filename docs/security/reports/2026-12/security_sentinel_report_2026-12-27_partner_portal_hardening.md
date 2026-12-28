# Security Sentinel Adversarial Audit Report — Partner Portal `/pt/fumu` 5-Point Hardening (`partner_portal_hardening`)

- **Audit Date**: `2026-12-27` (UTC+8)
- **Commit Audited**: `e3e8891` (`fix(partner): harden /pt/fumu dynamic Taipei dates, copy, media, sitemap SSOT, and edge sid`)
- **Baseline Commit**: `488b86f` (`main`)
- **Audit Engine**: `security-sentinel` v2.4.0 (`agy.exe -p --sandbox`, `runner.py --mode fast`, physically isolated subagents)
- **Final Verdict**: **PASS (`0` `CONFIRMED` / `0` `INCONCLUSIVE` / `6/6` targets verified `DISMISSED`)**
- **Candidate Artifact**: [candidates_partner_1to5_2026-12-27.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_partner_1to5_2026-12-27.json)
- **Security Coverage Ledger**: Atomically updated from `697 → 703` targets (`408 remediated, 0 verified/unresolved, 295 dismissed/safe`, `+6 DISMISSED`), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Executive Summary & Harness² Conservation

| Round | Mode | Total Targets | Confirmed | Dismissed | Inconclusive | Conservation Check |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Round 1** (`findings_partner_1to5.json`) | `fast` (isolated) | 6 | 0 | 5 | 1 (`telemetry.ts` 90s CLI timeout) | `0 + 5 + 1 = 6` ✅ |
| **Round 1b Retry** (`findings_telemetry_retry.json`) | `fast` (isolated) | 1 | 0 | 1 | 0 | `0 + 1 + 0 = 1` ✅ |
| **Final Net** | — | **6** | **0** | **6** | **0** | **`0 + 6 + 0 = 6` ✅** |

> **Target ID Normalization Note**: In the isolated retry artifact (`findings_telemetry_retry.json`), the validator emitted bare file path `"frontend/lib/partners/telemetry.ts"`. Upon archival into `security-coverage-ledger.json`, the canonical target ID is normalized to `"frontend/lib/partners/telemetry.ts:pt_fix_05_client_sid_storage_and_iab_resilience"` to match `candidates_partner_1to5_2026-12-27.json` and enforce strict `<path>:<slug>` ledger hygiene.

---

## 2. 6-Target Attack Surface Coverage Matrix

| # | Canonical Ledger Target ID | Trust Boundary | R1 Verdict | Final Verdict | Key Evidence |
|---:|---|---|:-:|:-:|---|
| 1 | `backend/routers/partner_trips.py:pt_fix_01_dynamic_taipei_dates_and_zero_pii_log` | `authenticated_to_internal` | `DISMISSED` | `DISMISSED` | Uses explicit UTC-aware `_now_utc()` converted via `safe_get_zoneinfo("Asia/Taipei", fallback="Asia/Taipei")`, preserves multi-day spans via `calculate_trip_days(trip_meta, max_item_day=max_day)` (avoiding `parse_trip_date_span` truncation), deep-copies templates before applying dates, preserves `already_claimed` dates without `UPDATE`, and logs only zero-PII fields (`partner_slug`, `status`, `start_date`, `end_date`, `lang`). |
| 2 | `cloudflare/edge-shield/worker.js:pt_fix_05_edge_sid_validation_and_vm_sandbox` | `browser_to_edge` | `DISMISSED` | `DISMISSED` | Enforces `Object.getPrototypeOf(parsed) === Object.prototype`, own-key allowlist `PT_ALLOWED_KEYS`, strict `/^[a-f0-9]{8,32}$/` `sid` written to `blobs[4]` (`""` when omitted), dual-layer `Content-Length` + streaming `reader.cancel()` `<=1024B` (`413`), pure-ASCII byte loop (zero `TextDecoder` / zero named `export` for Node `vm` sandbox compatibility), full `499` abort guards, and zero-PII termination at edge (`204`). |
| 3 | `frontend/lib/partners/telemetry.ts:pt_fix_05_client_sid_storage_and_iab_resilience` | `browser_runtime` | `INCONCLUSIVE` (90s timeout) | `DISMISSED` (R1b Retry) | All `window.sessionStorage` accesses wrapped in `try/catch` with `inMemorySid` fallback for Safari/IAB blocked storage; tampered non-hex `tabiji_pt_sid` fails `SID_REGEX` (`/^[a-f0-9]{16}$/`) and regenerates cleanly (never persists or emits corrupt values); safe fallback when `crypto.getRandomValues` unavailable; zero `try/finally` (React Compiler clean); exact production host allowlist (`tabijiapp.com`, `www.tabijiapp.com`). |
| 4 | `frontend/lib/partners/registry.ts:pt_fix_03_04_https_image_gate_and_sitemap_ssot` | `browser_runtime` | `DISMISSED` | `DISMISSED` | Both `toSafePartnerImageUrl()` and `getSafeEnvCloudinaryAsset()` delegate to `toSafeExternalHref()` (rejecting control chars, backslashes, `javascript:`/`data:`/`//`, and `@` userinfo via WHATWG `URL`) and enforce explicit `https://` post-condition (before and after `getOptimizedImageUrl()`), guaranteeing strict CSP `img-src https:` compliance. |
| 5 | `frontend/components/partners/PartnerVenueView.tsx:pt_fix_03_image_rendering_and_error_isolation` | `browser_runtime` | `DISMISSED` | `DISMISSED` | Gates both `heroImageUrl` and `step.imageUrl` through `toSafePartnerImageUrl()`; isolates broken URLs via URL-keyed `failedImageUrls` state with functional updater; sets `referrerPolicy="no-referrer"` and omits `select-none` on `<img>`; renders `priceLabel` as auto-escaped React text with `shrink-0 tabular-nums`. |
| 6 | `frontend/app/sitemap.ts:pt_fix_04_static_ppr_sitemap_ssot` | `public_to_authenticated` | `DISMISSED` | `DISMISSED` | Zero `new Date()`/`Date.now()` calls (Next.js 16 `cacheComponents`/PPR deterministic static dates), strictly delegates partner routes to `getIndexablePartners()` SSOT shared with `app/pt/[slug]/page.tsx`, preventing draft/non-indexable partner leaks into `sitemap.xml`. |

---

## 3. Code Archaeology & Regression Guard Summary

| Modified Logic | `legacy_function` | `design_intent` | `regression_risk` & Coverage |
| :--- | :--- | :--- | :--- |
| `partner_trips.py` dynamic dates | Copied static `"2026-12-25"` from `PARTNER_TRIP_TEMPLATES` | Prevented `None` dates causing `Invalid Date` on trip cards | Static dates aged into `AFTER_TRIP`; replaced with `Asia/Taipei` + `calculate_trip_days` while preserving template immutability and `already_claimed` dates (`test_partner_claim_and_share_hardening.py`, 34 passed). |
| `edge-shield/worker.js` 5-blob `sid` | Wrote 4 blobs `[slug, event, lang, target]` without session dedup | Zero-PII `<1ms` edge analytics compatible with Node `vm` test sandbox | Adding `TextDecoder` or named `export` breaks `prod-auth-and-edge-resilience.test.ts`; deploying frontend before `wrangler deploy` causes `400 UNEXPECTED_KEYS`. Verified Five-Cloud Ordered Rollout (`edge-shield` v`44c30ba0-52f1-426f-a0fd-e55ec0e7fdc0` deployed first). |
| `registry.ts` + `PartnerVenueView.tsx` | Passed raw image URLs or skipped `step.imageUrl`/`priceLabel` | Optional photo/price fields pending partner confirmation | Allowing `http:` violates CSP `img-src https:`; fixed via `toSafePartnerImageUrl`, URL-keyed `failedImageUrls`, `referrerPolicy="no-referrer"`, and 4-lang `offerHint` removing `uppercase PREVIEW` (`partner-portal-sentinel.test.tsx`). |
| `sitemap.ts` + `page.tsx` SSOT | Hardcoded `/pt/fumu` independently in `sitemap.ts` | Avoided dynamic dates breaking Next.js 16 PPR | Draft/ended partners could leak into `sitemap.xml`; unified via `isPartnerIndexable()` / `getIndexablePartners()` with deterministic static `lastModified`. |

---

## 4. Verification & Five-Cloud Production Evidence (`e3e8891`)

- **Automated Gates**: Backend `pytest -q` `2,058 passed, 5 skipped` (34/34 in `test_partner_claim_and_share_hardening.py`); Frontend `tsc=0`, `eslint=0`, `vitest` `162/162` files (`1,607 passed | 4 skipped`, React Compiler `err=0`), `next build` `19/19` pages; 6 frozen core files `0` diff.
- **Five-Cloud Ordered Rollout (Live Verified `2026-12-27`)**:
  1. **Cloudflare `edge-shield`** (`44c30ba0-52f1-426f-a0fd-e55ec0e7fdc0`, deployed before frontend): missing Origin `403`, legacy 4-key `204`, new 5-key `sid` `204 Cloudflare-Worker-Active`, invalid `sid` `400 INVALID_SID`, `>1024B` `413 PAYLOAD_TOO_LARGE`.
  2. **GitHub CI & CodeQL**: `CI #52109096399` PASS, `Deploy Backend to Cloud Run #52109096406` PASS, `CodeQL #52109095269` PASS (`0` open alerts).
  3. **Cloud Run (`00293-pxr`) & Vercel (`www.tabijiapp.com`)**: `/health` `200`, unauthenticated `/api/trips/claim-partner` `401 no-store`, `/pt/fumu` `200 HIT` (`71,548B`, `tabiji_pt_sid` live, 0 forbidden quota jargon), `/sitemap.xml` `200`, Chrome `390×844` full E2E claim verified `2026-12-27` dynamic date + GDPR `200` cleanup (`cloudinary_assets: 0`).
