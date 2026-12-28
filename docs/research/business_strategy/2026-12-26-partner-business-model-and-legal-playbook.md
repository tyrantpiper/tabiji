# Tabiji Partner (`/pt/[slug]`) 商業模式、競品實證、台灣法規紅線與階段演進白皮書

> [!IMPORTANT]
> **2026-12-27 戰略修訂與政府補助增補**：本文保留 2026-12-26 原始調研史料與 14 天驗收 SQL；惟經 2026-12-27 二次商業壓力測試（CAFFÈCOIN 關站、財政部 2026 H1 高雄旅宿稅籍 NT\$124.7 億與四道免費牆、單店 8 處硬編碼耦合）與 6 大政府補助稽核，已正式決議**凍結單體咖啡 B2B 與預建 `hotel_map`**，改採 **Option A（`/pt/fumu` 14 天實證收網）＋ Option B（司機卡與點餐指讀卡反哺主站 C 端）**，並更新教育部 U-start 116 年（2027）一階為 **NT\$80 萬**與商號負責人禁入團改簽 MOU 紅線。最新決議請見 [2026-12-27-partner-pivot-and-gov-grant-addendum.md](file:///d:/Project/tabiji/travel-pwa/docs/research/business_strategy/2026-12-27-partner-pivot-and-gov-grant-addendum.md) 與 [in-trip-taxi-and-dining-card-spec.md](file:///d:/Project/tabiji/travel-pwa/docs/specs/ui/in-trip-taxi-and-dining-card-spec.md)。

> **歸檔日期**: 2026-12-26  
> **首發實驗標的**: Tabiji 旅路 × 浮暮咖啡（`/pt/fumu`，高雄市三民區復興一路 205 巷 18 號）  
> **核心原則**: 所有競品、開源專案、政府旅宿統計、台灣法規與地理測距皆經 2026-12-25 實時查核與 API 實測；絕不以未驗證假設盲寫 B2B 多租戶後台。

---

## 1. 直球商業定調：為何「單體獨立咖啡店月費 SaaS」是焦油坑？

### 1.1 全球競品與台灣前輩全景矩陣（2026-12-25 核實）

| 賽道 | 代表競品 | 商業與變現模式 | 對 Tabiji 的結構性啟示 |
| :--- | :--- | :--- | :--- |
| **B2B 商圈／活動地圖 SaaS** | **Proxi** (`proxi.co`) | 商圈協會、DMO、咖啡節 **Coffee Passport 數位集章**、名單收集與分析；月費約 **\$32–\$49+/月** | 歐美已成熟驗證高客單來自**商圈／活動方**而非單體小店 |
| **AI 策展地圖建置器** | **PamPam** (`pampam.city`) | 貼上清單由 AI 生成互動地圖並嵌入網站；月費 **\$12–\$29+/月** | 單純「做漂亮地圖放 Linktree」已屬紅海工具 |
| **社群收藏＋B 端再行銷** | **Mapstr** (`mapstr.com`) | 400 萬用戶個人愛店地圖；B 端靠 **Mapstr Business** 向已收藏高意圖客群推播 | 單靠做地圖難收固定月費，價值在於高意圖再行銷閉環 |
| **Gen Z 氛圍跑咖地圖** | **Corner** (`corner.inc`) | 免費無廣告口碑地圖，以 vibe 標籤找獨立咖啡與選物店 | 證明 C 端年輕跑咖族對付費地圖意願極低 |
| **專業協作地圖** | **Felt** (`felt.com`) | 地圖界 Figma（GeoJSON/CSV＋視覺），團隊高單價訂閱 | 微型商家負擔不起 |
| **台灣免費公共財前輩** | **Cafe Nomad** (`cafenomad.tw`) | 群眾外包工作咖啡廳（Wi-Fi／插座／安靜度），開源 `howtomakeaturn/cafenomad.tw` | 台灣消費者已習慣免費查店，純地圖工具極難設 C 端付費牆 |
| **台灣獨立咖啡商業前輩** | **CAFFÈCOIN**（券券團隊） | 串聯全台 **1,000+ 獨立咖啡廳**、銀行信託預付寄杯、App Clip/NFC 導客 | 千店規模仍苦戰超商破萬據點、單店薄利與核銷摩擦 |
| **免費平台巨頭** | **Google Maps AI 清單**<br>**Instagram Map**<br>**Apple Maps Guides** | 零安裝、全免費、直接承接搜尋與打卡探索流量 | 任何只賣「找單一間店＋導航」的獨立工具都會被免費巨頭吞噬 |

### 1.2 單體獨立咖啡店 B2B 焦油坑（Tarpit）兩大病因
1. **固定月費痛感極強**：老闆會直接把每月 NT\$500 換算成「得多賣幾杯手沖」，當月拿不出可歸因的新客轉換，次月必退訂。
2. **「漂亮地圖」不是剛需**：小店真正的痛點是 **① 平日離峰空桌（房租冷氣照燒）**、**② 欠缺高含金量新客（不想吸引只貪便宜的團購客）**，且忙站吧台不會主動維護後台資料（資料腐化極快）。

### 1.3 Tabiji 的三個不對稱優勢
1. **從「點」變成「線與情境」**：Google Maps 是冰冷圖釘；Tabiji 提供去雜訊、可一鍵收錄進離線行程的**深夜散步動線**（熱河一街晚餐 ➔ 205 巷轉角指引 ➔ 浮暮咖啡 ➔ 車站返程）。
2. **從「搶熟客」變成「送增量外地／外國旅人」**：Tabiji 本體是旅遊行程 App，導進的是正在規劃高雄行程的高意圖旅人（含港日韓歐美四語客群），屬 100% 增量新客而非稀釋熟客毛利。
3. **跨店零成本互導**：方圓 800m 內的風格旅宿、深夜晚餐、獨立咖啡與選物店互不搶客但客流高度重疊。

---

## 2. 高雄旅宿與國際旅客市場實證（2025–2026 官方統計）

針對「國旅蕭條，切旅宿是否可行？」之核查結論為 **「結構性兩極化，而高雄為全台逆勢冠軍」**：
- **全台真相**：2025 全台合法旅宿人次（8,209 萬）已超越疫前；2026 前 9 月平均住用率連 3 年回升至 **54%**（國旅 74%、外國客 26%）；衰退集中在平假日落差大、無特色的平價商旅。
- **高雄紅利**：
  - 2025 高雄旅宿總營收破 **NT\$181 億元創歷史新高**（年增 **+10.2%**，六都第一）。
  - 外國客住宿年增 **+14.61%**，2026 前 9 月再攀至 **+17.49%**（六都第一）。
  - 全年 **109+ 場演唱會**吸引 163 萬人次，**超過 70% 跨區留宿**，22:00 散場後的深夜吃喝與暗巷尋店需求極強。
- **Phase 2 產品定位（`hotel_map`）**：不是只押外國客，而是 **「演唱會／週末留宿國內客（70%+）＋ 港日韓外國自由行客」雙吃**；兩群人共用同一個剛需——晚上在暗巷找店不迷路＋四語菜單／計程車司機卡不怕踩雷。

---

## 3. 台灣法規、稅務與品牌紅線（強制合規清單）

> [!CAUTION]
> 以下為本商業模式之硬紅線，任何未來商業化活動上線前必須逐條檢核。

### 3.1 《商品（服務）禮券定型化契約應記載及不得記載事項》
- **🔴 絕對紅線（禁止未備信託即推出）**：若由 Tabiji 向消費者**收費預售**多店折價券／付費跑咖護照（例如收 NT\$199 換 5 家店折扣），依法認定為「禮券」，必須提供 **至少 1 年銀行／金融機構履約保證** 且 **嚴禁記載使用期限**。違規依《消費者保護法》§56-1 處 **NT\$30,000～300,000** 罰鍰，屆期不改得按次處 **NT\$50,000～500,000**。
- **🟢 100% 合法安全區**：
  1. **NT\$0 免費領取之無償折價券／優惠出示卡**（離峰 CPA 玩法）：非有償購買之禮券，免銀行履約保證，且可合法設定冷門時段／期限／每人限用次數。
  2. **NT\$0 免費數位跑咖集章護照**：純無償集點活動，由店家贊助贈品或折扣，完全免觸發禮券法規。

### 3.2 財政部網路交易稅籍登記起徵點（2025–2026 現行標準）
- 個人透過網路銷售**勞務**（如軟體授權、導客推廣服務費、B2B 頁面製作費）：月銷售額達 **NT\$50,000** 須辦理稅籍登記（**貨物**起徵點為月銷售額 **NT\$100,000**）。
- 階段 0（NT\$0 無償聯名）與早期小額試辦期未達起徵點前免額外設行號；一旦旅宿／商圈專案簽約月營收接近 NT\$50,000，應即刻辦理稅籍登記並開立合法憑證。

### 3.3 品牌與實體印刷 QR Code 生命週期規範
1. **校徽／授權紅線**：任何「大五藥學系」創意敘事（如紀念卡／社群貼文）僅能走**個人真實背景故事**，嚴禁使用高雄醫學大學正式校徽、校印或「官方授權」字樣。
2. **實體 QR Code 三態生命週期（永不 404）**：凡曾印製於店內立牌、杯套或民宿房卡之 `/pt/[slug]` 連結，活動結束後僅於 `registry.ts` 切換 `status` 狀態，**絕對禁止刪除路由回傳 404**：
   - `draft_demo`：`noindex`、不入 `sitemap.ts`，供提案展示。
   - `active`：開放搜尋收錄、`sitemap.ts` 露出、正式啟用優惠卡與方案 B 領取。
   - `ended`：保留地圖與店家基本資訊、撤下過期優惠並導流至 Tabiji 主站與其他合作頁面，保護已發出的實體印刷物體驗。

---

## 4. 八大巨頭低成本技術嫁接與實測打假紀錄

### 4.1 實測打假（避免文案與架構翻車）
1. **OSM Nominatim 台灣巷弄盲區**：查詢 `高雄市三民區復興一路205巷18號` 回傳 **0 筆**（僅 `復興一路205巷` 有座標 `22.6378855, 120.3081576`）➔ 鎖定後端白名單座標，並以 Google Maps 步行直連 `destination=22.6378855,120.3081576&travelmode=walking` 取代純文字地址搜尋。
2. **Mapillary 205 巷實測盲區**：50m 內 `SEARCH_LIMIT=1` 首圖（`id=1504801297754743`）實為 **48.4m 外建國二路 139 號建國電腦街**平面行車紀錄器，且在 iOS WKWebView 與 MapLibre 並存易觸發 `FP-001` 雙 WebGL Context Lost ➔ 改以實拍夜晚 205 巷口 3 步指引照（Cloudinary）為主。
3. **FOSSGIS OSRM `routed-foot` 步行實測打假**：
   - **台鐵民族站**：`787 m` / **`10.5 分鐘`**（最近之一，AI 草稿原本漏寫）
   - **高雄車站（R11 / 台鐵）**：`812 m` / **`10.9 分鐘`**（捷運首選）
   - **熱河一街美食街**：`788–970 m` / **`10.6–13.0 分鐘`**（晚餐續攤主軸）
   - **高醫大 / 十全一路**：`1,094–1,318 m` / **`14.7–17.8 分鐘`**
   - **後驛站（R12）**：`1,726 m` / **`23.1 分鐘`**（❌ AI 草稿主打站反而是最遠，已由自動化哨兵測試永久禁止出現於 `/pt/fumu`）

### 4.2 零月費技術堆疊選型
- **邊緣歸因**：Cloudflare **Workers Analytics Engine**（`tabiji_partner_events`，免費額度每日 100,000 筆寫入、10,000 次 SQL 查詢、保留 3 個月），`<1ms` CPU 零喚醒 Cloud Run、零 Supabase 寫入消耗。
- **靜態預渲染＋零預快取膨脹**：Next.js 16 SSG 頁面與 `opengraph-image.tsx` / `icon.tsx` 搭配純向量商標資料（0 寫入 `frontend/public/`，嚴守 `AD-312`）。
- **未來可選擴充（達標後再接）**：Google Plus Codes（`open-location-code`）補無門牌巷弄；Supabase PostGIS `ST_DWithin` 支撐百店規模距離排序；Cloudflare R2 + PMTiles 作高流量圖磚備援。

---

## 5. 數據門禁驅動之三階段商業藍圖

```mermaid
flowchart LR
    P0["Phase 0 (已上線 /pt/fumu)<br/>0 元 CAC 故事行銷 + 方案 B 拉新閉環<br/>四語外國客 + 邊緣零 PII 歸因"] --> Gate{"14 天實戰硬門禁<br/>UV > 500<br/>互動率 > 40%<br/>到店核銷 >= 20-30<br/>方案 B 領取 >= 30<br/>陌生店家詢價 >= 3"}
    Gate -->|"未達陌生 B 端門檻"| Stop["止血收割<br/>保留 0 元曝光 + 作品集標竿<br/>不浪費時間建 B2B 後台"]
    Gate -->|"達標"| P1["Phase 1 (零法規風險)<br/>NT$0 離峰空桌 CPA 導客<br/>NT$0 高雄深夜跑咖免費集章護照"]
    P1 --> P2["Phase 2 (高客單主力)<br/>高雄風格旅宿 / 民宿 / 青旅<br/>房內 QR Code 四語散步地圖 (hotel_map)"]
```

### 14 天驗收數據查詢方式（Cloudflare Analytics Engine ＋ Postgres 淨新增口徑）

透過具 `Account Analytics Engine: Read` 權限之 Cloudflare API Token，針對資料集 `tabiji_partner_events`（`blob1=slug`, `blob2=event`, `blob3=lang`, `blob4=target`, `blob5=sid`, `double1=1`）執行 SQL 聚合：
- 12 個與 `cloudflare/edge-shield/worker.js` 完全對齊之事件實名：`page_view`, `map_interact`, `alley_step`, `offer_open`, `rx_open`, `rx_save`, `taxi_open`, `order_open`, `nav_click`, `ig_click`, `share_click`, `claim_click`（四語 `zh`/`en`/`ja`/`ko`）。

#### 1. Cloudflare Analytics Engine — 14 天去重 UV、互動率與事件分佈
```sql
-- 14 天內去重階段 UV 與互動率（以無 PII 之 blob5 = sid 去重；零 NULL 字面量，完全相容 Workers Analytics Engine SQL 並自動排除空 sid 舊流量）
SELECT
  blob1 AS slug,
  COUNT(DISTINCT blob5) - MAX(IF(blob5 = '', 1, 0)) AS unique_uv,
  COUNT(DISTINCT IF(blob2 = 'page_view' AND blob5 != '', blob5, '')) - MAX(IF(blob2 != 'page_view' OR blob5 = '', 1, 0)) AS page_view_uv,
  COUNT(DISTINCT IF(blob2 != 'page_view' AND blob5 != '', blob5, '')) - MAX(IF(blob2 = 'page_view' OR blob5 = '', 1, 0)) AS interactive_uv,
  IF(
    (COUNT(DISTINCT blob5) - MAX(IF(blob5 = '', 1, 0))) = 0,
    0,
    ROUND(
      (
        COUNT(DISTINCT IF(blob2 != 'page_view' AND blob5 != '', blob5, ''))
        - MAX(IF(blob2 = 'page_view' OR blob5 = '', 1, 0))
      ) * 100.0
      / IF(
          (COUNT(DISTINCT blob5) - MAX(IF(blob5 = '', 1, 0))) = 0,
          1,
          (COUNT(DISTINCT blob5) - MAX(IF(blob5 = '', 1, 0)))
        ),
      2
    )
  ) AS interaction_rate_pct,
  SUM(IF(blob2 = 'page_view', _sample_interval, 0)) AS raw_page_views,
  SUM(IF(blob2 = 'claim_click', _sample_interval, 0)) AS claim_clicks
FROM tabiji_partner_events
WHERE blob1 = 'fumu'
  AND timestamp >= NOW() - INTERVAL '14' DAY
GROUP BY blob1;

-- 14 天內各事件 × 四語明細分佈（對齊 worker.js 12 事件實名）
SELECT
  blob2 AS event,
  blob3 AS lang,
  SUM(_sample_interval) AS event_count,
  COUNT(DISTINCT blob5) - MAX(IF(blob5 = '', 1, 0)) AS unique_sessions
FROM tabiji_partner_events
WHERE blob1 = 'fumu'
  AND timestamp >= NOW() - INTERVAL '14' DAY
GROUP BY blob2, blob3
ORDER BY event_count DESC;
```

#### 2. Supabase Postgres — 14 天方案 B 淨新增拉新判別（排除 6 帳測試池＋雜湊排除＋`users.created_at` 30 分鐘窗與先驗自建行程守恆）
```sql
-- 統計 14 天內領取 /pt/fumu 之真實用戶，依 users.created_at 與先驗自建行程拆分為 3 個互斥守恆分桶
WITH partner_claims AS (
  SELECT
    lower(trim(tm.user_id::text)) AS uid,
    MIN(i.created_at) AS first_partner_claim_at,
    u.created_at AS user_created_at,
    EXISTS (
      SELECT 1
      FROM public.trip_members AS ptm
      JOIN public.itineraries AS pi ON pi.id = ptm.itinerary_id
      WHERE lower(trim(ptm.user_id::text)) = lower(trim(tm.user_id::text))
        AND COALESCE(pi.created_by, '') NOT IN ('SYSTEM', 'PARTNER')
        AND pi.created_at < MIN(i.created_at)
    ) AS has_prior_self_trip
  FROM public.itineraries AS i
  JOIN public.trip_members AS tm ON tm.itinerary_id = i.id
  LEFT JOIN public.users AS u ON lower(trim(u.id::text)) = lower(trim(tm.user_id::text))
  WHERE i.created_by = 'PARTNER'
    AND i.content->>'partner_slug' = 'fumu'
    AND i.created_at >= NOW() - INTERVAL '14 days'
    -- 排除 6 帳固定測試池 UUID（含 00001..00005 與合成 RYAN_TEST 00006）
    AND lower(trim(tm.user_id::text)) NOT IN (
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      '00000000-0000-0000-0000-000000000003',
      '00000000-0000-0000-0000-000000000004',
      '00000000-0000-0000-0000-000000000005',
      '00000000-0000-4000-8000-000000000006'
    )
    -- 雜湊排除主帳號與實機 QA 測試帳（與 scripts/manage_test_accounts.py SHA-256 口徑一致，零明文 UUID）
    AND encode(sha256(convert_to(lower(trim(tm.user_id::text)), 'UTF8')), 'hex') NOT IN (
      '1b9110f155d92fc3cee7dba9833489dd1e29c5ee57b54fafb7d7ed6b5e100d2d',
      'df53a6abe0fa38b52ecf55f21d794ac5d47e6d370af2c6ac7d6f6d3c829e0c29'
    )
  GROUP BY lower(trim(tm.user_id::text)), u.created_at
)
SELECT
  COUNT(*) AS total_real_claimed_users,
  COUNT(*) FILTER (
    WHERE NOT has_prior_self_trip
      AND user_created_at IS NOT NULL
      AND (first_partner_claim_at - user_created_at) <= INTERVAL '30 minutes'
  ) AS net_new_acquired_users,
  COUNT(*) FILTER (
    WHERE has_prior_self_trip
      OR (
        user_created_at IS NOT NULL
        AND (first_partner_claim_at - user_created_at) > INTERVAL '30 minutes'
      )
  ) AS existing_users_claimed,
  COUNT(*) FILTER (
    WHERE NOT has_prior_self_trip
      AND user_created_at IS NULL
  ) AS orphan_unclassified
FROM partner_claims;
```
