# 📅 Daily Report - 2026-12-07 (Part 1: Wave 4/4.1/5 路由與 `00264-wuk` 切換 `semantic_first` ／ Part 2: CI 對齊 Python 3.14、JWT $O(n)$ 深度守衛、5 筆 GitHub 告警歸零、`cover_image` Stored DOM XSS 與 `422` 安全異常處理)

> **時間範圍**:
> - **Part 1（上午）**: `2026-12-04 20:52 ~ 2026-12-07 10:11` (UTC+8, `c22bb96..4089194`, 3 commits + `65be104` 日報提交)
> - **Part 2（午間–下午）**: `2026-12-07 10:14 ~ 2026-12-07 14:34` (UTC+8, `65be104..e0ef2e6`, 7 commits, `13 files changed, +1,375/-34`)
> **納入 Commits (`c22bb96..4089194`, 共 3 筆程式碼 Commits)**:
> - `11c9416` (`2026-12-07 00:45:35`): `feat(ai-routing): ship wave 4-5 routing, fast-fail auth & telemetry`（`27 files, +11,394/-417`）
> - `034151e` (`2026-12-07 01:10:35`): `fix(ai-routing): close bare-hours spatial hijack, cross-turn anchor & Stage 3 fallback gaps`（`5 files, +273/-95`）
> - `4089194` (`2026-12-07 10:11`): `fix(auth): fast-fail non-JWT tokens and isolate pytest prod env`（`6 files, +456/-16`：5 追蹤檔 `+120/-16` + 新增測試檔 `336` 行 / `38` tests）
> - **Wave 4–5 增量 (`git diff c22bb96..034151e --shortstat`)**: **`27 files changed, 11,580 insertions(+), 425 deletions(-)`**
>
> **全棧 Quality Gate 與五雲線上實測結果**:
> - **GitHub Actions**:
>   - `11c9416`: `CI` `47674993713` ✅、`Deploy Backend` `47674993637` ✅、`CodeQL` `47674993185` ✅
>   - `034151e`: `CI` `47677509357` ✅、`Deploy Backend` `47677509411` ✅、`CodeQL` `47677509340` ✅
> - **自動化測試與資安台帳演進**:
>   - Backend Pytest: **`1,381` (`c22bb96`) ➔ `1,500` (`11c9416`) ➔ `1,501` (`034151e`) ➔ `1,539 passed, 5 skipped`（`4089194`，`PROD_DNS_HITS=0`、`SUPABASE_OR_CF_HITS=0`）**
>   - Frontend (`11c9416`): `tsc --noEmit` (`0`)、`eslint` (`0`)、`vitest run` **`143 檔 / 1,315 passed`**
>   - Security Ledger (`scripts/validate_security_ledger.py`): **`491` ➔ `497` ➔ `505 targets`**（`261 remediated, 53 verified/unresolved, 191 dismissed/safe`；`+10 REMEDIATED, +4 DISMISSED`，`EXIT 0`。註：`validate_security_ledger.py:46-51` 將 `VERIFIED_BY_POC (3)` 歸入 `DISMISSED_STATUSES`）
> - **純雲端異動與五雲稽核快照**:
>   - **Cloud Run (`antigravity-backend`, `us-central1`)**: **`00260-hsk` (`c22bb96`) ➔ `00261-94c` (`11c9416`) ➔ `00262-nsj` (`034151e`) ➔ *(00263 跳號未載於日誌)* ➔ `00264-wuk`**（純雲端環境變數切換：`2026-12-06T17:26:45Z` 建立、`17.57s` Ready、`17:28:09Z` 無停機切 100% 流量，新增 **`ROUTER_MODE=semantic_first`**，`18 → 19` env；[deploy-backend.yml](file:///d:/Project/tabiji/travel-pwa/.github/workflows/deploy-backend.yml#L34-L46) 無 `--set-env-vars`，後續 CI 自動保留）。
>   - **Vercel (`www.tabijiapp.com`)**: **`dpl_2SYoAjBeegSYkQ2gcFZghUwPdpjd`**（`034151e`, `READY`）。
>   - **Supabase (`oudnkmigfueuyvxqpqwn`)**: `cron.job` #1 `notify-countdown` 於 `12-06` 實測耗時 **`5,255ms`** `200 OK`（直接印證 Wave 2 將 `pg_net` 逾時自 `5s` 升至 `20s` 成功救場）；`public.push_subscriptions` 71 筆（主帳號 48 筆）。
>   - **Cloudinary (`dnpcnwrcu`)**: Admin API `/ping` `200`；Free 額度僅用 **`1.21 / 37.0` Credits（`3.27%`）**、`800` 筆資源、流量 `69.67 MB`、儲存 `621.92 MB`、轉換 `568`、請求 `2,798`。
>   - **48h / 24h 五雲稽核 (`12-06 19:53–19:56` & `12-07 01:51`)**:
>     - `tabidachi-search-proxy` 24h **`40/51`（`78.4%`）** `ddgStatus=202` CAPTCHA 空搜（Worker `errors=0` 表面正常，靠 `1482c0f` `console.warn` 揪出）；48h 29 筆串流中 **`18/29`** `citations_final=0`。
>     - 揪出本機 `pytest` 洩漏 **`36` 筆 Supabase `403 bad_jwt`** + **`33` 筆 CF Worker `401`**（已於 Part 1 工作區修復根除）。
>     - 觀測到 `335` 筆穿透 WAF 之 Vercel `403` 掃描流量。

---

## 1. 工程與檔案異動總覽

### 1.1 已提交變更 (`c22bb96..034151e`, 27 檔 `+11,580/-425`)
- **後端路由、分類與遙測**:
  - [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)、[backend/models/base.py](file:///d:/Project/tabiji/travel-pwa/backend/models/base.py)、[backend/services/intent_router.py](file:///d:/Project/tabiji/travel-pwa/backend/services/intent_router.py)、[backend/services/destination_taxonomy.py](file:///d:/Project/tabiji/travel-pwa/backend/services/destination_taxonomy.py)、[backend/services/model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py)：雙軌 `ROUTER_MODE`（`hybrid` / `semantic_first`）、`intent_hint` 契約、國碼與歧義國名隔離、`UNIFIED_INTENT_REWRITE`、無效 Key 快速失敗、雙重否定 Stage 3 門控、並行 `geo_task`（含斷線取消回收）、`DIAGNOSIS` `8192` tokens、3 模型 `/api/ai/test-key`（`3.0s/8.5s`）、單行無 PII JSON `chat_stream_summary`、Option A（`SPOOFED_USER_TAG_RE` 不分大小寫 $O(n)$、Stage 2a `low-conf/other` 錨定、截斷前清隱形字元），以及 `034151e` 線上熱修（先遮罩 `24-hour`/時長慣用語再排除裸 `hours`、跨輪代名詞 `geo_task` 錨定 Stage 3 結果、共用 `_resolve_anchored_fallback_query()`）。
  - [backend/services/poi_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/poi_service.py#L138-L145)：新增 **`OVERPASS_FAILURE_WINDOW_SEC = 600.0`**（單次瞬態失敗逾 `600s` 自動歸零之**失敗衰減視窗**；註：空間結果快取 TTL 維持 `NEARBY_POI_CACHE_TTL_SEC = 300.0`，熔斷冷卻維持 `OVERPASS_COOLDOWN_SEC = 120.0`，勘正 `11c9416` commit message 中 `600s TTL` 簡寫）。
- **前端 `intent_hint` 接線**:
  - [frontend/components/chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx)、[frontend/components/chat/ChatComposer.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/ChatComposer.tsx)、[frontend/lib/sse-parser.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/sse-parser.ts)。
- **雙面 Sentinel 測試與資安台帳**:
  - [test_wave4_ai_routing_simplification_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave4_ai_routing_simplification_sentinel.py)（`1,677` 行）、[test_wave5_live_telemetry_hardening_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave5_live_telemetry_hardening_sentinel.py)（`1,650 + 114` 行）、[wave4-intent-hint-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave4-intent-hint-sentinel.test.tsx)（`379` 行）。
  - 報告與台帳：[security_sentinel_report_2026-12-04_wave4_ai_routing.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-04_wave4_ai_routing.md)、[security_sentinel_report_2026-12-06_wave5.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-06_wave5.md)、[security-coverage-ledger.json](file:///d:/Project/tabiji/travel-pwa/docs/security/security-coverage-ledger.json)（`505 targets`）與 `docs/security/history/{candidates,patches}/`。

### 1.2 JWT 快篩與測試隔離修復 (`4089194`, 6 檔 `+456/-16`)
- **修改 5 支追蹤檔 (`+120/-16`)**:
  - [backend/utils/deps.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/deps.py)（`+31/-5`）：新增線性 `_COMPACT_JWS_RE`（RFC 7515 三段式無 padding base64url）、`_MAX_COMPACT_JWS_LENGTH = 16384`、`_LOCAL_JWT_ISSUERS = frozenset({"tabiji-core", "tabiji-oauth-code"})`、`alg=none`/缺 `alg`/不可解析 header 或 payload/`RecursionError` 皆在呼叫 Supabase Auth 前直接快篩回 `401`。
  - [backend/tests/conftest.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/conftest.py)（`+58`）：模組 import 前與 `autouse` fixture 雙層隔離 `SUPABASE_URL`、`SUPABASE_KEY`、`CF_WORKER_SEARCH_URL`、`CF_PROXY_SECRET`（含 `services.web_search_engine` / `backend.services.web_search_engine` 雙 import 模組變數與 `app.state.supabase` 清理）。
  - [backend/tests/test_sentinel_ai_stream_guardrail.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_sentinel_ai_stream_guardrail.py)（`+4/-4`）：修正 mock 目標為 `main` 避免漏打線上 CF Worker。
  - [backend/tests/test_cloudinary_sign_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_cloudinary_sign_sentinel.py)（`+15/-6`）、[backend/tests/test_search_poi_route_ux_tracks_a_to_d.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_search_poi_route_ux_tracks_a_to_d.py)（`+12/-1`）：對齊三段式外部 JWT 與隔離夾具。
- **新增 1 支未追蹤測試檔 (`336` 行 / `8` `def test_` / `38` collected tests)**:
  - [backend/tests/test_auth_jwt_fastfail_and_env_isolation.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_auth_jwt_fastfail_and_env_isolation.py)。
- **實測遙測**: 全量 Pytest **`1,539 passed, 5 skipped`**、**`PROD_DNS_HITS=0`**、**`SUPABASE_OR_CF_HITS=0`**（已提交於 **`4089194`**）。

### 1.3 同步固化之深度研究文件 (`docs/research/`)
- [2026-12-06-industry-routing-benchmark-and-gemini-decision-1.md](file:///d:/Project/tabiji/travel-pwa/docs/research/ai_intent/2026-12-06-industry-routing-benchmark-and-gemini-decision-1.md)：27 專案即時 Star／活躍度對標、`gemini-decision-1` 免費層配額（`200 RPM / 50K TPM / 10K RPD`）與隱私條款、源自 14 項對抗覆核之關鍵實證勘誤摘要與改進路線圖。
- [2026-12-07-zero-cost-search-api-pool-and-gas-rss-reality.md](file:///d:/Project/tabiji/travel-pwa/docs/research/cloud_backend/2026-12-07-zero-cost-search-api-pool-and-gas-rss-reality.md)：合規零元免卡搜尋 API 額度矩陣（含 9 項對抗複核勘誤）、Firecrawl v1 `2026-12-10 15:00 UTC` 關停警示、Gemini Grounding 7 處阻斷點與 GAS `UrlFetchApp` 六維度實證。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **Wave 4 / 4.1 / 5 + Option A 全鏈路落地並切換 `semantic_first`**：雙軌灰度上線後 40 題路由評測達 **`40/40 (100%)`**（對比 `hybrid` `82.5%`、`c22bb96` `80.0%`）；Cloud Run 無停機切換 `00264-wuk` 啟用 `ROUTER_MODE=semantic_first` 並保留舊正則作雙 AI 全掛救援。
- **Wave 5 線上熱修 (`034151e`)**：修復實機查詢 `"Ichiran ramen hours in Shinjuku"` 遭裸 `hours` 劫持觸發 `geo_task` 與純 `add_itinerary_item` 工具呼叫之回歸，並補齊跨輪代名詞（如「那附近有什麼拉麵推薦？」➔ `淺草寺`）錨定與共用 `_resolve_anchored_fallback_query()`。
- **根除本機 `pytest` 線上污染（`4089194`）**：以 RFC 7515 Compact JWS 快篩 + `conftest.py` 雙層環境隔離將本機測試對線上 Supabase Auth 與 CF Worker 的誤打降至 **0**（`36` 筆 `403 bad_jwt` + `33` 筆 `401` 歸零）。
- **完成兩輪高密度業界對標與零元搜尋研究**：在不做任何 CAPTCHA 繞過前提下，證實真實流量僅 `~15–30 搜/天（~450–900 搜/月）`，可以官方免卡月重置 API 池（`1,500–8,250 搜/月`）+ KV/獨立 D1 徹底根治 78.4% DDG 202 空搜，同時證偽 GAS 作為同步即時搜尋代理的可行性。

### 🏛️ Architecture Decisions
- **AD-279（雙軌 AI 意圖路由 `hybrid`/`semantic_first`、`intent_hint` 與 `destination_taxonomy` 拆表契約）**：拆表隔離 2 字母 ISO 國碼與歧義英文國名（`Turkey`/`China`/`Jordan`/`Georgia`），行程標題採結構規則且已知目的地優先 pass-through；`UNIFIED_INTENT_REWRITE` 合併 Stage 2b/3，Stage 2b 回復 `WORKHORSE_ROUTING`（per-model `1.2s` / 總預算 `3.5s`）；Stage 2a 注入單行 `<active_trip_context>`（`<=80` 字）與淨化 `<conversation_history>`（最多 4 輪、`<=500` 字；`SPOOFED_USER_TAG_RE` 不分大小寫 $O(n)$ 剝除防注入；`main.py:2012` 輕量路徑 2 輪）；`ROUTER_MODE=semantic_first`（程式預設 `hybrid`，線上 `00264-wuk` 啟用 `semantic_first`，40 題實測 `40/40` `100%` vs `hybrid` `82.5%` / `c22bb96` `80.0%`）保留舊正則（~65–82 行）作雙 AI 全掛救援（`allow_legacy_rules=True`）；前端快捷鈕傳 `intent_hint` 並於手動編輯自動清除（URL 優先於 `intent_hint`）。
- **AD-280（無效 Key 快速失敗、並行 `geo_task`、Overpass 失敗衰減與單行 JSON 摘要遙測契約）**：確認無效 API Key（400/401/403）即中止阻斷 8.1s 搜尋放大；`geo_task` 與網頁搜尋並行（含外層 `asyncio.Task.cancel()` 與斷線取消回收）、代名詞跨輪錨定 Stage 3 結果、純營業時間 `hours` 先遮罩 `24-hour`/時長慣用語再排除、截斷前先清隱形字元；Overpass 補單次失敗衰減視窗 **`OVERPASS_FAILURE_WINDOW_SEC=600.0`**（空間快取 TTL 維持 `300.0s`、熔斷冷卻維持 `120.0s`）；`SYSTEM_PROMPT` 移除已剝除伺服端工具矛盾指令；`DIAGNOSIS` 保留 `8192` tokens；`/api/ai/test-key` 3 模型探針（`3.5-flash-lite`/`3.1-flash-lite`/`3.6-flash`，單模型 `3.0s` / 總預算 `8.5s`）且 500 log 脫敏；每筆串流寫 1 行無 PII／無原文／無金鑰 JSON `chat_stream_summary`；`worker.js` 空回強制寫 `diag` `console.warn`。
- **AD-283（合規零元搜尋代理備援契約與 GAS 職責邊界）**：嚴禁任何 CAPTCHA 繞過或反爬偽裝；`tabidachi-search-proxy` 改採官方免卡月重置 API 備援池（Tavily `Authorization: Bearer` + Firecrawl **`/v2/search`** 讀 `data.data.web` + 選配 Exa / Linkup / LangSearch）搭配 Workers KV 或獨立 D1（`tabidachi-search-cache`，不耦合 `user_poi_pool`）與總預算守衛（`<4.5s` Cloud Run 門檻）；GAS 僅限官方內建 `Maps.*` 服務與低頻短鏈救援，**禁止**作為同步即時網頁／RSS 搜尋代理（僅離線背景定時排程預抓固定城市公告可嘗試，仍優先採用觀光局／鐵道官方公開 RSS）。

### 🔴 Technical Debt & Open Follow-Up Register（刪除聊天室前完整承接清冊）

#### A. 資安與本地殘留（最高優先）
- **DEBT-SEC-TEST-KEY-ROTATE-01（Action Required — 撤銷貼入測試金鑰）**：使用者於 `2026-12-06 14:01 +0800` 對話中貼入之 53 碼 Google AI `AQ` 前綴測試金鑰（`[REDACTED]`，SHA-256 前 8 碼 `85f72b2d`；原對話未拆分 8 step + 拆分 `17+36` 拼接 9 step；**不可**將本機 `frontend/.env.local` 舊開發 Key 的 `400 INVALID_ARGUMENT` 誤判為已撤銷）。務必親赴 Google AI Studio / Cloud Console 停用輪替（併同 `DEBT-SECURITY-KEY-ROTATION-01`）。Repo 追蹤檔實證零外洩。
- **DEBT-SEC-BRAIN-SUBAGENTS-01（Action Required — 刪除聊天室後確認 6 個子代理人目錄清理）**：上述測試金鑰 `[REDACTED]`（`85f72b2d`）同步殘留於主對話目錄 `cc64dc3c-166e-4e68-9299-eec54fdd0869` 以外之 **6 個獨立子代理人 Brain 目錄（共 26 檔）**，刪除主對話後務必確認以下目錄已一併清除：
  - `50bf9fa0-4a94-4406-94a0-72bcb4c393d3`、`93ea3207-cb93-45de-a4a8-bef355e11add`、`b633a982-ae8b-445a-84cc-4208c2add93a`、`b73cec5e-498a-417e-b87c-8214fa096e99`、`bf336c0e-63cc-4efd-b255-856c327e8101`、`fe223c8b-9da9-4153-9cd2-80b88830cb0b`（位於 `C:\Users\Ryan su\.gemini\antigravity\brain\`）。另主對話 `.system_generated/steps/1060/output.txt` 含 6 筆 GAS 部署 ID（`[REDACTED]`），會隨主對話目錄移除。

#### B. 時效性期限與線上驗收
- **`2026-12-10 15:00 UTC` — Firecrawl `v1` 關停回 HTTP `410`**：[worker.js:507-525](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L507-L525) 仍打 `/v1/search` 讀 `data.data` 且與 Tavily 同樣靜默吞錯（`L484-L487`、`L520-L523`；目前未設 Key 休眠；啟用前必升 `/v2/search` 讀 `data.data.web`，並修 `L470-L487` Tavily 改 `Authorization: Bearer` 及補總預算守衛）。
- **`2026-12-25 09:00 UTC+8` — 48 筆推播訂閱首次大派發**：北海道家族行程倒數推播抽查 `notify-countdown` 日誌，確認 48 筆舊訂閱正常自動汰除。
- **`2027-01-01` — Google CSE 關停**（資訊性，已淘汰排除）。
- **`00264-wuk` 首次有效金鑰 `outcome="ok"` 淺層煙霧測試（✅ `2026-12-07 10:06` 複查通過）**：Cloud Logging 實測於 `2026-12-07 02:00:59 ~ 02:02:07` (UTC+8) 連續完成 **5/5 筆**有效真 Key 對話（`954a468485a2` `SEARCH`/`fast_path_hint` `4,709ms`、`77946e34ae6b` `CHAT`/`gemini-decision-1` `1,598ms`、`3405ed39c273` `CHAT`/`gemini-decision-1` `1,509ms`、`a165004becbf` `CHAT`/`gemini-decision-1` `2,788ms`、`66db6204d25d` `SEARCH`/`gemini-decision-1` `5,621ms`），全數 `outcome="ok"` 且 `severity>=ERROR` 為 `0` 筆，同步驗證前端 `intent_hint` 快捷鈕。
- **78.4% (`40/51`) DDG 202 空搜方案待拍板**：Option A（Tavily Bearer + Firecrawl v2 + KV/獨立 D1，`~1,500` 搜/月）或 Option B（+ Exa / Linkup / LangSearch + 砍重複維基 + 保留 OSM `opening_hours`，`2,500–8,250` 搜/月）。

#### C. 孤兒雲端資源、外部筆記本與陳舊分支
- **Supabase 孤兒測試行程**：`c1ba0577-7897-4b1a-b1a5-f0e391701f63`（owner `00000000-0000-4000-8000-000000000099`，含 12 筆 `itinerary_items`，須人類明確同意後清理）。
- **NotebookLM 筆記本 ID**：`ff91f78d-55a7-4b56-b6b4-c1153de77a7a`（49 來源、`notes: []`）、`0db90fb8-b0b5-4f44-bcbd-f0f4fd38977d`（3 來源）。
- **陳舊 Git 分支**：本機 `pr-32`、`dependabot/npm_and_yarn/frontend/npm_and_yarn-04ea4eba1b`、`dependabot/npm_and_yarn/frontend/npm_and_yarn-3ac77625be`；遠端 `origin/dependabot/npm_and_yarn/frontend/npm_and_yarn-98399ed92c`、`origin/dependabot/pip/backend/ddgs-gte-9.16.1`。
- **Open Dependabot PR**：`#43`（`npm-dependencies` 3 項更新，須守 `maplibre-gl 6.9.0` / `tailwind-merge 3.7.0` 保護線）、`[RESOLVED in beef1a5]` `#44`（`dompurify 3.4.17→3.5.1`，已關閉 `#125`/`#126`）、`[RESOLVED in fc5508d]` `#45`（`minimatch 11.0.9→11.0.10`，已關閉 `#127`）。
- **未確認手動 Dashboard 設定**：
  - Vercel `Ignored Build Step`：`[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] && git cat-file -e "$VERCEL_GIT_PREVIOUS_SHA^{commit}" 2>/dev/null && git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- :/frontend`
  - UptimeRobot：停用直打 `.run.app/api/health/deep` 重複探針。

#### D. 程式碼與治理技術債清冊
- **`executed_world_time` 死寫入（Dead Write）**：[main.py:2003, 2144-2161](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L2144-L2161) 初始化與寫入後全檔 **0 處讀取**（自 `2b96441` 起遺失消費端），未注入提示詞亦未設 `skip_web_search`。
- **`search-cache.ts` 只寫不讀**：[frontend/lib/search-cache.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/search-cache.ts) `getSearchCache` 生產碼 0 處呼叫，[chat-widget.tsx:24, 1247](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx#L1247) 僅寫 `setSearchCache`。
- **丟棄已抓取之 OSM `opening_hours`（雙處）**：[poi_service.py:2181-2188](file:///d:/Project/tabiji/travel-pwa/backend/services/poi_service.py#L2181-L2188) 串流路徑濾掉 `L417` 已取回的 `opening_hours`/`website`/`address`/`phone`，且 [main.py:2454-2463](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L2454-L2463) `geo_prompt` 亦未輸出 `opening_hours`。
- **重複 `zh.wikipedia.org` 兜底**：[web_search_engine.py:444-450](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L444-L450) 與 [worker.js:709, 870](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L870) 重複查詢維基（最多白等 `2.8s`）。
- **`web_search_engine.py` 三項小債**：[L123](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L123) 硬編碼 `workers.dev` fallback、[L220](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L220) 序列 DNS SSRF 驗證、[L400](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L400) 快取鍵未摺疊空白與標點。
- **`_URL_DETECT_RE` 缺 `re.IGNORECASE`**：[main.py:148-151](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L148-L151)。
- **`worker.js` RSS 觀測與論壇尾詞剝除**：[worker.js:553-569](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L553-L569) 缺 `rssStatus`/`rssRawCount` 與剝除 `ptt`/`dcard`/`食べログ`/`reddit` 尾詞（搭配 [destination_taxonomy.py:674-706](file:///d:/Project/tabiji/travel-pwa/backend/services/destination_taxonomy.py#L674-L706) `global_query`）。
- **殘留個人熱點 CORS**：[main.py:424](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L424) `"http://172.20.10.4:3000"`。
- **`DEBT-PROD-DEBUG-STDOUT-01`（精確統計）**：後端生產原始碼（排除 `tests/`/`scripts/`）共 **`508` 處 `print()`**（全 `backend/*.py` `684` 處），曾於 `12-04` 3h 內產生 **`417` 筆 `severity=None`** Cloud Logging 行數。
- **歷史重複編號 `AD-261`**：`.agents/domains/backend_concurrency.md:30`（本輪注入前為 `:22`）與 `.agents/domains/map_webgl.md:8` 同時標註 `(AD-261)`（另更早期亦存 `AD-196`、`AD-151` 歷史重複，皆暫不追溯改號）。
- **其他延後項**：[test_stream_timeout_partial_preserve.py:42-60](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_stream_timeout_partial_preserve.py#L42-L60) 高負載 Windows 40ms 抖動；Wave 5F（非串流附圖 `/api/chat` [main.py:1067](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L1067) 預檢索、`complexity` 動態 `thinking_level`、`probabilities` 雙意圖與 Golden Eval）；Wave 3 Track 1（[trips.py:959-964](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py#L959-L964)）與 Track 2；335 筆穿透 WAF 掃描路徑、Origin Lockdown、CSP `Report-Only`、`anon` 11 表多餘授權與 58 筆 Supabase Performance Advisor WARN。

### 🛡️ Failed Paths
- **FP-151（兩字母 ISO 國碼 `re.IGNORECASE` 劫持英文常用詞與字典字母序退化陷阱）**：`COUNTRY_TO_ISO` 混入 2 字母碼導致 `my→Malaysia`、`is→Iceland`、`it→Italy`、`us→USA`、`id→Indonesia`、`de/au` 22/22 誤判；加字母序第三鍵又讓 `Greece` 壓過 `Turkey Trip & Greece`。
- **FP-153（Stage 3 強制條件架空 `needs_query_rewrite`、`3.1-lite` 25% 逾時與系統提示詞幽靈工具矛盾）**：`or bool(trip_context_hint) or len>=12` 令所有開行程用戶強制重跑改寫；Wave 4 將 Stage 2b 切 `QUERY_REWRITE_ROUTING`（`3.1-lite`）實網反現 `4/20` 逾時 + `1/20` `429`（**25% 異常**）；`SYSTEM_PROMPT` 要求呼叫已被後端剝除之 `search_web` 造成指令矛盾（另非串流附圖入口 `/api/chat` 尚未掛載預檢索，列 Wave 5F）。
- **FP-154（Cloudflare Worker `errors=0` 遮蔽 78.4% DDG HTTP 202 CAPTCHA 空搜 + RSS 論壇尾詞污染陷阱）**：DDG Lite 對機房 IP 回 `202` 被 Worker 吞為 `200 []`（`40/51` 空搜，觸發 `search_deadline=8.0s` 內最多 3 連搜拖至 `6.5–10.7s`，48h `18/29` `citations_final=0`），稽核必查 Worker `console.warn`；另 `destination_taxonomy.py:674-706` `global_query` 無條件附加 `reddit recommendations`，而 `worker.js:553-569` 原樣送 Google News RSS 隱式 `AND` 必回 0 筆。
- **FP-155（GAS `UrlFetchApp` 六重硬傷與 Java 24 `XmlService.parse()` 100K 上限 `JAXP00010003`）**：不可改 UA、冷啟動 2–6s + 強制 302（`doPost` 下一跳轉 `GET` 否則 `405`）、跨腳本共用 30 併發餓死 `geocode_with_gas`、無法讀自訂 Header／吐自訂 HTTP 狀態碼、Google News RSS `<link>` 2024/07 起加密 `CBMi...`、`XmlService.parse()` 受 Google Issue `#397385673` 硬鎖 `100,000` 字元必炸 `120–250KB` RSS；編輯器手動「執行」亦存在雙來源 IP 誤差。
- **FP-157（本機 `pytest` 洩漏線上 Supabase `403 bad_jwt`／CF Worker `401` 與測試金鑰拆分拼接外溢陷阱）**：`conftest.py` 未全域隔離 `backend/.env`、`deps.py` 未先驗 RFC 7515 三段式 Compact JWS 即打 Supabase Auth（`36` 筆 `403`）、`test_sentinel_ai_stream_guardrail.py` mock 錯 `services.web_search_engine`（應為 `main`）致打線上 proxy（`33` 筆 `401`）；本機 `uvicorn` 未設 `SUPABASE_URL=""` 誤寫孤兒行程 `c1ba0577`；另嚴禁在指令中拆分拼接真實測試金鑰或傳遞至子代理人，避免擴散至多個本地 Brain 目錄。

### 🎯 Next Steps
1. 已提交 `4089194`（6 檔）＋上午日報／記憶注入（`65be104`）＋ Part 2 全數 7 筆程式碼／依賴提交（`c977abb..e0ef2e6`）。
2. 親赴 Google 主控台撤銷測試金鑰 `[REDACTED]`（SHA-256 `85f72b2d`），並於刪除上午對話（`cc64dc3c`）後確認其 6 個子代理人 Brain 目錄皆已清理（本輪含 `tbj_rec_*` 快照之 `294e47c4`、`2d5bc185` 已於 `14:41` 實體刪除）。
3. 擇期拍板 `tabidachi-search-proxy` 零元免卡 API 備援池（Option A / B），並於啟用 Firecrawl 前完成 `/v2/search` 升級（`2026-12-10 15:00 UTC` 關停 `v1`）。
4. 使用 `AD-254` 固定測試池中既有含行程帳號（勿碰 `00003`）實機點擊「匯出 PDF」，驗證 Unsplash `crossOrigin="anonymous"` 在既有 `no-cors` 快取下是否穩定入檔。
5. 另案審查 Dependabot PR `#43`（`maplibre-gl 6.9.0 → 6.19.0` 搭配 `copy-maplibre-worker.mjs`）與讀取端 `getTripCoverUrl()` / `share/[shareCode]/page.tsx` `http(s)` 縱深防禦。

---

## 3. Part 2 增量紀要（`2026-12-07 10:14 ~ 14:34 UTC+8` | `65be104..e0ef2e6`）

> **納入 Commits（共 7 筆，`13 files changed, +1,375/-34`）**:
> - `c977abb` (`10:35:03`): `fix(test): avoid PEP 701 f-string backslash for Python 3.11 compat`（`+2/-2`）
> - `6c850eb` (`10:35:03`): `ci(backend): align pytest workflow Python version to 3.14`（`+1/-1`）
> - `8d933d7` (`10:49:20`): `fix(auth): enforce O(n) JWT JSON depth guard and canonical test sig`（`2 files, +118/-1`）
> - `beef1a5` (`11:41:45`): `chore(deps): bump dompurify from 3.4.17 to 3.5.1 in /frontend (#44)`（`2 files, +4/-4`）
> - `fc5508d` (`11:46:58`): `chore(deps): bump minimatch from 11.0.9 to 11.0.10 in /frontend (#45)`（`1 file, +6/-6`）
> - `2eb3061` (`13:42:05`): `fix(security): validate cover_image URLs and exclude backend tests`（`7 files, +1,082/-20`）
> - `e0ef2e6` (`14:20:11`): `fix(security): sanitize 422 validation errors and align cover_image host rules`（`6 files, +180/-18`）
>
> **終態 Quality Gate 與五雲實測（`@ e0ef2e6`）**:
> - **GitHub Actions**: `CI` `47762952113` ✅、`Deploy Backend to Cloud Run` `47762952081` ✅（**`antigravity-backend-00268-v8k`** 100% 流量）、`Push on main`（CodeQL）`47762951403` ✅、Vercel ✅（雙網域 `/sw.js` 皆為 `e0ef2e6`）。
> - **自動化測試演進**:
>   - Backend Pytest: `1,539` (`4089194`) ➔ `1,540` (`8d933d7`) ➔ `1,646` (`2eb3061`) ➔ **`1,670 passed, 5 skipped`（CI Python 3.14.10，`78.08s`）**
>   - Frontend Vitest: `1,315` (`11c9416`) ➔ `1,390` (`2eb3061`) ➔ **`144 檔 / 1,411 passed | 4 skipped`（`dompurify@3.5.1`）**；`tsc --noEmit` (`0`)、`eslint` (`0`)、`next build` (`0`)、`npm audit --omit=dev` (`0`)。
> - **GitHub 安全告警（即時 `gh api`）**: Code Scanning **`0` open**（`#175` `false positive`、`#176` `used in tests`）、Dependabot **`0` open**（`#125`/`#126`/`#127` 皆 `fixed`）、Secret Scanning **`0` open**。
> - **Security Ledger**: **`505 ➔ 510 targets`**（`266 remediated, 53 verified/unresolved, 191 dismissed/safe`，2 筆原 `SECURE` 升格 `REMEDIATED` + 新增 5 筆：`+3 REMEDIATED, +2 DISMISSED`，`EXIT 0`）。
> - **OCI 容器實體層 & Supabase 唯讀聚合**:
>   - Artifact Registry `00268-v8k`（`sha256:c342decfcd6be070d...`）：`entries=122`、`app/tests=0`、`env/git=0`、`has_custom_rve_handler=True`。
>   - `public.itineraries` 共 `176` 列：`null=59`、`empty=2`、`unsplash=111`、`cloudinary=4`、**`xss_char=0` / `over_2048=0` / `ctrl_char=0`**（零 PII 輸出）。

### 🟢 Part 2 Features & Fixes
- **修復 CI Python 3.11 收集失敗並對齊 CI 至 Python 3.14（`c977abb`, `6c850eb`）**：消除本機 `3.12.8` / CI `3.11.18` / Cloud Run `3.14-slim` 之三方漂移；全量 76 個直接／間接套件確認皆有 Python 3.14 Linux x86_64 binary wheel。
- **補齊跨版本 JWT JSON 深度守衛與 canonical base64url 測試簽章（`8d933d7`）**：切上 `Python 3.14.10` + `PyJWT 2.15.1` 後立刻揪出 2 個潛伏問題（5,000 層 `[` 不再觸發 `RecursionError`；手寫假簽章尾位元非零），於 [deps.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/deps.py#L64-L106) 加入 $O(n)$ `_json_nesting_exceeds()`（`_MAX_JWT_JSON_DEPTH = 32`）並保留既有 3 處 `except RecursionError:`。
- **5 筆 GitHub Open 告警實證歸零（`beef1a5`, `fc5508d`）**：以 SARIF `2330479671` 證實 `#175` 僅記錄布林 `api_key_present`、`#176` 為純測試 mock 斷言；合併 PR `#44`（`dompurify 3.4.17→3.5.1`）與 rebase 後之 PR `#45`（`minimatch 11.0.9→11.0.10`）；同步 `security-coverage-ledger.json`（`510 targets`）。
- **根治稽核順手揪出之 `cover_image` Stored DOM XSS 並排除 `tests/` 打包（`2eb3061`）**：前後端雙層強制 `http(s)://` + RFC 1123/IPv6 + `escapeHtml()`，同步修正 `createDayContainer()` `dayData.day` 轉義與 `CATEGORY_ICONS` `hasOwnProperty` 查表；`save_itinerary()` 驗證前移至 `verify_and_heal_itinerary_coords()` 之前；[backend/.dockerignore](file:///d:/Project/tabiji/travel-pwa/backend/.dockerignore) 新增 `tests/`。
- **線上 `@mcp:chrome` 實機修補 `422` 異常處理與前後端主機規則對齊（`e0ef2e6`）**：於 [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L353-L389) 註冊自訂 `RequestValidationError` handler 根除孤立 surrogate / `NaN` `500` 及 CORS 標頭剝除；前後端同步拒絕混淆 IPv4（整數／十六進位／八進位／簡寫／尾點）、非法數字或十六進位 TLD、隱形 IDNA2003 字元與前端主機 `%` 編碼。
  - **線上實彈遙測（`00268-v8k` + Vercel `e0ef2e6`）**：`422` 畸形 JSON `8/8`、惡意／混淆主機 `28/28` + 建立/存檔 `12/12` 全 `422`、良性對照 `15/15` 過驗證達 `403`（零 DB 寫入）；Chrome V8 直跑線上 chunk `sanitizePdfImageUrl` `47/47` 惡意拒絕、`11/11` 良性通過；lazy chunk `1s944vavv-sqj.js` 實為 `dompurify 3.5.1`；無痕 `isolatedContext` 0 console error / 0 自動建帳。

### 🏛️ Part 2 Architecture Decisions
- **AD-284（CI 與 Cloud Run Python 3.14 版本對齊、PEP-701 Token 掃描與 `PyJWT` Canonical 測試簽章契約）**：[ci.yml](file:///d:/Project/tabiji/travel-pwa/.github/workflows/ci.yml#L89) 鎖定 `'3.14'` 與 Cloud Run [Dockerfile](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile#L2) 一致；跨版本語法檢核不可單靠 Python 3.12+ `ast.parse(feature_version=(3,11))`，必輔以 `tokenize` (`FSTRING_START`/`FSTRING_END`) 與原始位元組切片；測試合成 JWT 簽章一律使用 `base64.urlsafe_b64encode(...).rstrip(b"=")` 滿足 `PyJWT >= 2.15.1`（`GHSA-hxm8-2xgr-2p9m`）；[backend/.dockerignore](file:///d:/Project/tabiji/travel-pwa/backend/.dockerignore) 必排除 `tests/` 並以 OCI 映像層實證。
- **AD-285（跨 Python 版本確定性 $O(n)$ JWT JSON 巢狀深度守衛契約）**：[deps.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/deps.py#L64-L106) 於 `jwt.decode` 前以單次線性 UTF-8 安全位元組掃描 `_json_nesting_exceeds()`（`_MAX_JWT_JSON_DEPTH = 32`，追蹤 `0x22` 引號與 `0x5C` 跳脫）短路拒收深層巢狀 header/payload（回 `401`），取代對直譯器 C-stack `RecursionError` 之單點依賴（並保留 3 處 `except RecursionError:` 作縱深防禦）。
- **AD-286（`cover_image` 前後端同構 URL 驗證、PDF DOM 轉義與 RFC-8259 安全 `422` 異常處理契約）**：`validate_cover_image_url()`（後端）與 `sanitizePdfImageUrl()`（前端）共享嚴格契約：掃描前 $O(1)$ 原始長度 `<=2048`、僅修剪 ASCII 空白 (`0x20`)、禁控制字元／孤立 surrogate／BOM／Unicode 空白／`\"'<>\\`／`@`／主機 `%`／IDNA2003 隱形字元（`\u00ad`/`\u200b`-`\u200d`）、僅 `http(s)://`、正規埠 `1..65535`、至多 1 個 ASCII 尾點（禁 `..` 與全形句點）、禁 IPv6 zone ID 與混淆 IPv4／純數字或十六進位 TLD；`pdf-generator.ts` `innerHTML` 全插值必經 `escapeHtml()` 且 `CATEGORY_ICONS` 走 `hasOwnProperty`；[main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L353-L389) 自訂 `RequestValidationError` handler 淨化孤立 surrogate、非 UTF-8 `bytes` 與非有限浮點數，杜絕驗證失敗升格為剝除 CORS 之 `500`。

### 🔴 Part 2 新增待辦與刪對話前清理清冊
- **DEBT-SEC-BRAIN-SUBAGENTS-02（✅ 已於 `2026-12-07 14:41` 刪除 2 個含快照目錄）**：主對話 `8e25e1af-1426-4aa4-9112-a8be049bcad6` 與 Git repo **0 筆**機密外洩；`@mcp:chrome` 子代理人造訪測試帳號「個人」分頁快照留下 49 碼 `tbj_rec_*` 之 **2 個**孫層 Brain 目錄已實體移除：`294e47c4-3aac-4dea-89c1-60e0534cc78a`（108 檔 / 5 處）、`2d5bc185-78f9-443e-a13e-9cd114aaa208`（117 檔 / 10 處）。其餘 8 個無真實機密子目錄：`dfbc5332`、`f2df75f1`、`d1c57344`、`6540ab77`、`d794dc9b`、`d5c1983e`、`a995e359`、`e61bdd0c`。
- **Unsplash `crossOrigin="anonymous"` 首載快取異常觀察**：Chrome 首次以 `crossOrigin="anonymous"` 載入預設東京 Unsplash URL 回 `net::ERR_FAILED`，`fetch(..., { mode: 'cors' })` 後即轉 `200` 並正常輸出 canvas（待以含行程之固定測試帳號實測下載 PDF 確認）。
- **讀取端 `cover_image` 縱深防禦（低優先，176 列現有 DB 已全乾淨）**：[destination-covers.ts:71-85](file:///d:/Project/tabiji/travel-pwa/frontend/lib/destination-covers.ts#L71-L85)、[share/[shareCode]/page.tsx:42](file:///d:/Project/tabiji/travel-pwa/frontend/app/share/%5BshareCode%5D/page.tsx#L42)、[TripSettingsView.tsx:152](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripSettingsView.tsx#L152)、[trips.py:815,1069](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py#L815)。
- **其他低優先衛生項**：[Dockerfile.prod:4](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile.prod#L4)（仍 `python:3.13-slim`）；3 處 `asyncio.get_event_loop().time()`（[main.py:1792](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L1792)、[test_poi_lifespan.py:73-75](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_poi_lifespan.py#L73-L75)，皆位於 `async def` 內不報錯）；`.dockerignore` 可再補 `.pytest_cache/`、`pytest.ini`、`scratch/`、`*.log`；`npm audit` 1 筆 dev-only `ws` 告警（`--omit=dev` 為 `0`）；首頁 2 筆未使用 splash `<link rel="preload">` warning 與 PWA 安裝橫幅關閉鈕缺 `aria-label`；[geocode_service.py:434](file:///d:/Project/tabiji/travel-pwa/backend/services/geocode_service.py#L434) 與 [main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) 未脫敏 `print()`；2 筆已知無害跨語言底層差異（精確 2048 字含 emoji 時 JS UTF-16 計 `2049` 較嚴格拒收；混合 LTR+RTL 主機由 Python IDNA2003 Bidi 先擋下）。

### 🛡️ Part 2 Failed Paths
- **FP-159（Python 3.11 vs 3.12+ 漂移、PEP-701 `ast.parse` 盲區、`3.14` 遞迴放寬與 `PyJWT 2.15.1` canonical 簽章陷阱）**：本機 `3.12.8`/`PyJWT 2.13.0` 全過卻在 CI `3.11` 觸發 PEP 701 `SyntaxError`（`ast.parse(feature_version=(3,11))` 漏檢）；升至 `3.14.10`/`PyJWT 2.15.1` 後立刻暴露 5,000 層 JSON 不拋 `RecursionError` 與非 canonical 假簽章 `Invalid crypto padding`。
- **FP-160（FastAPI 預設 `RequestValidationError` 遇孤立 surrogate / `NaN` 炸 `500` 剝除 CORS + 弱化測試斷言陷阱）**：Python `json.loads` 允許 `\ud800`/`NaN`，預設 handler 回吐 `err["input"]` 致 Starlette `JSONResponse` 拋 `UnicodeEncodeError`/`ValueError` 逃逸 `CORSMiddleware`；嚴禁測試以 `raise_server_exceptions=False` + `status_code >= 400` 掩蓋 `500`。
- **FP-161（台帳誤標 `SECURE` 掩蓋 Stored DOM XSS 與 WHATWG `new URL()` vs Python `urlparse` 規格分裂陷阱）**：複核不可達 `dompurify` 告警時發現 `pdf-generator.ts:163` `coverImage` 全鏈路 0 驗證直拼 `innerHTML`（台帳先前 2 筆誤標 `SECURE`）；且前後端 URL parser 在 IPv6 zone ID、貪婪尾點、`:0`/前導零埠、混淆 IPv4、`%2e` 解碼、IDNA2003 隱形字元與 `.trim()` 存在多重分裂，必做雙端差異化 fuzzing。
- **FP-162（`@mcp:chrome` 個人分頁快照殘留 `tbj_rec_*` 至子代理人日誌與 Unsplash `crossOrigin` 首載異常觀察）**：實機快照「個人」分頁會把 `tbj_rec_*` 寫入孫層 Brain 日誌，結束應切回行程首頁並追蹤清理子目錄；另預設 Unsplash 封面首次 `crossOrigin="anonymous"` 曾遇 `net::ERR_FAILED`，需留意與 `no-cors` SW 快取鍵互動。

---

## 🧬 Machine-Executable Invariant Rules

```json
[
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-AI-ROUTING-DUAL-TRACK-TAXONOMY-01",
    "title": "雙軌 AI 意圖路由 (hybrid / semantic_first)、intent_hint 與 destination_taxonomy 拆表契約 (AD-279)",
    "content": "destination_taxonomy.py 必須拆表隔離 2 字母 ISO 國碼與歧義英文國名（Turkey/China/Jordan/Georgia），行程標題採結構規則且已知目的地優先 pass-through。UNIFIED_INTENT_REWRITE 合併 Stage 2b 與 Stage 3，Stage 2b 回復 WORKHORSE_ROUTING（單模型 1.2s / 總預算 3.5s）。Stage 2a 注入單行 <active_trip_context>（<=80 字）與淨化 <conversation_history>（最多 4 輪、<=500 字；SPOOFED_USER_TAG_RE 不分大小寫 O(n) 剝除防注入；main.py:2012 輕量路徑 2 輪）。以 ROUTER_MODE=hybrid|semantic_first 雙軌灰度（程式預設 hybrid，線上 00264-wuk 啟用 semantic_first，40 題實測 40/40 100% vs hybrid 82.5% / c22bb96 80.0%），嚴禁刪除舊正則（約 65-82 行），須保留作雙 AI 全掛救援（allow_legacy_rules=True）。前端快捷鈕傳遞 intent_hint 並於手動編輯自動清除（URL 優先於 intent_hint）。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-AI-FASTFAIL-PARALLEL-GEO-TELEMETRY-01",
    "title": "無效 Key 快速失敗、並行 geo_task、Overpass 失敗衰減與單行 JSON 摘要遙測契約 (AD-280)",
    "content": "確認無效 Gemini API Key（400/401/403）即刻中止串流，阻斷 8.1s 搜尋放大。geo_task 與網頁搜尋並行執行（含外層 asyncio.Task.cancel() 與斷線取消回收），跨輪代名詞錨定 Stage 3 解析結果，排除純營業時間裸 hours 前必先遮罩 24-hour 與時長慣用語，並於 [:1000] 截斷前清除隱形字元。poi_service.py Overpass 單次失敗衰減視窗為 OVERPASS_FAILURE_WINDOW_SEC=600.0（空間快取 TTL 維持 300.0s、熔斷冷卻維持 120.0s）。SYSTEM_PROMPT 不可要求模型呼叫已被後端剝除之伺服端工具；DIAGNOSIS 保留 max_output_tokens=8192；/api/ai/test-key 採 3 模型探針（3.5-flash-lite/3.1-flash-lite/3.6-flash，單模型 3.0s / 總預算 8.5s）且 500 log 脫敏；每筆串流寫 1 行無 PII、無原文、無金鑰 JSON chat_stream_summary；worker.js 空回強制寫 diag console.warn。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-COMPLIANT-SEARCH-POOL-GAS-BOUNDARY-01",
    "title": "合規零元搜尋代理備援契約與 GAS 職責邊界 (AD-283)",
    "content": "嚴禁任何 CAPTCHA 繞過、破解或反爬偽裝。tabidachi-search-proxy 改採官方免卡月重置 API 備援池（Tavily 改用 Authorization: Bearer、Firecrawl 升 /v2/search 讀 data.data.web、選配 Exa/Linkup/LangSearch），搭配 Workers KV 或獨立 D1（tabidachi-search-cache，嚴禁與 user_poi_pool 耦合）及總時間預算守衛（嚴格壓於 Cloud Run 4.5s 門檻內，且對 402/429 寫入冷卻跳過）。Google Apps Script (GAS) 僅限官方內建 Maps.* 服務與低頻短鏈救援，禁止作為同步即時網頁或 RSS 搜尋代理（僅離線背景定時排程預抓固定城市公告可嘗試，且優先採用觀光局或鐵道官方公開 RSS）。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-151",
    "title": "兩字母 ISO 國碼 re.IGNORECASE 劫持英文常用詞與字典字母序退化陷阱 (FP-151)",
    "content": "COUNTRY_TO_ISO 混入 2 字母 ISO 國碼並以 re.IGNORECASE 比對時，會將英文常用詞全面劫持（my->Malaysia、is->Iceland、it->Italy、us->USA、id->Indonesia、de/au 22/22 誤判）；若另加字典字母序第三排序鍵，又會令 Greece 壓過 'Turkey Trip & Greece'。2 字母國碼與歧義英文國名（Turkey/China/Jordan/Georgia）必須獨立拆表隔離。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-153",
    "title": "Stage 3 強制條件架空 needs_query_rewrite、3.1-lite 25% 逾時與系統提示詞幽靈工具矛盾陷阱 (FP-153)",
    "content": "needs_lite_rewrite 條件若含 'or bool(trip_context_hint) or len>=12'，會使所有開行程用戶 100% 強制重跑 Stage 3 改寫而架空 Stage 2a 決策；Stage 2b 切往 QUERY_REWRITE_ROUTING (gemini-3.1-flash-lite) 實網反現 4/20 逾時 + 1/20 429（25% 異常），須維持 WORKHORSE_ROUTING；SYSTEM_PROMPT 若仍要求呼叫已被後端剝除的 search_web 會引發指令矛盾（另非串流附圖入口 /api/chat 尚未掛載預檢索，列 Wave 5F）。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-154",
    "title": "Cloudflare Worker errors=0 遮蔽 78.4% DDG HTTP 202 CAPTCHA 空搜與 RSS 論壇尾詞污染陷阱 (FP-154)",
    "content": "DuckDuckGo Lite 對雲端機房 IP 回傳 HTTP 202 被 Worker 吞為 HTTP 200 []（24h 40/51 = 78.4% 空搜，觸發 search_deadline=8.0s 內最多 3 連搜拖慢至 6.5-10.7s，48h 18/29 串流 citations_final=0），故稽核必查 Worker console.warn 而非僅看 errors=0。另 destination_taxonomy.py:674-706 global_query 無條件附加 'reddit recommendations'，worker.js:553-569 原樣送往 Google News RSS 隱式 AND 查詢必回 0 筆。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-155",
    "title": "GAS UrlFetchApp 六重硬傷與 Java 24 XmlService.parse() 100K 上限 (JAXP00010003) 陷阱 (FP-155)",
    "content": "GAS UrlFetchApp 存在六重硬傷：(1) 不可修改機器人 User-Agent；(2) 冷啟動 2-6s 加強制 302 跳轉（doPost 下一跳必轉 GET 否則 405）；(3) 跨腳本共用每帳號 30 併發上限，會餓死 geocode_with_gas；(4) Web App 無法讀自訂 Header（x-tabidachi-key 失效）亦無法吐自訂 HTTP 狀態碼；(5) Google News RSS <link> 自 2024/07 起加密為不透明 CBMi token；(6) Java 24+ 觸發 JAXP00010003（Issue #397385673）硬鎖 XmlService.parse() 100,000 字元上限，120-250KB RSS 必炸。另編輯器手動執行具雙來源 IP 誤差，驗證背景排程須用時間觸發器或已部署 Web App。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-157",
    "title": "本機 pytest 洩漏線上 Supabase 403 bad_jwt／CF Worker 401 與測試金鑰拆分拼接外溢陷阱 (FP-157)",
    "content": "conftest.py 未全域隔離 backend/.env、deps.py get_verified_user 未先驗 RFC 7515 三段式 Compact JWS 即打 Supabase Auth（洩漏 36 筆 403 bad_jwt）、test_sentinel_ai_stream_guardrail.py mock 錯 services.web_search_engine（應為 main）致打線上 proxy（洩漏 33 筆 401）；本機 uvicorn 未設 SUPABASE_URL='' 誤寫孤兒行程 c1ba0577。另嚴禁在指令中拆分拼接真實測試金鑰或傳遞至子代理人，避免擴散殘留至多個獨立 Brain 目錄。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-CI-PYTHON-PROD-PARITY-01",
    "title": "CI 與 Cloud Run Python 3.14 版本對齊、PEP-701 Token 掃描與 PyJWT Canonical 測試簽章契約 (AD-284)",
    "content": ".github/workflows/ci.yml 後端 python-version 必須與 Cloud Run backend/Dockerfile (python:3.14-slim) 維持相同主版本 ('3.14')，避免同時產生低版本語法假陽性與高版本執行期/套件假陰性。跨 Python 版本 f-string 語法檢查不可單靠 Python 3.12+ ast.parse(..., feature_version=(3, 11))（不攔截 tokenizer 層 PEP 701 反斜線），必輔以 tokenize (FSTRING_START/FSTRING_END) 與原始位元組切片。測試合成 JWT 簽章一律以 base64.urlsafe_b64encode(...).rstrip(b'=').decode('ascii') 產生 RFC 4648 §3.5 canonical base64url（PyJWT >= 2.15.1 / GHSA-hxm8-2xgr-2p9m 強制檢查）。backend/.dockerignore 必排除 tests/，並以 OCI 映像實體層確認 app/tests=0。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-JWT-ON-JSON-DEPTH-GUARD-01",
    "title": "跨 Python 版本確定性 O(n) JWT JSON 巢狀深度守衛契約 (AD-285)",
    "content": "backend/utils/deps.py get_verified_user() 不得僅依賴 except RecursionError 攔截深層巢狀 JSON JWT（Python 3.14 Linux 放寬 C-stack 遞迴限制，可無異常解析 5,000 層陣列並穿透至 supabase.auth.get_user()）。必於 jwt.decode 之前以單次線性 O(n) UTF-8 安全位元組掃描器 _json_nesting_exceeds()（_MAX_JWT_JSON_DEPTH = 32，嚴格追蹤 0x22 字串引號與 0x5C 跳脫）短路拒收超深 header/payload 回 401，並保留既有 3 處 except RecursionError 作為縱深防禦。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-COVER-IMAGE-CROSS-STACK-URL-AND-SAFE-422-01",
    "title": "cover_image 前後端同構 URL 驗證、PDF DOM 轉義與 RFC-8259 安全 422 異常處理契約 (AD-286)",
    "content": "寫入 DB 且可能進入 DOM innerHTML 之外部圖片 URL（如 itineraries.cover_image）必採前後端同構守衛（models/base.py validate_cover_image_url + routers/trips.py _resolve_validated_cover_image 前置於地理編碼 I/O + frontend/lib/pdf-generator.ts sanitizePdfImageUrl）：掃描前 O(1) 檢查原始長度 <=2048、僅修剪 ASCII 空白 (0x20)、拒收控制字元/C1/孤立 UTF-16 surrogate/BOM (\\ufeff)/Unicode 空白/內部空白/引號角括號反斜線/userinfo @/主機 % 編碼/IDNA2003 隱形字元 (\\u00ad,\\u200b-\\u200d)、僅允 http(s)://、正規埠 1..65535（禁 :0/空埠/前導零）、至多 1 個 ASCII 尾點（禁多重尾點與全形句點）、禁 IPv6 zone ID (%) 與 IP 尾點、禁純數字或十六進位 DNS 尾標籤與混淆 IPv4（整數/十六進位/八進位/簡寫）。pdf-generator.ts 所有 innerHTML 插值必經 escapeHtml()（含 safeCoverImage 與 dayData.day），查表必用 Object.prototype.hasOwnProperty.call。backend/main.py 必註冊自訂 RequestValidationError handler（_sanitize_validation_value 深度上限 32，替換孤立 surrogate 與非 UTF-8 bytes、轉字串 NaN/Infinity），確保一律回傳合法 UTF-8 HTTP 422 且保留 CORS 與安全標頭。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-159",
    "title": "Python 3.11 vs 3.12+ 漂移、PEP-701 ast.parse 盲區、3.14 遞迴放寬與 PyJWT 2.15.1 canonical 簽章陷阱 (FP-159)",
    "content": "本機 Python 3.12.8 / PyJWT 2.13.0 全綠，但 commit 4089194 在 f-string 表達式內使用 b'{\\\"a\\\":' 致 CI Python 3.11.18 收集期炸 SyntaxError，且 Python 3.12 ast.parse(..., feature_version=(3, 11)) 不攔截該 tokenizer 規則。將 CI 對齊 Python 3.14.10 / PyJWT 2.15.1 後立即暴露兩項線上漂移：5,000 層 '[' JSON 在 3.14 Linux 不再拋 RecursionError 而穿透至 Supabase Auth；手寫假簽章 'synthetic_rsa_signature_segment'（len=31）因尾位元非零遭 PyJWT 2.15.1 拒收 DecodeError: Invalid crypto padding。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-160",
    "title": "FastAPI 預設 RequestValidationError 遇孤立 surrogate / NaN 炸 500 剝除 CORS 與弱化測試斷言陷阱 (FP-160)",
    "content": "FastAPI 預設以 Python json.loads 解碼請求（接受孤立 UTF-16 surrogate \\ud800 與 NaN/Infinity），預設 RequestValidationError handler 將原始 err['input'] 交給 Starlette JSONResponse (ensure_ascii=False, allow_nan=False) 導致 UnicodeEncodeError/ValueError，逃逸出 CORSMiddleware 與安全標頭中介層直達 ServerErrorMiddleware 回 HTTP 500 且無 Access-Control-Allow-Origin。測試端嚴禁使用 TestClient(raise_server_exceptions=False) 搭配 assert status_code >= 400 弱化斷言掩蓋 500。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-161",
    "title": "台帳誤標 SECURE 掩蓋 Stored DOM XSS 與 WHATWG new URL() vs Python urlparse 規格分裂陷阱 (FP-161)",
    "content": "複核 Dependabot dompurify 不可達告警時順查 pdf-generator.ts:163，揭露 TripList.tsx:pdf_and_batch_selection 與 base.py:cover_contracts 雖於台帳標記 SECURE，實際 cover_image 全鏈路 0 驗證直拼 innerHTML 構成 Stored DOM XSS（可竊取 localStorage 永久引繼碼）。同時 WHATWG new URL() 與 Python urlparse/ipaddress/idna 存在 IPv6 zone ID、貪婪尾點剝除、:0/前導零埠、混淆 IPv4、主機 %2e 解碼、IDNA2003 吞 \\u200d 與 .trim() 剝 Unicode 空白/BOM 等分裂，跨棧 URL 守衛必做雙端差異化 fuzzing。"
  },
  {
    "domain": "offline_pwa",
    "type": "FAILED_PATH",
    "id": "FP-162",
    "title": "Chrome 個人分頁快照殘留 tbj_rec_* 至子代理人日誌與 Unsplash crossOrigin 首載快取異常觀察 (FP-162)",
    "content": "@mcp:chrome 實測若切至已登入固定測試帳號「個人」分頁並執行快照，會將 49 碼 tbj_rec_* 明文寫入孫層子代理人 Brain 目錄（如 294e47c4、2d5bc185），完測必切回行程首頁並於刪對話時複查清理整個子樹。另 Chrome 首次以 crossOrigin='anonymous' 載入預設東京 Unsplash 封面曾遇 net::ERR_FAILED，經 fetch(..., { mode: 'cors' }) 後即轉 200 並無污染輸出 canvas（疑與瀏覽器既有 no-cors 快取或 SW 互動有關），含真實行程匯出 PDF 時須確認封面圖穩定入檔。"
  }
]
```
