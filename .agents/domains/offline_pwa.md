# 領域知識庫：離線架構與 PWA 快取 (offline_pwa)

> **所屬領域**: Service Worker (Serwist), IndexedDB (idb-keyval), Cache Storage, PWA Standalone

## 🏛️ 架構決策 (Decisions)
- **OpenFreeMap 不可變時間戳 .pbf CacheFirst、API 首位鎖死、Worker immutable、SW Gate 5 與 CF /sw.js 零空窗契約 (AD-339)**: frontend/lib/sw-routing.ts isImmutableOpenFreeMapTileRequest() 必嚴驗 !sameOrigin、GET、https:、精確 host tiles.openfreemap.org、空埠、空 query 與線性 O(1) 正則 /^\/planet\/\d{8}_\d{6}(?:_[a-z0-9]{1,8})?\/\d{1,2}\/\d{1,7}\/\d{1,7}\.pbf$/（全球通用；tiles.mapterhorn.com 不在 map-tiles-immutable 內）。frontend/app/sw.ts 必將 isSensitiveOrDynamicApiRequest (NetworkOnly) 置於 runtimeCaching Index 0，並以 map-tiles-immutable (CacheFirst, 30d, 500 筆, statuses:[200], purgeOnQuotaError:true) 優先於可變 map-tiles (NetworkFirst, 4s)；sw-security-hygiene-sentinel.test.ts Gate 5 必驗證編譯後 public/sw.js self.__SW_MANIFEST 僅含唯一當前 maplibre-gl 版號 Worker（6.23.1 剝除 sourceMappingURL 後為 506,787 B，距 >500,000 哨兵僅餘 ~6.8 KB）。frontend/next.config.mjs 僅對 /maplibre/maplibre-gl-worker-:version(...).mjs 加 Cache-Control: public, max-age=31536000, immutable（保 5 條安全標頭且絕不匹配 /sw.js）。MapLibre Worker 升版後因 www/sw.js 具 Cloudflare max-age=14400 (4h) 而 .mjs 為 DYNAMIC（updateViaCache:'none' 不繞過 CF），Vercel READY 後必比對雙網域 /sw.js ETag 並對 Cloudflare 單 URL 清除 https://www.tabijiapp.com/sw.js。layout.tsx 於雙 splash preload 後加入 crossOrigin='anonymous' preconnect 與 dns-prefetch 至 https://tiles.openfreemap.org。

- **零 public/ 向量合作商標、雙軌 OG 圖床管線與圓角分頁 Favicon 治理契約 (AD-326)**: 嚴守 AD-312 禁止將合作商標或照片寫入 frontend/public/（免膨脹 Serwist Precache）：將合作商標追蹤為前後端共用純向量模組（如 lib/partners/fumu-logo-data.ts），同步供應 React SVG、2D Canvas PNG（0 CORS 汙染）與 Next.js SSG app/pt/[slug]/opengraph-image.tsx (1200x630)、twitter-image.tsx、icon.tsx (64x64)，並於子路由 generateMetadata() 顯式覆寫 icons 防根版面覆蓋。雙軌 OG：頁內圖走 cloudinary-proxy (AVIF/WebP)，外部社群 OG 必走 SSG opengraph-image.tsx 或直連 Cloudinary JPEG (f_jpg)。根 app/layout.tsx 必設 metadataBase: new URL('https://www.tabijiapp.com')，以 4x 超採樣 22% 圓角透明外緣多尺寸 app/favicon.ico (16-256px) 取代預設圖示並自 metadata.icons.icon 移除方形 /icon-192.png，同時維持 public/icon.png 與 apple-touch-icon 方形供 OS 遮罩。

- **雙軌零成本國定假日 SSOT 與獨立 Cloudflare Workers Static Assets 交付契約 (AD-312)**: 全球國定假日採雙軌零成本 SSOT：Cloud Run 內嵌 holidays>=0.111,<1.0 負責 AI 0ms 記憶體查表與本機/預覽 API，生產前端由獨立 Cloudflare Workers Static Assets Worker（tabijiapp-static-holidays，run_worker_first=false，精準綁定 tabijiapp.com 與 www.tabijiapp.com 之 /api/travel-data/holidays/*，每月 GitHub Actions 自動發布 4,064 檔）直接分發以達成 0ms CPU、無限免費請求與 0 次喚醒 Cloud Run。嚴禁將預生成靜態 JSON 寫入 frontend/public/（會觸發 build-sw.mjs globPatterns public/**/* 撐爆 iOS Safari Serwist Precache）。

- **MapLibre 實體版號 Worker 與 Serwist PrecacheRoute 禁 ?v= 查詢參數契約 (AD-292)**: 因 sw.ts 啟用 skipWaiting: true + clientsClaim: true、Cloudflare 對 www/sw.js 設 4h 快取，且 Serwist PrecacheRoute 僅忽略 utm_*/fbclid，MapLibre Worker 嚴禁使用 ?v=<version> 查詢參數（會導致離線 100% Precache Miss）；必由 copy-maplibre-worker.mjs 輸出實體版號檔名 /maplibre/maplibre-gl-worker-<version>.mjs、跳過 0-byte shared.mjs、清除舊檔與 *.map 並剝除檔尾懸空 //# sourceMappingURL=...，同時於 next.config.mjs 建置期以 env.NEXT_PUBLIC_MAPLIBRE_VERSION 內聯版號（禁前端直引 maplibre-gl/package.json 洩漏 6.7KB JSON）。

- **Service Worker /go/* 雙層隔離與凍結字面量契約相容法則 (AD-289)**: 同源 /go 與 /go/* 轉址路徑必須同時於 frontend/lib/sw-routing.ts 列入 NetworkOnly 並排除於 isNavigationFallbackRequest，且於 frontend/app/sw.ts 全域 fallbacks 保留字面量 request.destination === 'document' 並串接 && isDocumentFallbackAllowed(request, self.location.origin)（Serwist HandlerDidErrorCallbackParam 僅傳 request/event/error/state，且兩支凍結測試斷言該字面量）。任何 sw.ts / sw-routing.ts 或預快取靜態資產結構（如 MapLibre 實體版號 Worker 檔名）異動後必執行 `node ./scripts/copy-maplibre-worker.mjs && node ./scripts/build-sw.mjs` 重建 `frontend/public/sw.js`（僅變動 `gitRev` 短 SHA 雜訊時才還原不提交）。

- **Service Worker 生產零 Source Map 暴露與 4h 邊緣快取驗收守門契約 (AD-276)**: frontend/scripts/build-sw.mjs 必須於 esbuildOptions 顯式設定 sourcemap: false、檢查 if (!res.ok) throw、跳過任何 .map 資產、剝除輸出內容中之 //# sourceMappingURL=... 註解，並於輸出前清除殘留之 public/sw.js.map 與 .vercel/output/static/sw.js.map；frontend/public/sw.js.map 嚴禁納入 Git 版控且須列於 .gitignore，由 sw-security-hygiene-sentinel.test.ts Gate 5 永久鎖死。驗證線上 www/sw.js 更新須考量 Cloudflare 4h (max-age=14400) 快取並比對 cf-cache-status 與 .vercel.app/sw.js。

- **跨頁共用外部封面 <Image unoptimized> 對稱與 SW StaleWhileRevalidate 守則 (AD-242)**: 凡首頁 (TabijiHomeDashboard/TripList) 已以直連 URL + unoptimized 渲染並快取之外部封面圖，次級視圖 (TripSettingsView、TripDialogs) 必須對稱加上 unoptimized，避免產生 /_next/image?url=... 異質請求造成 Vercel 額度雙耗與離線設定頁破圖。同時 sw.ts 之 trip-external-images 應維持 StaleWhileRevalidate，禁止貿然改為 CacheFirst 以免破壞無 CORS 外部圖離線快取或觸發 Safari 7MB Opaque 配額膨脹。

- **官方展示頁（/official/*）隔離 PWA 安裝提示與即時聊天助手**: 官方入口頁面採同源子路徑部署時，必須依 usePathname() 嚴格隔離 PWA 安裝橫幅與即時聊天懸浮鈕，兼顧渲染層與 Effect 層雙重防守。Next.js 16 下使用 usePathname() 的客戶端元件外層必須以 Suspense fallback={null} 包裹以確保靜態編譯合規。

- **SW 網域白名單精確比對與推播導引安全淨化**: 網域白名單比對嚴禁使用 .hostname.includes()，必須採用 host === domain || host.endsWith('.' + domain) 以防禦次級域名偽造（CWE-20）。Web Push 導引連結必須封鎖反斜線、ASCII 控制字元與跨源跳轉，非安全路徑強制 fallback 至 /。

- **SW 排除規則須涵蓋無尾斜線 API 路徑；所有 /api/* 一律 NetworkOnly**: CacheStorage 只依據 URL 匹配而不檢查 Header。若 SW 僅排除帶尾斜線的 /api/trips/，而前端發起 /api/trips，會導致共用裝置在切換帳號或離線時吐出前一位使用者的快取資料。所有 /api/* 必須一律設為 NetworkOnly，離線寫入與本機持久化完全委任 IndexedDB 與 SyncQueue。

- **Cloudflare Worker Proxy Dynamic Binding with Native Cloudinary CDN Fallback**: Image optimizer urls must dynamically resolve NEXT_PUBLIC_CLOUDINARY_PROXY_HOST falling back to active worker 'cloudinary-proxy.ryanpig228.workers.dev'. If disabled or unresolvable, it must fallback to official Cloudinary native dynamic URL transforms (.../image/upload/w_xxx,c_limit,f_auto,q_auto/...) to prevent Serwist Service Worker 'no-response' unhandled crashes.

- **Outbox 401 Physical Freeze and Dequeue Protection**: When useBackgroundSync encounters a 401 Unauthorized during mutation replay, it must immediately call SyncEngineControl.pause() and break out of the replay loop without incrementing retryCount and without dequeuing the mutation.

- **Shared Device Dual-Key L0 Storage Isolation**: All local-first snapshots containing private or desensitized entries must be partitioned with composite keys formatted as [module]_[tripId]_[userId] in localStorage and IndexedDB to eliminate cross-account leakage on shared tablets.

- **Service Worker 構建路徑絕對化**: 靜態資產掃描以模組目錄 import.meta.url 為錨點解析絕對路徑，確保建構確定性。
- **輕量化離線原則**: 立足於專案既有 serwist、idb-keyval 與 SWRConfig provider 模式，以最小增量完成離線閉環。
- **動脈與靜脈讀寫分流架構**: GET 查詢走 SWR 快取，突變請求走 BackgroundSync 離線重試，兩者物理隔離。
- **PWA 帶參冷啟動導航防線**: app-shell-navigation 宣告 matchOptions: { ignoreSearch: true } 且逾時緊縮至 2s，確保離線 100% 命中 App Shell。
- **行程上下文離線防自我抹殺雙守衛**: isDefinitelyOnline && !isError 雙重核驗，只有確實在線且無錯誤才允許清空行程。
- **SWR ES6 Proxy 防抖持久化**: 以 ES6 Proxy 攔截 SWR 成功寫入，1500ms 防抖自動序列化持久化至 IndexedDB tabidachi_swr_persisted_cache。
- **推播分頁喚醒與內部事件廣播**: 推播點擊使用 client.focus() 喚醒，並以 postMessage 內部廣播 TABIDACHI_PUSH_NAVIGATE 平滑切換。
- **外部圖片快取容量解鎖**: 上限擴充至 300 張 (~30MB)，Cloudflare Worker 反向代理注入 Access-Control-Allow-Origin: * 防止 Safari Opaque 填充爆炸。
- **Precache 動靜態資產解耦**: 嚴禁將 Next.js 動態 Chunks 放進 install Precache，動態資源 100% 交由 runtimeCaching CacheFirst 接管。
- **Service Worker 絕不回傳 Response.error()**: Navigation Fallback 提供內聯 Zero-JS 物理 HTML/CSS 骨架，根絕瀏覽器斷網小恐龍。
- **WebKit 註冊快取隔離**: 註冊顯式指定 { updateViaCache: 'none' }，切斷內部 HTTP 緩存干擾。
- **Service Worker Ready 硬逾時防護**: 封裝 getReadyServiceWorker(timeoutMs=5000) 搭配 Promise.race，防止未就緒時無限期死鎖。
- **冷啟動零閃爍夜幕協調防線**: manifest.json 與 themeColor 鎖定為 #162832，硬骨架透過 standalone 媒體查詢自適應，水合掛載時無縫交棒。

## 🛡️ 踩坑記錄 (Failed Paths)
- **maplibre-worker.ts 先剝字元誤轉版號、尾點合成 ..mjs、CF 4h /sw.js 切換窗與 SW NetworkFirst 拖慢不可變瓦片陷阱 (FP-224)**: resolveMapLibreWorkerVersion() 若先移除非法字元再驗正則會把 '6.23.1-rc?v=1' 誤轉成 '6.23.1-rcv1' 而未回退安全版號，寬鬆 prerelease 正則更會放行尾點 '6.23.1-rc.' 拼出 ..mjs。另 www/sw.js 受 Cloudflare max-age=14400 4h 快取而 .mjs 屬 DYNAMIC（updateViaCache:'none' 不繞過 CF），升版 MapLibre Worker 未單 URL 清除 CF /sw.js 會令新訪客 SW install 404；sw.ts 將整個 tiles.openfreemap.org/* 走 NetworkFirst 會讓帶時間戳之不可變 .pbf 每次重開仍越洋重問新加坡（372-682ms），且實體版號 Worker 缺 immutable 標頭會於升版冷啟額外卡頓 1.01s。

- **cloudinary-proxy 擋爬蟲、根 metadata.icons 蓋掉子 icon.tsx、缺 metadataBase 與方形 PNG 蓋圓角 .ico 陷阱 (FP-209)**: cloudinary-proxy 對外部社群爬蟲回 403 且僅吐 AVIF/WebP；根 app/layout.tsx 顯式 metadata.icons 會靜默覆蓋子路由 app/pt/[slug]/icon.tsx（必於子路由 generateMetadata() 顯式覆寫）；缺 metadataBase 使 /official OG 指回 http://localhost:3000；metadata.icons.icon 同時列方形 /icon-192.png 與圓角 favicon.ico 時 Chrome 優先選方形 PNG；建立 app/icon.png 與既有 public/icon.png 衝突會觸發 Next.js 重複路由失敗。

- **Nager.Date 缺亞洲五國/2026 JP 漏日、caches.default 冷啟動與 public/ Serwist 爆倉陷阱 (FP-191)**: Nager.Date 對 TW/TH/MY/MO/AE 回 HTTP 204 且 2026/JP 漏 05-03 與 09-22；edge-shield caches.default 屬單機房暫存，遇 Cloud Run min-instances=0 冷 PoP 仍吃 1.5-4s 冷啟動且 Workers Free CPU 上限實為 10ms（非 50ms）；將 4,064 檔塞入 frontend/public/ 會被 build-sw.mjs globPatterns public/**/* 全部納入 Serwist Precache 撐爆 iOS Safari。

- **?v= 查詢參數破 Serwist PrecacheRoute 離線命中與 0-byte shared.mjs / 懸空 sourceMappingURL 404 陷阱 (FP-168)**: 對預快取 Worker URL 附加 ?v=<version> 會因 Serwist PrecacheRoute 未忽略 v 參數而在離線時 100% Cache Miss；另 maplibre-gl >= 6.13 之 shared.mjs 為 0 byte 且原樣複製 worker.mjs 會保留指向不存在 .map 之 //# sourceMappingURL=... 觸發 DevTools 404，必改實體版號檔名並剝除 sourceMappingURL。

- **Chrome 個人分頁快照殘留 tbj_rec_* 至子代理人日誌與 Unsplash crossOrigin 首載快取異常觀察 (FP-162)**: @mcp:chrome 實測若切至已登入固定測試帳號「個人」分頁並執行快照，會將 49 碼 tbj_rec_* 明文寫入孫層子代理人 Brain 目錄（如 294e47c4、2d5bc185），完測必切回行程首頁並於刪對話時複查清理整個子樹。另 Chrome 首次以 crossOrigin='anonymous' 載入預設東京 Unsplash 封面曾遇 net::ERR_FAILED，經 fetch(..., { mode: 'cors' }) 後即轉 200 並無污染輸出 canvas（疑與瀏覽器既有 no-cors 快取或 SW 互動有關），含真實行程匯出 PDF 時須確認封面圖穩定入檔。

- **Serwist BackgroundSync 路由漏傳 method 導致死路由與雙重排隊**: 在 Serwist 中註冊 BackgroundSync 插件若未顯式傳入 HTTP method，預設僅攔截 GET 請求，導致線上命中率 0% 且與前端本機 SyncQueue 邊界重疊。離線重試佇列必須保持單一權威源，嚴禁未經測試掛載空泛 SW BackgroundSync。

- **FP-007 (開發模式 SW 污染)**: npm run dev 預設阻斷 Service Worker 註冊以保護 HMR。測試離線走 npm run build && npm start。
- **FP-008 (退出意圖優先於實體訂閱)**: 實體訂閱退訂引入 push_opt_out 標記，偵測到退訂標記即便瀏覽器底層回傳訂閱，前端強制視為已退訂。
