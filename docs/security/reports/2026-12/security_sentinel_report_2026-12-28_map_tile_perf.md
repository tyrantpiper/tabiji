# Security Sentinel Adversarial Audit Report — Map Tile CacheFirst, Immutable Worker Header & Preconnect (`map_tile_perf`)

- **Audit Date**: `2026-12-28` (UTC+8)
- **Baseline Commit**: `2cbd4a9` (`main`, uncommitted working tree pending human push gate)
- **Validator Engine**: `security-sentinel` v2.4.0 (`runner.py --mode fast`, physically isolated `agy.exe -p --sandbox`, Zero Prompt Contamination)
- **Pre-Execution Audit**: `findings_map_tile_perf_precheck_2026-12-28.json` (`3 targets`: 0 `CONFIRMED`, 2 `DISMISSED`, 1 `INCONCLUSIVE` pre-edit context) — all 4 architectural recommendations incorporated prior to implementation.
- **Post-Execution Audit**: `findings_map_tile_perf_2026-12-28.json` (**`total_validated (4) == confirmed (0) + dismissed (4) + inconclusive (0)` — 100% CONSERVED**).
- **Candidate Artifact**: [candidates_map_tile_perf_2026-12-28.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_map_tile_perf_2026-12-28.json)
- **Security Coverage Ledger**: Atomically updated `706 → 710 targets` (`408 remediated, 0 verified/unresolved, 302 dismissed/safe`, `+4 DISMISSED`), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Attack Surface Coverage Matrix

| # | Canonical Ledger Target ID | Trust Boundary | Verdict | Key Evidence |
|---:|---|---|:-:|---|
| 1 | `frontend/lib/sw-routing.ts:immutable_openfreemap_tile_matcher_and_redos_guard` | `browser_to_edge` | `DISMISSED` | Enforces `!sameOrigin`, `GET`, `https:`, exact host `tiles.openfreemap.org`, default port (`""`), empty query (`""`), and linear O(1) anchored snapshot path regex `/^\/planet\/\d{8}_\d{6}(?:_[a-z0-9]{1,8})?\/\d{1,2}\/\d{1,7}\/\d{1,7}\.pbf$/`; rejects mutable `/planet`, queries, spoofed hosts, and traversal. |
| 2 | `frontend/app/sw.ts:priority0_api_networkonly_and_immutable_tile_cache_separation` | `browser_to_edge` | `DISMISSED` | Promotes `isSensitiveOrDynamicApiRequest` (`NetworkOnly`) to index `0` of `runtimeCaching`; separates `map-tiles-immutable` (`CacheFirst`, 30d, 500 entries, `statuses:[200]`, `purgeOnQuotaError:true`) ahead of mutable `map-tiles` (`NetworkFirst`, 4s timeout, 7d, 100 entries, `statuses:[200]`, `purgeOnQuotaError:true`). |
| 3 | `frontend/next.config.mjs:versioned_maplibre_worker_immutable_header_and_security_merge` | `browser_to_edge` | `DISMISSED` | Additive rule scoped strictly to `/maplibre/maplibre-gl-worker-:version([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z._-]+)?).mjs` sets `Cache-Control: public, max-age=31536000, immutable` while inheriting all 5 global security headers; cannot match `/sw.js` or unversioned worker. |
| 4 | `frontend/app/layout.tsx:openfreemap_anonymous_preconnect_order_and_privacy` | `browser_to_edge` | `DISMISSED` | Places `<link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />` (zero cookies, reusable by MapLibre CORS fetch) and `<link rel="dns-prefetch" ... />` strictly after both high-priority splash `preload` images. |

---

## 2. Empirical Runtime & Unit Verification
- **Static & Unit Gates**: `npm run build` (`19/19`, `public/sw.js` `48.88 KiB`), `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npm run test:run` (`165/165` files, `1,641 passed | 4 skipped` including new Gate 6 tests in `sw-security-hygiene-sentinel.test.ts`).
- **Live Local `next start` Header Verification**:
  - `GET /maplibre/maplibre-gl-worker-6.23.1.mjs` → `200`, `Cache-Control: public, max-age=31536000, immutable` + all 5 global security headers intact.
  - `GET /sw.js` → `200`, `Cache-Control: public, max-age=0` (zero `immutable` leak).
- **Live `@mcp:chrome` Service Worker CacheStorage Verification**:
  - `map-tiles` (`NetworkFirst`) contains strictly `https://tiles.openfreemap.org/planet`.
  - `map-tiles-immutable` (`CacheFirst`) contains strictly timestamped `.pbf` snapshots (`.../planet/20261220_080001_pt/14/13667/7133.pbf`, `.../13/6833/3566.pbf`).
  - `0` Hydration warnings, `0` CSP-Report-Only violations.
