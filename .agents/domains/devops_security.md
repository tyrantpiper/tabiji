# 領域知識庫：CI/CD、工程化守門與資安攻防 (devops_security)

> **所屬領域**: GitHub Actions, PowerShell 熔斷, Security Sentinel (runner.py), 台帳驗證 (validate_security_ledger.py)

## 🏛️ 架構決策 (Decisions)
- **Partner /pt/[slug] 動態台北日期、https:-only 圖閘、SSOT Sitemap 與邊緣匿名 sid 契約 (AD-336)**: backend/routers/partner_trips.py 必採 safe_get_zoneinfo('Asia/Taipei') + calculate_trip_days(trip_meta, max_item_day=max_day) 動態覆寫領取當日日期（保多日母版、不動常數與 already_claimed、零 PII 結構化日誌）。frontend/lib/partners/registry.ts toSafePartnerImageUrl 強制 https:-only 符 CSP img-src https:；PartnerVenueView.tsx 渲染 heroImageUrl/step.imageUrl（非 photoUrl）/priceLabel 配 failedImageUrls 與 referrerPolicy='no-referrer'；PartnerOfferSheet 禁 uppercase tracking-[0.18em] PREVIEW；sitemap.ts 與 app/pt/[slug]/page.tsx 共用 getIndexablePartners() SSOT（0 new Date() 護 PPR）。cloudflare/edge-shield/worker.js 與 telemetry.ts 新增選配 16 碼匿名 hex sid 寫 blobs[4]（IAB try/catch 回退＋損毀自癒、維持 0 TextDecoder/0 具名 export），發佈必嚴守先 wrangler deploy 驗 sid 204 再推前後端。

- **Windows PowerShell 5.1 Fail-Closed CodeQL 門禁與安全帳本 0 未解守恆契約 (AD-328)**: .agents/skills/push/SKILL.md 執行 AD-311 CodeQL 開放告警檢查時必採 Windows PowerShell 5.1 嚴格 fail-closed 語法：前置 Get-Command gh、預置 $global:LASTEXITCODE = 1、檢查 -not $? -or $global:LASTEXITCODE -ne 0、以 ($out | Out-String).Trim() 轉純量並嚴驗 -notmatch '\A[0-9]+\z' 與 -ne '0'，杜絕缺 gh 時舊 $LASTEXITCODE=0 搭 [int]$null==0 靜默放行。docs/security/security-coverage-ledger.json 自 7db91d6 起達成 0 verified/unresolved（現 703 targets），任何新增審計須維持 0 未解與 validate_security_ledger.py 數學守恆。

- **Edge Worker JWT 6 層硬化、純 Uvicorn 容器齊平、UUID 守門不洗舊史與 Dependabot 隔離契約 (AD-327)**: cloudflare/edge-shield/worker.js 與 cloudflare/poi-service/worker.js 之 verifyJwtSub() 必強制 alg==='HS256'、iss==='tabiji-core'、type==='device_session'（阻擋 mcp_refresh 與 tabiji-oauth-code 穿透 D1）、RFC 4648 §3.5 正規未填充 base64url + 32B 簽章、O(n) jsonNestingExceeds(32)、先驗 HMAC 再 JSON.parse、hasOwnProperty 驗 exp/nbf、嚴格 Bearer 單空格、小寫 UUID v4 正規化（含 Service-Binding X-User-ID）與 Cache-Control: no-store，並維持 0 TextDecoder / 0 具名 export。backend/Dockerfile 與 Dockerfile.prod 必齊平非 root appuser 與純 Uvicorn（exec uvicorn ... --timeout-keep-alive 65 --timeout-graceful-shutdown 8 --no-access-log），.dockerignore 必排除 .env.*/**/.env*/*.pem/*.key 並保留 !.env.example。.github/dependabot.yml 必排除刻意鎖版之 maplibre-gl（並隔離 react-map-gl）防連坐阻斷 Next.js 安全修補；刪 @serwist/next 切 @serwist/turbopack/worker 仍須保留 semver@^7.0.0 override。test_test_user_pool_sentinel.py 鎖定 MAIN_USER/PIG/AIMEE SHA-256 並覆蓋 docs/security、supabase/migrations、cloudflare；明確不重寫舊 Git 歷史抹 UUID。

- **Cloudflare edge-shield 零 PII 歸因信標與無 TextDecoder VM 沙盒相容契約 (AD-323)**: cloudflare/edge-shield/wrangler.jsonc 綁定 PARTNER_ANALYTICS (tabiji_partner_events)，worker.js 必於 Cloud Run Proxy 前攔截 POST /api/pt/event：<1ms CPU、嚴格生產 Origin 白名單（https://tabijiapp.com 與 https://www.tabijiapp.com，否則 403）、Content-Length 預檢 + 串流迴圈超過 1024B 立即 reader.cancel() 回 413、request.signal?.aborted 回 499、逐 byte 可印 ASCII + JSON 空白檢核、白名單事件與 4 語（zh/en/ja/ko）零 PII 寫入 writeDataPoint。worker.js 嚴禁任何具名 export 或 new TextDecoder()（確保 prod-auth-and-edge-resilience.test.ts Node vm 沙盒相容）；前端遙測僅在生產主機發送防預覽域打入 Cloud Run 404。

- **版本作用域 npm overrides、依賴風險實證收斂與 PyPI >= 下界升級治理契約 (AD-320)**: 修復傳遞依賴漏洞（如 Dependabot #130 semver@7.8.5）嚴禁無作用域全域 override 誤傷跨主版號工具（semver@6.3.1），必採版本作用域寫法（semver@^7.0.0: ^7.8.6）並以 5 步實證收斂（npm ls --all、npm audit --omit=dev==0、確認無 vendored 副本、確認 sw.js 0 引用、全棧建置與測試綠燈）。審查後端 requirements.txt（>= 下界）跨大版號 Dependabot PR（如 rapidfuzz >=4.0.1）必先查官方 Breaking Changes 與全倉呼叫點型別合規再合併；含刻意鎖版地圖套件衝突與 CI 紅燈之大型前端套件包（PR #54）嚴禁盲合。

- **CF Static Assets 手動補標頭防 5xx 毒化、Sentinel 24KB 切片紀律與反跟風圍欄契約 (AD-312/315)**: Cloudflare Workers Static Assets 之 dist/_headers 不套用於程式化 env.ASSETS.fetch()，fallback worker.js 命中資產必手動補寫 Content-Type、Cache-Control、X-Content-Type-Options: nosniff、Vary: Origin、X-Holiday-Source 並於 HEAD/非 200/499 顯式 body.cancel()；僅 status===404 可降級 200 supported=false (1d)，5xx/異常一律回 503 no-store 杜絕 CDN 快取毒化。Security Sentinel runner.py 逾 24,000 字元走 stdin 會致 agy.exe 遺失程式碼且 --mode duel 硬鎖 45s，候選單檔 code_snippet 必切分 <=18,500 字元並於頂層終端執行。反跟風圍欄：禁對 BYOK 聊天/OCR 盲套預設開 Log 之 CF AI Gateway、禁在綁自訂網域前關 search-proxy workers_dev、禁裸刪 main.py 隨機 salt、20 條短偏好不需 pgvector。

- **GitHub Code Scanning 開放告警實查門禁、發布前衛生四檢與並排實機 A/B 驗收契約 (AD-311)**: 因 GitHub Actions CodeQL Workflow 於 main 新開 High 告警仍回傳 success 綠燈，發布驗收必補查 gh api 'repos/tyrantpiper/tabiji/code-scanning/alerts?state=open' 確認 0 open；測試檔 URL 模擬比對一律用 new URL() 嚴驗 protocol === 'https:' && hostname === ...（防 CodeQL #183-#197），測試假金鑰一律採字串拼接防 Secret Scanning。推送前必清本機 semantic_fallback_audit.log（含 backend/ 內本機日誌免手動 Canary 打進映像）與重複候選檔；測試樁可為 None 之例外屬性必宣告 BaseException | None 並於 raise 前判空防 Pyrefly(bad-raise)。大型 AI/排序/權限變更禁單靠離線單測綠燈與台帳守恆結案，必執行舊版 vs 新版同題真實模型 A/B 對打、線上 DB 統計盤點、0% Canary 預檢與 @mcp:chrome 1 對 1 F12/五雲日誌對照。

- **Vercel ignoreCommand 零無效建置、語意版本下界哨兵與 MCP 零阻塞脫敏契約 (AD-305)**: frontend/vercel.json 必宣告 ignoreCommand 僅於 frontend/ 有異動時建置（將純後端/文件 commit 之 Vercel 建置浪費由 60% 歸零）。backend/tests/test_orjson_removal_sentinel.py 必採 _assert_min_package_version()（相容 PEP 508 extras）檢核最低安全版本下界，嚴禁精確字串鎖版阻斷 Dependabot 升級。backend/routers/mcp.py 必記錄結構化 method（經 CRLF 淨化與 user_id 遮罩），PAT 查庫 get_user_record_by_key_id() 必包入 run_in_threadpool 避免阻塞主事件迴圈，並依切斯特頓圍欄維持既有 OAuth JWT 無狀態驗簽避免踢斷已授權 Google Gemini 連接器。

- **/api/users/{id}/profile 嚴格本人限定、SHA-256 脫敏雙層限流與全回應 no-store/Retry-After 契約 (AD-300)**: GET /api/users/{user_id}/profile 必先經前置 OrderedDict(4096) 1s 節流掃描 O(1) 攤銷右端 XFF IP 限流 (240/min) -> Depends(get_verified_user) -> @limiter.shared_limit('60/minute', scope='users_get_profile')；SlowAPI 鍵值必採 uid:{sha256(uid.lower())[:24]}（禁明文 36 碼 UUID 寫入 SlowAPI 429 WARNING，守 AD-144）。授權鎖定嚴格 Self-Only（非本人 0 查庫 403、畸形 UUID 嚴驗 re.ASCII 8-4-4-4-12 400、僅選 id, name, avatar_url 移除 email、補非 dict 列降級守衛與脫敏 logger.warning）；deps.py 全 401 與 main.py _hardened_rate_limit_exceeded_handler 全 429 統一注入 Cache-Control: no-store 與 RFC 9110 Retry-After。

- **Edge Shield Geocode v=2.3 語系快取升版與 Windows PowerShell gcloud 逗號參數單引號防拆解契約 (AD-299)**: cloudflare/edge-shield/worker.js /api/geocode/search 快取鍵升版為 v=2.3 並以 locale 隔離，凡變更 Geocode 語系契約必嚴守 Cloud Run 直打驗收（避開舊 v=2.2 7 天快取）-> 手動 wrangler deploy -> Git Push Vercel。在 Windows PowerShell 5.1 執行 gcloud run deploy 時，凡含逗號參數（如 --startup-probe=httpGet.path=/health,httpGet.port=8080,...）必以單引號完整包覆，防止 PowerShell 將逗號拆為陣列空格致探針請求錯誤路徑 404。

- **分潤轉址閘道字面量 HTTPS Origin 前綴派發與 params/fragment/Query 反斜線阻斷契約 (AD-294)**: backend/routers/affiliate.py redirect_to_partner 於完成 5 輪固定點 unquote 與 6 主機 ALLOWED_REDIRECT_HOSTS 驗證後，必額外阻斷 parsed_dest.params（;）、parsed_dest.fragment（#）與 query 內反斜線（\），並以各主機硬編碼字面量 HTTPS origin 常數（'https://<host>/' + suffix）重組 302 目標，同時達執行期縱深防禦與 CodeQL py/url-redirection 零污染流結案。

- **分波可控依賴升級、CI Node 24、React Compiler 鎖定與上游 Repo Advisory 巡檢契約 (AD-291/AD-295)**: 大型依賴升級必採分波隔離（Wave 1+2 基礎設施先對齊 CI Node 24 與 Vercel、保留 eslint-plugin-react-hooks@7.0.1 override 護 React Compiler、留守有回歸風險的 tailwind-merge/maplibre-gl 獨立驗證）；傳遞依賴修復禁全域 override minimatch 至 ^11（須保留 eslint@9 CJS minimatch@3.1.5）且禁盲跑 npm audit fix（會降版 tailwindcss@4.3.5）。資安稽核不可僅看 GitHub Global Advisory DB / Dependabot（存在同步滯後），必交叉查核上游 repo-level advisories；任何無修補 CVE 套件（如 orjson==3.13.0）一律徹底拔除並寫 Sentinel 測試永久禁引。

- **Travelpayouts 點號 SubID、驗證後 TRS 與 openExternalLink 嚴格白名單 Referer 契約 (AD-287/AD-288)**: Travelpayouts tp.media/r 連結必以點號格式 marker={MARKER}.{SUB_ID} 傳遞版位歸因（可雙帶 &sub_id=），trs 僅接受經實測 302 驗證之 /^\d{1,12}$/ 數字否則省略；未訂閱方案如 12Go 預設由 NEXT_PUBLIC_TP_12GO_ENABLED 控制關閉。frontend/lib/utils.ts openExternalLink() 必具 typeof window/document SSR 雙守衛、阻擋控制字元、以 /^https?:\/\/[^/\\]/i 與 new URL() 強制使用 parsed.href，且僅對 https: 無 userinfo/port 之精確白名單主機在 allowOriginReferrer=true 時省略 noreferrer（永保 noopener，iOS <a> 顯式設 referrerPolicy='strict-origin-when-cross-origin'）。

- **cover_image 前後端同構 URL 驗證、PDF DOM 轉義與 RFC-8259 安全 422 異常處理契約 (AD-286)**: 寫入 DB 且可能進入 DOM innerHTML 之外部圖片 URL（如 itineraries.cover_image）必採前後端同構守衛（models/base.py validate_cover_image_url + routers/trips.py _resolve_validated_cover_image 前置於地理編碼 I/O + frontend/lib/pdf-generator.ts sanitizePdfImageUrl）：掃描前 O(1) 檢查原始長度 <=2048、僅修剪 ASCII 空白 (0x20)、拒收控制字元/C1/孤立 UTF-16 surrogate/BOM (\ufeff)/Unicode 空白/內部空白/引號角括號反斜線/userinfo @/主機 % 編碼/IDNA2003 隱形字元 (\u00ad,\u200b-\u200d)、僅允 http(s)://、正規埠 1..65535（禁 :0/空埠/前導零）、至多 1 個 ASCII 尾點（禁多重尾點與全形句點）、禁 IPv6 zone ID (%) 與 IP 尾點、禁純數字或十六進位 DNS 尾標籤與混淆 IPv4（整數/十六進位/八進位/簡寫）。pdf-generator.ts 所有 innerHTML 插值必經 escapeHtml()（含 safeCoverImage 與 dayData.day），查表必用 Object.prototype.hasOwnProperty.call。backend/main.py 必註冊自訂 RequestValidationError handler（_sanitize_validation_value 深度上限 32，替換孤立 surrogate 與非 UTF-8 bytes、轉字串 NaN/Infinity），確保一律回傳合法 UTF-8 HTTP 422 且保留 CORS 與安全標頭。

- **跨 Python 版本確定性 O(n) JWT JSON 巢狀深度守衛契約 (AD-285)**: backend/utils/deps.py get_verified_user() 不得僅依賴 except RecursionError 攔截深層巢狀 JSON JWT（Python 3.14 Linux 放寬 C-stack 遞迴限制，可無異常解析 5,000 層陣列並穿透至 supabase.auth.get_user()）。必於 jwt.decode 之前以單次線性 O(n) UTF-8 安全位元組掃描器 _json_nesting_exceeds()（_MAX_JWT_JSON_DEPTH = 32，嚴格追蹤 0x22 字串引號與 0x5C 跳脫）短路拒收超深 header/payload 回 401，並保留既有 3 處 except RecursionError 作為縱深防禦。

- **CI 與 Cloud Run Python 3.14 版本對齊、PEP-701 Token 掃描與 PyJWT Canonical 測試簽章契約 (AD-284)**: .github/workflows/ci.yml 後端 python-version 必須與 Cloud Run backend/Dockerfile (python:3.14-slim) 維持相同主版本 ('3.14')，避免同時產生低版本語法假陽性與高版本執行期/套件假陰性。跨 Python 版本 f-string 語法檢查不可單靠 Python 3.12+ ast.parse(..., feature_version=(3, 11))（不攔截 tokenizer 層 PEP 701 反斜線），必輔以 tokenize (FSTRING_START/FSTRING_END) 與原始位元組切片。測試合成 JWT 簽章一律以 base64.urlsafe_b64encode(...).rstrip(b'=').decode('ascii') 產生 RFC 4648 §3.5 canonical base64url（PyJWT >= 2.15.1 / GHSA-hxm8-2xgr-2p9m 強制檢查）。backend/.dockerignore 必排除 tests/，並以 OCI 映像實體層確認 app/tests=0。

- **合規零元搜尋代理備援契約與 GAS 職責邊界 (AD-283)**: 嚴禁任何 CAPTCHA 繞過、破解或反爬偽裝。tabidachi-search-proxy 改採官方免卡月重置 API 備援池（Tavily 改用 Authorization: Bearer、Firecrawl 升 /v2/search 讀 data.data.web、選配 Exa/Linkup/LangSearch），搭配 Workers KV 或獨立 D1（tabidachi-search-cache，嚴禁與 user_poi_pool 耦合）及總時間預算守衛（嚴格壓於 Cloud Run 4.5s 門檻內，且對 402/429 寫入冷卻跳過）。Google Apps Script (GAS) 僅限官方內建 Maps.* 服務與低頻短鏈救援，禁止作為同步即時網頁或 RSS 搜尋代理（僅離線背景定時排程預抓固定城市公告可嘗試，且優先採用觀光局或鐵道官方公開 RSS）。

- **Cloudflare WAF lower() 正規化、Transform Rule 標頭對齊與 Edge Shield Fail-Closed 契約 (AD-282)**: Cloudflare Free WAF 自訂規則之所有路徑 contains 比對必須包覆 lower(http.request.uri.path) 防大小寫繞過（如 /API/ENV、/Credentials.json），且增量更新須完整保留既有封鎖條件。Response Header Transform Rule（Security-Headers）須與 next.config.mjs 與 backend/main.py 同步，不可靜默覆寫降級 HSTS（max-age=63072000; includeSubDomains; preload）、X-Frame-Options（DENY）與 Permissions-Policy（camera=(self), microphone=(), geolocation=(self), interest-cohort=()）。tabijiapp-edge-shield 必維持 request_limit_fail_open: false（Fail-Closed 保護 D1 /api/poi/* 與帳單）。

- **GCP 零停機 Secret 遷入與 Per-Secret IAM、Cloudflare Free 邊緣 WAF 函式語法與 URL 粒度 404 媒體清理契約 (AD-275)**: Cloud Run 遷入新 Secret（如 tp-api-token:1）並清零 :latest 必守四步 SOP：(1) 以 Python subprocess.run(..., input=token.strip().encode('utf-8')) 寫入（杜絕 Windows PowerShell 管線附加 CRLF）；(2) 顯式授執行 SA Per-Secret roles/secretmanager.secretAccessor（專案層 roles/editor 不含 Secret 讀取權）；(3) --remove-env-vars --no-traffic -> --update-secrets=<pinned> --no-traffic --tag=secret-verify 驗 /health 200 -> --to-latest --remove-tags=secret-verify（確認 latestRevision: true）。Cloudflare Free 方案自訂 WAF 規則（http_request_firewall_custom，執行於 Workers 之前）必採函式語法 ends_with(lower(http.request.uri.path), '.php') 封鎖 .env/.git//.aws//.php/aws-keys/terraform.tfstate/wp-*/tlm-audit-scanner/l9scan。線上 404 Cloudinary URL 清理（cleanup_broken_cloudinary_urls.py）強制預設 --dry-run、.order('id') 確定性分頁、即時 HEAD==404 複驗、URL 粒度過濾與混合列優先升格 HTTP 200 URL、寫前硬斷言 assert_zero_live_url_loss、受 .gitignore 保護之 docs/migrations/backups/ 脫敏備份與 Rollback SQL、及分批節流寫入。

- **GitHub CLI (gh) 確定性資安閉環與告警分流治理準則 (AD-272)**: 查核 GitHub Actions / CodeQL / Secret Scanning / Dependabot 優先透過本機 gh CLI 直連 API 以消除截圖盲區與 Low/Note 遺漏。所有告警必須採四段閉環：(1) 真實缺陷實修並驗證 CodeQL 自動轉 Fixed；(2) 以 Mantis Block G 雙面單測確保零功能退化；(3) 僅對實證安全或純測試檔項目依精確理由（false positive / won't fix / used in tests）附實證說明關閉；(4) 建置期 Dependabot 須先 npm audit fix --dry-run 審核依賴樹，避免降版相依套件，並同步更新 security-coverage-ledger.json 維持數學守恆。

- **RFC 1035/1123 嚴格主機驗證、OAuth/Discovery 零投毒、SSE 脫敏與 CI 唯讀權限契約 (AD-270)**: mcp.py TRUSTED_REDIRECT_DOMAINS 嚴禁萬用 vercel.app 與 googleusercontent.com，必精確鎖定 travel-pwa-five.vercel.app、專案預覽正則 ^travel-[a-z0-9-]+-tyrantpipers-projects\.vercel\.app$、oauth-redirect.googleusercontent.com、oauth-redirect-sandbox.googleusercontent.com 與既有 AI 平台白名單；所有主機名驗證必符合 RFC 1035/1123 標籤語法（<=253、禁前導點/雙點/首尾連字號/username/password/反斜線/控制字元/前導零埠號/生產 testserver）。get_public_base_url 嚴驗 host 與 forwarded_proto in {'http','https'}（非本機強制 https），未知 Host 回退常數 https://www.tabijiapp.com。url_safety.py 以共用 _validate_and_parse_host() 攔截 Authority 空白與畸形埠號；main.py SSE event: error 例外回退路徑與 /api/ai/test-key 一律吐安全常數（保留 401 API_KEY_INVALID 與伺服端 logger.warning）；.github/workflows/ci.yml 頂層必宣告 permissions: contents: read。

- **五雲安全邊界預設拒絕、Vault HMAC 推播閉環與 IP-Only 公開限流契約 (AD-262)**: 全前端 0 處直連 PostgREST 之資料表（如 public.push_subscriptions）一律採 REVOKE ALL FROM PUBLIC, anon, authenticated Default-Deny 並刪除可偽造 x-user-id 標頭之 RLS 與前端死碼；Supabase 推播 Edge Functions（notify-event、notify-countdown）必以獨立 notify_webhook_secret 實作 Vault HMAC-SHA256 + 300s 防重放，拔除 webhook_cleanup_cloudinary() 殘留 ELSE 明文 Bearer 回退並對 ryan_travel/spots 補齊跨列 GIN 引用計數保護。Cloud Run 強制 ENV=production（deps.py 先驗 is_prod 再判 supabase_key，生產關閉 /docs、/redoc、/openapi.json）且禁止任何 detail=str(e) 外洩；高流量公開代理（/api/route、/api/poi/enrich、/api/poi/nearby）必用純 IP get_public_ip_rate_limit_key 杜絕偽造 X-Gemini-API-Key 繞過；search-proxy 採 Fail-Closed 雙標頭 SHA-256 + timingSafeEqual；Vercel next.config.mjs 採靜態 async headers() + CSP-Report-Only（PPR 下嚴禁 Nonce CSP，worker-src 'self' 配合 MapLibre 同源靜態 Worker，/splash-preview 生產回 notFound()）。

- **Vercel 同款圖片代理沙盒 CSP、HTTP 傳輸日誌靜音與五雲實證 CodeQL 分級契約 (AD-258)**: backend/main.py 必須使用 response.headers.setdefault('Content-Security-Policy', ...) 以保留路由專屬嚴格 CSP；/api/poi/media-proxy 強制 @limiter.limit('30/minute')、嚴格 https://upload.wikimedia.org 埠號與控制字元驗證 (400)、雙層 unquote 阻斷 .svg/.svgz/.%73vg 與含 svg/xml 之 MIME (415)、先 client.send(req, stream=True) 驗狀態碼/image/*/10 MB 上限再串流並於 except BaseException: 釋放連線（防 CancelledError 洩漏），輸出與 Vercel Next.js 同款之 Content-Security-Policy: script-src 'none'; frame-src 'none'; sandbox; 與 X-Content-Type-Options: nosniff。刪除已永久 410 Gone 且透過回應/Supabase 外洩 ARCGIS_API_KEY 之靜態地圖死碼並於 main.py 同時將 httpx 與 httpx2 logger 設為 logging.WARNING 防 URL token= 寫入 Cloud Logging。所有 CodeQL 告警均以真實五雲拓撲實證分級，不破壞 Cloudinary 官方簽章與 SHA-256 高熵雜湊協議。

- **固定 6 帳雙軌測試池、零線上一次性帳號污染與過期 Traveler 清理契約 (AD-254)**: *(自 `eb12c76` 統一編號為 `AD-254`，消除與 `ios_ui.md` `AD-249` 撞號)* 嚴禁於線上環境任意建立一次性 `Test` / `QA_Audit` / `SentinelTest` 或匿名 `POST /api/auth/session {}` 測試帳號；凡需實測一律複用固定 6 帳雙軌測試池（D1 POI 與全棧手測走環境變數注入之 RFC 4122 v4 `RYAN_TEST`、協作/膠囊/BOLA 走 `00000000-0000-0000-0000-000000000001/00002/00004/00005` 現代 `tbj_rec_*`、Legacy 向下相容專測走永久維持純 UUID 之 `00003` `VIEWER` 且嚴禁對線上 `00003` 實打靜默升級—靜默升級測試限 Pytest Mock）。公開程式碼僅使用合成 v4 預設值 `00000000-0000-4000-8000-000000000006` 與 SHA-256 雜湊硬保護清單，嚴禁嵌入任何真實個人或外部 Legacy 用戶明文 UUID；日常巡檢、核准清理、歷史過期 `Traveler` 殭屍回收（`--purge-stale-travelers`，強制 `min_age_days >= 1` 預設 7 天保護剛復活真實裝置、零互動/通知核驗、且以 `SAMPLE_TRIP_PLACE_NAMES` 二階段驗證範例行程未被改動）與測試池升級一律透過 `scripts/manage_test_accounts.py`（預設 Dry-Run、強制分頁讀表、空 `SYSTEM` 行程 `1h` 冷卻與精確大寫比對、聯合固定點收斂、Step-1 前置 Cloudinary Preflight 與顯式 `ok`/`not found` 驗收、脫敏備份鎖定 `docs/migrations/backups/`、行級 Trigger 25 列節流、`/api/health/deep` 暖機與嚴驗 `upgraded=True`、`.env.test-pool.tmp.local` 留 `.local` 後綴搭配裸 `git check-ignore -q --` 保護與 `PARTIAL_UPGRADE_DESYNC` 偵測），且 `POST /api/auth/session` 對已升級帳號一律強制伺服器簽發之 90 天內 Bearer JWT PoP（嚴禁僅憑 `expected_user_id == clean_uid` 免驗解密雲端保險庫）。

- **Edge Shield Geocode 動態白名單 CORS、ArcGIS 隔離與五雲有序發布契約 (AD-248)**: cloudflare/edge-shield/worker.js 轉發 POST 前必刪 Content-Length 與 Content-Encoding；寫入 7 天快取必用純淨 Headers 並排除 source === 'arcgis' (Esri ToS)；快取鍵以 round(zoom) <= 10 (zb=macro) 隔離宏觀視口；快取 HIT 必依 GEOCODE_ALLOWED_ORIGINS 白名單動態反射 Access-Control-Allow-Origin、Access-Control-Allow-Credentials: true、Vary: Origin 與 X-Content-Type-Options: nosniff (嚴禁寫入共享快取)。因 Vercel (~1m) 快於 Cloud Run (3-5m)、Worker 無自動 CI 且 www /sw.js 具 4 小時快取，凡變更 Geocode 契約之發布必嚴守 Cloud Run 部署驗收 -> 手動 wrangler deploy 升版快取命名空間 -> Git Push 觸發 Vercel。

- **五雲零停機密鑰輪換、Secret 版號鎖定與 MCP/CLI 權限邊界契約 (AD-243)**: GCP Secret Manager 寫入憑證必須為純 UTF-8 無尾端換行並於 Cloud Run 顯式鎖定版號 (如 :2 而非不支援熱重載之 :latest)；Supabase Edge Function 輪換密鑰透過授權 CLI --env-file 寫入後立即銷毀暫存檔，撤銷舊 Key 前必實測 cleanup-cloudinary 200 並 unset 殘留舊鍵。@mcp:vercel (8 工具) 與 @mcp:supabase (官方零明文架構) 不具改刪密鑰能力，必須走本機官方 CLI 授權或 Dashboard，嚴禁以 Chrome 自動化或讀取 MCP 設定檔方式處理生產密鑰。

- **Cloudflare cloudinary-proxy 精確預覽白名單、SVG 415 攔截與零 404 快取契約 (AD-241)**: cloudflare/cloudinary-proxy/worker.js 必須僅允許 GET/HEAD/OPTIONS (其餘 405)、以 new URL() 精確比對 ALLOWED_EXACT_HOSTS (含 travel-pwa-five.vercel.app) 與專案持有者預覽正則 /^travel-[a-z0-9-]+-tyrantpipers-projects\.vercel\.app$/、嚴格路徑正則阻斷轉換參數注入並強制注入 c_limit、以 RFC prefersAvif() (尊重 q=0) 與 ?fmt= 隔離 Cache Key、剝除上游 cdn-cache-control/cloudflare-cdn-cache-control/vary/set-cookie/x-cld-error/access-control-expose-headers/server-timing、攔截 image/svg* 及非圖片 200 回 415 + CSP: sandbox + no-store，並僅對 GET 200 image/* 設 1 年 immutable 與寫入 cache.put()，非 200 一律 Cache-Control: no-store。

- **前端 Worktree 沙盒建置降級與雙層 i18n/Sentinel 契約對齊守則 (AD-237)**: Security Sentinel adversarial_team.py (--mode duel) 僅內建 pytest 而不支援 Vitest；前端變更於隔離 Git Worktree（frontend/node_modules NTFS Junction）須手動執行 Vitest Red->Green PoC + npx next build --webpack（Turbopack 不相容指向根目錄外之 NTFS Junction），套用 Live 後再補跑預設 Turbopack npx next build 與 --start_line/--end_line 切片之 runner.py --mode fast。同時須守衛 remaining.ts 與 legacy translations.ts 雙語對稱，並於 landing_recovery_placeholder 保留 tbj_rec_xxxxxxxx_ 相容現有正則測試。

- **CI 單元測試零即時外網社群依賴與非同步 DOM 查詢不變量 (INV-CI-TEST-DETERMINISM-01)**: 所有單元測試（Vitest 與 Pytest）嚴禁在未經 mock 的狀態下直連外部防爬蟲社群網站（應使用 httpx.Response mock 夾具驗證解析與降級邏輯）；前端 RTL 對非同步請求後的 DOM 更新必須使用 async findBy* / waitFor 查詢。另於整理提交前若因本機 predev 觸發 build-sw.mjs 僅更新 public/sw.js 之 HEAD short SHA，應還原該非程式碼建置雜訊後再送出（但若實際異動 sw.ts / sw-routing.ts 或預快取資產檔名則必同步重建並提交）。

- **安全稽核前必先完成線上五端真實拓撲 Grounding**: 啟動跨模組資安審計與修復前，必須優先以實測驗證 Vercel、Google Cloud Run、Cloudflare Workers/D1、Cloudinary 與 Supabase 線上現況與日誌，嚴禁僅憑離線臆測驅動跨檔案大改；Cloud Run 日誌對無效測試路徑 /api/cloudinary-test 回傳 HTTP 404 屬正常未命中行為。

- **多代理人暫存工作區（.agents/teamwork/）版控雙重隔離防線（AD-151）**: 多代理人協同運作產生的臨時暫存檔與溝通日誌（.agents/teamwork/）必須在 .gitignore 嚴格宣告忽略，並於 /push Quality Gate 的 Teamwork Scratch Gate 進行物理探針檢查（git ls-files .agents/teamwork），嚴禁任何協作暫存碎片進入 Git 版控歷史。

- **開發者模式哨兵字串比對必須在 ASCII 特殊字元過濾之前執行**: 在 API 金鑰診斷與請求標頭處理管線中，開發者模式哨兵字串比對（如 '(開發者模式)'）必須在非 ASCII 或控制字元過濾之前進行。若順序倒置，中文中括號被過濾器剔除後會退化為殘留字串 '()'，進而外洩至出站 HTTP 標頭造成資料污染。

- **Security Ledger Mathematical Conservation**: Modifications to docs/security/security-coverage-ledger.json must strictly preserve the invariant total_targets == audited_targets == (verified_vulnerabilities + remediated_vulnerabilities + dismissed_hypotheses). Newly audited targets must be classified cleanly without double-counting verified and remediated states.

- **Flawed IP Exception vs Centralized DNS Delegation**: Ad-hoc URL validation routines must never catch ipaddress.ip_address(hostname) ValueError with pass, as non-numeric domain names resolving to loopback or metadata IPs (e.g. localtest.me, *.nip.io) silently bypass filtering. All external crawling and search utilities must delegate URL safety checks exclusively to centralized url_safety.is_safe_url.

- **Transport-Level Request Hook Pre-Wire SSRF Guard**: Outbound HTTP clients (httpx.AsyncClient) must enforce SSRF defense at the transport layer using event_hooks={'request': [_enforce_request_ssrf_safety]} rather than response hooks. The request hook inspects the fully resolved canonical URL before socket connection across both initial requests and intermediate 302 redirects, validating all socket.getaddrinfo IP addresses against loopback (127/8), private (10/8, 172.16/12, 192.168/16), cloud metadata (169.254/16), CGNAT (100.64/10), and IPv6 special ranges.

- **Affiliate Gateway Open Redirect Defense & Literal HTTPS Origin Dispatch (`AD-288`, `d86e4ce`, `2d4ce6c`)**: `/go/{partner}` 轉址閘道必須在 `ALLOWED_REDIRECT_HOSTS` 6 主機白名單與 5 輪收斂 `unquote` 之外，額外封鎖 `params`（`;`）、`fragment`（`#`）、query 反斜線（`\`）、解碼後 `@` 與 `..`，並以字面量常數 HTTPS origin 前綴派發（`"https://<host>/" + suffix`）徹底消除 CodeQL `py/url-redirection` 污染流。

- **Reverse Proxy Fetch Redirect Manual Invariant**: Cloudflare Workers acting as reverse proxies MUST set redirect: 'manual' when fetching upstream origins. Allowing the proxy to follow redirects server-side intercepts OAuth authorization code 302 responses, forfeits user browser cookies, and induces Google anti-bot redirect loops.

- **Root Recovery Key Delegation Boundary**: The user recovery key (tbj_rec_...) MUST NEVER be exposed to AI agents, tool parameters, or external OAuth clients. AI connections MUST strictly receive time-limited, revocable 30-day Session JWTs signed by the backend session secret.

- **Strict Hostname Boundary Regex for Whitelisted Redirect URLs**: When whitelisting external redirect or maps URLs via regular expressions, the hostname expression MUST end with an explicit boundary anchor '(?:/|\?|$)' to prevent subdomain spoofing bypasses such as 'https://maps.app.goo.gl.attacker.com'.

- **pytest-mock Fixture Lifecycle Hygiene**: Mocks created via pytest-mock fixture (mocker.patch) MUST NOT be wrapped in 'with' context manager statements. Use direct assignment and modify 'mock.return_value' across test branches.

- **Dual-Track Spec DAG Engine & Approval Gate Precedence**: In `pwa-idea-to-spec` skill (`.agents/skills/pwa-idea-to-spec/SKILL.md`), specification generation supports Fast-Track (single-turn) and Deep-DAG (5-node pipeline). In Deep-DAG, automated adversarial red-team audit and property-based test invariant assertions MUST occur strictly BEFORE Gate 5 Human Approval Gate, guaranteeing that human confirmation is the sole irreversible handover boundary to @dev.

- **Unified Dual-Core CLI Adversarial Duel Integration (--mode duel)**: Security Sentinel CLI (runner.py) supports --mode {adaptive,duel,fast}. In --mode duel, runner.py dynamically acquires an isolated GitWorktreePool and executes orchestrate_adversarial_duel across 4 phases: (1) Attacker pytest PoC generation; (2) Physical Red Check with pytest -k 'not benign' (exit code 1); (3) Defender Chesterton's Fence archaeology evaluation (DISMISSED if proven intentional design); (4) Block replacement patch synthesis with Mantis Block G Benign Control green check (exit code 0).

- **Chesterton's Fence 3-Question Code Archaeology & Bidirectional Path.is_relative_to Guard (AD-197, AD-198)**: Every finding or patch deleting or altering existing code must populate code_archaeology (legacy_function, design_intent, regression_risk). All worktree file mirroring and block replacements must validate both source and destination paths using Path.resolve().is_relative_to(root.resolve()), strictly forbidding string .startswith() to prevent CWE-22 sibling prefix traversal.

- **Mantis-Advise Historical Design Intent Pre-Ingestion & Harness2 Conservation (AD-196)**: Security Sentinel runner.py must automatically load known_design_intents and historical DISMISSED targets from docs/security/security-coverage-ledger.json into validator prompts to prevent relitigating intentional architecture (e.g. SSOT dynamic expense aggregation, trip-switch chat reset, 2nd-pass tool unloading), and must enforce assert_findings_conservation (confirmed + dismissed + inconclusive == total_validated == len(findings)) before output.

- **Mantis Block G Benign Control & Dual-Stage Pytest Disambiguation (AD-196)**: When verifying security PoCs and patches in GitWorktreePool, exploit tests and benign control tests (test_benign*) must be split via _split_poc_test_names. Red verification must run pytest -k 'not benign' to prevent broken benign assertions from triggering False Red Confirmation; Green verification must pass both exploit and benign tests, automatically rejecting and rolling back any lobotomized patch that breaks benign functionality.

- **Multi-Agent Cross-Session Physical Isolation**: Pre-commit workflows in multi-agent environments must never use sweeping globs or git add . to prevent accidental contamination from concurrent active sessions. Staging must be whitelist-driven and strictly bounded to session scope.

- **Security Coverage Ledger Pointer Conservation**: Any relocation of historical security reports or patch artifacts must be accompanied by an atomic update to docs/security/security-coverage-ledger.json, maintaining 100% target conservation verified via python scripts/validate_security_ledger.py.

- **Directory-Aware Security Sentinel Artifact Emission**: All future Security Sentinel runs and /security-audit workflows must emit candidate diffs to docs/security/history/patches/, candidates to docs/security/history/candidates/, findings to docs/security/history/findings/, and reports to docs/security/reports/YYYY-MM/ to preserve root hygiene.

- **Commercial Cloud Compliance and Deployment Guard**: Any production build utilizing commercial affiliate redirect or monetization tokens must operate on Vercel Pro or Cloudflare Pages to prevent 503 DEPLOYMENT_PAUSED fair-use suspension.

- **Counter Due-Diligence Tri-Gate Defense**: All unsolicited inbound investment/incubation inquiries must satisfy corporate email domain, bilateral NDA, and 100% legal tender cash affirmation before sharing proprietary architecture or schemas.

- **Redacted Host Short-Circuit Guard**: Any proxy URL configuration using REDACTED placeholders must short-circuit gracefully to fallback mechanisms without triggering getaddrinfo DNS network exceptions.

- **Dependabot Group Scope Restricted to Minor & Patch Updates**: Dependabot groups must specify 'update-types: ["minor", "patch"]' to strictly isolate breaking major upgrades into standalone PRs, preventing monolithic group PRs from breaking the entire test and compilation pipeline.

- **Pinned Transitive Package Alignment in Dependabot & npm Overrides**: When direct dependencies strictly pin internal sub-packages (e.g. vitest strictly pinning @vitest/mocker), Dependabot single-package transitive updates fail with exit code 1. Root dependencies must be bumped in unison with npm overrides incrementally merged to guarantee 0 vulnerabilities and 0 container resolution crashes.

- **Constant Error String for Identity Oracle Suppression**: All recovery key verification failures (format invalid, non-existent key, hash mismatch, expected_user_id mismatch) across backend and frontend must output the identical uniform constant string: '引繼碼驗證失敗，無法在此設備恢復同步。請確認引繼碼是否正確。' Never reveal 'belongs to another account'.

- **Proof-of-Possession Migration Invariant**: In dual-track migration, legacy identifiers must not be accepted unauthenticated nor rejected unconditionally. The server must verify proof of possession of a server-signed session token before decrypting upgraded credentials.

- **PostgREST Anon Column-Level Least Privilege Invariant**: Sensitive credential columns in public tables must never be exposed to the anon role. Table-level SELECT must be revoked and replaced with explicit column-level grants.

- **Resting Data Vault Key Decoupling Invariant**: The master key used for resting data AES-256-GCM encryption must be decoupled from the ephemeral JWT signing secret (SESSION_SECRET_KEY) to ensure secret rotation never invalidates stored recovery keys.

- **Cloud Run CI/CD Workflow Secret Decoupling Invariant**: GitHub Actions deployment workflows must never pass sensitive environment variables via --set-env-vars. Secrets must reside exclusively within cloud platform secret managers or container service configurations.

- **Dual-Track Credential & Permanent Identity Decoupling Invariant**: User UUID must remain an internal-only foreign key anchor and never serve as an authentication credential. Authentication must use dedicated high-entropy recovery keys (tbj_rec_*), stored strictly as salted hashes in the database.

- **CI 工作目錄隔離與測試跨根路徑解析法則 (CI CWD Isolation & Cross-Root Import Invariance)**: 當測試檔案（如 `backend/tests/`）需要引用專案根目錄的腳本（如 `scripts/`）時，嚴禁假定執行環境當前工作目錄為專案根目錄（因為 CI 通常會執行 `cd backend && pytest`）。測試檔頭必須顯式注入動態路徑 `REPO_ROOT = Path(__file__).resolve().parent.parent.parent; sys.path.insert(0, str(REPO_ROOT))`，且 `backend/pytest.ini` 必須設定 `pythonpath = . ..`，徹底杜絕 CI 中的 `ModuleNotFoundError`。

- **存儲身分永固、可輪換引繼碼與動態傳輸身分解耦法則 (Storage Identity vs Transmission Identity Invariance)**: 在關聯式資料庫中，使用者 UUID 作為跨表外鍵（Foreign Key）具有物理不可變性，嚴禁為了「時效性」在資料庫層級輪換 Primary Key（會引發災難級資料庫改寫）；現代雙軌典範為「資料庫 UUID 僅作內部永固主鍵、高熵可輪換 `tbj_rec_*` 作存取引繼碼（見上條 Dual-Track Credential）、傳輸層疊加 30 天密碼學 JWT、協同端點伺服端單向脫敏為 `mem_sha256(uid + trip_id)[:10]`」，達成存儲、憑證、傳輸與公開四層分離。

- **奧坎剃刀與資料庫歷史測試垃圾物理清理法則 (Occam's Razor vs Premature Abstraction Invariance)**: 當資料庫發現大量重複範例資料時，應先進行法醫學溯源。若為歷史一次性爬蟲/測試累積，且範本資料已硬編碼於記憶體中，嚴禁過早抽象引入複雜的「單一範本 + Fork on Edit + 唯讀狀態機」等分散式複雜度。直接執行安全備份與分批清理，維持無狀態的記憶體生成器，達到「零代碼修改、零架構回歸」的最高工程境界。

- **Strict CHUNK_SIZE=50 for PostgREST Dynamic IN Queries**: All batch queries and deletions taking dynamic lists of UUIDs must partition requests using CHUNK_SIZE <= 50 to prevent HTTP 414 URI Too Long errors in Supabase PostgREST.

- **痛點根治的四層防禦縱深法則 (INV-DEVOPS-018 / Defense in Depth; 歷史曾用 AD-151)**: 面對工程中反覆發生的環境與中繼檔案痛點（如暫存檔洩漏、未列管檔案殘留），禁止單純手動刪除；必須同時建立「規格庫正規歸檔、.gitignore 永久忽略、push.md Root Hygiene Gate 硬阻斷、test_*_sentinel.py 單元測試固化」四道縱深防線，達成物理級杜絕。

- **Windows Subprocess 命令列衛生與長度防呆法則 (Windows Subprocess Hygiene Invariance)**: 在 Windows 平台調度外部 CLI 程序 (如 agy.exe) 時，傳入命令列長度受 32,767 字元系統硬限制。Harness 與候選清單傳參時必須在代碼提取端實施 [:6000] 長度防衛並強制指定 start_line 與 end_line 切片，嚴禁嵌入未切片大型原始檔，防止 WinError 206 (檔名或副檔名太長) 崩潰。

- **靜態 AST/正則哨兵多行與修飾詞容錯法則 (Sentinel Multiline & Regex Tolerance Invariance)**: CI/CD 靜態安全分析器比對 SQL DDL 時，嚴禁使用單行 .* 與硬編碼角色鄰接。必須統一採用 [\s\S]*? 穿透多行排版，以 [^;]* 容納逗號分隔的角色任意排列，並對 ALTER TABLE 注入 (?:IF\s+EXISTS\s+)?(?:ONLY\s+)? 修飾詞容錯，杜絕 CI 假陽性 (False Positive) 阻斷正常交付管線。

- **記憶 3-Tier 微核心與領域按需載入原則 (3-Tier Sharded Memory Routing)**: memory.md 必須保持精簡微核心憲法（嚴格 <80 行預算，對齊 `scripts/auto_dream.py`），包含領域路由表與全域詞彙；具體決策按業務維度下放至 .agents/domains/*.md，透過 AGENTS.md 路由指引按需延遲載入，嚴禁重構為單體大檔案。

- **Cloudflare 式台帳數學守恆與非多態硬驗證守則 (Deterministic Security Ledger Invariance)**: 資安覆蓋帳本必須受 validate_security_ledger.py 靜態守護：所有 targets 必須唯一使用 id 鍵，嚴禁 target_id 多態殘留，並強制 ID 唯一性、狀態白名單與統計總數 `total_targets == audited_targets == (verified + remediated + dismissed)` 數學守恆。

- **PowerShell 確定性熔斷守門架構**: 嚴禁依賴非熔斷的 ; 或無效的 &&。所有守門腳本必須明確宣告 if ($LASTEXITCODE -ne 0) { exit 1 }。
- **雙模 AST/正則防禦架構**: JSX 樹狀結構複雜樣式反模式採 AST 節點鎖定搭配正則約束，兼顧精確度與零偽陽性。
- **三重活體驗收防線**: 編譯鏈更新時串聯 npm audit, vitest 與 next build 進行真實驗收。
- **overrides 原地安全合併原則**: package.json 依賴覆蓋採增量原地合併，保留既有修復。
- **Security Sentinel 物理沙盒證偽驗收**: 透過 runner.py 調度獨立 agy.exe -p --sandbox 進行無提示詞污染的對抗審查；推行 In-Memory PoC 標準。
- **Mantis-Critic 假陽性修剪與中性語意轉化**: 假說生成前洗滌 DoS/flood 等黑話為中性軟體工程術語，杜絕安全模型誤報；Critic 預審排除防禦在層。

## 🛡️ 踩坑記錄 (Failed Paths)
- **/pt/fumu 靜態過期日、多日截斷、http: 撞 CSP、PREVIEW 違規、sid 部署顛倒 400 與 telemetry.ts ID 漂移陷阱 (FP-221)**: partner_trips.py 靜態日期 2026-12-25 令新客領到 AFTER_TRIP，單靠 parse_trip_date_span 會截斷缺 end_date 之多日母版（改 calculate_trip_days）；toSafeExternalHref 允 http: 違 CSP img-src https:；PartnerOfferSheet 殘留 tracking-[0.18em] uppercase PREVIEW 違 kill-ai-slop #08/#35；types.ts 實欄名為 step.imageUrl 非 photoUrl；未先 wrangler deploy 即推前端 sid 會遭舊 edge-shield 回 400 UNEXPECTED_KEYS；且重試 findings 回傳裸檔名 telemetry.ts，歸檔台帳必正規化為帶冒號 canonical ID。

- **PS 5.1 CodeQL 門禁缺 gh Fail-Open、Sentinel 24KB stdin 截斷與無本機 Docker 靜態邊界陷阱 (FP-220)**: Windows PowerShell 5.1 缺 gh 時 $LASTEXITCODE 殘留 0 且 [int]$null==0 會使 CodeQL 門禁 fail-open（必加 Get-Command + $global:LASTEXITCODE=1 + \A[0-9]+\z）；Sentinel runner.py 單目標 prompt 逾 24KB 走 Windows stdin 會遭截斷致 INCONCLUSIVE（須切片 <22KB 並重試逾時目標）；無本機 Docker 環境之 Dockerfile 修改須補 Moby patternmatcher 模擬並於報告透明揭露。

- **partner-portal-sentinel ReDoS、全數字 UUID 空測 .upper() 與雙 Worker 負例／no-store 陷阱 (FP-213)**: partner-portal-sentinel.test.tsx 舊 PARTNER_*k+x 正則觸發二次回溯 ReDoS（必改 lookahead-guarded O(n) 正則）；測試大小寫正規化若換用全數字合成 UUID（00000000-0000-4000-8000-000000000006）會使 .upper() 防線空測化（必含十六進位字母）；prod-auth-and-edge-resilience.test.ts 舊負例（zeroExpJwt/nonUuidJwt）若漏補 type:'device_session' 會提前死於缺 type 致原斷言空測；雙 Worker 漏設 Cache-Control: no-store 會讓 401 回應遭邊緣標記為 public, max-age=0, must-revalidate。

- **Dependabot 群組連坐阻斷安全修補、誤刪 semver Override 與純 Uvicorn 關機／日誌陷阱 (FP-212)**: Dependabot 單群組混入鎖版 maplibre-gl 會連坐阻斷 Next.js 5 HIGH 安全補丁；刪除冗餘 @serwist/next 改用 @serwist/turbopack/worker 後若順手移除 semver@^7.0.0 override 會復活 CVE-2026-137201（@serwist/turbopack 仍依賴 7.8.5）；Cloud Run 切換純 Uvicorn 預設 timeout_graceful_shutdown=None 且 access_log=True，漏設 --timeout-graceful-shutdown 8 --no-access-log 會導致活躍 SSE 遭 10s SIGKILL 跳過 lifespan 清理，且每 5s /health 與 query string 灌爆 Cloud Logging。

- **worker.js VM 沙盒炸彈、CF Browser Integrity 1010、gh 短 SHA 查空與 next dev 污染工作樹陷阱 (FP-210)**: prod-auth-and-edge-resilience.test.ts 以無 TextDecoder 之 Node vm 沙盒載入 worker.js 並替換 export default {，新增具名 export 或 new TextDecoder() 會直接弄炸 Vitest；線上探針用裸 Python-urllib UA 會遭 Cloudflare Browser Integrity Check 回 403 error code: 1010（必帶標準瀏覽器 UA）；gh run list --commit 傳 7 碼短 SHA 回空須用 40 碼完整 SHA；next dev 與 build 會改動 frontend/AGENTS.md 與 frontend/public/sw.js (gitRev)，提交前必 git checkout -- 還原。

- **E2E 清理漏查 preview_metadata.mapillary_thumb、舊 Hash 網域 400 誤判、歸檔行號偏移與新測試複製主帳號 UUID 陷阱 (FP-203)**: 清理 E2E 或 created_by='SYSTEM' 範例行程時不可只查 image_url/image_urls：共享 Mapillary Cloudinary 街景圖藏於 itinerary_items.preview_metadata.mapillary_thumb（刪列觸發 webhook_cleanup_cloudinary 剝除受保護資產並發良性 200 {'deleted':[]}），且 itineraries.user_id IS NULL 使 DELETE FROM users 不會級聯刪除行程須顯式 DELETE；Cloud Run 舊 Hash 網域（antigravity-backend-2oxbytyykq-uc.a.run.app）進路由前遭 TrustedHostMiddleware 拒收之 400 Invalid host header 不可誤判為路由參數錯；資安報告歸檔必覆核修補後實檔行號並逐字保留原始 PoC；新建公開測試嚴禁從舊 MCP 測試複製站主 MAIN_USER_SHA256 明文 UUID（因 FORBIDDEN_PUBLIC_UUID_SHA256S 尚未納入該雜湊會靜默逃檢）。

- **核心元件縮排位移導致 git diff 誤判與無作用域 npm overrides 誤傷舊主版號依賴陷阱 (FP-202)**: 套用元件外 runAsyncTask 造成 1,334 行純空白縮排右移（19d1e6e 全提交 +3,461/-2,054 vs git diff -w +2,127/-720；提交前 13 支修改檔工作樹 +2,378/-2,054 vs -w +1,044/-720），審查必用 git diff -w 區分純空白位移；修復傳遞依賴 semver@7.8.5 時嚴禁無作用域全域 override（會誤升 @babel/eslint 之 semver@6.3.1），必採 semver@^7.0.0: ^7.8.6 並實測 npm ls --all 驗證雙主版號。

- **runner.py 24KB Stdin 截斷、45s Duel 硬上限與 ai.py 2-Arg Mock TypeError 陷阱 (FP-196)**: runner.py prompt 逾 24,000 字元改走 stdin 時 agy.exe -p --sandbox 收不到程式碼回 INCONCLUSIVE，--mode duel 硬鎖 45s 且巢狀子代理呼叫 agy.exe 必逾時；ai.py 在國定假日當日無條件傳 holiday_context= 會炸毀既有 2 參數 mock（必拆檢 AsyncMock.side_effect 簽章）。

- **Cloudflare dist/_headers 對 env.ASSETS.fetch() 靜默失效與 5xx 快取毒化陷阱 (FP-192)**: Cloudflare Workers Static Assets 靜態規則檔 dist/_headers 不套用於程式化 env.ASSETS.fetch()，正規化回傳若未手動重建 Headers 會遺失 30d Cache-Control 與 nosniff；fallback Worker 未嚴格區分 404 與暫時性 5xx 會將 5xx 毒化為 24h 200 supported=false。

- **離線綠燈與台帳守恆盲區、孤兒 SYSTEM 範例行程殘留、SW 頁面層快取標頭遮蔽與免費無 Key 搜尋三輪撞滿 8 秒陷阱 (FP-190)**: 離線單測全綠與 562/562 台帳守恆無法驗證真實 AI 判斷飄移、線上既有資料分布（8/562 行程日 sort_order 錯置）與跨洋真實延遲，必做同題並排 A/B 與實機 F12/五雲日誌對照；測試帳號登入自動種下 created_by='SYSTEM' 範例行程（繞過 trips.py#L2674 房主禁退守衛）後 POST /leave 僅刪成員不刪主檔，會在正式庫遺留 0 成員範例副本須於 docs/migrations/backups/ 脫敏備份後精準清理（或滿 1h 冷卻跑 manage_test_accounts.py --purge）；首頁 Serwist SW（frontend/app/sw.ts#L103-L114）攔截圖片會使 F12 頁面層隱藏 cf-cache-status（邊緣實際 avif 33ms/webp 25ms 100% HIT）；tabidachi-search-proxy 未注入 Tavily/Firecrawl Key 時遇 DDG 7/11 202 疊加 web_search_engine.py:444-450 重複查維基三輪撞滿 8s。

- **CodeQL Workflow 綠燈遮蔽 16 筆新告警、變數改名指紋重開與明文地名日誌/狀態污點流陷阱 (FP-184)**: GitHub CodeQL Workflow 預設於推送 main 新開 16 筆 High 告警仍亮 success 綠燈，未主動查開放告警列表會漏看；將 model_manager.py 既關誤報變數 api_key 改名 clean_key 會使 #101 指紋漂移同秒關閉重開 #182；測試檔 url.includes(...) 一次觸發 15 筆 #183-#197；geocode_service.py 印出 sanitized[:40] 或 {e} 觸發 #198/#199，chat-widget.tsx 將缺金鑰文案直接存入訊息陣列觸發 #200。

- **SlowAPI 明文 uid 鍵外洩 36 碼原始 UUID、滿載 IP 限流 O(N) 放大 92 倍與公開測試誤嵌主帳號 UUID 陷阱 (FP-180)**: SlowAPI 429 WARNING 原樣印出 key_func 回傳值，未做 SHA-256 雜湊會將未升級 Legacy 帳號原始 UUID 外洩進 Cloud Logging；滿載 4,096 IP 每次無條件全掃描使單核事件迴圈變慢 92 倍（684.9ms -> 節流 1s 掃描降至 8.3ms）；新建公開測試誤貼站主實 UUID 因 test_test_user_pool_sentinel.py 漏納 MAIN_USER_SHA256 而靜默放行，提交前必跑機密與實 UUID 掃描。

- **cloudinary-proxy 誤用 HEAD 探測誤判快取 BYPASS 與 Cloud Run remoteIp 誤將 Vercel 邊緣中轉當終端 IP 陷阱 (FP-179)**: cloudinary-proxy 僅對 GET 讀寫 caches.default（刻意跳過 HEAD），用 HEAD 探測必不命中而誤判為 P1 快取失效（真實 GET 實測 4/4 HIT 零回源）；非 /api* 路徑（如 /.well-known/*）經 Client -> CF -> Vercel lhr1 -> Cloud Run，Cloud Run remoteIp 呈現的是 Vercel 出站 AWS IP，追查真實終端來源必交叉查 Cloudflare Zone GraphQL/Observability。

- **Cloudflare Workers compat_date < 2026-11-17 靜默忽略 request.signal 與開 flag 後 5 處 catch/Body 讀取吐假 503/200 陷阱 (FP-178)**: 未於 wrangler.jsonc 宣告 compatibility_flags: ['enable_request_signal'] 時傳入 signal: request.signal 永遠不觸發中止；開啟後若未於 POI_SERVICE、geocode/route/media-proxy 全部 catch 及 cloneResp.json() 後攔截 AbortError，會將客戶端正常取消誤變為假 503、殘缺 200 或穿透二次打後端。

- **Windows PowerShell 5.1 未引號逗號拆解 gcloud --startup-probe 與 v=2.2 快取掩蓋線上驗收陷阱 (FP-176)**: PowerShell 5.1 將未加單引號之 --startup-probe=httpGet.path=/health,httpGet.port=8080,... 逗號轉為陣列空格致探針打錯路徑 404 部署失敗；五雲發布 Step 1 若誤打 www.tabijiapp.com 會命中舊 v=2.2 7 天中文快取，必直打 Cloud Run 驗收後再手動 wrangler deploy (v=2.3)。

- **CodeQL py/url-redirection 驗證後原 URL 污點殘留與 tailwind-merge@3.7.1 #761 破壞性回歸陷阱 (FP-171)**: 即使驗證 urlparse().hostname 屬白名單，回傳原字串仍會觸發 CodeQL py/url-redirection（#181），須改以字面量常數 HTTPS origin 前綴派發重組目標；另 tailwind-merge@3.7.1（PR #761）曾停止字級覆寫 leading-* 破壞 88 處 leading-none（直至 3.7.2 PR #769 回滾），套件升級必查上游 PR 與類別回歸。

- **GitHub Global Advisory DB 滯後盲區：未同步 4 項 orjson CVE 與 11 項前端漏洞陷阱 (FP-167)**: Dependabot 顯示 0 open 不代表零已知漏洞：上游 repo-level advisory 與未審查揭露（如 orjson==3.13.0 4 項 Trail of Bits CVE 與 11 項前端傳遞套件漏洞）存在同步延遲，深度升級與資安盤點必主動核查上游 advisory 與 lockfile。

- **Travelpayouts 未訂閱方案 HTTP 400、獨立 sub_id 遭吞、禁用碼 602410 與無寬限期輪換陷阱 (FP-163)**: 帳號 724189 未訂閱 c44/1764 (12Go)、c121/3778 (Trip.com)、c84/3650 (Booking)、c104/2854 (Agoda)、p=4552 (EKTA)，直連皆回 HTTP 400；tp.media/r 僅傳 &sub_id= 會在轉址後遺失，必用點號 marker.sub_id；無效 trs 引發全站 400；602410 遭 403 Banned 且藏於 4 處出站預設（須保留 agents.py 防洩漏黑名單）；Travelpayouts Master Key 輪換無寬限期，必先備妥純 UTF-8 無 CRLF 指令再按 Update token，且銷毀公開倉儲曾外洩之 v1。

- **台帳誤標 SECURE 掩蓋 Stored DOM XSS 與 WHATWG new URL() vs Python urlparse 規格分裂陷阱 (FP-161)**: 複核 Dependabot dompurify 不可達告警時順查 pdf-generator.ts:163，揭露 TripList.tsx:pdf_and_batch_selection 與 base.py:cover_contracts 雖於台帳標記 SECURE，實際 cover_image 全鏈路 0 驗證直拼 innerHTML 構成 Stored DOM XSS（可竊取 localStorage 永久引繼碼）。同時 WHATWG new URL() 與 Python urlparse/ipaddress/idna 存在 IPv6 zone ID、貪婪尾點剝除、:0/前導零埠、混淆 IPv4、主機 %2e 解碼、IDNA2003 吞 \u200d 與 .trim() 剝 Unicode 空白/BOM 等分裂，跨棧 URL 守衛必做雙端差異化 fuzzing。

- **Python 3.11 vs 3.12+ 漂移、PEP-701 ast.parse 盲區、3.14 遞迴放寬與 PyJWT 2.15.1 canonical 簽章陷阱 (FP-159)**: 本機 Python 3.12.8 / PyJWT 2.13.0 全綠，但 commit 4089194 在 f-string 表達式內使用 b'{\"a\":' 致 CI Python 3.11.18 收集期炸 SyntaxError，且 Python 3.12 ast.parse(..., feature_version=(3, 11)) 不攔截該 tokenizer 規則。將 CI 對齊 Python 3.14.10 / PyJWT 2.15.1 後立即暴露兩項線上漂移：5,000 層 '[' JSON 在 3.14 Linux 不再拋 RecursionError 而穿透至 Supabase Auth；手寫假簽章 'synthetic_rsa_signature_segment'（len=31）因尾位元非零遭 PyJWT 2.15.1 拒收 DecodeError: Invalid crypto padding。

- **Supabase push_subscriptions 以 endpoint 批量刪除撞 HTTP 414 與 Firecrawl v1 靜默淘汰陷阱 (FP-158)**: 48 筆長 Web Push endpoint URL 拼入 PostgREST IN(...) 查詢字串會觸發 HTTP 414 URI Too Long，失效訂閱清理必改以主鍵 id 搭配 DELETE_CHUNK_SIZE=20 分批執行。此外 cloudflare/search-proxy/worker.js 休眠中之 Tavily JSON body api_key（官方已淘汰且失敗靜默）與 Firecrawl /v1/search（2026-12-10 15:00 UTC 關停回 HTTP 410）屬潛伏地雷，啟用任何第三方搜尋密鑰前必先核對認證標頭與 API 版本。

- **本機 pytest 洩漏線上 Supabase 403 bad_jwt／CF Worker 401 與測試金鑰拆分拼接外溢陷阱 (FP-157)**: conftest.py 未全域隔離 backend/.env、deps.py get_verified_user 未先驗 RFC 7515 三段式 Compact JWS 即打 Supabase Auth（洩漏 36 筆 403 bad_jwt）、test_sentinel_ai_stream_guardrail.py mock 錯 services.web_search_engine（應為 main）致打線上 proxy（洩漏 33 筆 401）；本機 uvicorn 未設 SUPABASE_URL='' 誤寫孤兒行程 c1ba0577。另嚴禁在指令中拆分拼接真實測試金鑰或傳遞至子代理人，避免擴散殘留至多個獨立 Brain 目錄。

- **Vercel rootDirectory 路徑陷阱、Next 16 cacheComponents new Date() 與 Cloudflare Transform Rule 靜默降級陷阱 (FP-156)**: Vercel 在 rootDirectory='frontend' 下設定 Ignored Build Step 必須使用 repo-root pathspec ':/frontend' 並前置 '[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] && git cat-file -e "$VERCEL_GIT_PREVIOUS_SHA^{commit}" 2>/dev/null' 防誤跳過；Next 16 啟用 cacheComponents 時 sitemap.ts 禁止呼叫 new Date()；Cloudflare Security-Headers Transform Rule 會靜默覆寫降級原生 HSTS／X-Frame-Options／Permissions-Policy；WAF 增量規則漏包 lower() 會遭大寫路徑繞過。

- **Cloud Run TCP Startup Probe 提早關停 CPU Boost、Per-Secret IAM 缺失、PowerShell 管線 CRLF 與同鍵改型 503 空窗陷阱 (FP-148)**: Gunicorn 無 --preload 時 Master 秒綁 8080 即讓 TCP Probe 通過並關停 startup-cpu-boost，致 Worker 降頻載入 203s、首個 /health 卡頓 11.29s；切 HTTP Probe 前必隨映像先上線 HealthExemptTrustedHostMiddleware 否則舊版回 400。GCP 專案 roles/editor 不具 secretAccessor 權限，新建 Secret 必顯式授權 Per-Secret IAM；PowerShell 管線必附加 CRLF 毒化密鑰；同鍵移除明文改掛 Secret 須分 --no-traffic 與 --tag=secret-verify 驗證後再 --to-latest 防 503 空窗。

- **按列清空 404 混合景點觸發 cleanup-cloudinary 永久物理銷毀有效家族照陷阱 (FP-146)**: 兩趟家族行程 30 條 404 URL 實分佈於 27 列，其中 5b100704（忍野八海大林駐車場）同時含 1 條 404 與 1 條有效 200 家族照（imt2jkewz3p7ahyrmvqv.jpg）；若按列清空 image_url/image_urls，cleanup-cloudinary/index.ts 會因 newUrls 為空呼叫 Cloudinary destroy(invalidate=true) 永久物理毀損有效照片（DB Rollback 無法復原）。清理失效媒體 URL 必採 URL 粒度過濾、混合列優先升格已驗證 HTTP 200 URL 並前置 assert_zero_live_url_loss 硬斷言。

- **無腦 npm audit fix 意外降版 Tailwind 與單鏈升級無法消滅 minimatch 陷阱 (FP-145)**: npm audit --json 實證 minimatch 同時掛在 @serwist/* 與 eslint-config-next -> typescript-eslint 兩條相依樹（僅升級 @serwist/* 無法消滅 Dependabot #121）；且無腦執行 npm audit fix 雖可修兩鏈，卻會連帶將 tailwindcss 從 4.3.5 降回 4.3.4。升級傳遞依賴前必先 --dry-run 核對完整變更樹並採精準指定套件升級。

- **僅驗 ^[a-z0-9.-]+$ 漏檢 RFC 1123 DNS 標籤、Authority 空白與 X-Forwarded-Host userinfo 繞過陷阱 (FP-143)**: 僅以 ^[a-z0-9.-]+$ 搭 endswith('.tabijiapp.com') 會放行 .tabijiapp.com、..claude.ai、-sub.tabijiapp.com；url_safety.py 若只濾控制字元未攔截 Authority 空白、空埠冒號與前導零埠號（:000443）會使快車道誤放畸形 URL；mcp.py 僅拆冒號前段驗白名單會在 ingress=all Cloud Run 遭 X-Forwarded-Host: www.tabijiapp.com:443@evil.com 繞過。所有主機白名單必過嚴格 RFC 1035/1123 標籤語法與 http/https 協定檢核。

- **ENV 缺失令生產守衛成死碼、偽造 API Key 繞過公開限流、測試單旗標滲漏與 Cloud Logging 分級陷阱 (FP-140)**: Cloud Run 未設 ENV=production 使 deps.py 與 auth.py Fail-Closed 守衛變死碼；公開代理限流若採 X-Gemini-API-Key 為鍵，攻擊者換隨機字串即可繞過；webhook_cleanup_cloudinary() 漏保共用 ryan_travel/spots 具誤刪風險；conftest.py 單旗標測試隔離在僅 mock RSS 時漏放真 DDG 請求（須逐葉隔離）；Python 純文字 logging 於 Cloud Logging 落入 DEFAULT 層級。

- **靜態目視 {1,80} 漏判開頭 \s* ReDoS 與公開 Git 歷史最小範圍清除陷阱 (FP-130)**: 2026-11-23 靜態台帳審核 _PAREN_REMARK_RE 時僅目視括號內 {1,80} 上界便判 DISMISSED，漏看開頭無錨點 \s* 導致 O(n^2) 回溯（30K 空白達 2.96s，_STATION_STRIP_RE 更達 35.92s），凡 ReDoS 審核必以 20K–30K 病理字串實測毫秒耗時。另公開倉庫誤推敏感識別碼若僅存在最近數筆提交且無他分支引用，獲人類授權後應僅於受影響區間上改寫（保留更早歷史 SHA）並以 --force-with-lease + git reflog expire + git gc --prune=now 搭配 git log --all 全 ref 掃描驗 0 命中。

- **公開倉庫單元測試誤入真實未升級 Legacy 用戶 UUID 與單一 UUID grep 盲點陷阱 (FP-128)**: commit e387233 曾將 3 位線上真實外部未升級 Legacy 用戶（recovery_key_id IS NULL，UUID 即免 JWT 登入升級憑證）之完整 36 碼明文 UUID 寫入公開倉庫 frontend/__tests__/profile-nickname-overwrite-guard.test.tsx，推送前僅跑 git grep -i 'ace30a0d' 未偵測其他真實用戶。單元測試與文件嚴禁引用任何真實線上用戶完整 UUID，一律使用純合成 UUID（如 aaaa1111-...）；並須於 test_test_user_pool_sentinel.py 以 SHA-256 雜湊清單全倉掃描 backend/tests/、frontend/__tests__/、scripts/、.agents/domains/ 與 docs/journals/ 阻斷回歸。

- **維運清理腳本多重暗坑：.env.*.local.tmp 繞過忽略、PostgREST 千列截斷、Trigger 風暴、Cloudinary 吞錯與時區偏移 (FP-125)**: 實測 .gitignore 規則 .env.*.local 不忽略 .env.test-pool.local.tmp (exit=1) 且 docs/security/*.json 具反轉規則，暫存檔必採 .env.test-pool.tmp.local、備份鎖定 docs/migrations/backups/ 並經裸 git check-ignore -q --（禁 -v/--no-index）驗證；PostgREST 預設 1,000 列上限必分頁 .range()；混雜非 UUID 查 UUID 欄必先 uuid_only() 防 22P02；public.users 無 Cloudinary Delete Trigger 且 destroy_cloudinary_assets() 會將 401/not found 皆回傳 0，必於 Step 1 刪庫前執行 Cloudinary Preflight 並顯式斷言 status==200 且 result in {'ok','not found'}；AFTER DELETE FOR EACH ROW Webhook 必採行級 25 列/0.3s 節流；空 SYSTEM 行程必加 >=1h 冷卻（防 seed-sample 競態）且嚴格比對大寫 'SYSTEM'（護 created_by IS NULL）；跨表清理必採聯合固定點迴圈並同時查 created_by 與 user_id；--upgrade-pool 必先 /api/health/deep 暖機（Cloud Run --min-instances 0）、斷言 upgraded is True（防 auth.py 200 假成功）並於 httpx.TransportError 回查 PARTIAL_UPGRADE_DESYNC；Python naive datetime 於 UTC+8 呼叫 .astimezone(timezone.utc) 會偏移 8 小時，須改用 .replace(tzinfo=timezone.utc)。

- **Antigravity IDE v2.8+ flushDirtyNonReviewedDocuments 過期 Hot-Exit 分頁存檔衝突陷阱 (FP-123)**: Antigravity IDE v2.8.0 起每次送出聊天訊息都會經 onDidSendChatMessage -> onChatSent() -> flushDirtyNonReviewedDocuments() 強制存檔工作區所有 isDirty 分頁（即使隱藏於背景且由 Hot-Exit Backups 留存多日），導致每次發訊必跳 Error: File Modified Since。嚴禁點擊 Overwrite（會將舊草稿蓋回較新 commit 並可能帶回未脫敏資安片段如 apiSecretFirst4）；必先以 git status/git diff 驗證磁碟已最新，再於 IDE 對衝突分頁執行 File: Revert File 並定期清理殭屍 worktree 分頁。

- **靜態假設偏離線上五雲實況與 MagicMock hasattr(rpc) 偽路徑測試崩壞陷阱 (FP-122)**: 未直查線上五雲實況而單憑本地 migration 與靜態碼推論曾兩度誤判（線上 public.update_trip_credit_cards 實則具 auth.uid() 守衛、線上 cleanup-cloudinary v8 僅掃 itineraries.cover_image 不掃 hotel_info），架構審核前必須直連線上五雲取證。另後端新增 .rpc() 快路徑搭配舊 Python 降級時，因 hasattr(MagicMock(), 'rpc') 恆為 True，必須以 isinstance(supabase, NonCallableMock) 搭配 ENABLE_ATOMIC_TRIP_RPC 熔斷開關雙重護衛，確保既有 mock 測試與秒級回退均安全運作。

- **Edge Cache HIT 淨化標頭漏反射 CORS 停擺與五雲發布競態 7 天毒快取陷阱 (FP-116)**: Cloudflare Worker cache.put 淨化為純 Content-Type + Cache-Control 後，若 cache HIT 未依白名單動態反射 Access-Control-Allow-Origin，將導致 .vercel.app 跨網域快取命中全面 CORS 失敗 7 天；且因 Vercel 快於 Cloud Run 且無 Worker 自動 CI，直接 push main 會使新前端打舊後端並把錯誤結果毒化寫入舊版邊緣快取。

- **Windows 隔離 Git Worktree 殘留目錄引發 VS Code TS Server 假紅字陷阱 (FP-111)**: 在 Windows 進行隔離 Git Worktree 沙盒測試時，若刪除 worktree 期間編輯器或 tsserver 鎖住檔案，會殘留無 .ts 檔的空殼目錄導致 VS Code Problems 顯示 No inputs were found in config file 假紅字。清理沙盒必須先以 rmdir 安全卸載 NTFS Junction，再徹底 Remove-Item 確認目錄不存在並執行 git worktree prune。

- **cloudinary-proxy 四重失真：workers.dev 無快取、上游 no-store、404 一年毒丸與預覽正則寫錯 (FP-109)**: cloudinary-proxy 除 *.workers.dev 不啟用 caches.default 外，Cloudinary 上游亦回傳優先權更高的 cdn-cache-control: no-store 與 Vary: Save-Data；對 404 寫入 max-age=31536000, immutable 實證造成真實 Chrome 磁碟快取中毒 3 天；Vercel 預覽正則若誤寫 travel-pwa-*.vercel.app 會同時 403 誤封真實部署網址 travel-<hash>-tyrantpipers-projects.vercel.app 並 200 放過外部 travel-pwa-evil.vercel.app。

- **GCP Secret 尾端換行損毀與雙網域遮蔽 .vercel.app 孤兒未鑑權路由陷阱 (FP-107)**: GCP Secret Manager v1 曾存入 26 碼殘缺且含尾端換行之密鑰導致 Cloud Run 頭貼替換與 GDPR 刪圖長期靜默 401；同時主網域 www.tabijiapp.com 經 Edge Shield 回 404 會長期遮蔽 travel-pwa-five.vercel.app 上仍存活的無認證孤兒 Next.js API Route (/api/sign-cloudinary、/api/parse-receipt)。凡資安與路由稽核必須四網域穿透實測並於刪除舊路由後驗證 .vercel.app 實測回 404。

- **雙層缺陷遮蔽效應與雙網域 Edge Shield 暴露假象陷阱 (FP-099)**: 主網域邊緣閘道（Edge Shield）轉發錯誤或覆寫路徑（例如 www 回傳 404 或 401）常完全掩蓋下層應用漏洞：包含原生網域 (.vercel.app) /api/cloudinary-test 回傳 200 暴露資訊、或外部圖資未接備援之單點故障，及內部 Cloudflare Service Binding Worker 未明確設置 workers_dev: false / preview_urls: false 留下的 BOLA 公網後門。安全驗證必須穿透所有對外網域（含 .vercel.app 與 *.workers.dev）逐層實測，且 Edge Geocode Cache v2 須隔離 locale/座標並繞過帶 AI Key 請求。

- **Supabase 舊制 JWT 前 110 碼相同誤貼與公開公式派生總管密鑰陷阱 (FP-094)**: Supabase Legacy anon (208 chars) 與 service_role (219 chars) 前 110 個字元完全相同，人工複製極易將 service_role 誤貼入 Vercel NEXT_PUBLIC_SUPABASE_ANON_KEY 並經 Next.js 前端 JS bundle 公開暴露；若 Cloud Run 同時未設獨立 SESSION_SECRET_KEY / VAULT_MASTER_KEY / RECOVERY_PEPPER 與 ENV=production，公開倉庫內的預設字串與派生公式會使外洩的 SUPABASE_KEY 連環推算出 JWT 印章與保險庫密鑰。生產環境必須強制獨立注入三把隨機母鑰並採用 sb_publishable_/sb_secret_ 格式。

- **Vitest RTL API Stub 驗證後接同步 getByText 導致 CI 競態失敗陷阱 (FP-068)**: 非同步元件在 useEffect 觸發 API 期間常先切換 loading/isThinking 狀態再 await 回應；若測試僅以 waitFor(() => expect(api).toHaveBeenCalled()) 等待送出請求後即呼叫同步 screen.getByText(...)，在本地高速環境恰好於 state commit 後執行而假性通過，在負載較重之 GitHub CI Runner 上則因仍停留在 Calculating... 狀態觸發 TestingLibraryElementError。驗證非同步回傳渲染的 DOM 節點必須改用 await screen.findBy* 或將 DOM 斷言置於 waitFor() 內。

- **未盤點線上五端拓撲即執行全面靜態加固造成過度工程回滾**: 未先查證 Vercel 線上 Commit、Cloud Run 路由與環境變數、Cloudflare Worker WAF 規則（如 Python urllib UA 觸發 1010）及 Supabase 即時 schema_migrations / pg_net 日誌前，依靜態假設發起多輪全面修改會產生脫離真實部署環境的 70+ 過度工程檔案並被迫全數還原。另使用 Supabase CLI db push 前須確認 8 碼檔名與線上 14 碼版本號對齊。

- **以 git diff HEAD === '' 當凍結不變量會阻斷合法安全修補並卡死 CI 閘門**: 凍結核心（Frozen Core）應撰寫為行為契約測試（驗證離線/資安不變量），而非在單元測試中硬性斷言 git diff HEAD -- file === ''。後者會導致任何合法的上游依賴修補或預編譯直接判定為測試失敗，並造成提交循環死鎖。

- **Ingress WAF Inability to Defend Egress SSRF Architectural Trap**: Relying on Cloudflare Edge Shield (tabijiapp-edge-shield) or reverse proxy WAFs to mitigate SSRF is architecturally impossible because ingress proxies only inspect inbound requests from browsers to servers, whereas SSRF originates as outbound (egress) HTTP requests from backend containers to internal/external networks. Egress protection must be enforced inside the application runtime.

- **FQDN Trailing Dot & Integer IP Bypass**: String-based hostname matching against BLOCKED_HOSTNAMES is bypassed by trailing-dot FQDNs (http://localhost./) and decimal integer IPs (http://2130706433/). url_safety must strip trailing dots via hostname.lower().rstrip('.') and parse clean_host.isdigit() via ipaddress.ip_address(int(clean_host)) before evaluation.

- **Subdomain Spoofing in Unanchored Domain Regex Whitelist**: Writing regex like '^https?://(maps\.app\.goo\.gl|...)' allows attackers to construct 'maps.app.goo.gl.attacker.com' and bypass SSRF domain whitelisting. Always append '(?:/|\?|$)'.

- **Pytest-mock Context Manager Double-Exit Warning Trap**: Wrapping mocker.patch() in a 'with' block triggers PytestMockWarning due to redundant context exit calls. Manage test branching via return_value mutation instead of context managers.

- **Gate Sequence Inversion Trap in Multi-Stage Agent Pipelines**: Placing human approval gates before automated adversarial patch refinement leads to post-approval specification drift where unapproved automated changes reach developers. Automated contract and security verification must strictly precede the human approval gate.

- **Large File Prompt Token Exhaustion in Sentinel Validator Subagent**: Passing entire 60k character source files to agy.exe subagent in batch runner runs exhausts the default output token limit on chain-of-thought thinking tokens (e.g. 586 thinking tokens / 622 total tokens), leaving insufficient tokens for JSON emission. Always constrain target inspection with start_line and end_line targeted code snippets.

- **agy.exe CLI Flag Precedence with -p Option under Windows PowerShell**: When invoking agy.exe CLI via subprocess under Windows PowerShell, placing -p before other flags (e.g., agy.exe -p <prompt> --sandbox) causes agy.exe to interpret '--sandbox' as the prompt string itself. Always format prompt as -p=<cli_prompt> and place flags (--sandbox, --disable-slash-commands, --output-format json) upfront.

- **Windows Python newline='\r\n' Double Carriage Return (\r\r\n) Binary Classification Trap (FP-36)**: Passing newline='\r\n' to open() while writing '\r\n' translates '\n' into '\r\n', producing '\r\r\n' (lone CR). Git classifies files containing lone CR as w/-text (binary), disabling core.autocrlf and causing git diff to flag the entire file as deleted. Always normalize CRLF via raw bytes: raw.replace(b'\r\r\n', b'\r\n').replace(b'\r\n', b'\n').replace(b'\n', b'\r\n').

- **Windows PowerShell Subprocess / CreateProcess CLI Character Overflow Trap (WinError 206)**: 在 Windows 平台使用 `asyncio.create_subprocess_exec` 傳遞未切片大型原始檔（60,000+ 字元）至 `agy.exe` `-p={prompt}` 參數會超出 32,767 字元系統命令列緩衝上限，觸發 `[WinError 206]` 造成子代理人崩潰；候選目標必帶 `start_line`/`end_line` 精確切片或 `<= 6000` 字元截斷。

- **Blind 400 Rejection Inducing Authentication Deadlock Trap**: Strictly rejecting legacy identifiers after account upgrade prevents legitimate legacy devices from receiving sessions or accessing the vault.

- **Stale Token Silent 401 Lockout Trap**: Failing to dispatch upgrade events on 401 upgraded responses leaves clients hung without self-healing pathways.

- **PostgREST Blanket Table Grant Exposure Trap**: Adding columns to tables with pre-existing blanket anon grants silently exposes sensitive fields to public PostgREST endpoints.

- **JWT Signing Key and Storage DEK Coupling Trap**: Deriving data encryption keys directly from JWT signing secrets invalidates all encrypted database records upon secret rotation.

- **Landing Page Form Regex Desynchronization Trap**: Updating backend credential formats without updating frontend landing page form validation regex blocks users at the submission gate. Always synchronize credential formats across the entire chain.

- **CI Test Dependency Omission Trap**: Assuming dependencies are available in CI because they exist in local dev causes CI collection aborts. Always declare test dependencies in `backend/requirements.txt` and guard optional imports.

- **Stale Test Database Flag Masking Temporal Guard Regressions**: Historical test records with pre-set boolean flags bypass temporal guard verification in production previews. Always verify and reset state before E2E telemetry.

- **Windows Console CP950 Output Encoding Trap**: Python CLI scripts on Windows PowerShell fail with UnicodeEncodeError when emitting UTF-8 emojis. Always reconfigure sys.stdout and sys.stderr with encoding='utf-8'.

- **FP-062 (CI 靜態正則缺 re.DOTALL 與角色排列硬編碼誤報陷阱)**: CI 靜態掃描測試使用 .* 且寫死 TO (authenticated|service_role)，導致合法的多行 SQL 與 TO anon, authenticated; 被判為未授權，CI 假陽性阻斷。修復準則：靜態代碼分析器正則必須使用 [\s\S]*? 穿透跨行換行符，並以 [^;]* 支援逗號分隔的任意角色排列順序。

- **FP-050 (Sentinel 假說被安全過濾器攔截)**: 候選假說使用了攻擊性字眼導致雲端 API 攔截報 INCONCLUSIVE。規範一律使用中性品質工程措辭。
- **FP-027 (專案根目錄衛生硬防線)**: runner.py 強制攔截裸檔名輸出至根目錄；白名單外違規檔案立即觸發 sys.exit(1)。
