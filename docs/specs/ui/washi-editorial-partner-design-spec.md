# Tabiji Partner (`/pt/[slug]`) 設計系統規格書：「和紙選物折頁 × Anti-AI-Slop × 四語外國客實戰」

> **歸檔日期**: 2026-12-26  
> **適用範圍**: 所有未來合作夥伴公開空間頁（咖啡廳、風格旅宿 `hotel_map`、商圈散步企劃）  
> **對照實作**: `/pt/fumu`（[PartnerVenueView.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerVenueView.tsx) 與四張實體印刷卡）  
> **核心參考**: `yetone/kill-ai-slop`、`Humanizer-zh`、`pbakaus/impeccable`、日本 7 大品牌 `DESIGN.md`（ONIBUS COFFEE、Blue Bottle Japan、KINTO、TRAVELER'S COMPANY、Casa BRUTUS）與 Tabiji 原生色票（[globals.css](file:///d:/Project/tabiji/travel-pwa/frontend/app/globals.css#L57-L64)）。

---

## 1. 雙世代「AI 垃圾」防線（絕不可重犯）

所有新合作夥伴頁在設計與審查階段，必須同時避開**兩代 AI 視覺套版制服**：

| 類型 | 典型 AI 垃圾特徵（強制禁止） | 本系統對策 |
| :--- | :--- | :--- |
| **第一代 AI 垃圾** | `#0B1120` 藍黑漸層背景、螢光 `amber-400` / 霓虹青紫點綴、滿屏 `.rounded-full` 膠囊標籤（20+ 顆）、8 層 `backdrop-blur` 毛玻璃、`shadow-2xl` 浮空陰影、`animate-ping` 呼吸燈、千字雞湯散文、把 `FOSSGIS`/`OSRM`/`防偽時鐘`/`不佔3行程額度` 等工程術語寫給消費者看 | 實色和紙底＋`1px` 細線結構＋單一點綴色＋零毛玻璃＋零裝飾陰影＋文案砍至 ≤ 320 中字 |
| **第二代 AI 垃圾**（`kill-ai-slop #08/#35`） | 被罵藍黑漸層後過度矯正成的「奶油紙底 ＋ `Cormorant Garamond` 等細襯線大標 ＋ 全大寫追蹤字距 Kicker (`NO. FUMU-001`, `RX`) ＋ 假編輯部儀表板排版」 | 嚴守冷靜無襯線字重（`400`/`500`/`600` ＋ `tabular-nums`），以真實物理印刷結構（穿孔紙票、紙本藥袋線稿、罫線資訊表）取代裝模作樣的雜誌大標 |

---

## 2. 色彩與表面 Token（全封閉式，不依賴 `.dark`）

| 語意角色 | Hex / Value | 使用規範 |
| :--- | :--- | :--- |
| **主紙面背景** | `#F6F5EE` (`--tabiji-paper`) | 全頁底色、`viewport.themeColor`、固定頂欄與底欄純實色底 |
| **次紙面槽** | `#EFECE2` | 僅用於無圖佔位槽、切換底槽；**禁止卡片套卡片** |
| **實體票卡紙面** | `#FAF8F2` / `#F4EFE4` | 僅用於穿孔紙票（`PartnerOfferSheet`）與線稿紀念卡（`PartnerPrescriptionCard`） |
| **主墨字** | `#1C1B18` | 店名、正文、高對比框線 |
| **次墨字** | `#625E56` | 距離、地址副標、次級標籤（維持 WCAG AA 對比） |
| **細罫線** | `rgba(28, 27, 24, 0.14)` | 全頁段落與列表唯一結構分隔（`1px solid`） |
| **品牌主色** | `#0B3026` (`--tabiji-forest`) | 主 CTA 按鈕、步行路線線色、紀念卡細框、品牌識別 |
| **唯一點綴色** | `#B4532A`（深焙陶紅） | **全頁最多 2 處**：地圖店標圓點、紀念卡極細朱印；嚴禁大面積塗色 |

---

## 3. 量化驗收硬門禁（Chrome `390×844` 實機量測）

任何新合作夥伴頁上線前必須全數達標（`/pt/fumu` 實測基準附於右欄）：

| 驗收項目 | 強制上限／標準 | `/pt/fumu` 實測值 |
| :--- | :--- | :--- |
| **單頁可見中文字數** | **≤ 320 中字**（英文 ≤ 180 字） | **230 字**（原 1,149 字，-80%） |
| **`.rounded-full` 圓膠囊數** | **≤ 4 顆**（主體一律 `0–2px` 紙品銳角 `rounded-xs`/`rounded-none`） | **1 顆**（僅地圖陶紅店點） |
| **`backdrop-blur` 層數** | **0 層**（徹底避免 WebGL 疊層合成卡頓） | **0 層** |
| **`shadow-2xl` / `animate-ping`** | **0 處 / 0 處** | **0 / 0** |
| **字重紀律** | 僅用 `400 / 500 / 600` ＋ `tabular-nums`，**禁用 `font-extrabold` (800)** | 達標 |
| **頂欄 Sticky 固定** | 捲動 600px 後恆定 `top: 0`（佈局容器必用 **`overflow-x-clip`**，禁用 `overflow-x-hidden`） | `top: 0` |
| **紀念卡開窗與 PNG 體積** | **0ms 純 HTML/SVG 瞬開**；按需輸出扁平紙底 PNG **< 180 KB** | **0ms / 60.2 KB**（原 396ms / 1.25 MB） |
| **iOS 長按存圖相容** | 輸出 `<img>` **嚴禁掛載 `select-none`**（避開 `globals.css` `-webkit-touch-callout: none !important`） | 達標 |
| **IAB 外鏈安全** | 全部外連用原生 `<a target="_blank" rel="noopener noreferrer">`，**禁用 `openExternalLink()`** | 達標 |
| **React Compiler & Render 純度** | **0 處 `try/finally`**（`AD-315`）、**render 期 0 處 `Date.now()`/`new Date()`**（`FP-048`） | `err = 0` |

---

## 4. `Humanizer-zh` 文案紅線與事實誠實原則

1. **詞彙黑名單（自動清零）**：
   - 禁 AI 濫情詞：`靜謐微光`、`暖燈與手沖香氣`、`另一種節奏`、`城市縫隙`、`靈魂棲息地`、`急性圖書館疲勞`、`白日社交過載`。
   - 禁工程與營運黑話：`FOSSGIS`、`OSRM`、`高對比暖白介面`、`即時秒數防偽時鐘`、`NT$0 無償合作`、`不佔免費 3 行程額度`、裸露經緯度字串（如 `22.6378855, 120.3081576`）。
2. **事實誠實原則**：
   - 未與店家一手核實之資訊（如公休日、打烊時間、低消、支付方式）**嚴禁腦補或亮假「營業中」綠燈**；改清楚呈現 **台北當地時間（`Asia/Taipei`）** 並提供店家 IG 當週公告直連。
   - 進巷指引每步壓縮為 **1 行 ≤ 18 字**精準空間動詞，不寫「點擊上方按鈕可以⋯⋯」操作教學廢話。

---

## 5. 實體印刷四卡 × 外國客四語實戰標準模組

每個合作頁皆可按需啟用以下四張零後端實體風格卡片，並標配 **`zh` / `en` / `ja` / `ko`** 四語自動偵測（`?lang=` > `sessionStorage` > `navigator.languages` > `zh`）：

1. **穿孔紙票 (`PartnerOfferSheet`)**：
   - `bg-[#FAF8F2] border border-[#1C1B18] rounded-xs`，左右撕票半圓必須採 **真透明 SVG 缺口**（嚴禁用實心灰圓偽造以免在深色按鈕區穿幫），搭配 `1px dashed` 撕票線與 `Asia/Taipei` 1Hz 即時鐘。
2. **極簡線稿紀念卡 (`PartnerPrescriptionCard`)**：
   - 彈窗即時預覽採 **純 HTML + `<svg>` 街廓抽象線稿 ＋ 合作店家真實向量 Logo**（0ms 瞬開、視網膜銳利）；僅點擊下載／長按存圖時按需執行純 2D Canvas 扁平紙底繪製（0 CORS 外部圖源、`<180 KB`、無 `select-none`）。
3. **給司機看大字卡 (`PartnerTaxiCard`)**：
   - 純白高對比全螢幕特大繁中地址 ＋ 台灣司機秒懂路口地標 ＋ 安全降級一鍵複製（`clipboard.ts`，相容無 `navigator.clipboard` 之老舊 WebView）。
4. **吧台指讀點單卡 (`PartnerOrderCard`)**：
   - 最上方呈現給店員一眼看懂的特大繁中總結行（如 `冰 · 內用｜溫潤拿鐵`），下方按鈕採 **雙層排版（`zh · en` ＋ 母語 `ja`/`ko`）** 避免 390px 行動視窗把韓文折斷成孤字（`아이`/`스`）。

---

## 6. 地圖、品牌商標與分享縮圖視覺規範

- **亮色和紙地圖對齊**：採用 `MAP_STYLES.VECTOR`（OpenFreeMap `liberty`）＋ `map-localization.ts` 四語標籤鏈（外語主標＋繁中當地路牌對照）；`onLoad` 透過頂層 `collapseCompactAttribution` 折疊 `(i)` 版權；巷弄 1–3 步標記僅於 `zoom >= 16.5` **條件掛載**（防止 `Marker._evaluateOpacity()` 覆寫外層透明度）；點擊車站錨點必同步 `scrollIntoView`＋雙點 `fitBounds([anchor, venue])`。
- **合作商標與 OG 零 `public/` 膨脹**：
  - 使用 [partner_brand_kit.py](file:///d:/Project/tabiji/travel-pwa/scripts/partner_brand_kit.py) 將店家 Logo 轉為前後端共用向量模組（`lib/partners/<slug>-logo-data.ts`），同步供應頁首 SVG、紀念卡 Canvas、SSG `app/pt/[slug]/opengraph-image.tsx`（1200×630）、`twitter-image.tsx` 與 `icon.tsx`（64×64），並於 `app/pt/[slug]/page.tsx` `generateMetadata()` 顯式覆寫 `icons`。
  - 若使用實景照片作 OG，須走直連 Cloudinary JPEG（`w_1200,h_630,c_fill,g_auto,f_jpg,q_auto`），切勿走 `cloudinary-proxy`（會對社群爬蟲回 `403` 且僅吐 AVIF/WebP）。
