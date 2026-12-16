# 📅 Daily Report - 2026-12-17 (五雲三輪深度日誌稽核、`/profile` 縱深鎖死、AI 有界衰減熔斷與全路徑斷線止血、單次授權行程 RPC、Supabase `private` Schema 歸零 `0028/0029` 與 Vercel 零浪費建置)

> **時間範圍**: `2026-12-13 19:36 ~ 2026-12-17 01:45` (UTC+8，涵蓋前案覆核與 12/13–12/15 三輪五雲線上日誌稽核、`mcp/1.0.0` 倫敦來源溯源、`cloudinary-proxy` GET 快取翻案、變更安全網架構審核、Security Sentinel R1–R4 隔離沙盒 10/10 驗收、真實 Gemini API 與 Chrome DevTools 行動端實機驗證、`959e732` 跨版本 5 項回歸修正與五雲有序發布)
> **Git 確定性增量 (`959e732..735cd7e`, 4 Commits)**:
> - `d11ac3e` `fix(five-clouds): harden profile auth, SSE abort/circuit recovery, search-proxy budget, trip RPC, and Vercel ignoreCommand`
> - `1e07537` `test(frontend): await DDG body-read barrier before advancing fake timers in search-proxy sentinel`
> - `cf154f7` `fix(five-clouds): prevent extraction fallback starvation, empty CJK global queries, done model_used drift, BOLA case drift, and DDG body-timeout diag`
> - `735cd7e` `test(frontend): verify search-proxy logs ddgStatus=timeout on slow HTTP 200 body read`
> - **Diff 統計 (`959e732..735cd7e`)**: `31 files changed, +7,870 insertions / -407 deletions`
> **全棧 Quality Gate 與五雲線上實測結果 (`HEAD = 735cd7e`)**:
> - **GitHub Actions**: `CI (49841733500)` ✅、`CodeQL (49841732995)` ✅、`Deploy Backend to Cloud Run (49841439268)` ✅
> - **Security Sentinel (`R1–R4 agy.exe -p --sandbox`)**: **`10/10 DISMISSED` (`0 CONFIRMED, 0 INCONCLUSIVE`, 守恆 `0 + 10 + 0 == 10`)**，報告歸檔於 [security_sentinel_report_2026-12-15_five_clouds_waves_0_to_3.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-15_five_clouds_waves_0_to_3.md) ✅
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`539 targets`** 數學守恆 (`288 remediated, 53 verified/unresolved, 198 dismissed/safe`, `RC=0`) ✅
> - **Backend Gates**: `pytest -q` **`1,734 passed, 5 skipped, 0 failed`** ✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings)、`npx vitest run` **`151/151 files / 1,484 passed, 4 skipped`**、`npx next build` ✅
> - **真實 Gemini API 與 Chrome DevTools MCP 實機驗證 (`390x844` iOS 模擬)**:
>   - 實測延遲：`gemini-3.5-flash-lite` `468ms`、`gemini-3.1-flash-lite` `2,313ms`、`gemini-3.6-flash` (`minimal` & `low`) `>12s TimeoutError`；預置 `errors=2` 成功後 `_CIRCUIT_STATE` 立即歸零 ✅
>   - Chrome DevTools 行動端：`GET /api/users/{id}/profile` 無 Token `401` / 跨帳 `403` / 畸形 `400` / 本人 `200`（全 `no-store`, 無 `email`）；iOS 冷啟動＋3.5s 預熱 5s 內 `GET /api/trips/{id}` 嚴格 **`1×`**；`/api/chat/stream` `200 (no-cache, no-transform)` 正常串流；主動取消後端 **`140ms`** 偵測 `client_disconnected` 停算；`CreateTripModal` 與 `ProfileView` `0` App JS 錯誤 ✅
> - **五雲正式環境活體複驗 (`2026-12-16T16:12Z`)**:
>   - **Cloud Run (`antigravity-backend-00279-25b`, 100% 流量)**: 4 公開網址（`www.tabijiapp.com`、`tabijiapp.com`、`travel-pwa-five.vercel.app`、Cloud Run 直連）無 Token 請求 `/api/users/.../profile` 全數 **`401 (no-store)`**；`/health` 與 `/api/health/deep` `200` ✅
>   - **Cloudflare Workers**: `tabijiapp-edge-shield` (`97b58284`) `geocode`/`route`/`poi/nearby`/`mcp` `200`、未授權 `poi/all` `401`、惡意 `media-proxy` `400`；`tabidachi-search-proxy` (`6ba07095`) 無密鑰 `401 (no-store)` ✅
>   - **Supabase (`oudnkmigfueuyvxqpqwn`)**: 套用 2 份可逆 SQL 遷移，即時 `get_advisors(security)` 證實 **`0028 = 0`、`0029 = 0`**，`SET LOCAL ROLE anon` 查 3 表 `0×42501`；`get_trip_detail_authorized` Owner `ok` / Stranger & 空值 `forbidden`；OPS-0 6 筆殘留測試帳與多餘範本行程歸零，固定 6 帳測試池 **6/6 `✅`**（`00001=[Test] Owner`、`00003=legacy`）✅
>   - **Vercel (`travel-pwa`)**: 純非前端提交 `cf154f7` 於 `3.6s` 自動 **`CANCELED`**（略過打包）；含前端提交 `735cd7e` 正常 **`READY / PROMOTED`** (`24.1s`) ✅

---

## 1. 工程與檔案異動總覽

1. **Wave 0 — 個人資料端點縱深鎖死與測試帳急救 (`SEC-1` / `OPS-0`)**：
   - [backend/routers/users.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/users.py)、[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)、[backend/utils/deps.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/deps.py)：為 `GET /api/users/{user_id}/profile` 補齊雙層限流（前置 `OrderedDict(4096)` 1s 節流掃描 `O(1)` 攤銷 IP 限流 `240/min` ＋ 認證後 `shared_limit("60/minute")` SHA-256 截斷鍵）、嚴格 Self-Only 授權（非本人 0 查庫 `403`）、`re.ASCII` 嚴格 UUID 預檢（`400`）、移除多餘 `email` 查詢、補非 `dict` 列降級守衛、脫敏 `logger.warning`；統一 `get_verified_user()` 全 `401` 與 `_hardened_rate_limit_exceeded_handler` 全 `429` 標頭為 `Cache-Control: no-store` 與 RFC 9110 `Retry-After`。
   - 清理線上 Supabase 6 筆殘留測試帳（含 `test` 範本行程 `6dfac724`）並還原固定測試池 `00001`（`[Test] Owner`）與 `00003`（Legacy `recovery_key_id IS NULL`）。
2. **Wave 1 — 全鏈路斷線回收、有界自癒熔斷、快模優先與搜尋備援池 (`REL-1` / `REL-2`)**：
   - [backend/services/model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py)、[backend/utils/ai_config.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/ai_config.py)、[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)：`_CIRCUIT_STATE` 改有界 `OrderedDict(2048)` ＋ 300s 滑動衰減 ＋ `record_model_success()` 成功歸零 ＋ 空白 key 正規化 ＋ BYOK 查全域衰減雙鍵清理；拔除 `main.py` 違規 `TimeoutError -> record_model_error()`；`stream_chat_generator` 外層釘選首字總預算 (`55s`)、延遲協程避免 `RuntimeWarning`、每 2s 檢 `is_disconnected()`、每 10–12s 送 `: heartbeat\n\n`、有界 `1.0s` `aclose()`、`event: done` 同步回報實際 `summary_model_used`、補 `Cache-Control: no-cache, no-transform`；新增 `EXTRACTION_CALL_TIMEOUT=15.0s` / `FAST_INTENT_CALL_TIMEOUT=3.5s` 根除 Fallback 餓死；`DAILY_ROUTING`/`HEAVY_ROUTING`/`EXTRACTION_ROUTING` 將 `gemini-3.1-flash-lite` 置於 `gemini-3.6-flash` 之前並顯式釘選 `SEARCH_MODEL`。
   - [cloudflare/edge-shield/wrangler.jsonc](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/wrangler.jsonc) & [worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/worker.js)：啟用 `compatibility_flags: ["enable_request_signal"]`，全部 4 處上游 `fetch()` ＋ `POI_SERVICE.fetch()` 透傳 `signal: request.signal`，全部 5 處 `catch` 與 3 處讀主體/服務點補齊 `499` 中止護欄。
   - [cloudflare/search-proxy/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js) & [backend/services/destination_taxonomy.py](file:///d:/Project/tabiji/travel-pwa/backend/services/destination_taxonomy.py)：免費 DDG+RSS 優先、Tavily Bearer ＋ Firecrawl `/v2/search`、`3800ms` 共享總預算、401/402/403/429 冷卻、strict `/^https?:\/\//i`、`withCleanTimeout` 覆寫 `ddgStatus="timeout"`；`destination_taxonomy.py` 補齊 `EN→ZH` 雙向本地化、500 字元純拉丁/ASCII 白名單、保留單字元英數、無地名純中文 `GLOBAL` 回空字串與變音詞界四分支去重。
   - [frontend/components/itinerary/TripDialogs.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripDialogs.tsx) & [frontend/lib/api.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/api.ts)：行程串流補 `AbortController`（關窗／卸載自動中止且遇 `AbortError` 嚴禁落入同步重跑）與 `consumeTripStream` `finally { reader.cancel() }`。
3. **Wave 2 & Wave 3 — 消除冷啟動重複查庫、單次授權 RPC、Supabase `private` Schema 遷移與治理收尾 (`PERF-1` / `GOV-1` / `GOV-2`)**：
   - [frontend/lib/hooks.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks.ts) & [frontend/components/views/app-shell.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/app-shell.tsx)：移除無條件掛載 `mutate()`、`dedupingInterval: 8000` 對齊 `3500ms` 隱形預熱。
   - [supabase/migrations/20261215_get_trip_detail_authorized_rpc.sql](file:///d:/Project/tabiji/travel-pwa/supabase/migrations/20261215_get_trip_detail_authorized_rpc.sql) & [backend/routers/trips.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py)：單次授權 RPC 取代 3 串行跨洋查詢、Python 與 SQL 全採 `.lower()` 一致性 BOLA 驗證並保留 `PGRST202` 安全降級。
   - [supabase/migrations/20261215_private_rls_helpers_0028_0029.sql](file:///d:/Project/tabiji/travel-pwa/supabase/migrations/20261215_private_rls_helpers_0028_0029.sql)：`is_trip_creator`/`is_trip_member` 遷移至 `private` schema、5 條 `*_v2` 政策收斂 `TO authenticated`（含 `is_public|public_id` 熔斷守衛）。
   - [frontend/vercel.json](file:///d:/Project/tabiji/travel-pwa/frontend/vercel.json)、[backend/tests/test_orjson_removal_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_orjson_removal_sentinel.py)、[backend/routers/mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py)：新增 `ignoreCommand`、語意版本下界檢查、MCP 結構化 `method` 脫敏日誌與 PAT `run_in_threadpool` 非阻塞化。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **五雲三日全景日誌真相還原**：實證 `cloudinary-proxy` 採 `GET` 實測 4/4 `HIT`（翻案原 `HEAD` 誤判為 P3 選配）；溯源 `mcp/1.0.0` 為英國倫敦 SW1 Regus 商辦（`212.36.35.110`）自動化索引爬蟲（0 `tools/call`、0 DB）；還原 12/11 `401` 爆發為舊版 SW 熱更新一次性 Legacy 升級。
- **跨四波端到端韌性與安全修補全部落地五雲**：封堵最後一扇無認證 `/profile` 側門、根治 95.8s 誤熔斷與 46.7s 孤兒算力空轉、消除 66.7% 靜默空搜與跨語混搜、iOS 冷啟動行程抓取由 2–4× 降至 `1×`、單次 RPC 省下 2 趟跨洋 RTT、Supabase `0028`/`0029` 雙雙歸零、Vercel 非前端建置浪費由 60% 歸零。

### 🏛️ Architecture Decisions
- **AD-300（`/api/users/{id}/profile` 嚴格本人限定、SHA-256 脫敏雙層限流與全回應 `no-store` / `Retry-After` 契約）**：[backend/routers/users.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/users.py) 強制前置 `OrderedDict(4096)` 1s 節流掃描 `O(1)` 攤銷右端 XFF IP 限流（`240/min`）→ `Depends(get_verified_user)` → `@limiter.shared_limit("60/minute", scope="users_get_profile")`；SlowAPI 鍵值必採 `uid:{sha256(uid.lower())[:24]}`（杜絕 SlowAPI 429 WARNING 明文外洩 36 碼原始 UUID，`AD-144`）。授權嚴格鎖定 Self-Only（非本人 0 查庫 403、畸形 UUID 嚴驗 `re.ASCII` 8-4-4-4-12 400、僅選 `id, name, avatar_url` 移除 `email`、補非 `dict` 列降級防禦）；`deps.py` 全 401 與 `main.py` `_hardened_rate_limit_exceeded_handler` 全 429 統一注入 `Cache-Control: no-store` 與 RFC 9110 `Retry-After`。
- **AD-301（有界衰減自癒熔斷器、單模型/總預算階梯防餓死、快模優先與延遲協程 SSE 控制平面契約）**：`_CIRCUIT_STATE` 改有界 `OrderedDict(2048)` ＋ 300s 滑動衰減 ＋ `record_model_success()` 成功即清零 ＋ `_normalize_circuit_api_key()` 防純空白幽靈鍵 ＋ BYOK 查全域衰減雙刪裸鍵與 `global:`。逾時絕不計入熔斷器；`stream_chat_generator` 外層釘選 `model_first_output_deadline`（`55s` 互動總預算、Primary `25s` / Fallback `20s`）、採延遲協程 `_open_upstream_stream()`/`_next_stream_chunk()` 消除未 await `RuntimeWarning`、每 2s 檢 `is_disconnected()`、每 10–12s 送心跳、`finally` 回收例外並執行 `1.0s` 有界 `aclose()`、`event: done` 同步回報 `summary_model_used`、補 `Cache-Control: no-cache, no-transform` 與無 PII `chat_stream_summary`。單模型逾時必嚴格小於總預算防 Fallback 餓死：`EXTRACTION_CALL_TIMEOUT = 15.0s`（< 25s 留 10s 給備援）、`FAST_INTENT_CALL_TIMEOUT = 3.5s`（> 3.0s 護 503 重試且 < 6.0s 留 2.5s 給備援）；內層重試前置預算檢查並以 `pending_retry_kind`/`last_retryable_error` 防排程過衝吞 503。`DAILY_ROUTING`/`HEAVY_ROUTING`/`EXTRACTION_ROUTING` 將 `gemini-3.1-flash-lite` 置於 `gemini-3.6-flash` 之前，顯式釘選 `SEARCH_MODEL = "gemini-3.6-flash"` 並保留 `WORKHORSE_ROUTING` 契約。
- **AD-302（Edge Shield `enable_request_signal` 全路徑 499 護欄、Search Proxy 3.8s 共享預算免費優先與雙語搜尋淨化契約）**：`cloudflare/edge-shield/wrangler.jsonc` 必宣告 `"compatibility_flags": ["enable_request_signal"]`，全部 4 處上游 `fetch()` ＋ `POI_SERVICE.fetch()` 傳 `signal: request.signal`，且全部 5 處 `catch` 與 3 處主體/服務點前置 `request.signal?.aborted -> 499`（防假 503／殘缺 200／穿透二次請求）。`cloudflare/search-proxy/worker.js` 採 `3800ms` 共享總預算與免費 DDG+RSS 優先（有 API Key 時縮首輪為 `1600/1800ms` 留 `>=2s` 給備援），空回/202 才觸發 Tavily（Bearer）→ Firecrawl（`/v2/search` 讀 `data.data.web`），全鏈 `withCleanTimeout` 涵蓋 body（逾時覆寫 `ddgStatus="timeout"`）、401/402/403/429 冷卻跳過、URL 嚴驗 `/^https?:\/\//i`。`destination_taxonomy.py` + `main.py`：無明確目的地須繼承 `trip_context_hint` 之 `SEARCH` 問句必走 `QueryRewrite`；`_localize_taxonomy_dest()` 雙向 `ZH↔EN`；`_extract_ascii_global_topic` 限 500 字元、保留單字元英數（`Terminal 1`/`Exit A`）、純拉丁/ASCII 白名單；無地名且無拉丁主題之純中文 `GLOBAL` 查詢回 `""` 杜絕垃圾全球搜；去重對齊 `[A-Za-z0-9_\u00C0-\u024F]` 變音邊界。
- **AD-303（SWR 響應式鍵去重與 AppShell 預熱錯峰暨 TripDialogs `AbortError` 禁止同步重跑契約）**：`frontend/lib/hooks.ts` 移除與 `revalidateOnMount` 重疊之無條件掛載 `useEffect(() => mutate())`，由響應式鍵 `[tripId, userId]` 搭配 `dedupingInterval: 8000` 對齊 `app-shell.tsx` `3500ms` 隱形預熱（保留 `__resetTripDetailMutateMapForTesting` 匯出），將 iOS 冷啟動 `/api/trips/{id}` 壓回 `1×`。`TripDialogs.tsx` 建 `AbortController` 透傳 `aiApi.generateTripStream`，關窗／卸載自動 `abort()` 且遇 `AbortError` 嚴禁落入 `aiApi.generateTrip` 同步重跑；`api.ts` `consumeTripStream` 必於 `finally` 呼叫 `reader.cancel()`。
- **AD-304（單次授權行程 RPC `get_trip_detail_authorized` 與 Supabase `private` Schema 同步歸零 `0028/0029` 契約）**：以 `service_role`-only `SECURITY DEFINER` RPC `public.get_trip_detail_authorized(p_trip_id uuid, p_user_id text)` 合併 3 串行跨洋查詢：先查存在（`not_found` → 404）再以 `lower(btrim(...))` 驗空 UID／成員授權（`forbidden` → 403，未授權 0 掃 `itinerary_items`），Python 快慢雙路徑同步以 `.lower()` 縱深複驗並保留 `PGRST202` 安全降級。欲同步消除 Supabase Linter `0028`（`anon`）與 `0029`（`authenticated`）而不引發 `42501`，嚴禁裸跑 `REVOKE FROM PUBLIC, anon`，必先核驗目標政策零公開匿名條件（遷移內建 `is_public|public_id` `RAISE EXCEPTION` 熔斷），將 helper 遷入非暴露 `private` schema、將 5 條 `*_v2` 政策改為 `TO authenticated` 指向 `private.*`，再移除 `public` 舊函式並實測 `SET LOCAL ROLE anon` 零 `42501`。
- **AD-305（Vercel `ignoreCommand` 零無效建置、語意版本下界哨兵與 MCP 零阻塞脫敏契約）**：[frontend/vercel.json](file:///d:/Project/tabiji/travel-pwa/frontend/vercel.json) 宣告 `ignoreCommand` 僅於 `frontend/` 有異動時建置（將 60% 無效建置歸零）；[test_orjson_removal_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_orjson_removal_sentinel.py) 採 `_assert_min_package_version()`（支援 PEP 508 extras）取代精確字串鎖版；[mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py) 補結構化 `method` 日誌、CRLF 淨化、`user_id` 遮罩，PAT 查庫移入 `run_in_threadpool`（保留無狀態 OAuth JWT 防踢斷既有 Google Gemini 連接器）。

### 🔴 Technical Debt & Resolution Register
- **`[RESOLVED in d11ac3e..735cd7e]` 五雲三日核心缺陷全數清零**：`SEC-1`（`/profile` 零認證）、`OPS-0`（6 殘留測試帳＋固定池 `00001`/`00003`）、`REL-1`（孤兒 SSE／誤熔斷／快模順位／499 護欄／Fallback 餓死）、`REL-2`（Search Proxy 9.6s 串行與雙語淨化）、`PERF-1`（iOS 開機重複抓與 3 串行查詢）、`GOV-1`（Vercel 60% 浪費與 PR #51 鎖版）、`GOV-2`（Supabase `0028`/`0029` 與 MCP 同步阻塞）。
- **DEBT-SEARCH-API-KEYS-01（選配低優先）**：`tabidachi-search-proxy` 尚未注入免費額度 `TAVILY_API_KEY`／`FIRECRAWL_API_KEY`（現行免費 DDG+RSS+Wiki 已受 `3.8s` 總預算保護，日後注入即自動啟用）。
- **DEBT-PR-HOUSEKEEPING-01（低優先）**：GitHub **PR #50** 全綠待合併；**PR #51** 待留言 `@dependabot rebase` 觸發重跑驗證轉綠。
- **DEBT-CLOUDINARY-LIMITER-PARITY-01（低優先）**：[backend/routers/cloudinary.py#L148-L153](file:///d:/Project/tabiji/travel-pwa/backend/routers/cloudinary.py#L148-L153) `_cloudinary_sign_rate_limit_key` 尚未比照 `users.py` 改為 SHA-256 `uid` 雜湊與 1s 節流 `O(1)` 滿載淘汰；[test_test_user_pool_sentinel.py#L49-L57](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_test_user_pool_sentinel.py#L49-L57) 未來汰換歷史測試實 UUID 後可將 `MAIN_USER_SHA256` 納入禁令；[hooks.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks.ts) 保留之空 `lastTripDetailMutateMap` 待測試解耦後移除；[landing-page.tsx#L249](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/landing-page.tsx#L249) 過渡期 `PUT /api/users/me` 可視需要條件化略過。

### 🛡️ Failed Paths
- **FP-177（長存活單容器熔斷永不衰減、`TimeoutError` 誤封、內層重試超時吞錯／未 await 協程與單模型逾時大於總預算餓死 Fallback 陷阱）**：26h 單容器殘留 23h 舊錯＋單次 45s 逾時觸發 300s 誤封（95.8s 停頓與 46.7s 孤兒空轉）；內層重試置於 `while True` 重設首字上限且未檢剩餘預算硬睡 0.87s（超額 8.2×、拋 `RuntimeWarning: coroutine was never awaited` 並吞掉 503 記帳）；抽取／快意圖新增 `25s/6s` 總預算卻未調降 `45s` 單模型逾時會 100% 餓死 Fallback #1（且 `FAST_INTENT=3.0s` 會誤觸 `fast_fail` 破壞 503 重試，必設 `3.5s`）。
- **FP-178（Cloudflare Workers `compatibility_date < 2026-11-17` 靜默忽略 `request.signal` 與開 flag 後 5 處 `catch`/Body 讀取吐假 503/200 陷阱）**：未顯式宣告 `compatibility_flags: ["enable_request_signal"]` 時傳遞 `signal: request.signal` 永遠靜默不中止；開啟後若未於 `POI_SERVICE`、`geocode`/`route`/`media-proxy` 全部 `catch` 與 `cloneResp.json()` 後攔截 `AbortError`，會將正常取消變為假 503、殘缺 200 或穿透二次打後端。
- **FP-179（`cloudinary-proxy` 誤用 `HEAD` 探測誤判快取 `BYPASS` 與 Cloud Run `remoteIp` 誤將 Vercel 邊緣中轉當成終端 IP 陷阱）**：`cloudinary-proxy` 僅對 `GET` 讀寫 `caches.default`（刻意跳過 `HEAD`），以 `HEAD` 探測必不命中而誤判為 P1 失真（真實 `GET` 4/4 `HIT` 零回源）；非 `/api*` 路徑（如 `/.well-known/*`）經 `Client → CF → Vercel lhr1 → Cloud Run`，Cloud Run `remoteIp` 僅見 Vercel 出站 AWS IP，追真實來源必交叉查 Cloudflare Zone GraphQL／Observability。
- **FP-180（SlowAPI 明文 `uid` 鍵外洩 36 碼原始 UUID、滿載 IP 限流 `O(N)` 放大 92 倍與新建公開測試誤嵌主帳號 UUID 陷阱）**：SlowAPI 429 WARNING 原樣印出 `key_func` 回傳值，未做 SHA-256 雜湊會將未升級 Legacy 帳號原始 UUID 外洩至 Cloud Logging；滿載 4,096 IP 每次無條件全掃描使單核事件迴圈變慢 92 倍（`684.9ms → 8.3ms`）；公開測試誤貼站主實 UUID 因 `test_test_user_pool_sentinel.py` 漏納 `MAIN_USER_SHA256` 而靜默放行，提交前必跑機密＋實 UUID 掃描。
- **FP-181（Supabase 裸跑 `REVOKE FROM PUBLIC, anon` 引爆 RLS `42501` 與 `0029` 永不歸零陷阱）**：`public.is_trip_*` 同時被 5 條 `roles={public}` RLS 政策呼叫且具 `PUBLIC` 預設授權；只撤 `anon` 會被 `PUBLIC` 繼承穿透，裸撤 `PUBLIC, anon` 卻不改政策角色會害未登入查表直接噴 `42501`，留於 `public` 又永遠消不掉 `0029`；唯一正解為遷移至 `private` schema 並將政策收斂 `TO authenticated`。
- **FP-182（單向 `ZH→EN` 翻譯洩漏 CJK 毒化全球搜尋、純中文 `GLOBAL` 退化垃圾英文搜、單字元英數遺失與 DDG Body 卡頓誤記 `ddgStatus=200` 陷阱）**：英文行程標題於 `zh-TW` 下未做 `EN→ZH` 轉譯且 `global_query` 夾雜 CJK／泰文／Emoji 會將全球軌強拖回非英文區；未收錄純中文地標無地名無拉丁主題時仍拼 `global_terms` 會產出 `"travel reddit recommendations tips"` 垃圾重搜；正則 `{1,32}` 砍掉 `Terminal 1`/`Exit A` 單字元；DDG 收 200 標頭後讀內文逾時未於 `catch` 覆寫 `diag.ddgStatus` 會誤記 `ddgStatus=200`。
- **FP-183（`AppShell` 2,000ms 預熱撞破 SWR `dedupingInterval: 2000`、無條件 `mutate()` 繞過去重與模擬 iOS `Object.defineProperty(..., undefined)` 踩雷陷阱）**：`AppShell` `2000ms` 預熱加 chunk 載入精準踩破 `2000ms` 去重窗，且 `hooks.ts` 顯式 `mutate()` 繞過去重致 iOS 冷啟動重複抓行程 2–4×；於 Chrome DevTools 模擬無 `requestIdleCallback` 之 iOS Safari 時不可用 `Object.defineProperty(window, 'requestIdleCallback', { value: undefined })`（使 `'requestIdleCallback' in window` 仍為 `true` 拋 `TypeError`），必用 `delete window.requestIdleCallback`。

### 🎯 Next Steps
1. 本次對話跨 4 日（12/13–12/17）之三輪五雲日誌稽核、安全網架構審核、Security Sentinel 10/10 沙盒驗收、實機 Chrome/Gemini 測試、5 項跨版本回歸修復與五雲正式上線，所有高價值經驗（`AD-300`–`AD-305`、`FP-177`–`FP-183`）均已 100% 固化至本日報與 3-Tier 領域知識庫；提交本次記憶更新後，**本聊天室即可安全歸檔或刪除**。
2. 新對話可依需求選做低優先收尾：合併 PR #50、於 PR #51 觸發 `@dependabot rebase`、選配注入 `TAVILY_API_KEY`/`FIRECRAWL_API_KEY`，或回補 `cloudinary.py` SHA-256 限流鍵與 `O(1)` 滿載淘汰。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-USERS-PROFILE-SELF-ONLY-HASHED-LIMITER-01",
    "title": "/api/users/{id}/profile 嚴格本人限定、SHA-256 脫敏雙層限流與全回應 no-store/Retry-After 契約 (AD-300)",
    "content": "GET /api/users/{user_id}/profile 必先經前置 OrderedDict(4096) 1s 節流掃描 O(1) 攤銷右端 XFF IP 限流 (240/min) -> Depends(get_verified_user) -> @limiter.shared_limit('60/minute', scope='users_get_profile')；SlowAPI 鍵值必採 uid:{sha256(uid.lower())[:24]}（禁明文 36 碼 UUID 寫入 SlowAPI 429 WARNING，守 AD-144）。授權鎖定嚴格 Self-Only（非本人 0 查庫 403、畸形 UUID 嚴驗 re.ASCII 8-4-4-4-12 400、僅選 id, name, avatar_url 移除 email、補非 dict 列降級守衛與脫敏 logger.warning）；deps.py 全 401 與 main.py _hardened_rate_limit_exceeded_handler 全 429 統一注入 Cache-Control: no-store 與 RFC 9110 Retry-After。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-BOUNDED-DECAY-CIRCUIT-AND-BUDGET-HIERARCHY-01",
    "title": "有界衰減自癒熔斷器、單模型/總預算階梯防餓死、快模優先與延遲協程 SSE 控制平面契約 (AD-301)",
    "content": "_CIRCUIT_STATE 必為有界 OrderedDict(2048) + 300s 滑動衰減窗 + record_model_success() 成功即清零 + _normalize_circuit_api_key() 防空白幽靈鍵 + BYOK 查全域衰減雙刪裸鍵與 global: 鍵。asyncio.TimeoutError 嚴禁呼叫 record_model_error()；stream_chat_generator 於 while True 外釘選 model_first_output_deadline（55s 互動總預算、Primary 25s / Fallback 20s）、採延遲協程 _open_upstream_stream()/_next_stream_chunk() 根除未 await RuntimeWarning、每 2s 檢 is_disconnected()、每 10-12s 送 : heartbeat、finally 回收 Task 例外並執行 1.0s 有界 aclose()、event: done 同步輸出實際 summary_model_used、補 Cache-Control: no-cache, no-transform 與無 PII chat_stream_summary。單模型逾時必嚴格小於總預算防 Fallback 餓死：EXTRACTION_CALL_TIMEOUT=15.0s (<25s)、FAST_INTENT_CALL_TIMEOUT=3.5s (>3.0s 護 503 重試且 <6.0s)；內層重試前置預算檢查並以 pending_retry_kind/last_retryable_error 防排程過衝吞 503。DAILY_ROUTING/HEAVY_ROUTING/EXTRACTION_ROUTING 將極速 gemini-3.1-flash-lite 置於慢思考 gemini-3.6-flash 之前，顯式釘選 SEARCH_MODEL='gemini-3.6-flash' 並保留 WORKHORSE_ROUTING。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-EDGE-SIGNAL-499-AND-SEARCH-PROXY-3800MS-01",
    "title": "Edge Shield enable_request_signal 全路徑 499 護欄、Search Proxy 3.8s 共享預算免費優先與雙語淨化契約 (AD-302)",
    "content": "cloudflare/edge-shield/wrangler.jsonc 必宣告 compatibility_flags: ['enable_request_signal']（compat_date < 2026-11-17 單傳 signal 靜默無效）；4 處上游 fetch() 與 POI_SERVICE.fetch() 皆傳 signal: request.signal，且全部 5 處 catch 與 3 處主體/服務點前置 request.signal?.aborted -> 499（杜絕假 503/殘缺 200/穿透二次請求）。cloudflare/search-proxy/worker.js 採 3800ms 共享總預算與免費 DDG+RSS 優先（有 API Key 時縮首輪為 1600/1800ms 留 >=2s 給備援），空回/202 才觸發 Tavily (Bearer) -> Firecrawl (/v2/search 讀 data.data.web)，全鏈 withCleanTimeout 覆蓋 body（逾時必寫 diag.ddgStatus='timeout'）、401/402/403/429 冷卻跳過、URL 嚴驗 /^https?:\\/\\//i。destination_taxonomy.py + main.py：無明確目的地須繼承 trip_context_hint 之 SEARCH 問句必走 QueryRewrite；_localize_taxonomy_dest() 雙向 ZH<->EN；_extract_ascii_global_topic 限 500 字元、保留單字元英數 (Terminal 1/Exit A)、純拉丁/ASCII 白名單；無地名無拉丁主題之純中文 GLOBAL 回 '' 防垃圾全球搜；去重對齊 [A-Za-z0-9_\\u00C0-\\u024F] 變音邊界。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-SWR-PREHEAT-DEDUPE-AND-TRIPDIALOG-ABORT-01",
    "title": "SWR 響應式鍵去重與 AppShell 預熱錯峰暨 TripDialogs AbortError 禁同步重跑契約 (AD-303)",
    "content": "frontend/lib/hooks.ts 嚴禁於掛載期以無條件 useEffect(() => mutate()) 繞過 SWR 去重，統一由響應式鍵 [tripId, userId] 搭配 revalidateOnMount: true 與 dedupingInterval: 8000 對齊 app-shell.tsx 3500ms 隱形預熱（保留 __resetTripDetailMutateMapForTesting 匯出），將 iOS 冷啟動 /api/trips/{id} 穩控於 1x。TripDialogs.tsx 必建 AbortController 透傳 aiApi.generateTripStream，關窗/卸載自動 abort() 且 catch 中遇 AbortError 或 signal.aborted 立即退出，嚴禁落入 aiApi.generateTrip 同步重跑；api.ts consumeTripStream 必於 finally 呼叫 reader.cancel()。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-SINGLE-RTT-TRIP-RPC-AND-PRIVATE-RLS-SCHEMA-01",
    "title": "單次授權行程 RPC get_trip_detail_authorized 與 Supabase private Schema 歸零 0028/0029 契約 (AD-304)",
    "content": "GET /api/trips/{trip_id} 優先呼叫 service_role-only SECURITY DEFINER RPC public.get_trip_detail_authorized(p_trip_id uuid, p_user_id text) 合併 3 串行跨洋查詢：先查行程存在 (not_found -> 404) 再以 lower(btrim(...)) 驗空 UID 與成員授權 (forbidden -> 403，未授權 0 掃 itinerary_items)；Python 快慢雙路徑同步以 .lower() 縱深複驗並保留 PGRST202/FakeSupabase 安全降級。同步消除 Supabase Linter 0028 (anon) 與 0029 (authenticated) 必將 helper 遷入非 PostgREST 暴露之 private schema、先驗政策不含 is_public|public_id 匿名條件（遷移內建 RAISE EXCEPTION 熔斷）、將 5 條 *_v2 政策改為 TO authenticated 指向 private.is_trip_* 再移除 public 舊函式，並以 SET LOCAL ROLE anon 驗證 0x42501。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-VERCEL-IGNORECOMMAND-SEMVER-FLOOR-MCP-ASYNC-01",
    "title": "Vercel ignoreCommand 零無效建置、語意版本下界哨兵與 MCP 零阻塞脫敏契約 (AD-305)",
    "content": "frontend/vercel.json 必宣告 ignoreCommand 僅於 frontend/ 有異動時建置（將純後端/文件 commit 之 Vercel 建置浪費由 60% 歸零）。backend/tests/test_orjson_removal_sentinel.py 必採 _assert_min_package_version()（相容 PEP 508 extras）檢核最低安全版本下界，嚴禁精確字串鎖版阻斷 Dependabot 升級。backend/routers/mcp.py 必記錄結構化 method（經 CRLF 淨化與 user_id 遮罩），PAT 查庫 get_user_record_by_key_id() 必包入 run_in_threadpool 避免阻塞主事件迴圈，並依切斯特頓圍欄維持既有 OAuth JWT 無狀態驗簽避免踢斷已授權 Google Gemini 連接器。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-177",
    "title": "長存活單容器熔斷永不衰減、TimeoutError 誤封、內層重試超時吞錯/未 await 協程與單模型逾時餓死 Fallback 陷阱 (FP-177)",
    "content": "單容器連跑 26h 殘留 23h 舊錯加單次 45s 逾時將主力誤封 300s（95.8s 停頓＋46.7s 孤兒空轉）；內層重試置於 while True 重設首字上限且未先檢剩餘預算硬睡 0.87s（超額 8.2x、拋 RuntimeWarning: coroutine was never awaited 並吞掉 503 記帳）；抽取/快意圖新增 25s/6s 總預算卻未調降 45s 單模型逾時會 100% 餓死 Fallback #1（且 FAST_INTENT=3.0s 會誤觸 fast_fail 破壞 503 重試，必設 3.5s）。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-178",
    "title": "Cloudflare Workers compat_date < 2026-11-17 靜默忽略 request.signal 與開 flag 後 5 處 catch/Body 讀取吐假 503/200 陷阱 (FP-178)",
    "content": "未於 wrangler.jsonc 宣告 compatibility_flags: ['enable_request_signal'] 時傳入 signal: request.signal 永遠不觸發中止；開啟後若未於 POI_SERVICE、geocode/route/media-proxy 全部 catch 及 cloneResp.json() 後攔截 AbortError，會將客戶端正常取消誤變為假 503、殘缺 200 或穿透二次打後端。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-179",
    "title": "cloudinary-proxy 誤用 HEAD 探測誤判快取 BYPASS 與 Cloud Run remoteIp 誤將 Vercel 邊緣中轉當終端 IP 陷阱 (FP-179)",
    "content": "cloudinary-proxy 僅對 GET 讀寫 caches.default（刻意跳過 HEAD），用 HEAD 探測必不命中而誤判為 P1 快取失效（真實 GET 實測 4/4 HIT 零回源）；非 /api* 路徑（如 /.well-known/*）經 Client -> CF -> Vercel lhr1 -> Cloud Run，Cloud Run remoteIp 呈現的是 Vercel 出站 AWS IP，追查真實終端來源必交叉查 Cloudflare Zone GraphQL/Observability。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-180",
    "title": "SlowAPI 明文 uid 鍵外洩 36 碼原始 UUID、滿載 IP 限流 O(N) 放大 92 倍與公開測試誤嵌主帳號 UUID 陷阱 (FP-180)",
    "content": "SlowAPI 429 WARNING 原樣印出 key_func 回傳值，未做 SHA-256 雜湊會將未升級 Legacy 帳號原始 UUID 外洩進 Cloud Logging；滿載 4,096 IP 每次無條件全掃描使單核事件迴圈變慢 92 倍（684.9ms -> 節流 1s 掃描降至 8.3ms）；新建公開測試誤貼站主實 UUID 因 test_test_user_pool_sentinel.py 漏納 MAIN_USER_SHA256 而靜默放行，提交前必跑機密與實 UUID 掃描。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-181",
    "title": "Supabase 裸跑 REVOKE FROM PUBLIC, anon 引爆 RLS 42501 與 0029 永不歸零陷阱 (FP-181)",
    "content": "public.is_trip_* 同時被 5 條 roles={public} RLS 政策呼叫且具 PUBLIC 預設執行權；只撤 anon 會被 PUBLIC 繼承穿透，裸撤 PUBLIC, anon 卻不收斂政策角色會害未登入查表直接噴 42501 permission denied，留於 public schema 又永遠消不掉 0029；唯一安全解法為遷入 private schema 並將政策改為 TO authenticated。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-182",
    "title": "單向 ZH->EN 翻譯毒化全球搜尋、純中文 GLOBAL 退化垃圾英文搜、單字元英數遺失與 DDG Body 卡頓誤記 ddgStatus=200 陷阱 (FP-182)",
    "content": "英文行程標題於 zh-TW 下未做 EN->ZH 轉譯且 global_query 夾雜 CJK/泰文/Emoji 會將全球軌強拖回非英文新聞區；未收錄純中文地標無地名無拉丁主題時仍拼 global_terms 會產出 'travel reddit recommendations tips' 垃圾重搜；正則 {1,32} 砍掉 Terminal 1/Exit A 單字元；DDG 收 HTTP 200 標頭後讀內文逾時未於 catch 覆寫 diag.ddgStatus 會誤記 ddgStatus=200。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-183",
    "title": "AppShell 2,000ms 預熱撞破 SWR dedupingInterval: 2000、無條件 mutate() 繞過去重與模擬 iOS Object.defineProperty 踩雷陷阱 (FP-183)",
    "content": "AppShell 2000ms 預熱加 chunk 載入精準踩破 2000ms 去重窗，且 hooks.ts 顯式 mutate() 繞過去重致 iOS 冷啟動重複抓行程 2-4x；於 Chrome DevTools 模擬無 requestIdleCallback 之 iOS Safari 時不可用 Object.defineProperty(window, 'requestIdleCallback', { value: undefined })（使 'requestIdleCallback' in window 仍為 true 拋 TypeError），必用 delete window.requestIdleCallback。"
  }
]
```
