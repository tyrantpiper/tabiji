# 📅 Daily Report - 2026-12-09 (分潤轉換架構重構、25 城 Trip.com / 25 國 Airalo 實測修鏈、5 大情境直埋、多人協作行前清單升級與 `TP_API_TOKEN` P0 零明文輪換)

> **時間範圍**: `2026-12-02 01:59 ~ 2026-12-09 03:00` (UTC+8，跨日深度調研、Security Sentinel 6-Phase 沙盒對抗、全棧實作、雲端密鑰輪換與 UI/UX 實機驗收；基於 `HEAD = 15f8b05`，尚未 commit / push)
> **工作區實測增量（不含本輪新增規格／日報／領域庫）**:
> - 已追蹤修改檔：`39 files`（含 `backend/` 11 檔、`frontend/` 27 檔、`docs/security/security-coverage-ledger.json` 1 檔，另含 `latest_neural_complication_report.md`）
> - 新增程式碼與測試檔：`7 files`（`+1,618` 行）＋ 前置 Security Sentinel 稽核報告與補丁工件 `3 files`
> **全棧 Quality Gate 與五雲線上實測結果**:
> - **Root Hygiene Gate / Teamwork Scratch Gate**: `OFFENDERS=""`、`TRACKED_TEAMWORK=""`、`TEAMWORK_IGNORED_RC=0` ✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **10 大神經縫隙 100% 完好無損**（`RC=0`）✅
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`510 ➔ 524 targets`**（`278 remediated, 53 verified/unresolved, 193 dismissed/safe`，`RC=0`）✅
> - **Frontend Static & Tests**: `npx tsc --noEmit`（`0` errors）、`npm run lint`（`0` errors, `0` warnings）、`node ./scripts/build-sw.mjs`（`public/sw.js` `47.86 KiB`）、`npx vitest run` **`146/146` 檔 / `1,438 passed | 4 skipped`**、`npx next build` **`13/13` routes** ✅
> - **Backend Tests**: `pytest -q` **`1,680 passed, 5 skipped`** ✅
> - **Chrome DevTools MCP 實機遙測 (`375×812` & `320×568` @ `130%` 字級, Light/Dark, zh/en, Offline)**: Placement 1/2/3/5、`BookingTab`、`PricePill` 均驗證 `docOverflowX=0`、Console Errors `= 0` ✅
> - **雲端即時異動（已上線生效，零明文洩漏 `OLD_LEAK=0` / `NEW_LEAK=0`）**:
>   - **GCP Secret Manager (`antigravity-prod-2026`, `tp-api-token`)**: 新增純 UTF-8（32 bytes、無 CRLF）`v2 enabled`，驗收通過後已銷毀舊公開 Git 歷史外洩之 **`v1 destroyed`**。
>   - **Cloud Run (`antigravity-backend`, `us-central1`, `00270-zv7`)**: 補齊公開變數 `TP_MARKER=724189`、`NEXT_PUBLIC_TRIP_ALLIANCEID=8222075`、`NEXT_PUBLIC_TRIP_SID=311160081`，並將 `TP_API_TOKEN` 切至 `tp-api-token:2`；線上實測 `GET https://www.tabijiapp.com/go/klook/tokyo` ➔ `302 -> tp.media/r?marker=724189&p=4110...`（立即終結 `602410` 403 Banned）、`GET https://www.tabijiapp.com/api/travel-data/flight-prices?origin=TPE&destination=FUK&departure_at=2027-07` ➔ **`200 OK` (`cached: false`, `lowest_price: 3206`)**。

---

## 1. 工程與檔案異動總覽（Push 前 Source Control 分組盤點）

1. **後端分潤閘道、查價代理與防禦加固（`backend/` 5 支核心 ＋ 7 支測試檔）**：
   - [backend/routers/affiliate.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/affiliate.py)：拔除遭封鎖之硬編碼 `"602410"` 回退，改為迴圈動態讀取環境變數並過濾空白與禁用值；移除未訂閱會噴 HTTP 400 之 `c84`/`c121` 回退改採 fail-open；升級 Trip.com 為雙語主機（`tw`/`www`）＋ 25 城 `cityId` ＋ `/trains/europe/`；加入 5 輪收斂固定點 `unquote`、路徑 `?`/`#` 阻斷、C0/C1 控制字元與 `..` 攔截、長度上限（`512`/`1024`）、剝除 `raw_query` 內部鍵、`Cache-Control: no-store` 與 `@limiter.limit`。
   - [backend/routers/travel_data.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/travel_data.py)：`_price_cache` 改為 `OrderedDict` LRU（上限 `512`）並導出 `__reset_travel_data_cache_for_testing()`；加上公開 IP `@limiter.limit`、參數驗證與非 dict/list 上游 JSON 保護；保留並以 5 輪收斂解碼＋`posixpath.normpath` 淨化 Aviasales 單班次 `link`（長度上限 `1024`，防 `%2e%2e` 穿越）。
   - [backend/routers/agents.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/agents.py)、[backend/services/flight_pricing_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/flight_pricing_service.py)、[backend/routers/mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py)：清除 3 處出站 `"602410"` 預設值（**保留 `agents.py:781-818, 1240-1280` 防洩漏黑名單**）、遇上游 `401/403` 短路不重複請求、`mcp.py` 透傳 `sub_id="mcp_tool"`。
   - 測試更新與新增：[conftest.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/conftest.py)、5 支既有關聯測試與新建 [test_affiliate_safety_net_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_affiliate_safety_net_sentinel.py)。
2. **前端純 TS 深層連結引擎、地理庫與基礎設施防禦（`frontend/lib/` + `app/sw.ts` + `public/sw.js` + `layout.tsx`）**：
   - 新建純 TS 無狀態地理庫 [affiliate-destinations.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/affiliate-destinations.ts)（25 城 Chrome 實測 Trip.com `cityId`、25 國實測 Airalo `-esim` slug、15 國 Yesim slug、機場轉城市碼、40+ 國字典與歐美判斷）。
   - [affiliate-config.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/affiliate-config.ts)、[affiliate-utils.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/affiliate-utils.ts)、[airport-mapping.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/airport-mapping.ts)：點號 `marker.{sub_id}` 雙相容追蹤、雙向時區安全 `formatDate` ＋ `normalizeStayDates`、Trip.com 4 模式（雙語主機＋`/trains/europe/`）、Airalo 25 國 `-esim`、Aviasales `new URL()` 單班次直連（`!marker` 時刪除殘留 `marker`）、Kiwi 防同城、12Go 改 Feature Flag `NEXT_PUBLIC_TP_12GO_ENABLED`、WeGoTrip/NordVPN 停用、城市優先於國家之詞界目的地推斷（根除 `Tsukiji/Bukchon -> LHR`、`US -> BRU`、英文代詞 `us -> USA` 與 `義大利羅馬 -> 義大利`）、Token 級去雜訊保護 `蜜月灣`。
   - [utils.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/utils.ts)、[sw-routing.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/sw-routing.ts)、[sw.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts)、[public/sw.js](file:///d:/Project/tabiji/travel-pwa/frontend/public/sw.js)、[layout.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/layout.tsx)、[api.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/api.ts)、[hooks.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks.ts)、[useOnlineStatus.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useOnlineStatus.ts)、[trip-context.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/lib/trip-context.tsx)、[trip-context-core.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/trip-context-core.ts)、雙軌 i18n [remaining.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/i18n/remaining.ts) ＋ [translations.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/translations.ts)。
3. **前端 5 大情境直埋與多人協作 UX 升級（`frontend/components/` + `PublicTripView.tsx` + 4 支前端測試）**：
   - 新建 [ContextualAffiliatePill.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/affiliate/ContextualAffiliatePill.tsx)（`useOnlineStatus()` SSR 安全、白名單 `allowOriginReferrer`）。
   - [EditableDailyChecklist.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/EditableDailyChecklist.tsx)：個人快選預設私人 (`is_private: true`)、單次原子批次「一鍵加入全部」、新增項目後持續顯示剩餘快捷推薦列、`resolveOwnerId` `.trim()` 正規化、`latestItemsPropRef` 防 mid-flight prop 競態回蓋。
   - [timeline-card.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/timeline-card.tsx)（含 [itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx) ➔ [ItineraryTimeline.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/ItineraryTimeline.tsx) ➔ [SortableTimelineCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/SortableTimelineCard.tsx) memo 傳遞）：已填預約碼保留極簡收合式「比價／加購」微入口；關窗重置 `isEditing`、清空預約碼儲存不彈回舊 prop、收合態不輸出懸空 `aria-controls`、統一 `reservationCode.trim()`。
   - [info-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info-view.tsx)、[BookingTab.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info/BookingTab.tsx)、[CategoryPills.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info/CategoryPills.tsx)、[AffiliateCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info/AffiliateCard.tsx)、[SmartRecommendation.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/info/SmartRecommendation.tsx)、[DeepResearchCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/DeepResearchCard.tsx)、[PublicTripView.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/share/[shareCode]/PublicTripView.tsx)。
4. **資安台帳與固化研究資產**：
   - [security-coverage-ledger.json](file:///d:/Project/tabiji/travel-pwa/docs/security/security-coverage-ledger.json)（`524` 目標）、[security_sentinel_report_2026-12-07_affiliate_safety.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-07_affiliate_safety.md)、[2026-12-08-affiliate-conversion-architecture-and-phase2-roadmap.md](file:///d:/Project/tabiji/travel-pwa/docs/specs/business/2026-12-08-affiliate-conversion-architecture-and-phase2-roadmap.md)。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **全站壞鏈與 403/400/0 結果止血**：修復 Trip.com 飯店 0 筆住宿（25 城實測 ID）、歐洲火車 `/trains/eu/` 404 ➔ `/trains/europe/`、Airalo 25 國 18 國 404 ＋ 7 國錯語系 ➔ `/{slug}-esim`、12Go 未訂閱 `c44` 400 與中文 404、WeGoTrip 404、Radical Storage 301、Aviasales 丟棄單班次 `link`、以及線上 Cloud Run `/go/*` `602410` 403 Banned 故障。
- **5 大行程內情境直埋＋多人協作強化**：零子網域、零資料庫變更完成 `chk_esim`、`chk_transit`、`card_ticket`（含已填預約碼之收合式「比價／加購」微入口）、`empty_flight`、`empty_hotel`、`price_pill`、`research_cta`、`share_footer` 與法規 `booking_disclosure` 揭露。
- **P0 資安止血 (`TP_API_TOKEN` 輪換)**：查出公開 GitHub 倉儲 `tyrantpiper/tabiji` 舊提交（`77b6e93b`、`9c2d7960`）明文暴露現行 Travelpayouts Master Key；已立即輪換至 GCP Secret Manager `tp-api-token:2`、切流 Cloud Run `00270-zv7`、銷毀 `v1`，並刪除本機 `frontend/.env.local` 冗餘鍵（零外洩）。

### 🏛️ Architecture Decisions
- **AD-287（零子網域、零資料庫之行程內情境分潤架構與多人獨立個人快選契約）**：明確否決獨立子網域、Travelpayouts White Label 與 Trip.com 搜尋框 iframe（防 PWA SW/IndexedDB 隔離與摩擦力倍增）；以 Trip.com `trip_sub1` 與 Travelpayouts 點號 `marker.{sub_id}` 由官方後台免費分版位統計；行前清單個人必備快選預設 `is_private=true` 並支援單次原子批次「一鍵加入全部」且新增後持續顯示剩餘快捷列；景點卡填寫預約碼後改縮為極簡「比價／加購」微入口兼顧各自購票旅伴；`affiliate-destinations.ts` 與 `affiliate-config.ts` 保持零 Next.js 依賴純 TS 模組（保留未來 Open Startup + 獨立 SDK 開源彈性）。
- **AD-288（聯盟跳轉與查價跨棧縱深安全網契約）**：後端 [affiliate.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/affiliate.py) 強制 5 輪收斂固定點 `unquote`、長度上限（`512`/`1024`）、路徑阻斷 `?`/`#`、控制字元/`..` 雙檢、剝除 `raw_query` 內部鍵、動態迴圈讀 env（跳過空白與禁用碼 `602410`，保留 `agents.py` 防洩漏黑名單）與公開 IP 限流；[travel_data.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/travel_data.py) 套用 `OrderedDict(512)` LRU＋`__reset_travel_data_cache_for_testing()`＋Aviasales `link` 1024 字元與 `posixpath.normpath` 防 `%2e%2e` 穿越；前端 [utils.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/utils.ts) `openExternalLink` 採 SSR 雙守衛（`window`/`document`）、`/^https?:\/\/[^/\\]/i` ＋ `parsed.href`、僅 `https:` 精確主機白名單省略 `noreferrer`（永保 `noopener`，iOS `<a>` 顯式 `referrerPolicy='strict-origin-when-cross-origin'`）。
- **AD-289（Service Worker `/go/*` 雙層隔離與凍結契約相容法則）**：同源 `/go` 與 `/go/*` 必須同時於 [sw-routing.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/sw-routing.ts) 列入 `NetworkOnly`、排除於 `isNavigationFallbackRequest`，且於 [sw.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts#L42) 全域 `fallbacks` 保留字面量 `request.destination === "document"` 並串接 `&& isDocumentFallbackAllowed(request, self.location.origin)`（因 Serwist `HandlerDidErrorCallbackParam` 僅傳 `{ request, event, error, state }`，且兩支凍結測試斷言該字面量）；每次修改必執行 `node ./scripts/build-sw.mjs` 重建 `public/sw.js`。
- **AD-290（城市優先詞界目的地推斷與狀態化對話框／清單防彈回契約）**：目的地與機場推斷必採「城市鍵優先於國家／省級鍵、同層最長優先」＋ ASCII 詞界匹配＋句中 `'us'` 嚴格限大寫 `US`＋Token 級 CJK 去雜訊（剩餘長度 `>=2` 才剝前綴，保護 `蜜月灣`）；`DetailDialog` 必於關窗無條件清除 `isEditing`/`showCompareTickets`、以 `lastSyncedPropsRef` 防儲存清空預約碼後遭舊 prop 彈回、統一 `reservationCode.trim()` 且收合態不輸出懸空 `aria-controls`；`EditableDailyChecklist` 以 `latestItemsPropRef` 在提交成功與即時協同合併時推進同步指標，防 mid-flight prop 在關閉表單時抹除新項。

### 🔴 Technical Debt & Open Follow-Up Register
- **DEBT-AFF-DEPLOY-01（待提交與五雲有序部署）**：本機 49+ 變動檔尚未 `git commit` / `git push`；部署須嚴守 `Cloud Run 後端部署並驗收 /go/* 與 /api/travel-data/flight-prices ➔ Vercel 前端部署`（注意 `www/sw.js` 4h 邊緣快取）。
- **DEBT-SEC-BRAIN-SUBAGENTS-20261209（刪除本聊天室時同步清理子代理人目錄）**：本對話（`45278e9d-ac48-4c0a-81af-85cef4d87861`）中之新 `TP_API_TOKEN` 曾作為任務上下文傳入以下 2 個本機子代理人 Brain 目錄（另共有 6 個子代理人目錄），刪除本聊天室時建議一併確認清除位於 `C:\Users\Ryan su\.gemini\antigravity\brain\` 之：
  - **含現行 Token 紀錄（優先清理）**：`c9a5fad4-34bf-4e00-9bf5-b13b0b5ce4a6`、`552ca1c2-fd93-40cf-9d98-0d3e9755a1c0`
  - **本對話其餘子代理人目錄**：`0e37f10e-b563-4332-b5f0-7589a1608e59`、`be28d239-d97f-4b90-b70e-dafe2a6ff836`、`a0fa349c-5aec-4b1d-a888-75a87bb1e2f1`、`9767c056-f94c-4a1b-97e0-f40d6ada90fe`
- **DEBT-AFF-POST-DEPLOY-01（上線後實機與人工檢核）**：① 登入 Vercel Dashboard 確認已移除過時 `NEXT_PUBLIC_TP_DRIVE_URL`；② 上線後以實體 iPhone Safari（含 Standalone PWA）點測 1 次 Trip.com 與 Klook/Airalo，隔日核對 `trip_sub1` 與 `724189.{sub_id}` 報表；③ 若欲啟用 12Go Asia，至 Travelpayouts 後台申請過審後開啟 `NEXT_PUBLIC_TP_12GO_ENABLED=true`；④ 上線跑滿 2–4 週後依數據啟動 Phase 2（`statistics/v1`、`links/v1/create`、`grouped_prices`）。
- **DEBT-SEC-PUBLIC-GIT-HISTORY-01（資訊性 — 舊 Token 已作廢）**：公開倉儲歷史 Commit `77b6e93b`、`9c2d7960`（含 `v1.0.0-mit-final`）內之舊 `TP_API_TOKEN` 已於 Travelpayouts 輪換且於 GCP `v1 destroyed` 永久作廢，零即時入侵風險；是否另行執行破壞性 `git filter-repo` 留待日後專項評估。

### 🛡️ Failed Paths
- **FP-163（Travelpayouts 未訂閱方案 HTTP 400、獨立 `&sub_id=` 遭吞、禁用碼 `602410` 與無寬限期輪換陷阱）**：帳號 `724189` 對 `c44/1764`（12Go）、`c121/3778`（Trip.com）、`c84/3650`（Booking）、`c104/2854`（Agoda）、`p=4552`（EKTA）均回 `HTTP 400`；`tp.media/r` 獨立 `&sub_id=` 會被轉址丟棄，須採點號 `marker=724189.{sub_id}`；無效 `trs` 觸發全站 `400`；`602410` 遭 `403 Banned` 且分散在 4 處出站預設（拔除時不可誤刪 `agents.py` 防洩漏黑名單）；Travelpayouts 輪換 Master Key 無雙金鑰寬限期，須先備妥純 UTF-8 無 CRLF 寫入指令再按 `Update token` 將中斷壓至 30–60 秒。
- **FP-164（未真機驗證之 OTA 深層連結 404／0 結果矩陣陷阱）**：Trip.com 傳中文 `city=東京` 回 0 筆住宿、沖繩縣 `11059` 為省級 ID 回 0 筆（必映那霸 `92573`）、`/trains/eu/` 回 404（正確為 `/trains/europe/`）、`tw.trip.com` 無視 `locale=en-US`（英文須切 `www.trip.com`）、`/sim-cards/list` 404（eSIM 須走 `/things-to-do/list?keyword={國家}+eSIM`）；Airalo `/{iso2}` 25 國中 18 國 404 ＋ 7 國錯語系首頁（必用 `/{slug}-esim`）；12Go 中文 slug 在非瀏覽器 `httpx` 回 AWS WAF `202` 掩蓋真實 Chrome `404`。
- **FP-165（裸子字串機場／目的地劫持、國家壓蓋城市與無邊界去雜訊截殘陷阱）**：`airport-mapping.ts` 雙向 `includes` 讓 `Shinjuku/Tsukiji/Bukchon/Fukuoka` 命中 `'uk' -> LHR`、`"US"` 反配 `'brussels' -> BRU`；不分大小寫 `'us'` 劫持英文句中代詞 `"Help us plan..."`；國家與城市混表按長度排序讓 `"義大利羅馬5日遊"` 匹配 `"義大利"` 丟失羅馬 `cityId=343`；無邊界剝除 CJK 前綴把 `"蜜月灣 2日遊"` 截殘為 `"灣"`。
- **FP-166（狀態化彈窗／清單 Stale Prop 彈回、棄編卡死與收合懸空 `aria-controls` 陷阱）**：`DetailDialog` 關窗未清除 `isEditing` 致重開卡在編輯框並隱藏門票列、`useEffect([isEditing])` 在儲存清空 `reservation_code` 後立即彈回舊 prop、收合態綁定 `aria-controls` 指向未掛載面板；`EditableDailyChecklist` `lastSyncedItemsPropRef` 未於本地提交後推進致關閉表單時被舊 mid-flight prop 洗掉新快選項。

### 🎯 Next Steps
1. 檢視已分組整理之 Source Control 檔案清單並執行 Conventional Commit ＋ 五雲有序部署（Cloud Run 後端驗收 ➔ Vercel 前端部署）。
2. 於 Vercel Dashboard 確認移除 `NEXT_PUBLIC_TP_DRIVE_URL`，上線後以實體 iPhone Safari（含 PWA）點測驗證並於隔日核對官方分版位報表。
3. 本對話所有高價值資產皆已固化完畢，可於確認清理上述 6 個本機子代理人目錄（特別是含新 Token 紀錄之 `c9a5fad4`、`552ca1c2`）後安全歸檔或刪除本聊天室。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-AFFILIATE-REDIRECT-HARDENING-01",
    "title": "分潤閘道與查價代理縱深防禦、動態憑證解析與 Aviasales Link 淨化契約 (AD-288)",
    "content": "backend/routers/affiliate.py 必須以迴圈動態讀取環境變數並跳過空白字串與禁用碼 BANNED_TP_MARKERS={'602410'}（嚴禁硬編碼出站預設，但必保留 agents.py:781-818, 1240-1280 防洩漏黑名單），缺直簽 ID 一律 fail-open 回乾淨目標頁絕不回退未訂閱 c121/c84/c104。redirect_to_partner 必套用 5 輪收斂固定點 unquote（未收斂即 400）、長度上限（target<=512, query<=1024）、路徑阻斷 ? 與 #、雙檢控制字元與 ..、剝除 raw_query 內部參數、Cache-Control: no-store 與 @limiter.limit。travel_data.py 必採 OrderedDict(512) LRU + __reset_travel_data_cache_for_testing() + @limiter.limit + 非 dict/list JSON 防護，Aviasales link 採 5 輪解碼 + posixpath.normpath 強制以 /search/ 開頭且上限 1024 字元；flight_pricing_service.py 遇上游 401/403 必立即短路。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-AFFILIATE-ATTRIBUTION-AND-OPENER-01",
    "title": "Travelpayouts 點號 SubID、驗證後 TRS 與 openExternalLink 嚴格白名單 Referer 契約 (AD-287/AD-288)",
    "content": "Travelpayouts tp.media/r 連結必以點號格式 marker={MARKER}.{SUB_ID} 傳遞版位歸因（可雙帶 &sub_id=），trs 僅接受經實測 302 驗證之 /^\\d{1,12}$/ 數字否則省略；未訂閱方案如 12Go 預設由 NEXT_PUBLIC_TP_12GO_ENABLED 控制關閉。frontend/lib/utils.ts openExternalLink() 必具 typeof window/document SSR 雙守衛、阻擋控制字元、以 /^https?:\\/\\/[^/\\\\]/i 與 new URL() 強制使用 parsed.href，且僅對 https: 無 userinfo/port 之精確白名單主機在 allowOriginReferrer=true 時省略 noreferrer（永保 noopener，iOS <a> 顯式設 referrerPolicy='strict-origin-when-cross-origin'）。"
  },
  {
    "domain": "offline_pwa",
    "type": "INVARIANT_RULE",
    "id": "INV-SW-GO-REDIRECT-ISOLATION-01",
    "title": "Service Worker /go/* 雙層隔離與凍結字面量契約相容法則 (AD-289)",
    "content": "同源 /go 與 /go/* 轉址路徑必須同時於 frontend/lib/sw-routing.ts 列入 NetworkOnly 並排除於 isNavigationFallbackRequest，且於 frontend/app/sw.ts 全域 fallbacks 保留字面量 request.destination === 'document' 並串接 && isDocumentFallbackAllowed(request, self.location.origin)（Serwist HandlerDidErrorCallbackParam 僅傳 request/event/error/state，且兩支凍結測試斷言該字面量）。任何 sw.ts / sw-routing.ts 異動後必執行 node ./scripts/build-sw.mjs 重建 frontend/public/sw.js。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-DEST-CITY-FIRST-AND-DIALOG-ANTISNAPBACK-01",
    "title": "城市優先詞界目的地推斷與彈窗／清單防 Stale Prop 彈回契約 (AD-290)",
    "content": "affiliate-destinations.ts / affiliate-utils.ts / airport-mapping.ts 的目的地與機場推斷必採「城市鍵嚴格優先於國家／省級鍵、同層最長優先」＋ ASCII 詞界匹配＋句中 'us' 限大寫 US＋Token 級 CJK 去雜訊（剩餘長度>=2 才剝前綴以保護蜜月灣）。DetailDialog 必於關窗清除 isEditing/showCompareTickets、以 lastSyncedPropsRef 防止儲存清空 reservation_code 後遭舊 prop 彈回、統一 reservationCode.trim() 並於收合態省略 aria-controls。EditableDailyChecklist 必以 latestItemsPropRef 於本地提交與協同合併時推進同步指標，且 resolveOwnerId 必對 userId/localStorage 執行 .trim()。"
  },
  {
    "domain": "ios_ui",
    "type": "INVARIANT_RULE",
    "id": "INV-CHECKLIST-PRIVATE-PACK-AND-CARD-COMPARE-01",
    "title": "行前清單個人快選私人預設、保留剩餘快捷列與景點已預約微入口契約 (AD-287)",
    "content": "EditableDailyChecklist 個人快選預設建立為 is_private=true（避免多人行程中同伴勾選隱藏他人 eSIM CTA）、提供單次原子批次「一鍵加入全部」並於已有項目時持續顯示剩餘未加入之精簡快捷推薦列（嚴禁使用 variant='ghost' 與 pointer-events-none，遵守 daily-dashboard-cards.test.tsx 護欄）。TimelineCard 於可購票景點已填 reservation_code 時保留極簡收合式「比價／加購」微入口供各自購票旅伴展開使用；ContextualAffiliatePill 必以 useOnlineStatus() 確保 SSR 安全與離線隱藏。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-163",
    "title": "Travelpayouts 未訂閱方案 HTTP 400、獨立 sub_id 遭吞、禁用碼 602410 與無寬限期輪換陷阱 (FP-163)",
    "content": "帳號 724189 未訂閱 c44/1764 (12Go)、c121/3778 (Trip.com)、c84/3650 (Booking)、c104/2854 (Agoda)、p=4552 (EKTA)，直連皆回 HTTP 400；tp.media/r 僅傳 &sub_id= 會在轉址後遺失，必用點號 marker.sub_id；無效 trs 引發全站 400；602410 遭 403 Banned 且藏於 4 處出站預設（須保留 agents.py 防洩漏黑名單）；Travelpayouts Master Key 輪換無寬限期，必先備妥純 UTF-8 無 CRLF 指令再按 Update token，且銷毀公開倉儲曾外洩之 v1。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-164",
    "title": "未真機實測之 OTA 深層連結 404／0 結果矩陣陷阱 (FP-164)",
    "content": "Trip.com 中文 city= 回 0 筆住宿、沖繩縣 11059 為省級 ID 回 0 筆（必映那霸 92573）、/trains/eu/ 為 404（正確為 /trains/europe/）、tw.trip.com 無視 locale=en-US（英文須切 www.trip.com）、/sim-cards/list 為 404（eSIM 須走 /things-to-do/list?keyword={國家}+eSIM）；Airalo /{iso2} 實測 18/25 國 404 ＋ 7 國錯語系首頁（必用 /{slug}-esim）；12Go 中文路徑於非瀏覽器 httpx 回 AWS WAF 202 掩蓋真實 Chrome 404。任何 OTA cityId/slug 入表前必以真實瀏覽器驗證。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-165",
    "title": "裸子字串機場劫持、國家壓蓋城市與無邊界去雜訊截殘陷阱 (FP-165)",
    "content": "airport-mapping.ts 雙向 includes 導致 Shinjuku/Tsukiji/Bukchon/Fukuoka 誤配 'uk'->LHR、'US' 反配 'brussels'->BRU；不分大小寫 'us' 劫持英文代詞 'Help us plan...'；國家與城市混表純按長度排序讓 '義大利羅馬5日遊' 匹配 '義大利' 丟失羅馬 cityId=343；無邊界剝除 CJK 雜訊前綴會把 '蜜月灣 2日遊' 截殘為 '灣'。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-166",
    "title": "DetailDialog 棄編卡死、清空預約碼彈回、懸空 aria-controls 與清單 mid-flight prop 抹除陷阱 (FP-166)",
    "content": "DetailDialog 關窗未重設 isEditing 導致重開卡在編輯框且隱藏門票列；useEffect([isEditing]) 無法區分取消與儲存成功，清空 reservation_code 儲存瞬間彈回舊 prop；收合態無條件輸出 aria-controls 指向不存在 DOM；EditableDailyChecklist 未於提交成功推進 lastSyncedItemsPropRef 導致關閉新增表單時被舊 mid-flight prop 抹除剛提交的快選項。"
  }
]
```
