# Tabidachi 大腦微核心記憶 (Tier 1 Micro-Core Invariants)

> **最高層級**: 全域憲法不變量 (Global Invariants) 與領域知識庫路由表。
> **載入策略**: 常駐 Prompt Prefix 高速快取。業務領域知識請依下方路由表按需延遲載入 (On-Demand)。

---

## 🏛️ [Core Invariants] 最高工程鐵律
1. **物理隔離 Maker-Checker**: 開發者 (@dev) 與審查者 (@qa) 運行於純淨獨立上下文。唯讀測試審查，禁止自我審查。
2. **零退化與全棧品質底線**: 任何變更必須維持 TypeScript 0 錯誤 (`tsc --noEmit`)、ESLint 0 錯誤/警告、測試 100% 通過。
3. **最小侵入性與 Windows 衛生**: 嚴禁整檔重寫，採精確 diff；嚴禁裸檔名落入專案根目錄；嚴格宣告 `$LASTEXITCODE` 熔斷。
4. **In-Memory PoC 與確定性守門**: 資安漏洞與架構防禦必須以記憶體單元測試實證；台帳受 `validate_security_ledger.py` 數學守恆約束。
5. **模組單例可測性法則**: 凡模組層級節流/快取狀態，必須顯式導出 `__reset...ForTesting()` 介面，杜絕跨測試狀態洩漏。

---

## 🗺️ [Domain Routing Map] 領域知識庫路由表
當任務涉及以下具體業務時，Agent **必須按需讀取** 對應的領域庫以獲取完整歷史決策與踩坑經驗：
- 🌐 **圖形、地圖、WebGL、手勢、CSP Worker** ➔ `.agents/domains/map_webgl.md`
- ⚡ **SWR、自癒、Zustand、深層連結、路由** ➔ `.agents/domains/state_cache.md`
- 🎨 **動畫、觸控、iOS 原生體驗、WebKit 防衛** ➔ `.agents/domains/ios_ui.md`
- 📱 **Service Worker、IndexedDB、快取分流、推送** ➔ `.agents/domains/offline_pwa.md`
- 🚀 **FastAPI、Cloudflare D1、Supabase、探針、時區** ➔ `.agents/domains/backend_concurrency.md`
- 🛡️ **CI/CD、PowerShell 熔斷、Sentinel 攻防、台帳** ➔ `.agents/domains/devops_security.md`

---

## 📖 [Core Vocabulary] 全域核心術語
- **Storage-Transmission & Dual-Track Decoupling**: 資料身分永固（UUID 內部外鍵永不輪換）、存取憑證獨立可輪換（`tbj_rec_*` 現代引繼碼 + 30 天 JWT）、協同公開層單向脫敏（`mem_*`）。
- **Core Foundations (CI/Slerp/Healing/Opaque/Guard)**: 動態 `REPO_ROOT` 防 CI CWD 斷線；`Double-Checked Healing` 300ms 靜默導正；跨天長途採 `Great-Circle Slerp`；Safari 外部圖防 `Opaque Response` 膨脹；零依賴 `Deterministic Guard` 實施數學級品質門禁。
- **Transit Corridor K-Partitioning**: 跨區高鐵/離島長途移動以物理跳躍與局部密度支撐動態切分多時序空間子群，杜絕中位數坍塌誤殺。
- **MCP OAuth 2.1 Sliding Refresh & Canonical Replay Guard (`AD-319/329`)**: OAuth 2.1 授權碼採正規 `tbj_jws:sha256(header.payload)`＋三段 Base64url 防重放；分離 30 天 `device_session` 與 180 天滑動 `mcp_refresh`（`deps.py` 拒收當 Bearer）並查 DB `credential_version` Fail-Closed；`/api/oauth/token` 掛 `60/min` IP 限流＋嚴拒 `Basic \t`，維持 `/api/mcp` HTTP `200/-32000`。
- **Credential Fingerprint Lock**: `auth-session.ts` 以 JSON 序列化憑證指紋鎖（`lastFailedExchangeFingerprint`）＋ `isReauthDismissedInMemory` 取代短時間冷卻，消滅 SWR 15s 輪詢大於 10s 冷卻觸發的無限 401 風暴。
- **Edge & Silent Masking Guard (`FP-154`)**: 外層邊緣錯誤（Edge Shield 誤攔或 `www` 404 遮蔽 `.vercel.app`）與 CF Worker `errors=0` 遮蔽 DDG `202` 空搜均須雙網域穿透與 `console.warn` 實測；免費搜尋走 Tavily/Firecrawl 池，禁 GAS 同步代理。
- **Three-Master-Key & Default-Deny Pure-BFF**: Cloud Run `SESSION_SECRET_KEY`/`VAULT_MASTER_KEY`/`RECOVERY_PEPPER` 三權獨立於 `SUPABASE_KEY`；全前端 0 直連 PostgREST 採 `REVOKE ALL` Default-Deny、推播走 Vault HMAC-SHA256、公開代理純 IP 限流、雙端 Latin-only NFD 21/21 對齊。
- **CJK Orthographic & Lexical Bridge**: 針對公用 Photon 無中文索引與日本 OSM 缺 `name:zh`，建立繁簡日新字體正規化（`澀→渋`/`車站→駅`）、尾詞剝除與保序 Bigram Top-K 橋接。
- **Five-Cloud Ordered Rollout**: 因 Vercel (~1m) 快於 Cloud Run (3–5m)、Cloudflare Worker 無自動 CI 且 `/sw.js` 具 4h 快取，後端新契約／邊緣快取升版必守 `Cloud Run 驗收 ➔ 手動 wrangler deploy ➔ Vercel`；邊緣終結新鍵（如 `/api/pt/event` `sid`）必先 `wrangler deploy` 驗收再推 Vercel。
- **Pure Postgres Row-Lock, Scalar-Safe Trigger & Atomic Reorder (`AD-273`)**: JSONB 併發採 `FOR NO KEY UPDATE`＋`lock_timeout`＋原子合併；`webhook_cleanup_cloudinary()` 先驗 `jsonb_typeof` 防 `'null'::jsonb` 拋 `22023`；批次排序以 `ORDER BY id FOR NO KEY UPDATE`、交易內授權重驗與去重 CTE 消滅 N+1 與 `40P01`。
- **True Opaque Realtime, Epoch ABA Guard & DO Defer (`AD-250/316/333`)**: 協同廣播必後落盤且雙向白名單僅送無 PII 門鈴（零 PNR/清單/原始 UUID），接收端禁直寫快取一律鑑權 SWR 重拉；`useTripRealtime.ts` 以有界 TTL `queueMap`(32/20/30s)＋單調 `epochMap` 堵 ABA／重入並續用 \$0 Supabase Realtime＋Postgres 行鎖，延後 \$5+/月 Cloudflare Durable Objects。
- **Atomic Bootstrap & Grapheme-Safe Nickname**: `POST /api/auth/session` 單步帶入跨端 Unicode/Grapheme 清洗暱稱（絕不覆蓋老用戶），搭配 `ProfileView` `Traveler` 防覆蓋鎖與四重競態守衛。
- **Dual-Track 6-Account Test Pool & UUID Sentinel (`AD-254/327`)**: 線上實測複用 6 帳固定池（`RYAN_TEST` v4、`00001/00002/00004/00005` 現代、`00003` Legacy），由 `scripts/manage_test_accounts.py` 統一巡檢；`test_test_user_pool_sentinel.py` 鎖 `MAIN_USER`/`PIG`/`AIMEE` SHA-256 並掃 `docs/security`/`supabase/migrations`/`cloudflare`（不重寫舊 Git 歷史）。
- **Single-Worker DNS Bulkhead & Bounded Streaming**: 單進程 Cloud Run (`1 vCPU / 1Gi`) 下 DNS 檢查隔離於 4 執行緒艙壁，外部抓取採 `client.stream` 有界截斷、線性 $O(n)$ 正則與 `sandbox` CSP。
- **4-Tier Zero-Cost Extraction Funnel & Two-Phase SSE**: 網頁/IG 萃取走 `LRU/Singleflight ➔ Markdown ➔ IG Embed ➔ Jina` 並熔斷失效 GAS 12h；SSE 採 TTFT＋25s 閒置雙階段超時，`>=140` 字禁 `event: reset`。
- **WYSIWYS Coords Preservation & Map-Only Nav Gate**: 已確認座標以 `preserve_coords`＋外國/跨城自洽檢核防鎖國誤蓋；`link_url` 4 層限縮地圖網域，非地圖連結自動歸入 `sub_items` 與 `website_link`。
- **Antigravity Sandbox SSE & Fast-503 Rotation**: `/api/agents/research/stream` 以遠端沙盒為主引擎（12s 心跳＋`CancelScope(shield=True)`），Tier 2 移 `GoogleSearch()` 並採 `retry_5xx=False` 零空等輪替，嚴格隔離一般聊天。
- **Datacenter ASN Search Reality & UI-Locale Authority**: 機房 IP 預設關直連 RSS；`QueryRewrite` 守前端介面 `locale` 主導權，純事實 `SEARCH` 卸載行程增刪工具防誤觸罐頭語。
- **RFC 1123 Host Gate & Single-Worker Linear Regex**: 單核 Cloud Run 下公開正則必線性化且設長度上限（`512`/`2048`），主機白名單套 RFC 1035/1123 標籤驗證與 `http/https` 閘道。
- **HTTP Startup Probe, 404 Media Guard & 20s `pg_net` (`AD-274/277`)**: Cloud Run 精確豁免 `GET/HEAD /health` 搭 `--cpu-boost`；Secret 採 Per-Secret IAM＋純 bytes＋`--no-traffic`；404 清理採 URL 粒度防好圖誤刪；`pg_net` 逾時 20s、Edge 推播 12 路/14s 預算並以主鍵 `CHUNK=20` 分批刪失效訂閱。
- **Dual-Track Semantic-First Routing (`AD-279`)**: `ROUTER_MODE=hybrid|semantic_first` 雙軌灰度，Stage 2a 含單行 `<active_trip_context>`＋淨化 `history`＋`intent_hint` 與拆表隔離 2 字母 ISO 國碼，保留舊正則作雙 AI 全掛救援。
- **CI 3.14 Parity, $O(n)$ JWT Depth & Cross-Stack URL Safe-422 (`AD-284/285/286`)**: `ci.yml` 與 Cloud Run 齊鎖 Python `3.14`；`deps.py` 前置 32 層 $O(n)$ JSON 深度掃描；`.dockerignore` 必排 `tests/`；`cover_image` 雙端同構驗 `<=2048`/RFC 1123/禁混淆 IPv4 且 `innerHTML` 全 `escapeHtml()`；`main.py` 自訂 422 淨化孤立 surrogate/`NaN`。
- **MapLibre v6 Local Gloss, `6.23.1` Visual Engine, Immutable Tiles & Dual Lock (`AD-291..296/327/333/338..341`)**: 拔除 `orjson` 改標準庫 `json`；`/go/*` 採字面量 HTTPS origin 派發並封鎖 `params`/`fragment`/query `\`；MapLibre 禁裝 `mapbox-gl-rtl-text`、採實體版號 Worker（禁 `?v=` 與直引 `package.json`，`resolveMapLibreWorkerVersion` 嚴驗 `<=64`/無 `..`/錨定 SemVer，`next.config.mjs` 補 `immutable` 標頭，SW Gate 5 驗 manifest 唯一版號，升版後比對雙網域 ETag 並單 URL 清 CF `/sw.js`）、`sw.ts` 敏感 API 首位 `NetworkOnly`＋時間戳 `.pbf` `map-tiles-immutable` `CacheFirst`＋匿名 `preconnect`；4 支行程地圖共用 `map-visual-enhancement.ts`（雙 DEM `mapterhorn-hillshade maxzoom:12`／`mapterhorn-terrain`、原地 `building-3d`、`line-layer-opacity`、`setMissingStyleImageResolver` 新鮮 4B `.slice()`、`DayMap` `reuseMaps` 歸零 `pitch/bearing`、`MultiDayMasterMap`/`FullscreenMapModal` 衛星錨 `building-3d` 前），維持 `PartnerSpatialMap` 隔離；鎖定 `maplibre-gl@6.23.1` 並於 `dependabot.yml` 雙排 `maplibre-gl`/`react-map-gl` 且僅用 `update-types` 擋常規大版（禁寫 `versions:` 防誤殺安全修補）。
- **Unified Trip-Day SSOT & Private-Oracle Guard (`AD-297/298/299`)**: 前後端天數統一於 `trip-days.ts`/`helpers.py`（`1..365`、有日期排除 `daily_locations`、`isascii()` 防上標崩潰），`create_item` 以 `_is_day_item_visible_to_user` 封殺 Private Item Oracle；PS `gcloud` 逗號旗標必單引號包覆。
- **Bounded Decay Circuit, Budget Headroom & Edge 499 (`AD-301/302`)**: `_CIRCUIT_STATE` `OrderedDict(2048)`＋300s 衰減＋成功歸零、`TimeoutError` 禁記錯、單模型逾時小於總預算防餓死；`edge-shield` 啟 `enable_request_signal` 配全路徑 499，`search-proxy` 採免費先衝＋`3.8s` 總預算＋雙語淨化。
- **Self-Only Profile, Single-RTT RPC & Private RLS (`AD-300/303/304/305`)**: `/profile` 嚴格本人限定＋SHA-256 限流鍵；`hooks.ts` 8s 去重錯開 3.5s 預熱；`get_trip_detail_authorized` 合併 3 查詢留 `PGRST202` 降級；`0028/0029` 遷 `private` schema＋`TO authenticated`；`vercel.json` `ignoreCommand` 消滅非前端打包浪費。
- **Decision 2 Unified Client, CommonMark Review & 2A Lock (`AD-306/307`)**: `decision_client.py` 統管 `v1beta/decisions`（禁污熔斷器、`DECISION_MODEL` 秒退）；單日健檢採雙端 $O(n)$ CommonMark 狀態機＋時間優先；`join_trip`/`update_item`/`delete_item` 全鎖 `trip_lock` 失敗 Fail-Closed `503`。
- **Batch Mode=ANY, Rolling Bookmark, Parallel Context & Dual-Pair Telemetry (`AD-308..311`)**: 批次加卡以無簽名哨兵＋Gemini 受控 `mode=ANY`＋有界協定消毒；`(summary, coveredCount)` 滾動記憶＋`MISSING_KEY_SENTINEL`＋`sessionStorage` 60s 單次消費跨頁匯入；並行 `memory_task`＋Photon 早退＋20s 軟排尾＋雙軌成對計時；發版必實查 CodeQL `0 open`。
- **Dual-Track Static Holidays, Per-Key IDB & 54-City Parity (`AD-312..315`)**: Cloud Run 內嵌 `holidays`（0ms），生產前端由獨立 CF Static Assets 分發（禁寫 `frontend/public/`，`env.ASSETS.fetch()` 手動補標頭＋僅 404 降級）；L1+L2 逐鍵 IDB＋54 城同構＋同形字防禦；`runner.py` 單片 `<=18.5k`；新元件禁 `try/finally`。
- **Gemini Telemetry, Compiler Core Unlock & Scoped Overrides (`AD-317/318/320`)**: 雙路徑記錄零 PII Token／快取率（Proto3 零值歸一、`try/except` 護 `usage_metadata`、續保 `salt`）；核心元件藉 `async-utils.ts` 達 Compiler `err=0`；傳遞依賴必用版本作用域 override（`semver@^6.0.0: ^6.3.2`、`semver@^7.0.0: ^7.8.6`、`parse5@^8.0.0: ^8.1.1`）。
- **Partner `/pt/[slug]` Isolation, Washi 4-Lang, Vector Emblem & `sid` Hardening (`AD-321..326/336`)**: 12 處同級隔離保 6 凍結檔 0 異動；`PARTNER` 免佔 3 行程且禁寫共享 Cloudinary URL（`PT-SEC-02`）；和紙 4 語無 `public/` 向量商標＋圓角 `favicon.ico`；動態 `Asia/Taipei` 日期、`https:`-only 圖閘、`getIndexablePartners()` PPR SSOT 與 `edge-shield` 匿名 hex `sid`（先 `wrangler deploy` 再推前後端，維持 0 `TextDecoder`/0 具名 `export`）。
- **Edge JWT 6-Layer Hardening & Pure Uvicorn Parity (`AD-327`)**: `edge-shield`/`poi-service` `verifyJwtSub()` 強制 `HS256`/`iss=tabiji-core`/`type=device_session`（擋 `mcp_refresh`）/RFC 4648 正規 base64url + 32B 簽章/$O(n)$ 32 層深度/HMAC 先於 `JSON.parse`/`no-store`；雙 `Dockerfile` 齊平非 root `appuser` 與純 Uvicorn（`--timeout-keep-alive 65 --timeout-graceful-shutdown 8 --no-access-log`）。
- **Track C World Time, Global-Adaptive Open-Meteo & C4 Holidays (`AD-329/330/331`)**: `temporal_service.py` 0ms 雙城 DST 排除營業時間/航班/裸「時間」護 Google Maps URL；`web_search_engine.py` 驗 Edge HTTP 200 結構化回應始跳重複維基；`holiday_service.py` 雙優先序注入 `generate-trip*`/`agents/research*`；`weather-api.ts` `timezone=auto&forecast_days=1`＋`weather-location.ts` 統一快取鍵（保 0 度經緯）＋SSRF 硬化 `weather_service.py`。
- **Next.js 16 `'use cache'` Share Page, Decline Stripping & `[n]` Citations (`AD-332/333/334`)**: `share/[shareCode]/page.tsx` 採純伺服端 `getServerApiHost()`＋`PUBLIC_ID_REGEX` 短路（`-100%`）＋`'use cache'` 顯式 `60/60/3600`（404 `10/10/30`）＋`8000ms` 逾時＋`429/5xx throw`＋`error.tsx`＋`noindex`（`-95%`）；雙路徑（含附圖）純婉拒剝 `add_itinerary_item`/`geo_prompt`/`intercepted_json` 並清全模型懸空 `tool_config`；`citation-markdown.ts` 採 `unified@11` tuple 渲染無 XSS `[n]` 膠囊＋手動 `eval_golden_chat.py`。
- **Supabase Wave 4.4 InitPlan/FK Parity (`AD-335`)**: DDL/RLS 遷移必先查 `pg_constraint` 核實欄名（`expenses.created_by` 非 `user_id`）並跑 `BEGIN...ROLLBACK` 4 角色驗證；9 表統一 `TO authenticated`＋`(SELECT auth.uid())`、單動作單策略，不動 `public.users` GRANT；`capsules.py` 移 `status=="public"`、`cloudinary.py` `uid:<sha256[:24]>`。
- **PS 5.1 Fail-Closed CodeQL Gate, 0-Unresolved Ledger, Governance & Sentinel Discipline (`AD-328/337/338/FP-214/222/223/227`)**: `push/SKILL.md` 必用 `Get-Command gh`＋`$global:LASTEXITCODE=1`＋`($out|Out-String).Trim()`＋`\A[0-9]+\z`＋`-ne '0'`；安全帳本嚴守 **`0 verified/unresolved`**（現 `715` 目標）且 Sentinel `candidates_*.json` 必採精簡 `start_line/end_line` 切片（遇 `INCONCLUSIVE` 禁沿用舊 precheck）；跨時區單測嚴禁裸 `date.today()`（必顯式 `ZoneInfo`）；禁刪 `overrides.vite` 或跑 `npm audit fix --force`、`.github/` 治理維持 0 私人信箱／全絕對 HTTPS URL／雙語 100%，且禁憑高度 mock 之綠燈 CI 盲合 UI 大版（如 `react-zoom-pan-pinch@4` 100x 滾輪爆衝）。

