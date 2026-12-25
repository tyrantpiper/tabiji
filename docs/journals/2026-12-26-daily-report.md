# Tabidachi 每日工程日報 (2026-12-26)

> **記錄區間**: `2026-12-25 12:07` ～ `2026-12-26 01:16` (UTC+8，涵蓋本跨日完整對話由商業研究、開工前資安對抗審核、`/pt/fumu` 建置與去 AI 化四語重構，到五雲正式發佈與全站品牌圖示治理)
> **涵蓋提交**: `791b32c..eeceee2`（共 **5 筆** 正式提交，異動 **49 檔**，`+9,110 / -134` 行）
> **發佈狀態**: Cloud Run (`antigravity-backend` Run `51816212245`)、Cloudflare `edge-shield` (Version `5298380f-1791-43fe-8a26-1bcc9b0115b9` + `PARTNER_ANALYTICS`)、Vercel Production (`www.tabijiapp.com`) 全數綠燈上線並實機通過；GitHub CodeQL **`0 open alerts`**；**6 大凍結檔 0 異動**；**0 DB Migration**；**`frontend/public/` 0 新增合作圖檔**。
> **確定性驗證門禁**:
> - `python scripts/validate_security_ledger.py` ➔ **PASS** (`659 targets: 332 remediated, 53 verified/unresolved, 274 dismissed/safe`，含本次歸檔之 `/pt/[slug]` 18 目標守恆閉環)
> - `python scripts/neural_seam_harness.py` ➔ **PASS** (`10/10` 神經縫隙完好)
> - Backend `pytest -q` ➔ **`1,918 passed, 5 skipped`**
> - Frontend `npx tsc --noEmit` (`0` 錯) / `npm run lint` (`0` 錯/`0` 警) / `npx vitest run` (**`161/161` 檔、`1,588 passed | 4 skipped`**，含 `partner-portal-sentinel.test.tsx` 26/26 與 React Compiler `err=0`) / `npm run build` (**PASS**)

---

## 軌道 A：人類高密度工程敘事 (Human-Readable Journal)

### 🟢 Features & Fixes

1. **商業可行性拷問、開源對照與台灣法規／高雄旅宿實證研究（零沉沒成本定調）**
   - 核實全球競品（Proxi、PamPam、Mapstr、Corner、Felt）、免費平台巨頭（Google Maps AI 清單、Instagram Map、Apple Maps Guides）與台灣前輩（Cafe Nomad、CAFFÈCOIN），確認「單體獨立咖啡店月費 SaaS」屬標準 Tarpit；改定調為 **「0 元 CAC 故事行銷（大五藥學系 × 浮暮咖啡 `/pt/fumu`）＋ 方案 B 拉新閉環 ➔ 14 天數據門禁 ➔ Phase 1 NT\$0 離峰 CPA 與免費集章護照 ➔ Phase 2 高雄風格旅宿 `hotel_map`」**。
   - 實測打假 3 項致命誤判：① Nominatim 查無 `復興一路205巷18號`（0 筆），Mapillary 50m 首圖實為 48.4m 外建國電腦街行車紀錄器；② FOSSGIS OSRM 實測 AI 草稿主打的後驛站 R12 是最遠車站（1,726m / 23.1 分），實為台鐵民族站（787m / 10.5 分）與高雄車站 R11（812m / 10.9 分）最近；③ 台灣《商品（服務）禮券定型化契約》禁止付費預購多店折扣券設效期且強制 1 年銀行履約保證（消保法 §56-1 罰 3–30 萬／按次 5–50 萬），NT\$0 無償折價券／免費集章則 100% 豁免；財政部線上勞務稅籍起徵點為月營收 NT\$50,000（貨物 NT\$100,000）。
   - 查證 2025–2026 交通部觀光署與高雄市觀光局數據：2025 高雄旅宿營收 **181 億元創歷史新高**（年增 +10.2%，六都第一）、外國客住宿年增 +14.61%（2026 前 9 月再攀至 **+17.49%**）、全年 109+ 場演唱會 163 萬人且 70%+ 跨區留宿，證實 Phase 2 高雄旅宿具「演唱會國內留宿客＋外國自由行客」雙重剛需。

2. **開工前 `/security-sentinel` 對抗審核與後端／邊緣全量強化（[`2943e49`](https://github.com/ryanpig228/travel-pwa/commit/2943e49)）**
   - 開工前針對方案 B 與 `/pt/[slug]` 執行獨立對抗審核（18 目標守恆：`15 CONFIRMED`、`2 DISMISSED`、`1 INCONCLUSIVE`），於實作階段 100% 落地全部 15 項實證修補（`PT-SEC-01..17`），並線上閉環 `PT-SEC-18`。
   - **方案 B 領取端點 (`backend/routers/partner_trips.py`)**：實作 `POST /api/trips/claim-partner`（`created_by="PARTNER"` 豁免免費 3 行程上限且隔離 `"SYSTEM"` 範例行程、後端白名單 `PARTNER_TRIP_TEMPLATES` 防偽、per-`(user_id, slug)` 非同步鎖＋Post-Insert Dedup 回滾＋`Idempotency-Key` 冪等、雙層限流 `uid:{sha256[:24]}` `10/min` + IP `120/min` 避開咖啡廳同 Wi-Fi 誤殺、支援 `lang: zh|en|ja|ko`、嚴守 **`PT-SEC-02`** 零寫入共享 Cloudinary 資產）。
   - **公開分享端點與孤兒回收強化 (`backend/routers/trips.py`, `backend/routers/gdpr.py`)**：`GET /api/trips/share/{public_id}` 補掛 `@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)`、改 `re.fullmatch(r"pub_[a-z0-9]{8}")` 堵 `\n` 繞過、硬化 `_is_safe_http_url()` 封殺 `https://@evil.com`／非法埠號／C0-C1 控制字元、NULL 安全 `sub_items` (`or []`) 與全形／零寬 `[PRIVATE]` 剝離；`leave_trip` 與 `gdpr.py` 擴充回收 0 成員 `PARTNER` 孤兒並前置刪除 `expenses` 防 FK `23503`。
   - **Cloudflare `edge-shield` 零後端歸因信標 (`cloudflare/edge-shield/worker.js`, `wrangler.jsonc`)**：新增 `PARTNER_ANALYTICS` (`tabiji_partner_events`) 綁定與 `POST /api/pt/event`（`<1ms` CPU、嚴格生產 `Origin` 白名單 `403`、`<=1024B` 串流即時 `reader.cancel()` `413`、`499` 中止防護、0 PII、0 具名 `export`、0 `TextDecoder`，4 語 `zh/en/ja/ko`＋`taxi_open`/`order_open`），線上實測 `403`/`204 Cloudflare-Worker-Active`/`413` 全過。

3. **Tabiji Partner `/pt/[slug]` 引擎、和紙選物折頁去 AI 化重構與外國客四語實戰（[`1a8e5c5`](https://github.com/ryanpig228/travel-pwa/commit/1a8e5c5)）**
   - **12 處零破壞主 App 隔離**：不拆 Route Groups、**0 修改 6 大凍結檔**（`app/page.tsx`、`manifest.json`、`pwa-install-prompt.tsx`、`app-client-layer.tsx`、`PublicTripView.tsx`、`sw.ts`）；於 `app/layout.tsx` 導入同級 `<Suspense><AppChromeRouteGate /></Suspense>`、原位保留 `<ServiceWorkerRegister />`、`TripProvider` 響應式路由守衛＋方案 B 自動領取閉環、`PwaHardSkeleton` `/pt*` 前置早退＋`try/catch`、`LanguageContext`/`HtmlLangSync` `/pt*` 豁免、`ThemeContext` Storage `try/catch`。
   - **徹底去 AI 垃圾化（「Tabiji 和紙選物折頁」）**：根除第一代藍黑漸層／螢光黃／24 顆膠囊／8 層毛玻璃／1,149 字雞湯與工程術語，同時主動避開第二代 AI 垃圾（`kill-ai-slop #08/#35` 奶油紙＋細襯線＋全大寫 Kicker）；實機（Chrome `390×844`）達成可見中字 **230 字**（砍 80%）、`.rounded-full` **1 顆**、`backdrop-blur`/`shadow-2xl`/`animate-ping` 全 **0**、Sticky 頂欄捲動 600px 恆定 `top: 0`。
   - **實體印刷四卡 × 四語外國客閉環 (`zh/en/ja/ko`)**：
     - `PartnerOfferSheet.tsx`：真透明 SVG 左右撕票缺口穿孔紙票＋`Asia/Taipei` 1Hz 即時鐘。
     - `PartnerPrescriptionCard.tsx`：0ms 純 HTML/SVG 205 巷街廓線稿紙袋卡（嵌入實圖提取之真實浮暮日落海浪向量 Logo）＋按需輸出 60.2 KB 扁平紙底 PNG（原 1.25 MB / 396ms 降幅 95%），移除 `select-none` 確保 iOS 長按存圖可用。
     - `PartnerTaxiCard.tsx`（給司機看大字卡＋`clipboard.ts` 老舊 WebView 安全降級）與 `PartnerOrderCard.tsx`（吧台雙層防斷字指讀點單卡：熱/冰、內用/外帶）。
     - `PartnerSpatialMap.tsx` ＋ `map-localization.ts`：亮色 `MAP_STYLES.VECTOR` 四語路牌（保留本地繁中路牌）、`onLoad` 折疊 `(i)` 版權、點站點自動 `scrollIntoView`＋雙點 `fitBounds([anchor, venue])`、`zoom >= 16.5` 條件掛載巷弄 1–3 步標記。

4. **全站品牌圖示、社群分享縮圖與圓角分頁 Favicon 治理（[`3a3a8a7`](https://github.com/ryanpig228/travel-pwa/commit/3a3a8a7), [`3c55fb7`](https://github.com/ryanpig228/travel-pwa/commit/3c55fb7), [`eeceee2`](https://github.com/ryanpig228/travel-pwa/commit/eeceee2)）**
   - 將真實浮暮日落海浪 Logo 經 OpenCV 輪廓追蹤平滑化為純向量資料 `lib/partners/fumu-logo-data.ts`（0 寫入 `frontend/public/`），同步供應頁首 SVG、紀念卡 Canvas PNG 與 Next.js SSG `app/pt/[slug]/opengraph-image.tsx`（1200×630，58.7 KB）、`twitter-image.tsx` 與 `icon.tsx`（64×64，2.1 KB），並於 `app/pt/[slug]/page.tsx` `generateMetadata()` 顯式覆寫 `icons` 防止被根版面覆蓋。
   - 發現全站 Tabiji 主站與 `/official` 長期沿用 25,931B 預設 Vercel 三角 `frontend/app/favicon.ico` 且缺少 `metadataBase`（導致 `/official` `og:image` 指向 `http://localhost:3000`）；全面換上由官方 `public/icon.png` 經 **4x 超採樣反鋸齒 22% 圓角透明外緣**產製之多解析度 `app/favicon.ico`（16–256px，87,840B）、於根 `app/layout.tsx` 補齊 `metadataBase: new URL("https://www.tabijiapp.com")`、自 `metadata.icons.icon` 移除方形 `/icon-192.png` 讓 Chrome 選用圓角 `.ico`，同時保留 `public/icon.png` 與 `apple-touch-icon` 方形供 iOS/Android 系統遮罩。

---

### 🏛️ Architecture Decisions

- **AD-321（Partner `/pt/[slug]` 12 處同級隔離、非 Route Group 凍結守衛與方案 B 領取交接契約）**：
  - **Context**：11+ 支既有凍結哨兵測試鎖死 `frontend/app/page.tsx` 實體路徑、`manifest.json` 與 `app/layout.tsx`（含 `<ServiceWorkerRegister />`、`themeColor`、`statusBarStyle`），直接拆 Next.js Route Groups 會大面積破壞既有測試；同時 IAB 無痕模式會封鎖 Storage、子元件 Effect 早於父 Provider 執行會引發語系遙測與 Toast 競態。
  - **Decision**：保留單一 `app/layout.tsx`，以同級 `<Suspense fallback={null}><AppChromeRouteGate /></Suspense>` 閘控 5 支 App-Chrome 元件並原位保留 `<ServiceWorkerRegister />`；`TripProvider` 透過 `<PartnerPathObserver>` 響應式切換 `useTrips(isPartnerRoute ? null : userId)`；`PwaHardSkeleton` 於讀 `sessionStorage` 前早退 `/pt*`；`LanguageContext`/`HtmlLangSync` 豁免 `/pt*` 改由 `PartnerLanguageContext` 獨立管轄並以 `isLanguageResolved` 門控遙測；`ThemeContext` 與全部 Storage 存取包 `try/catch`；`registry.ts`/`claim-handoff.ts` 採 `Object.prototype.hasOwnProperty`（封殺 `constructor`/`tostring`）、10 分鐘有界 TTL、`navigator.onLine` 與非 `tbj_rec_*` 真 UUID 才觸發自動領取。
  - **Trade-offs**：不拆 Route Groups 換取 6 大凍結檔 0 異動與 100% 既有測試相容，代價是新增公開子系統須同步在 `route-guard.ts` 維護前綴判斷。

- **AD-322（方案 B `PARTNER` 配額豁免、`PT-SEC-02` 共享資產零寫入與公開分享端點硬化契約）**：
  - **Context**：方案 B 須讓老用戶（即使已達免費 3 行程上限）一鍵收錄浮暮地圖，且零 DB Migration、不得干擾 `"SYSTEM"` 台北範例行程、不得因用戶退團或刪帳摧毀公開頁圖片。
  - **Decision**：`POST /api/trips/claim-partner` 寫入 `created_by="PARTNER"`、`share_code=None`、僅接受後端白名單 `PARTNER_TRIP_TEMPLATES`（防客戶端竄改座標／灌水）、以 per-`(user_id, slug)` 非同步鎖＋Post-Insert Dedup 回滾＋`Idempotency-Key` 保證冪等、掛雙層限流（`uid:{sha256[:24]}` `10/min` ＋ IP `120/min` 避開同 Wi-Fi 429），且嚴守 **`PT-SEC-02`** 禁止將 `/pt/[slug]` 共享 Cloudinary URL 寫入 `cover_image`/`image_url`/`image_urls`/`preview_metadata`；`leave_trip` 改 `async` 並與 `gdpr.py` 統一於 `trip_lock` 內先刪 `expenses` 再回收 0 成員 `PARTNER` 孤兒；`GET /api/trips/share/{public_id}` 掛 `60/min` 純 IP 限流、`re.fullmatch`、硬化 `_is_safe_http_url()`、NULL 安全 `sub_items` 與同形字 `[PRIVATE]` 剝離。
  - **Trade-offs**：零 DB Migration 下以應用層鎖＋Post-Insert Dedup 換取零 DDL 風險，多容器極端併發時靠二次查詢確定性回滾新列維持單一副本。

- **AD-323（Cloudflare `edge-shield` 零 PII 歸因信標與無 `TextDecoder` VM 沙盒相容契約）**：
  - **Context**：需要零 Cloud Run 喚醒、零 Supabase 配額的 `/pt/[slug]` 14 天成效歸因報表，同時必須相容 `prod-auth-and-edge-resilience.test.ts` 的 Node `vm` 沙盒執行環境。
  - **Decision**：於 `wrangler.jsonc` 綁定 `PARTNER_ANALYTICS` (`tabiji_partner_events`)，於 `worker.js` Proxy 前攔截 `POST /api/pt/event`：強制生產 `Origin` 白名單（`403`）、`Content-Length` 預檢＋串流迴圈超過 `1024B` 立即 `reader.cancel()`（`413`）、`499` 中止防護、逐 byte 可印 ASCII + JSON 空白檢核（零 `TextDecoder`、零具名 `export`）、白名單事件與四語寫入 `writeDataPoint`（零 IP/UA/Cookie/UUID）；前端遙測僅在生產主機發送避免預覽域落入 Cloud Run 404。
  - **Trade-offs**：`worker.js` 不可使用 ES named exports 或 `TextDecoder`，換取既有無瀏覽器 VM 安全測試零修改恆綠。

- **AD-324（Anti-AI-Slop 和紙選物折頁設計系統、純 SVG＋按需扁平 Canvas 與 IAB 實體印刷卡契約）**：
  - **Context**：初版藍黑漸層／螢光黃卡片遭批為 AI 垃圾，而盲目套用 `Cormorant` 細襯線＋奶油紙＋全大寫 Kicker 又會落入 `kill-ai-slop #08/#35` 第二代 AI 垃圾；同時 IG/Threads IAB 與 iOS Safari 存在多重 WebKit 陷阱。
  - **Decision**：建立「Tabiji 和紙選物折頁」量化硬預算（`#F6F5EE`／`#0B3026`／單點 `#B4532A`、0–2px 銳角、1px 罫線、0 `backdrop-blur`/`shadow-2xl`/`animate-ping`、字重 400/500、≤320 中字、零 AI 濫情詞與工程術語）；佈局用 `overflow-x-clip` 保 `sticky`；外鏈全用原生 `<a target="_blank" rel="noopener noreferrer">` 取代 `openExternalLink()`；複製走 `copyTextSafely()` 支援舊 WebView；穿孔紙票以真透明 SVG 缺口繪製；紀念卡採 0ms HTML/SVG 即時預覽＋按需扁平紙底 PNG（`<180 KB`、禁掛 `select-none` 防 `globals.css` 鎖死 iOS 長按存圖）；所有時鐘／日期統一 `Asia/Taipei`；內建 `zh/en/ja/ko` 四語＋司機大字卡＋雙層防斷字 Barista 點單卡。
  - **Trade-offs**：保留根 `layout.tsx` `translate="no"` 保護主 App 複雜編輯器，以原生四語覆蓋高雄 90%+ 國際自由行客群。

- **AD-325（MapLibre 四語標籤鏈、亮色和紙底圖對齊與站點雙點同步契約）**：
  - **Context**：外國旅客看地圖需母語＋台灣本地繁中路牌對照；`dark`/`fiord` 底圖在和紙頁面視覺割裂且缺 `poi_transit`；行動端 300px 高度地圖會被自動展開的版權列遮擋 20%。
  - **Decision**：擴充 `map-localization.ts` 新增 `JA_PRIMARY_EXPR` 與 `KO_PRIMARY_EXPR`（保留繁中地名括號對照）；`/pt/[slug]` 採用亮色 `MAP_STYLES.VECTOR` (`liberty`) 並於 `onLoad` 呼叫頂層 `collapseCompactAttribution`（合規 React Compiler）折疊 `(i)`；巷弄步標 `1/2/3` 僅於 `zoom >= 16.5` 條件掛載（避開 `Marker._evaluateOpacity()` 覆寫外層透明度）並對同座標點位做微偏移；點選步行站點時同步 `scrollIntoView`＋雙點 `fitBounds([anchor, venue])` 並清除 `activeStepNumber`。
  - **Trade-offs**：放棄暗夜風格底圖換取全頁和紙印刷一致性與完整軌道站牌可讀性。

- **AD-326（零 `public/` 向量合作商標、雙軌 OG 圖床管線與圓角分頁 Favicon 治理契約）**：
  - **Context**：依 `AD-312` 不得將合作圖檔寫入 `frontend/public/`（會被 `build-sw.mjs` 掃入全站 Serwist Precache）；`cloudinary-proxy` 拒收外部社群爬蟲（`403`）且僅吐 AVIF/WebP；根版面長期殘留 Vercel 預設三角 `.ico` 且缺 `metadataBase`。
  - **Decision**：將合作商標像素追蹤為前後端共用純向量常數（`lib/partners/fumu-logo-data.ts`），同步供應頁首 SVG、Canvas 2D PNG（零 CORS 汙染）與 Next.js SSG `app/pt/[slug]/opengraph-image.tsx`（1200×630 PNG）／`twitter-image.tsx`／`icon.tsx`（64×64 PNG），並於子路由 `generateMetadata()` 顯式覆寫 `icons`；若未來切換實景照 OG 則走直連 Cloudinary JPEG（`f_jpg`），頁內圖維持 `cloudinary-proxy` AVIF/WebP。根站設定 `metadataBase: new URL("https://www.tabijiapp.com")`、以 4x 超採樣 22% 圓角透明外緣產製多尺寸 `app/favicon.ico`（16–256px）並自 `metadata.icons.icon` 移除方形 `/icon-192.png`，同時維持 `public/icon.png`/`apple-touch-icon`/`manifest.json` 方形供 OS 系統遮罩。
  - **Trade-offs**：合作夥伴商標須為乾淨圖形才適合向量化；實景照仍走 Cloudinary 直連 JPEG 備援。

---

### 🔴 Technical Debt & Open Follow-ups

1. **浮暮咖啡實景素材與核銷條款待同學拍板（資料填充，0 程式重構）**：向大五同學確認最新公休日、平日打烊時間（`00:30` vs `01:30`）、低消、付款方式與聯名優惠（如折 \$10 或招待小點），補拍夜晚 205 巷口 3 步實景照上傳 Cloudinary 並填入 `frontend/lib/partners/registry.ts` 即可秒切正式核銷態。
2. **Cloudflare Analytics Engine 查詢金鑰與 14 天數據門禁追蹤**：`tabiji_partner_events` 已於邊緣寫入（實測 `204`），後續開啟 14 天驗收（UV > 500、互動 > 40%、核銷 >= 20–30、方案 B 領取 >= 30、陌生詢價 >= 3）時須透過 Cloudflare Account API Token (`Analytics Engine Read`) 查詢 SQL 報表。
3. **`PartnerLanguageContext` 瀏覽器返回鍵 `popstate` 微細節**：非中文裝置首次訪問 `?lang=en` 後按瀏覽器返回至無 query URL 時，可補 `popstate` 同步避免偶發停留於 session 語系（低優先）。
4. **實體手機 IAB 真機驗證**：目前已完成桌機 Chrome `390×844` 模擬與線上五雲端點實測，建議發文前以實機 iPhone Safari ＋ IG/Threads 內建瀏覽器確認 205 巷紀念卡長按存圖與離線重開體驗。
5. **高價值外部資產歸檔候選 `[RESOLVED in 本次知識固化提交]`**：已完成全部 4 項高複用資產正式入庫——① 商業／法規白皮書 `docs/research/business_strategy/2026-12-26-partner-business-model-and-legal-playbook.md`；② `/pt/[slug]` 18 目標資安對抗報告 `docs/security/reports/2026-12/security_sentinel_report_2026-12-26_partner_portal_pt.md` 並登錄 `security-coverage-ledger.json`（`641 ➔ 659`）；③ 可複用和紙設計規格書 `docs/specs/ui/washi-editorial-partner-design-spec.md`；④ Logo 向量化與圓角 Favicon 自動化腳本 `scripts/partner_brand_kit.py`。

---

### 🛡️ Failed Paths

- **FP-204（`overflow-x-hidden` 摧毀 Sticky 頂欄與全域 `globals.css` `.select-none` 鎖死 iOS Safari 長按存圖陷阱）**：`/pt/[slug]/layout.tsx` 初版使用 `overflow-x-hidden`，依 CSS 規範會建立捲動容器導致 `sticky top-0` 頂欄捲動 600px 後跑至 `top: -600`；另紀念卡輸出 `<img>` 掛上 Tailwind `select-none`，命中 `globals.css` `.select-none { -webkit-touch-callout: none !important; }` 直接壓過行內 `WebkitTouchCallout: "default"`，封死 iOS 長按「加入照片」。改採 `overflow-x-clip` 與移除 `select-none` 根治。
- **FP-205（`openExternalLink()` IAB 跳轉遭封鎖、假灰圓穿孔缺口穿幫、1.25 MB 漸層肥圖與第二代 AI 垃圾陷阱）**：`openExternalLink()` 在非 standalone 行動端走 `window.open()` 會在 IG/Threads/LINE IAB 被靜默封鎖（改原生 `<a>`）；用實心灰圓偽造穿孔紙票缺口在深墨綠按鈕上暴露色塊接縫（改真透明 SVG 缺口）；900×1200 雙層徑向漸層 Canvas PNG 膨脹至 1.25 MB 且同步阻塞 396ms（改 0ms HTML/SVG 預覽＋按需 60.2 KB 扁平紙底 PNG）；重構去 AI 味時亦須警惕 `kill-ai-slop #08/#35` 第二代 AI 垃圾制服（奶油紙＋`Cormorant` 細襯線＋全大寫 Kicker）。
- **FP-206（React 子早於父 `useEffect` 競態導致外國客遙測 100% 誤報 `zh` 與領取吐中文 Toast，及靜態路徑與原型鍵名陷阱）**：`PartnerVenueView` 在 `PartnerLanguageContext` 尚未解析 `?lang=en` 前即發送 `page_view`（100% 誤記 `zh`），且 `TripProvider` 在 `LanguageProvider` 消化 `?lang=en` 前讀舊 `localStorage.app_language`（給英文／日文客噴中文 Toast）——須靠 `isLanguageResolved` 門檻＋同時檢視 `pending.lang` 與 URL `?lang=` 根治；另 `TripProvider` 若靜態讀 `window.location.pathname` 在軟導航回 `/` 時無法解除 `/pt` 閘門，且正則 `^[a-z0-9-]{1,32}$` 會放行 `"constructor"`/`"tostring"` 命中原型鏈（必用 `Object.prototype.hasOwnProperty`）。
- **FP-207（`PT-SEC-02` 共享 Cloudinary 資產遭用戶退團誤刪、`leave_trip` 漏刪 `expenses` 爆 FK `23503`、共享 Wi-Fi 限流誤殺與 `_is_safe_http_url` 繞過陷阱）**：`webhook_cleanup_cloudinary` 對 `itineraries.cover_image` 無跨列引用計數，若把 `/pt/fumu` 共享圖寫入用戶領取之 `PARTNER` 行程，首位退團或刪帳用戶將永久銷毀線上公開圖；`leave_trip` 直接刪 `itineraries` 漏清 `expenses` 會觸發 Postgres `23503`；純 IP `10/min` 會在浮暮同 Wi-Fi 下封鎖第 11 位客人；`ai-import-handoff.ts` 重跑地理編碼會把 Nominatim 0 筆的 205 巷座標洗掉；`re.match(...$)` 放行尾端 `\n`、`_is_safe_http_url` 放行 `https://@evil.com`（空 username 為 falsy）與 `:99999` 畸形埠。
- **FP-208（Mapillary 205 巷盲區、OSRM 打假後驛站、`dark` 底圖路名不可讀、版權自動展開與 `Marker._evaluateOpacity` 覆寫陷阱）**：Mapillary 50m 首圖實為 48.4m 外建國電腦街且有雙 WebGL `FP-001` 崩潰風險；OSRM 實測後驛站（23.1 分）遠於民族站（10.5 分）／高雄車站（10.9 分）；OpenFreeMap `dark` 路名 `#504e4e` 無法辨識且 `dark`/`fiord` 皆無 `poi_transit`；MapLibre `AttributionControl({ compact: true })` 預設附帶 `maplibregl-compact-show` 展開遮去行動地圖 20% 高度；MapLibre `Marker._evaluateOpacity()` 每次縮放平移皆將外層標記 `opacity` 重設為 `1`（且預設 `activeStepNumber = 1` 會讓步標恆常顯示），須以條件卸載＋預設 `activeStepNumber = null` 根治。
- **FP-209（`cloudinary-proxy` 阻擋社群爬蟲、根 `metadata.icons` 蓋掉子路由 `icon.tsx`、預設 Vercel `.ico` 與方形 PNG 搶贏圓角 `.ico` 陷阱）**：`cloudinary-proxy` 對第三方社群爬蟲回 `403` 且僅吐 AVIF/WebP；根 `app/layout.tsx` 顯式宣告 `metadata.icons` 會靜默蓋掉子路由 `app/pt/[slug]/icon.tsx`（須於子路由 `generateMetadata()` 顯式覆寫）；缺少 `metadataBase` 讓 `/official` OG 圖指回 `http://localhost:3000`；`metadata.icons.icon` 若同時列方形 `/icon-192.png` 與圓角 `favicon.ico`，Chrome 會優先挑方形 PNG；建立 `app/icon.png` 會與既有 `public/icon.png` 觸發 Next.js 重複路由衝突。
- **FP-210（`edge-shield/worker.js` VM 沙盒炸彈、CF Browser Integrity `1010`、`gh` 短 SHA 查空與 `next dev` 污染工作樹陷阱）**：`prod-auth-and-edge-resilience.test.ts` 以無 `TextDecoder` Node `vm` 沙盒載入 `worker.js` 並替換 `export default {`，任何具名 `export` 或 `new TextDecoder()` 直接弄炸 Vitest；發佈驗收用裸 `Python-urllib` UA 會撞 Cloudflare Browser Integrity Check `403 error code: 1010`（須帶標準瀏覽器 UA）；`gh run list --commit` 傳 7 碼短 SHA 回空須用 40 碼完整 SHA；本機 `next dev` 與 `build` 會自動寫入 `frontend/AGENTS.md` 與 `frontend/public/sw.js` (`gitRev`)，提交前須 `git checkout --` 還原。
- **FP-211（外國客裝置時區假綠燈、390px 韓文按鈕孤字換行與 `not-found.tsx` 死碼陷阱）**：前端以 `new Date().getHours()` 與寫死週四公休亮「營業中」綠燈會誤導海外規劃行程旅客（須統一 `Asia/Taipei` 且對未核實資訊誠實導向 IG）；單行四語並排 Barista 按鈕在 390px 螢幕將韓文折斷成孤字（`아이`/`스`，須改兩行排版 `zh · en` + 母語）；`app/pt/[slug]/not-found.tsx` 原寫死深藍中文導致 `pt_not_found_*` 翻譯鍵淪為死碼。

---

### 🎯 Next Steps
1. **現場提案浮暮同學（0 程式開發即可推進）**：用手機直接開啟線上正式版 `https://www.tabijiapp.com/pt/fumu`（含四語切換、司機大字卡、點單卡、205 巷真實 Logo 紀念卡、一鍵收錄方案 B）展示誠意，並取得真實公休日／打烊時間／優惠方案與夜晚 205 巷 3 步實景照。
2. **填回 `registry.ts` 開啟正式核銷態 ➔ 啟動 14 天數據門禁**：發佈 Threads / IG 協作貼文與店內小立牌 QR Code，14 天後依 Cloudflare Analytics Engine SQL 數據（UV > 500、互動 > 40%、核銷 >= 20–30、方案 B 領取 >= 30、陌生詢價 >= 3）決定是否推進 Phase 1（NT\$0 離峰 CPA／免費跑咖集章）與 Phase 2（高雄風格旅宿 `hotel_map`）。
3. **本跨日對話全部工程經驗、法規白皮書、設計規章、資安報告與品牌工具皆已 100% 入庫並推送至 `origin/main`**：後續開新對話可直接引用 `.agents/` 與 `docs/`，此聊天室已可安心封存無任何經驗流失。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-PARTNER-12PT-ISOLATION-AND-HANDOFF-01",
    "title": "Partner /pt/[slug] 12 處同級隔離、非 Route Group 凍結守衛與方案 B 領取交接契約 (AD-321)",
    "content": "公開合作頁 /pt/[slug] 嚴禁拆 Next.js Route Groups 搬移 app/page.tsx（保 6 大凍結檔 0 異動與 11+ 既有哨兵測試），必於 app/layout.tsx 以同級 <Suspense fallback={null}><AppChromeRouteGate /></Suspense> 閘控 5 支 App-Chrome 元件並原位保留 <ServiceWorkerRegister />。route-guard.ts 精確匹配 p === '/pt' || p.startsWith('/pt/')；TripProvider 必藉 <PartnerPathObserver> 響應式切換 useTrips(isPartnerRoute ? null : userId) 護軟導航回 / 立即恢復；PwaHardSkeleton 必於讀 sessionStorage 前對 /pt* 早退；LanguageContext 與 HtmlLangSync 豁免 /pt* 改由 PartnerLanguageContext 獨立管理並以 isLanguageResolved 門控 page_view 遙測；ThemeContext 與全部 Storage 讀寫必包 try/catch 防 Safari/IAB 無痕崩潰；registry.ts 與 claim-handoff.ts 必用 Object.prototype.hasOwnProperty（封殺 constructor/tostring）、10 分鐘有界 TTL、線上且非 tbj_rec_* 真 UUID 才自動領取，並同步檢查 pending.lang 與 URL ?lang= 避免外國客吐中文 Toast。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-PARTNER-CLAIM-PT-SEC-02-AND-SHARE-HARDENING-01",
    "title": "方案 B PARTNER 配額豁免、PT-SEC-02 共享資產零寫入與公開分享端點硬化契約 (AD-322)",
    "content": "backend/routers/partner_trips.py POST /api/trips/claim-partner 必寫入 created_by='PARTNER'（豁免免費 3 行程自建上限且隔離 SYSTEM 範例行程）、share_code=None、嚴格查後端白名單 PARTNER_TRIP_TEMPLATES（拒客戶端任意座標/標題與 constructor 鍵名）、以 per-(user_id, slug) 非同步鎖 + Post-Insert Dedup 回滾 + Idempotency-Key 保冪等，並掛雙層限流（uid:{sha256[:24]} 10/min + IP 120/min 防咖啡店共用 Wi-Fi 429）。嚴守 PT-SEC-02：嚴禁將 /pt/[slug] 共享 Cloudinary URL 寫入用戶行程之 cover_image/image_url/image_urls/preview_metadata，防 webhook_cleanup_cloudinary 隨用戶退團或刪帳銷毀公開頁圖片。leave_trip 採 async + trip_lock 並與 gdpr.py 統一先刪 expenses 再回收 0 成員 PARTNER 孤兒防 FK 23503。GET /api/trips/share/{public_id} 必掛 60/min 純 IP 限流、re.fullmatch(r'pub_[a-z0-9]{8}')、NULL 安全 sub_items (or [])、同形字/零寬 [PRIVATE] 剝離與硬化 _is_safe_http_url（禁 @、驗證 port 1..65535、禁 C0/C1 控制字元）。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-EDGE-PT-EVENT-ANALYTICS-AND-VM-SANDBOX-01",
    "title": "Cloudflare edge-shield 零 PII 歸因信標與無 TextDecoder VM 沙盒相容契約 (AD-323)",
    "content": "cloudflare/edge-shield/wrangler.jsonc 綁定 PARTNER_ANALYTICS (tabiji_partner_events)，worker.js 必於 Cloud Run Proxy 前攔截 POST /api/pt/event：<1ms CPU、嚴格生產 Origin 白名單（https://tabijiapp.com 與 https://www.tabijiapp.com，否則 403）、Content-Length 預檢 + 串流迴圈超過 1024B 立即 reader.cancel() 回 413、request.signal?.aborted 回 499、逐 byte 可印 ASCII + JSON 空白檢核、白名單事件與 4 語（zh/en/ja/ko）零 PII 寫入 writeDataPoint。worker.js 嚴禁任何具名 export 或 new TextDecoder()（確保 prod-auth-and-edge-resilience.test.ts Node vm 沙盒相容）；前端遙測僅在生產主機發送防預覽域打入 Cloud Run 404。"
  },
  {
    "domain": "ios_ui",
    "type": "INVARIANT_RULE",
    "id": "INV-WASHI-EDITORIAL-4LANG-AND-IAB-PRINT-CARDS-01",
    "title": "Anti-AI-Slop 和紙選物折頁系統、純 SVG＋按需扁平 Canvas 與 IAB 四語實體印刷卡契約 (AD-324)",
    "content": "合作頁 /pt/[slug] 同時禁止第一代 AI 垃圾（藍黑漸層/螢光黃/膠囊海/毛玻璃/雞湯與工程術語）與第二代 AI 垃圾（kill-ai-slop #08/#35 奶油紙+細襯線+全大寫 Kicker），鎖定 Tabiji 和紙選物折頁規範（#F6F5EE/#0B3026/單點 #B4532A、0-2px 銳角、1px 罫線、0 backdrop-blur/shadow-2xl/animate-ping、字重 400/500、<=320 中字）。外層必用 overflow-x-clip 保 sticky 頂欄；所有外鏈改用原生 <a target='_blank' rel='noopener noreferrer'>（禁 openExternalLink() 防 IAB 封鎖 window.open）；剪貼簿走 clipboard.ts 安全降級（零 try/finally）；穿孔紙票以真透明 SVG 缺口繪製；紀念卡採 0ms HTML/SVG 預覽＋按需扁平紙底 PNG（<180 KB 且禁掛 select-none 防 globals.css 鎖死 iOS 長按存圖）；所有時鐘/日期強制 Asia/Taipei 且禁無來源假營業綠燈；提供 zh/en/ja/ko 四語、司機大字卡與雙層防斷字 Barista 點單卡。"
  },
  {
    "domain": "map_webgl",
    "type": "INVARIANT_RULE",
    "id": "INV-MAPLIBRE-4LANG-WASHI-AND-ANCHOR-SYNC-01",
    "title": "MapLibre 四語標籤鏈、亮色和紙底圖對齊與站點雙點同步契約 (AD-325)",
    "content": "frontend/lib/map-localization.ts 必維護 zh/en/ja/ko 四語標籤鏈（JA_PRIMARY_EXPR/KO_PRIMARY_EXPR 保留本地繁中路牌對照）。/pt/[slug] 採用亮色 MAP_STYLES.VECTOR (liberty) 對齊和紙表面，於 onLoad 透過頂層 collapseCompactAttribution 折疊緊湊版權列（合規 React Compiler）；巷弄步標僅在 zoom >= 16.5 條件掛載（避開 MapLibre Marker._evaluateOpacity 覆寫外層透明度）且同座標必做微偏移；點選步行起點時必同步 scrollIntoView 捲回地圖、執行雙點 fitBounds([anchor, venue]) 並清除 activeStepNumber。"
  },
  {
    "domain": "offline_pwa",
    "type": "INVARIANT_RULE",
    "id": "INV-ZERO-PUBLIC-VECTOR-EMBLEM-OG-AND-ROUNDED-FAVICON-01",
    "title": "零 public/ 向量合作商標、雙軌 OG 圖床管線與圓角分頁 Favicon 治理契約 (AD-326)",
    "content": "嚴守 AD-312 禁止將合作商標或照片寫入 frontend/public/（免膨脹 Serwist Precache）：將合作商標追蹤為前後端共用純向量模組（如 lib/partners/fumu-logo-data.ts），同步供應 React SVG、2D Canvas PNG（0 CORS 汙染）與 Next.js SSG app/pt/[slug]/opengraph-image.tsx (1200x630)、twitter-image.tsx、icon.tsx (64x64)，並於子路由 generateMetadata() 顯式覆寫 icons 防根版面覆蓋。雙軌 OG：頁內圖走 cloudinary-proxy (AVIF/WebP)，外部社群 OG 必走 SSG opengraph-image.tsx 或直連 Cloudinary JPEG (f_jpg)。根 app/layout.tsx 必設 metadataBase: new URL('https://www.tabijiapp.com')，以 4x 超採樣 22% 圓角透明外緣多尺寸 app/favicon.ico (16-256px) 取代預設圖示並自 metadata.icons.icon 移除方形 /icon-192.png，同時維持 public/icon.png 與 apple-touch-icon 方形供 OS 遮罩。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-204",
    "title": "overflow-x-hidden 破壞 Sticky 頂欄與全域 .select-none 鎖死 iOS Safari 長按存圖陷阱 (FP-204)",
    "content": "/pt/[slug]/layout.tsx 使用 overflow-x-hidden 會建立捲動容器使 sticky top-0 頂欄捲動 600px 後跑至 top: -600（必改 overflow-x-clip）；紀念卡輸出 <img> 若掛 select-none 會命中 globals.css .select-none { -webkit-touch-callout: none !important } 壓過行內樣式，阻斷 iOS 長按「加入照片」（必移除 select-none）。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-205",
    "title": "openExternalLink() IAB 遭封、假灰圓穿孔穿幫、1.25MB 肥圖與第二代 AI 垃圾陷阱 (FP-205)",
    "content": "openExternalLink() 在非 standalone 行動端走 window.open() 會在 IG/Threads/LINE IAB 靜默失敗（必改原生 <a>）；實心灰圓偽造穿孔缺口在深色按鈕上顯露色塊接縫（改真透明 SVG 缺口）；900x1200 雙層漸層 Canvas PNG 膨脹至 1.25MB 且同步阻塞 396ms（改 0ms SVG 預覽＋按需 60.2KB 扁平紙底 PNG）；重構視覺時不可盲用奶油紙＋Cormorant 細襯線＋全大寫 Kicker，否則掉入 kill-ai-slop #08/#35 第二代 AI 垃圾。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-206",
    "title": "React 子早於父 Effect 語系競態、靜態路徑軟導航失靈與原型鍵名 constructor 繞過陷阱 (FP-206)",
    "content": "子元件 useEffect 早於父 Provider 執行導致 PartnerVenueView 在 PartnerLanguageContext 解析 ?lang=en 前搶發 page_view（100% 誤報 zh），且 TripProvider 在 LanguageProvider 採用 ?lang=en 前讀舊 app_language（對外國客噴中文 Toast）——必以 isLanguageResolved 與同步檢查 pending.lang/URL ?lang= 根治；TripProvider 靜態讀 window.location.pathname 會於軟導航回 / 時失效（必用 usePathname 觀察者）；正則 ^[a-z0-9-]{1,32}$ 會放行 constructor/tostring 命中原型屬性（必採 Object.prototype.hasOwnProperty）。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-207",
    "title": "PT-SEC-02 共享 Cloudinary 誤刪、leave_trip 漏刪 expenses 爆 23503、同 Wi-Fi 429 與 URL 繞過陷阱 (FP-207)",
    "content": "webhook_cleanup_cloudinary 對 itineraries.cover_image 無跨列引用計數，把 /pt/[slug] 共享圖寫入用戶領取之 PARTNER 行程會導致首位退團/刪帳用戶摧毀線上公開圖（PT-SEC-02）；leave_trip 刪 itineraries 前漏清 expenses 會爆 Postgres FK 23503；純 IP 10/min 在咖啡店共用 Wi-Fi 會誤鎖正常客人（必用 uid 雜湊鍵＋寬鬆 IP 護欄）；ai-import-handoff.ts 重跑地理編碼會洗掉 Nominatim 0 筆之 205 巷鎖定座標；re.match(...$) 放行尾端 \\n，_is_safe_http_url 舊版漏攔 https://@evil.com（空 username falsy）與 :99999 畸形埠。"
  },
  {
    "domain": "map_webgl",
    "type": "FAILED_PATH",
    "id": "FP-208",
    "title": "Mapillary 205 巷盲區、OSRM 打假後驛站、dark 路名不可讀與 Marker._evaluateOpacity 覆寫陷阱 (FP-208)",
    "content": "Mapillary 50m 首圖在 205 巷實為 48.4m 外建國電腦街且有雙 WebGL FP-001 風險；FOSSGIS OSRM 實測後驛站（23.1 分）最遠而民族站（10.5 分）/高雄車站（10.9 分）最近；OpenFreeMap dark 路名 #504e4e 暗夜難讀且 dark/fiord 皆無 poi_transit；MapLibre AttributionControl({ compact: true }) 預設展開遮擋 20% 行動地圖；MapLibre Marker._evaluateOpacity() 每次縮放平移皆將外層標記 opacity 改回 1（且預設 activeStepNumber=1 使步標常亮），必改條件卸載＋預設 null。"
  },
  {
    "domain": "offline_pwa",
    "type": "FAILED_PATH",
    "id": "FP-209",
    "title": "cloudinary-proxy 擋爬蟲、根 metadata.icons 蓋掉子 icon.tsx、缺 metadataBase 與方形 PNG 蓋圓角 .ico 陷阱 (FP-209)",
    "content": "cloudinary-proxy 對外部社群爬蟲回 403 且僅吐 AVIF/WebP；根 app/layout.tsx 顯式 metadata.icons 會靜默覆蓋子路由 app/pt/[slug]/icon.tsx（必於子路由 generateMetadata() 顯式覆寫）；缺 metadataBase 使 /official OG 指回 http://localhost:3000；metadata.icons.icon 同時列方形 /icon-192.png 與圓角 favicon.ico 時 Chrome 優先選方形 PNG；建立 app/icon.png 與既有 public/icon.png 衝突會觸發 Next.js 重複路由失敗。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-210",
    "title": "worker.js VM 沙盒炸彈、CF Browser Integrity 1010、gh 短 SHA 查空與 next dev 污染工作樹陷阱 (FP-210)",
    "content": "prod-auth-and-edge-resilience.test.ts 以無 TextDecoder 之 Node vm 沙盒載入 worker.js 並替換 export default {，新增具名 export 或 new TextDecoder() 會直接弄炸 Vitest；線上探針用裸 Python-urllib UA 會遭 Cloudflare Browser Integrity Check 回 403 error code: 1010（必帶標準瀏覽器 UA）；gh run list --commit 傳 7 碼短 SHA 回空須用 40 碼完整 SHA；next dev 與 build 會改動 frontend/AGENTS.md 與 frontend/public/sw.js (gitRev)，提交前必 git checkout -- 還原。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-211",
    "title": "訪客本地時區假營業綠燈、390px 韓文孤字換行與 not-found.tsx 硬編碼死碼陷阱 (FP-211)",
    "content": "前端以 new Date().getHours() 與未核實週四公休亮「營業中」綠燈會誤導海外時區旅客（必統一 Asia/Taipei 並對未確認營業規則誠實導向 IG）；單行四語並排 Barista 按鈕於 390px 視窗會把韓文折斷成孤字（아이/스，改雙層 zh · en + 母語排版）；app/pt/[slug]/not-found.tsx 曾硬編碼深藍中文導致 pt_not_found_* 翻譯鍵成為死碼。"
  }
]
```
