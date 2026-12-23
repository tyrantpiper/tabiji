# 📅 Daily Report - 2026-12-24（全球國定假日意識 4 切片全棧上線、Cloudflare Workers Static Assets 零冷啟動分發、30 檔 Security Sentinel 審核與八大廠架構校準資產固化）

> **時間範圍**: `2026-12-23 12:38 ~ 2026-12-24 01:30`（UTC+8，接續 [2026-12-23-daily-report.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-23-daily-report.md) 提交 `f147cb8` 之後，並完整收斂本跨月對話自 `2026-11-28` 起之 AI 工具盤點、世界時間／Open-Meteo 診斷、八大廠基準對標、全球國定假日規格實作與兩波五雲正式發布）
> **Git 確定性增量 (`f147cb8..a3dab62`, 6 Commits)**:
> - `9fad5cf`: `fix(ai): align final_first_chunk_ms atomically on stream fallback`
> - `1266f88`: `docs(journal,memory): backfill 2026-12-23 daily report and solidify tiered invariants`
> - `f541dfc`: `fix(deps): bump vite override to 7.3.8 to resolve GHSA-p4f5-76q4-ffq7`
> - `2b0bd90`: `docs(governance): add bilingual community standards and CI ignore rules`
> - `a209dd1` (**Wave 1**): `feat(holidays): add holiday engine, AI context, and CF static worker`（17 files, `+4,507 / -68`）
> - `a3dab62` (**Wave 2**): `feat(holidays): add offline store, country resolver, and 4 UI views`（17 files, `+2,525 / -22`）
> - **今日主體功能 Diff 統計 (`2b0bd90..a3dab62`)**: `34 files changed, +7,032 insertions / -90 deletions`（30 支功能／測試檔 ＋ 4 支 `docs/security/` 審計與神經報告檔；零 Supabase DDL/RLS 變更）
> **全棧 Quality Gate、資安台帳與五雲實機驗收結果 (`2026-12-24`)**:
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`630 targets`** 數學守恆（`308 remediated, 53 verified/unresolved, 269 dismissed/safe`, `exit 0`）✅
> - **Security Sentinel (`30 files / 39 targets`)**: 22 目標完成獨立 `agy.exe --sandbox` 實審（累計攔截並修補 4 項 `CONFIRMED` 缺陷：`holiday_service.py` 迴圈封頂／`day_num` `OverflowError` 與 `_parse_valid_coord` 310 位整數 `OverflowError`、`main.py` 系統分隔符與畸形 Payload、`holidayStore.ts` L2 IDB 命中洩漏 Singleflight）；剩餘 17 目標因 `agy.exe` CLI 點數耗盡改採逐行人工＋自動化掃描完成並再修補 3 項邊界缺陷（快取換行程 1 幀 `dailyLocs` 殘影、空 `{}` 遮蔽 `trip.daily_locations`、IDB 損毀陣列元素），報告歸檔於 [security_sentinel_report_2026-12-24_public_holidays.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-24_public_holidays.md) ✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **`10/10` 核心不變量綠燈**（`0 Sequelae`, `exit 0`）✅
> - **Backend Gates**: `pytest -q` **`1,865 passed, 5 skipped, 0 failed`**（相較 `2b0bd90` 新增 `+66` 項測試）✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings)、`npx vitest run` **`157/157 files / 1,542 passed, 4 skipped`**、`npx next build` 成功、React Compiler 1.0 零新增 Bailout（`CalendarRangeSheet`、`TripMasterOverview`、`ItineraryHeader`、`useTripHolidays` 皆 `ok=1, skip=0, err=0`）✅
> - **五雲正式環境實測 (`a209dd1` + `a3dab62`)**:
>   - **Google Cloud Run (`Deploy Backend to Cloud Run #51387891984`, `2m1s` 綠燈)**: `GET .../api/travel-data/holidays/2026/TW.json` 回 `22` 筆（含 `2026-02-15 小年夜` 與台灣新修法五天假）；`2026/GB-NIR.json` 回 `12` 筆 `subdiv: NIR`。
>   - **Cloudflare Workers Static Assets (`Deploy Static Holidays Worker #51388377589`, `46s` 首次綠燈)**: 預生成 `4,064` 檔（`2020..2035` × 250 國 ＋ 英國四區，`10.33 MiB`）部署至 `tabijiapp-static-holidays`；實測 `www.tabijiapp.com/api/travel-data/holidays/2026/JP.json` 與 `tabijiapp.com/.../2026/TW.json` 回 `200` + `x-holiday-source: cf-static-assets` + `Cache-Control: public, max-age=2592000, s-maxage=2592000` + `nosniff` + `CF-Cache-Status: HIT`（含 `05-03`/`09-22`）；小寫 `/2026/jp.json` 正規化命中並補齊 `Vary: Origin`；`/2026/ZZ.json` 回 `200` 1d 快取；`/2099/JP.json` 回 `400 no-store`。
>   - **Vercel Production (`a3dab62`, `Deployment has completed`)**: Wave 1 由 [frontend/vercel.json](file:///d:/Project/tabiji/travel-pwa/frontend/vercel.json) `ignoreCommand` 自動跳過打包；Wave 2 上線後 `https://www.tabijiapp.com/` 回 `200 OK`、`sw.js` 嚴格維持 `48,935` bytes 且 `holiday_mentions=0`（零 Serwist Precache 膨脹）。
>   - **GitHub CI & CodeQL**: Wave 1 (`#51387891831`) 與 Wave 2 (`#51388723363`) 全部 6/6 Check Runs（含 Python 3.14 Backend、Frontend、CodeQL Python/JS/Actions）`success`；`gh api "repos/tyrantpiper/tabiji/code-scanning/alerts?state=open"` 為 `[]`（0 open）✅

---

## 1. 工程與檔案異動總覽

1. **Wave 1 — 後端萬年曆引擎、AI 上下文、Cloudflare 靜態資產管線與 30 檔資安歸檔（`a209dd1`）**：
   - [backend/requirements.txt](file:///d:/Project/tabiji/travel-pwa/backend/requirements.txt)：新增 `holidays>=0.111,<1.0`（MIT、Python 3.14 相容、純記憶體零外網）。
   - [backend/services/holiday_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/holiday_service.py)：單一權威萬年曆引擎（`OrderedDict(512)` LRU 不快取 `supported=False` 防驅逐 DoS、`__reset_holiday_service_for_testing()` 接入 [conftest.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/conftest.py)、微型轄區 `MO/HK/SG/US-HI/US-AK` ＋ Haversine 邊境城市錨點 ＋ 收斂蘇格蘭矩形、`TW` 連二日除夕首日正規化「小年夜」、`CN` 自動取 `zh_TW`、`NotImplementedError`/`OverflowError` 守衛、所有迴圈與 `day_num` 夾限 `MAX_TRIP_DAYS`、等長全形同形字系統分隔符中和）。
   - [backend/routers/travel_data.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/travel_data.py)：公開端點 `GET /api/travel-data/holidays/{year}/{country_spec}`（AD-269 純 IP 限流 `120/minute`、嚴格參數檢查、30d/1d 快取標頭）。
   - [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) & [backend/routers/ai.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/ai.py)：主聊天室 `format_itinerary_context()` 0ms 注入全區間假日並強化畸形 Payload／>4300 位整數／`day_number=bool`／負 `total_days`／`client_timezone`／`memo` 換行切分重組防禦；單日 `/ai-review` 保留 `day == 0`、僅 `day >= 1` 以 Rule-1 過濾後 `activities` 計算假日並同步注入 Step 1（30 站／4000 字截斷之外）與 Step 2，且以 `inspect.signature` 拆檢 `side_effect` 確保 2-arg mock 100% 相容。
   - [backend/scripts/generate_static_holidays.py](file:///d:/Project/tabiji/travel-pwa/backend/scripts/generate_static_holidays.py)、[cloudflare/holidays-static/wrangler.jsonc](file:///d:/Project/tabiji/travel-pwa/cloudflare/holidays-static/wrangler.jsonc)、[cloudflare/holidays-static/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/holidays-static/worker.js)、[.github/workflows/deploy-holidays-static.yml](file:///d:/Project/tabiji/travel-pwa/.github/workflows/deploy-holidays-static.yml)、[.gitignore](file:///d:/Project/tabiji/travel-pwa/.gitignore)：獨立 Cloudflare Workers Static Assets 靜態服務、每月自動更新排程（已完成 GitHub Secrets `CLOUDFLARE_ACCOUNT_ID`／`CLOUDFLARE_API_TOKEN` 佈建與首次上線）與防 Serwist 膨脹隔離。
   - 資安歸檔與測試：[test_holiday_service.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_holiday_service.py)、[test_holiday_ai_context.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_holiday_ai_context.py)、[security_sentinel_report_2026-12-24_public_holidays.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-24_public_holidays.md)、[candidates_public_holidays_2026-12-24.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_public_holidays_2026-12-24.json)、[security-coverage-ledger.json](file:///d:/Project/tabiji/travel-pwa/docs/security/security-coverage-ledger.json)。

2. **Wave 2 — 前端離線快取、國碼解析器、4 處 UI 與全套測試（`a3dab62`）**：
   - [frontend/lib/stores/holidayStore.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/stores/holidayStore.ts)：L1 Zustand ＋ L2 逐鍵 `idb-keyval`（30d/1d TTL、外層 `try/finally` 清除 Singleflight、`typeof indexedDB` 入 `try/catch`、`every(isValidPublicHoliday)` 擋損毀快取、裸 `fetch` `credentials: 'omit'`＋5s 超時＋60s 失敗冷卻）。
   - [frontend/lib/country-resolver.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/country-resolver.ts)、[useTripHolidays.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripHolidays.ts)、[getLeanItinerary.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/getLeanItinerary.ts)、[itinerary-types.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/itinerary-types.ts)、[timeline.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/i18n/timeline.ts)：前後端 54/54 觀光城市同構解析、`selectEffectiveDailyLocs()` 防空 `{}` 遮蔽、`resolveCountryFromText` 512 字截斷、`DEFAULT_FLIGHTS` 前置過濾＋`is_user_configured: true` 保留真實 `TPE->NRT` 航班、`useTripHolidays` 僅依賴原始字串 `[pairsFingerprint]`。
   - 4 處 UI 與 4 支前端測試：[CalendarRangeSheet.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/CalendarRangeSheet.tsx)（串接 [AiGrillMeWizard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/AiGrillMeWizard.tsx)、[TripDialogs.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripDialogs.tsx)、[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)）、[TripMasterOverview.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripMasterOverview.tsx)、[ItineraryHeader.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/ItineraryHeader.tsx)、[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)（`dailyLocsTripId` 同步守衛消滅快取換行程 1 幀殘影）、[chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx) 與 4 支單元／RTL 測試（0 stderr 警告）。

---

## 2. 本日實戰事件、架構決策與跨對話經驗沉澱

### 🟢 Features & Fixes
- **全球國定假日意識 4 切片全棧零成本交付**：涵蓋 250 國 16 年份（含台灣新修法五天假＋小年夜、日本 2026 黃金週／銀週、泰國潑水節、英國四區分流），零 Supabase DDL 變更、零執行期外網依賴、零 Serwist 膨脹。
- **兩波五雲有序上線實證零 404 空窗**：Wave 1 先上 Cloud Run 並啟動 `tabijiapp-static-holidays` 實測命中 `CF-Cache-Status: HIT`，確認後端與邊緣雙軌就緒後才推 Wave 2 觸發 Vercel 建置，全五雲一次綠燈完賽。
- **既有架構全面盤點與八大廠現實校準**：透過 `@mcp:github-mcp-server` 與實碼診斷完成 Google / Anthropic / Perplexity / Cloudflare / Meta / Hugging Face / Vercel / Supabase 對標，區分「真正夠硬的強項」、「5 個自我抵銷短板」與「不可盲從的坊間反模式」，全數沉澱為下方不變量與獨立技術債工單。

### 🏛️ Architecture Decisions
- **AD-312（雙軌零成本國定假日 SSOT ✕ 獨立 Cloudflare Workers Static Assets 交付契約）**：AI 查詢與本機／預覽備援由 Cloud Run 內嵌 `holidays>=0.111,<1.0` 提供 `0ms` 記憶體查表；生產前端由獨立靜態 Worker `tabijiapp-static-holidays`（`run_worker_first: false`，路由 `tabijiapp.com/api/travel-data/holidays/*` 與 `www.tabijiapp.com/api/travel-data/holidays/*` 覆寫 `edge-shield` 之 `/api*`）直接分發每月 GitHub Actions 預生成之 `4,064` 份靜態 JSON（0ms CPU、無限免費請求、0 次喚醒 Cloud Run），**嚴禁寫入 `frontend/public/`** 避免觸發 [build-sw.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/scripts/build-sw.mjs#L29-L31) `public/**/*` 撐爆 iOS Safari Serwist Precache。因 Cloudflare `dist/_headers` **絕不套用於程式化 `env.ASSETS.fetch()`**，fallback [worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/holidays-static/worker.js) 必手動補寫 `Content-Type`、`Cache-Control`、`X-Content-Type-Options: nosniff`、`Vary: Origin`、`X-Holiday-Source`，於 `HEAD`/非 200/499 顯式 `body.cancel()`，且僅 `404` 降級 `200 supported=false`（1d 快取），任何 5xx／異常一律回 `503 no-store` 根絕 CDN 快取毒化。
- **AD-313（跨棧 54 城地理國碼對齊、佔位航班過濾與雙層 LLM 系統分隔符同形字防禦契約）**：前後端國碼解析（[holiday_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/holiday_service.py) ✕ [country-resolver.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/country-resolver.ts)）同構執行「微型轄區矩形（`MO`、`HK maxLat=22.515`、`SG`、`US-HI`、`US-AK`）➔ Haversine 邊境城市錨點 ➔ 收斂蘇格蘭矩形 `(55.35<=lat<=61.0 && -8.0<=lng<=-0.7) && !(lat<55.77 && lng>-2.35)` ➔ 最小面積國家 BBox」，未知行程嚴格回 `null`（絕不沿用 `geocode_service.detect_country_from_keywords()` 與 `resolveDayLocation()` 東京預設）。[getLeanItinerary.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/getLeanItinerary.ts) 在剝除敏感欄位前先行過濾 `DEFAULT_FLIGHTS`（空白 `TPE->NRT`）並對真實航班標記 `is_user_configured: true`、拒收布林座標。後端不將 `supported=False` 寫入有界 512 格 LRU（防驅逐 DoS）、捕獲 `NotImplementedError` 與 `OverflowError`（310 位 JSON 整數）、對所有 user 迴圈與 `day_num` 設界、`TW` 連二日除夕首日正規化為「小年夜」、`CN` 自動取 `zh_TW`。[main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) `format_itinerary_context()` 補齊等長全形同形字折疊表 `_CTX_DELIM_FOLD_TABLE`、先濾 `[PRIVATE]`（含全形與零寬）後接合消毒封鎖 `memo` 換行重組繞過，並守衛 `client_timezone`、`day_number=bool`、負數／>4300 位整數。[ai.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/ai.py) 保留 `day == 0`、僅 `day >= 1` 用 Rule-1 過濾後 `activities` 計算假日、拆檢 `side_effect`/目標簽章相容 2-arg mock，並將 `<day_calendar_context>` 納入全 5 維 Rubric 與 Step 2 雙語安全守則。
- **AD-314（無競態 L1+L2 逐鍵 IDB 離線 Store 與 SWR 快取換行程同步圍欄契約）**：離線查詢型 Store（[holidayStore.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/stores/holidayStore.ts)）棄用會引發冷啟動 `t=0ms` hydration 競態之非同步 Zustand `persist`，改採 L1 記憶體 Map ＋ L2 逐鍵 `idb-keyval`（`tabiji_holidays_v1_${year}_${code}`，30d supported / 1d unsupported TTL、元素級 `every(isValidPublicHoliday)` 驗核、`typeof indexedDB` 置於 `try/catch` 內防受限 iframe/Safari 隱私模式拋 `SecurityError`、外層 `try/finally { inFlightRequests.delete(key) }` 防 L2 提早 `return` 洩漏 Singleflight、裸 `fetch` `credentials: 'omit'`＋5s 超時＋60s 失敗冷卻＋`[2020, 2035]` 前置短路）。[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx) 新增 `dailyLocsTripId` 同步追蹤杜絕 SWR 同步命中快取行程時 `dailyLocs` 延遲 1 幀跨行程外洩；`selectEffectiveDailyLocs()` 防止空 `{}` 遮蔽 `trip.daily_locations`；[useTripHolidays.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripHolidays.ts) 僅依賴原始字串 `[pairsFingerprint]`。
- **AD-315（Security Sentinel 24KB 切片紀律與八大廠反跟風架構圍欄契約）**：實測 [runner.py](file:///d:/Project/tabiji/travel-pwa/.agents/skills/security-sentinel/scripts/runner.py#L233) 對 `--mode duel` 硬鎖 `min(timeout_seconds, 45)`，且 `len(prompt) > 24000` 改走 `stdin` 會使 `agy.exe -p --sandbox` 遺失程式碼回 `INCONCLUSIVE`；未來候選目標單一 `code_snippet` 必切分於 `<= 18,500` 字元以內並於頂層終端執行（禁止巢狀子代理呼叫 `agy.exe`）。八大廠對標確立四條**反跟風圍欄**：① 嚴禁將 BYOK 個人聊天／收據 OCR 盲套預設開 Log 的 Cloudflare AI Gateway（PII 外洩風險）；② 嚴禁在綁定自訂網域前關閉 `cloudflare/search-proxy` 的 `workers_dev`（後端直連中）；③ 嚴禁為追求 Gemini Implicit Caching 而裸刪 [main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) 隨機 `salt` 防注入邊界（`DISMISSED` 刻意防禦）；④ `memory_service.py` 僅 20 條短偏好全塞 0ms 100% 召回，不需過度工程引入 `pgvector`。

### 🔴 Technical Debt & Backlog Register（自本對話完整盤點固化，供新對話直接認領）
- **`[RESOLVED in 9fad5cf / f541dfc / 2b0bd90 / a209dd1 / a3dab62]`**：`final_first_chunk_ms` 原子對齊、Dependabot `#128`（`vite@7.3.8`）、雙語社群治理 8/8 與 CI `paths-ignore`、以及全球國定假日意識全棧 4 切片與 30 檔資安歸檔（`630` 目標）全數結案。
- **DEBT-REALTIME-OPAQUE-01（P0 安全債 — `useTripRealtime.ts` 明文廣播補洞）**：[frontend/lib/hooks/useTripRealtime.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripRealtime.ts#L191-L208) 與 [L294-L355](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripRealtime.ts#L294-L355) 的 `checklist:update`/`tip:update`（及 `info:update`）仍將非私密明文陣列廣播至無鑑權公開頻道（Sentinel `CONFIRMED`：被撤權舊旅伴持 `tripId`＋anon key 可旁聽）；約 20 行即可改為純 `{ dayIndex, timestamp }` Opaque Realtime Signal 觸發鑑權 HTTPS 重拉；中期如需多人即時編輯鎖與 iOS 背景續流，可評估 `cloudflare/agents` Durable Objects SQLite 免費層。
- **DEBT-REACT-COMPILER-BAILOUT-01（P1 效能債 — React Compiler 1.0 34.4% 靜默跳過）**：實測 `babel-plugin-react-compiler@1.0.0` 全站 158 檔有 **34.4%（107/311）** 函式靜默 bailout，其中 **75.7%（81 處）** 為元件內 `try/finally`（含最重之 [chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx) 6 處、[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx) 5 處、`EditableDailyTips.tsx` 11 處、[TripDialogs.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripDialogs.tsx) 5 處；另 `day-map.tsx` 3 處為 `try/catch value blocks`、`AiGrillMeWizard.tsx` 1 處為 `ternary in logical test`）；將含 `try/finally` 的 async handler 抽至元件外 helper 即可免費解鎖。
- **DEBT-GEMINI-CACHE-TELEMETRY-01（P1 觀測／成本債 — Gemini Implicit Caching 盲飛）**：後端目前對 `usage_metadata.cached_content_token_count` 記錄為 0；建議先補無 PII 命中率遙測日誌，再在**不破壞防注入邊界前提下**評估將靜態系統指令與動態 `salt` 分層擺放以釋放 90%–95% Input Token 隱式快取。
- **DEBT-WORLD-TIME-PIPE-01（P2 功能債 — `executed_world_time` 5 處斷鏈）**：[main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L2620)／[L2794](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L2794) 算出第三地世界時間寫入 `executed_world_time` 後未注入 `contents`，連帶 4 處斷點（`intent_router` 未快篩「幾點／時區」、`skip_web_search` 連坐跳過、非分類城市退回行程地、非串流 `/api/chat` 缺實作，及 `chat-widget.tsx` 丟棄 `meta.thought`）。
- **DEBT-WEATHER-CHAT-CONTEXT-01（P2 功能債 — 聊天室 Open-Meteo 天氣 7 處斷層）**：[chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx#L93-L104) 硬編碼 7 座日本城市且大寫城市鍵比對 `titleLower` 恆假、與 [itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx) 110m 精度座標鍵必 Miss、僅查 UTC 今天、14 天後季節／趨勢預報與 Day 0 `fiveDayCache` 未寫入主 `weatherStore`、欄位剝離僅剩均溫、且後端無主動 Open-Meteo 查詢工具。
- **DEBT-NEXT16-PPR-DOCKER-AND-DEPS-01（P2 基礎設施與維護債）**：① Next.js 16 已開 `cacheComponents: true` 但全倉 `'use cache'` 為 0 處（可優先導入 `share/[shareCode]/page.tsx`）；② [backend/Dockerfile](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile#L41-L47) `--threads 8` 對 ASGI 無效且 `UvicornWorker` 已棄用；③ `edge-shield` JWT 驗簽缺 `iss`/`type` 對齊；④ 建立 30–50 題真實模型黃金 Eval 集＋前端 `<ReactMarkdown>` 可點選 `[1]` 引用晶片；⑤ Phase 2 擴充 `generate-trip*` 與 `agents/research*` 假日注入；⑥ GitHub 現有 `dependabot/130`（1 moderate）與待審 PR `#52/#53/#54`；⑦ 17/39 假日資安目標可於 `agy.exe` CLI 點數恢復後選擇性補跑實體隔離複審。

### 🛡️ Failed Paths
- **FP-191（Nager.Date 缺亞洲五國／2026 JP 漏日、`caches.default` 冷啟動與 `frontend/public/` Serwist 爆倉陷阱）**：實測 `date.nager.at/api/v3` 對 `TW/TH/MY/MO/AE` 全回 HTTP 204 且 `2026/JP` 漏 `05-03` 與 `09-22`；`edge-shield` `caches.default` 為單機房暫存，遇 Cloud Run `--min-instances 0` 冷 PoP 仍吃 1.5–4s 冷啟動且 Workers Free CPU 上限實為 `10ms`（非 `50ms`）；將 4,064 檔放進 `frontend/public/` 會遭 `build-sw.mjs` `globPatterns: ["public/**/*"]` 全塞進 PWA Precache 撐爆 iOS Safari。
- **FP-192（Cloudflare `dist/_headers` 對 `env.ASSETS.fetch()` 靜默失效與 5xx 快取毒化陷阱）**：Cloudflare Workers Static Assets 規定 `dist/_headers` **絕不套用於程式化 `env.ASSETS.fetch()`**，直接回傳正規化路徑會遺失 `Cache-Control: 30d` 與 `nosniff`；另 fallback Worker 若未嚴格區分 `status === 404` 與暫時性 5xx／異常，會將 5xx 錯誤快取成 24h `200 supported=false` 毒化邊緣 CDN。
- **FP-193（150km 城市錨點劫持澳門／新山、純 BBox 誤殺 17/50 觀光城市與 `DEFAULT_FLIGHTS` 欄位不對稱陷阱）**：`geocode_service.infer_country_from_coords()` 150km 香港錨點將澳門大三巴劫持為 `HK`、新加坡錨點將馬來西亞新山劫持為 `SG`、英國全回 `GB` 壓死 `GB-SCT`；純最小面積 BBox 在福岡／慕尼黑／維也納／溫哥華／多倫多／伊斯坦堡／尼斯等 17/50 城市全遭鄰國較小矩形吞併；寬鬆蘇格蘭矩形 `lat>=54.9` 誤殺英格蘭 Newcastle 與北愛爾蘭 Derry／Giant's Causeway；`getLeanItinerary.ts` 剝除 `code`/`dep_time` 會導致真實 `TPE->NRT` 航班在後端被誤判成未填占位航班。
- **FP-194（`holidays==0.111` 實回字串／例外漂移、LRU 負快取驅逐 DoS 與 LLM 分隔符 9 連破防陷阱）**：PyPI 最新正式版為 `0.111`（釘 `>=0.112` 會炸 CI）；`TW 2026-02-15` 實回 `"農曆除夕"` 而非字面「小年夜」、`JP 05-03` 實回 `"Constitution Day"`、`GB-SCT 11-30` 為 `"Saint Andrew's Day"`、非法 `subdiv` 拋 `NotImplementedError`；將 `supported=False` 寫入 512 格 LRU 520 次即可清空熱門國快取；310 位 JSON 整數使 `float()` 拋未捕獲 `OverflowError`；`main.py` 先 `\n` 切分消毒再 `' '.join()` 會重組 `--- END OF SYSTEM CONTEXT ---`、全形同形字與 `client_timezone` 缺失 tzdata 兜底均可繞過界線、>4300 位整數拋 `ValueError`、`day_number: True` 誤中 `focused_day=1`、負數 `total_days` 擊穿滑動視窗。
- **FP-195（`holidayStore` L2 IDB 命中永久洩漏 Singleflight、SWR 快取換行程 1 幀殘影與空 `{}` 遮蔽陷阱）**：`ensureHolidays()` 在 L2 IDB 命中提前 `return` 時略過內層 `finally { inFlightRequests.delete(key) }`，致過期後永久卡在舊 Promise 無法重抓；`typeof indexedDB` 放 `try/catch` 外於受限 iframe 同步拋 `SecurityError`；SWR 同步回傳快取 `currentTrip` 時 `dailyLocs` 延遲 1 幀清空會跨行程閃現他國假日；`dailyLocsOverride ?? trip.daily_locations` 會被空 `{}` 遮蔽。
- **FP-196（`runner.py` 24KB Stdin 遺失程式碼、45s Duel 硬上限與 `ai.py` 2-Arg Mock `TypeError` 陷阱）**：`runner.py` 超過 24,000 字元改走 `stdin` 時 `agy.exe -p --sandbox` 收不到內容回 `INCONCLUSIVE`，且 `--mode duel` 硬鎖 `min(timeout_seconds, 45)`、巢狀子代理呼叫 `agy.exe` 必逾時；`ai.py` 在國定假日當日若僅判 `if holiday_ctx:` 傳 keyword arg，會炸毀既有 2 參數 mock `_fake_cal(_key, summary)`（且須拆檢 `AsyncMock.side_effect` 簽章）。
- **FP-197（React Compiler 1.0 元件內 `try/finally` 靜默 Bailout 陷阱）**：開啟 `reactCompiler: true` 後元件內撰寫 `try/finally` 不會報編譯錯誤，但會讓 `babel-plugin-react-compiler` 靜默跳過整個元件最佳化（全站 75.7% bailout 元兇），新元件／Hook 必嚴禁元件內 `try/finally` 並以編譯器實掃把關 `skip=0, err=0`。

### 🎯 Next Steps
1. **本對話歷史資產已 100% 固化至 3-Tier 記憶庫與正式日誌（`AD-312`–`AD-315`、`FP-191`–`FP-197` 與 6 項結構化待辦工單）**：待把本份日報與 `.agents/` 記憶更新提交推上 `main`（觸發 `paths-ignore`，零 CI/Vercel/Cloud Run 建置開銷）後，**此對話室即可安全刪除，零經驗流失**。
2. **新對話優先推薦工單順序（高 ROI / \$0 成本）**：
   - **P0（20 行止血）**：`DEBT-REALTIME-OPAQUE-01`（`useTripRealtime.ts` `checklist:update`/`tip:update` 改回純 Opaque Signal）＋ 順手排查 `dependabot/130` 與 PR `#52/#53/#54`。
   - **P1（免費效能解鎖）**：`DEBT-REACT-COMPILER-BAILOUT-01`（抽出 `chat-widget`/`itinerary-view` `try/finally` 解鎖 React Compiler）＋ `DEBT-GEMINI-CACHE-TELEMETRY-01`（補 `cached_content_token_count` 遙測）。
   - **P2（AI 工具完整度）**：`DEBT-WORLD-TIME-PIPE-01`（接通 `executed_world_time` 5 處斷鏈）與 `DEBT-WEATHER-CHAT-CONTEXT-01`（修補聊天室 Open-Meteo 天氣 7 處斷層）。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "offline_pwa",
    "type": "INVARIANT_RULE",
    "id": "INV-STATIC-HOLIDAYS-CF-ASSETS-AND-SW-ISOLATION-01",
    "title": "雙軌零成本國定假日 SSOT 與獨立 Cloudflare Workers Static Assets 交付契約 (AD-312)",
    "content": "全球國定假日採雙軌零成本 SSOT：Cloud Run 內嵌 holidays>=0.111,<1.0 負責 AI 0ms 記憶體查表與本機/預覽 API，生產前端由獨立 Cloudflare Workers Static Assets Worker（tabijiapp-static-holidays，run_worker_first=false，精準綁定 tabijiapp.com 與 www.tabijiapp.com 之 /api/travel-data/holidays/*，每月 GitHub Actions 自動發布 4,064 檔）直接分發以達成 0ms CPU、無限免費請求與 0 次喚醒 Cloud Run。嚴禁將預生成靜態 JSON 寫入 frontend/public/（會觸發 build-sw.mjs globPatterns public/**/* 撐爆 iOS Safari Serwist Precache）。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-CF-ASSETS-HEADERS-5XX-GUARD-AND-SENTINEL-24KB-01",
    "title": "CF Static Assets 手動補標頭防 5xx 毒化、Sentinel 24KB 切片紀律與反跟風圍欄契約 (AD-312/315)",
    "content": "Cloudflare Workers Static Assets 之 dist/_headers 不套用於程式化 env.ASSETS.fetch()，fallback worker.js 命中資產必手動補寫 Content-Type、Cache-Control、X-Content-Type-Options: nosniff、Vary: Origin、X-Holiday-Source 並於 HEAD/非 200/499 顯式 body.cancel()；僅 status===404 可降級 200 supported=false (1d)，5xx/異常一律回 503 no-store 杜絕 CDN 快取毒化。Security Sentinel runner.py 逾 24,000 字元走 stdin 會致 agy.exe 遺失程式碼且 --mode duel 硬鎖 45s，候選單檔 code_snippet 必切分 <=18,500 字元並於頂層終端執行。反跟風圍欄：禁對 BYOK 聊天/OCR 盲套預設開 Log 之 CF AI Gateway、禁在綁自訂網域前關 search-proxy workers_dev、禁裸刪 main.py 隨機 salt、20 條短偏好不需 pgvector。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-HOLIDAY-GEO-PARITY-LRU-DOS-AND-HOMOGLYPH-GUARD-01",
    "title": "跨棧 54 城地理國碼對齊、佔位航班過濾與雙層 LLM 系統分隔符同形字防禦契約 (AD-313)",
    "content": "前後端國碼解析（holiday_service.py 與 country-resolver.ts）必同構執行微型轄區矩形（MO、HK maxLat=22.515、SG、US-HI、US-AK）-> Haversine 邊境城市錨點 -> 收斂蘇格蘭矩形 -> 最小面積 BBox，未知嚴格回 null（禁沿用 geocode_service.detect_country_from_keywords 與 resolveDayLocation 預設東京）。getLeanItinerary.ts 剝除敏感欄前先濾 DEFAULT_FLIGHTS 並對真實航班標記 is_user_configured=true、拒收布林座標。holiday_service.py 不快取 supported=False 入有界 512 格 LRU（防驅逐 DoS）、捕獲 NotImplementedError 與 OverflowError（310 位 JSON 整數）、封頂所有 user 迴圈與 day_num、TW 連二日除夕首日正規化為小年夜、CN 自動取 zh_TW。main.py format_itinerary_context() 必採等長全形同形字折疊表、先濾 [PRIVATE]（含全形/零寬）後接合消毒封鎖 memo 換行重組、並守衛 client_timezone/day_number=bool/負數與 >4300 位整數；ai.py 保留 day==0、僅 day>=1 用 Rule-1 過濾後 activities 推算假日、拆檢 side_effect/簽章保 2-arg mock 相容，全 5 維 Rubric 與 Step 2 均防範 <day_calendar_context> 注入。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-PER-KEY-IDB-SINGLEFLIGHT-AND-TRIP-SWITCH-LOCS-SYNC-01",
    "title": "無競態 L1+L2 逐鍵 IDB 離線 Store 與 SWR 快取換行程同步圍欄契約 (AD-314)",
    "content": "離線查詢型 Store（holidayStore.ts）棄用非同步 Zustand persist 防 t=0ms hydration 競態，採 L1 記憶體 Map + L2 逐鍵 idb-keyval（30d supported / 1d unsupported TTL、元素級 every(isValidPublicHoliday) 驗核、typeof indexedDB 置於 try/catch 內防受限 iframe 拋 SecurityError、外層 try/finally 清除 inFlightRequests 防 L2 提早 return 洩漏、裸 fetch credentials:'omit' + 5s 超時 + 60s 冷卻 + [2020,2035] 短路）。itinerary-view.tsx 必以 dailyLocsTripId 追蹤 dailyLocs 所屬行程防 SWR 快取同步切換首幀殘影；selectEffectiveDailyLocs() 防空 {} 遮蔽 trip.daily_locations；useTripHolidays 僅依賴原始字串 [pairsFingerprint]。"
  },
  {
    "domain": "offline_pwa",
    "type": "FAILED_PATH",
    "id": "FP-191",
    "title": "Nager.Date 缺亞洲五國/2026 JP 漏日、caches.default 冷啟動與 public/ Serwist 爆倉陷阱 (FP-191)",
    "content": "Nager.Date 對 TW/TH/MY/MO/AE 回 HTTP 204 且 2026/JP 漏 05-03 與 09-22；edge-shield caches.default 屬單機房暫存，遇 Cloud Run min-instances=0 冷 PoP 仍吃 1.5-4s 冷啟動且 Workers Free CPU 上限實為 10ms（非 50ms）；將 4,064 檔塞入 frontend/public/ 會被 build-sw.mjs globPatterns public/**/* 全部納入 Serwist Precache 撐爆 iOS Safari。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-192",
    "title": "Cloudflare dist/_headers 對 env.ASSETS.fetch() 靜默失效與 5xx 快取毒化陷阱 (FP-192)",
    "content": "Cloudflare Workers Static Assets 靜態規則檔 dist/_headers 不套用於程式化 env.ASSETS.fetch()，正規化回傳若未手動重建 Headers 會遺失 30d Cache-Control 與 nosniff；fallback Worker 未嚴格區分 404 與暫時性 5xx 會將 5xx 毒化為 24h 200 supported=false。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-193",
    "title": "150km 城市錨點劫持澳門/新山、純 BBox 誤殺 17/50 城市與 DEFAULT_FLIGHTS 欄位不對稱陷阱 (FP-193)",
    "content": "geocode_service.infer_country_from_coords() 150km 香港錨點劫持澳門為 HK、新加坡錨點劫持新山為 SG、英國短路壓死 GB-SCT；純最小面積 BBox 在福岡/慕尼黑/維也納/溫哥華/多倫多/伊斯坦堡/尼斯等 17/50 城市遭鄰國吞併；寬鬆蘇格蘭矩形 lat>=54.9 誤殺 Newcastle/Derry/Giant's Causeway；getLeanItinerary.ts 剝除 code/dep_time 致真實 TPE->NRT 航班遭後端誤判佔位。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-194",
    "title": "holidays==0.111 字串/例外漂移、LRU 負快取 DoS 與 LLM 分隔符 9 連破防陷阱 (FP-194)",
    "content": "PyPI 最新正式版為 0.111（非 0.112）；TW 2026-02-15 實回農曆除夕、非法 subdiv 拋 NotImplementedError；將 supported=False 存入 512 格 LRU 520 次即可驅逐全站熱門快取；310 位 JSON 整數使 float() 拋 OverflowError；main.py memo 先 \\n 切分消毒再空白接合會重組系統分隔符，全形同形字、client_timezone 缺 tzdata、>4300 位整數、day_number=True 與負 total_days 皆可擊穿防護。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-195",
    "title": "holidayStore L2 命中洩漏 Singleflight、SWR 快取換行程 1 幀殘影與空 {} 遮蔽陷阱 (FP-195)",
    "content": "ensureHolidays() 於 L2 IDB 命中提前 return 略過內層 finally 清除 inFlightRequests，致 TTL 到期後永久回傳舊 Promise；typeof indexedDB 放 try/catch 外在受限 iframe 同步拋 SecurityError；SWR 同步回傳快取行程時 dailyLocs 滯後 1 幀清空會閃現他國假日；dailyLocsOverride ?? trip.daily_locations 會被空 {} 遮蔽。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-196",
    "title": "runner.py 24KB Stdin 截斷、45s Duel 硬上限與 ai.py 2-Arg Mock TypeError 陷阱 (FP-196)",
    "content": "runner.py prompt 逾 24,000 字元改走 stdin 時 agy.exe -p --sandbox 收不到程式碼回 INCONCLUSIVE，--mode duel 硬鎖 45s 且巢狀子代理呼叫 agy.exe 必逾時；ai.py 在國定假日當日無條件傳 holiday_context= 會炸毀既有 2 參數 mock（必拆檢 AsyncMock.side_effect 簽章）。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-197",
    "title": "React Compiler 1.0 元件內 try/finally 造成 34.4% 靜默 Bailout 陷阱 (FP-197)",
    "content": "Next.js 開啟 reactCompiler: true 後元件內撰寫 try/finally 不報錯但會讓 babel-plugin-react-compiler 靜默跳過整支元件最佳化（全站 107/311 函式跳過，75.7% 元兇為 try/finally，涵蓋 chat-widget、itinerary-view、EditableDailyTips、TripDialogs）；新元件與 Hook 必禁元件內 try/finally 並以編譯器實測把關 skip=0, err=0。"
  }
]
```
