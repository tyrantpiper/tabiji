# 📅 Daily Report - 2026-12-04 (Wave 2 四軌五雲韌性與風暴守衛、Cloudflare WAF 大小寫正規化／Transform Rule 標頭對齊及 Wave 3 Track 3 診斷意圖單一事實來源加固)

> **時間範圍**: `2026-12-03 11:29 ~ 2026-12-04 20:51` (UTC+8)
> **納入 Commits (`79ad4d3..c22bb96`, 共 4 Commits, 全數通過 CI / Deploy / CodeQL 與線上實測)**:
> - `1482c0f` (`2026-12-04 13:31:12`): `fix(five-cloud): Wave 2 Tracks A-D pg_net/push resilience, post-SSE landmark & test-key failover, credential/refresh storm guards, SEO & Sentinel audit`（`36 files, +6,225/-295`）
> - `58d5f8e` (`2026-12-04 13:57:36`): `fix(wave2): preserve parenthetical landmarks via paired outer peeling, redact test-key 500 log & mount ToolsView refresh sentinel`（`4 files, +231/-6`）
> - `f0558a1` (`2026-12-04 20:12:54`): `fix(wave3-track3): narrow diagnosis intent keywords & enforce single-source chat prompt`（`8 files, +1,073/-18`）
> - `c22bb96` (`2026-12-04 20:39:32`): `fix(wave3-track3): guard empty-message fallback & close diagnosis fast-path bypasses`（`3 files, +206/-19`）
> - **總增量 (`git diff 79ad4d3..c22bb96 --shortstat`)**: **`41 files changed, 7,709 insertions(+), 312 deletions(-)`**
>
> **全棧 Quality Gate 與五雲線上實測結果 (`1482c0f` ➔ `c22bb96`)**:
> - **GitHub Actions**:
>   - `1482c0f`: `CI` `47274471679` ✅、`Deploy Backend` `47274471661` ✅
>   - `58d5f8e`: `CI` `47277669416` ✅、`Deploy Backend` `47277669332` ✅、`CodeQL` `47277669064` ✅
>   - `f0558a1`: `CI` `47332211627` ✅、`Deploy Backend` `47332211568` ✅、`CodeQL` `47332211597` ✅
>   - `c22bb96`: `CI` `47336289387` ✅、`Deploy Backend` `47336289491` ✅、`CodeQL` `47336287824` ✅
> - **自動化測試與資安台帳演進**:
>   - Backend Pytest: **`1,013` ➔ `1,029` (`1482c0f`/`58d5f8e`) ➔ `1,300` (`f0558a1`, `+271` 哨兵) ➔ `1,381 passed, 5 skipped` (`c22bb96`, 診斷哨兵 `271 → 352`, `+81`)**
>   - Frontend Vitest: **`139 檔 / 1,284` ➔ `142 檔 / 1,305` (`1482c0f`) ➔ `142 檔 / 1,306 passed` (`58d5f8e`, `+1` `ToolsView` 整合測試)**
>   - Security Ledger (`scripts/validate_security_ledger.py`): **`482` (`79ad4d3`) ➔ `489` (`1482c0f`, `+7 REMEDIATED`) ➔ `491 targets` (`f0558a1`/`c22bb96`, `251 remediated, 53 verified/unresolved, 187 dismissed/safe`, `+2 REMEDIATED`)**
> - **純雲端與五雲線上實證（`git log` 不可見異動）**:
>   - **Supabase (`oudnkmigfueuyvxqpqwn`)**: 套用 Migration **`20261204052057`**（`pg_net_timeout_and_push_resilience`，`pg_net` 逾時 `5s ➔ 20s`，3 支函式 `proacl` 鎖定 `postgres/service_role`）；部署 Edge Functions **`notify-countdown` v11** 與 **`notify-event` v11**（`verify_jwt=false`，`GET=405`）；`cron.job` #1 `12-04` `net._http_response id=12416` 實測 `200 OK`；`public.push_subscriptions` 維持 **71 筆**（主帳號 **48 筆**，0 誤刪待派發自動汰除）。
>   - **Cloudflare (`tabijiapp.com`, Free Plan)**:
>     - 手動部署 `tabidachi-search-proxy` 版本 **`56dbc055-c324-44d4-b590-814272769594`**（100% 流量，啟用 `diag` 觀測與 `empty_results` `console.warn`）。
>     - 兩度更新 Free WAF Rule #1：初次增量漏包 `lower(...)` 導致 `/API/ENV`、`/Credentials.json` 穿透（`404`），補包 `lower(http.request.uri.path)` ＋ `/api/settings` 後實測 **`7/7`** 與 **`15/15`** 全數邊緣直擋 **`403`**。
>     - 修正 Response Header Transform Rule **`Security-Headers`** 3 項靜默降級：`Permissions-Policy` `camera=()` ➔ `camera=(self), microphone=(), geolocation=(self), interest-cohort=()`、`HSTS` `max-age=31536000` ➔ `max-age=63072000; includeSubDomains; preload`、`X-Frame-Options` `SAMEORIGIN` ➔ `DENY`（`/` 與 `/api/health/deep` 實測 `5/5` 生效）。
>     - 確認 `tabijiapp-edge-shield` 維持 `request_limit_fail_open: false`（Fail-Closed 保護 D1 `/api/poi/*` 與帳單）。
>   - **Cloud Run (`antigravity-backend`, `us-central1`)**: Revision 演進 **`00256-jay` (`dc76b36`) ➔ `00257-qxw` (`1482c0f`) ➔ `00258-xsc` (`58d5f8e`) ➔ `00259-c94` (`f0558a1`) ➔ `00260-hsk` (`c22bb96`)**；`c22bb96` 線上 14 路探測全 `200`，`gemini-decision-1` 真地標分數 **`0.980`** vs 非地標 **`0.010–0.056`**。
>   - **Vercel (`www.tabijiapp.com`, `prj_1SHlNELBNWUvFlj8jK4Vxo4YFsqd`)**: `dpl_jVFUDJKDNJ4ukiktdZTqBhkvPHct`（`79ad4d3` 純文件提交浪費 **53s** 無效建置）➔ `dpl_8GCoVAzaVHXN1mHaFZW7BxLDxiE2`（`58d5f8e`）➔ **`dpl_5DBUeVcVH9Gzq1pGprRrdX3Wn9iV`**（`c22bb96`, **`24.4s`**）。

---

## 1. 工程與檔案異動總覽 (`79ad4d3..c22bb96`, 41 檔 `+7,709/-312`)

- **Supabase Migration 與 Edge Functions (`1482c0f`)**:
  - [supabase/migrations/20261203_pg_net_timeout_and_push_resilience.sql](file:///d:/Project/tabiji/travel-pwa/supabase/migrations/20261203_pg_net_timeout_and_push_resilience.sql)（`+369`）：`pg_net` 逾時拉升至 `20s`，鎖定函式 `proacl` 僅 `postgres/service_role`。
  - [supabase/functions/notify-countdown/index.ts](file:///d:/Project/tabiji/travel-pwa/supabase/functions/notify-countdown/index.ts)（`+272/-45`）、[supabase/functions/notify-event/index.ts](file:///d:/Project/tabiji/travel-pwa/supabase/functions/notify-event/index.ts)（`+240/-21`）：12 路併發、3s 單筆、14s 總預算、Broadcast 先行、`DELETE_CHUNK_SIZE=20` 主鍵 `id` 分批清理與 `hasHttpStatus` 嚴格守衛。
- **Cloud Run 後端 (`1482c0f`, `58d5f8e`, `f0558a1`, `c22bb96`)**:
  - [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)（`+282/-124`）：抽取 `_DEEP_HEALTH_DB_TIMEOUT_SEC = 3.5`（`L557`）、廢 pre-SSE 地標 Regex 改 post-SSE `gemini-decision-1` 結構化觸發、`/api/ai/test-key` 雙模型 4.5s 備援與 500 log 脫敏、移除重複 `detect_diagnosis_intent()` 改單一信任 `fast_intent == DIAGNOSIS`、`raw_user_message` 空字串回退改 `is None`。
  - [backend/routers/ai.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/ai.py)（`+22/-4`）：`generate_trip_stream` 每 2s 輪詢 `request.is_disconnected()` 取消 `producer_task`（根除 15.4s 殭屍串流）。
  - [backend/routers/sample_trip.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/sample_trip.py)（`+5/-1`）：`copy.deepcopy(SAMPLE_TRIP_META)` 並補寫 `generate_public_id()`。
  - [backend/services/destination_taxonomy.py](file:///d:/Project/tabiji/travel-pwa/backend/services/destination_taxonomy.py)（`+117`）：新增地標豐富化萃取與括號地標成對外框剝除。
  - [backend/services/intent_router.py](file:///d:/Project/tabiji/travel-pwa/backend/services/intent_router.py)（`+31/-9`, `1482c0f`）：於 `gemini-decision-1` 新增 `is_specific_landmark_inquiry` 結構化 `noul` 問題。
  - [backend/services/model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py)（`+141/-13`）：`1482c0f` 補 `landmark_name` Schema 欄位與 `ExtractionStream APIError` 日誌；`f0558a1`/`c22bb96` 限縮 `DIAGNOSIS_KEYWORDS`、補 `isinstance`/空字串/500 字元/英文詞邊界負向前瞻與醫療排除、零無界量詞線性 $O(n)$ `_DIAGNOSIS_SCOPED_RE`，並封堵 4 項診斷快速通道繞過。
- **Cloudflare Search Proxy (`1482c0f`)**:
  - [cloudflare/search-proxy/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js)（`+14/-3`）：新增 `diag` 診斷欄位與 `empty_results` `console.warn`（奠定後續抓出 78.4% DDG HTTP 202 空搜之觀測基礎）。
- **Vercel 前端、PWA SEO 與依賴 (`1482c0f`, `58d5f8e`)**:
  - [frontend/lib/auth-session.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/auth-session.ts)（`+102/-37`）：Token-bound 200-only 5 分鐘冷卻、CAS `syncId` epoch、`visibilityState === "visible"` 守衛，並於全 **5** 支會話／換帳函式重置。
  - [frontend/components/app-client-layer.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/app-client-layer.tsx)（顯式 `{ force: true }`）、[app-shell.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/app-shell.tsx)、[info-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info-view.tsx)、[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)、[profile-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/profile-view.tsx)、[tools-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/tools-view.tsx)、[frontend/hooks/useMapillaryAutoFill.ts](file:///d:/Project/tabiji/travel-pwa/frontend/hooks/useMapillaryAutoFill.ts)（定向 `itinerary`）。
  - SEO 補齊：[frontend/app/robots.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/robots.ts)、[frontend/app/sitemap.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sitemap.ts)（避開 `new Date()` 相容 Next 16 `cacheComponents`）、`frontend/public/apple-touch-icon.png`（`31,034 B`）。
  - 依賴修補：[frontend/package-lock.json](file:///d:/Project/tabiji/travel-pwa/frontend/package-lock.json) 升級 `cross-spawn 7.0.6 → 7.1.2`（關閉 Dependabot `#123`）。
- **雙面 Sentinel 測試與資安台帳**:
  - 後端：[test_wave2_landmark_and_test_key_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave2_landmark_and_test_key_sentinel.py)、[test_bilingual_e2e_remediation_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_bilingual_e2e_remediation_sentinel.py)、[test_wave3_track3_diagnosis_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave3_track3_diagnosis_sentinel.py)（`352` 例）。
  - 前端：[wave2-auth-and-refresh-storm-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-auth-and-refresh-storm-sentinel.test.ts)、[wave2-push-batch-resilience.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-push-batch-resilience.test.ts)、[wave2-scoped-view-refresh-integration.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-scoped-view-refresh-integration.test.tsx)、[supabase-edge-functions-secret-keys.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/supabase-edge-functions-secret-keys.test.ts)（`+1`，補 `.in()` 測試 stub）。
  - 資安報告與台帳：[security_sentinel_report_2026-12-03_wave2_five_cloud_remediation.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-03_wave2_five_cloud_remediation.md)、[security_sentinel_report_2026-12-04_wave3_track3_diagnosis.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-04_wave3_track3_diagnosis.md)、[security-coverage-ledger.json](file:///d:/Project/tabiji/travel-pwa/docs/security/security-coverage-ledger.json)（`482 → 491`）及對應 `docs/security/history/{candidates,patches}/` 工件。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **兩輪五雲日誌實測稽核驅動修復**：
  - `12-03 12:10`（22h 巡檢）：提前揪出 `12-25` 主帳號 48 筆推播訂閱在 5s `pg_net` 下必超時、`generate_trip_stream` 15.4s 殭屍串流、以及 Vercel `commandForIgnoringBuildStep: null`（導致 `79ad4d3` 純文件 commit 白燒 53s 建置）。
  - `12-04 16:26`（780 筆 Cloud Run + 647 筆 Supabase）：揪出 CF Free WAF Rule #1 大小寫繞過、Transform Rule `Security-Headers` 3 項靜默降級，以及 3 小時內 417 筆 `severity=None` 標準輸出日誌（對應後端 `print()`）。
- **Wave 2 四軌（A–D）全數交付上線**：推播韌性（`pg_net` 20s + 12 路併發 + 主鍵 `id` 分批淘汰）、post-SSE 地標豐富化（含括號地標成對外框剝除）與 `test-key` 容錯脫敏、前端 `45×` 保險庫與 `10×` 全域刷新風暴根除、SEO 與 `cross-spawn` 修補。
- **Wave 3 Track 3 診斷意圖精準化與高危空字串外洩修補**：收窄過寬的 `DIAGNOSIS_KEYWORDS` 並消除雙入口污染，隨後於 `c22bb96` 攔截「`raw_user_message=""` 經 `or` 退回含 35KB 系統提示詞與行程上下文之 `message` + 32KB 截斷」瑞士乳酪漏洞。

### 🏛️ Architecture Decisions
- **AD-277（`pg_net` 20s 逾時、Edge Push 批次韌性與 SSE 2s 斷線取消契約）**：3 支 Supabase SQL 函式（`pg_cron` 排程函式 `public.dispatch_trip_countdown_daily` 及觸發器函式 `public.notify_event_webhook`、`public.webhook_cleanup_cloudinary`）將 `pg_net` 逾時自 `5s` 升至 `20s` 且 `proacl` 鎖定 `postgres/service_role`；Edge Function 派發強制 `PUSH_CONCURRENCY=12`、`PER_PUSH_TIMEOUT_MS=3000`、`PUSH_DEADLINE_MS=14000`、Broadcast 先行與 `finally` 清理；失效 `404/410` 訂閱改以主鍵 **`id` `DELETE_CHUNK_SIZE=20`** 分批刪除（杜絕長 URL `endpoint` 拼入 `IN(...)` 撞 HTTP 414）；`hasHttpStatus` 嚴限 `Number.isFinite(code) && code >= 100`。後端 `ai.py` `generate_trip_stream` 每 `2s` 輪詢 `request.is_disconnected()` 取消 `producer_task`（終結 15.4s 殭屍串流）；`sample_trip.py` 以 `copy.deepcopy` 補寫 `generate_public_id()`；`/api/health/deep` 抽離 `_DEEP_HEALTH_DB_TIMEOUT_SEC = 3.5`。
- **AD-278（Structured Output 地標豐富化與單一事實來源診斷門控契約）**：廢除 pre-SSE 地標正則，改以 `gemini-decision-1` 結構化分數（cut-off `0.65`，線上實測真地標 `0.980` vs 非地標 `0.010–0.056`）於 post-SSE 觸發豐富化，括號地標採成對外框剝除。`DIAGNOSIS_KEYWORDS` 剔除泛用口語詞並改採固定小上界線性 $O(n)$ `_DIAGNOSIS_SCOPED_RE`（含 `isinstance`/空值/500 字元截斷/英文詞邊界與醫療排除）；`main.py` 單一信任 `fast_intent == DIAGNOSIS`，空訊息回退必採 `is None`（嚴禁 `or`）。
- **AD-281（Token-Bound 200-Only 保險庫冷卻、CAS Epoch 與分頁作用域 Dirty-Flag 刷新契約）**：`frontend/lib/auth-session.ts` 背景同步強制 `document.visibilityState === "visible"`、綁定當前 `token` 與 CAS `syncId` 且僅於 HTTP `200` 啟動 5 分鐘冷卻，並於全 **5** 支生產會話／換帳函式（`ensureValidSession`、`restoreAccountWithKey`、`rotateAccountRecoveryKey`、`reanchorSessionWithKey`、`resetAndStartFreshSession`）重置；`app-client-layer.tsx` 顯式傳 `{ force: true }`；`refresh-active-view` 改為 `if (!isActive)` 於 `target` 過濾後記錄 `pendingRefresh` dirty-flag，待切回分頁再補刷（含 `useMapillaryAutoFill` 定向 `itinerary`），消滅 `45×` credential 與 `10×` 全域刷新風暴。
- **AD-282（Cloudflare WAF `lower()` 正規化、Transform Rule 標頭對齊與 Edge Shield Fail-Closed 契約）**：WAF 自訂規則所有路徑 `contains` 比對必包 `lower(http.request.uri.path)` 防大小寫繞過，增量編輯須保留既有防線；Response Header Transform Rule（`Security-Headers`）必與 `next.config.mjs`／`main.py` 同步，不可靜默覆寫降級 `HSTS`/`X-Frame-Options`/`Permissions-Policy`；`tabijiapp-edge-shield` 必維持 `request_limit_fail_open: false` 保護 D1 `/api/poi/*` 與帳單。

### 🔴 Technical Debt
- **DEBT-DEPENDABOT-123** (`[RESOLVED in 1482c0f]`): `cross-spawn 7.0.6 → 7.1.2` 升級完成，關閉 Dependabot `#123`。
- **DEBT-VERCEL-IGNORED-BUILD-01（Low — 手動 Dashboard 待確認）**：建議於 Vercel 補設 `Ignored Build Step`（須使用 `:/frontend` 並前置 `git cat-file -e` 防呆），避免純文件 commit 重演 53s 無效建置。
- **DEBT-UPTIMEROBOT-DUP-PROBE-01（Low — 手動 Dashboard 待確認）**：停用直打 `.run.app/api/health/deep` 之重複探針。
- **DEBT-WAVE3-DEFERRED-TRACKS（Low — 延後軌道）**：Wave 3 Track 1（`get_trip_by_id` 3 趟跨太平洋 RPC + 驗權前懶寫 `public_id`）、Track 2（`notification-bell.tsx` 連刪 404 競態 + 44×44px 熱區）、Track 4（Dependabot PR `#43`/`#44`、CORS `172.20.10.4`）留待後續排程。
- **DEBT-PROD-DEBUG-STDOUT-01（Low — 延續）**：`12-04` 3h Cloud Logging 780 筆中有 417 筆 `severity=None`（對應後端生產碼 `print()`），待統一轉結構化日誌。

### 🛡️ Failed Paths
- **FP-150（Python `raw_user_message or message` 空字串 + 32KB 截斷瑞士乳酪三洞外洩提示詞陷阱）**：當 `raw_user_message == ""` 時，Python `or` 因空字串為 falsy 退回包含系統提示詞與 35KB 行程上下文的 `message`，隨後 32KB 截斷切掉尾端 `<user_input_{salt}>` 閉合信封，若上下文含「搜尋」二字即誤觸 `SEARCH` 並將提示詞拼入外部 GET URL（導致 `HTTP 431`）。所有可選原始訊息回退一律必用 `is None`。
- **FP-152（Stage 1 寬鬆 `DIAGNOSIS_KEYWORDS` 劫持地標查詢 & 重複 `detect_diagnosis_intent()` 雙入口污染）**：舊關鍵字含 `怎麼樣`/`好不好`/`幫我看`/`review` 於 0ms 攔截「淺草寺怎麼樣？」，導致 `gemini-decision-1` 零觸發；同時 `main.py` 殘留冗餘呼叫使 `REMOVE_ITINERARY` 遭誤灌 `[診斷模式啟用]` 提示詞。
- **FP-156（Vercel `rootDirectory: "frontend"` 路徑陷阱、Next 16 `cacheComponents` `new Date()` 與 Cloudflare Transform Rule 靜默降級）**：Vercel `Ignored Build Step` 須用 `:/frontend`（repo-root pathspec）並前置 `-n "$VERCEL_GIT_PREVIOUS_SHA" && git cat-file -e ...` 防誤跳過；Next 16 `cacheComponents` 下 `sitemap.ts` 禁止呼叫 `new Date()`；Cloudflare `Security-Headers` Transform Rule 會靜默覆寫降級源站 `HSTS`/`X-Frame-Options`/`Permissions-Policy`；WAF 未包 `lower()` 會遭大寫路徑繞過。
- **FP-158（Supabase `push_subscriptions` 以 `endpoint` 批量刪除撞 HTTP 414 與 Firecrawl v1 靜默淘汰陷阱）**：48 筆長 Web Push `endpoint` URL 拼入 PostgREST `IN(...)` 查詢列即爆 HTTP 414，必改為主鍵 `id` 以 `DELETE_CHUNK_SIZE=20` 分批刪除；另 `cloudflare/search-proxy/worker.js` 休眠中之 Tavily JSON body `api_key`（失敗靜默）與 Firecrawl `/v1/search`（將於 `2026-12-10` 回 `410`）屬潛伏地雷，啟用任何密鑰前必核對官方 API 版號。

### 🎯 Next Steps
- 推進 AI 意圖路由重構（Wave 4 / 4.1 雙軌 `ROUTER_MODE`、`intent_hint` 與 `destination_taxonomy` 拆表），並以 `tabidachi-search-proxy` 新上線之 `empty_results` `console.warn` 追蹤線上搜尋召回品質。

---

## 🧬 Machine-Executable Invariant Rules

```json
[
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-PUSH-PGNET-20S-SSE-CANCEL-01",
    "title": "pg_net 20s 逾時、Edge Push 批次韌性與 SSE 2s 斷線取消契約 (AD-277)",
    "content": "3 支 Supabase SQL 函式（pg_cron 排程函式 public.dispatch_trip_countdown_daily 與觸發器函式 public.notify_event_webhook、public.webhook_cleanup_cloudinary）之 pg_net 逾時必須維持 20s 且函式 proacl 鎖定僅 postgres/service_role。Edge Function 派發採 PUSH_CONCURRENCY=12、PER_PUSH_TIMEOUT_MS=3000、PUSH_DEADLINE_MS=14000、Broadcast 先行與 finally 清理；失效 404/410 訂閱一律以主鍵 id 依 DELETE_CHUNK_SIZE=20 分批刪除（杜絕長 URL endpoint 撞 HTTP 414）；hasHttpStatus 嚴限 Number.isFinite(code) && code >= 100。backend/routers/ai.py generate_trip_stream 每 2s 輪詢 request.is_disconnected() 取消 producer_task（消除 15.4s 殭屍串流）；backend/routers/sample_trip.py 必以 copy.deepcopy(SAMPLE_TRIP_META) 補寫 generate_public_id()；/api/health/deep 採 _DEEP_HEALTH_DB_TIMEOUT_SEC = 3.5。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-LANDMARK-STRUCTURED-DIAGNOSIS-SSOT-01",
    "title": "Structured Output 地標豐富化與單一事實來源診斷門控契約 (AD-278)",
    "content": "廢除 pre-SSE 地標正則，改由 gemini-decision-1 結構化分數（cut-off 0.65，線上實測真地標 0.980 vs 非地標 0.010-0.056）於 post-SSE 觸發豐富化，括號地標採成對外框剝除。DIAGNOSIS_KEYWORDS 嚴禁收錄泛用口語詞（怎麼樣/好不好/幫我看/review），detect_diagnosis_intent() 採 isinstance/空值/500 字元截斷、英文詞邊界負向前瞻、醫療排除與零無界量詞線性 O(n) _DIAGNOSIS_SCOPED_RE。backend/main.py 單一信任 fast_intent == DIAGNOSIS（禁止重複呼叫 detect_diagnosis_intent()），且 raw_user_message 空訊息回退一律使用 is None（嚴禁 or）。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-AUTH-VAULT-COOLDOWN-SCOPED-REFRESH-01",
    "title": "Token-Bound 200-Only 保險庫冷卻、CAS Epoch 與分頁作用域 Dirty-Flag 刷新契約 (AD-281)",
    "content": "frontend/lib/auth-session.ts 背景保險庫同步強制檢查 document.visibilityState === 'visible'、綁定當前 token 與 CAS syncId epoch，且僅於 HTTP 200 時啟動 5 分鐘冷卻；全 5 支生產會話／換帳函式（ensureValidSession、restoreAccountWithKey、rotateAccountRecoveryKey、reanchorSessionWithKey、resetAndStartFreshSession）皆必須呼叫 resetVaultSyncState() 重置狀態。app-client-layer.tsx 顯式傳入 { force: true }；refresh-active-view 須於 target 過濾後以 if (!isActive) 記錄 pendingRefresh dirty-flag，待切回分頁再補刷（含 useMapillaryAutoFill 定向 itinerary），杜絕 45x credential 與 10x 全域刷新風暴。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-CF-WAF-LOWER-HEADERS-FAILCLOSED-01",
    "title": "Cloudflare WAF lower() 正規化、Transform Rule 標頭對齊與 Edge Shield Fail-Closed 契約 (AD-282)",
    "content": "Cloudflare Free WAF 自訂規則之所有路徑 contains 比對必須包覆 lower(http.request.uri.path) 防大小寫繞過（如 /API/ENV、/Credentials.json），且增量更新須完整保留既有封鎖條件。Response Header Transform Rule（Security-Headers）須與 next.config.mjs 與 backend/main.py 同步，不可靜默覆寫降級 HSTS（max-age=63072000; includeSubDomains; preload）、X-Frame-Options（DENY）與 Permissions-Policy（camera=(self), microphone=(), geolocation=(self), interest-cohort=()）。tabijiapp-edge-shield 必維持 request_limit_fail_open: false（Fail-Closed 保護 D1 /api/poi/* 與帳單）。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-150",
    "title": "Python raw_user_message or message 空字串 + 32KB 截斷瑞士乳酪三洞外洩提示詞陷阱 (FP-150)",
    "content": "raw_user_message 為空字串 '' 時，以 raw_user_message or message 判斷會因 falsy 退回含系統提示詞與 35KB 行程上下文之完整 message；32KB 截斷切掉尾端 <user_input_{salt}> 閉合信封後，若上下文含「搜尋」二字即誤觸 SEARCH 並拼入外部 GET URL 釀成 HTTP 431 與提示詞外洩。凡區分未提供與空字串之參數回退一律必用 is None。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-152",
    "title": "Stage 1 寬鬆 DIAGNOSIS_KEYWORDS 劫持地標查詢與重複 detect_diagnosis_intent() 雙入口污染陷阱 (FP-152)",
    "content": "Stage 1 DIAGNOSIS_KEYWORDS 曾收錄「怎麼樣／好不好／幫我看／review」等泛用口語詞，0ms 劫持「淺草寺怎麼樣？」等正常地標查詢致 gemini-decision-1 零觸發；同時 backend/main.py 殘留重複呼叫 detect_diagnosis_intent()，造成 REMOVE_ITINERARY 與 SEARCH 遭誤灌 [診斷模式啟用] 系統提示詞。必須收窄關鍵字並以 fast_intent == DIAGNOSIS 為唯一事實來源。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-156",
    "title": "Vercel rootDirectory 路徑陷阱、Next 16 cacheComponents new Date() 與 Cloudflare Transform Rule 靜默降級陷阱 (FP-156)",
    "content": "Vercel 在 rootDirectory='frontend' 下設定 Ignored Build Step 必須使用 repo-root pathspec ':/frontend' 並前置 '[ -n \"$VERCEL_GIT_PREVIOUS_SHA\" ] && git cat-file -e \"$VERCEL_GIT_PREVIOUS_SHA^{commit}\" 2>/dev/null' 防誤跳過；Next 16 啟用 cacheComponents 時 sitemap.ts 禁止呼叫 new Date()；Cloudflare Security-Headers Transform Rule 會靜默覆寫降級原生 HSTS／X-Frame-Options／Permissions-Policy；WAF 增量規則漏包 lower() 會遭大寫路徑繞過。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-158",
    "title": "Supabase push_subscriptions 以 endpoint 批量刪除撞 HTTP 414 與 Firecrawl v1 靜默淘汰陷阱 (FP-158)",
    "content": "48 筆長 Web Push endpoint URL 拼入 PostgREST IN(...) 查詢字串會觸發 HTTP 414 URI Too Long，失效訂閱清理必改以主鍵 id 搭配 DELETE_CHUNK_SIZE=20 分批執行。此外 cloudflare/search-proxy/worker.js 休眠中之 Tavily JSON body api_key（官方已淘汰且失敗靜默）與 Firecrawl /v1/search（2026-12-10 15:00 UTC 關停回 HTTP 410）屬潛伏地雷，啟用任何第三方搜尋密鑰前必先核對認證標頭與 API 版本。"
  }
]
```
