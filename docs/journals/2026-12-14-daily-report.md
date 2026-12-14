# 📅 Daily Report - 2026-12-14 (Wave 3 升級 `maplibre-gl@6.22.0` + `next@16.5.1`、`orjson` 零修補 CVE 永久拔除、實體版號 Worker 防洩漏、手勢四重加固與既有記憶庫大掃除)

> **時間範圍**: `2026-11-28 13:24 (補收 0e373fe) ~ 2026-12-14 04:00` (UTC+8，涵蓋本對話最終輪 Wave 3 全棧升級、資安清零、五雲實機 WebGL E2E 驗收、MapLibre v6.10–v6.22 實碼核查與 3-Tier 領域記憶庫清洗)
> **Git 確定性增量 (`7555e0f..2d4ce6c`, 4 Commits，另補收前期 `0e373fe`)**:
> - `f53be53` `fix(security): remove unpatched orjson, clear CodeQL #177-#180, and align backend deps`
> - `5f442f7` `feat(map): upgrade Wave 3 maplibre-gl@6.22.0 with versioned worker, next@16.5.1, and clear 12 frontend advisories`
> - `d86e4ce` `fix(security): use literal HTTPS origin prefix dispatch in affiliate redirect for CodeQL #181`
> - `2d4ce6c` `fix(map,security): eliminate maplibre package.json bundle leak, strip worker sourceMappingURL, harden pinch/right-click and affiliate redirect gate`
> - **Diff 統計 (`7555e0f..2d4ce6c`)**: `21 files changed, +1,728 insertions / -763 deletions`
> **全棧 Quality Gate 與五雲線上實測結果 (`HEAD = 2d4ce6c`)**:
> - **GitHub Actions & Security**: `CI` ✅、`Deploy Backend to Cloud Run` ✅、`CodeQL` ✅；線上告警 **`CodeQL = 0 / Secret Scanning = 0 / Dependabot = 0`**（CodeQL `#177–#181` 全數自動轉 `fixed`）✅
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`524 targets`** 數學守恆 (`278 remediated, 53 verified/unresolved, 193 dismissed/safe`, `RC=0`) ✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **10/10 神經縫隙 100% 完好無損** ✅
> - **Frontend Gates**: `npm audit` (`0` vulnerabilities)、`npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings)、`npx vitest run` **`147 files / 1,442 passed, 4 skipped`**、`npx next build` **`13/13` routes** (`ANY_PKG_DUMP=false`、線上 `sw.js` `48,935 B`) ✅
> - **Backend Gates**: `pytest -q` **`1,684 passed, 5 skipped`**（含新建 `test_orjson_removal_sentinel.py`）✅
> - **五雲線上實機遙測 (`https://www.tabijiapp.com`)**:
>   - **Cloud Run**: `antigravity-backend-00274-vpl` (`env_count=22`, `0` ERROR logs)；認證 `PUT /api/users/me` UTF-8 讀寫 `200` 並還原 `200` ✅
>   - **Vercel + Cloudflare**: `dpl_HFzUh18FNnh2Ar89uJCgjMALbLic` (`READY/PROMOTED`)；`GET /sw.js` (`200`, `48,935 B`, `cf-cache-status: REVALIDATED`, 無 `sourceMappingURL`, 僅預快取 `maplibre-gl-worker-6.22.0.mjs`)；`GET /maplibre/maplibre-gl-worker-6.22.0.mjs` (`200`, `524,292 B`, `hasSourceMap=false`)；舊 worker / `shared.mjs` / `.map` 全回 `404` ✅
>   - **Real Chrome WebGL & Offline E2E**: `/` (`33/33` `200/204`)、`/official` (`37/37` `200/204`)、`CacheStorage` 命中 `maplibre-gl-worker-6.22.0.mjs`、離線模式 `fetch(worker)` `200` (`524,292 B`)、真 WebGL2 `DayMap` 畫布 `846×520` 渲染 `11` 枚 Marker 且僅載入新版 Worker、`consoleErrors=0`、`pageErrors=[]`、`failedRequests=[]` ✅

---

## 1. 工程與檔案異動總覽

1. **後端安全拔除 `orjson`、CodeQL `#177–#181` 清零與分潤轉址縱深加固（`f53be53`, `d86e4ce`, `2d4ce6c`）**：
   - [backend/services/geocode_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/geocode_service.py)、[backend/routers/users.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/users.py)、[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)、[backend/requirements.txt](file:///d:/Project/tabiji/travel-pwa/backend/requirements.txt)、[backend/Dockerfile](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile)：全倉拔除具 4 項未修補 Trail of Bits CVE（含單一 worker 跨請求雜湊碰撞 `CVE-2026-111182`）之 `orjson==3.13.0`，改用 Python 3.14 標準庫 `json`；同步對齊 `google-genai>=3.7.0`、`rapidfuzz>=3.14.7`、`cryptography>=51.0.1`；新建 [backend/tests/test_orjson_removal_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_orjson_removal_sentinel.py) 永久封鎖重新引入。
   - [backend/routers/affiliate.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/affiliate.py) 與 [backend/tests/test_affiliate_safety_net_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_affiliate_safety_net_sentinel.py)：改用 6 主機字面量 HTTPS origin 前綴派發（`"https://<host>/" + suffix`）徹底消除 CodeQL `#181` (`py/url-redirection`) 污點，並新增封鎖 query 反斜線（`\`）、路徑參數（`params` `;`）與錨點（`fragment` `#`）。
2. **前端 Wave 3 升級 `maplibre-gl@6.22.0` + `next@16.5.1`、實體版號 Worker 與手勢四重加固（`5f442f7`, `2d4ce6c`）**：
   - [frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) & `package-lock.json`：升級 `maplibre-gl@6.22.0`（`@maplibre/maplibre-gl-style-spec@27.3.0/27.4.0`）、`next@16.5.1`、`eslint-config-next@16.5.1`（保留 `eslint-plugin-react-hooks@7.0.1` override）、`tailwind-merge@3.7.3`、`@supabase/supabase-js@2.120.0`、`@playwright/test@1.65.2`、`@types/react@19.3.3`、`baseline-browser-mapping@2.11.42` 與 Radix UI 補丁，同步清除全部 12 項前端 advisory（`ws@8.23.2`、`js-yaml@4.3.3`、`flatted@3.6.1`、`brace-expansion@1.1.22`、`minimatch@11.0.13`、`glob@14.0.9`、`path-scurry@3.0.3`，並完整保留 `eslint@9` 相依之 `minimatch@3.1.5` 與 `tailwindcss@4.3.5`）。
   - [frontend/scripts/copy-maplibre-worker.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/scripts/copy-maplibre-worker.mjs)、[frontend/next.config.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/next.config.mjs)、[frontend/lib/maplibre-worker.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/maplibre-worker.ts)：實作實體版號 Worker 檔名 `/maplibre/maplibre-gl-worker-6.22.0.mjs`（跳過 0-byte `shared.mjs`、自動清舊檔與 `*.map`、剝除檔尾懸空 `//# sourceMappingURL=...`），並於建置期透過 `next.config.mjs` `env.NEXT_PUBLIC_MAPLIBRE_VERSION` 內聯純版號字串，根除 Turbopack 將整份 6.7KB `maplibre-gl/package.json` 打包洩漏進瀏覽器 chunk 之缺陷。
   - [frontend/components/day-map.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/day-map.tsx)、[frontend/components/FullscreenMapModal.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/FullscreenMapModal.tsx)、[frontend/components/itinerary/MultiDayMasterMap.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/MultiDayMasterMap.tsx)、[frontend/components/poi/PoiPoolMap.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/poi/PoiPoolMap.tsx)：全 4 支地圖統一走 `configureMapLibreWorker()`；3 支長按地圖補齊單指 `onTouchStart` 重置平移鎖、雙指捏合（`touches.length > 1`）即刻上鎖清計時器、以及桌機右鍵/中鍵（`button !== 0`）不啟左鍵長按計時器防雙重觸發，由新建 [frontend/__tests__/maplibre-worker-and-touch-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/maplibre-worker-and-touch-sentinel.test.tsx)（393 行）永久鎖死。
3. **前期 `0e373fe`（2026-11-28 Wave 1+2）經驗補收與 3-Tier 既有記憶庫大掃除**：
   - 補收 `0e373fe` 尚未固化至領域庫之核心決策（CI Node `20 -> 24`、`eslint-plugin-react-hooks@7.0.1` 鎖定、留守 `tailwind-merge@3.7.0` 避開 `3.7.1` `#761` `leading-none` 破壞性回歸至 `3.7.2` `#769` 回滾後才升 `3.7.3`）。
   - 同步清洗 `.agents/memory.md` 與全 6 份 `.agents/domains/*.md` 中的過時／自相矛盾／重複條目（修正 `backend_concurrency.md` `Python 3.11+`、`2.5s` vs `3.5s`、舊 `orjson` 條目；修正 `map_webgl.md` 舊 `map.transform` 雙套件鎖、單日 2D 衝突與 Mapterhorn z12 真實覆蓋現況；修正 `devops_security.md` L102 UUID/1Password 自相矛盾、`requirements-test.txt` 幻覺檔名與重複條目；統一 3 份領域庫對 `public/sw.js` 提交方針）。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **MapLibre GL JS 跨 13 個版本躍升至 `6.22.0`（零白屏、零降級）**：全站 4 張地圖自動獲得 v6.10–v6.22 共 58 項上游實證修復，包含 iOS 切背景 Worker 回收復原（`#8461`）、Safari 26.6+ 喚醒不卡死（`#8780`）、回前景不再縮成 1px 殘影（`#8837`）、3D 地球背面／過渡期 Marker 不穿牆不懸浮（`#9207`/`#9223`）、3D 地形動態切換不亂跳不鑽地底（`#8548`/`#9036`/`#8719`）、Esri 衛星圖分數縮放清晰度（`#1590`）與移除地圖／GeoJSON source 零記憶體洩漏（`#8585`/`#8969`/`#9175`）。
- **前後端供應鏈資安全面清零（GitHub Security `0 / 0 / 0`）**：主動補齊 GitHub Global Advisory DB 尚未同步的 4 項 `orjson` CVE 與 11 項前端傳遞套件漏洞，外加 CodeQL `#177–#181` 全部自動結案為 `fixed`。
- **地圖微體驗與網路衛生再進化**：瀏覽器少下載 6.7KB 無用 `package.json`、DevTools 消除無意義 `.map` 404、手機單指長按插針與雙指縮放不再打架、桌機長按右鍵不再雙重彈窗。

### 🏛️ Architecture Decisions
- **AD-291（全倉永久拔除未修 CVE `orjson`、改採 Python 3.14 標準庫 `json` 與上游 Repo 層 Advisory 盲區主動巡檢契約）**：鑑於 `orjson==3.13.0` 爆出 4 項 Trail of Bits 未修補 CVE（含單一 worker 跨請求雜湊碰撞 `CVE-2026-111182`）且 FastAPI 已走原生 Pydantic v2 Rust 序列化，全倉徹底拔除 `orjson` 改用 Python 3.14 標準庫 `json` 並以 [test_orjson_removal_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_orjson_removal_sentinel.py) 永久封鎖重新引入。資安盤點不可僅依賴 GitHub Global Advisory DB / Dependabot，必交叉查核上游 repo-level advisories 與傳遞依賴樹。
- **AD-292（MapLibre 同源實體版號 Worker 管線、建置期版本內聯與 Serwist `PrecacheRoute` 禁 `?v=` 契約）**：`maplibre-gl >= 6.13` Worker 為自包含單檔（`shared.mjs` 退化為 0 byte），且本專案 `sw.ts` 啟用 `skipWaiting: true, clientsClaim: true`、Cloudflare 對 `www/sw.js` 設 4h 快取、Serwist `PrecacheRoute` 僅忽略 `utm_*`/`fbclid`。故 Worker 必由 [copy-maplibre-worker.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/scripts/copy-maplibre-worker.mjs) 產出實體版號檔名 `/maplibre/maplibre-gl-worker-<version>.mjs`（嚴禁 `?v=` query 破離線快取）、跳過 0-byte `shared.mjs`、清除舊版與 `*.map` 並剝除檔尾懸空 `//# sourceMappingURL=...`；前端版號必由 [next.config.mjs](file:///d:/Project/tabiji/travel-pwa/frontend/next.config.mjs) 建置期以 `env.NEXT_PUBLIC_MAPLIBRE_VERSION` 內聯純字串（嚴禁前端直引 `maplibre-gl/package.json` 致 Turbopack 打包外洩 6.7KB JSON）。
- **AD-293（MapLibre v6.11+ 觸控長按接軌、雙指捏合即時鎖定與桌機右鍵防重觸三層手勢守衛契約）**：`maplibre-gl >= 6.11` 內建單指 500ms 觸控長按派發合成 `contextmenu`。全站 3 支長按插針地圖（`day-map.tsx`、`FullscreenMapModal.tsx`、`MultiDayMasterMap.tsx`）必同時落實：(1) 單指 `onTouchStart` 重置 `isMoveDetectedRef.current = false`（防止滑完地圖後永遠鎖死長按）；(2) 多指 `touches.length > 1` 立刻設 `isMoveDetectedRef.current = true` 並清計時器（防雙指縮放誤開抽屜）；(3) `handlePointerStart` 檢查 `mouseButton !== 0` 早退（僅左鍵啟 500ms 計時器，右鍵交原生 `onContextMenu` 單次觸發防雙重開窗），由 [maplibre-worker-and-touch-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/maplibre-worker-and-touch-sentinel.test.tsx) 鎖死。
- **AD-294（分潤轉址閘道字面量 HTTPS Origin 前綴派發與 `params`/`fragment`/Query `\` 阻斷契約）**：[backend/routers/affiliate.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/affiliate.py) 在完成 5 輪收斂解碼與 6 主機 `ALLOWED_REDIRECT_HOSTS` 驗證後，必額外阻斷 `parsed_dest.params`（`;`）、`parsed_dest.fragment`（`#`）與 `\\` in `parsed_dest.query`，並以各主機硬編碼字面量 HTTPS origin 常數（`"https://<host>/" + suffix`）重組 302 目標，同時達成執行期縱深防禦與 CodeQL `py/url-redirection` 零污染流結案。
- **AD-295（分波可控依賴升級、CI Node 24 對齊、React Compiler 鎖定與 `tailwind-merge` 回歸隔離契約 — 補收 `0e373fe` + `5f442f7`）**：大型相依升級必採分波隔離（Wave 1+2 基礎設施先升 Node `20 -> 24` 齊 Vercel、保留 `eslint-plugin-react-hooks@7.0.1` override 護 React Compiler、留守 `tailwind-merge@3.7.0` 避開 `3.7.1` PR `#761` 造成 88 處 `leading-none` 破壞性回歸，待上游 `3.7.2` PR `#769` 回滾後再於 Wave 3 升 `3.7.3`；`maplibre-gl` 獨立於 Wave 3 沙盒驗證升級）；傳遞依賴修復禁全域 override `minimatch` 至 `^11`（須保護 `eslint@9` CJS `minimatch@3.1.5`）並禁無腦 `npm audit fix`（會誤降 `tailwindcss@4.3.5`）。

### 🔴 Technical Debt & Open Follow-Up Register
- **DEBT-MAP-MAPTERHORN-MAXZOOM-01（Mapterhorn `maxzoom: 12` 實碼未落地取捨）**：實測 `tiles.mapterhorn.com` 在東京（z12–z16）與京都（z13–z14）已具 `200` 高精度 DEM，但台北／首爾／曼谷於 z13+ 仍回 `404`；現行 `day-map.tsx:794-801` 與 `constants.ts:70-77` 未寫 `maxzoom: 12`（靠 `6.22.0` `#9198` 防止 404 卡死 `idle`）。日後若優先靜音台韓泰 404 可顯式補 `maxzoom: 12`。
- **DEBT-MAP-FULLSCREEN-SATELLITE-01（`FullscreenMapModal.tsx:578` 衛星底圖模式待實機複查）**：[FullscreenMapModal.tsx:578](file:///d:/Project/tabiji/travel-pwa/frontend/components/FullscreenMapModal.tsx#L578) 將 `MAP_STYLES.SATELLITE`（Esri raster tile 模板 URL 而非 Style JSON）直接傳入 `<Map mapStyle={...} />`，與 `day-map.tsx:805-822` 用 `addSource('satellite', { type: 'raster', tiles: [...] })` 不同，建議下輪開專項實機檢核並修復。
- **DEBT-SW-TRACKED-FILE-SYNC-01（本機 Git 追蹤 `frontend/public/sw.js` 滯後）**：線上 `www.tabijiapp.com/sw.js` 已經 Vercel build 更新為 `maplibre-gl-worker-6.22.0.mjs`（`48,935 B`），但 Git 版控內的 `frontend/public/sw.js` 仍停在 `34939a1` 舊 worker 檔名；下輪異動 SW 時同步重跑 `copy-maplibre-worker.mjs && build-sw.mjs` 提交即可。
- **DEBT-SEC-WATCHLIST-20261214（低優先追蹤與資安台帳增量）**：① `anyio==4.16.0` (`GHSA-g36m-r6gw-cj73`，本專案未呼叫受影響路徑，待上游補丁)；② 新開兩筆非資安 Dependabot PR `#46`（`google-genai>=3.9.0`）與 `#50`（`react-virtuoso 4.18.25`）；③ `docs/security/security-coverage-ledger.json` 維持 `524 targets` 數學守恆，留待下次 `/security-audit` 統一登錄 `orjson` 與 CodeQL `#177–#181` 結案；④ 若先前測試用 Gemini 金鑰尚未於 Google AI Studio 撤銷，可擇期撤銷。

### 🛡️ Failed Paths
- **FP-167（GitHub Global Advisory DB / Dependabot 滯後盲區：未同步 4 項 `orjson` CVE 與 11 項前端漏洞陷阱）**：即使 GitHub Security Dependabot 面板顯示 `0 open`，實查上游 repo-level advisories 仍發現 `orjson==3.13.0` 具 4 項未修補 Trail of Bits CVE，以及 `ws`/`js-yaml`/`flatted`/`brace-expansion`/`minimatch`/`glob`/`path-scurry` 11 項已發補丁但尚未同步的傳遞漏洞。深度依賴稽核必主動交叉比對上游 repo advisory 與 lockfile。
- **FP-168（`?v=<version>` 查詢參數破壞 Serwist `PrecacheRoute` 離線命中與 0-byte `shared.mjs`／懸空 `.map` 404 陷阱）**：為解 Cloudflare 4h 快取與 `skipWaiting + clientsClaim` 期間 MapLibre Worker 版本錯配（`#9268` `_mult` 崩潰）若在 Worker URL 附加 `?v=6.22.0`，因 Serwist `PrecacheRoute` 預設僅忽略 `utm_*`/`fbclid`，將導致離線 100% Cache Miss；同時 `maplibre-gl >= 6.13` 複製 0-byte `shared.mjs` 無意義且原樣複製 `worker.mjs` 會保留指向不存在 `.map` 的 `//# sourceMappingURL=...` 觸發 DevTools 404。必改採實體版號檔名並剝除 `sourceMappingURL`。
- **FP-169（Turbopack 前端直引 `maplibre-gl/package.json` 外洩 6.7KB 元資料至瀏覽器 Chunk 陷阱）**：在前端模組寫 `import maplibrePkg from "maplibre-gl/package.json"` 再取 `maplibrePkg.version` 時，Turbopack 不會 tree-shake JSON 鍵值，直接把含 `devDependencies`、`scripts` 與倉庫資訊的整份 6.7KB JSON 序列化進客戶端 JS bundle。版號必於 `next.config.mjs` 建置期讀出並以 `env.NEXT_PUBLIC_MAPLIBRE_VERSION` 內聯為純字串。
- **FP-170（MapLibre v6.11+ 觸控長按缺 `onTouchStart` 重置、雙指捏合誤彈抽屜與桌機右鍵雙重觸發陷阱）**：既有地圖僅在 `onMouseDown` 重置 `isMoveDetectedRef.current = false`，手機用戶只要滑過一次地圖，後續所有 500ms 長按全被舊鎖吞掉；補上 `onTouchStart` 後若未區分 `touches.length > 1`，雙指縮放又會誤觸長按插針；桌機右鍵按住 `>= 500ms` 若未在 `handlePointerStart` 排除 `mouseButton !== 0`，則會與原生 `onContextMenu` 雙重觸發 `handleMapLongPress`。
- **FP-171（CodeQL `py/url-redirection` 驗證後原字串仍帶污點與 `tailwind-merge@3.7.1` `#761` 破壞性回歸陷阱）**：即便完成 `urlparse().hostname in ALLOWED_REDIRECT_HOSTS` 檢驗，CodeQL 仍視原始 `final_destination` 具污染流（`#181`），必改以字面量常數 HTTPS origin 前綴派發切斷污點；另 `tailwind-merge@3.7.1`（PR `#761`）曾停止字級覆寫先前 `leading-*`，會破壞全站 88 處 `leading-none`（直至 `3.7.2` PR `#769` 回滾才恢復相容），升級前必查 Upstream PR 與全站類別回歸。

### 🎯 Next Steps
1. 確認是否要將本輪 `docs/journals/2026-12-14-daily-report.md` 與清洗後的 `.agents/` 記憶庫檔案推送至 `origin/main` 備份。
2. 選配地圖高 ROI 體驗升級（隨時可開新對話啟動）：① 用 `calculateAnchoredCameraOptions` 讓點擊景點紅針自動落在 `POIDetailDrawer` 上方可視區正中央；② 檢查並修復 `FullscreenMapModal.tsx:578` 衛星模式；③ 評估為 3D 視角加入 `v6.22` 免開地形遠景薄霧 (`sky` Fog) 與桌機 `dragRotate={{ around: 'pointer' }}`。
3. 本聊天室（`d8cfd3b` ➔ `2d4ce6c`）所有經驗與高價值資產已 100% 固化至 3 份每日報告（`2026-11-27`、`2026-11-28`、`2026-12-14`）與 6 大領域知識庫，可安心歸檔或刪除。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-DEP-ADVISORY-AND-WAVE-UPGRADE-01",
    "title": "分波可控依賴升級、CI Node 24、React Compiler 鎖定與上游 Repo Advisory 巡檢契約 (AD-291/AD-295)",
    "content": "大型依賴升級必採分波隔離（Wave 1+2 基礎設施先對齊 CI Node 24 與 Vercel、保留 eslint-plugin-react-hooks@7.0.1 override 護 React Compiler、留守有回歸風險的 tailwind-merge/maplibre-gl 獨立驗證）；傳遞依賴修復禁全域 override minimatch 至 ^11（須保留 eslint@9 CJS minimatch@3.1.5）且禁盲跑 npm audit fix（會降版 tailwindcss@4.3.5）。資安稽核不可僅看 GitHub Global Advisory DB / Dependabot（存在同步滯後），必交叉查核上游 repo-level advisories；任何無修補 CVE 套件（如 orjson==3.13.0）一律徹底拔除並寫 Sentinel 測試永久禁引。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-AFFILIATE-LITERAL-ORIGIN-DISPATCH-01",
    "title": "分潤轉址閘道字面量 HTTPS Origin 前綴派發與 params/fragment/Query 反斜線阻斷契約 (AD-294)",
    "content": "backend/routers/affiliate.py redirect_to_partner 於完成 5 輪固定點 unquote 與 6 主機 ALLOWED_REDIRECT_HOSTS 驗證後，必額外阻斷 parsed_dest.params（;）、parsed_dest.fragment（#）與 query 內反斜線（\\），並以各主機硬編碼字面量 HTTPS origin 常數（'https://<host>/' + suffix）重組 302 目標，同時達執行期縱深防禦與 CodeQL py/url-redirection 零污染流結案。"
  },
  {
    "domain": "offline_pwa",
    "type": "INVARIANT_RULE",
    "id": "INV-SW-MAPLIBRE-PHYSICAL-VERSIONED-WORKER-01",
    "title": "MapLibre 實體版號 Worker 與 Serwist PrecacheRoute 禁 ?v= 查詢參數契約 (AD-292)",
    "content": "因 sw.ts 啟用 skipWaiting: true + clientsClaim: true、Cloudflare 對 www/sw.js 設 4h 快取，且 Serwist PrecacheRoute 僅忽略 utm_*/fbclid，MapLibre Worker 嚴禁使用 ?v=<version> 查詢參數（會導致離線 100% Precache Miss）；必由 copy-maplibre-worker.mjs 輸出實體版號檔名 /maplibre/maplibre-gl-worker-<version>.mjs、跳過 0-byte shared.mjs、清除舊檔與 *.map 並剝除檔尾懸空 //# sourceMappingURL=...，同時於 next.config.mjs 建置期以 env.NEXT_PUBLIC_MAPLIBRE_VERSION 內聯版號（禁前端直引 maplibre-gl/package.json 洩漏 6.7KB JSON）。"
  },
  {
    "domain": "ios_ui",
    "type": "INVARIANT_RULE",
    "id": "INV-MAP-LONGPRESS-PINCH-RIGHTCLICK-GUARD-01",
    "title": "MapLibre v6.11+ 觸控長按接軌、雙指捏合即時鎖定與桌機右鍵防重觸守衛契約 (AD-293)",
    "content": "maplibre-gl >= 6.11 單指長按 500ms 原生派發合成 contextmenu。所有支援長按插針之地圖元件（day-map.tsx、FullscreenMapModal.tsx、MultiDayMasterMap.tsx）必同時實作：(1) 單指 onTouchStart 重置 isMoveDetectedRef.current = false 避免滑動後長按失效；(2) 多指 touches.length > 1 立刻設 isMoveDetectedRef.current = true 並清除長按計時器防止捏合縮放誤彈抽屜；(3) handlePointerStart 遇 mouseButton !== 0 早退，僅左鍵啟 500ms 計時器，右鍵交原生 onContextMenu 單次觸發防雙重開窗。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-167",
    "title": "GitHub Global Advisory DB 滯後盲區：未同步 4 項 orjson CVE 與 11 項前端漏洞陷阱 (FP-167)",
    "content": "Dependabot 顯示 0 open 不代表零已知漏洞：上游 repo-level advisory 與未審查揭露（如 orjson==3.13.0 4 項 Trail of Bits CVE 與 11 項前端傳遞套件漏洞）存在同步延遲，深度升級與資安盤點必主動核查上游 advisory 與 lockfile。"
  },
  {
    "domain": "offline_pwa",
    "type": "FAILED_PATH",
    "id": "FP-168",
    "title": "?v= 查詢參數破 Serwist PrecacheRoute 離線命中與 0-byte shared.mjs / 懸空 sourceMappingURL 404 陷阱 (FP-168)",
    "content": "對預快取 Worker URL 附加 ?v=<version> 會因 Serwist PrecacheRoute 未忽略 v 參數而在離線時 100% Cache Miss；另 maplibre-gl >= 6.13 之 shared.mjs 為 0 byte 且原樣複製 worker.mjs 會保留指向不存在 .map 之 //# sourceMappingURL=... 觸發 DevTools 404，必改實體版號檔名並剝除 sourceMappingURL。"
  },
  {
    "domain": "map_webgl",
    "type": "FAILED_PATH",
    "id": "FP-169",
    "title": "Turbopack 前端直引 maplibre-gl/package.json 外洩 6.7KB 元資料進瀏覽器 Chunk 陷阱 (FP-169)",
    "content": "在前端模組直接 import maplibrePkg from 'maplibre-gl/package.json' 僅取 .version 時，Turbopack 不會 tree-shake JSON 鍵值，會把含 devDependencies 與建置腳本之整份 6.7KB JSON 序列化進瀏覽器 bundle；必於 next.config.mjs 建置期讀出並透過 env.NEXT_PUBLIC_MAPLIBRE_VERSION 內聯純字串。"
  },
  {
    "domain": "ios_ui",
    "type": "FAILED_PATH",
    "id": "FP-170",
    "title": "MapLibre v6.11+ 觸控長按缺 onTouchStart 重置、雙指捏合誤彈抽屜與桌機右鍵雙重觸發陷阱 (FP-170)",
    "content": "僅於 onMouseDown 重置 isMoveDetectedRef 會讓手機滑過地圖後永久鎖死長按插針；補 onTouchStart 若未攔截 touches.length > 1 會導致兩指縮放誤開景點抽屜；桌機右鍵按住 >=500ms 若未在 handlePointerStart 排除 button !== 0 則會與原生 onContextMenu 雙重觸發插針。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-171",
    "title": "CodeQL py/url-redirection 驗證後原 URL 污點殘留與 tailwind-merge@3.7.1 #761 破壞性回歸陷阱 (FP-171)",
    "content": "即使驗證 urlparse().hostname 屬白名單，回傳原字串仍會觸發 CodeQL py/url-redirection（#181），須改以字面量常數 HTTPS origin 前綴派發重組目標；另 tailwind-merge@3.7.1（PR #761）曾停止字級覆寫 leading-* 破壞 88 處 leading-none（直至 3.7.2 PR #769 回滾），套件升級必查上游 PR 與類別回歸。"
  }
]
```
