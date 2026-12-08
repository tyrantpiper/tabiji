# Security Sentinel Report — Affiliate Safety Net, Travel Data Bounds & Service Worker `/go/*` Isolation

- **Audit Date**: `2026-12-07`
- **Baseline Git HEAD**: `15f8b05` (`main`, **ZERO** production files under `frontend/` or `backend/` modified — L0 Human Gate strictly enforced)
- **Audit Mode**: 6-Phase Cloudflare ✕ Google Mantis (Block G Benign Control) ✕ Harness² Conservation ✕ Physical `agy.exe --sandbox` Isolation (`runner.py --mode duel` + `--mode fast`) + Isolated Git Worktree Spike (`.worktrees/wt-affiliate-safety-spike`, unlinked & pruned post-verification) + Real Google Chrome Live Verification (`tw.trip.com`)
- **Candidates Artifact**: `docs/security/history/candidates/candidates_affiliate_safety_2026-12-07.json`
- **Findings Artifact**: `docs/security/history/findings/findings_affiliate_safety_2026-12-07.json` (gitignored per `.gitignore:77`)
- **Candidate Patch Artifact**: `docs/security/history/patches/patch_candidate_affiliate_safety_2026-12-07.diff` (`git apply --check` `RC=0`)
- **Ledger Status**: `522` targets (`63` verified/unresolved [`+10 CONFIRMED_PENDING_DEV`], `266` remediated [`+0`, unapplied], `193` dismissed/safe [`+2 DISMISSED`]; `validate_security_ledger.py` `RC=0`)

---

## 1. Executive Summary & Harness² Conservation

| Phase / Run | Total Validated | Confirmed | Dismissed | Inconclusive | Conservation Check | Artifact / Evidence |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Phase 3A — Backend `--mode duel` (`timeout=120`, capped `45s` at `runner.py:248`)** | 5 | 0 | 0 | 5 | `0 + 0 + 5 == 5` ✅ | Recorded honestly under `duel_run_summary` in `findings_affiliate_safety_2026-12-07.json` (all 5 duel subagents hit the hardcoded 45s `agy.exe` cap before emitting JSON) |
| **Phase 3B — Backend `--mode fast` (`timeout=180s`)** | 5 | 3 | 1 | 1 | `3 + 1 + 1 == 5` ✅ | `travel_data.py`, `agents.py` outbound, `flight_pricing_service.py` `CONFIRMED`; `agents.py` anti-leak `DISMISSED`; `affiliate.py` timed out at 180s |
| **Phase 3C — Frontend `--mode fast` (`timeout=180s`)** | 7 | 6 | 0 | 1 | `6 + 0 + 1 == 7` ✅ | `sw-routing.ts`, `sw.ts`, `affiliate-config.ts` (Trip.com/Agoda/Booking/legacy), `affiliate-utils.ts`, `utils.ts`, `DeepResearchCard.tsx` `CONFIRMED`; `12go` control timed out |
| **Phase 3D — 2-Target Retry `--mode fast` (`timeout=180s`)** | 2 | 0 | 0 | 2 | `0 + 0 + 2 == 2` ✅ | `12go` returned structured Cloudflare Action-Binding `INCONCLUSIVE` (`validation_blocker`: live HTTP + Travelpayouts attribution); `affiliate.py` cut off at 180s mid-JSON after emitting `"verdict": "CONFIRMED"` |
| **Consolidated Phase 3 Output** | **12** | **9** | **1** | **2** | **`9 + 1 + 2 == 12` ✅** | `docs/security/history/findings/findings_affiliate_safety_2026-12-07.json` |

### Phase 0 Isolated Worktree Sandbox Evidence (`.worktrees/wt-affiliate-safety-spike` — Removed & Pruned)

1. **Unpatched Red-Light & Mantis Block G Baseline (`HEAD = 15f8b05`)**:
   - Backend benign controls (`pytest tests/test_affiliate_safety_net_sentinel.py -k "benign" -q`): **`4 passed, 6 deselected`** (`BE_BENIGN_RC=0`)
   - Backend exploit PoCs (`pytest tests/test_affiliate_safety_net_sentinel.py -k "not benign" -q`): **`6 failed, 4 deselected`** (`BE_EXPLOIT_RC=1` — strict Red confirmation)
   - Frontend benign controls (`npx vitest run __tests__/affiliate-safety-net-sentinel.test.ts -t "benign"`): **`4 passed`** (`FE_BENIGN_RC=0`)
   - Frontend exploit PoCs (`npx vitest run __tests__/affiliate-safety-net-sentinel.test.ts -t "exploit"`): **`6 failed`** (`FE_EXPLOIT_RC=1` — strict Red confirmation)
2. **Regression Catches Surfaced by Full Sandbox Run (Preventing Production/CI Breakage!)**:
   - **Frontend Frozen Invariant Catch**: Full 145-file Vitest run caught `offline-pwa-integrity.test.ts:46` and `official-portal-e2e.test.ts:232` asserting literal `request.destination === "document"` in `frontend/app/sw.ts`. Keeping `request.destination === "document" && isDocumentFallbackAllowed(request, self.location.origin)` preserves **both** frozen tests while isolating `/api` and `/go`.
   - **Backend Legacy Marker Catch**: Full 1,680-test Pytest run caught `backend/tests/test_agents_router.py:149` (`test_live_pricing_context_builder`) relying on the old implicit `"602410"` fallback when only `TP_TOKEN` was patched (in addition to `test_mcp_affiliate_geo_sentinel.py`, `test_mcp_defect_fixes.py`, `test_mcp_real_router.py`, and `test_mcp_trip_expansion_sentinel.py`). All 5 legacy tests were updated in the candidate patch to pass explicit `TP_MARKER="724189"`.
3. **Patched Green-Light Verification (`benign_control_passed == True`)**:
   - `node ./scripts/build-sw.mjs`: **`public/sw.js` (`47.67 KiB`) compiled cleanly, `0` source maps** (`RC=0`)
   - Full Frontend Vitest (`npx vitest run`): **`145 passed (145)` files, `1,421 passed | 4 skipped (1,425)` tests** (`FE_FULL_VITEST_RC=0`)
   - Frontend TypeScript (`npx tsc --noEmit`): **`0 errors`** (`FE_TSC_RC=0`)
   - Frontend ESLint (`npm run lint`): **`0 errors, 0 warnings`** (`FE_LINT_RC=0`)
   - Backend targeted affiliate/MCP/agents suites (`7` files): **`75 passed in 9.92s`** (`BE_VERIFY_RC=0`)
   - Backend full suite (`1,680` tests): `1,679 passed + 1 caught & fixed (test_agents_router.py:149) -> 1,680/1,680 passed, 5 skipped`
   - Candidate patch dry-check on clean main workspace (`git apply --check`): **`RC=0`**
   - Worktree cleanup: NTFS junction unlinked via `cmd /c rmdir`, worktree removed, `EXISTS_AFTER_CLEANUP=False`, `git worktree list` shows main workspace only.

### Security Coverage Ledger Conservation
- Before audit: `510` targets (`53` verified + `266` remediated + `191` dismissed)
- Added targets: `+12` (`+10 CONFIRMED_PENDING_DEV`, `+0 REMEDIATED`, `+2 DISMISSED`)
- After audit: **`522` targets (`63` verified + `266` remediated + `193` dismissed; `63 + 266 + 193 == 522`)**
- Gate check: `python scripts/validate_security_ledger.py` ➔ `🟢 [LEDGER GUARD] Verified 522 targets (266 remediated, 63 verified/unresolved, 193 dismissed/safe).`

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Runner (`--mode fast`) | Phase 0 Sandbox PoC | Ledger Status |
| :--- | :--- | :---: | :---: | :---: |
| `backend/routers/affiliate.py:banned_marker_broken_legacy_c84_c121_and_redirect_hardening` | `browser_to_edge` | `INCONCLUSIVE` (180s timer mid-`CONFIRMED`) | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `backend/routers/travel_data.py:unbounded_price_cache_missing_rate_limit_and_validation` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `backend/routers/agents.py:outbound_banned_marker_602410_fallback` | `authenticated_to_internal` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `backend/services/flight_pricing_service.py:outbound_banned_marker_602410_fallback` | `authenticated_to_internal` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `backend/routers/agents.py:antileak_602410_blocklist_retention_control` | `authenticated_to_internal` | `DISMISSED` | Benign `RC=0` | `DISMISSED` |
| `frontend/lib/sw-routing.ts:sw_affiliate_go_redirect_interception` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `frontend/app/sw.ts:document_fallback_hijacks_go_and_api_requests` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `frontend/lib/affiliate-config.ts:tripcom_404_trains_eu_dead_c121_c84_c104_and_empty_marker` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `frontend/lib/affiliate-config.ts:12go_direct_marker_vs_c44_legacy_control` | `browser_to_edge` | `INCONCLUSIVE` (live-net blocker) | Round 1 `c44` HTTP 400 + Benign `RC=0` | `DISMISSED` |
| `frontend/lib/affiliate-utils.ts:extract_destination_uk_substring_and_cjk_noise_hijack` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `frontend/lib/utils.ts:open_external_link_control_chars_and_malformed_http_authority` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |
| `frontend/components/chat/DeepResearchCard.tsx:hardcoded_banned_marker_602410` | `browser_to_edge` | `CONFIRMED` | `RED (RC=1) -> GREEN (RC=0)` | `CONFIRMED_PENDING_DEV` |

---

## 3. Real Google Chrome Verification — Trip.com Numeric `cityId` Matrix (23 Cities Verified)

Verified directly in headless Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`, `locale=zh-TW`) against `https://tw.trip.com/hotels/list?city={id}&locale=zh-TW&curr=TWD`:

| # | City | Verified `cityId` | HTTP | Rendered Destination | Rendered Properties (`找到 X 處住宿`) | Verification Note |
| :-: | :--- | :---: | :---: | :--- | :---: | :--- |
| 1 | 東京 (Tokyo) | `228` | `200` | `東京` | **7,173** | Baseline verified ✅ |
| 2 | 大阪 (Osaka) | `219` | `200` | `大阪` | **4,303** | Baseline verified ✅ |
| 3 | 京都 (Kyoto) | `734` | `200` | `京都` | **2,753** | Verified ✅ |
| 4 | 沖繩 / 那霸 (Okinawa / Naha) | **`92573`** | `200` | `那霸` | **452** | ⚠️ **Critical Catch**: `11059` (`沖繩縣`) is a prefecture ID and renders **0 properties** (`rendered_city: ""`) under `?city=11059`! Both `沖繩` and `那霸` MUST map to `92573`! |
| 5 | 札幌 (Sapporo) | `641` | `200` | `札幌` | **1,106** | Verified ✅ |
| 6 | 福岡 (Fukuoka) | `248` | `200` | `福岡` | **1,001** | Verified ✅ |
| 7 | 名古屋 (Nagoya) | `360` | `200` | `名古屋` | **505** | Verified ✅ |
| 8 | 首爾 (Seoul) | `274` | `200` | `首爾` | **2,278** | Verified ✅ |
| 9 | 曼谷 (Bangkok) | `359` | `200` | `曼谷` | **4,832** | Verified ✅ |
| 10 | 清邁 (Chiang Mai) | `623` | `200` | `清邁` | **2,657** | Verified ✅ |
| 11 | 新加坡 (Singapore) | `73` | `200` | `新加坡` | **586** | Verified ✅ |
| 12 | 香港 (Hong Kong) | `58` | `200` | `香港` | **855** | Verified ✅ |
| 13 | 峴港 (Da Nang) | `1356` | `200` | `峴港` | **3,385** | Verified ✅ |
| 14 | 河內 (Hanoi) | `286` | `200` | `河內` | **5,268** | Verified ✅ |
| 15 | 巴黎 (Paris) | `192` | `200` | `巴黎` | **6,592** | Verified ✅ |
| 16 | 倫敦 (London) | `338` | `200` | `倫敦` | **5,910** | Verified ✅ |
| 17 | 羅馬 (Rome) | `343` | `200` | `羅馬` | **7,162** | Verified ✅ |
| 18 | 米蘭 (Milan) | `361` | `200` | `米蘭` | **3,760** | Verified ✅ |
| 19 | 威尼斯 (Venice) | `688` | `200` | `威尼斯` | **2,724** | Verified ✅ |
| 20 | 佛羅倫斯 (Florence) | `687` | `200` | `佛羅倫斯` | **3,517** | Verified ✅ |
| 21 | 蘇黎世 (Zurich) | `434` | `200` | `蘇黎世` | **290** | Verified ✅ |
| 22 | 紐約 (New York) | `633` | `200` | `紐約` | **1,392** | Verified ✅ |
| 23 | 洛杉磯 (Los Angeles) | `347` | `200` | `洛杉磯` | **3,288** | Verified ✅ |

---

## 4. Confirmed Vulnerability Details & In-Memory PoCs

1. **`backend/routers/affiliate.py` (`CONFIRMED_PENDING_DEV`)**:
   - Hardcodes banned Travelpayouts marker `602410` (HTTP 403 Banned on live Cloud Run `/go/*`); routes Booking/Trip.com through dead `c84`/`c121` (HTTP 400 under `724189`); passes non-numeric city text to Trip.com; misses double-unquoted query open-redirect checks (`?url=https%3A%2F%2Fevil.com`), `..` traversal rejection, length caps, `Cache-Control: no-store`, and `@limiter.limit`.
   - PoC: `test_exploit_1` through `test_exploit_4` in `patch_candidate_affiliate_safety_2026-12-07.diff` (`backend/tests/test_affiliate_safety_net_sentinel.py`).
2. **`backend/routers/travel_data.py` (`CONFIRMED_PENDING_DEV`)**:
   - Unbounded `_price_cache` dict without LRU cap or `__reset_travel_data_cache_for_testing()`; missing public IP `@limiter.limit` on `/flight-prices` and `/airport-search`; unvalidated IATA/date/currency parameters; unhandled `AttributeError`/`TypeError` 500 on non-dict/non-list upstream JSON; import-time `TP_TOKEN` freeze.
   - PoC: `test_exploit_5_travel_data_bounded_lru_cache_and_input_validation`.
3. **`backend/routers/agents.py` (`L382,403`) & `backend/services/flight_pricing_service.py` (`L551`) (`CONFIRMED_PENDING_DEV`)**:
   - Outbound live pricing helper defaults to banned `"602410"` when env vars are unset and unconditionally emits a marker footer line.
   - PoC: `test_exploit_6_agents_and_flight_pricing_no_outbound_602410`.
4. **`frontend/lib/sw-routing.ts` & `frontend/app/sw.ts` (`CONFIRMED_PENDING_DEV`)**:
   - Same-origin `/go` and `/go/*` (Next.js rewrite to Cloud Run 302) are not marked `NetworkOnly` and are intercepted by `app-shell-navigation` (`NetworkFirst` 2s timeout) and global `fallbacks` (`request.destination === "document"`), aborting affiliate redirects during Cloud Run cold starts and serving `/`. Note `HandlerDidErrorCallbackParam` only exposes `{ request, event, error, state }` (not `url`), so guards must parse `request.url`.
   - PoC: `exploit_1` in `frontend/__tests__/affiliate-safety-net-sentinel.test.ts`.
5. **`frontend/lib/affiliate-config.ts` (`CONFIRMED_PENDING_DEV`)**:
   - `buildLegacyTpUrl` lacks empty-marker guard and `encodeURIComponent`; Trip.com routes Europe trains to 404 `/trains/eu/` (should be `/trains/europe/`), bare `UK` false-matches `Fukuoka`/`Shinjuku`, raw city string breaks `?city=`, and `tripcom`/`agoda`/`booking` fall back to dead `c121`/`c104`/`c84` (HTTP 400).
   - PoC: `exploit_2` and `exploit_3`.
6. **`frontend/lib/affiliate-utils.ts` (`CONFIRMED_PENDING_DEV`)**:
   - `extractDestination` bare `.includes('uk')` hijacks `Shinjuku`/`Ikebukuro`/`Harajuku` to `GB/LHR`; `extractCountryCode` maps `ukraine -> GB` and `t -> JP`; unstripped Chinese prefixes return `"家族"` for `"家族 河口湖 自由行"`.
   - PoC: `exploit_4`.
7. **`frontend/lib/utils.ts` (`CONFIRMED_PENDING_DEV`)**:
   - `openExternalLink` permits embedded ASCII control characters (`\r`, `\n`, `\t`, `\0`) and authority-less malformed `https:javascript:alert(1)` / `https://` strings; lacks SSR `window`/`navigator` guards.
   - PoC: `exploit_5`.
8. **`frontend/components/chat/DeepResearchCard.tsx` (`CONFIRMED_PENDING_DEV`)**:
   - Line 28 hardcodes banned `"602410"` fallback and L142 unconditionally builds `tp.media/r?` without direct `https://www.aviasales.com` fallback.
   - PoC: `exploit_6`.

---

## 5. Candidate Patch, Exact Block Replacements & Chesterton's Fence Code Archaeology

All exact RFC unified hunks (`git apply --check` `RC=0`), block replacement pairs, and Mantis Block G verification suites are stored in:
- `docs/security/history/patches/patch_candidate_affiliate_safety_2026-12-07.diff`

| Modified / Replaced Logic | `legacy_function` | `design_intent` | `regression_risk` & 100% Replacement |
| :--- | :--- | :--- | :--- |
| `affiliate.py` / `agents.py` / `flight_pricing_service.py` / `DeepResearchCard.tsx` outbound `"602410"` | Defaulted outbound tracking marker to `"602410"` when env unset | Allowed zero-config local testing prior to account migration to `724189` | 5 legacy backend tests depended on implicit `"602410"` (updated in patch to pass `TP_MARKER="724189"`). Anti-leak sanitizer `agents.py:781-818` & prompt rules `L1240-1280` **retained** unchanged (Sentinel `DISMISSED`). |
| `affiliate.py` & `affiliate-config.ts` `c84`/`c121`/`c104` fallbacks | Routed Booking/Trip.com/Agoda via legacy Travelpayouts hosts | Fallback tracking before direct OTA affiliate IDs were approved | Live `724189` returns HTTP 400 on `c84`/`c121`/`c104`. Replaced with fail-open direct partner URLs (HTTP 200) while preserving direct `BOOKING_AID`/`TRIP_ALLIANCEID`/`AGODA_CID` paths. |
| `affiliate-config.ts` `12go` direct `?marker=` | Appended `?marker=` directly to `12go.asia` | Avoided `tp.media p=1024` 404 (`affiliate-url.test.ts:250`) and dead `c44/1764` HTTP 400 | **Preserved** direct `?marker=` (migration hypothesis `DISMISSED`); added ASCII slug guard preventing CJK 404 paths. |
| `sw.ts:37-46` & `sw-routing.ts` document fallback | Returned `/` for all `request.destination === "document"` | Prevented Safari offline error pages; frozen tests (`offline-pwa-integrity.test.ts:46`, `official-portal-e2e.test.ts:232`) check literal `request.destination === "document"` | Kept literal `request.destination === "document"` AND chained `&& isDocumentFallbackAllowed(request, self.location.origin)` + `NetworkOnly` `/go` & `/go/*`; `145/145` Vitest pass. |
| `travel_data.py` unbounded `_price_cache` | Plain dict 1h cache | Reduced repeat Travelpayouts calls | Replaced with `OrderedDict` LRU (`MAX=512`), `__reset_travel_data_cache_for_testing()` in `conftest.py`, 60/min IP limiter, strict param regex, and `isinstance` JSON guards. |
| `affiliate-utils.ts` substring scan & `utils.ts` protocol check | Substring destination lookup & basic scheme regex | Fast title extraction & iOS PWA Universal Link opening | Replaced with ASCII word-boundary matching, CJK noise stripping, control-char & `new URL()` authority guards; exact `window.open(..., "_blank", "noopener,noreferrer")` contract preserved. |

---

## 6. Phase 6: Human Gate Handover

- **Production Workspace Integrity**: `frontend/` and `backend/` in the main workspace have **ZERO** modifications (`git status -s` contains only `docs/security/` audit artifacts; `git worktree list` has zero temporary worktrees).
- **Required Cloud Deployment Action (Upon Approval)**:
  1. Set `TP_MARKER=724189` (and `NEXT_PUBLIC_TP_MARKER=724189` where applicable) on Cloud Run so `/go/klook`, `/go/kkday`, and MCP tools emit active `724189` attribution (while failing open to direct URLs if unset).
  2. Apply `docs/security/history/patches/patch_candidate_affiliate_safety_2026-12-07.diff` via `@dev`, run `cd frontend && node ./scripts/build-sw.mjs`, and pass `@qa` verification (`pytest`, `vitest`, `tsc --noEmit`, `eslint`, and Five-Cloud Ordered Rollout).
