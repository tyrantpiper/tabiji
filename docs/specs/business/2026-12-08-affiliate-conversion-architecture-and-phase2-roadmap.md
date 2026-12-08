# Tabiji 聯盟分潤轉換架構、實測對照庫與 Phase 2 演進藍圖

> **建立日期**: `2026-12-08`  
> **狀態**: Phase 0 + Phase 1 已實作並通過全棧門禁；Phase 2 待真實流量基線（2–4 週）後評估啟動  
> **安全聲明**: 本文件僅記錄公開參數規範與實測行為，絕不含任何私密 API Token 或機密憑證。

---

## 1. 業界定位與商業策略定性

1. **產品定位現實（Table Stakes vs Moat）**：
   - 行程內情境直埋訂購連結在旅遊科技業屬於標準及格線（去趣 ChicTrip、Funliday、Wanderlog、Mindtrip 早已跑通），本身不構成技術護城河；Tabiji 的真正差異化仍是離線優先 PWA、WebGL 空間地圖與高韌性工程底盤。
   - 商業定位：**零獲客成本、無橫幅廣告、完成即收合的副變現引擎**。
2. **GitHub 生態實況（經 GitHub API 真實星數核驗）**：
   - 高星開源旅遊規劃器（`liketrek/TREK` ★16,072、`seanmorley15/AdventureLog` ★3,927）皆含 **0 行**聯盟分潤碼；高星連結歸因基礎設施以 **`dubinc/dub`（★25,250）** 為典範；市面上開源旅遊分潤專案多為 0–1 星且含嚴重錯碼（實測開源專案將釜山誤填為 `city=759` 竟開啟加拿大蒙特婁）。
3. **開源商業模式取捨（推薦路線 C：Open Startup ＋ 獨立純 TS SDK）**：
   - 否決全專案 MIT 裸開源（防 5 分鐘換 Marker ID 複製與暴露 AI 限流細節）。
   - 採用 **Open Startup 透明敘事**（公開無廣告、不賣定位、透過聯盟分潤維持營運以觸發支持者心理），並將 [affiliate-destinations.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/affiliate-destinations.ts) 與 [affiliate-config.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/affiliate-config.ts) 維持零 Next.js 依賴、零硬編碼憑證之純 TypeScript 模組，未來可隨時抽離為獨立開源 npm 套件填補 GitHub 空白並吸引社群維護長尾 `cityId`。
4. **入口架構裁決（否決獨立子網域、White Label 與搜尋框 iframe）**：
   - 獨立子網域與 Travelpayouts White Label 會因同源隔離切斷 PWA Service Worker 與 IndexedDB（吃不到行程日期、地點與人數）並增加重搜摩擦；Trip.com 搜尋框 iframe 無法共享暗黑模式與離線降級且多一層點擊摩擦；Travelpayouts Drive 部落格腳本不適用 SPA/PWA 且已自 [layout.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/layout.tsx) 拔除。

---

## 2. Travelpayouts (`724189`) 與 Trip.com 直簽實測總表

### 2.1 渠道分工
- **Trip.com 直簽（高客單主力，速衝 \$200 提領門檻）**：飯店（5%–7%）、機票（0.5%–1%）、景點門票與 eSIM 對照（2%–3.5%）；全部帶 `trip_sub1` 分版位歸因；中文走 `tw.trip.com`、英文走 `www.trip.com`（因 `tw.` 子網域無視 `locale=en-US`）；歐洲鐵路為 `/trains/europe/`（`/trains/eu/` 為 404）；eSIM 為 `/things-to-do/list?keyword={國家}+eSIM`（`/sim-cards/list` 為 404）。
- **Travelpayouts（速衝 \$50 門檻）**：主攻 Klook (`p=4110`, `campaign_id=137`)、KKday (`p=9074`)、Airalo (`p=8310`, `campaign_id=541`)、Aviasales (`p=4114`)、Kiwitaxi (`c1/647`)；歐美專屬平台（Tiqets `c89/2074`、Welcome Pickups `p=8919`、Radical Storage `p=5867`）僅於歐美行程顯示。
- **Travelpayouts 實網訂閱邊界（2026-12-07 實測）**：
  - **13 家有效（HTTP `302`）**：Aviasales (`4114`)、Klook (`4110`)、KKday (`9074`)、Airalo (`8310`)、Yesim (`5998`)、Saily (`8979`)、Radical Storage (`5867`)、Welcome Pickups (`8919`)、WeGoTrip (`4487`，惟目標 `/search/` 404 暫停用)、Kiwi (`c111/3791`)、AirHelp (`c120/3665`)、Tiqets (`c89/2074`)、Kiwitaxi (`c1/647`)。
  - **5 家未訂閱（HTTP `400 marker is not subscribed to campaign`）**：12Go (`c44/1764` 與 `p=4456`，改以 `NEXT_PUBLIC_TP_12GO_ENABLED` Feature Flag 預設隱藏)、Trip.com (`c121/3778`)、Booking (`c84/3650`)、Agoda (`c104/2854`)、EKTA (`p=4552`)。
- **歸因語法鐵律**：
  - `tp.media/r` 會靜默丟棄獨立 `&sub_id=`，必須使用點號語法 **`marker=724189.{sub_id}`**（可同時附 `&sub_id=` 兼顧相容）。
  - `trs` 僅接受實測回 `302` 之純數字專案 ID（無效 `trs` 會觸發全站 `400 traffic_source is not valid`），未確認前維持留空。

### 2.2 Chrome 真機驗證 Trip.com 25 城 `cityId` 矩陣
| 區域 | 已驗證城市 (`cityId` / 實測住宿數) | 關鍵踩坑 |
| :--- | :--- | :--- |
| **日本 (7)** | 東京 `228` (7,173)、大阪 `219` (4,303)、京都 `734` (2,753)、沖繩/那霸 `92573` (452)、札幌 `641` (1,106)、福岡 `248` (1,001)、名古屋 `360` (505) | 沖繩縣 `11059` 為省級 ID 渲染 **0 筆住宿**，必映那霸 `92573` |
| **韓國 (3)** | 首爾 `274` (2,278)、釜山 `253`、濟州 `737` | 避開開源錯碼 `759`（實為蒙特婁） |
| **東南亞/港澳 (6)** | 曼谷 `359` (4,832)、清邁 `623` (2,657)、新加坡 `73` (586)、香港 `58` (855)、峴港 `1356` (3,385)、河內 `286` (5,268) | — |
| **歐洲 (7)** | 巴黎 `192` (6,592)、倫敦 `338` (5,910)、羅馬 `343` (7,162)、米蘭 `361` (3,760)、威尼斯 `688` (2,724)、佛羅倫斯 `687` (3,517)、蘇黎世 `434` (290) | — |
| **美洲 (2)** | 紐約 `633` (1,392)、洛杉磯 `347` (3,288) | — |

### 2.3 Airalo 25 國與 Yesim 15 國實測路徑
- **Airalo**：`/{iso2}` 實測 18/25 國 HTTP `404`、7/25 國導向錯語系首頁；25/25 `/{country-slug}-esim` 全數 `200 OK`（詳見 [affiliate-destinations.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/affiliate-destinations.ts)）。
- **Yesim**：僅對實測 `200` 之 15 國全名 slug 導向 `/country/{slug}/`（`korea`/`usa`/`uk` 為 404，缺表退首頁）。

---

## 3. 已落地之 6 大入口與版位歸因 (`AffiliatePlacement`)
1. `booking_tab`（訂購中心常駐 + 地理過濾 + `booking_disclosure`）
2. `price_pill`（可點擊最低機票價膠囊，直達 Aviasales 單班次 `link` + Trip.com 機票比價）
3. `chk_esim` / `chk_transit`（行前清單個人快選預設 `is_private=true`、一鍵整組加入、保留剩餘快捷推薦、打勾即消失）
4. `card_ticket`（景點詳情卡未填預約碼顯示完整列；已填預約碼保留極簡收合式「比價／加購」微入口給各自購票之旅伴；餐飲／飯店永不顯示）
5. `empty_flight` / `empty_hotel`（資訊頁空航班與空住宿原位 CTA，支援去回程與開口程機場）
6. `research_cta`（AI 深度研究卡，僅採詞界已知目的地）＋ `share_footer`（公開分享頁頁尾，SSR 安全離線隱藏）＋ `mcp_tool`（後端 MCP 工具）

---

## 4. Phase 2 演進藍圖（皆複用既有 `TP_API_TOKEN`，零額外費用）

> **前置條件**：先將 Phase 0 + Phase 1 上線收集 2–4 週真實點擊與成交基線，再依數據優先級逐項導入。

1. **自動化分版位成效報表（`POST /statistics/v1/execute_query`，限速 `30 req/min`）**：
   - 利用已實裝之 `sub_id`（`chk_esim`, `card_ticket`, `price_pill`, `share_footer` 等）定期回撈 `clicks_count`、`actions`、`paid_profit_usd`，零資料庫產出每週版位 ROI 健檢報告，淘汰低效版位、加碼高轉化版位。
2. **熱門目的地品牌短鏈後端快取（`POST /links/v1/create`，限速 `100 req/min`、每批 10 條）**：
   - 對固定 25 國 Airalo eSIM 與熱門城市 Klook/KKday 預熱短鏈（`airalo.tp.st/...`）並自動偵測 `trs is not subscribed for brand` 防止未過審漏單。**注意**：官方明確不支援 `Kiwi.com`、`Ticketmaster`、`Priority Pass`、`Indrive` 4 家品牌，且不可於前端點擊當下即時呼叫。
3. **低價月曆價格鉤子（`GET /aviasales/v3/grouped_prices` & `/get_special_offers`）**：
   - 單次查詢可拉出未來一整個月參考低價（實測 `TPE→TYO` 回傳 38 天），可於空航班卡或訂購頁呈現「本月飛東京最低 NT\$3,504」高點擊率鉤子（註：屬 Aviasales 48 小時快取參考價，非即時航空訂位系統）。
4. **Airalo Data Files 真實流量商品卡 & Promo Codes 一鍵複製**：
   - 每日同步各國 eSIM 方案與原價至後端記憶體／D1 快取，並搭配 Travelpayouts Promo Codes 提供一鍵複製折扣碼。
5. **官方 API 能力紅線提醒**：
   - **Hotellook 飯店 API** 已於 `2025-10-20` 永久關停，不可用於查房價。
   - **即時 Flight Search API** 具 `≥ 50,000 MAU` 審核門檻，非現階段選項。
   - **12Go Asia** 若未來於 Travelpayouts 後台申請核准並確認 `c44` 或直連計佣有效，於 Vercel 啟用 `NEXT_PUBLIC_TP_12GO_ENABLED=true` 即可零改碼開啟。
