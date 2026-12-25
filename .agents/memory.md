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
- **CI CWD Isolation**: CI 測試目錄切換防斷線，以動態 `REPO_ROOT` 注入確保跨層引用永不失效。
- **Double-Checked Healing**: 清單二次核驗後 300ms 靜默導正，杜絕誤殺。
- **Great-Circle Slerp**: 跨天長途城際移動之球面幾何線性插值。
- **Opaque Response**: Safari 外部圖片快取配額防膨脹與 CORS 穿透。
- **Deterministic Guard**: 零依賴靜態腳本實施的不可妥協數學級品質門禁。
- **Opaque Realtime Signal**: WebSocket 廣播僅傳遞無狀態失效訊號（timestamp），敏感資料一律強制透過鑑權 HTTPS 拉取。
- **Transit Corridor K-Partitioning**: 跨區高鐵/離島長途移動以物理跳躍與局部密度支撐動態切分多時序空間子群，杜絕中位數坍塌誤殺。
- **MCP OAuth 2.1 Sliding Refresh & Canonical Replay Guard (`AD-319`)**: OAuth 2.1 授權碼採記憶體 + 無狀態 HMAC 雙軌，重放鍵必用 `tbj_jws:sha256(header.payload)` 配三段正規 Base64url 檢核；分離 30 天 `device_session` 與 180 天滑動 `mcp_refresh`（`deps.py` 拒收當 Bearer）並即時查 DB `credential_version` Fail-Closed 撤銷。
- **Credential Fingerprint Lock**: `auth-session.ts` 以 JSON 序列化憑證指紋鎖（`lastFailedExchangeFingerprint`）＋ `isReauthDismissedInMemory` 取代短時間冷卻，消滅 SWR 15s 輪詢大於 10s 冷卻觸發的無限 401 風暴。
- **Two-Layer & Edge Bug Masking**: 外層邊緣錯誤（如 Edge Shield 誤攔 `/api/poi/nearby` 或 `www` 404 遮蔽 `.vercel.app` 原生端點暴露）會長期掩蓋下層缺陷，稽核必須雙網域穿透實測。
- **Three-Master-Key Decoupling**: Cloud Run `SESSION_SECRET_KEY` (JWT 門票)、`VAULT_MASTER_KEY` (AES-GCM 保險庫)、`RECOVERY_PEPPER` (HMAC 指紋) 三權嚴格獨立於 `SUPABASE_KEY`（`sb_*` 僅置於 `apikey` 標頭）。
- **CJK Orthographic & Lexical Bridge**: 針對公用 Photon 無中文索引與日本 OSM 95% 長尾缺 `name:zh` 之結構限制，建立繁簡日新字體正規化（`澀→渋`/`車站→駅`）、品牌泛用尾詞剝除與保序 Bigram Top-K 橋接，補足自架開源引擎亦缺的東亞在地能力。
- **Five-Cloud Ordered Rollout**: 因 Vercel (~1m) 快於 Cloud Run (3–5m)、Cloudflare Worker 無自動 CI 且 `/sw.js` 具 4h 快取，涉及跨雲契約與邊緣快取之發佈必須嚴守 `Cloud Run 驗收 ➔ 手動 wrangler deploy 升版快取 ➔ Git Push 觸發 Vercel`。
- **Pure Postgres Row-Lock Atomic Merge**: 跨容器 JSONB 併發改以 Postgres `FOR NO KEY UPDATE` ＋ `lock_timeout` ＋頂層 `|| jsonb_build_object(...)` 單交易原子寫入，以零 Redis 成本根除 read-modify-write 覆蓋。
- **True Opaque Realtime Signal & Post-Persist Broadcast (`AD-250/316`)**: 協同廣播必於後端落盤後發送且經出入站 `sanitizeOpaqueBroadcastPayload()` 嚴格白名單僅送無 PII 門鈴（零 PNR/訂房碼/清單/封面/原始 UUID），接收端禁直寫快取一律觸發鑑權 SWR `revalidate: true`（僅 `item:reorder` 留無 PII 0ms 鏡像）。
- **Atomic Bootstrap & Grapheme-Safe Nickname**: `POST /api/auth/session` 於建帳與孤兒補登單步帶入跨端 Unicode/Grapheme 安全清洗之初始暱稱（絕不覆寫既有老用戶），搭配 `ProfileView` `Traveler` 防覆蓋鎖與四重競態守衛，根除兩段式改名斷裂。
- **Dual-Track 6-Account Fixed Test Pool**: 線上實測一律複用 6 帳固定池（環境變數 RFC 4122 v4 `RYAN_TEST` 專測 D1 POI/UI、`00001/00002/00004/00005` 現代 `tbj_rec_*`、`00003` 硬鎖 Legacy），由 `scripts/manage_test_accounts.py` 統一巡檢、脫敏清理與線上升級。
- **Single-Worker DNS Bulkhead & Bounded Streaming**: 單進程 Cloud Run (`1 vCPU / 1Gi`) 下出站 DNS 檢查隔離於獨立 4 執行緒艙壁並對白名單走 0ms 純 CPU 快車道，外部抓取一律採 `client.stream` 有界截斷、線性 $O(n)$ 正則與 Vercel 同款 `sandbox` CSP。
- **4-Tier Zero-Cost Extraction Funnel & Two-Phase SSE**: 外部／IG 網頁萃取走 `LRU/Singleflight ➔ Markdown 協商 ➔ IG Embed (驗實質內容拒 CSR 空殼) ➔ Jina 官方標頭` 並對失效 GAS 404 熔斷 12h；SSE 串流採首字 TTFT 與出字後 25s 閒置雙階段超時，`>=140` 字元嚴禁 `event: reset`。
- **WYSIWYS Coords Preservation & Map-Only Nav Gate**: 已預覽／手動確認座標以 `preserve_coords` ＋外國／跨城自洽檢核防鎖國誤蓋（續護撞名地標）；`link_url` 經 AI Schema ➔ 前端 ➔ 後端閘道 ➔ 讀取回退 4 層限縮地圖網域，非地圖連結自動去重歸入 `sub_items`（此地備忘錄）與 `website_link`。
- **Antigravity Sandbox SSE & Fast-503 Rotation**: 深度研究專屬 `/api/agents/research/stream` 以遠端 Antigravity 沙盒為主聯網引擎（SSE 12s 心跳 + `CancelScope(shield=True)` 原子取消），Tier 2 移除免費金鑰必 429 之 `GoogleSearch()` 並採 `retry_5xx=False` 零空等輪替；嚴格隔離一般聊天。
- **Datacenter ASN Search Reality & UI-Locale Authority**: 雲端機房 IP 直連 Google News RSS／裸爬 DDG 遭反爬降級（不可靠加長逾時解決），Cloud Run 預設關閉直連 RSS；`QueryRewrite` 嚴守前端介面 `locale` 主導權，純事實 `SEARCH` 卸載行程增刪工具防誤觸罐頭語。
- **Default-Deny Pure-BFF & Cross-Stack Unicode Alignment**: 全前端 0 直連 PostgREST 資料表（如 `push_subscriptions`）採 `REVOKE ALL` Default-Deny、推播 Webhook 採獨立 Vault HMAC-SHA256、公開代理採純 IP 限流；`worker.js` 與 Python `web_search_engine.py` 維持 Latin-only NFD 21/21 對齊與線性無 ReDoS 掃描。
- **RFC 1123 Host Gate & Single-Worker Linear Regex**: 單核 Cloud Run (`--workers 1 --timeout 0`) 下公開路徑正則必線性化且設輸入上限（`512`/`2048`），主機白名單一律套用 RFC 1035/1123 DNS 標籤驗證與 `http/https` 協定閘道，杜絕前導點／userinfo／ReDoS 繞過。
- **Scalar-Safe Trigger No-Op & Deadlock-Free Atomic Reorder**: `webhook_cleanup_cloudinary()` 必先驗 `jsonb_typeof` 避開 `'null'::jsonb` 拋 `22023` 與字串化 JSONB 漏刪；批次排序以 `ORDER BY id FOR NO KEY UPDATE` 預鎖、交易內授權重驗、INT4 界線與分離 `sort_order`/`time_slot` 去重 CTE 消滅 N+1 與 `40P01`。
- **HTTP Health Startup Probe & URL-Granularity 404 Cleanup**: Cloud Run 須以精確 `GET/HEAD /health` 豁免中介層搭配 `--cpu-boost` HTTP Probe 防半啟動降頻停頓，新 Secret 須 Per-Secret `secretAccessor`＋Python 純 bytes＋`--no-traffic --tag` 零停機鎖版；線上 404 媒體清理必採 URL 粒度過濾與 `assert_zero_live_url_loss` 防混合列好圖遭物理銷毀。
- **Dual-Track Semantic-First Routing (`AD-279`)**: 以 `ROUTER_MODE=hybrid|semantic_first` 雙軌灰度，Stage 2a `gemini-decision-1`（含單行 `<active_trip_context>` + 淨化 `history`）搭配 `intent_hint` 與拆表隔離 2 字母 ISO 國碼，保留舊正則作雙 AI 全掛救援。
- **Chunked-ID Push Prune & 20s `pg_net` (`AD-277`)**: `pg_net` 逾時 20s；Edge 推播 12 路併發 / 3s 單筆 / 14s 總預算，`404/410` 以主鍵 `id` `CHUNK=20` 分批刪除防 HTTP 414。
- **Silent Empty-Search Masking (`FP-154`)**: Cloudflare Worker `errors=0` 可遮蔽 DDG `202` CAPTCHA 78.4% 空搜，稽核必查 `console.warn`；免費搜尋改走官方免卡 API 池（Tavily Bearer + Firecrawl v2 + Exa/Linkup），禁 GAS 同步代理。
- **CI 3.14 Parity & $O(n)$ JWT Depth Guard (`AD-284/285`)**: `ci.yml` 與 Cloud Run 齊鎖 Python `3.14`；`deps.py` 不單靠 `RecursionError`（3.14 可吞 5,000 層陣列），改於 `jwt.decode` 前做 32 層線性位元組掃描，測試簽章一律 canonical base64url；`.dockerignore` 必排 `tests/`。
- **Cross-Stack URL Parity & Safe-422 (`AD-286`)**: 進入 `innerHTML` 之外部圖 URL（`cover_image`）必雙端同構驗 `<=2048`/ASCII 空白/`http(s)`/RFC 1123/正規埠/禁混淆 IPv4 與 zone ID，插值全 `escapeHtml()`；`main.py` 自訂 `RequestValidationError` 淨化孤立 surrogate/`NaN`，杜絕 `500` 剝除 CORS。
- **MapLibre v6 Global-State Local Gloss (`AD-296`)**: `maplibre-gl@6.22+` 原生 BiDi（禁裝 `mapbox-gl-rtl-text`），全站地圖走 `transformStyle` ＋ `global-state` ＋ `bindMapRef` callback ref 與非空 `case` 鏈（棄 `name:nonlatin`/`name_en`、護 3 個 `ref` 盾牌、衛星插 Index 88 前、離線可切）。
- **Unified Trip-Day SSOT & Private-Oracle Guard (`AD-297/298/299`)**: 前後端天數統一於 `trip-days.ts` / `helpers.py`（`1..365`、有日期排除 `daily_locations` 護 0ms 樂觀縮短、`isascii()` 防上標崩潰），`create_item` 禁選不存在欄並以 `_is_day_item_visible_to_user` 封殺 Private Item Oracle；PowerShell `gcloud` 逗號旗標必單引號包覆。
- **Physical Versioned Worker & Zero-Patch Removal (`AD-291..294`)**: 4 項未修 CVE 之 `orjson` 全倉永久拔除改用 Python 3.14 標準庫 `json`；MapLibre Worker 採實體版號檔名（禁 `?v=` query 破 Serwist Precache、禁前端直引 `package.json` 洩 6.7KB、剝除懸空 `sourceMappingURL`）；`/go/*` 轉址採字面量 HTTPS origin 派發並封鎖 `params`/`fragment`/query `\`。
- **Bounded Decay Circuit, Budget Headroom & Edge 499 Signal (`AD-301/302`)**: `_CIRCUIT_STATE` 採 `OrderedDict(2048)`＋300s 衰減＋成功歸零、`TimeoutError` 禁記錯、單模型逾時必小於總預算防 Fallback 餓死（`EXTRACTION 15s<25s`、`FAST_INTENT 3.5s<6s`）、`3.1-flash-lite` 優先於 `3.6-flash`；`edge-shield` 必開 `enable_request_signal` 配全路徑 499 護欄，`search-proxy` 採免費先衝＋`3.8s` 總預算＋雙語淨化（無地名純中文 `GLOBAL` 回空）。
- **Self-Only Profile, Single-RTT Trip RPC & Private RLS Schema (`AD-300/303/304/305`)**: `/profile` 嚴格本人限定＋SHA-256 SlowAPI 鍵＋`O(1)` 節流 IP 限流；`hooks.ts` 拔除無條件 `mutate()` 以 `8s` 去重錯開 `3.5s` 預熱；`get_trip_detail_authorized` 合併 3 串行查詢並保留 `PGRST202` 降級；Supabase `0028/0029` 遷 `private` schema＋`TO authenticated` 歸零（禁裸撤 `PUBLIC, anon`）；`frontend/vercel.json` `ignoreCommand` 消滅非前端打包浪費。
- **Decision 2 Unified Client, CommonMark Review & 2A Atomic Lock (`AD-306/307`)**: `decision_client.py` 統管 `v1beta/decisions`（停 Speakeasy 重試、禁污熔斷器、`DECISION_MODEL` 秒退），判國零明文 PII、非刪行程附圖剝除 `remove_itinerary_item`、1A `0ms` 偏好保底、Gemma 不可變清懸空 `tool_config`；單日健檢採雙端 O(N) CommonMark 狀態機＋時間優先防 53 分斷崖，`join_trip`/`update_item`/`delete_item` 全鎖 `trip_lock` 失敗 Fail-Closed `503`。
- **4-Layer Batch Mode=ANY, Rolling Chat Bookmark & Import Handoff (`AD-308/310`)**: 批次加卡以無簽名哨兵防 `400`＋僅 Gemini 受控 `mode=ANY`（排彎引號/零寬/口語婉拒與疑問）＋有界 O(N) 協定 JSON 零吞字消毒達 100%；前端 `(summary, coveredCount)` 滾動記憶消滅 25 句中段失憶、`MISSING_KEY_SENTINEL` 破 CodeQL `#200`、`sessionStorage` 60s 單次消費跨頁匯入。
- **Parallel Stream Context, 20s Soft-Demote & Dual-Pair Telemetry (`AD-309/311`)**: `memory_task`（300s 世代快取／內層 3.5s）與搜尋並行 `+0ms`、Photon 非空寬限 Overpass `0.6s` 早退＋非取消 `asyncio.wait({geo_task})`、`20s` 單趟分割軟排尾＋`35s/12s/7s`（`19s` 備援底限）＋風暴僅首模短重試；`chat_stream_summary` 採初始／最終雙軌成對計時（`first_chunk_ms`/`final_first_chunk_ms`）；發版必查 `gh api code-scanning/alerts?state=open` 與實機 A/B 對照。
- **Dual-Track Static Holidays & Per-Key IDB (`AD-312/314`)**: Cloud Run 內嵌 `holidays>=0.111,<1.0`（AI `0ms` 查表），生產前端由獨立 CF Workers Static Assets (`tabijiapp-static-holidays`, `run_worker_first=false`) 零 CPU 無限分發（禁寫 `frontend/public/` 爆 Serwist，`env.ASSETS.fetch()` 手動補標頭＋僅 `404` 降級防 5xx 毒化）；前端採 L1 Map ＋ L2 逐鍵 IDB（外層 `finally` 清 Singleflight、`dailyLocsTripId` 防快取換行程殘影）。
- **54-City Geo Parity, Homoglyph Guard & Sentinel 24KB (`AD-313/315`)**: 前後端同構微轄區＋Haversine 邊境錨點＋收斂蘇格蘭盒＋`DEFAULT_FLIGHTS` 前置過濾；不快取 `supported=False` 入 512 格 LRU、全形同形字折疊與先濾 `[PRIVATE]` 再接合防 `memo` 換行繞過；`runner.py` 單片必 `<=18.5k` 字元防 stdin 截斷；新 React 元件禁 `try/finally` 防 Compiler 靜默 bailout。
- **Gemini Usage Telemetry & React Compiler Core Unlock (`AD-317/318`)**: `chat_stream_summary`/`chat_sync_summary` 記錄零 PII Token 與快取率（Proto3 零值歸一、`chunk.usage_metadata` 必 `try/except`、續保隨機 `salt`）；4 核心元件藉 `async-utils.ts` 達 React Compiler `err=0` 並以永久哨兵鎖定。
- **Scoped npm Overrides & PyPI Floor Parity (`AD-320`)**: 傳遞依賴修復必採版本作用域 override（如 `semver@^7.0.0: ^7.8.6`）防誤傷舊主版號並以 `npm ls --all` + `npm audit --omit=dev=0` 實證；後端 `>=` 跨版升級必核對全倉呼叫參數。
- **Partner 12-Pt Isolation, Scheme B & `PT-SEC-02` (`AD-321/322/323`)**: `/pt/[slug]` 採同級 `<AppChromeRouteGate>`＋`TripProvider`/語系/骨架 12 處隔離保 6 大凍結檔 0 異動；`claim-partner` 以 `created_by="PARTNER"` 免佔 3 行程、雙層限流（防同 Wi-Fi 429）且禁寫共享 Cloudinary URL（`PT-SEC-02`）；`edge-shield` `/api/pt/event` 零 PII/零 `TextDecoder`/零具名 `export` 寫入 CF Analytics Engine。
- **Washi Editorial 4-Lang & MapLibre Anchor Sync (`AD-324/325`)**: `/pt/*` 避 1/2 代 AI 垃圾（`#F6F5EE`/`#0B3026`/`#B4532A`、0 `backdrop-blur`、`overflow-x-clip` 保 `sticky`、去 `select-none` 保 iOS 長按存圖、原生 `<a>` 防 IAB 擋窗、統一 `Asia/Taipei`、4 語 Taxi/Order 卡）；MapLibre 補 `ja/ko` 鏈、`onLoad` 折疊 `(i)`、縮放 `>=16.5` 條件掛載巷弄步標。
- **Zero-`public/` Vector Emblem, Dual-Track OG & Rounded Favicon (`AD-326`)**: 合作商標抽共用向量（0 寫入 `frontend/public/` 保 Serwist）供 SVG/Canvas/SSG `opengraph-image.tsx`/`icon.tsx` 複用（子路由須覆寫 `generateMetadata().icons`）；根站設 `metadataBase`、4x 超採樣 22% 圓角 `app/favicon.ico` 並自 `metadata.icons.icon` 移除方形 PNG，保 `public/icon.png` 與 `apple-touch-icon` 方形供 OS 遮罩。

