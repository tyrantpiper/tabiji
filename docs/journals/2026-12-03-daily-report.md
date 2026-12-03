# 📅 Daily Report - 2026-12-03 (五雲線上日誌深度探查、變更安全網對抗加固、Supabase 索引／觸發器／原子排序、Cloud Run 探針與全密鑰鎖版、30 筆 404 破圖無損清理及 Cloudflare WAF 啟用)

> **時間範圍**: `2026-12-02 02:12 ~ 2026-12-03 11:25` (UTC+8)
> **納入 Commits (`d1153fe..dc76b36`, 共 2 Commits, 全數通過 CI / CodeQL / 五雲線上實測)**:
> - `0e373fe` (`2026-11-28 13:24`): `chore(deps): upgrade Wave 1+2 deps, CI Node 24, and resolve Dependabot`（`4 files, +348/-334` — 關閉 Dependabot `#120`/`#121`，鎖留 `maplibre-gl 6.9.0` 與 `tailwind-merge 3.7.0`）
> - `dc76b36` (`2026-12-02 13:31`): `fix(five-cloud): add db indexes/trigger no-op/atomic reorder, overpass circuit breaker, cloudrun http probe, sw sourcemap strip & 404 cleanup script`（`20 files, +3,166/-42`）
> - **總增量 (`git diff d1153fe..dc76b36 --shortstat`)**: **`24 files changed, 3,514 insertions(+), 376 deletions(-)`**
>
> **全棧 Quality Gate 與五雲線上實測結果 (`dc76b36`)**:
> - **GitHub Actions (`dc76b36`)**: `CI` ✅、`Deploy Backend to Cloud Run` ✅ (`2m14s`)、`CodeQL` ✅
> - **自動化測試與守門**:
>   - Backend Pytest (`pytest -q`): **`1,013 passed, 5 skipped, 0 failed`**（基線 `1,000` ➔ **`1,013`**, `+13` Mantis Block G 雙面單測, `EXIT 0`）
>   - Frontend: `tsc --noEmit` (`0`)、`npm run lint` (`0`)、`vitest run` **`139 檔 / 1,284 passed, 4 skipped`**、`npm run build` (`11/11` PASS、`sw.js` `47.42 KiB`、零 `sw.js.map`／`sourceMappingURL`)
>   - Security Ledger (`scripts/validate_security_ledger.py`): **`482 targets` (`242 remediated, 53 verified/unresolved, 187 dismissed/safe`)** (`EXIT 0`)
>   - Neural Seam Harness (`scripts/neural_seam_harness.py`): **`10/10 seams Intact`** (`EXIT 0`)
> - **五雲線上實證**:
>   - **Supabase (`oudnkmigfueuyvxqpqwn`, PG 17)**: 套用 `20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql`；`EXPLAIN ANALYZE` 3/3 命中 Index Scan（`itineraries(created_by)` `0.18ms`、`expenses(itinerary_id)` `1.40ms`、`notifications(user_id, created_at DESC)` `3.20ms`）；3 個冗餘索引與殭屍外鍵 `itineraries_user_id_fkey` 移除；PG17 交易回滾 5/5 實測通過（純排序 0 次 `pg_net` 觸發、`image_urls=NULL` 零 `22023`、`int4` 溢位→`22023`、非成員→`forbidden`）。
>   - **Cloud Run (`antigravity-backend-00256-jay`)**: 100% 流量（`latestRevision: true`）、`--cpu-boost` ＋ HTTP `/health` Startup Probe 上線；**10/10 密鑰全入 GCP Secret Manager 且鎖定明確版號**（新增 `tp-api-token:1` 並授 Per-Secret `secretAccessor`，鎖定 `supabase-key:2`、`arcgis-api-key:1`、`recovery-pepper:1`、`session-secret-key:1`，0 明文、0 `:latest`）；`/api/travel-data/flight-prices?origin=TPE&destination=NRT` `200`（3 筆 TWD 票價）；次網域 `/health` `200`、`/health/` `400`、`/api/trips` `400`、`/docs` `404`。
>   - **Vercel (`dpl_2vmibDSEHf12VLN19QSWrhwWcmFZ`, `dc76b36`)**: `READY / production`；雙網域（`www.tabijiapp.com` / `travel-pwa-five.vercel.app`）`/sw.js.map` 皆 `404`、`/sw.js` 皆 `200`（`48,555 B`, `has_sourceMappingURL=False`）。
>   - **Cloudinary (`dnpcnwrcu`)**: `cleanup_broken_cloudinary_urls.py --execute` 分 2 批（`15 + 12`）清零 **27 列共 30 條 404 URL**（`failed=0`），重掃 2,592 列確認 **`404 Broken = 0`**；唯一混合列 `5b100704`（忍野八海大林駐車場）之有效家族照 `imt2jkewz3p7ahyrmvqv.jpg` 完整保留並升格為主圖（直連 `200` `66,912 B`、CF Proxy `200` `32,154 B`），27 列脫敏備份＋Rollback SQL 存於 `.gitignore` 保護目錄 `docs/migrations/backups/`。
>   - **Cloudflare (`tabijiapp.com`, Free Plan)**: 上線第 1 條自訂 WAF 阻斷規則（`1/5` 免費額度）；實測 `/.env`、`/api/.env`、`/api/config.php`、`/api/.aws/credentials`、`/wp-login.php`、`UA: TLM-Audit-Scanner/2.0` **6/6 邊緣直擋 `403` (`cf_edge_block=True`)**，正常首頁／`/api/health`／`/api/health/deep` **3/3 `200 OK`**。

---

## 1. 工程與檔案異動總覽 (`dc76b36`, 20 檔 `+3,166/-42`)

- **Supabase Migration**: [20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql](file:///d:/Project/tabiji/travel-pwa/supabase/migrations/20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql)（`+445`）。
- **Cloud Run 後端**: [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)（`+18/-1`）、[backend/models/base.py](file:///d:/Project/tabiji/travel-pwa/backend/models/base.py)（`+2/-2`）、[backend/routers/trips.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py)（`+121/-9`）、[backend/services/poi_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/poi_service.py)（`+91/-11`）、[.github/workflows/deploy-backend.yml](file:///d:/Project/tabiji/travel-pwa/.github/workflows/deploy-backend.yml)（`+2`）。
- **Vercel 前端與 PWA**: [frontend/scripts/build-sw.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/scripts/build-sw.mjs)（`+20/-3`）、[frontend/public/sw.js](file:///d:/Project/tabiji/travel-pwa/frontend/public/sw.js)（`+1/-2`）、刪除 `frontend/public/sw.js.map`（`-7`）、[frontend/__tests__/sw-security-hygiene-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/sw-security-hygiene-sentinel.test.ts)（`+16/-1`）、[.gitignore](file:///d:/Project/tabiji/travel-pwa/.gitignore)（`+2`）。
- **運維工具、雙面測試與資安台帳**: [backend/scripts/cleanup_broken_cloudinary_urls.py](file:///d:/Project/tabiji/travel-pwa/backend/scripts/cleanup_broken_cloudinary_urls.py)（`+575`）、[backend/tests/test_five_cloud_perf_and_safety_net_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_five_cloud_perf_and_safety_net_sentinel.py)（`+1,151`）、[backend/tests/conftest.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/conftest.py)（`+4/-1`）、[docs/security/security-coverage-ledger.json](file:///d:/Project/tabiji/travel-pwa/docs/security/security-coverage-ledger.json)（`+93/-4`, `482 targets`）與對應 Sentinel 報告／候選補丁。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **五雲近 7 日日誌全鏈路探查與偽異常證偽**：實查五雲日誌確認現役版本 0 筆真實用戶 5xx；以數據證偽 5 類良性雜訊（Cloudflare `cache.tabijiapp.com` 118 筆 `504` Cache MISS 統計假象、11 筆 Palo Alto `522`、`11/26` Cloudinary `844` 曝光／僅 `1.73 MB` 係當日體檢全庫 `HEAD` 巡檢、舊快取 Safari `401` 3 秒自動換票自癒、Supabase Realtime/PostgREST 閒置斷線），精準鎖定並清盤 4 類真實效能與資安隱患。
- **變更安全網雙輪對抗審查攔截 4 項 P0 生產地雷**：開工前經安全網與沙盒對抗審查，成功攔截「`5b100704` 混合列有效家族照物理誤刪」、「`webhook_cleanup_cloudinary` `image_urls IS NULL` 拋 `22023`」、「Cloud Run Per-Secret IAM／PowerShell `\r\n`／同鍵 503 空窗／Probe 400 啟動競態」、「Overpass 半開探測遇 HTML/`runtime error`/`CancelledError` 卡死」與「Cloudflare WAF 中綴 `ends_with` 語法錯」。
- **四軌併進全數上線並實測驗收**：完成 Supabase 索引／觸發器／原子排序 RPC、Cloud Run 全 10 把密鑰進 Secret Manager 鎖版與 HTTP Startup Probe、Vercel 撤除 `sw.js.map`、Cloudflare 免費版自訂 WAF 啟用，以及 27 列 30 條 404 破圖 URL 無損清理。

### 🏛️ Architecture Decisions
- **AD-273（Postgres 觸發器 Scalar-Safe No-Op 守衛、無死鎖原子批次排序 RPC 與實測導向索引瘦身契約）**：`webhook_cleanup_cloudinary()` 在 `itinerary_items`（完整比對 `cleanup-cloudinary/index.ts` 檢視的 5 媒體鍵 `image_url`/`image_urls`/`preview_metadata.{mapillary_thumb,map_image,og_image}`）、`expenses`（`image_url` + `lower(details) NOT LIKE '%cloudinary%'`）、`itineraries`（`UPDATE`/`DELETE`）全面補齊 no-op 早退；必先驗 `jsonb_typeof(...) <> 'string'` 防字串化 JSONB 漏刪，並以 `CASE WHEN jsonb_typeof(...) = 'array' THEN jsonb_array_length(...) > 0 ELSE false END` 杜絕 `'null'::jsonb` 拋 `22023`。`reorder_itinerary_items_atomic` 採 `SECURITY DEFINER`/`service_role`-only、`lock_timeout=3000ms`/`statement_timeout=8000ms`、UUID/INT4/`time_slot` 型別預檢、交易內重驗 `trip_members` 與 `created_by`、`ORDER BY id FOR NO KEY UPDATE` 預鎖防 `40P01` 死鎖、分離取 last-wins `sort_order` 與最後非空 `time_slot` 去重 CTE；`trips.py` `reorder_items` 維持同步 `def`（守住 Wave 3.2 AST 門禁）並對 `PGRST202`/`FakeSupabase` 安全降級。依 `pg_stat_statements` 實證補建 3 索引並移除 3 個 0 命中重複索引與殭屍外鍵 `itineraries_user_id_fkey`。
- **AD-274（Cloud Run 精確 `/health` HTTP Startup Probe 豁免與 Overpass 半開續冷卻熔斷契約）**：`main.py` 繼承 `TrustedHostMiddleware` 實作 `HealthExemptTrustedHostMiddleware`，僅對 `type=='http' and not root_path and path=='/health' and method in ('GET','HEAD')` 豁免 Host 檢查（嚴擋 `/health/` 307、`/api/*`、`POST`、`websocket`）；`deploy-backend.yml` 納入 `--cpu-boost` 與 HTTP `/health` Startup Probe（60s 預算），確保 `startup-cpu-boost` 持續至 Worker 與 Lifespan 完整就緒。`poi_service.py` `search_overpass` 統一 `TABIJI_USER_AGENT`、改走 `is_safe_url_async`、`logger.warning` 印出例外型別，實作連 2 敗 120s 熔斷（涵蓋 Timeout/RequestError/ValueError/Overpass HTTP 200 `runtime error` remark/429/5xx），半開探測於 `finally` 強制未成功（含取消）一律續期冷卻，並導出 `__reset_overpass_state_for_testing()` 掛載至 `conftest.py`。
- **AD-275（GCP 零停機 Secret 遷入與 Per-Secret IAM、Cloudflare Free 邊緣 WAF 函式語法與 URL 粒度 404 媒體清理契約）**：Cloud Run 新建 Secret 遷入並鎖版必守四步零停機 SOP：(1) Python 純 UTF-8 bytes 寫入杜絕 PowerShell `\r\n`；(2) 顯式授執行 SA Per-Secret `roles/secretmanager.secretAccessor`（專案 `roles/editor` 不含 Secret 讀取權）；(3) `--remove-env-vars --no-traffic` ➔ `--update-secrets=<pinned> --no-traffic --tag=secret-verify` 驗 `/health` 200 ➔ `--to-latest --remove-tags=secret-verify`。Cloudflare Free 方案自訂 WAF 規則（執行於 Workers 之前）必用函式語法 `ends_with(lower(http.request.uri.path), ".php")` 封鎖敏感檔與掃描器。媒體 404 清理工具（`cleanup_broken_cloudinary_urls.py`）強制預設 `--dry-run`、`.order("id")` 分頁、即時 `HEAD == 404` 複驗、URL 粒度過濾與 HTTP `200` 優先升格、寫前硬斷言 `assert_zero_live_url_loss`、受 `.gitignore` 保護之 `docs/migrations/backups/` 脫敏備份＋Rollback SQL 與分批節流寫入。
- **AD-276（Service Worker 生產零 Source Map 暴露與 4h 邊緣快取驗收守門契約）**：`frontend/scripts/build-sw.mjs` 強制 `esbuildOptions.sourcemap = false`、`if (!res.ok) throw`、跳過 `.map` 輸出、剝除 `//# sourceMappingURL=...` 並清除殘留 `sw.js.map`；`frontend/public/sw.js.map` 移出版控並入 `.gitignore`，由 `sw-security-hygiene-sentinel.test.ts` Gate 5 永久鎖死。驗證線上 `/sw.js` 變更須留意 Cloudflare `max-age=14400` (4h) 快取。

### 🔴 Technical Debt
- **DEBT-FAMILY-TRIP-404-IMAGES-01** (`[RESOLVED in dc76b36]`): 27 列共 30 條歷史 Cloudinary 404 URL 已以 URL 粒度無損清零，唯一混合列 `5b100704` 有效家族照 `200 OK` 完整保留，本地留存脫敏備份與 Rollback SQL。
- **DEBT-DEPENDABOT-BUILD-UPGRADE-01** (`[RESOLVED in 0e373fe]`): Dependabot `#120`/`#121`（`minimatch`/`glob`）已於 `0e373fe` 升級關閉（`0` npm audit 漏洞）。
- **DEBT-SUPABASE-RLS-ADVISOR-01（Low — Supabase RLS Policy 收斂）**：Performance Advisor 仍列 18 筆 `auth_rls_initplan` 與 40 筆舊版／`*_v2` 並存之 `multiple_permissive_policies`（32 MB 庫現階段無感，待後續 RLS 專項清理）。
- **DEBT-PROD-DEBUG-STDOUT-01（Low — Cloud Run 生產 `[DEBUG]` 降噪）**：生產 `stdout` 仍印出部分 `[DEBUG]` 與明文 UUID，待併入 `DEBT-CLOUD-LOGGING-JSON-01` 一併收斂。
- **DEBT-DEPENDABOT-PR43-01（Low — Dependabot PR #43 審核）**：遠端尚有 Dependabot PR #43 Preview 待審核（須維持 `maplibre-gl 6.9.0` 與 `tailwind-merge 3.7.0` 保護線）。
- **DEBT-SECURITY-KEY-ROTATION-01（Action Required — 手動撤銷舊測試金鑰）**：延續 11/28 提醒，確認先前線上測試用臨時 Gemini 金鑰已於 Google AI Studio 撤銷。

### 🛡️ Failed Paths
- **FP-146（按列清空 404 混合景點觸發 `cleanup-cloudinary` 永久物理銷毀有效家族照陷阱）**：30 條 404 URL 實分佈於 27 列，其中 `5b100704`（忍野八海大林駐車場）同時含 1 條 404 與 1 條有效 200 家族照 `imt2jkewz3p7ahyrmvqv.jpg`；若按列清空，`cleanup-cloudinary/index.ts` 會因 `newUrls` 為空呼叫 Cloudinary `destroy(invalidate=true)` 永久物理毀損有效照片（DB Rollback 亦無法還原）。必採 URL 粒度過濾、優先升格已驗證 HTTP 200 URL 並前置 `assert_zero_live_url_loss` 硬斷言。
- **FP-147（Postgres `to_jsonb(OLD)->'col'` 回傳 `'null'::jsonb` 觸發 `22023`、`INT4` 溢位 `22003` 與 `DISTINCT ON` 遺失非空 `time_slot` 陷阱）**：SQL `NULL` 欄位經 `to_jsonb(OLD)->` 轉為 JSONB scalar `'null'::jsonb`，未先檢核 `jsonb_typeof(...) = 'array'` 就呼叫 `jsonb_array_length` 必拋 `22023` 回滾交易；`ReorderItemRequest.sort_order` 缺 32-bit 界線會於 Postgres 拋未映射之 `22003` 變 HTTP 500；重複 `item_id` 僅用單一 `DISTINCT ON ... ORDER BY ord DESC` 會在後筆 `time_slot=NULL` 時吃掉前筆有效時間；`trips.py` 若改 `async def` 留同步 `.execute()` 會撞 Wave 3.2 AST 門禁，且降級分支須兼容 `FakeSupabase` 缺 `updated_ids` 與 `.strip()` 空白過濾。
- **FP-148（Cloud Run TCP Startup Probe 提早關停 CPU Boost、Per-Secret IAM 缺失、PowerShell 管線 `\r\n` 與同鍵改型 503 空窗陷阱）**：Gunicorn 無 `--preload` 時 Master 秒綁 8080 即過 TCP Probe 並關掉 `startup-cpu-boost`，致 Worker 在降頻下啟動 203s、首個 `/health` 卡 `11.29s`；切 HTTP Probe 前必隨映像先上線 `HealthExemptTrustedHostMiddleware` 否則舊版回 400。GCP 專案 `roles/editor` 無 `secretAccessor` 權限、PowerShell 管線必加 `\r\n` 毒化密鑰、同鍵移明文掛 Secret 須走 `--no-traffic` ＋ `--tag=secret-verify` 驗證後再 `--to-latest`。
- **FP-149（Cloudflare Zone `504` Cache MISS 假象、Free WAF 中綴 `ends_with` 語法錯、Overpass 半開探測卡死與 Cloudinary `HEAD` 低頻寬曝光陷阱）**：Zone GraphQL `cache.tabijiapp.com` (`orig=0, ua=""`) `504` 為 Cache API MISS 內部統計假象，須以 Workers Observability 交叉證偽；Cloudflare Free 未建自訂規則時 98%+ 掃描會穿透至源站，規則運算式必寫函式 `ends_with(lower(...), ".php")` 不可寫中綴；`search_overpass` 半開探測遇 HTTP 200 HTML (`JSONDecodeError`)、Overpass `runtime error` remark 或 `CancelledError` 須於 `finally` 強制續期冷卻防卡死；Cloudinary 單日高曝光卻僅 <2 KB/req 屬全庫 `HEAD` 巡檢特徵而非盜連。

### 🎯 Next Steps
- **本聊天室可安心歸檔／刪除**：從五雲日誌探查、`11/26` 突波溯源、雙輪安全網對抗審計、沙盒 `/security-sentinel` 全測、五雲實機落地（`dc76b36`）到 Cloudflare WAF 實測 9/9 通過，本對話全部高價值架構決策（`AD-273`–`AD-276`）與踩坑經驗（`FP-146`–`FP-149`）皆已 100% 固化至本報告與 `.agents/` 分層記憶庫，無未收尾的程式工作。
- **後續可選低優先優化（不急）**：日後得空再另開新視窗處理 Supabase RLS Advisor 收斂（`DEBT-SUPABASE-RLS-ADVISOR-01`）、結構化 JSON 日誌與 `[DEBUG]` 降噪（`DEBT-PROD-DEBUG-STDOUT-01`）及審核 Dependabot PR #43。

---

## 🧬 Machine-Executable Invariant Rules

```json
[
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-DB-TRIGGER-NOOP-ATOMIC-REORDER-01",
    "title": "Postgres 觸發器 Scalar-Safe No-Op 守衛、無死鎖原子批次排序 RPC 與實測導向索引瘦身契約 (AD-273)",
    "content": "webhook_cleanup_cloudinary() 必須涵蓋 cleanup-cloudinary/index.ts 檢視的全部媒體欄位（itinerary_items 5 鍵：image_url、image_urls、preview_metadata.{mapillary_thumb,map_image,og_image}；expenses：image_url 與 lower(details) NOT LIKE '%cloudinary%'；itineraries：UPDATE/DELETE cover_image；trip_capsule_entries：photo_url），先驗 jsonb_typeof(...) <> 'string' 防字串化 JSONB 漏刪並以 CASE WHEN jsonb_typeof(...)='array' THEN jsonb_array_length(...)>0 ELSE false END 杜絕 'null'::jsonb 拋 22023。reorder_itinerary_items_atomic 採 SECURITY DEFINER/service_role-only、lock_timeout=3000ms/statement_timeout=8000ms、UUID/INT4/time_slot 型別預檢、交易內重驗 trip_members 與 created_by（私密項限房主）、ORDER BY id FOR NO KEY UPDATE 預鎖防 40P01 死鎖、分離取 last-wins sort_order 與最後非空 time_slot；trips.py reorder_items 維持同步 def（守 Wave 3.2 AST 門禁）並對 PGRST202/FakeSupabase 安全降級（降級迴圈同步 .strip() 過濾純空白 time_slot），ReorderItemRequest.sort_order 限 32-bit INT4、ReorderRequest.items 限 max_length=500；查詢索引依 pg_stat_statements 實證維護（notifications(user_id, created_at DESC)、expenses(itinerary_id)、itineraries(created_by)）並移除零命中重複索引與指向空表 profiles 之衝突外鍵 itineraries_user_id_fkey。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-BACKEND-HEALTH-PROBE-OVERPASS-CB-01",
    "title": "Cloud Run 精確 /health HTTP Startup Probe 豁免與 Overpass 半開續冷卻熔斷契約 (AD-274)",
    "content": "backend/main.py 必須以繼承 TrustedHostMiddleware 之 HealthExemptTrustedHostMiddleware 僅對 type=='http' and not root_path and path=='/health' and method in ('GET','HEAD') 豁免 Host 檢查（嚴格攔截 /health/ 307、/api/*、POST 與 websocket）；.github/workflows/deploy-backend.yml 啟用 --cpu-boost 與 --startup-probe=httpGet.path=/health,httpGet.port=8080,initialDelaySeconds=2,periodSeconds=5,timeoutSeconds=3,failureThreshold=12，杜絕 TCP Probe 提早關停 CPU Boost 導致之半啟動停頓。poi_service.py search_overpass 統一 TABIJI_USER_AGENT、保留 monkeypatch 相容下改走 await is_safe_url_async(OVERPASS_API)、改用 logger.warning('Overpass API error (%s): %r', type(e).__name__, e) 消除空白逾時日誌，並以 2 次連續失敗（涵蓋 TimeoutException/RequestError/ValueError/Overpass HTTP 200 runtime error remark/429/5xx）啟動 120s 冷卻，半開探測於 finally 透過 probe_succeeded 保證未成功（含 HTML 錯頁與 CancelledError）一律續期冷卻，並導出 __reset_overpass_state_for_testing() 掛載至 __resetNearbyPoiCacheForTesting() 與 conftest.py。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-SEC-ZERO-DOWNTIME-SECRET-WAF-URL-CLEANUP-01",
    "title": "GCP 零停機 Secret 遷入與 Per-Secret IAM、Cloudflare Free 邊緣 WAF 函式語法與 URL 粒度 404 媒體清理契約 (AD-275)",
    "content": "Cloud Run 遷入新 Secret（如 tp-api-token:1）並清零 :latest 必守四步 SOP：(1) 以 Python subprocess.run(..., input=token.strip().encode('utf-8')) 寫入（杜絕 Windows PowerShell 管線附加 CRLF）；(2) 顯式授執行 SA Per-Secret roles/secretmanager.secretAccessor（專案層 roles/editor 不含 Secret 讀取權）；(3) --remove-env-vars --no-traffic -> --update-secrets=<pinned> --no-traffic --tag=secret-verify 驗 /health 200 -> --to-latest --remove-tags=secret-verify（確認 latestRevision: true）。Cloudflare Free 方案自訂 WAF 規則（http_request_firewall_custom，執行於 Workers 之前）必採函式語法 ends_with(lower(http.request.uri.path), '.php') 封鎖 .env/.git//.aws//.php/aws-keys/terraform.tfstate/wp-*/tlm-audit-scanner/l9scan。線上 404 Cloudinary URL 清理（cleanup_broken_cloudinary_urls.py）強制預設 --dry-run、.order('id') 確定性分頁、即時 HEAD==404 複驗、URL 粒度過濾與混合列優先升格 HTTP 200 URL、寫前硬斷言 assert_zero_live_url_loss、受 .gitignore 保護之 docs/migrations/backups/ 脫敏備份與 Rollback SQL、及分批節流寫入。"
  },
  {
    "domain": "offline_pwa",
    "type": "INVARIANT_RULE",
    "id": "INV-PWA-ZERO-SW-SOURCEMAP-EXPOSURE-01",
    "title": "Service Worker 生產零 Source Map 暴露與 4h 邊緣快取驗收守門契約 (AD-276)",
    "content": "frontend/scripts/build-sw.mjs 必須於 esbuildOptions 顯式設定 sourcemap: false、檢查 if (!res.ok) throw、跳過任何 .map 資產、剝除輸出內容中之 //# sourceMappingURL=... 註解，並於輸出前清除殘留之 public/sw.js.map 與 .vercel/output/static/sw.js.map；frontend/public/sw.js.map 嚴禁納入 Git 版控且須列於 .gitignore，由 sw-security-hygiene-sentinel.test.ts Gate 5 永久鎖死。驗證線上 www/sw.js 更新須考量 Cloudflare 4h (max-age=14400) 快取並比對 cf-cache-status 與 .vercel.app/sw.js。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-146",
    "title": "按列清空 404 混合景點觸發 cleanup-cloudinary 永久物理銷毀有效家族照陷阱 (FP-146)",
    "content": "兩趟家族行程 30 條 404 URL 實分佈於 27 列，其中 5b100704（忍野八海大林駐車場）同時含 1 條 404 與 1 條有效 200 家族照（imt2jkewz3p7ahyrmvqv.jpg）；若按列清空 image_url/image_urls，cleanup-cloudinary/index.ts 會因 newUrls 為空呼叫 Cloudinary destroy(invalidate=true) 永久物理毀損有效照片（DB Rollback 無法復原）。清理失效媒體 URL 必採 URL 粒度過濾、混合列優先升格已驗證 HTTP 200 URL 並前置 assert_zero_live_url_loss 硬斷言。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-147",
    "title": "Postgres to_jsonb(OLD)->'col' 回傳 'null'::jsonb 觸發 22023、INT4 溢位 22003 與 DISTINCT ON 遺失非空 time_slot 陷阱 (FP-147)",
    "content": "PL/pgSQL 中 SQL NULL 經 to_jsonb(OLD)-> 轉為 JSONB scalar 'null'::jsonb，未先驗 jsonb_typeof(...)='array' 直接呼 jsonb_array_length 必拋 22023 回滾交易；sort_order 缺 32-bit 邊界會拋未映射之 22003 洩漏 500；重複 item_id 若僅用單一 DISTINCT ON ... ORDER BY ord DESC 會在後筆 time_slot=NULL 時吞掉前筆非空時間；trips.py 路由改 async def 留同步 .execute() 會觸犯 Wave 3.2 AST 門禁，且降級路徑須相容 FakeSupabase 缺 updated_ids 與純空白 time_slot .strip() 一致過濾。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-148",
    "title": "Cloud Run TCP Startup Probe 提早關停 CPU Boost、Per-Secret IAM 缺失、PowerShell 管線 CRLF 與同鍵改型 503 空窗陷阱 (FP-148)",
    "content": "Gunicorn 無 --preload 時 Master 秒綁 8080 即讓 TCP Probe 通過並關停 startup-cpu-boost，致 Worker 降頻載入 203s、首個 /health 卡頓 11.29s；切 HTTP Probe 前必隨映像先上線 HealthExemptTrustedHostMiddleware 否則舊版回 400。GCP 專案 roles/editor 不具 secretAccessor 權限，新建 Secret 必顯式授權 Per-Secret IAM；PowerShell 管線必附加 CRLF 毒化密鑰；同鍵移除明文改掛 Secret 須分 --no-traffic 與 --tag=secret-verify 驗證後再 --to-latest 防 503 空窗。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-149",
    "title": "Cloudflare Zone 504 Cache MISS 統計假象、Free WAF 中綴 ends_with 語法錯、Overpass 半開探測卡死與 Cloudinary HEAD 低頻寬曝光陷阱 (FP-149)",
    "content": "Cloudflare Zone GraphQL 落在 cache.tabijiapp.com (orig=0, ua='') 的大量 504 為 caches.default.match() MISS 統計假象而非真實錯誤，須以 Workers Observability 交叉證偽；Cloudflare Free 未建自訂規則時 98%+ 掃描會穿透源站，規則運算式必用函式 ends_with(lower(...), '.php') 禁中綴寫法；search_overpass 半開探測遇 HTTP 200 HTML (JSONDecodeError)、Overpass runtime error remark 或 CancelledError 須於 finally 強制續期冷卻防永久半開；Cloudinary 單日高曝光且總頻寬 <2KB/req 屬全庫 HEAD 巡檢特徵而非盜連。"
  }
]
```
