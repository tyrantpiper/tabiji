# Tabiji 主站旅途中現場工具規格書 — Option B：離線「給司機看大字卡」×「多語現場指讀溝通卡」

> **規格狀態**：已歸檔待排程實作（Approved-Ready Spec，**0 程式碼變更**）  
> **歸檔日期**：`2026-12-27`（源自 2026-12-27 商業轉向規格 `Option B`，對應策略增補 [2026-12-27-partner-pivot-and-gov-grant-addendum.md](file:///d:/Project/tabiji/travel-pwa/docs/research/business_strategy/2026-12-27-partner-pivot-and-gov-grant-addendum.md)）  
> **前置進度備註**：原搭配之 Option A（`/pt/fumu` 5 項實戰硬化）已於提交 `e3e8891` 全部落地並五雲上線（其中實碼欄位經核對並勘正為 **`step.imageUrl`**，非初稿筆誤之 `step.photoUrl`）。本規格書聚焦 **Option B（將驗證成功的現場原子工具抽回 Tabiji C 端主站，零 B 端摩擦拉開差異化）**。

---

## 1. Problem Statement & Core Value（問題陳述與核心價值）

- **User Problem**：自由行旅客在國外或外縣市「旅途中（In-Trip）」最真實的現場痛點，不是再多看一張行程清單，而是：① **搭計程車不知如何向司機準確表達當地地址與店名**；② **進入巷弄小店／居酒屋／咖啡廳面對無圖菜單時，無法快速說出人數、內用／外帶、冷／熱與飲食禁忌**。目前高質感之 [PartnerTaxiCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerTaxiCard.tsx) 與 [PartnerOrderCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerOrderCard.tsx) 僅鎖定於單一合作頁 `/pt/[slug]`，尚未反哺 Tabiji 主站所有行程景點。
- **Core Value**：透過 0 後端、0 DB Migration、100% 離線可用之共用元件重構，讓 Tabiji 主站**任一已排入行程的景點**皆具備 1-tap 全螢幕「給司機看大字卡」與「現場指讀溝通卡」，在零 B 端地推與零月費下直接提升主站現場開啟率與自然口碑。
- **Success Metrics**：
  - 任一已排入行程景點（具店名、地址或座標）於完全離線模式下皆可 **0ms / 1-tap** 開啟高對比全螢幕「給司機看大字卡」與「現場指讀溝通卡」。
  - 支援 **繁中 (`zh`)／日文 (`ja`)／韓文 (`ko`)／英文 (`en`)** 四語目標店員大字 ＋ 旅客母語雙語對照。
  - **0 後端呼叫、0 DB Migration、6 大凍結檔 0 異動**（`app/page.tsx`、`manifest.json`、`pwa-install-prompt.tsx`、`app-client-layer.tsx`、`PublicTripView.tsx`、`sw.ts`）、新元件 React Compiler **`err=0`**。

---

## 2. User Journey & Core Flow（使用者旅程與操作流程）

```mermaid
flowchart LR
    T1["旅人打開 Tabiji 主站任一行程景點詳情<br/>(timeline-card.tsx 詳情彈窗 / POIDetailDrawer)"] --> T2["點擊「給司機看」<br/>TaxiShowCardDialog (100% 離線)"]
    T1 --> T3["點擊「點餐／溝通卡」<br/>LocalPhraseOrderCardDialog (100% 離線)"]

    T2 --> T2a["全螢幕純白紙底 #FAF8F2 + 深炭特大字<br/>顯示當地地址 + 景點原名 + 地標提示"]
    T2a --> T2b["一鍵複製地址 / 缺地址時改特大店名 + 複製座標備援<br/>(clipboard.ts 舊 WebView 安全降級)"]

    T3 --> T3a["依景點所在國自動預設店員語言 (zh/ja/ko/en)<br/>旅客可手動 1-tap 切換"]
    T3a --> T3b["點選條件：內用/外帶 · 熱/冰 · 人數(1-6) · 飲食禁忌<br/>頂部展示區即時以目標語言特大字呈現"]
```

---

## 3. Architecture & Data Model（架構與元件拆分）

- **Database Schema Changes**：**`0` DB Migration**（100% 複用既有 `itinerary_items` 之 `place_name`、`address`、`lat`、`lng`、`category` 等欄位，不新增資料表或 API 端點）。
- **共用元件抽取與主站接線**：
  1. **`[NEW]` `frontend/components/ui/TaxiShowCardDialog.tsx`**（由 [PartnerTaxiCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerTaxiCard.tsx) 與主站景點詳情入口 [timeline-card.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/timeline-card.tsx) 內建詳情 `<Dialog>` / [POIDetailDrawer.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/POIDetailDrawer.tsx) 共用；註：已勘正初稿不存在之 `DetailDialog.tsx` 命名）：
     - Props：`open`, `onOpenChange`, `placeName`, `address?`, `coords?: { lat: number; lng: number } | null`, `landmarkHint?`, `viewerLang`, `driverLang?`。
     - 全螢幕高對比展示（紙底 `#FAF8F2` ＋ 深炭字 `#1C1B18`），透過既有 [clipboard.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/partners/clipboard.ts) `copyTextSafely()` 提供一鍵複製（零 `try/finally`，支援無 `navigator.clipboard` 之舊版 WebView）。
     - 透過 Radix Dialog Portal 掛載至 `document.body`，避免遭底抽容器 `overflow` 裁切（遵循 `ios_ui.md` 跨層彈窗隔離契約）。
  2. **`[NEW]` `frontend/components/ui/LocalPhraseOrderCardDialog.tsx`**（延伸自 [PartnerOrderCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerOrderCard.tsx) 之通用旅人現場溝通卡）：
     - 支援餐飲／咖啡／通用景點掛載；根據景點座標或國家自動預設目標語言（`zh`/`ja`/`ko`/`en`），並允許旅客手動一鍵切換。
     - 內建高頻互動選項：
       - **用餐方式**：內用（Dine-in）／外帶（Takeout）
       - **飲品溫度**：熱（Hot）／冰（Iced）／去冰（No ice）
       - **人數**：1–6 人
       - **飲食禁忌（可複選）**：不辣、不吃牛、不吃豬、不加香菜、堅果／海鮮過敏
     - 頂部對店員展示區即時合成特大目標語言句型，下方附旅客母語小字對照。
  3. **既有 [PartnerVenueView.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerVenueView.tsx) 欄位勘正附註**：合作頁巷弄步驟圖片欄位實碼為 **`step.imageUrl`**（見 [frontend/lib/partners/types.ts#L47](file:///d:/Project/tabiji/travel-pwa/frontend/lib/partners/types.ts#L47)，已於 `e3e8891` 經 `toSafePartnerImageUrl()` 嚴格 `https:`-only 接通渲染），後續擴充共用元件不得誤寫為 `photoUrl`。
  4. **架構不變量**：
     - 6 大凍結檔嚴格維持 **0 異動**（`app/page.tsx`、`manifest.json`、`pwa-install-prompt.tsx`、`app-client-layer.tsx`、`PublicTripView.tsx`、`sw.ts`）。
     - 全數新元件嚴守 `AD-315` / `AD-318`：**0 `try/finally`**、`babel-plugin-react-compiler` **`err=0`**，並納入 `react-compiler-core-components-sentinel.test.ts` 或專屬哨兵測試。
     - 零 `dangerouslySetInnerHTML`，所有景點名／地址純 React 文字節點渲染。
     - 全站所有 UI 字串嚴守 i18n 雙語鍵（`zh-TW` / `en`）與目標店員四語辭典（`zh` / `en` / `ja` / `ko`）。

---

## 4. Edge Cases & Boundary Conditions（邊界條件與異常處理）

1. **離線與弱網環境**：兩張卡片 100% 靜態離線渲染，不發送任何網路請求；`copyTextSafely()` 在 Safari Private Mode / IG / LINE 舊版 WebView 自動安全降級且不拋出未捕獲例外。
2. **缺地址景點降級**：若景點僅有 `place_name` 而 `address` 為空或純空白，`TaxiShowCardDialog` 自動隱藏空地址行並以特大字強調 `place_name`；若具合法非 `(0,0)` 座標，自動提供「複製座標（`lat, lng`）」備援按鈕，絕不顯示空白區塊或 `"undefined"`。
3. **320px–390px 窄螢幕與韓文斷字防線（`AD-247` / `FP-211`）**：按鈕採雙層排版（目標語言大字 ＋ 旅客母語小字）搭配 `min-w-0 wrap-break-word`，杜絕韓文單字折行成孤字（`아이`/`스`）或產生水平溢位（`0px` overflow）。
4. **觸控熱區與夜間強對比**：關閉與切換按鈕維持 `min-h-11 min-w-11`（≥ 44×44px），在昏暗車廂或餐廳環境中不依賴系統暗黑模式反白，維持高對比白底深炭字方便司機與店員一眼辨讀。
5. **與既有 `PartnerTaxiCard` 無縫相容**：重構 `PartnerTaxiCard` 改呼叫共用 `TaxiShowCardDialog` 後，`/pt/fumu` 四語司機卡與既有 `partner-portal-sentinel.test.tsx` 必須 100% 綠燈無視覺退化。

---

## 5. Acceptance Criteria & Verification Plan（驗收標準與驗證計畫）

### Acceptance Criteria
- [ ] **AC-1（離線司機卡）**：Given 旅人於 Tabiji 主站打開任一景點詳情（含離線模式），when 點擊「給司機看」，then 0ms 彈出高對比全螢幕 `TaxiShowCardDialog` 並成功一鍵複製；缺地址景點不崩潰、不露出空行或 `"undefined"`，有座標時顯示座標複製備援。
- [ ] **AC-2（離線四語指讀溝通卡）**：Given 旅人於 Tabiji 主站打開餐飲／咖啡景點詳情，when 開啟 `LocalPhraseOrderCardDialog` 並切換目標語言（`zh`/`ja`/`ko`/`en`）、人數、內用／外帶、冷／熱與飲食禁忌，then 頂部對店員展示區即時更新特大目標語言文字，且於 `390×844` 視窗無韓文孤字斷行或水平溢位。
- [ ] **AC-3（共享不退化）**：`/pt/fumu` 司機卡與 `partner-portal-sentinel.test.tsx` 維持 100% 通過；6 大凍結檔 `0` 異動。
- [ ] **AC-4（品質門禁）**：`npx tsc --noEmit`（0 錯）、`npm run lint`（0 錯／0 警）、`npx vitest run`（100% 通過且新元件 React Compiler `err=0`）、`npx next build` 成功、Chrome DevTools `390×844` Offline 模式實測通過。

### Verification Commands（實作時執行）
```powershell
Push-Location frontend
npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
npm run lint; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
npx vitest run; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
npx next build; $rc = $LASTEXITCODE
Pop-Location; if ($rc -ne 0) { exit 1 }
```
