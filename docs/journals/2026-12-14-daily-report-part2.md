# 📅 Daily Report - 2026-12-14 Part 2 (聊天室／全棧行程天數單一真相鎖定、MapLibre v6 旅遊雙語 Local Gloss、Security Sentinel 5/5 驗收與五雲有序部署)

> **時間範圍**: `2026-12-13 22:10 ~ 2026-12-14 22:50` (UTC+8，涵蓋雙缺陷全棧 RCA、10 城 OpenFreeMap 即時圖磚與 GitHub 9 大專案研究、變更安全網審核、Security Sentinel 5/5 實體沙盒驗證、`363f519` 跨版本回歸校對、Chrome DevTools WebGL 實機驗證與五雲有序發布)
> **Git 確定性增量 (`363f519..9cf83cf`, 1 Commit)**:
> - `9cf83cf` `fix(trips,map): enforce exact trip day bounds and MapLibre v6 bilingual labels`
> - **Diff 統計 (`363f519..9cf83cf`)**: `32 files changed, +4,198 insertions / -510 deletions`
> **全棧 Quality Gate 與五雲線上實測結果 (`HEAD = 9cf83cf`)**:
> - **GitHub Actions & Security**: `CI (49284329586)` ✅（Python 3.14 + Node 24）、`Deploy Backend to Cloud Run (49284329509)` ✅、`CodeQL (49284328052)` ✅
> - **Security Sentinel (`runner.py --mode fast --timeout 120`)**: **`5/5 DISMISSED` (`0 CONFIRMED, 0 INCONCLUSIVE`)**，報告歸檔於 [security_sentinel_report_2026-12-14_trip_days_map_i18n.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-14_trip_days_map_i18n.md) ✅
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`529 targets`** 數學守恆 (`278 remediated, 53 verified/unresolved, 198 dismissed/safe`, `RC=0`) ✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **10/10 神經縫隙 100% 完好無損** ✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings，含 React Compiler 檢查)、`npx vitest run` **`150/150 files / 1,475 passed, 4 skipped`**、`npm run build` **`13/13` routes**（同步重建 `public/sw.js` 納入 `maplibre-gl-worker-6.22.0.mjs`）✅
> - **Backend Gates**: `pytest -q` **`1,693 passed, 5 skipped, 0 failed`**（含新建 `test_trip_days_and_geocode_locale.py` 與既有 9 支 `fake_photon` 哨兵全綠）✅
> - **五雲線上實機遙測 (`https://www.tabijiapp.com` & Cloud Run)**:
>   - **Cloud Run (`antigravity-backend-00276-fhc`)**: `/health` `200` (`database: connected`)、`POST /api/geocode/search` 雙語分流（`en`→`Taipei 101, TW`、`zh`→`台北101, TW`）、`GET /api/trips` & `/{id}` 回傳 `total_days: 3`、`POST /api/trips/items` 攔截 `day_number=8` (`400`) 與 `0/999` (`422`) ✅
>   - **Cloudflare Edge Shield (`a3737594-76f7-4028-ae7e-67eaafc3f8aa`, `v=2.3`)**: `EN_1` (`MISS`, `Taipei 101`) ➔ `EN_2` (`HIT`, `Taipei 101`, `ACAO: https://www.tabijiapp.com`)、`ZH_1` (`MISS`, `台北101`)，雙語快取完全隔離 ✅
>   - **Vercel (`dpl_4NPRJdigMk5NT1WR7xLp8zyEYMAY`, `55.8s READY`)**: `GET /` (`200`)、`GET /sw.js` (`200`, `has_6.22.0=True`, `has_9cf83cf=True`)、`HEAD /maplibre/maplibre-gl-worker-6.22.0.mjs` (`200`) ✅
>   - **Chrome DevTools MCP Real WebGL E2E**: 3 天行程聊天室卡片自動將 AI 幻覺 `Day 9` 夾止至 `Day 3 (03/12)`、僅列 `Day 1..3` 且禁用 28 天外圍日期；`AppShell` 保活不重整 `zh ↔ en` 雙向即時切換、純小字無括號 Local Gloss、`[1][3][5][61][64][65]` 公路盾牌全保留、`reuseMaps` 重掛與點擊底圖 POI 抽屜顯示英文 `Xingya`、`Search location` 搜 `台北101`/`一蘭` 顯示 `Taipei 101`/`Ichiran Ramen` ✅

---

## 1. 工程與檔案異動總覽

1. **問題一：全棧行程天數單一真相來源與嚴格鎖定（`9cf83cf`）**：
   - 新增 [frontend/lib/trip-days.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/trip-days.ts)（`MAX_TRIP_DAYS=365`、`parseLocalYmd`、`diffDaysLocal`、`addDaysLocal`、`resolveTripTotalDays`、`clampTripDay`）與抽離 [backend/utils/helpers.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/helpers.py)（`parse_trip_date_span`、`calculate_trip_days`）。
   - 收斂 [DateTimePickers.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/DateTimePickers.tsx)、[chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx)、[POIPreviewCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/POIPreviewCard.tsx)、[BatchPOIPreviewCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/BatchPOIPreviewCard.tsx)、[getLeanItinerary.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/getLeanItinerary.ts)、[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)、[PoiPoolView.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/poi/PoiPoolView.tsx)、[expense-dialog.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/expense-dialog.tsx)、[tools-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/tools-view.tsx)。
   - 後端 [base.py](file:///d:/Project/tabiji/travel-pwa/backend/models/base.py)、[trips.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py)、[mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py)：`GET /api/trips`、`/api/trips/{id}`、`/api/itinerary/latest` 補回 `total_days`；`CreateItemRequest.day_number` 鎖定 `ge=1, le=365`；`POST /api/trips/items` 補上經 `_is_day_item_visible_to_user` 過濾之日期上界守衛（封殺幽靈加天與 Private Item Oracle）；`mcp.py` 補齊草稿 `<=365` 上界與布林 `day_index` 攔截。
2. **問題二：MapLibre v6 旅遊雙語 Local Gloss（純小字無括號）與全棧地圖搜尋雙語化（`9cf83cf`）**：
   - 新增 [frontend/lib/map-localization.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/map-localization.ts) 與擴充 [constants.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/constants.ts)：以 `transformStyle` + `global-state` + `bindMapRef` callback ref 驅動 4 支地圖（[day-map.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/day-map.tsx)、[MultiDayMasterMap.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/MultiDayMasterMap.tsx)、[PoiPoolMap.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/poi/PoiPoolMap.tsx)、[FullscreenMapModal.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/FullscreenMapModal.tsx)），同步修復 `FullscreenMapModal` 衛星圖層層序（Index 88）與重開同步、`DayMap` 跨區虛線樣式回歸、POI 點擊抽屜、路線單位雙語化與散落硬編碼中文。
   - L1/L2 地理搜尋與邊緣快取：[useLocalGeocode.ts](file:///d:/Project/tabiji/travel-pwa/frontend/hooks/useLocalGeocode.ts) 雙語儲存 O(1) 切換不重建索引；[geocode.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/geocode.py) 與 [geocode_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/geocode_service.py) 收斂 `locale` 白名單並透傳（維持 9 支 `fake_photon` 哨兵 0 改動）；[cloudflare/edge-shield/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/worker.js) 升版快取鍵 `v=2.3`。
   - 同步重建 [frontend/public/sw.js](file:///d:/Project/tabiji/travel-pwa/frontend/public/sw.js) 對齊 `maplibre-gl-worker-6.22.0.mjs`；新增 3 支完整測試套件（`trip-days-and-picker.test.tsx`、`map-localization.test.ts`、`map-route-and-modal-regression.test.tsx`、`test_trip_days_and_geocode_locale.py` 共 +2,559 行測試碼）。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **聊天室與全站天數選擇器精準鎖定原行程天數**：終結 1–6 天顯示 7 天、8+ 天被截斷為 7 天、無日期行程點月曆變 Day 25、口袋清單全顯示 1 天與記帳超範圍舊帳目日期遭洗掉等家族性缺陷。
- **MapLibre v6 旅遊雙語 Local Gloss 即時切換（離線可用、零外掛）**：參考官方 MapLibre v6、OSM Americana `@americana/diplomat` 與 MapTiler `VISITOR` 並實測全球 10 城即時 OpenFreeMap 圖磚，落實點狀雙語去重（純小字無括號）、線狀單行、公路盾牌保護、中文模式救回日本細部漢字與台北 61 筆純英文店名，並打通點擊抽屜、路線單位、L1/L2 地圖搜尋與 Cloudflare 邊緣快取。

### 🏛️ Architecture Decisions
- **AD-296（MapLibre v6 `transformStyle` + `global-state` 旅遊雙語 Local Gloss、10 城實測 OpenMapTiles 欄位順序與 `bindMapRef` Callback Ref 契約）**：`maplibre-gl@6.22.0` 已原生內建 BiDi 雙向排版與複雜文字塑形（PR `#8343`/`#8844`/`#9009`），嚴禁引入已廢棄且違 `worker-src 'self'` CSP 之 `mapbox-gl-rtl-text`。全站 4 支地圖統一以模組層級 `transformStyle={localizeOpenFreeMapStyle}`（離線 100% 可切）＋ `global-state` `lang` ＋ `useMapLanguageSync` 回傳之 `bindMapRef` callback ref 同步（根治 `@vis.gl/react-maplibre` `setProps` 不更新 `globalState`、`import('maplibre-gl')` 異步掛載與 `reuseMaps` 同步 `onLoad` `ref === null`）。`syncMapLanguage` 先以 `getGlobalState?.()?.lang === lang` 做 O(1) 早退，再以 `Boolean(map.getStyle?.())` 判 `style._loaded`（禁依賴載磚中翻 `false` 的 `isStyleLoaded()`）。標籤鏈採 `case` 非空 `buildNonEmptyTagChain`（防空字串 `""` 短路）：`zh` 走 `name:zh-Hant -> name:zh -> name -> name:en -> name:latin`、`en` 走 `name:en -> name:ja-Latn -> name:ko-Latn -> name:latin -> name`（棄用截斷店名之 `name:nonlatin` 與假英文 `name_en`）；點狀層採純小字無括號 Local Gloss（`font-scale: 0.82`、`\u2068`/`\u2069`、`collator` 去重）、線狀層單行；`isLocalizableNameLayer` 保護 3 個 `ref` 公路盾牌；`FullscreenMapModal` 固定 `MAP_STYLES.VECTOR` 並將 `satellite-layer` 插於首個具 `text-field` 的 `symbol` 層（Index 88）前；`DayMap` `isStraightLine` 涵蓋 `'straight-line'` 與 `'cross-region'`。
- **AD-297（全棧行程天數單一真相 `trip-days.ts` ✕ `helpers.py`、0ms 樂觀縮短隔離與純日曆防滾動契約）**：前端統一以 [trip-days.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/trip-days.ts)（`MAX_TRIP_DAYS=365`）取代全站 `|| 7` / `, 5` 硬墊底：`parseLocalYmd` 回驗年月日防 `2026-02-31` 靜默滾動、`diffDaysLocal` 用 `Date.UTC` 免疫 DST、`addDaysLocal`/`formatLocalYmd` 全程本地日曆避免跨時區 ±1 日偏移。當有明確起迄日（`effectiveDates > 0`）時僅採 `Math.max(1, effectiveDates, effectiveActivities)`，**嚴禁計入 `daily_locations` 或陳舊 `total_days`**（保護 `itinerary-view.tsx` 0ms 樂觀縮短不反彈）；僅無日期草稿才參照正整數 `daily_locations` 與 `total_days`。`ChatWidget` 以 `matchedTripDetail = tripDetail?.id === activeTripId ? tripDetail : null` 隔離切行程殘留快取；卡片改於渲染與送出夾止天數；`DateTimePickers` 無 `tripStartDate` 隱藏月曆、上下月鎖行程月份、於 `Popover` `onOpenChange` 同步月份（合規 React Compiler）；`ExpenseDialog` 統一 `normalizeDateYmd` 並為區間外舊帳保留原日期 `<option>`。
- **AD-298（後端天數契約統一、Private Item Oracle 零洩漏守衛與 `locale` 白名單透傳契約）**：抽離 [helpers.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/helpers.py)（`parse_trip_date_span` 相容 `T`/空白 ISO 且倒置保底 `1`、`calculate_trip_days` 採 `isascii() and isdigit()` 防 Unicode 上標崩潰並限 `365`，`mcp.py` 保留匯出相容）；`GET /api/trips`、`/api/trips/{id}`、`/api/itinerary/latest` 補 `total_days`。`CreateItemRequest.day_number` 鎖 `ge=1, le=365`、`mcp.py` 拒布林 `day_index` 與草稿 `>365`；`POST /api/trips/items` 僅顯式選取生產存在欄位（嚴禁選不存在之 `private_owner_id`/`user_id`/`total_days` 爆 `42703`）並以 `_is_day_item_visible_to_user` 過濾 `max_visible_item_day` 封殺 Private Item Oracle。`GeocodeSearchRequest.locale` 設 `max_length=32` 並於寫日誌前收斂為 `{"en", "zh"}`（防 CRLF 注入）；`smart_geocode_logic` 僅於 `is_en=True` 展開 `{"lang": "en"}` 給 `geocode_with_photon`（保 9 支固定參數哨兵 0 改動）且停用 `chinese_display`、對 `LANDMARKS_DB` 輸出英文 `search`、對 Nominatim 改送 `Accept-Language: en,zh-TW;q=0.5`。
- **AD-299（Edge Shield Geocode `v=2.3` 升版驗收與 Windows PowerShell `gcloud` 逗號參數單引號防拆解契約）**：`cloudflare/edge-shield/worker.js` `/api/geocode/search` 快取升版至 `v=2.3` 並隔離 `locale`，變更 Geocode 語系契約必嚴守 `Cloud Run 直打驗收 ➔ 手動 wrangler deploy ➔ Git Push Vercel`。Windows PowerShell 5.1 執行 `gcloud run deploy` 時，凡含逗號之旗標（如 `--startup-probe=httpGet.path=/health,httpGet.port=8080,...`）必須以單引號完整包覆，防止 PowerShell 將逗號解析為陣列空格致探針 404 失敗。

### 🔴 Technical Debt & Resolution Register
- **`[RESOLVED in 9cf83cf]` DEBT-MAP-FULLSCREEN-SATELLITE-01**：已將 [FullscreenMapModal.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/FullscreenMapModal.tsx) 固定為 `mapStyle={MAP_STYLES.VECTOR}`、將 `satellite-layer` 插於首個具 `text-field` 之 `symbol` 層（Index 88）前，並補齊重開 `mapModeRef` 同步與回歸測試。
- **`[RESOLVED in 9cf83cf]` DEBT-SW-TRACKED-FILE-SYNC-01**：已重建並提交 [frontend/public/sw.js](file:///d:/Project/tabiji/travel-pwa/frontend/public/sw.js)，預快取清單已與線上對齊 `maplibre-gl-worker-6.22.0.mjs`（`9cf83cf`）。
- **DEBT-SHARE-TOTAL-DAYS-01（低優先）**：公開分享頁 [trips.py:817-830](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py#L817-L830) 與 `PublicTripView.tsx:86` 尚未補 `total_days`（仍用 `trip.days.length`）；且 [trips.py:2671](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py#L2671) `_fetch_trip_and_items_ctx` `except Exception: pass` 採 fail-open 缺 warning 日誌，可於後續順手補齊。
- **DEBT-TEST-LOCAL-TIMING-01（低優先）**：[test_deep_research_news_rss.py:706](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_deep_research_news_rss.py#L706) 在 Windows 與前端測試併行搶 CPU 時可能因 `genai.Client` 冷啟動逼近 `550ms` 偶發超時（單跑與 CI Python 3.14 均 100% 通過）。

### 🛡️ Failed Paths
- **FP-172（OpenMapTiles 假英文 `name_en` 短路、`name:nonlatin` 砍字、空字串 `""` 穿透 `coalesce` 與 `liberty` 衛星誤插 Index 61 陷阱）**：`name_en` 實為 `COALESCE(name:en, name)` 置於 `name:latin` 前會 100% 短路；`name:nonlatin` 暴力刪英數毀損台北 298／首爾 528 店名；MapLibre `coalesce` 不跳過 `""` 會使空 `name:en: ""` 蒸發路名；`FullscreenMapModal` 衛星層若插於首個 `symbol` 層（Index 61 單行道箭頭）會被 Index 63–84 橋樑與 3D 建築遮蓋，必插於首個具 `text-field` 的 `symbol` 層（Index 88）前。
- **FP-173（`@vis.gl/react-maplibre` `reuseMaps` 同步 `ref === null`、`setProps` 不更新 `globalState`、`isStyleLoaded()` 載磚誤判與 `cross-region` 漏接虛線陷阱）**：`Maplibre.reuse()` 在 `createRef` 前同步觸發 `onLoad` 致 `mapRef.current === null`；`setProps()` 不處理 `globalState` prop；未載入完呼 `setGlobalStateProperty` 直拋 `Style is not done loading.` 而 `isStyleLoaded()` 在載磚／404 時誤判 `false`（應採 `getGlobalState?.()?.lang === lang` O(1) 早退 ＋ `Boolean(map.getStyle?.())` ＋ `bindMapRef` callback ref）；改用 `routeInfo.source = 'cross-region'` 若漏同步 `<Layer id="route-line">` 會讓跨國虛線退化為粗實線。
- **FP-174（`activeTrip?.total_days` 恆為 `undefined` 回退 `7`、單測假造欄位盲區、月曆無日期變 Day 25 與樂觀縮短反彈陷阱）**：`/api/trips` 缺 `total_days` 加單測自造 `total_days: 3` 掩蓋全站 1–6 天變 7 天缺陷；`DateTimePickers` 硬鎖 `Math.max(..., 5)` 且無日期時點 25 號直傳 `onChangeDay(25)`；有起迄日時把 `daily_locations` 算入天數會破壞 `itinerary-view.tsx` 0ms 樂觀縮短；Postgres 空白時間戳未經 `normalizeDateYmd` 會在 `ExpenseDialog` 塞出畸形重複選項。
- **FP-175（生產 `itinerary_items` 無 `private_owner_id` 爆 `42703`、`k.isdigit()` 遇 `'²'` 拋 `ValueError` 與 `fake_photon` 固定參數回歸陷阱）**：單測 `FakeQuery.select(*_args)` 忽略欄位名會假綠放行不存在欄位（`private_owner_id`/`user_id`/`total_days`），上線對 PostgREST 100% 爆 `42703`；Python `'²'.isdigit()` 回 `True` 隨即 `int('²')` 拋錯，必檢 `.isascii()`；空白分隔 ISO 與倒置日期未共用 `parse_trip_date_span` 會繞過上界守衛；`geocode_with_photon` 於 `zh` 傳多餘 kwargs 會擊毀 9 支固定 9 參數哨兵測試。
- **FP-176（Windows PowerShell 5.1 未引號逗號拆解 `gcloud --startup-probe` 與 `v=2.2` 快取掩蓋線上驗收陷阱）**：PowerShell 5.1 將未加單引號的 `--startup-probe=httpGet.path=/health,httpGet.port=8080,...` 逗號解析為陣列空格，使探針請求 `"/health httpGet.port=8080 ..."` 回 404 致發布失敗；另五雲發布 Step 1 若誤打 `www.tabijiapp.com` 會命中舊 `v=2.2` 7 天中文快取，必直打 Cloud Run 驗收後再手動 `wrangler deploy` (`v=2.3`)。

### 🎯 Next Steps
1. 本次對話（雙缺陷調查、MapLibre v6 雙語研究、安全網與 Security Sentinel 審核、實作與五雲發布 `9cf83cf`）所有高價值經驗已 100% 固化至本日報告與 3-Tier 領域知識庫；提交本次記憶檔更新後，**本聊天室即可安全歸檔或刪除**。
2. 後續新對話可依需求選做低優先收尾：公開分享頁補 `total_days`、`trips.py:2671` 補 warning 日誌、或早先列管之地圖體驗微升級（`calculateAnchoredCameraOptions` / 遠景薄霧）。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "map_webgl",
    "type": "INVARIANT_RULE",
    "id": "INV-MAP-V6-GLOBALSTATE-LOCALGLOSS-01",
    "title": "MapLibre v6 transformStyle + global-state 旅遊雙語 Local Gloss、OpenMapTiles 實測欄位鏈與 bindMapRef 契約 (AD-296)",
    "content": "maplibre-gl >= 6.22.0 已原生內建 BiDi 雙向排版與複雜文字塑形（嚴禁引入已廢棄且違 CSP worker-src 'self' 之 mapbox-gl-rtl-text）。全站 4 支地圖統一以模組常數 transformStyle={localizeOpenFreeMapStyle}（離線 100% 可切）+ global-state lang + useMapLanguageSync 回傳之 bindMapRef callback ref 同步；syncMapLanguage 必先以 getGlobalState?.()?.lang === lang 做 O(1) 早退，再以 Boolean(map.getStyle?.()) 判 style._loaded（禁依賴載磚中翻 false 之 isStyleLoaded()）。標籤鏈採 case 非空 buildNonEmptyTagChain（防空字串 '' 短路）：zh 為 name:zh-Hant -> name:zh -> name -> name:en -> name:latin；en 為 name:en -> name:ja-Latn -> name:ko-Latn -> name:latin -> name（徹底棄用砍字 name:nonlatin 與假英文 name_en）；點狀層採純小字無括號 Local Gloss（font-scale 0.82、\\u2068/\\u2069、collator 去重）、線狀層單行；isLocalizableNameLayer 保護 3 個 ref 公路盾牌；FullscreenMapModal 固定 MAP_STYLES.VECTOR 且將 satellite-layer 插於首個具 text-field 之 symbol 層（liberty Index 88）前；DayMap isStraightLine 必涵蓋 'straight-line' 與 'cross-region'。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-TRIP-DAYS-SSOT-AND-OPTIMISTIC-ISOLATION-01",
    "title": "全棧行程天數單一真相 (trip-days.ts)、0ms 樂觀縮短隔離與純日曆防滾動契約 (AD-297)",
    "content": "前端全站天數與日期算術統一走 frontend/lib/trip-days.ts（MAX_TRIP_DAYS=365，嚴禁 || 7 或 Math.max(..., 5) 墊底）：parseLocalYmd 必回驗年月日防 2026-02-31 靜默滾動；diffDaysLocal 用 Date.UTC 免疫 DST 23h/25h；addDaysLocal/formatLocalYmd 全程本地日曆防跨時區 ±1 日偏移。當具明確起迄日（effectiveDates > 0）時僅採 Math.max(1, effectiveDates, effectiveActivities)，嚴禁計入 daily_locations 或陳舊 total_days（護 itinerary-view.tsx 0ms 樂觀縮短不反彈）；僅無日期草稿才參照正整數 daily_locations 與 total_days。ChatWidget 必以 tripDetail?.id === activeTripId 隔離殘留快取；DateTimePickers 無有效 tripStartDate 必隱藏月曆、上下月鎖定行程月份、於 Popover onOpenChange 同步月份（合規 React Compiler）；ExpenseDialog 統一 normalizeDateYmd 並為區間外舊帳自動保留原日期 <option>。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-BACKEND-TRIP-BOUNDS-PRIVATE-ORACLE-LOCALE-01",
    "title": "後端天數契約統一、Private Item Oracle 零洩漏守衛與 Geocode locale 白名單透傳契約 (AD-298)",
    "content": "行程天數計算統一置於 backend/utils/helpers.py（parse_trip_date_span 相容 T/空白 ISO 與倒置保底 1；calculate_trip_days 以 isascii() and isdigit() 過濾 Unicode 上標鍵並限 365；mcp.py 維持匯出相容），GET /api/trips、/{id}、/itinerary/latest 補回 total_days。CreateItemRequest.day_number 鎖 ge=1, le=365；mcp.py 同步拒收布林 day_index 與草稿 >365；POST /api/trips/items 僅顯式選取生產存在欄位（itineraries 禁選 user_id/total_days；itinerary_items 禁選不存在之 private_owner_id 避爆 42703），並以 _is_day_item_visible_to_user 過濾 max_visible_item_day 封殺非房主 Private Item Oracle。GeocodeSearchRequest.locale 設 max_length=32 且於 geocode.py 寫日誌前收斂為 {'en','zh'}；smart_geocode_logic 僅於 is_en=True 展開 {'lang':'en'} 給 geocode_with_photon（維持 9 支固定參數哨兵 0 改動），en 下停用 chinese_display、LANDMARKS_DB 輸出英文 search、Nominatim 送 Accept-Language: en,zh-TW;q=0.5。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-POWERSHELL-GCLOUD-QUOTING-AND-EDGE-V23-01",
    "title": "Edge Shield Geocode v=2.3 語系快取升版與 Windows PowerShell gcloud 逗號參數單引號防拆解契約 (AD-299)",
    "content": "cloudflare/edge-shield/worker.js /api/geocode/search 快取鍵升版為 v=2.3 並以 locale 隔離，凡變更 Geocode 語系契約必嚴守 Cloud Run 直打驗收（避開舊 v=2.2 7 天快取）-> 手動 wrangler deploy -> Git Push Vercel。在 Windows PowerShell 5.1 執行 gcloud run deploy 時，凡含逗號參數（如 --startup-probe=httpGet.path=/health,httpGet.port=8080,...）必以單引號完整包覆，防止 PowerShell 將逗號拆為陣列空格致探針請求錯誤路徑 404。"
  },
  {
    "domain": "map_webgl",
    "type": "FAILED_PATH",
    "id": "FP-172",
    "title": "OpenMapTiles 假英文 name_en 短路、name:nonlatin 砍字、空字串穿透 coalesce 與 liberty 衛星誤插 Index 61 陷阱 (FP-172)",
    "content": "OpenMapTiles name_en 實為 COALESCE(name:en, name) 置於 name:latin 前會 100% 短路；name:nonlatin 暴力刪英數毀損台北 298/首爾 528 店名；MapLibre coalesce 不跳過空字串 '' 會令 name:en:'' 蒸發路名；FullscreenMapModal 衛星層誤插首個 symbol 層（liberty Index 61 無字箭頭）會被 Index 63-84 橋樑與 3D 建築遮蓋，必插首個具 text-field 之 symbol 層（Index 88）前。"
  },
  {
    "domain": "map_webgl",
    "type": "FAILED_PATH",
    "id": "FP-173",
    "title": "@vis.gl/react-maplibre reuseMaps 同步 ref===null、setProps 忽略 globalState、isStyleLoaded 載磚誤判與 cross-region 漏接虛線陷阱 (FP-173)",
    "content": "Maplibre.reuse() 於 createRef 前同步觸發 onLoad 致 mapRef.current===null；setProps() 不響應 globalState prop；未載入前呼 setGlobalStateProperty 直拋 Style is not done loading. 而 isStyleLoaded() 於載磚/404 期間誤判 false（必改 getGlobalState?.()?.lang===lang 早退 + Boolean(map.getStyle?.()) + bindMapRef callback ref）；將跨區 routeInfo.source 改為 'cross-region' 若漏同步 <Layer id='route-line'> 會使跨國虛線退化為粗實線。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-174",
    "title": "activeTrip?.total_days 恆為 undefined 回退 7、單測自造欄位盲區、月曆無日期變 Day 25 與樂觀縮短反彈陷阱 (FP-174)",
    "content": "GET /api/trips 缺 total_days 加單測 mock 捏造 total_days: 3 掩蓋全站 1-6 天顯示 7 天缺陷；DateTimePickers 硬鎖 Math.max(..., 5) 且無 start_date 時點擊 25 號直傳 onChangeDay(25)；有明確起迄日時將 daily_locations 計入天數會破壞 itinerary-view.tsx 0ms 樂觀縮短；Postgres 空白時間戳未經 normalizeDateYmd 會在 ExpenseDialog 產生畸形重複選項。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-175",
    "title": "生產 itinerary_items 無 private_owner_id 爆 42703、isdigit() 遇 Unicode 上標 '²' 崩潰與 fake_photon 固定參數回歸陷阱 (FP-175)",
    "content": "單測 FakeQuery.select(*_args) 忽略欄位名會放行不存在欄位（private_owner_id/user_id/total_days），上 Cloud Run 即爆 PostgREST 42703；Python '²'.isdigit() 為 True 但 int('²') 拋 ValueError 必加 isascii()；空白分隔 ISO 與倒置日期未共用 parse_trip_date_span 會繞過上界守衛；geocode_with_photon 於 zh 傳額外 kwargs 會擊毀 9 支固定參數哨兵測試。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-176",
    "title": "Windows PowerShell 5.1 未引號逗號拆解 gcloud --startup-probe 與 v=2.2 快取掩蓋線上驗收陷阱 (FP-176)",
    "content": "PowerShell 5.1 將未加單引號之 --startup-probe=httpGet.path=/health,httpGet.port=8080,... 逗號轉為陣列空格致探針打錯路徑 404 部署失敗；五雲發布 Step 1 若誤打 www.tabijiapp.com 會命中舊 v=2.2 7 天中文快取，必直打 Cloud Run 驗收後再手動 wrangler deploy (v=2.3)。"
  },
  {
    "domain": "map_webgl",
    "type": "TECHNICAL_DEBT_RESOLUTION",
    "id": "DEBT-MAP-FULLSCREEN-SATELLITE-01",
    "status": "RESOLVED",
    "commit": "9cf83cf"
  },
  {
    "domain": "offline_pwa",
    "type": "TECHNICAL_DEBT_RESOLUTION",
    "id": "DEBT-SW-TRACKED-FILE-SYNC-01",
    "status": "RESOLVED",
    "commit": "9cf83cf"
  }
]
```
