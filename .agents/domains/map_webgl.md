# 領域知識庫：圖形、地圖與 WebGL (map_webgl)

> **所屬領域**: MapLibre GL JS, WebGL Canvas, 3D Globe, 大圓航線, 手勢隔離, CSP Worker

## 🏛️ 架構決策 (Decisions)
- **MapLibre 四語標籤鏈、亮色和紙底圖對齊與站點雙點同步契約 (AD-325)**: frontend/lib/map-localization.ts 必維護 zh/en/ja/ko 四語標籤鏈（JA_PRIMARY_EXPR/KO_PRIMARY_EXPR 保留本地繁中路牌對照）。/pt/[slug] 採用亮色 MAP_STYLES.VECTOR (liberty) 對齊和紙表面，於 onLoad 透過頂層 collapseCompactAttribution 折疊緊湊版權列（合規 React Compiler）；巷弄步標僅在 zoom >= 16.5 條件掛載（避開 MapLibre Marker._evaluateOpacity 覆寫外層透明度）且同座標必做微偏移；點選步行起點時必同步 scrollIntoView 捲回地圖、執行雙點 fitBounds([anchor, venue]) 並清除 activeStepNumber。

- **MapLibre v6 transformStyle + global-state 旅遊雙語 Local Gloss、OpenMapTiles 實測欄位鏈與 bindMapRef 契約 (AD-296)**: maplibre-gl >= 6.22.0 已原生內建 BiDi 雙向排版與複雜文字塑形（嚴禁引入已廢棄且違 CSP worker-src 'self' 之 mapbox-gl-rtl-text）。全站 4 支地圖統一以模組常數 transformStyle={localizeOpenFreeMapStyle}（離線 100% 可切）+ global-state lang + useMapLanguageSync 回傳之 bindMapRef callback ref 同步；syncMapLanguage 必先以 getGlobalState?.()?.lang === lang 做 O(1) 早退，再以 Boolean(map.getStyle?.()) 判 style._loaded（禁依賴載磚中翻 false 之 isStyleLoaded()）。標籤鏈採 case 非空 buildNonEmptyTagChain（防空字串 '' 短路）：zh 為 name:zh-Hant -> name:zh -> name -> name:en -> name:latin；en 為 name:en -> name:ja-Latn -> name:ko-Latn -> name:latin -> name（徹底棄用砍字 name:nonlatin 與假英文 name_en）；點狀層採純小字無括號 Local Gloss（font-scale 0.82、\u2068/\u2069、collator 去重）、線狀層單行；isLocalizableNameLayer 保護 3 個 ref 公路盾牌；FullscreenMapModal 固定 MAP_STYLES.VECTOR 且將 satellite-layer 插於首個具 text-field 之 symbol 層（liberty Index 88）前；DayMap isStraightLine 必涵蓋 'straight-line' 與 'cross-region'。

- **全天總覽路線跨海守衛、FOSSGIS Valhalla Polyline6 備援與 14 天邊緣快取契約 (AD-267)**: route.py 採合規 UA + WeakKeyDictionary Singleflight + 429 熔斷 + 分引擎獨立節流鎖（OSRM 與 Valhalla 互不互卡 1s），導入免 Key FOSSGIS Valhalla（Polyline6 1e-6 精度）備援，嚴禁將 straight-line 降級結果寫入 600s 快取，並於 edge-shield 啟用 /api/route SHA-256 14 天邊緣快取（僅快取真實道路結果）。MultiDayMasterMap.tsx 必套用跨海/超長途站點守衛、優先載入 selectedDay、單日超時 15s、過濾 lng===0、將 Ref 更新移入 useEffect 並於行程變更時清除陳舊 roadRoutesByDay。

- **跨區確認座標保真（WYSIWYS）、外國/跨城自洽驗證與弱子字串拒寫契約 (AD-261)**: CreateItemRequest 支援 preserve_coords: bool = False，當前端 POIPreviewCard / BatchPOIPreviewCard 已視覺呈現有效座標或 ActivityEditModal 屬手動/搜尋/地圖解析座標時帶 preserve_coords=true，跳過單筆鎖國覆寫（但對無外國自洽線索之 HOMONYM_GUARD_KEYS 撞名地標仍強制自癒）。verify_and_heal_itinerary_coords 必納入 notes 與 address 並執行 is_self_consistent_foreign_place(..., allowed_countries)（攔截文字提母體國家卻帶外國座標之矛盾分店、排除裝飾性「の」與「大阪燒/廣島燒」料理尾詞）、is_self_consistent_explicit_city_place(...)（保護同國跨城明確城市景點，同時維持無城市線索單點幻覺攔截）與 _is_weak_out_of_country_match（於剝除空白前切分拉丁 token，拒絕短子字串誤撞覆寫有效原座標）。

- **地圖搜尋真實視口偏置、競態序列鎖、L1 AND 精確過濾與 L2-1 宏觀分流契約 (AD-246)**: 前端所有地圖與表單搜尋入口一律省略 limit (嚴禁傳 limit: null) 與硬 bbox，lat/lng 直取 mapRef.getCenter()；必配 AbortController + 單調 requestSeqRef + selectedQuery state + INCOMPLETE_ZHUYIN_RE 早退 (不阻斷 Android Gboard 英文 isComposing)；L2 回應以 [...rawResults] 為主、去重後 localMapped 附尾，去重統一採 (normOsmType, osm_id) + 同名 <50m。useLocalGeocode.ts 強制 combineWith: 'AND'、空白/CJK 邊界 bigramTokenize 與同步 10 個日文新字體。點擊結果採 L2-1 智慧分流：isMacroGeoResult(r) 時僅在 isUsableMacroExtent (0.002° <= span <= 45° 擋跨洋領地) 通過才 fitBounds(..., { bearing: 0, pitch: 0 })，否則質心 flyTo 且不開啟 POIDetailDrawer；僅具體 POI 插紅針開抽屜。

- **地圖搜尋 L1 本地結果保底與多供應商競速 POI 備援契約 (AD-229)**: DayMap 與 FullscreenMapModal 在觸發 L2 雲端 debounce 請求當下及 catch 失敗回退時，必須保留並回寫本地秒回清單 localMapped，嚴禁執行 setResults([]) 洗白已有結果。後端 /api/poi/nearby 禁止單依賴 Overpass，必須以主供應商短時限並行 Photon / Wikipedia / Nominatim 競速保底。

- **Zero-Dictionary Dynamic Segment Naming & Action Noise Disambiguation**: Corridor segment naming follows a 4-tier zero-dictionary hierarchy: known_city_anchors -> GLOBAL_CITY_ANCHORS -> LANDMARKS_DB -> POI token co-occurrence analysis, generating clean 'A -> B' labels for unindexed global routes (e.g. Lima -> Cusco). Transit bridge items without coordinates automatically anchor to origin segment center, while action noise items (check-in, rest) with out-of-country coordinates are purged.

- **Transit Corridor K-Partitioning & Cluster Support Guard**: On transit corridor days (e.g. Shinkansen 500km, island flight 260km), verify_and_heal_itinerary_coords must partition items into K chronological segments using spatial jump detection (>80km). Jumps only split if supported by Invariant 1 (explicit transit splitter category/keyword, local cluster density MinPts >= 2, or known city hit), preventing single-point AI coordinate hallucinations from bypassing outlier defense. Subclusters compute independent medians and output additive type: 'transit_corridor' and segments: [].

- **Self-Bootstrapping Spatial Proximity Bias for Markdown Import**: In parse_markdown (/api/ai/parse-md), when trip title is generic (e.g. '5天4夜自由行'), proximity bias MUST dynamically bootstrap (bias_lat, bias_lng) from the first successfully resolved item coordinate to anchor subsequent geocoding queries and eliminate global coordinate drift.

- **Cross-Component FlyTo Event Bus**: Component-level location previews must dispatch tabidachi:map-flyto custom events with bounded lat/lng rather than opening external map windows.

- **In-Card MiniMap Lightweight Tile Rendering**: Chat POI preview cards must use Web Mercator tile URL calculations (https://server.arcgisonline.com/.../15/{y}/{x}) instead of initializing full WebGL MapLibre instances to prevent GPU memory pressure.

- **Mapterhorn 3D DEM Maxzoom Coverage Trade-Off (Pending Code Implementation)**: Mapterhorn TileJSON returns `maxzoom: null` (defaulting MapLibre to 22). Live tile probing (`2026-12-14`) confirms Japan now serves z14–z16 (`Tokyo` z12–z16 / `Kyoto` z13–z14 HTTP 200), whereas `Taipei`/`Seoul`/`Bangkok` still return `404` at z13+. Note: `day-map.tsx` & `constants.ts` have NOT yet injected explicit `maxzoom: 12` (open trade-off between silencing TW/KR/TH z13+ 404s vs keeping JP z14–z16 DEM detail; `maplibre-gl@6.22.0` `#9198` prevents trailing 404s from stalling `idle`).

- **Controlled Wave C Upgrade for MapLibre GL (`6.23.1`) and Standalone Verification Rule**: MapLibre GL has been upgraded from `6.22.0` to `6.23.1` (incorporating `#9393`/`#9360` GPU/GC memory leak fixes across all 5 maps, `-17.8 KB` worker slimming to `506,788 B`, 3D Globe/terrain/attribution fixes, and `#9331` `__proto__` hardening, on top of `6.22.0`'s `#9161`/`#9207`/`#9223`). Never blindly bulk-upgrade major map or UI dependencies in Dependabot without standalone sandboxed verification and checking `@vis.gl/react-maplibre` + `style-spec` symbol parity.

- **MapLibre 宣告式圖層拓撲優先原則**: JSX 必須依物理由底至頂排列。禁止 beforeId 指向未宣告同級圖層。
- **CSP Web Worker 同源實體版號檔名管線標準化**: 透過 `frontend/scripts/copy-maplibre-worker.mjs` 讀取 `maplibre-gl/package.json` 版號並輸出實體版號檔名至 `public/maplibre/maplibre-gl-worker-<version>.mjs`（自動清除舊版 worker 與 `*.map` 殘留、剝除懸空 `//# sourceMappingURL=...` 防 DevTools 404，並跳過 0-byte `maplibre-gl-shared.mjs`）；版號必於建置期經 `frontend/next.config.mjs` `env.NEXT_PUBLIC_MAPLIBRE_VERSION` 內聯（嚴禁前端直接 `import ... from "maplibre-gl/package.json"` 洩漏整份 6.7KB JSON 至客戶端 chunk），由 `frontend/lib/maplibre-worker.ts` 統一呼叫 `setWorkerUrl("/maplibre/maplibre-gl-worker-<version>.mjs")`（嚴禁使用 `?v=` query，避免 Serwist `PrecacheRoute` 離線快取未命中，同時防範 Cloudflare 4h `/sw.js` 快取與 `skipWaiting + clientsClaim` 切換期引發之 `#9268` `_mult` 版本錯配崩潰）。
- **WebGL Canvas 與浮動手勢雙向硬體隔離**: 容器使用 transform-gpu will-change-transform，拖曳節點宣告 willChange 動態切換，杜絕主執行緒 Layout Reflow。
- **景點抽屜容器內錨定原則**: isInternal={true} 模式將抽屜錨定於地圖內部 (absolute bottom-0)，不破壞全域 Header。
- **大圓航線球面線性插值 (Slerp)**: 跨天長途移動以 geo-multi-day.ts 進行球面插值，色彩池映射天數。
- **跨 Major 雙套件相容升級鎖**: 跨主版本（major）升級 `react-map-gl` (`@vis.gl/react-maplibre`) 或 `maplibre-gl` 時必同步驗證相容性；同主版本內 minor/patch 升級（因 `@vis.gl/react-maplibre@8.1.3` 已改用公開 getters 而非已於 MapLibre v6 移除之內部 `map.transform`）可依上條規則於獨立沙盒驗證並核對 `style-spec` 符號後單獨升級（如 `5f442f7` 升級 `maplibre-gl@6.22.0`、Wave C 升級 `maplibre-gl@6.23.1`）。
- **多日與口袋地圖 2D 平面 Mercator vs 單日／全螢幕 Globe 投影分工守則**: `MultiDayMasterMap`（預設 `isGlobe = false`）與 `PoiPoolMap` 維持 2D Mercator 避免跨城拖曳拉扯；`DayMap` 與 `FullscreenMapModal` 預設 `projection="globe"`，並由 `maplibre-gl@6.22.0`（`#8544`/`#9207`/`#9223`）修復地平線外圍反向拖曳、Globe 過渡懸浮與背面 Marker 穿透問題。
- **3D 地形拖曳高程凍結與貼地吸附**: DEM 地形啟用時相機暫時凍結，手放開時平滑化消除微幅跳動。
- **地圖控制膠囊呼吸降敏架構**: 靜止 3 秒進入 25% 晶透幽靈態，觸控或拖曳瞬間喚醒至 100%。

## 🛡️ 踩坑記錄 (Failed Paths)
- **Mapillary 205 巷盲區、OSRM 打假後驛站、dark 路名不可讀與 Marker._evaluateOpacity 覆寫陷阱 (FP-208)**: Mapillary 50m 首圖在 205 巷實為 48.4m 外建國電腦街且有雙 WebGL FP-001 風險；FOSSGIS OSRM 實測後驛站（23.1 分）最遠而民族站（10.5 分）/高雄車站（10.9 分）最近；OpenFreeMap dark 路名 #504e4e 暗夜難讀且 dark/fiord 皆無 poi_transit；MapLibre AttributionControl({ compact: true }) 預設展開遮擋 20% 行動地圖；MapLibre Marker._evaluateOpacity() 每次縮放平移皆將外層標記 opacity 改回 1（且預設 activeStepNumber=1 使步標常亮），必改條件卸載＋預設 null。

- **@vis.gl/react-maplibre reuseMaps 同步 ref===null、setProps 忽略 globalState、isStyleLoaded 載磚誤判與 cross-region 漏接虛線陷阱 (FP-173)**: Maplibre.reuse() 於 createRef 前同步觸發 onLoad 致 mapRef.current===null；setProps() 不響應 globalState prop；未載入前呼 setGlobalStateProperty 直拋 Style is not done loading. 而 isStyleLoaded() 於載磚/404 期間誤判 false（必改 getGlobalState?.()?.lang===lang 早退 + Boolean(map.getStyle?.()) + bindMapRef callback ref）；將跨區 routeInfo.source 改為 'cross-region' 若漏同步 <Layer id='route-line'> 會使跨國虛線退化為粗實線。

- **OpenMapTiles 假英文 name_en 短路、name:nonlatin 砍字、空字串穿透 coalesce 與 liberty 衛星誤插 Index 61 陷阱 (FP-172)**: OpenMapTiles name_en 實為 COALESCE(name:en, name) 置於 name:latin 前會 100% 短路；name:nonlatin 暴力刪英數毀損台北 298/首爾 528 店名；MapLibre coalesce 不跳過空字串 '' 會令 name:en:'' 蒸發路名；FullscreenMapModal 衛星層誤插首個 symbol 層（liberty Index 61 無字箭頭）會被 Index 63-84 橋樑與 3D 建築遮蓋，必插首個具 text-field 之 symbol 層（Index 88）前。

- **Turbopack 前端直引 maplibre-gl/package.json 外洩 6.7KB 元資料進瀏覽器 Chunk 陷阱 (FP-169)**: 在前端模組直接 import maplibrePkg from 'maplibre-gl/package.json' 僅取 .version 時，Turbopack 不會 tree-shake JSON 鍵值，會把含 devDependencies 與建置腳本之整份 6.7KB JSON 序列化進瀏覽器 bundle；必於 next.config.mjs 建置期讀出並透過 env.NEXT_PUBLIC_MAPLIBRE_VERSION 內聯純字串。

- **單筆新增景點無條件鎖國自癒覆寫有效跨區座標與短子字串模糊撞名陷阱 (FP-133)**: POST /api/trips/items 未傳 notes/address 且無座標確認旗標，在台北行程加入大阪「北海 -HOKKAI- お初天神店」(34.7024, 135.5002) 時遭 verify_and_heal_itinerary_coords 以 country='TW', strict=True 鎖國重搜，Photon 僅憑「北海」二字模糊撞到台灣新北 (25.0395, 121.4247) 並靜默覆寫原座標。必須同時落實 preserve_coords 保真、外國/跨城文字座標自洽檢核與低相關度短子字串拒寫防線。

- **公用 Photon 漢字 Edit-Distance 跨海誤配、scale 反轉與跨洋 fitBounds 幾內亞灣陷阱 (FP-112)**: 公用 photon.komoot.io 未啟用 zh 語言包，裸查「東京車站」會因 Lucene Fuzziness(AUTO) 改 1 字誤中屏東「東海車站」，裸查「慕尼黑/首爾」遭台灣同名餐廳劫持；location_bias_scale=0.9 實為 90% 全球重要度權重導致台北搜 Starbucks 飛去美日；法國 (350.7°)/美國 (360°)/紐西蘭 (358.4°) 含海外領地之 extent 直接呼叫 MapLibre fitBounds 會使鏡頭退至非洲幾內亞灣 zoom:0，必須經 isUsableMacroExtent (<=45°) 過濾後退回本土質心 flyTo。

- **MapLibre 3D DEM Pitch 404 Cascade from TileJSON Null Maxzoom**: Symptom: Tilting map camera pitch >= 30 deg in non-high-res regions (e.g. Taipei/Seoul/Bangkok; Japan Tokyo/Kyoto now has z14–z16) floods console with GET tiles.mapterhorn.com/{z}/{x}/{y}.webp 404 (Not Found) because TileJSON `maxzoom` is null (defaulting to 22). Note: `day-map.tsx` still relies on TileJSON (`maplibre-gl@6.22.0` `#9198` prevents trailing 404s from blocking `idle`); set explicit `maxzoom: 12` if silencing regional 404s is prioritized over JP z14–z16 DEM detail.

- **FP-001 (圖形與地圖渲染)**: 雙 WebGL Context (Liquid Glass + MapLibre) 導致 iOS Safari 拋出 WebGL Context Lost 崩潰。改以純 CSS backdrop-blur 交付。
- **FP-002 (MapLibre 相機排程競爭)**: 連續呼叫 easeTo 與 fitBounds 導致後者掐斷前者。必須在 fitBounds options 顯式注入 bearing: 0, pitch: 0。
- **FP-003 (離散生命週期)**: 禁止在 onMove 中綁定 React state，改以 onMoveStart / onMoveEnd 接管。
