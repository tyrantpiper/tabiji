# 📅 Daily Report - 2026-12-29（Dec 23–29 全週期回補與結案：Vite `#128` 零可達修補、GitHub 雙語社群治理 100%、Dependabot 10-PR 稽核與 `maplibre-gl@6.23.1` 升級、OpenFreeMap 不可變瓦片秒開加速、以及 MapLibre `6.23.1` 四地圖質感升級待推準備）

> **時間範圍**: `2026-12-23 13:54 ~ 2026-12-29 21:00`（UTC+8；完整收斂本跨週對話自 `2026-12-23` 啟始以來尚未寫入日報與領域庫之 4 筆已推提交 `f541dfc`、`2b0bd90`、`2cbd4a9`、`db72f48`，以及今日尚未提交之 MapLibre `6.23.1` 地圖質感升級 11 檔與完整 Push 前準備）
> **Git 確定性增量（本對話累計 4 筆已推提交 ＋ 今日 11 檔未提交工作樹）**:
> - `f541dfc`（`2026-12-23 15:18:56 +0800`，補記）：`fix(deps): bump vite override to 7.3.8 to resolve GHSA-p4f5-76q4-ffq7`（`2 files, +4 / -4`，關閉 CISA KEV Critical Dependabot Alert `#128`）
> - `2b0bd90`（`2026-12-23 16:20:53 +0800`，補記）：`docs(governance): add bilingual community standards and CI ignore rules`（`11 files, +874 / -4`，GitHub Community Health `42% → 100%`、8/8 Sentinel `DISMISSED`）
> - `2cbd4a9`（`2026-12-28 13:37:35 +0800`）：`chore(deps): govern frontend dependabot majors, patch dev advisories, and upgrade maplibre-gl to 6.23.1`（`14 files, +300 / -85`，清零 10 筆積壓 PR 與 `#129`/`#131` 漏洞、升級 `maplibre-gl@6.23.1`）
> - `db72f48`（`2026-12-28 15:39:07 +0800`）：`perf(map): cache immutable openfreemap tiles and versioned worker`（`9 files, +296 / -15`，不可變 `.pbf` 改 `CacheFirst` 提速 >100x、Worker `immutable` 標頭與匿名 `preconnect`）
> - **今日待推工作樹（相對 `HEAD = db72f48`，未提交／未推送）**：**`11 files`**（`7 modified + 4 untracked`，diff `+480 / -177` + 4 新檔：MapLibre `6.23.1` 視覺引擎與 4 支行程地圖升級、測試、安全報告與台帳 `710 → 715`；`PartnerSpatialMap.tsx`、`map-localization.ts`、`public/sw.js`、後端與 Supabase 全 `0` 異動）
> **全棧 Quality Gate、資安台帳與線上狀態實測（`2026-12-29` 獨立複核實跑）**:
> - **Root & Teamwork Hygiene Gate**: 根目錄 0 違規檔；`.agents/teamwork/` 0 追蹤且 `.gitignore` 驗證通過；測試後已清理 `backend/semantic_fallback_audit.log`（`AD-311`）與還原僅時間戳變動之 `latest_neural_complication_report.md` ✅
> - **Security Ledger (`python scripts/validate_security_ledger.py`)**: **`715 targets`** 數學守恆（`408 remediated, 0 verified/unresolved, 307 dismissed/safe`, `exit 0`；本對話累計推進 `583 → 591 (+8) → [跨線 703] → 706 (+3) → 710 (+4) → 715 (+5)`）✅
> - **Security Sentinel (`agy.exe -p --sandbox`, 4 專題共 20 目標 100% 物理隔離守恆)**:
>   - `community_governance`（`2026-12-23`，8/8 `DISMISSED`）：[security_sentinel_report_2026-12-23_community_governance.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-23_community_governance.md) ✅
>   - `option1_deps_maplibre`（`2026-12-28`，R1–R3 3/3 `DISMISSED`，收緊 `resolveMapLibreWorkerVersion()` 正則）：[security_sentinel_report_2026-12-28_option1_deps_maplibre.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-28_option1_deps_maplibre.md) ✅
>   - `map_tile_perf`（`2026-12-28`，開工前＋改後雙輪 4/4 `DISMISSED`）：[security_sentinel_report_2026-12-28_map_tile_perf.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-28_map_tile_perf.md) ✅
>   - `map_visual_upgrade`（`2026-12-29`，R1 實抓 `FullscreenMapModal.toggleMapMode` `CONFIRMED` ➔ 修復補測 ➔ R2 5/5 `DISMISSED`）：[security_sentinel_report_2026-12-29_map_visual_upgrade.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-29_map_visual_upgrade.md) ✅
> - **Neural Seam Harness (`python scripts/neural_seam_harness.py`)**: **`10/10` 核心不變量完好無損（`0 Sequelae`, `exit 0`）** ✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0`)、`npm run lint` (`0 errors / 0 warnings`)、`npx vitest run` **`166/166 files / 1,649 passed | 4 skipped`**（`35.44s`, `exit 0`）、`npm audit --omit=dev` (`0 vulnerabilities`)、`npm audit` (`0 vulnerabilities`) ✅
> - **Backend Gates**: `pytest -q` **`2,093 passed, 5 skipped, 0 failed`**（`168.15s`, `exit 0`）✅
> - **GitHub Live Security & PR Telemetry (`gh api`, `2026-12-29`)**: **Open CodeQL Alerts = `0`**、**Open Dependabot Security Alerts = `0`**（`#128`/`#129`/`#131` 全轉 `fixed`）；現行開放 PR 僅 2 筆（`#67` `react-map-gl 8.1.3 → 8.2.0`、`#68` 解封後恢復之每週 `npm-dependencies` 20 項 minor/patch 群組）✅
> - **本機伺服器備註**: 驗證期間背景維持供使用者親測之 `next`（port `3000`）與 FastAPI（port `8008`），為防覆寫運行中 `.next/` 產物，本輪未重複執行 `next build`（前輪同批 11 檔已於隔離確認 `next build` `19/19` 通過並以 `@mcp:chrome` 實測 4 支地圖 0 Console 錯誤）。

---

## 軌道 A：人類高密度工程敘事 (Human-Readable Journal)

### 🟢 Features & Fixes

1. **Dependabot `#128`（Vite `7.3.7` CISA KEV Critical RCE）實證調查與 4 行無震盪修補（`f541dfc`，2026-12-23 補記）**
   - 原始碼實查 `vite@7.3.7` 證實 `GHSA-p4f5-76q4-ffq7` / `CVE-2026-140097`（CVSS 9.1 / EPSS 59.48%）為真實 RCE（4 處未轉義虛擬模組插值），但 Tabidachi 線上全採 Next.js 16 Turbopack ＋ `@serwist/turbopack` esbuild（`vite` 僅 `dev: true`），且 `vitest.config.ts` 未啟 `api`/`ui`/`browser`（實查 `middlewareMode: true, ws: false, httpServer === null`），故五雲生產與日常 CI 可達風險為 `0`（唯一風險僅手動執行 `npx vite` / `vitest --api` 開埠 `51204`）。
   - 定向將 [frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) `overrides.vite` 由 `^7.3.7` 升至 `^7.3.8` 並精準更新 [frontend/package-lock.json](file:///d:/Project/tabiji/travel-pwa/frontend/package-lock.json) 單一節點（0 套件漂移），清除調查殘留之根目錄 `.vite/`，推送後 Alert `#128` 立即轉 `fixed`。

2. **GitHub Traffic 541 Clones 法醫鑑定與雙語社群標準 100% 治理（`2b0bd90`，2026-12-23 補記）**
   - 交叉比對 14 天 Traffic（`541 Clones / 127 Unique` vs 僅 `5` 不重複訪客、`0` 外部 Issue、`100%` Dependabot PR、無混淆之 `r(Unique_Cloners, commits_36h) = 0.797`、`12/14` 單日 `163 Clones` 僅 2 人看頁、`12/08` 鴿籠原理反證 GitHub 非 1:1 計入全部 169 次自有拉取）證實 **97%–99%+ 為自動化流量**（~15%–30% 自家 CI/CodeQL/Dependabot/Vercel 169 次拉取 ＋ ~70%–85% 外部爬蟲掃描器；GitHub 不揭露來源身分）。
   - 於 `.github/` 建立 7 份中英雙語治理檔（[SECURITY.md](file:///d:/Project/tabiji/travel-pwa/.github/SECURITY.md)、[CONTRIBUTING.md](file:///d:/Project/tabiji/travel-pwa/.github/CONTRIBUTING.md)、[CODE_OF_CONDUCT.md](file:///d:/Project/tabiji/travel-pwa/.github/CODE_OF_CONDUCT.md)、[pull_request_template.md](file:///d:/Project/tabiji/travel-pwa/.github/pull_request_template.md) 與 `ISSUE_TEMPLATE/{config,bug_report,feature_request}.yml`），對齊 `PolyForm Noncommercial 1.0.0` / `NOTICE.md` / `TRADEMARK.md` / `LICENSE-ASSETS.md`（補齊 `successors and assigns` 與 `moral rights` 防線、0 私人信箱外洩、`blank_issues_enabled: false`、全絕對 HTTPS 連結防 `/security/policy` 與 `?tab=*-ov-file` 相對斷鏈），並於 [.github/workflows/ci.yml](file:///d:/Project/tabiji/travel-pwa/.github/workflows/ci.yml) 對稱補齊 `push`/`pull_request` `paths-ignore`（惟須知純治理檔推送仍觸發 CodeQL 3 jobs 與 1 次 Vercel `ignoreCommand` 取消拉取）；經 Security Sentinel 8/8 `DISMISSED` 推送後 GitHub Community Health 達 **`100%`（8/8）**。

3. **10 筆 Dependabot PR 深度稽核、`.github/dependabot.yml` 治理與受控升級 `maplibre-gl@6.23.1`（`2cbd4a9`，2026-12-28）**
   - 逐筆拆解 `#56`–`#65`：分離跨午夜 `FP-214` 共同假紅燈與 5 筆真實破壞更新（含拆解上游原始碼抓出 CI 假綠卻會讓燈箱滾輪 100 倍爆衝的 `#65 react-zoom-pan-pinch@4.4.0`）；查證 `dependabot-core` 原始碼後於 [.github/dependabot.yml](file:///d:/Project/tabiji/travel-pwa/.github/dependabot.yml) 採純 `update-types`（`version-update:semver-major` ＋ `lucide-react` `semver-minor`，0 `versions:` 鍵保 100% Security Updates）。
   - 於 [frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) 增量加入互不衝突之版本作用域 overrides（`semver@^6.0.0: ^6.3.2`、`parse5@^8.0.0: ^8.1.1` 並存 `semver@^7.0.0: ^7.8.6`），移除 0 引用之 `devDependencies.dotenv`，將 `maplibre-gl` 由 `6.22.0` 受控升級至 **`6.23.1`**（修 GPU/GC 記憶體漏、`-17.8 KB` Worker 瘦身、`__proto__` 防護），強化 [frontend/lib/maplibre-worker.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/maplibre-worker.ts) `resolveMapLibreWorkerVersion()`（`.trim()` + `<=64` + 嚴格線性 SemVer 正則 + `!includes("..")`）並重建 `maplibre-gl-worker-6.23.1.mjs` 與 `public/sw.js`；上線後 `#129`/`#131` 轉 `fixed`、9 筆大版 PR 自動關閉、每週 `minor/patch` 群組恢復運作。

4. **OpenFreeMap 不可變瓦片 `CacheFirst`、Worker `immutable` 標頭與匿名 `preconnect` 加速（`db72f48`，2026-12-28）**
   - 實機測速證實 `6.23.1` 零效能退化，瓶頸來自一次性 507KB Worker `max-age=0` 回源（`1.01s`）與 [sw.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts) 對 OpenFreeMap 不可變時間戳 `.pbf` 仍採 `NetworkFirst` 越洋重問新加坡（`372–682 ms`）。
   - 於 [sw-routing.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/sw-routing.ts) 新增 `isImmutableOpenFreeMapTileRequest()`，將 [sw.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts) 敏感 API `NetworkOnly` 升至 Index 0 並切分 `map-tiles-immutable`（`CacheFirst`, 30d, 500 筆, `statuses:[200]`）優先於可變 `map-tiles`（`NetworkFirst`, 4s）；於 [next.config.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/next.config.mjs) 為實體版號 Worker 補 `Cache-Control: public, max-age=31536000, immutable`（保留全部 5 條安全標頭、不碰 `/sw.js`）；於 [layout.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/layout.tsx) 開場雙 `preload` 之後補匿名 CORS `preconnect` ＋ `dns-prefetch`；線上實測回訪 467KB z14 瓦片由 `372–682 ms` 降至 **`3.9 ms`**（>100x）、冷站邊緣 Worker **`23 ms`**。

5. **MapLibre `6.23.1` 四行程地圖「質感組」全面升級（今日 11 檔待推，`HEAD = db72f48`）**
   - 新建共用視覺引擎 [frontend/lib/map-visual-enhancement.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/map-visual-enhancement.ts) 與 SSOT 常數 [frontend/lib/constants.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/constants.ts)：首幀透過 `enhanceItineraryMapStyle` 複合 `localizeOpenFreeMapStyle`（100% 保留 `PartnerSpatialMap` 隔離）、**雙 Mapterhorn DEM 分離**（`mapterhorn-terrain` 保留日本 z14–z16 3D 地形；`mapterhorn-hillshade` 鎖 `maxzoom: 12` 徹底消除平視 z13 404 與共源警告）、Apple Maps 柔光 `light`/`sky`、多向 `terrain-hillshade`（插於水體之下且高於 `background`）、原地升級 `building-3d`（`layout` 1m 微圓角、牆角 AO `0.38`/`4m`、消除 `day-map.tsx` 重複 `3d-buildings` z-fighting），並以 `attachMissingStyleImageResolver`（v6 `setMissingStyleImageResolver` ＋ 新鮮 4B `.slice()`）取代過時 `styleimagemissing`。
   - 統一接入 [day-map.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/day-map.tsx)（修 `reuseMaps={true}` `pitch:0/bearing:0` 與原子 `onLoad` 狀態復原、棄 `isStyleLoaded()`）、[FullscreenMapModal.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/FullscreenMapModal.tsx)（補 `© Esri`、錨定 `building-3d`、`try/catch` 護 `toggleMapMode`、連動傾斜 3D 地形）、[MultiDayMasterMap.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/MultiDayMasterMap.tsx)（命令式錨定衛星於 `building-3d` 前、拆分 4 層焦點／淡化路線全升級 `line-layer-opacity`、連動 3D 巡航導覽 60° 地形隆起）與 [PoiPoolMap.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/poi/PoiPoolMap.tsx)（維持平面 2D 零 `setTerrain`），並新增 [map-visual-enhancement-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/map-visual-enhancement-sentinel.test.ts) 與擴充 [map-route-and-modal-regression.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/map-route-and-modal-regression.test.tsx)。

---

### 🏛️ Architecture Decisions

- **AD-337（Vite 建置覆寫保護鎖與 GitHub 雙語社群治理 100% 零信箱與 API 特性契約，補記 `f541dfc` / `2b0bd90`）**：[frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) `overrides.vite`（現 `"^7.3.8"`）嚴禁移除（移除會使 `vitest` 拉入 `vite@8.x` 與 `@vitejs/plugin-react@5.1.4` 衝突），且嚴禁執行 `npm audit fix --force`（實測將 `@serwist/next` 降版並倒退引入易受攻擊的 `minimatch@9.0.9`；裸 `npm audit fix` 雖不降版仍建議以最小 scoped override 控管）。本倉 GitHub `reachability: disabled` 且歷史 11 筆 `development+transitive` `vite` 告警均未觸發 Dependabot 自動開單（僅 runtime overrides 如 `dompurify` 會開安全 PR）。所有 `.github/` 公開治理檔（`SECURITY.md`、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`ISSUE_TEMPLATE/*.yml`、`pull_request_template.md`）必維持零私人信箱外洩（漏洞走 GitHub Private Vulnerability Reporting、個人帳號 `owner.type === "User"` 無組織審核佇列故 CoC 私密檢舉專走 GitHub Trust & Safety 且禁導向遭 `blank_issues_enabled: false` 封鎖之空白 Issue、商業授權導向 `TRADEMARK.md`）、全絕對 HTTPS URL（防 `/security/policy` 與 `?tab=*-ov-file` 相對斷鏈）、對齊 `PolyForm Noncommercial 1.0.0`＋`successors and assigns`＋`moral rights` 不行使條款，並僅於 `.github/workflows/ci.yml` 對稱忽略非可執行文件（絕不含 `.github/workflows/**` 或進入 SW Precache 之 `frontend/public/LICENSE-ASSETS.md`）；驗收 GitHub REST API `community/profile` 時須知其無 `files.security_policy` 鍵（僅計 7 項）且目錄型 YAML Issue Forms 之 `files.issue_template` 會維持 `null`（必以 `health_percentage === 100` ＋ `contents/.github/ISSUE_TEMPLATE` 雙驗）；無障礙合規聲明維持暫緩至 WebGL 地圖完成正式稽核。
- **AD-338（Dependabot `update-types` 零 `versions:` 治理、YAML 繞過哨兵、雙版本作用域 Overrides、Worker 版號正規化與 Sentinel 精簡切片契約，`2cbd4a9`）**：[.github/dependabot.yml](file:///d:/Project/tabiji/travel-pwa/.github/dependabot.yml) `/frontend` 封鎖常規大版 PR 必僅使用 `update-types: ["version-update:semver-major"]`（與 `lucide-react` `version-update:semver-minor`）且**嚴禁寫入 `versions:` 鍵**（實查 `dependabot-core` `ignore_condition.rb` 證實 `versions:` 會連帶壓制 Dependabot Security Updates），由 [wave2-auth-and-refresh-storm-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-auth-and-refresh-storm-sentinel.test.ts) 以去註解 `/frontend` 區段結構化正則 `(?:^|[\s,{[-])["']?versions["']?\s*:` 封鎖 YAML 序列（`- versions:`）與行內映射（`{ versions: }`）繞過，並維持 `maplibre-gl`/`react-map-gl` 於 `groups.npm-dependencies.exclude-patterns`；更新規則必**先推送 `main` 再關閉舊大版 PR** 防秒重開並解封 10-PR 配額；GitHub `dependabot/alerts` API 須區分 `auto_dismissed` 與 `dismissed`。`frontend/package.json` 傳遞依賴修補必用互不重疊版本作用域 override（`semver@^6.0.0: ^6.3.2`、`semver@^7.0.0: ^7.8.6`、`parse5@^8.0.0: ^8.1.1`；因 `dependabot-core` 不自動清理 overrides，須於未來升級 `eslint@10+`/`jsdom@31+` 時手動回收），`maplibre-gl` 精確鎖版升級至 `6.23.1`。`frontend/lib/maplibre-worker.ts` `resolveMapLibreWorkerVersion()` 必採 `.trim()`＋`MAX_MAPLIBRE_VERSION_LEN = 64`＋`!trimmed.includes("..")`＋嚴格錨定線性 SemVer 正則（禁先剝字元再驗，並拒收尾點 `6.23.1-rc.` 合成 `..mjs`），不合規一律回退常數 `"6.23.1"`。Security Sentinel 候選檔（`docs/security/history/candidates/candidates_*.json`）一律採精簡 `start_line`/`end_line` 切片格式（`~2–5 KB`，禁內嵌 80KB+ 原始碼觸發 120s 逾時 `INCONCLUSIVE`），遇 `INCONCLUSIVE` 必重跑至 `0` 且嚴禁以舊版 precheck `DISMISSED` 頂替。
- **AD-339（OpenFreeMap 不可變時間戳 `.pbf` `CacheFirst`、敏感 API 首位鎖死、Worker `immutable`、CF `/sw.js` 4h 零空窗切換與 SW Gate 5 契約，`db72f48`）**：[frontend/lib/sw-routing.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/sw-routing.ts) `isImmutableOpenFreeMapTileRequest()` 必嚴驗 `!sameOrigin`、`GET`、`https:`、精確主機 `tiles.openfreemap.org`、空埠、空查詢字串與線性 $O(1)$ 時間戳正則 `/^\/planet\/\d{8}_\d{6}(?:_[a-z0-9]{1,8})?\/\d{1,2}\/\d{1,7}\/\d{1,7}\.pbf$/`（全球適用 30d/500 筆；Esri 衛星續走 `CacheFirst` 14d/100；`tiles.mapterhorn.com` 不在 `map-tiles-immutable` 內）。[frontend/app/sw.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts) 必將 `isSensitiveOrDynamicApiRequest`（`NetworkOnly`）鎖定於 `runtimeCaching` Index 0，並將 `map-tiles-immutable`（`CacheFirst`, 30d, 500 筆, `statuses:[200]`, `purgeOnQuotaError:true`）置於可變 `map-tiles`（`NetworkFirst`, 4s）之前；[sw-security-hygiene-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/sw-security-hygiene-sentinel.test.ts) Gate 5 強制斷言編譯後 `public/sw.js` `self.__SW_MANIFEST` 僅含唯一 `/maplibre/maplibre-gl-worker-<installed>.mjs`（杜絕升版漏跑 `build-sw.mjs` 假綠）。[frontend/next.config.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/next.config.mjs) 僅針對 `/maplibre/maplibre-gl-worker-:version([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z._-]+)?).mjs` 補 `Cache-Control: public, max-age=31536000, immutable`（繼承 5 條全域安全標頭且絕不匹配 `/sw.js`）。**MapLibre Worker 升版零空窗 SOP**：因 `www.tabijiapp.com/sw.js` 具 Cloudflare `max-age=14400`（4h，瀏覽器 `{ updateViaCache: "none" }` 不繞過 CF 邊緣）而新舊 `.mjs` 屬 `DYNAMIC`，Vercel `READY` 後必比對 `travel-pwa-five.vercel.app/sw.js` 與 `www.tabijiapp.com/sw.js` ETag，不一致即對 Cloudflare 執行單 URL 清除 `https://www.tabijiapp.com/sw.js`（另留意 `6.23.1` 剝除 `sourceMappingURL` 後 Worker 為 `506,787 B`，距 `> 500_000` 哨兵僅餘 `~6.8 KB` 空間）。[frontend/app/layout.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/layout.tsx) 之 `https://tiles.openfreemap.org` `preconnect`（必帶 `crossOrigin="anonymous"` 建無 Cookie CORS 連線池供 MapLibre 複用）與 `dns-prefetch` 必排於 2 張開場 `preload` 之後。
- **AD-340（MapLibre `6.23.1` 四行程地圖視覺增強引擎、雙 Mapterhorn DEM 分離、`building-3d` 原地升級、API 邊界與 `PartnerSpatialMap` 隔離契約，待推 11 檔）**：[frontend/lib/map-visual-enhancement.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/map-visual-enhancement.ts) `enhanceItineraryMapStyle` 專供 4 支行程地圖（`DayMap`、`FullscreenMapModal`、`MultiDayMasterMap`、`PoiPoolMap`），不可變複合 `localizeOpenFreeMapStyle`（維持 `PartnerSpatialMap.tsx` `AD-321/325` 0 汙染）。**正式結案 `map_webgl.md` Mapterhorn 權衡**：以雙 DEM 來源物理分離 `mapterhorn-terrain`（不鎖 `maxzoom` 保日本傾斜 `z14–z16`）與 `mapterhorn-hillshade`（鎖 `maxzoom: 12` 專供 `z5..z13` `multidirectional` `terrain-hillshade`，同時消滅 MapLibre 共源警告與 `roundZoom` 台北／首爾／曼谷 `z13` 404），`terrain-hillshade` 插於 `waterway_tunnel`/`water` 之前（無水體樣式必跳過 `type === "background"` 層免遭不透明背景遮死）。`maplibre-gl@6.23.1` 無獨立 `setFog()`（遠景霧氣整合於 `sky`），且 `fill-extrusion-ambient-occlusion-ground-*` 尚未實裝（僅啟用 `wall-intensity`/`wall-radius`）。原地升級 OpenFreeMap `liberty` 既有 `building-3d`（`layout["fill-extrusion-rounded-corner-distance"] = 1`、牆角 AO `0.38`/`4m`、安全 `coalesce` PLOD，補插受 `nextSources.openmaptiles && !hasAnyBuilding3dId` 保護防重複 ID 炸 `validateStyleMin`），徹底移除 `day-map.tsx` 重複 `3d-buildings`；半透明路線全面升級 `line-opacity: 1` ＋ 資料常數 `line-layer-opacity`（`MultiDayMasterMap` 拆為 `dimmed`/`focus` 4 層保 `line-offset` 與 `transit` 虛線）；全站改用 v6 `attachMissingStyleImageResolver`（`setMissingStyleImageResolver` ＋ 每次新建 4B `TRANSPARENT_1X1_RGBA.slice()` 防 Worker Transfer 分離 ＋ `WeakSet` 冪等 ＋ `__resetVisualEnhancementRegistryForTesting()`），0 殘留 `styleimagemissing`。
- **AD-341（`DayMap` `reuseMaps={true}` 傾角歸零原子同步、`FullscreenMapModal` 中途樣式容錯與 `MultiDayMasterMap` 命令式衛星錨定契約，待推 11 檔）**：`DayMap` 於 `reuseMaps={true}` 下 `initialViewState` 必顯式宣告 `pitch: 0, bearing: 0`，且 `handleMapLoad` 必以 `mapModeRef.current` 原子呼叫 `updateLayerVisibility(isSatellite, map)`（以 `getStyle?.()`＋逐層 `getLayer?.()`＋`try/catch` 取代 `isStyleLoaded()` `FP-173`）與 `syncDynamicTerrainByPitch(map)`，杜絕切回列表重開卡死 45° 傾斜與 1.2x 地形。`FullscreenMapModal` 與 `MultiDayMasterMap` 統一由 `onLoad` 命令式掛載 `satellite`（含 `attribution: '© Esri'`）並以 `getSatelliteAnchorLayerId(map)` 錨定於 `building-3d` 之前（無則回退首個 `symbol[text-field]`，`FP-172`），切換衛星時 `setLayoutProperty('satellite-layer', ...)` 必包 `try/catch` 確保不中斷 `syncHillshadeVisibility`，`onPitch`/`onMoveEnd` 委派純命令式 `syncDynamicTerrainByPitch`（0 `setState` `FP-003`，連動 3D 巡航導覽 60° 地形）；`PoiPoolMap` 維持平面 2D 零 `setTerrain`。

---

### 🔴 Technical Debt & Backlog Register

#### 1. 本期結案對帳
- **`[RESOLVED in f541dfc / 2b0bd90 / 2cbd4a9 / db72f48 + 待推 11 檔]`**：
  - Dependabot Alerts `#128` (`vite`)、`#129` (`semver@6`)、`#131` (`parse5`) 全清零（現 Open Alerts = `0`）。
  - 2026-12-27 日報所列 **Dependabot PR `#56`–`#65` 10 筆積壓與配額餓死** 已 100% 結案（9 筆自動關閉、`#64` 由 `2cbd4a9` 取代關閉、每週群組復活開出 `#68`）。
  - `map_webgl.md` 長期懸留之 **Mapterhorn 3D DEM Maxzoom Coverage Trade-Off (Pending Code Implementation)** 經雙 DEM 來源分離正式結案（兼得台北平視 0 筆 z13 404 與日本傾斜 z14–z16 高程細節）。

#### 2. 固化後續升級守門表（源自 2026-12-28 10 筆大版 PR 實測，避免日後重複稽核）
- **目前線上開放 PR（待下輪審查）**：
  - **`PR #68`**：`bump the npm-dependencies group across 1 directory with 20 updates`（解封後每週 minor/patch 群組）。
  - **`PR #67`**：`bump react-map-gl from 8.1.3 to 8.2.0 in /frontend`（刻意隔離，須獨立驗證 5 支地圖無回歸）。
- **未來大版獨立升級門檻（已由 `dependabot.yml` 靜音防洗版，達門檻再開單案）**：
  - `typescript@7`（Go 重寫）：待 `eslint-config-next` 官方支援 v7。
  - `eslint@10` / `@testing-library/jest-dom@8`：待未來打包升級 Next.js 與 `vitest@5` 時一併處理。
  - `framer-motion@15`（硬體動畫＋退場 `inert` 鎖）：波及 66 檔且跨 3 大版破清單回滾測試，須開專項動畫升級案。
  - `react-zoom-pan-pinch@4`：**高危隱藏地雷（`FP-223`）**，升級前必先調整 [zoomable-image.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/ui/zoomable-image.tsx#L97) `wheel.step`（L97 `wheel={{ step: 0.1 }}`）並於 6 處燈箱實機驗證。
  - `html2canvas-pro@2.7+`：PDF 單測為純 mock（0% 真機 CJK 覆蓋），待下次微調 PDF 匯出時於桌機＋iPhone 實機驗證升級。
  - `jsdom@31`：純測試環境減重（`-17` 套件、移除舊 `ws`），可隨時開獨立輕量減重或隨 Vitest 5 升級。
  - 永不升級／已淘汰：`dotenv`（前端 0 引用已刪除）、`@types/node@26`（超前 Node 24 兩大版）。

#### 3. 固化 MapLibre `6.23.1` 剩餘未啟用功能路線圖（免日後重盤）
- **選配待評估（尚未開啟）**：`distance-from-camera` / `pitch` 遠景建築與標籤淡出；`ScaleControl`（步行尺規）＋ `cooperativeGestures`（防 `/pt/[slug]` 手機捲動搶手勢）；`encoding: "mlt"`（待上游 OpenFreeMap 推出，已留 TODO）；`oklch()` 原生地圖配色；`setTrustedTypesPolicy`（待 Next.js 支援）。
- **刻意不開**：原生 `cluster`（自製編號 `ε-Clustering` 更貼合行程順序）、`heatmap`、原生 `GeolocateControl`、`addProtocol`/`addProjection`/`CustomLayerInterface`/`hash`。

#### 4. 本週期全量記錄收斂之技術債與待辦登錄（源自 `transcript_full.jsonl` 實證）
- **DEBT-SENTINEL-PIN-01（Medium）**：[wave2-auth-and-refresh-storm-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-auth-and-refresh-storm-sentinel.test.ts#L398-L412) 對 `tailwind-merge`（`3.7.3`）、`tailwindcss`（`4.3.5`）、`@tailwindcss/postcss`（`4.3.5`）採精確 `.toBe(...)`（未來三套件發 patch 時將卡住每週 `npm-dependencies` PR，屆時可比照 `next` 改 `semverGte`），且 L412 `semverGte(pkgs['node_modules/ws']?.version, '8.23.2')` 未區分「`ws` 已被完全移除 (`undefined`)」而對 `jsdom@31` 造成誤報；另 [maplibre-worker-and-touch-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/maplibre-worker-and-touch-sentinel.test.tsx#L187) `> 500_000` 對現有 `506,787 B` Worker 僅剩 `~6.8 KB` 餘裕（下輪 MapLibre 瘦身須同步檢視下限）。
- **DEBT-DEAD-CODE-SW-MODAL-01（Low）**：[frontend/lib/hooks.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks.ts#L317) `useServiceWorker()` 為 0 呼叫者死碼（且缺 `{ updateViaCache: 'none' }`）；[FullscreenMapModal.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/FullscreenMapModal.tsx) 目前於現行 Next.js App 路由 0 處掛載（僅由單元／回歸測試與 Sentinel 覆蓋），日後可評估啟用或移除。
- **DEBT-DOCS-DRIFT-01（Low）**：[NOTICE.md](file:///d:/Project/tabiji/travel-pwa/NOTICE.md#L4) 仍殘留不存在的歷史雜湊 `6a115ff`（實查 `v1.0.0-mit-final` tag 實際指向 `33236a0`，`.github/CONTRIBUTING.md` 已避開）；[README.md](file:///d:/Project/tabiji/travel-pwa/README.md#L81-L96) 中英技術棧表尚有輕微版號漂移（`Next.js 16.4 → 16.5.3`、`MapLibre GL 6.9 → 6.23.1`、`Zustand 5.0 → 5.1.1`、`Serwist 9.5 → 9.6.0`、`Python 3.11+ → 3.14`）。
- **DEBT-OVERRIDES-GC-01（Low）**：因 `dependabot-core` 不會自動回收 `overrides`，[frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) 之 `semver@^6.0.0` 與 `parse5@^8.0.0` 須於未來升級 `eslint@10+` / `jsdom@31+` 時手動清理。
- **DEBT-TEST-FLAKY-RSS-01（Low）**：[backend/tests/test_deep_research_news_rss.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_deep_research_news_rss.py) 之 `test_hardening_budget_headroom_preserves_fast_rss_when_lite_and_ddg_both_timeout` 在 `0.55s` vs `0.50s` 時間餘裕偏緊，與 Vitest 等高 CPU 任務併行跑測時可能偶發逾時（循序執行 100% 穩定）。
- **DEBT-DEV-HYGIENE-5173-01（Low）**：[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L830) 與 [cloudflare/edge-shield/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/worker.js#L13) 殘留歷史 `http://localhost:5173`（舊 Vite 埠）CORS 白名單，且 [.gitignore](file:///d:/Project/tabiji/travel-pwa/.gitignore) 未列 `.vite/`，日後順手清理。
- **實體 iPhone 真機驗收**：本次 4 支行程地圖視覺特效（圓角 AO 3D 建築＋山影＋霧氣＋`line-layer-opacity` 離屏 FBO 合成）已於桌機 Chrome 實機驗證 0 錯誤，上線後請以實體 iPhone Safari/PWA 滑動 10 秒確認 60 FPS 與 GPU 散熱手感。

---

### 🛡️ Failed Paths

- **FP-222（`dependabot.yml` 誤用 `versions:` 壓制安全更新、YAML 繞過哨兵、操作反序遭秒重開、10-PR 配額餓死與 `npm audit fix --force` 降版陷阱）**：實讀 `dependabot-core` 原始碼證實 `ignore:` 內寫 `versions: [">= ..."]` 會連帶封鎖 Dependabot Security Updates（必改純 `update-types` 且零 `versions:`，哨兵正則必用 `(?:^|[\s,{[-])["']?versions["']?\s*:` 擋 `- versions:` / `{ versions: }` 繞過）；若先關大版 PR 再推新規則會立即遭機器人重開；10 筆大版 PR 塞爆 `open-pull-requests-limit: 10` 會徹底餓死每週 `minor/patch` 安全更新群組。另實測 `npm audit fix --force` 會把 `@serwist/next` 降回 `9.2.3` 並倒退引入易受攻擊的 `minimatch@9.0.9`；刪除 `overrides.vite` 會拉入 `vite@8.x` 與 `@vitejs/plugin-react@5.1.4` 衝突；在無 `package.json` 之根目錄探測 Vite 會遺留未受 `.gitignore` 保護之 `.vite/`。
- **FP-223（`react-zoom-pan-pinch@4.4.0` PR `#65` CI 假綠但線上燈箱滾輪 100 倍爆衝陷阱）**：因前端單元測試全數 mock 圖片燈箱，PR `#65` 前端 CI 呈現假綠；直接拆解上游 v4 原始碼發現移除 `smoothStep` 改以 `wheel.step * |deltaY|` 計算，搭既有 [zoomable-image.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/ui/zoomable-image.tsx#L97) `wheel={{ step: 0.1 }}` 會使滾輪滾一格直接從 1x 炸到 5x（100 倍爆衝）波及全站 6 處燈箱。凡測試 mock 覆蓋之 UI/PDF 套件大版 PR（含 `html2canvas-pro@2`）絕不可憑 CI 綠燈盲合。
- **FP-224（`resolveMapLibreWorkerVersion()` 先剝字元誤轉版號、尾點合成 `..mjs`、CF 4h `/sw.js` 切換窗與 SW NetworkFirst 拖慢不可變瓦片陷阱）**：在 `maplibre-worker.ts` 中若先以正規移除非法字元再驗證，會將 `"6.23.1-rc?v=1"` 誤轉為 `"6.23.1-rcv1"` 而未回退安全預設；且寬鬆 prerelease 正則 `(?:-[0-9A-Za-z.-]+)?` 會放行 `"6.23.1-rc."` 拼出 `..mjs`（必改 `.trim()`＋`<=64`＋`!includes("..")`＋結構化錨定線性正則）。另 `www.tabijiapp.com/sw.js` 受 Cloudflare `max-age=14400` 4h 邊緣快取而新舊 `.mjs` 屬 `DYNAMIC`（`updateViaCache: "none"` 不繞過 CF），升版 MapLibre Worker 後若未單 URL 清除 CF `/sw.js` 會令新訪客 SW `install` 404；`sw.ts` 將整個 `tiles.openfreemap.org/*` 皆走 `NetworkFirst` 會在每次重開越洋重問新加坡（`372–682 ms`），且實體版號 Worker 缺 `immutable` 標頭會於升版冷啟動額外耗時 `1.01s`。
- **FP-225（單一 Mapterhorn DEM 共用觸發 `roundZoom` z13 404 與共源警告、`building-3d` 重複疊層、`rounded-corner` 誤置 `paint`、無水體背景埋層與 `line-layer-opacity` 常數限制陷阱）**：`hillshade` 雖設 `maxzoom: 13`，但 MapLibre `RasterTileSource.roundZoom=true`/`allowVariableZoom` 在 `z12.5..12.99` 會向上取整請求 `z13` 造成台北／首爾／曼谷 404，且與 `setTerrain` 共用單一 `raster-dem` 來源會觸發官方共源警告（必拆為獨立 `mapterhorn-hillshade` `maxzoom: 12` 與 `mapterhorn-terrain`）；自訂無水體樣式若將 `terrain-hillshade` 硬插 index `0` 會被不透明 `background` 遮死，補插 `building-3d` 漏判 `!hasAnyBuilding3dId` 會重複 ID 爆 `validateStyleMin`；OpenFreeMap `liberty` Index 84 已內建 `building-3d`，另加 `3d-buildings` 會 z-fighting；`fill-extrusion-rounded-corner-distance` 屬 **`layout`** 而非 `paint`、`ambient-occlusion-ground-*` 尚未實作、`6.23.1` 無獨立 `setFog()`（霧氣在 `sky` 內）；`line-layer-opacity` 為資料常數不支援 feature expression，多日路線必拆分為 `dimmed`/`focus` 圖層組。
- **FP-226（`DayMap` `reuseMaps={true}` 跨頁殘留 45° 傾斜與 1.2x 地形、`FullscreenMapModal.toggleMapMode` 未保護 `setLayoutProperty` 中斷山影同步與 Worker Transfer 共享 Buffer 分離陷阱）**：`DayMap` 啟用 `reuseMaps={true}` 時若切至衛星＋傾斜 45° 後返回列表再進日地圖，未在 `initialViewState` 歸零 `pitch: 0, bearing: 0` 且未在 `handleMapLoad` 原子跑 `updateLayerVisibility` ＋ `syncDynamicTerrainByPitch` 會讓地圖卡死在 45° 地形態；Security Sentinel R1 實證 `FullscreenMapModal.toggleMapMode` 中 `setLayoutProperty('satellite-layer', ...)` 若在樣式重載瞬間拋錯會直接中止後續 `syncHillshadeVisibility`（必包 `try/catch`）；v6 `setMissingStyleImageResolver` 若直接重用同一個 `Uint8Array` 會因 Worker Transfer Detachment 失效，每次必傳 `TRANSPARENT_1X1_RGBA.slice()`。
- **FP-227（GitHub `.github/` 相對連結於政策頁籤 404、個人倉儲 CoC 佇列誤判、`community/profile` API 欄位盲區與 Sentinel 82KB 膨脹候選檔逾時掩蓋真漏洞陷阱）**：GitHub 在 `/security/policy`、`?tab=coc-ov-file`、`?tab=contributing-ov-file` 渲染 `.github/*.md` 時不以 `/blob/main/.github/` 為基底，相對路徑 `../LICENSE` 與 `SECURITY.md` 全數 404（必用全絕對 HTTPS URL）；個人帳號（`owner.type === "User"`）無組織「Reported content」審核佇列，且 `blank_issues_enabled: false` 會讓 CoC 導向空白 Issue 成死路；`community/profile` API 無 `files.security_policy` 鍵且目錄型 YAML Issue Forms 之 `files.issue_template` 維持 `null`（必雙驗 `health_percentage === 100` ＋ `contents/.github/ISSUE_TEMPLATE`）。另在 Security Sentinel 實戰中，將 82.9 KB 原始碼直接內嵌進 `candidates_*.json` 導致 `FullscreenMapModal.tsx` 120s 逾時（`INCONCLUSIVE`），若誤以舊版 precheck `DISMISSED` 頂替會漏抓真實 `CONFIRMED` 例外漏洞（必用精簡 `start_line`/`end_line` 切片並收斂至 `0 INCONCLUSIVE`）。

---

### 🎯 Next Steps
1. **確認並推送今日兩組白名單提交（等待人類確認 `GO`，本輪未執行 `git push`）**：
   - **Commit 1（11 檔地圖質感升級＋安全審計）**：`feat(map): add MapLibre 6.23.1 visual enhancements, dual DEM hillshade, and line-layer-opacity`
   - **Commit 2（日報與三層記憶固化）**：`docs(journal,memory): add 2026-12-29 daily report and consolidate Dec 23-29 invariants`
   - 推送上線後於實體 iPhone 確認 4 支行程地圖與 `/pt/fumu` 隔離頁手感與 0 Console 錯誤。
2. **下輪依賴審查**：開新對話依序檢視 `PR #68`（解封後每週 20 項 minor/patch 群組）與 `PR #67`（`react-map-gl 8.1.3 → 8.2.0` 獨立沙盒驗收）。
3. **本聊天室可否刪除評估**：自 `2026-12-23` 至 `2026-12-29` 全部 6 大主題（Vite `#128`、Traffic／社群治理 100%、10 筆 Dependabot PR 守門表、`maplibre-gl@6.23.1`＋CF `/sw.js` 零空窗切換、瓦片／Worker 秒開、MapLibre 質感組＋剩餘未開清單）之實證數據、架構決策（`AD-337–341`）、踩坑教訓（`FP-222–227`）、全量技術債與安全報告均已 100% 寫入版本庫與三層大腦（亦已掃描 `transcript_full.jsonl` 確認 `0` 筆真實 `tbj_rec_*` 密鑰明文外洩）；**待上述 18 檔變更完成 Commit & Push 後，本聊天室即可 100% 安全刪除**（3 張 `.user_uploaded` 截圖均為 GitHub 網頁截圖，無任何不可替代原始資產）。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-VITE-OVERRIDE-AND-BILINGUAL-GITHUB-GOVERNANCE-01",
    "title": "Vite 覆寫保護鎖與 GitHub 雙語社群治理 100% 零信箱與 API 特性契約 (AD-337)",
    "content": "frontend/package.json overrides.vite（現 ^7.3.8）嚴禁移除（移除會令 vitest 拉入 vite@8.x 與 @vitejs/plugin-react@5.1.4 衝突），且嚴禁執行 npm audit fix --force（會降版 @serwist/next 並回歸 minimatch@9.0.9）；本倉 GitHub reachability=disabled 且 development+transitive vite 告警歷史上不會觸發 Dependabot 安全 PR。.github/ 公開治理檔（SECURITY.md、CONTRIBUTING.md、CODE_OF_CONDUCT.md、ISSUE_TEMPLATE/*.yml、pull_request_template.md）必保持 0 私人信箱（私密漏洞回報走 GitHub Private Vulnerability Reporting、個人帳號 owner.type==='User' 無組織審核佇列故 CoC 專走 GitHub Trust & Safety 且禁導向空白 Issue、商務授權導向 TRADEMARK.md）、全絕對 HTTPS URL（防 /security/policy 與 ?tab=*-ov-file 相對斷鏈）、blank_issues_enabled: false、對齊 PolyForm Noncommercial 1.0.0＋successors and assigns＋moral rights 不行使條款，並於 ci.yml 僅對稱 paths-ignore 非可執行文件（嚴禁涵蓋 .github/workflows/** 或 frontend/public/LICENSE-ASSETS.md）。驗收 GitHub REST API community/profile 時須知其無 files.security_policy 鍵且目錄型 YAML Issue Forms 之 files.issue_template 會維持 null（必雙驗 health_percentage===100 與 contents/.github/ISSUE_TEMPLATE）。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-DEPENDABOT-UPDATE-TYPES-AND-SCOPED-OVERRIDES-01",
    "title": "Dependabot update-types 零 versions: 治理、YAML 繞過哨兵、雙版本作用域 Overrides 與 Sentinel 切片契約 (AD-338)",
    "content": ".github/dependabot.yml /frontend 封鎖常規大版 PR 必僅用 update-types: ['version-update:semver-major']（與 lucide-react version-update:semver-minor）且嚴禁寫入 versions: 鍵（dependabot-core ignore_condition.rb 實證 versions: 會連帶壓制 Security Updates），哨兵正則必去註解並以 (?:^|[\\s,{[-])[\"']?versions[\"']?\\s*: 封鎖 - versions: 與 { versions: } 繞過，並維持 maplibre-gl/react-map-gl 於 exclude-patterns；必先推送新規則至 main 再關閉舊大版 PR 防秒重開並解封 10-PR 配額（dependabot/alerts 須區分 auto_dismissed 與 dismissed）。npm overrides 傳遞修補必採互不重疊版本作用域（semver@^6.0.0: ^6.3.2、semver@^7.0.0: ^7.8.6、parse5@^8.0.0: ^8.1.1；Dependabot 不自動清理 overrides 須於未來大版手動回收）。frontend/lib/maplibre-worker.ts resolveMapLibreWorkerVersion() 必採 .trim()＋<=64 字元＋!includes('..')＋嚴格錨定線性 SemVer 正則（禁先剝字元再驗，拒收尾點合成 ..mjs），不合規回退 6.23.1。Security Sentinel candidates_*.json 必採精簡 start_line/end_line 切片（禁內嵌 80KB+ 原始碼致 120s 逾時），遇 INCONCLUSIVE 必重跑至 0 且嚴禁沿用舊 precheck DISMISSED。"
  },
  {
    "domain": "offline_pwa",
    "type": "INVARIANT_RULE",
    "id": "INV-IMMUTABLE-OPENFREEMAP-TILES-AND-WORKER-HEADER-01",
    "title": "OpenFreeMap 不可變時間戳 .pbf CacheFirst、API 首位鎖死、Worker immutable、SW Gate 5 與 CF /sw.js 零空窗契約 (AD-339)",
    "content": "frontend/lib/sw-routing.ts isImmutableOpenFreeMapTileRequest() 必嚴驗 !sameOrigin、GET、https:、精確 host tiles.openfreemap.org、空埠、空 query 與線性 O(1) 正則 /^\\/planet\\/\\d{8}_\\d{6}(?:_[a-z0-9]{1,8})?\\/\\d{1,2}\\/\\d{1,7}\\/\\d{1,7}\\.pbf$/（全球通用；tiles.mapterhorn.com 不在 map-tiles-immutable 內）。frontend/app/sw.ts 必將 isSensitiveOrDynamicApiRequest (NetworkOnly) 置於 runtimeCaching Index 0，並以 map-tiles-immutable (CacheFirst, 30d, 500 筆, statuses:[200], purgeOnQuotaError:true) 優先於可變 map-tiles (NetworkFirst, 4s)；sw-security-hygiene-sentinel.test.ts Gate 5 必驗證編譯後 public/sw.js self.__SW_MANIFEST 僅含唯一當前 maplibre-gl 版號 Worker（6.23.1 剝除 sourceMappingURL 後為 506,787 B，距 >500,000 哨兵僅餘 ~6.8 KB）。frontend/next.config.mjs 僅對 /maplibre/maplibre-gl-worker-:version(...).mjs 加 Cache-Control: public, max-age=31536000, immutable（保 5 條安全標頭且絕不匹配 /sw.js）。MapLibre Worker 升版後因 www/sw.js 具 Cloudflare max-age=14400 (4h) 而 .mjs 為 DYNAMIC（updateViaCache:'none' 不繞過 CF），Vercel READY 後必比對雙網域 /sw.js ETag 並對 Cloudflare 單 URL 清除 https://www.tabijiapp.com/sw.js。layout.tsx 於雙 splash preload 後加入 crossOrigin='anonymous' preconnect 與 dns-prefetch 至 https://tiles.openfreemap.org。"
  },
  {
    "domain": "map_webgl",
    "type": "INVARIANT_RULE",
    "id": "INV-MAPLIBRE-6231-VISUAL-ENGINE-AND-DUAL-DEM-01",
    "title": "MapLibre 6.23.1 四行程地圖視覺引擎、雙 Mapterhorn DEM 分離、building-3d 原地升級與 Partner 隔離契約 (AD-340)",
    "content": "frontend/lib/map-visual-enhancement.ts enhanceItineraryMapStyle 專供 4 支行程地圖（DayMap、FullscreenMapModal、MultiDayMasterMap、PoiPoolMap），不可變複合 localizeOpenFreeMapStyle 並維持 PartnerSpatialMap.tsx 100% 隔離。雙 DEM 分離：mapterhorn-terrain 維持 TileJSON 預設保留日本傾斜 z14-z16 3D 地形；mapterhorn-hillshade 鎖 maxzoom: 12 專供 z5..z13 multidirectional terrain-hillshade（插於 waterway_tunnel/water 之前，無水體樣式必跳過 type==='background' 免遭遮蔽），同時消除 MapLibre 共源警告與 roundZoom z13 404。6.23.1 無獨立 setFog()（霧氣在 sky 內）且 ground AO 未實作。原地升級 liberty 既有 building-3d（layout fill-extrusion-rounded-corner-distance: 1、牆角 AO 0.38/4m、安全 coalesce PLOD，補插必驗 nextSources.openmaptiles && !hasAnyBuilding3dId），移除重複 3d-buildings；半透明路線全改 line-opacity: 1 + 資料常數 line-layer-opacity（MultiDayMasterMap 拆 dimmed/focus 4 層）；全站改用 attachMissingStyleImageResolver (setMissingStyleImageResolver + 新鮮 4B .slice() 防 Worker Transfer 分離 + WeakSet + __resetVisualEnhancementRegistryForTesting())，0 殘留 styleimagemissing。"
  },
  {
    "domain": "map_webgl",
    "type": "INVARIANT_RULE",
    "id": "INV-MAP-REUSE-PITCH-RESET-AND-SATELLITE-ANCHOR-01",
    "title": "DayMap reuseMaps 傾角歸零原子同步、FullscreenMapModal 樣式容錯與 MultiDayMasterMap 衛星錨定契約 (AD-341)",
    "content": "DayMap 在 reuseMaps={true} 下 initialViewState 必顯式宣告 pitch: 0, bearing: 0，handleMapLoad 必依 mapModeRef.current 原子呼叫 updateLayerVisibility(isSatellite, map)（改驗 getStyle?.() + 逐層 getLayer?.() + try/catch 取代 isStyleLoaded()）與 syncDynamicTerrainByPitch(map) 防重掛載卡死 45° 地形。FullscreenMapModal 與 MultiDayMasterMap 統一於 onLoad 命令式掛載 satellite（含 attribution: '© Esri'）並以 getSatelliteAnchorLayerId(map) 錨定於 building-3d 之前（無則回退首個 symbol[text-field]），切換衛星之 setLayoutProperty('satellite-layer', ...) 必包 try/catch 避免中斷 syncHillshadeVisibility；onPitch/onMoveEnd 僅呼純命令式 syncDynamicTerrainByPitch（0 setState，連動 3D 巡航 60° 地形）；PoiPoolMap 維持平面 2D 零 setTerrain。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-222",
    "title": "dependabot.yml 誤寫 versions: 壓制安全更新、YAML 繞過哨兵、先關 PR 遭重開、10-PR 配額餓死與 npm audit fix --force 降版陷阱 (FP-222)",
    "content": "dependabot-core 在 ignore: 中若寫 versions: 會連帶抑制 Dependabot Security Updates（必改純 update-types 且零 versions:，哨兵正則必用 (?:^|[\\s,{[-])[\"']?versions[\"']?\\s*: 擋 - versions: / { versions: } 繞過）；未先推新規則至 main 就關大版 PR 會被機器人立即重開；10 筆大版 PR 塞爆限額會餓死每週 minor/patch 群組。另 npm audit fix --force 會降版 @serwist/next@9.2.3 並回歸易受攻擊 minimatch@9.0.9；移除 overrides.vite 會拉入 vite@8.x 撞 @vitejs/plugin-react@5.1.4 衝突；在無 package.json 之根目錄探測 Vite 會遺留未忽略之 .vite/。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-223",
    "title": "react-zoom-pan-pinch@4.4.0 PR #65 CI 假綠但線上燈箱滾輪 100 倍爆衝陷阱 (FP-223)",
    "content": "因前端測試全數 mock 圖片燈箱，Dependabot PR #65 (react-zoom-pan-pinch@4.4.0) CI 呈假綠，但實讀上游原始碼發現 v4 移除 smoothStep 改以 wheel.step * |deltaY| 計算，搭 frontend/components/ui/zoomable-image.tsx#L97 wheel={{ step: 0.1 }} 會導致滾輪一格從 1x 炸至 5x（100 倍爆衝）波及全站 6 處燈箱。凡測試高度 mock 之 UI/PDF 大版套件（含 html2canvas-pro@2）嚴禁憑 CI 綠燈盲合。"
  },
  {
    "domain": "offline_pwa",
    "type": "FAILED_PATH",
    "id": "FP-224",
    "title": "maplibre-worker.ts 先剝字元誤轉版號、尾點合成 ..mjs、CF 4h /sw.js 切換窗與 SW NetworkFirst 拖慢不可變瓦片陷阱 (FP-224)",
    "content": "resolveMapLibreWorkerVersion() 若先移除非法字元再驗正則會把 '6.23.1-rc?v=1' 誤轉成 '6.23.1-rcv1' 而未回退安全版號，寬鬆 prerelease 正則更會放行尾點 '6.23.1-rc.' 拼出 ..mjs。另 www/sw.js 受 Cloudflare max-age=14400 4h 快取而 .mjs 屬 DYNAMIC（updateViaCache:'none' 不繞過 CF），升版 MapLibre Worker 未單 URL 清除 CF /sw.js 會令新訪客 SW install 404；sw.ts 將整個 tiles.openfreemap.org/* 走 NetworkFirst 會讓帶時間戳之不可變 .pbf 每次重開仍越洋重問新加坡（372-682ms），且實體版號 Worker 缺 immutable 標頭會於升版冷啟額外卡頓 1.01s。"
  },
  {
    "domain": "map_webgl",
    "type": "FAILED_PATH",
    "id": "FP-225",
    "title": "單一 DEM 共用觸發 roundZoom z13 404 與共源警告、building-3d 重複疊層、無水體背景埋層、rounded-corner 誤置 paint 與 line-layer-opacity 常數限制陷阱 (FP-225)",
    "content": "MapLibre RasterTileSource.roundZoom=true/allowVariableZoom 在 z12.5..12.99 會對未設 maxzoom: 12 之 hillshade 來源向上請求 z13 導致台北/首爾/曼谷 404，且與 setTerrain 共源會噴官方警告（必拆雙 DEM 來源）；自訂無水體樣式將 terrain-hillshade 硬插 index 0 會被不透明 background 遮死，補插 building-3d 漏判 !hasAnyBuilding3dId 會重複 ID 爆 validateStyleMin；OpenFreeMap liberty Index 84 已內建 building-3d，疊加 3d-buildings 會 z-fighting；fill-extrusion-rounded-corner-distance 屬 layout 非 paint、ground AO 未實作、6.23.1 無獨立 setFog()；line-layer-opacity 不支援資料驅動運算式，多日路線必拆 dimmed/focus 圖層。"
  },
  {
    "domain": "map_webgl",
    "type": "FAILED_PATH",
    "id": "FP-226",
    "title": "DayMap reuseMaps 殘留 45° 地形、FullscreenMapModal 樣式重載拋錯中斷山影同步與共享 Buffer 分離陷阱 (FP-226)",
    "content": "DayMap 開啟 reuseMaps={true} 於衛星＋傾斜 45° 返回再重進時，若未於 initialViewState 歸零 pitch/bearing 並在 onLoad 原子同步 updateLayerVisibility + syncDynamicTerrainByPitch 會卡死於 45° 地形；FullscreenMapModal.toggleMapMode 中 setLayoutProperty('satellite-layer', ...) 若遇樣式重載未包 try/catch 會拋錯中斷 syncHillshadeVisibility（Sentinel R1 CONFIRMED）；v6 setMissingStyleImageResolver 若共用同一個 Uint8Array 會因 Worker Transfer 分離失效，必傳新鮮 4B .slice()。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-227",
    "title": "GitHub .github/ 相對連結於政策頁籤 404、個人倉儲 CoC 佇列誤判、community/profile API 盲區與 Sentinel 82KB 候選檔逾時掩蓋真漏洞陷阱 (FP-227)",
    "content": "GitHub 在 /security/policy、?tab=coc-ov-file、?tab=contributing-ov-file 渲染 .github/*.md 時不以 /blob/main/.github/ 為基底，相對連結 ../LICENSE 或 SECURITY.md 會 404（必用全絕對 HTTPS URL）；個人帳號 (owner.type==='User') 無組織 Reported content 審核佇列，且 blank_issues_enabled: false 會讓 CoC 導向空白 Issue 成死路；community/profile API 無 files.security_policy 鍵且目錄型 YAML Issue Forms 之 files.issue_template 維持 null。另 Security Sentinel 候選檔若內嵌 82.9 KB 原始碼會觸發 120s 逾時 (INCONCLUSIVE)，嚴禁以舊 precheck DISMISSED 頂替，否則將漏抓如 FullscreenMapModal.toggleMapMode 般之真實 CONFIRMED 漏洞。"
  }
]
```
