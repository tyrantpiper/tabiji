# 📅 Daily Report - 2026-12-25（Track A 高 ROI 安全與效能全棧上線、雙分頁 WebSocket 零洩漏實證、五雲實機日誌健檢、MCP OAuth 2.1 180 天滑動續約與防重放加固、Dependabot `#130` 歸零與 PR `#52/#53` 結案）

> **時間範圍**: `2026-12-24 01:30 ~ 2026-12-25 18:15`（UTC+8，接續 [2026-12-24-daily-report.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-24-daily-report.md) 提交 `fe3c510` 之後，完整收斂本跨月對話自 `2026-11-28` 至 `2026-12-25` 共 813 步紀錄之全部實作、審計、五雲實測與未完成待辦）
> **Git 確定性增量 (`fe3c510..2b5cca0`, 6 Commits)**:
> - `2747b05`: `feat(ai,security): add Gemini usage telemetry and archive Track A audit`（7 files, `+868 / -6`）
> - `19d1e6e`: `feat(realtime,perf): enforce opaque realtime signal and unlock React Compiler`（15 files, `+3,461 / -2,054`；扣純縮排位移 `git diff -w` 淨改動大幅收斂）
> - `1338678`: `fix(mcp,security): separate sliding refresh token and harden oauth exchange`（7 files, `+2,296 / -119`）
> - `a7fa5c1`: `chore(deps): scope semver v7 override to 7.8.6 for CVE-2026-137201`（2 files, `+5 / -17`）
> - `96e8ae1`: `chore(deps): update google-genai requirement in /backend (#52)`（1 file, `google-genai>=3.12.0`）
> - `2b5cca0`: `chore(deps): update rapidfuzz requirement in /backend (#53)`（1 file, `rapidfuzz>=4.0.1`）
> - **今日累計 Diff 統計 (`fe3c510..2b5cca0`)**: `30 files changed, +6,626 insertions / -2,192 deletions`（零 Supabase DDL/RLS 變更、零 `frontend/public/sw.js` 異動）
> **全棧 Quality Gate、資安台帳與五雲實機驗收結果 (`2026-12-25 HEAD = 2b5cca0`)**:
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`641 targets`** 數學守恆（`316 remediated, 53 verified/unresolved, 272 dismissed/safe`，較 `fe3c510` 原子遞增 `+11` 目標：`+8 REMEDIATED / +3 DISMISSED`，`exit 0`）✅
> - **Security Sentinel (`agy.exe -p --sandbox`, 2 輪專題 11 目標 100% 物理隔離守恆)**:
>   - `track_a_hardening`（6 目標，R1→R2）：R1 攔獲 1 項 `CONFIRMED`（`backend/main.py:3816` 未包 `try/except` 之 `getattr(chunk, "usage_metadata", None)`）並立即修補回歸測試，R2 全數轉綠 `6 == 0 CONFIRMED + 6 DISMISSED + 0 INCONCLUSIVE`；報告歸檔於 [security_sentinel_report_2026-12-25_track_a_hardening.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-25_track_a_hardening.md) ✅
>   - `mcp_refresh_semver`（5 目標，R1→R3）：R2 攔獲 1 項 `CONFIRMED`（HS256 授權碼簽章尾 2 個未使用位元變形造成 4x 單實例重放，及明確空字串 `redirect_uri=""`／空白 `client_id` 繞過檢查），連同 JSON 重複鍵 HPP、`Basic\t` 與多 `Authorization` 標頭夾帶一併修補，R3 全數轉綠 `5 == 0 CONFIRMED + 4 REMEDIATED + 1 DISMISSED + 0 INCONCLUSIVE`；報告歸檔於 [security_sentinel_report_2026-12-25_mcp_refresh_semver.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-25_mcp_refresh_semver.md) ✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **`10/10` 核心不變量完好無損**（`0 Sequelae`, `exit 0`）✅
> - **Backend Gates (`HEAD = 2b5cca0`)**: 本機無爭搶單獨全量實跑 `pytest -q` **`1,885 passed, 5 skipped, 0 failed`**（`145.18s`, `exit 0`），與 GitHub Actions Python 3.14 CI 全綠結果 100% 一致（註：高負載併行或 CI VM CPU 抖動下曾觀測到 `agents.py`/`intent_router`/`hardening_budget_headroom` 計時測試偶發逾時，已列入維護待辦）✅
> - **Frontend Gates (`HEAD = 2b5cca0`)**: `npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings)、`npx vitest run` **`160/160 files / 1,561 passed | 4 skipped`**（`26.13s`, `exit 0`）、`npm audit --omit=dev` **`0 vulnerabilities`**、`npm ls semver --all`（5/5 `7.x → 7.8.6`、5/5 `6.x → 6.3.1`）、React Compiler 1.0 全站 `239→240` 檔去重指標 **`okFns 235→239 / distinctErrFns 60 (20.3%)→56 (19.0%) / errEvents 116→88`**（4 核心元件皆 `err=0`）✅
> - **五雲正式環境與實機驗收 (`2026-12-25`)**:
>   - **Google Cloud Run**: 依序綠燈部署 `antigravity-backend-00286-r7p`（`2747b05`）➔ `00287-wg9`（`1338678`）➔ `00289-vd4`（`2b5cca0`, `Deploy Backend to Cloud Run #51768728868`, `2m44s` 綠燈 100% 流量）；實測 `https://www.tabijiapp.com/api/health` 回 `200 healthy`（`database: connected`, `version: 1.2.9-hardened`）；核實生產 `ENV=production` 生效 ✅
>   - **Google Gemini Connected Apps 實線重連驗收（`17:59–18:00 UTC+8`）**: Cloud Run 即時紀錄親證 `/.well-known/oauth-* [200]` ➔ `/api/oauth/authorize [302] (7.5ms)` ➔ `POST /api/oauth/token [200] (389ms 查 DB credential_version, 1,110 bytes 核發 30d access + 180d 滑動 jti mcp_refresh + no-store)` ➔ `tools/list [200]` ➔ `tools/call list_user_trips [200] (1,405 bytes)`，全程 `0` 筆 `400/5xx` ✅
>   - **Vercel Production**: `19d1e6e` 與 `a7fa5c1` 皆 `Deployment has completed`；`https://www.tabijiapp.com/` `200 OK`、`sw.js` 嚴格維持 `48,935` bytes 且 `0` 處 `semver` 引用 ✅
>   - **Supabase & E2E 衛生**: 24h 日誌 `236 req / 0 error`（定時倒數推播正常送出 40 筆並自動清理 11 筆失效訂閱）；本機 `@mcp:chrome` 測試建立之隔離訪客帳 `c4c33f15-...` 與範例行程 `8d7cbd84-...`（`created_by='SYSTEM', user_id=NULL`）已由單一原子 CTE 顯式 `DELETE` 精準清零 `15` 列（其中 4 筆景點 `preview_metadata.mapillary_thumb` 共享街景圖他行程引用 `30/42/7/1`，由 `webhook_cleanup_cloudinary` 自動剝除保護並發送 5 筆良性 `200 {"deleted":[]}`，`0` 正式資料受損）✅
>   - **Cloudflare 5 Workers**: 72h `0` 錯誤（防盜門擋下 3,037 次海外掃描機器人 403，台灣用戶威脅 `0`）✅
>   - **GitHub Actions & Security (`HEAD = 2b5cca0`)**: `8/8` Check Runs（Frontend QA / Backend QA / Agent Meltdown Defense / CodeQL 3 語言 / Cloud Run Deploy / Dependency Graph）全數 `success`；**CodeQL Open Alerts = `0`**、**Dependabot Open Alerts = `0`**（`#130` 自動轉 `fixed`）、**Open PRs 僅剩刻意擋下之 `#54`** ✅

---

## 1. 工程與檔案異動總覽

1. **Track A1 — True Opaque Realtime Signal 全站 13 處明文廣播清零（`19d1e6e`）**：
   - [frontend/lib/hooks/useTripRealtime.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripRealtime.ts)：實作出站與入站雙向 `ALLOWED_REALTIME_EVENTS`（9 合法事件）與 `sanitizeOpaqueBroadcastPayload()` 白名單（嚴驗 `hasOwnProperty`、封殺 `__proto__`/`constructor`/`prototype` 與控制字元、日序號 `0..365`、`orderedItemIds <= 500`、信封鍵 `tripId`/`senderSessionId`/`timestamp` 後置防覆蓋、入站拒收跨行程 `tripId`/陣列），撤除 62 行未鑑權 SWR cache 直寫改以 `mutate(..., undefined, { revalidate: true })` 觸發鑑權 HTTPS 重拉（保留 `stripPrivateForBroadcast`/`filterVisiblePrivateItems`/`mergeIncomingWithLocalPrivate` 匯出相容與 `item:reorder` 無 PII 0ms 鏡像）。
   - 源頭清理全站 13 處明文呼叫端與 3 處未鑑權 DOM 寫入：[info-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info-view.tsx)（剝除整包 `flight_info` PNR／`hotel_info` 改傳 `{ scope: "flight_hotel" }`，補 `detail.scope` 過濾防非航班更新誤彈草稿 Toast）、[PolaroidCapsuleModal.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/PolaroidCapsuleModal.tsx) 與 [itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)（剝除兩處原始 `author_id` UUID 及清單／提醒明文）、[TripCoverMenu.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripCoverMenu.tsx)、[TripSettingsView.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripSettingsView.tsx)、[trip-switcher.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/trip-switcher.tsx)、[EditableDailyChecklist.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/EditableDailyChecklist.tsx)、[EditableDailyTips.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/EditableDailyTips.tsx)。
   - 新增 [opaque-realtime-signal-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/opaque-realtime-signal-sentinel.test.tsx)（713 行）並升級 [daily-dashboard-cards.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/daily-dashboard-cards.test.tsx)；`@mcp:chrome` 雙分頁實線捕獲 257-byte WebSocket 廣播證實 6/6 金絲雀洩漏斷言皆 `false`。

2. **Track A2 — Gemini 隱式快取零 PII 遙測與 Track A 資安歸檔（`2747b05`）**：
   - [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)（`+85 / -0`）& [backend/services/model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py)（`+1 / -0`）：新增 `_safe_nonneg_int`、`_safe_usage_field`、`_extract_usage_token_counts`（`L1623`）、`_finalize_usage_telemetry`（`L1634`，Proto3 零值歸一）、串流 `try/except Exception` 保護 `getattr(chunk, "usage_metadata", None)`（`L3815-3818`）、3 處重試點原子歸零，並於 `chat_stream_summary`（`L4256`）與 `chat_sync_summary`（`L2232`）記錄 `prompt_tokens`/`cached_tokens`/`output_tokens`/`cache_hit_ratio`（絕不入 HTTP 回應、100% 保留 CSPRNG `<user_input_{salt}>` 邊界）。
   - 新增 [test_gemini_cache_telemetry.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_gemini_cache_telemetry.py)（510 行）與 Track A 資安報告／候選清單／台帳（`630 → 636`）。

3. **Track A3 — React Compiler 1.0 四大核心元件全解鎖與永久哨兵（`19d1e6e`）**：
   - 新增 [frontend/lib/async-utils.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/async-utils.ts)（31 行，`runAsyncTask`/`runAsyncResult`），徹底消滅 [itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)、[chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx)、[EditableDailyTips.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/EditableDailyTips.tsx)、[EditableDailyChecklist.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/EditableDailyChecklist.tsx) 內全部 `try/finally`、`try/catch` value blocks、render 期 ref 讀寫、`PreserveManualMemo` 與 `useEffect` prop-sync，全數達 `babel-plugin-react-compiler@1.0.0` **`err=0`**，並以 [react-compiler-core-components-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/react-compiler-core-components-sentinel.test.ts) 與 [itinerary-view-state-sync-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/itinerary-view-state-sync-sentinel.test.tsx) 永久鎖防回歸。

4. **MCP OAuth 2.1 分離式 180 天滑動續約、DB 撤銷與防重放加固（`1338678`）**：
   - [backend/routers/mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py) & [backend/tests/conftest.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/conftest.py)：由五雲日誌健檢發現 Google `OpenAuth` 15 筆 45-byte `400` 觸發 `Bug Hunter` RCA，重構 `_issue_mcp_oauth_tokens()`（`L472`）分離 30 天 `device_session` 與 180 天滑動 `mcp_refresh`（含 `jti`）、以 `_fetch_user_credential_version_sync()`（`L436`）即時核對 `users.credential_version`（生產 Fail-Closed `503`）、以正規 `tbj_jws:sha256(header.payload)`（`L905`）＋全 3 段 RFC 4648 §3.5 正規 Base64url 檢核防 4x 授權碼重放、補 `math.isfinite(exp_ts)`、明確空字串 `redirect_uri`/`client_id` 拒收、前置 64KB／巢狀深度上限、`_reject_duplicate_json_keys`（`L326`）表單／JSON 雙路徑防 HPP、`_parse_basic_auth_client_id()`（`L691`）`getlist("authorization")` 防多標頭／`Basic\t` 夾帶，並將 `__reset_mcp_oauth_caches_for_testing()`（`L51`）接入 `conftest.py`。
   - 新增 [test_mcp_sliding_refresh_token_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_mcp_sliding_refresh_token_sentinel.py)（1,531 行）與資安報告／候選清單／台帳（`636 → 641`）。

5. **供應鏈告警清零與安全依賴對齊（`a7fa5c1`、`96e8ae1`、`2b5cca0`）**：
   - [frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) & [frontend/package-lock.json](file:///d:/Project/tabiji/travel-pwa/frontend/package-lock.json)：加入版本作用域 `"semver@^7.0.0": "^7.8.6"` 徹底消滅 Dependabot `#130`（`CVE-2026-137201`）而不干擾 `semver@6.3.1`。
   - [backend/requirements.txt](file:///d:/Project/tabiji/travel-pwa/backend/requirements.txt)：完成破版點核實後合併 Dependabot PR `#52`（`google-genai>=3.12.0`）與 PR `#53`（`rapidfuzz>=4.0.1`，全站僅傳整數 `score_cutoff=88` 零破壞性）；刻意保留擋下含地圖鎖版衝突紅燈之 PR `#54`。

---

## 2. 本日實戰事件、架構決策與全對話經驗收斂

### 🟢 Features & Fixes
- **公開即時頻道隱私洞徹底封死＋實線封包佐證**：不只清掉原本已知的 `checklist`/`tip`，實碼盤點更順手挖出並一併封死 `info:update`（機票 PNR／飯店訂房碼）、雙處 `author_id` UUID 與封面／標題共 13 處明文廣播，並由雙分頁真實 Chrome 攔截 257-byte WebSocket 封包證實零外洩。
- **React Compiler 1.0 四大最重元件正式啟用加速 ＋ Gemini 隱式快取「電表」上線**：在不改變任何畫面外觀與操作習慣下解鎖最熱路徑 4 支元件（消除 28 處 bailout 事件並永久上鎖），同時開始於 Cloud Run 記錄零 PII Token 與快取命中率。
- **從五雲日誌主動揪出並根治外部 AI 連動滿 30 天必斷線缺陷**：上線後透過五雲日誌健檢發現 Google `OpenAuth` 15 筆 400，一次補齊 180 天滑動續約、DB 即時撤銷與三輪獨立 Sentinel 抓出的 HS256 4x 重放／HPP／標頭走私漏洞，並由用戶在 Google Gemini Connected Apps 實測重連一次綠燈。
- **GitHub 安全告警全線歸零（CodeQL `0` / Dependabot `0` / Secret Scanning `0`）**：版本作用域修掉 `#130`、合併綠燈 `#52/#53`、全 8 項 CI／Cloud Run 檢查綠燈完賽。

### 🏛️ Architecture Decisions
- **AD-316（True Opaque Realtime Signal 雙向白名單與未鑑權快取禁寫契約；升級並取代 `AD-250` 廣播層）**：[useTripRealtime.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripRealtime.ts) 必須在出站與入站雙向強制 `ALLOWED_REALTIME_EVENTS` 與 `sanitizeOpaqueBroadcastPayload()` 嚴格白名單（僅允傳 `scope`/`dayIndex`/`dayNumber`/`day_number`/`type`/`action`/`orderedItemIds<=500`/`id`/`deleted_id`，嚴禁任何 PNR、飯店碼、清單／筆記明文、封面 URL、標題或原始 `author_id` UUID 上線；必用 `Object.prototype.hasOwnProperty` 取值、封殺 `__proto__`/`constructor`/`prototype` 與控制字元、將 `tripId`/`senderSessionId`/`timestamp` 置於 `...safeData` 之後防信封覆蓋、入站拒收跨行程 `tripId`/陣列）。接收端禁止以未鑑權廣播資料直寫 SWR 快取或元件狀態，一律呼叫 `mutate(..., undefined, { revalidate: true })`（實證 SWR `revalidate !== false` 會主動穿透 `8s` `dedupingInterval`，原明文直寫並未省下任何 HTTPS GET），僅保留無 PII `item:reorder` 0ms 鏡像（`AD-149`）與 `info-view` `detail.scope === "flight_hotel"` 編輯草稿保護提示（保留舊函式匯出維持測試相容）。
- **AD-317（Gemini `usage_metadata` 零 PII 隱式快取遙測、Proto3 零值歸一與串流描述符例外防禦契約）**：[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) 與 [model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py) 必須於串流（`chat_stream_summary`）與同步（`chat_sync_summary`）雙路徑記錄零 PII 純數值欄位（`prompt_tokens`、`cached_tokens`、`output_tokens`、`cache_hit_ratio`），嚴禁輸出至 HTTP JSON 回應，且嚴禁移除 CSPRNG `<user_input_{salt}>` 防提示注入邊界。遇 Gemini Proto3 省略 0 值使 `cached_content_token_count=None` 時，必於 `prompt_tokens > 0` 歸一為 `0` 防命中率倖存者偏差；3 處重試／切模點必同步原子歸零；串流迴圈讀取 `getattr(chunk, "usage_metadata", None)` 必包覆 `try/except Exception` 防止非 `AttributeError` 描述符例外腰斬有效 SSE 串流。分析線上命中率時必以 `model_used` 過濾 `gemini-*`（Gemma 不支援隱式快取），並留意 `{salt}` 前靜態前綴 `zh ~1,666 tokens` vs `en ~979 tokens`（無工具純 `SEARCH` 英文貼近 Flash 1,024-token 快取下緣）。
- **AD-318（React Compiler 1.0 四大核心元件全解鎖、元件外 Async Helper 與 Render-Time 狀態同步圍欄契約）**：前端元件禁止撰寫內聯 `try/finally`、`try/catch` value blocks、render 期 ref 讀寫與 `useEffect(() => setMounted(true))`，非同步清理與錯誤處理統一改用元件外純模組 [frontend/lib/async-utils.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/async-utils.ts)（`runAsyncTask`/`runAsyncResult`，嚴禁對同步 `JSON.parse` 誤套 async wrapper），掛載偵測改用 `useSyncExternalStore`、props 同步改採 React 19 render-time prop sync（需同步守住 4 條競態圍欄：`A→B→A` 行程切換重置 `dailyLocs`、`weatherLocationResolution` 預設 `"Asia/Tokyo"` 不可壓過行程時區、Checklist 失敗回滾必保護中途到達的旅伴更新、Tips 草稿期必以 `latest*PropRef` 防 SWR 覆寫剛提交項目），並以 [react-compiler-core-components-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/react-compiler-core-components-sentinel.test.ts) 永久鎖死 8 支核心元件維持 `err=0`。
- **AD-319（MCP OAuth 2.1 分離式 180 天滑動 `mcp_refresh`、DB `credential_version` 即時撤銷與正規 JWS 防重放／HPP 加固契約）**：[backend/routers/mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py) 嚴格分離 30 天 `access_token`（`type="device_session"`）與 180 天滑動輪替 `refresh_token`（`type="mcp_refresh"`, 每次刷新輪換新 `jti`），且 `deps.py` 必以嚴格 allowlist 拒收 `mcp_refresh` 當 Bearer（0 外網呼叫即 401）。授權碼換票與 refresh 必以 `_fetch_user_credential_version_sync()` 即時比對 Supabase `users.credential_version`（廢除硬編碼 `"ver": 1`；版本不符或查無帳號回 `400 invalid_grant`、DB 錯誤或 `ENV=production` 無客戶端 Fail-Closed 回 `503`），補齊 RFC 6749 §5.2 `error`/`error_description` ＋ `detail` ＋ `Cache-Control: no-store` / `Pragma: no-cache`，並於 `conftest.py` 掛載 `__reset_mcp_oauth_caches_for_testing()`。授權碼防重放 `CONSUMED_OAUTH_CODES` 必採正規 `tbj_jws:sha256(header.payload)` 為鍵且前置於 `OAUTH_CODES` 檢查，全 3 段強制 RFC 4648 §3.5 正規未填充 Base64url 檢核、驗 `math.isfinite(exp_ts)` ＋ `max(now+300, exp_ts)`；明確空字串 `redirect_uri=""` / 空白 `client_id` 必拒收（保留省略 `None` 之舊客戶端相容性）；請求體前置 64KB／深度守衛＋表單與 JSON `_reject_duplicate_json_keys` 雙路徑防 HPP；`_parse_basic_auth_client_id()` 必用 `getlist("authorization")` 封殺多標頭夾帶、`Basic\t` 與 >32KB Base64。
- **AD-320（版本作用域 `npm overrides`、依賴風險實證收斂與 PyPI `>=` 下界升級治理契約）**：修復傳遞依賴漏洞（如 Dependabot `#130` `semver@7.8.5`）嚴禁使用無作用域全域 override 誤傷跨主版號工具（`semver@6.3.1`），必採版本作用域寫法（`"semver@^7.0.0": "^7.8.6"`）並執行 5 步實證收斂（`npm ls <pkg> --all`、`npm audit --omit=dev == 0`、確認 0 vendored 副本、確認生產產物 `sw.js` 0 引用、全棧建置與測試全綠）。審查後端 `requirements.txt`（採 `>=` 寫法）Dependabot 跨大版號 PR（如 `rapidfuzz >=3.14.7 → >=4.0.1`）時，必先驗證官方 Breaking Changes 與全倉呼叫點型別合規（實查 `geocode_service.py` 僅傳整數 `score_cutoff=88`）再合併；含刻意鎖版地圖套件衝突與 CI 紅燈之大型前端套件包（PR `#54`）維持不盲合。

### 🔴 Technical Debt & Backlog Status（含 `2026-12-24` 日報待辦完整結案對照）
> **關於既有 [2026-12-24-daily-report.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-24-daily-report.md) 是否需調整**：該日報完整忠實記錄 `2026-12-23 12:38 ~ 2026-12-24 01:30`（`f147cb8..a3dab62`）之不可變歷史快照（Immutable Journaling），核心數據、決策與踩坑均無須回頭覆寫本文（僅補充口徑對帳：原載 `158 檔 34.4% (107/311)` 係 `components/` 掃描，而草稿計畫一度誤將 `116` 筆診斷事件當函式數算成 `33.0%`；經 Stage 1 按 `(file, fnLoc)` 去重實測，全前端 `239` 檔精確基線為 `okFns=235 / distinctErrFns=60 (20.3%) / 116 errEvents`，`19d1e6e` 後 `240` 檔降至 `okFns=239 / distinctErrFns=56 (19.0%) / 88 errEvents`）；其後於本同聊天室 `2026-12-25` 完成結案之項目已於下表統一標註 `[RESOLVED]`，且所有被升級取代之活體記憶（`AD-250`、`backend_concurrency.md` 舊 OAuth 條目、`memory.md`）皆已同步刷新。

- **今日已結案清零清單 (`[RESOLVED]`)**：
  - **`[RESOLVED in 19d1e6e]` `DEBT-REALTIME-OPAQUE-01`**：全站 13 處明文廣播（含新抓出之 `info:update` PNR／飯店碼與雙處 `author_id`）全數改為雙向白名單 Opaque Signal ＋ 鑑權 SWR 重拉，雙分頁實線 WebSocket 證實零外洩。
  - **`[RESOLVED in 2747b05 (Phase 1)]` `DEBT-GEMINI-CACHE-TELEMETRY-01`**：串流與同步雙路徑零 PII Token 與 `cache_hit_ratio` 遙測已上線 Cloud Run（保留 CSPRNG `salt`）。
  - **`[PARTIALLY RESOLVED in 19d1e6e (Core 4 Unlocked)]` `DEBT-REACT-COMPILER-BAILOUT-01`**：全站最重 4 支核心元件（`ItineraryView`、`ChatWidget`、`EditableDailyTips`、`EditableDailyChecklist`）全達 `err=0`（`errEvents 116 → 88`）並鎖入永久哨兵測試。
  - **`[RESOLVED in 1338678]` `DEBT-MCP-30D-REFRESH-01`**：五雲日誌抓出之 Google `OpenAuth` 15 次 `400` 已由 180 天滑動 `mcp_refresh` ＋ DB `credential_version` 撤銷 ＋ 防 4x 重放／HPP 徹底根治，並完成實機重連驗收。
  - **`[RESOLVED in a7fa5c1 / 96e8ae1 / 2b5cca0]` 依賴告警與後端 PR**：Dependabot `#130` 轉 `fixed`（Open alerts = `0`）；PR `#52`（`google-genai>=3.12.0`）與 PR `#53`（`rapidfuzz>=4.0.1`）已合併上線。
  - **`[RESOLVED on 2026-12-25]` E2E 臨時測試資料**：單一原子 CTE 精準刪除 15 列（`c4c33f15-...` / `8d7cbd84-...`），正式庫與共用圖片零受損。

- **全站剩餘未完成待辦總表（供新對話直接認領，零遺漏）**：
  1. **`DEBT-GEMINI-CACHE-PREFIX-02`（P1 觀測驅動優化）**：累積 3–7 天 `chat_stream_summary` 真實 `cache_hit_ratio` 數據（限濾 `model_used` 為 `gemini-*` 排除 Gemma，並分開觀察 `zh ~1,666 tokens` 與 `en` 無工具純 `SEARCH ~979 tokens` 貼近 1,024-token 下緣之命中率；可選配評估追加 `thoughts_tokens` / `thoughts_token_count`）後，在**絕不拆除隨機 `salt` 防注入圍欄前提下**評估靜態系統指令前綴分層擺放。
  2. **`DEBT-B2-INFRA-AND-DEPS-01`（P1/P2 維運、依賴與測試衛生）**：
     - 清理 [backend/Dockerfile](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile#L41-L48) 無效 `--threads 8` 與已棄用 `UvicornWorker`（須守 `SEAM-09` `--keep-alive 65`），並於 [backend/.dockerignore](file:///d:/Project/tabiji/travel-pwa/backend/.dockerignore) 補 `*.log`。
     - 補齊 [cloudflare/edge-shield/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/worker.js#L49-L55) JWT 驗簽 `iss`/`type`（需手動 `wrangler deploy`）。
     - 拆解排查目前唯一開放且 CI 紅燈之 **PR `#54`**（前端 27 套件大禮包，因含刻意鎖版 `maplibre-gl@6.22.0` 哨兵失敗，應拆小波獨立驗證、不可盲合）。
     - 依 `#130` 根因調查新發現之瘦身項：全倉僅引用 `@serwist/next/worker`（與 `@serwist/turbopack/worker` 位元級完全相同），日後可評估移除冗餘 `@serwist/next`。
     - **UUID 防外洩守門補齊**：[test_test_user_pool_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_test_user_pool_sentinel.py#L50-L57) 之 `FORBIDDEN_PUBLIC_UUID_SHA256S` 尚未納入 `MAIN_USER_SHA256`（致使新公開測試誤複製主帳號 UUID 時靜默放行），且既有舊 MCP 測試（`test_mcp_perplexity_oauth_sentinel.py`、`test_mcp_gemini_cors_sentinel.py`）仍含該明文 UUID，待規劃替換為合成 UUID 後將 `MAIN_USER_SHA256` 鎖入禁止清單。
     - **計時敏感測試抗抖動整理**：今日於 CI VM 抖動與本機高負載併行下觀測到 4 支時間上限測試偶發抖動（`agents.py` `<50ms`、`test_poc_102_59_53_intent_router_fast_path_regex_linear_time` `<0.05s`、`test_hardening_budget_headroom_preserves_fast_rss_when_lite_and_ddg_both_timeout` `0.55s`、前端 `expense-dialog.tsx` timer flake），後續可評估放寬或改採決定性邏輯斷言。
     - 沿用自 `12/23` 之低優先衛生項：[.agents/skills/push/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/push/SKILL.md) 補 `code-scanning/alerts?state=open` 檢核、[backend/routers/cloudinary.py#L148-L153](file:///d:/Project/tabiji/travel-pwa/backend/routers/cloudinary.py#L148-L153) 限流鍵對齊 SHA-256、[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) 口語婉拒直接卸載新增工具。
  3. **`DEBT-WORLD-TIME-PIPE-01`（P2 功能 — Track C1）**：接通 `executed_world_time` 5 處斷鏈（[main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) 注入 `contents`、`intent_router` 時間快篩、解除 `skip_web_search` 連坐、非分類城市處理、同步 `/api/chat` 補齊與 `chat-widget.tsx` `meta.thought` 呈現）。
  4. **`DEBT-WEATHER-CHAT-CONTEXT-01`（P2 功能 — Track C2）**：修補聊天室 Open-Meteo 天氣 7 處斷層（移除硬編碼 7 日本城與大小寫恆假比對、對齊 110m 座標鍵、改依 `focusedDay` 而非 UTC 今天、將 14 天後與 Day 0 寫入 `weatherStore`、補齊晴雨／高低溫／降雨率欄位與後端主動查天氣工具）。
  5. **`DEBT-SEARCH-AND-HOLIDAYS-P2-01`（P2 功能 — Track C3/C4）**：替 `tabidachi-search-proxy` 補入免費 Tavily/Firecrawl Key 並於 [web_search_engine.py#L444-L450](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L444-L450) 跳過重複維基查詢（8s ➔ 2–4s）；Phase 2 將國定假日上下文擴充至 `generate-trip*` 與 `agents/research*`。
  6. **`DEBT-REACT-COMPILER-SECONDARY-02`（P2 效能 — 剩餘次要元件）**：全站尚餘 56 支次要函式（`19.0%`）／88 處 bailout（如 `TripDialogs.tsx` 5 處、`day-map.tsx` 3 處、`AiGrillMeWizard.tsx` 1 處）可按需分批抽出；另附備忘：[chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx) `readSavedChatPosition` 於首次 client render 讀 `localStorage`（目前因 `isLoggedIn` 初值為 `false` 無水合問題，未來若改未登入即渲染氣泡須改用 `useSyncExternalStore`）。
  7. **`DEBT-DB-MCP-AND-LEDGER-RESIDUAL-01`（P2/P3 資料庫效能、MCP 殘餘加固與台帳既有項）**：
     - **Supabase Performance Advisor 既有債**（`12/25` 實查）：18 條 `auth_rls_initplan` WARN、16 條 `multiple_permissive_policies` WARN、4 條 `unindexed_foreign_keys` INFO、1 條 `unused_index`（`idx_capsule_trip_author`）與 1 條 Security WARN（`extension_in_public`: `pg_net`），待以獨立 DB 優化 migration 整併。
     - **MCP OAuth 殘餘縱深加固**：`/api/oauth/token` 尚未掛載 `@limiter.limit`（高頻請求可放大 Supabase `credential_version` 查詢）；`/api/mcp` `tools/call` 過期憑證現行回 HTTP `200` JSON-RPC `-32000` 而非 HTTP `401`（改動前須核對既有 MCP 測試與規範）；授權碼未於 `/api/oauth/authorize` 階段綁定 `cver`；無狀態 `mcp_refresh` 無伺服端 `jti` 黑名單表（依設計靠 180d TTL ＋ 輪替引繼碼立即撤銷）；選配加嚴 `Basic \t`（空白接 Tab）。
     - **資安台帳既有鄰近 Track A 之未結項**（屬 53 筆 `verified/unresolved`）：`useTripRealtime.ts:untracked_channel_and_premature_revalidate_race`（L81-86 臨時 `fallbackChannel`）與 `info-view.tsx:handle_save_stale_closure_and_l0_snapshot_omission`。
  8. **`DEBT-LONG-TERM-PLATFORM-01`（P3 長線演進 — Track D 與選配複驗）**：① `share/[shareCode]/page.tsx` 導入 Next.js 16 `'use cache'`；② 建立 30–50 題真實模型黃金 Eval 集＋前端 `<ReactMarkdown>` 可點選 `[1]` 引用晶片；③ 中期評估 `cloudflare/agents` Durable Objects（多人即時編輯鎖與 iOS 背景續流）；④ 選做實機肉眼抽檢假日 UI（2026 日本黃金週／台灣雙十／愛丁堡／神秘小島）；⑤ `agy.exe` CLI 額度恢復後可選配對 12/24 假日案 17/39 目標補跑實體隔離複審。

### 🛡️ Failed Paths
- **FP-198（僅封 `checklist`/`tip` 漏抓 `info:update` 機票 PNR 與雙處 `author_id` 公開廣播外洩及靜態區塊測試耦合陷阱）**：初版待辦僅列 `checklist:update`/`tip:update`，實碼複查才揪出 `info-view.tsx` 把整包 `flight_info`（PNR／座位／航廈）與 `hotel_info` 送上無鑑權公開房間、`PolaroidCapsuleModal.tsx` 與 `itinerary-view.tsx` `capsule:unveil` 雙雙裸送 `author_id` UUID、另有 3 元件送封面 URL／標題（全站 29 處廣播中 13 處須源頭清理）；且 `daily-dashboard-cards.test.tsx` 以 `fs.readFileSync` 切塊斷言 `itinerary-view.tsx`「先 `await updateDayData` 後 `broadcastTripEvent`」，重構時不得抽離該區塊。
- **FP-199（React Compiler 1.0 非 `try/finally` 複合 Bailout、去重口徑誤差與 Render-Time 狀態同步 4 連競態陷阱）**：實測僅拆 `try/finally` 無法讓任何 1 支核心元件達 `err=0`，須同步消滅純 `try/catch` value blocks、render 期 ref 讀寫、`PreserveManualMemo` 衝突與 `useEffect` prop-sync（且同步 `JSON.parse` 絕不可誤套 async wrapper）；另統計跳過率不可將診斷事件數 `errEvents` 當作函式數（全站 239 檔去重基線為 `60/295 = 20.3%` 而非 `33.0%`，`19d1e6e` 後 240 檔降至 `56/295 = 19.0% / 88 errEvents`）；改為 render-time 同步時觸發 4 處隱蔽競態（`A→B→A` 切行程卡死 `dailyLocs`、預設 `"Asia/Tokyo"` 與標題時區碰撞、Checklist 失敗回滾毒化 `syncedItemsProp` 吞旅伴更新、Tips 草稿期 SWR 抵達覆蓋剛提交項目），皆靠對抗單測逐一攔截修補。
- **FP-200（Gemini Proto3 省略零值致快取命中率倖存者偏差與 `getattr(chunk, "usage_metadata")` 未捕獲描述符例外陷阱）**：Gemini SDK 快取為 0 時 Proto3 省略 `cached_content_token_count` 回 `None`，未於 `prompt_tokens > 0` 歸一為 `0` 會嚴重虛高平均快取率；且 Python `getattr()` 僅吞 `AttributeError`，頂層隔離 `/security-sentinel` 實證抓出異常 chunk descriptor 拋 `RuntimeError` 會擊穿 `stream_chat_generator` 腰斬有效串流（必包 `try/except Exception`）。
- **FP-201（MCP 共用 30 天 JWT 滿月必爆、握手 `200` 假陽性與 HS256 尾 2 位元 4x 重放漏洞陷阱）**：`mcp.py` 舊實作把同一把 30 天 `device_session` 兼作 `refresh_token`、寫死 `"ver": 1` 且刷新未輪替，既有單測領票 1 秒內即換票完全測不出過期，致線上滿 30 天（12/24）對 Google `OpenAuth` 連炸 15 筆 45-byte `400`（靠 Cloud Run `responseSize=473` 減恆定 `428B` 標頭鎖定）；且 `/api/mcp` 之 `initialize`/`notifications/initialized`/`tools/list` **不驗 Bearer JWT 效期**（帶過期票仍回 `200`，僅 `tools/call` 驗章並回 HTTP `200` JSON-RPC `-32000`），不可把握手 `200` 誤當 OAuth 憑證健康實證；另以原始 `code` 字串為 `CONSUMED_OAUTH_CODES` 鍵，可翻轉 43 字元 HS256 Base64url 簽章尾端 2 個未使用位元變形出 4 個皆過 PyJWT 驗章的授權碼重放 4 次，且 `if redirect_uri:` 放行明確空字串 `""` 與空白 `client_id`（由第二輪 `/security-sentinel` 捕獲 `CONFIRMED` 並以正規 `tbj_jws:sha256(header.payload)` 鍵＋RFC 4648 §3.5 三段正規檢核根治）。
- **FP-202（核心元件縮排位移導致 `git diff` 誤判與無作用域 `npm overrides` 誤傷舊主版號依賴陷阱）**：套用元件外 `runAsyncTask` 造成 `1,334` 行純空白縮排右移（`19d1e6e` 全提交 `+3,461/-2,054` vs `git diff -w` `+2,127/-720`；提交前 13 支修改檔工作樹 `+2,378/-2,054` vs `-w` `+1,044/-720`），審查必用 `git diff -w` 區分純縮排位移；修復傳遞依賴 `semver@7.8.5` 告警時不可用無作用域全域 override（會誤升 `@babel`/`eslint` 之 `semver@6.3.1`），必採 `"semver@^7.0.0": "^7.8.6"` 並實測 `npm ls --all` 核對雙主版號。
- **FP-203（E2E 清理漏查 `preview_metadata.mapillary_thumb`、舊 Hash 網域 `400` 誤判、歸檔行號偏移與新測試複製主帳號 UUID 陷阱）**：刪除 E2E／`created_by='SYSTEM'` 範例行程時不可只查 `image_url`/`image_urls`——共享 Mapillary Cloudinary 街景圖存於 `itinerary_items.preview_metadata.mapillary_thumb`（刪列觸發 `webhook_cleanup_cloudinary` 剝除受保護資產並發送良性 `200 {"deleted":[]}`），且 `itineraries.user_id IS NULL` 使 `DELETE FROM users` 不會級聯刪除行程須顯式刪除；Cloud Run 舊 Hash 網域（`antigravity-backend-2oxbytyykq-uc.a.run.app`）進路由前遭 `TrustedHostMiddleware` 拒收之 `400 Invalid host header` 不可誤判為路由參數錯；資安報告歸檔必覆核修補後實檔行號（`main.py:3815-3818` 非 `3816-3819`）並逐字保留原始 PoC；新建公開測試嚴禁從舊 MCP 測試複製站主 `MAIN_USER_SHA256` UUID（因 `FORBIDDEN_PUBLIC_UUID_SHA256S` 尚未納入該雜湊會靜默逃檢）。

### 🎯 Next Steps
1. **本跨月超長聊天室（`2026-11-28` ～ `2026-12-25`，813 步）全部經驗、架構決策與剩餘待辦已 100% 固化至 `docs/journals/2026-12-24-daily-report.md`、`docs/journals/2026-12-25-daily-report.md`、`.agents/memory.md` 與領域知識庫**：待將本日報與 `.agents/` 記憶檔提交並推送至 `origin/main`（命中 `ci.yml` `paths-ignore`、`deploy-backend.yml` `paths` 與 `frontend/vercel.json` `ignoreCommand`，**零 CI／Cloud Run／Vercel 建置開銷**；僅 GitHub Default Setup CodeQL 會自動免費執行 3 項掃描）後，**此聊天室即可安心刪除，零經驗與待辦流失**。
2. **新對話建議優先順序（皆 \$0）**：
   - **短期維運整理（Track B2 + PR `#54`）**：`Dockerfile`／`.dockerignore` 清理 ＋ `edge-shield` JWT `iss`/`type` 對齊 ＋ 拆解排查 PR `#54`（與可選移除冗餘 `@serwist/next`）。
   - **3–7 天後觀測決策（Track A2 Phase 2）**：檢視 Cloud Run `chat_stream_summary` 實際 `cache_hit_ratio` 數據，決定是否對系統指令前綴進行分層快取優化。
   - **AI 功能補完（Track C1/C2/C3）**：接通聊天室世界時間 `executed_world_time`（5 處斷鏈）與 Open-Meteo 天氣上下文（7 處斷層），或注入免費 Tavily/Firecrawl Key 將聯網搜尋由 8s 壓至 2–4s。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-TRUE-OPAQUE-REALTIME-SIGNAL-01",
    "title": "True Opaque Realtime Signal 雙向白名單與未鑑權快取禁寫契約 (AD-316)",
    "content": "frontend/lib/hooks/useTripRealtime.ts 必於出站與入站雙向強制 ALLOWED_REALTIME_EVENTS 與 sanitizeOpaqueBroadcastPayload() 嚴格白名單：公開房間 realtime-trip-${tripId} 僅允許無 PII 門鈴（scope/dayIndex/dayNumber/day_number/type/action/orderedItemIds<=500/id/deleted_id），嚴禁 PNR、飯店碼、清單/筆記明文、封面 URL、標題或原始 author_id UUID 上線；必以 Object.prototype.hasOwnProperty 取值、封殺 __proto__/constructor/prototype 與控制字元、將 tripId/senderSessionId/timestamp 置於 ...safeData 後防信封覆蓋、入站拒收跨行程 tripId 與陣列。接收端嚴禁直寫未鑑權廣播資料至 SWR 快取或元件 state，一律改呼 mutate(..., undefined, { revalidate: true })（實證穿透 8s dedupingInterval），僅保留無 PII item:reorder 0ms 鏡像與 info-view detail.scope==='flight_hotel' 草稿保護提示。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-GEMINI-USAGE-TELEMETRY-PROTO3-AND-GUARD-01",
    "title": "Gemini usage_metadata 零 PII 隱式快取遙測、Proto3 零值歸一與串流描述符例外防禦契約 (AD-317)",
    "content": "backend/main.py 與 backend/services/model_manager.py 必於 chat_stream_summary 與 chat_sync_summary 雙路徑記錄非 PII 數值欄位（prompt_tokens、cached_tokens、output_tokens、cache_hit_ratio），嚴禁輸出至 HTTP JSON 回應，且嚴禁移除 CSPRNG <user_input_{salt}> 防提示注入邊界。遇 Gemini Proto3 省略 0 值使 cached_content_token_count=None 時必於 prompt_tokens > 0 歸一為 0 防平均快取率倖存者偏差；3 處重試/切模點同步原子歸零；串流迴圈讀取 getattr(chunk, 'usage_metadata', None) 必包裹 try/except Exception 防非 AttributeError 描述符例外腰斬有效串流。線上分析命中率必過濾 model_used=gemini-*（Gemma 無隱式快取）並留意 en 純 SEARCH 靜態前綴約 979 tokens 貼近 1,024-token 門檻。"
  },
  {
    "domain": "ios_ui",
    "type": "INVARIANT_RULE",
    "id": "INV-REACT-COMPILER-CORE-UNLOCK-AND-SYNC-FENCE-01",
    "title": "React Compiler 1.0 四大核心元件全解鎖、元件外 Async Helper 與 Render-Time 狀態同步圍欄契約 (AD-318)",
    "content": "前端元件嚴禁撰寫內聯 try/finally、try/catch value blocks、render 期 ref 讀寫與 useEffect(() => setMounted(true))，非同步錯誤與清理統一改用元件外純模組 frontend/lib/async-utils.ts（runAsyncTask/runAsyncResult，嚴禁對同步 JSON.parse 誤套 async wrapper），掛載偵測改用 useSyncExternalStore、props 同步改採 React 19 render-time prop sync（必守 4 條競態圍欄：A->B->A 切行程重置 dailyLocs、weatherLocationResolution 預設 Asia/Tokyo 不可壓過行程時區、Checklist 失敗回滾必保護中途旅伴更新、Tips 草稿期必以 latest*PropRef 防 SWR 覆寫剛提交項目），並由 react-compiler-core-components-sentinel.test.ts 永久鎖定 8 支核心元件維持 err=0。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-MCP-SLIDING-REFRESH-DB-REVOCATION-AND-CANONICAL-REPLAY-01",
    "title": "MCP OAuth 2.1 分離式 180 天滑動 mcp_refresh、DB credential_version 即時撤銷與正規 JWS 防重放／HPP 加固契約 (AD-319)",
    "content": "backend/routers/mcp.py 必嚴格分離 30 天 access_token（type='device_session'）與 180 天滑動輪替 refresh_token（type='mcp_refresh', 帶新 jti），且 deps.py allowlist 必 0 外網拒收 mcp_refresh 當 Bearer。授權碼換票與 refresh 必經 _fetch_user_credential_version_sync() 即時比對 users.credential_version（廢除硬編碼 ver: 1；不符或查無回 400 invalid_grant、DB 錯誤或 ENV=production 無客戶端 Fail-Closed 回 503），補 RFC 6749 §5.2 error/error_description + detail + Cache-Control: no-store / Pragma: no-cache，並將 __reset_mcp_oauth_caches_for_testing() 接入 conftest.py。CONSUMED_OAUTH_CODES 必以正規 tbj_jws:sha256(header.payload) 為鍵且前置於 OAUTH_CODES 檢查，全 3 段強制 RFC 4648 §3.5 正規未填充 Base64url 檢核與 math.isfinite(exp_ts)；拒收明確空字串 redirect_uri='' / 空白 client_id（保留省略 None 相容性）；前置 64KB/深度守衛＋表單與 JSON _reject_duplicate_json_keys 雙路徑防 HPP；_parse_basic_auth_client_id() 必採 getlist('authorization') 封殺多標頭、Basic\\t 與 >32KB Base64。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-SCOPED-NPM-OVERRIDES-AND-PYPI-FLOOR-GOVERNANCE-01",
    "title": "版本作用域 npm overrides、依賴風險實證收斂與 PyPI >= 下界升級治理契約 (AD-320)",
    "content": "修復傳遞依賴漏洞（如 Dependabot #130 semver@7.8.5）嚴禁無作用域全域 override 誤傷跨主版號工具（semver@6.3.1），必採版本作用域寫法（semver@^7.0.0: ^7.8.6）並以 5 步實證收斂（npm ls --all、npm audit --omit=dev==0、確認無 vendored 副本、確認 sw.js 0 引用、全棧建置與測試綠燈）。審查後端 requirements.txt（>= 下界）跨大版號 Dependabot PR（如 rapidfuzz >=4.0.1）必先查官方 Breaking Changes 與全倉呼叫點型別合規再合併；含刻意鎖版地圖套件衝突與 CI 紅燈之大型前端套件包（PR #54）嚴禁盲合。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-198",
    "title": "僅封 checklist/tip 漏抓 info:update 機票 PNR 與雙處 author_id 公開廣播外洩及靜態區塊測試耦合陷阱 (FP-198)",
    "content": "初版待辦僅列 checklist:update/tip:update，實碼複查才揭露 info-view.tsx 裸送整包 flight_info（PNR/座位/航廈）與 hotel_info、PolaroidCapsuleModal 與 itinerary-view capsule:unveil 雙雙裸送 author_id UUID、另有 3 元件送封面 URL/標題（全站 29 處廣播中 13 處須源頭清理）；另 daily-dashboard-cards.test.tsx 以 fs.readFileSync 切塊斷言 itinerary-view.tsx 先 await updateDayData 後 broadcastTripEvent，重構不得抽離該區塊。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-199",
    "title": "React Compiler 1.0 非 try/finally 複合 Bailout 與 Render-Time 狀態同步 4 連競態陷阱 (FP-199)",
    "content": "實測僅拆 try/finally 無法讓核心元件達 err=0，須同步消滅純 try/catch value blocks、render 期 ref 讀寫、PreserveManualMemo 與 useEffect prop-sync（且同步 JSON.parse 不可誤套 async wrapper）；另統計跳過率不可將 errEvents 診斷事件數當作函式數（全站 239 檔去重基線實為 60/295=20.3% 非 33.0%，19d1e6e 後 240 檔降至 56/295=19.0% / 88 errEvents）；改寫 render-time 同步時踩中 4 處競態（A->B->A 切行程卡死 dailyLocs、預設 Asia/Tokyo 與標題時區碰撞、Checklist 失敗回滾毒化 syncedItemsProp 吞旅伴更新、Tips 草稿期 SWR 抵達覆蓋剛提交項目），必以對抗單測逐一鎖死。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-200",
    "title": "Gemini Proto3 省略零值致快取率倖存者偏差與 getattr(chunk, 'usage_metadata') 未捕獲描述符例外陷阱 (FP-200)",
    "content": "Gemini SDK 快取為 0 時 Proto3 省略 cached_content_token_count 回 None，未於 prompt_tokens > 0 歸一為 0 會嚴重虛高平均快取率；Python getattr() 僅捕獲 AttributeError，頂層隔離 /security-sentinel 實證抓出異常 chunk descriptor 拋 RuntimeError 會擊穿 stream_chat_generator 腰斬有效 SSE 串流，必包裹 try/except Exception。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-201",
    "title": "MCP 共用 30 天 JWT 當 refresh_token 滿月必斷線、1 秒單測盲區與 HS256 尾 2 位元 4x 重放漏洞陷阱 (FP-201)",
    "content": "mcp.py 舊實作把同一把 30 天 device_session 兼作 refresh_token、寫死 ver: 1 且未輪替，單測領票 1 秒內換票測不出過期，致線上滿 30 天（12/24）對 Google OpenAuth 連炸 15 筆 45-byte 400（responseSize=473 減恆定 428B 標頭實證）；且 /api/mcp 之 initialize/notifications/initialized/tools/list 不驗 Bearer JWT 效期（過期票仍回 200，僅 tools/call 驗章並回 HTTP 200 JSON-RPC -32000），不可把握手 200 誤作 OAuth 憑證健康證明；另以原始 code 字串為 CONSUMED_OAUTH_CODES 鍵可翻轉 43 字元 HS256 Base64url 簽章尾端 2 個未使用位元變形出 4 個皆過 PyJWT 驗章的授權碼重放 4 次，且 if redirect_uri: 放行明確空字串 '' 與空白 client_id，必改正規 tbj_jws:sha256(header.payload) 鍵＋三段正規 Base64url 檢核。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-202",
    "title": "核心元件縮排位移導致 git diff 誤判與無作用域 npm overrides 誤傷舊主版號依賴陷阱 (FP-202)",
    "content": "套用元件外 runAsyncTask 造成 1,334 行純空白縮排右移（19d1e6e 全提交 +3,461/-2,054 vs git diff -w +2,127/-720；提交前 13 支修改檔工作樹 +2,378/-2,054 vs -w +1,044/-720），審查必用 git diff -w 區分純空白位移；修復傳遞依賴 semver@7.8.5 時嚴禁無作用域全域 override（會誤升 @babel/eslint 之 semver@6.3.1），必採 semver@^7.0.0: ^7.8.6 並實測 npm ls --all 驗證雙主版號。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-203",
    "title": "E2E 清理漏查 preview_metadata.mapillary_thumb、舊 Hash 網域 400 誤判、歸檔行號偏移與新測試複製主帳號 UUID 陷阱 (FP-203)",
    "content": "清理 E2E 或 created_by='SYSTEM' 範例行程時不可只查 image_url/image_urls：共享 Mapillary Cloudinary 街景圖藏於 itinerary_items.preview_metadata.mapillary_thumb（刪列觸發 webhook_cleanup_cloudinary 剝除受保護資產並發良性 200 {'deleted':[]}），且 itineraries.user_id IS NULL 使 DELETE FROM users 不會級聯刪除行程須顯式 DELETE；Cloud Run 舊 Hash 網域（antigravity-backend-2oxbytyykq-uc.a.run.app）進路由前遭 TrustedHostMiddleware 拒收之 400 Invalid host header 不可誤判為路由參數錯；資安報告歸檔必覆核修補後實檔行號並逐字保留原始 PoC；新建公開測試嚴禁從舊 MCP 測試複製站主 MAIN_USER_SHA256 明文 UUID（因 FORBIDDEN_PUBLIC_UUID_SHA256S 尚未納入該雜湊會靜默逃檢）。"
  }
]
```
