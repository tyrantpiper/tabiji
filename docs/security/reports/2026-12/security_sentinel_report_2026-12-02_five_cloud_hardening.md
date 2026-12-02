# 🛡️ Security Sentinel Adversarial Audit & Safety-Net Report — Five-Cloud Health Hardening (Track 1–4)

> **Audit Date**: `2026-12-02`  
> **Pipeline**: Security Sentinel 6-Phase Pipeline (Phase 0 Isolated Git Worktree Spiking ✕ Phase 2–3 `runner.py --mode duel`/`--mode fast` ✕ Phase 4 Mantis Block G Red→Green ✕ Phase 5 Harness² Ledger Conservation)  
> **Baseline Commit**: `0e373fe`  
> **Candidate Diff**: [patch_candidate_five_cloud_hardening_2026-12-02.diff](file:///d:/Project/tabiji/travel-pwa/docs/security/history/patches/patch_candidate_five_cloud_hardening_2026-12-02.diff)

---

## 1. Executive Summary

| 維度 | 數量 / 結果 |
|---|---|
| 審計範圍 | Track 1 (Supabase Migration / `base.py` / `trips.py`) · Track 2 (`main.py` / `poi_service.py` / `deploy-backend.yml` / `conftest.py`) · Track 3 (`build-sw.mjs` / `sw.js.map` / `.gitignore`) · Track 4 (`cleanup_broken_cloudinary_urls.py`) |
| 納管目標總數 (New Targets) | **6**（全數已修補並通過 Mantis Block G 雙面驗證 → `REMEDIATED`） |
| 沙盒 Mantis Block G Red→Green | Backend Benign **4/4 PASS (`RC=0`)** · Exploit Red **8/8 FAIL (`RC=1`)** → Post-Patch + Adversarial Review Hardening **13/13 PASS (`RC=0`)**；Frontend Gate 5 Red **1 FAIL / 12 PASS (`RC=1`)** → Post-Patch **13/13 PASS (`RC=0`)** |
| 獨立物理沙盒 `agy.exe` 審查 (`runner.py`) | Pre-Patch `--mode duel`/`--mode fast` 執行並確認 `assert_findings_conservation`；Post-Patch `--mode fast` 針對 `main.py`、`poi_service.py`、`trips.py`、`build-sw.mjs` 全獲 `DISMISSED`（0 殘留缺陷） |
| 沙盒全量回歸門禁 | Backend `pytest -q`: **1,012 passed, 5 skipped** · Frontend `tsc`: **0 errors** · `eslint`: **0 errors** · `vitest`: **139 files / 1,284 passed** · `next build --webpack`: **PASS** |

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Pre-Patch Red PoC | Post-Patch Verdict |
|---|---|---|---|---|
| `supabase/migrations/20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql:trigger_noop_and_atomic_reorder_rpc` | `authenticated_to_internal` | `trigger_scalar_22023_and_stringified_jsonb_leak`, `reorder_toctou_and_40p01_deadlock`, `security_definer_dac_privilege_escalation` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` |
| `backend/routers/trips.py:reorder_items_atomic_rpc_and_max_length_500` | `authenticated_to_internal` | `unbounded_batch_reorder_dos`, `async_event_loop_blocking_regression`, `cross_tenant_and_private_item_bola`, `lock_contention_500_masking` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `backend/main.py:health_exempt_trusted_host_middleware` | `browser_to_edge` | `host_header_bypass_trailing_slash_307`, `host_header_bypass_non_health_routes_and_websocket` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `backend/services/poi_service.py:search_overpass_async_dns_and_cooldown` | `authenticated_to_internal` | `event_loop_sync_dns_blocking`, `upstream_timeout_amplification_and_probe_stampede`, `cross_test_singleton_state_leak` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `frontend/scripts/build-sw.mjs:disable_sw_sourcemap_production_exposure` | `browser_to_edge` | `production_source_map_exposure`, `unchecked_sw_build_http_response` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `backend/scripts/cleanup_broken_cloudinary_urls.py:url_level_404_cleanup_safety_net` | `authenticated_to_internal` | `mixed_row_live_200_asset_loss`, `spoofed_cloudinary_host_ssrf`, `cwe22_backup_path_traversal_and_git_leak` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` |

---

## 3. Code Archaeology Matrix (Chesterton's Fence Gate B)

| 變更 / 刪除項目 | Legacy Function (原職責) | Design Intent (設計初衷) | Regression Risk & Replacement Parity (刪除風險與 100% 承接) |
|---|---|---|---|
| `DROP INDEX public.idx_itineraries_public_id` / `idx_user_preferences_user_id` / `idx_capsule_trip_day` | 支援 `public_id`、`user_id`、`(itinerary_id, day_number)` 查詢 | 早期手建索引，後續表格已具備相同欄位之 UNIQUE 約束索引 | **零退化**：既有 UNIQUE 索引 100% 承接查詢，刪除零命中重複索引可降低寫入放大。 |
| `ALTER TABLE public.itineraries DROP CONSTRAINT itineraries_user_id_fkey` | 參照 `public.profiles(id)` 之外鍵 | 早期 Supabase Auth 範本遺留；線上實證 `profiles` 0 列且 `itineraries.user_id` 全 NULL | **零退化**：專案已採用 `public.users` 雙軌引繼碼模型（`created_by`），移除指向空表之衝突外鍵避免日後誤攔寫入。 |
| `webhook_cleanup_cloudinary()` 新增 `itineraries` DELETE / `itinerary_items` / `expenses` 早退守衛 | 每筆 `UPDATE/DELETE` 無條件發送 `pg_net` 至 `cleanup-cloudinary` | 早期為確保不漏刪 Cloudinary 檔案採無條件派發 | **防漏刪承接**：完整保留 `20261126` Vault HMAC、Mapillary `mly_*` 與 GIN `ryan_travel/spots` 引用計數；對字串化 JSONB (`preview_metadata`/`image_urls` 為 `'string'`) 主動跳過早退交由 Edge Function `parseJsonIfString`；以 `CASE WHEN jsonb_typeof(...)='array'` 杜絕 `22023`；`expenses` 同步檢核 `image_url` 與 `details` 不分大小寫 `cloudinary`。 |
| `trips.py` `reorder_items` 迴圈改走 `reorder_itinerary_items_atomic` RPC | 逐筆 `UPDATE itinerary_items SET sort_order` | 早期單純迴圈實作，自然保證同批重複 `item_id` 最後一筆生效 | **100% 相容承接**：維持同步 `def`（不違反 Wave 3 AST 鐵律）、保留全數前置 BOLA/同行程/私密項守衛、SQL 交易內重驗授權並以 `ORDER BY id FOR NO KEY UPDATE` 防 `40P01` 死鎖、Python 與 SQL 雙層落實最後 `sort_order` + 最後非空 `time_slot` 合併；遇 `PGRST202` 或無 `updated_ids`（`FakeSupabase`）自動降級回迴圈。 |
| `main.py` `TrustedHostMiddleware` 替換為 `HealthExemptTrustedHostMiddleware` | 攔截所有不在 `ALLOWED_HOSTS` 之請求 | 防禦 Host Header Injection 與重導向投毒 | **嚴格最小豁免**：繼承 `TrustedHostMiddleware`，僅對 `type=='http' and not root_path and path=='/health' and method in ('GET','HEAD')` 放行零副作用純記憶體端點；`/health/`（阻斷 307 重導向）、`/api/health`、`POST`、`websocket` 與所有 API 100% 維持原有 `400` 封鎖。 |
| `git rm frontend/public/sw.js.map` ＋ `build-sw.mjs` `sourcemap: false` | 開發與建置期生成 Service Worker 除錯 Source Map | Serwist 預設開啟 sourcemap 供本機除錯 | **零運行影響**：Service Worker 執行期完全不依賴 `.map`；移出 `.map` 與 `sourceMappingURL` 可立即消滅線上 `355 KiB` 原始碼暴露並維持 `sw-security-hygiene-sentinel.test.ts` 全綠。 |

---

## 4. In-Memory PoC & Verification References

- Backend Mantis Block G Suite: [test_five_cloud_perf_and_safety_net_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_five_cloud_perf_and_safety_net_sentinel.py)
- Frontend Gate 5 Suite: [sw-security-hygiene-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/sw-security-hygiene-sentinel.test.ts)
- Deterministic Ledger Validator: `python scripts/validate_security_ledger.py`
