# 2026 零成本合規搜尋 API 池與 GAS RSS 實證調研

> **調研日期**：`2026-12-07`（對抗複核來源：`HEAD 034151e`、Cloudflare Observability / Cloud Run Logging 48h 快照與官方 API 文件交叉比對）
> **合規聲明**：基於安全邊界與服務條款，**嚴禁**任何 CAPTCHA 繞過、破解或反爬偽裝（且歷史 `FP-135` 已實證雲端機房 ASN 封鎖無法靠調整逾時或參數解決）。本文僅評估合法、官方授權、免綁卡或明確預付硬停之搜尋介面。

---

## 1. 核心結論

1. **真實流量遠低於表面請求數**：線上 24h 觀測到 `51` 次搜尋（`40` 次 `ddgStatus=202` 空搜 = **`78.4%`**），但 `main.py#L2243-L2326` 在空回時會於 `search_deadline=8.0s` 內觸發**最多 3 連搜**（`search_query ➔ local_q ➔ global_q`），加上 48h 僅 `29` 筆串流（`18/29` `citations_final=0`）與 `agents.py#L665` 深度研究降級呼叫，扣除重試後保守估計真實用量僅 **`~15–30 搜/天（≈ 450–900 搜/月）`**。
2. **官方免卡月重置 API 池足以覆蓋 2×–18× 用量**：串接 **Tavily（1,000/月）+ Firecrawl v2（500/月）〔+ 選配 Exa / Linkup / LangSearch〕** 並補上 **Workers KV 或獨立 D1** 快取，可達 **`1,500–8,250 搜/月`**、**`$0`、免綁卡、零 CAPTCHA**，並將 `pre_stream_ms` 由 `6.5–10.7s` 壓回 `1.2–2.5s`。
3. **GAS 禁止作為同步即時搜尋／RSS 代理**：受限於不可改 UA、冷啟動 `2–6s` + 強制 `302`、跨腳本共用 `30` 併發、Java 24 `XmlService.parse()` `100,000` 字元硬上限（`JAXP00010003`）與無自訂 Header／狀態碼，**絕不適合**同步聊天路徑；僅可考慮用於**離線背景定時排程**預抓固定城市公告（仍優先訂閱觀光局／鐵道官方 RSS）。

---

## 2. 現行程式碼雷區（填 Key 前必先修補）

| # | 位置 | 實碼問題 | 修正要求 |
| :---: | :--- | :--- | :--- |
| **1** | [worker.js:507-525](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L507-L525) | 仍打 Firecrawl **`/v1/search`** 並讀扁平 `data?.data` | **`v1` 於 `2026-12-10 15:00 UTC` 關停回 HTTP `410`**；必升 **`/v2/search`** 改讀 **`data?.data?.web`**（不帶 `scrapeOptions`，維持純 SERP `2 credits / ≤10 筆`） |
| **2** | [worker.js:470-487](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L470-L487) | Tavily 將 `api_key` 置於 JSON body（官方已淘汰），且 `!resp.ok`（401/402/429）完全靜默 | 改送 **`Authorization: Bearer ${key}`**、`search_depth: "fast"`（`1 credit`），補 `console.warn` 與 `tavilyStatus` 寫入 `diag` |
| **3** | [worker.js:786-879](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L786-L879) | 最壞串聯 `Tavily(2.8s)+Firecrawl(2.8s)+DDG\|\|RSS(2.8s)+Wiki(1.2s) = 9.6s`，遠超 Cloud Run **`4.5s`**（[web_search_engine.py:210](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L210)） | 引入**總時間預算倒數守衛**與 **`402/429` 供應商冷卻跳過** |
| **4** | [worker.js:553-569](file:///d:/Project/tabiji/travel-pwa/cloudflare/search-proxy/worker.js#L553-L569)、[destination_taxonomy.py:674-706](file:///d:/Project/tabiji/travel-pwa/backend/services/destination_taxonomy.py#L674-L706) | `global_query` 無條件附加 `reddit recommendations`，Worker 原樣送 Google News RSS 隱式 `AND` 必回 0 筆，且缺 `rssStatus`/`rssRawCount` 觀測 | 送 RSS 前剝除 `ptt`/`dcard`/`食べログ`/`맛집`/`pantip`/`reddit` 論壇尾詞，補觀測日誌、`Accept-Language`、`resp.url` 主機鎖與 `512 KB` 截斷 |
| **5** | [web_search_engine.py:123, 208, 220, 400](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L208) | 硬編碼 `workers.dev` fallback、未傳 `region`（`worker.js:778-780` 亦未讀）、迴圈內序列 `await is_safe_url_async`、快取鍵僅 `.lower()` 未摺疊空白標點 | 雙端同步 `region` 白名單、改用 `asyncio.gather` + `host_safe_cache`、正規化快取鍵；並升級 `wrangler.jsonc` `compatibility_date`（現為 `"2024-09-23"`） |

---

## 3. 2026 官方合規搜尋 API 額度矩陣（經對抗複核校正）

| 供應商 | 免費額度（折算搜/月） | 重置週期 | 綁卡？ | 超額行為 | 速率限制 | 商業／備註 |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| **Tavily** | **1,000 credits/月**（`ultra-fast`/`fast`/`basic` 皆 `1 credit` = **1,000 搜/月**） | 每月 1 日 | **免卡** | 硬停 (`$0`) | 100 RPM* | 必改 `Authorization: Bearer` |
| **Firecrawl v2** | **1,000 credits/月**（純 SERP `2 credits / ≤10 筆` = **500 搜/月**） | 每月重置 | **免卡** | 硬停 **`402`** | ~10 RPM / 2 併發* | **`v1` `2026-12-10 15:00 UTC` 關停回 `410`** |
| **Exa.ai (Starter)** | **`$10/月`**（+ 首月 `$10` onboarding）：基礎 Lite `$4/1k`（2,500）／Auto `$7/1k`（1,428）；**保守含單一 `highlights`（`$1/1k 頁`，`limit=3`）**：Lite **1,428**／Auto **1,000 搜/月** | 每月 1 日（不結轉） | **免卡** | 硬停 (`$0`) | 10 QPS | **禁同開 `text` + `highlights`**（雙倍頁費）；上線前實測帳單確認摘要是否內含 |
| **Linkup** (`linkup.so`) | **`$20/月`**（`searchResults` `$0.005/次` = **4,000 搜/月**） | 每月補回 `$20` | **免卡**（需自有網域信箱） | 無卡不扣款 | 待查* | 專案已用 `contact@tabijiapp.com`，待實測收信驗證 |
| **LangSearch** | 每日免費 Token 池（TPD） | 每日 00:00 UTC | **免卡** | `429` 限流 | 5 RPS + TPM | 無 SLA，適合作最後免費墊底 |
| **SerpApi (Free)** | **250 搜/月** | 每月重置 | **免卡** | 硬停 (`$0`) | **50 搜/小時** | ⚠️ 第三方 SERP 抓取商；Legal Shield 僅限 `$150/月+` 付費方案，僅列末位選配 |
| *Brave Search* | `$5/月`（**1,000 搜/月** @ `$5/1k`） | 每月重置 | ❌ 強制綁卡 | **預付制硬停**（未開 auto-reload 不扣款） | 50 QPS* | 門檻為綁卡驗證，非預設後付扣款 |
| *Google Places (New)* | Pro `5,000/月` 僅名址座標；**含 `opening_hours` 升為 Enterprise SKU = 僅 `1,000/月`** | 每月 1 日 | ❌ 強制綁卡 | ⚠️ 超額自動扣（`~$32–35+/1k`） | GCP 配額 | 不建議單獨當一般搜尋主力 |
| *淘汰項* | Serper.dev*（2,500 一次性不重置）、Jina Search `s.jina.ai`（一次性 + CC-BY-NC 非商業）、Google CSE（**`2027-01-01` 關停**）、自架 SearXNG（同撞機房 ASN CAPTCHA） | — | — | — | — | 直接排除（註：`r.jina.ai` 閱讀器不受影響） |

> 註：標 `*` 欄位沿用前次摘要、該輪未二次獨立查核官方全文。

### 為什麼不能用 BYOK Gemini 原生 `GoogleSearch()` 當主力？
- **Free Tier BYOK 必吃 HTTP `429`**：Gemini 3+ 原生 Grounding 不開放 Free Tier API（`AD-263` / `FP-136` 已實證）。
- **Paid Tier 規則**：共享 **5,000 次/月**（預設 `1,500 RPD`），超額 `$14/1,000`，且 Gemini 3+ 按**模型內部個別 search query（per-query）**計費（單題多搜扣多次）。
- **7 處後端阻斷 + ToS**：`model_manager.py#L1589-L1591`、`#L1596-L1601`、`main.py#L2553`（`explicit_grounding=False`）、`#L2560-L2573`、`#L2576-L2581`、`#L2629/#L2872-L2890`、`#L2894-L2898`；且 Google ToS 強制前端原樣渲染 `searchEntryPoint.renderedContent`（前端目前 0 實作）。

### 對抗複核 9 項關鍵勘誤摘要
1. Google Places 查 `opening_hours` 屬 **Enterprise SKU（`1,000/月`）**，非 Pro `5,000/月`。
2. Exa 摘要 `page contents` 若另計 `$1/1k 頁`，總池保守下限下修為 **`2,750/月`**（無 Linkup，含 SerpApi）或 **`2,500/月`**（純第一方 Tavily+Firecrawl+Exa Auto）；含 Linkup 達 **`6,500–8,250/月`**。
3. Brave 採 **Prepaid 預付餘額制**，不開 `auto-reload` 即為 `$0` 硬停。
4. SerpApi 明確限 **`50 req/hr`**，且 U.S. Legal Shield 僅限 `$150/月+`。
5. Gemini Grounding 補齊 **7 處阻斷**、per-query 計費、`gemini-3-flash-preview` 與 `gemini-3.1-flash-lite`（Paid 支援，本地關閉）。
6. 補齊 4 項已撰寫但遺漏模組：`search-cache.ts` 只寫不讀、`fetch_google_news_rss`（`ENABLE_DEEP_RESEARCH_DIRECT_RSS="0"`）、`fetch_instagram_embed`/`fetch_opengraph_metadata` + `query_world_time`（後續更進一步確認 `executed_world_time` 為死寫入）、非串流 `/api/chat`。
7. 真實流量修正為 **`~15–30 搜/天（450–900/月）`**（考量 2/3 連搜與 `agents.py#L665` 落差）。
8. D1 快取應**新建獨立 DB（`tabidachi-search-cache`）**，不與 `tabidachi-poi-db` 之 `user_poi_pool` 耦合（Free Tier 最多 10 DB / 5GB；自 `2026-09-01` 起超每日 500 萬掃描列／10 萬寫直接報錯，故必加 PK/INDEX 與 `try/catch` Fail-Open）。
9. 修正 GAS 實作行號（`geocode_service.py#L594-L649`、`link_resolver.py#L103-L168`）並補記 `web_search_engine.py#L123/L220/L400`。

---

## 4. 四項現成零成本浪費清冊

1. **缺邊緣快取**：`*.workers.dev` 上 `caches.default` 為 no-op 且 `worker.js#L460` 回 `no-store`，Cloud Run `--min-instances 0` 縮零即清空 6h 記憶體 LRU；補 **Workers KV**（100K 讀 / 1K 寫/日，內建 `expirationTtl`）或**獨立 D1** 可再省 ~20–30% 額度。
2. **重複中文維基查詢**：Worker 已執行多語系維基搜尋，[web_search_engine.py:444-450](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L444-L450) 又硬打 `zh.wikipedia.org`（最多白等 `2.8s`）。
3. **丟棄已抓取 OSM `opening_hours`**：[poi_service.py:2181-2188](file:///d:/Project/tabiji/travel-pwa/backend/services/poi_service.py#L2181-L2188) 串流路徑丟棄 `L417` 已抓回之 `opening_hours`/`website`/`address`/`phone`。
4. **死碼／未短路**：[search-cache.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/search-cache.ts) 於 [chat-widget.tsx:24, 1247](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx#L1247) **只寫不讀**；[main.py:2003, 2144-2161](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L2144-L2161) `executed_world_time` 寫後永不讀取且未設 `skip_web_search`。

---

## 5. GAS `UrlFetchApp` / RSS 六維度實證結論

> 為何 `geocode_with_gas` 可行而網頁／RSS 搜尋不行？因為 `geocode_service.py#L594-L649` 呼叫的是 Google 官方內建 **`Maps.newGeocoder()`**（免費 `1,000 次/日`、專屬 `10s` 超時），且 `Maps` 僅提供 Geocoder／Direction／Static Map／Elevation，無 Web Search 與 Places 營業時間。

| 維度 | 同步即時代理 | 實證證據 |
| :--- | :---: | :--- |
| **1. 召回與連結** | ❌ | Google News RSS 僅有新聞標題／媒體／日期（無營業時間／票價），且 **2024/07 起 `<link>` 加密為不透明 `CBMi...` token** |
| **2. IP 與 UA** | ⚠️ | `UrlFetchApp` 強制送出不可修改之 `Google-Apps-Script; beanserver; +https://script.google.com; id: SCRIPT_ID`；雖為 `ASN 15169` 仍有 `429`/`503`/`consent.google.com` 風險（註：未在線上部署實測當下 HTTP 狀態碼） |
| **3. 延遲預算** | ❌ | 冷啟動 **`2–6s+`** ＋強制 **`302`** 兩段跳轉（`script.google.com ➔ script.googleusercontent.com`），打穿現有 `600ms–2.8s` RSS 預算 |
| **4. 併發搶佔** | ❌ | 雖 `UrlFetchApp` 有 `20,000 次/日`，但每帳號**跨所有腳本共用 `30` 同時執行槽**，會餓死 `geocode_with_gas` 與短鏈救援 |
| **5. XML 硬上限** | ❌ | Java 24+ 觸發 **`JAXP00010003`（Google Issue `#397385673`）**：`XmlService.parse()` 硬鎖 **`100,000` 字元**，120–250KB RSS 必拋錯 |
| **6. 安全與協定** | ❌ | 無法讀自訂 Header（`x-tabidachi-key` 失效）、無法吐自訂 HTTP 狀態碼（一律 `200`）、`doPost` 遇 `302` 下一跳必轉 `GET` 否則 `405`；若實測背景排程須用**時間觸發器或已部署 Web App**（避開編輯器手動執行之雙來源 IP 誤差） |

---

## 6. 落地選項比較

- **Option A（最快止血，`$0` 免卡）**：修 Tavily Bearer + 升 Firecrawl `/v2/search` + KV／獨立 D1 快取 ➔ **`1,500 搜/月`**（含快取 ~`1,900–2,100`，約現用量 `2.1×–4.5×`），預估 `pre_stream_ms` `1.5–2.5s`。
- **Option B（長期 `$0` 終局，最推薦）**：Option A + Exa（+ 選配 Linkup / LangSearch）+ 402/429 冷卻 + 總預算守衛 + 清理重複維基與保留 OSM `opening_hours` ➔ **無 Linkup `2,500–4,250 搜/月`／含 Linkup `6,500–8,250 搜/月`**（`3×–18×`），預估 `pre_stream_ms` `1.2–2.2s`。
