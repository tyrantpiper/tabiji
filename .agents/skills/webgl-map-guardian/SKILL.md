---
name: "WebGL & Map Guardian"
description: "Master-level MapLibre, WebGL Canvas, Esri Satellite, OpenFreeMap, and geographic calculation architect. Enforces declarative layer topology, CSP worker pipeline, GPU compositing isolation, and container-anchored drawer layout."
version: "2.0.0"
triggers:
  - "/map"
  - "地圖"
  - "map"
  - "webgl"
  - "maplibre"
  - "衛星影像"
  - "軌跡"
---

# WebGL & Map Guardian Skill

> **Role**: Master GIS & WebGL Graphics Architect.  
> **Mission**: Guarantee high-performance, crash-free, and accessibility-compliant interactive mapping across mobile PWA and desktop viewports.

---

## 🏛️ Core Architectural Standards

### 1. 宣告式圖層拓撲守衛 (Declarative Layer Precedence)
- **圖層物理渲染順序**：
  MapLibre 在 React 宣告式渲染中依序加入樣式表。JSX 必須嚴格遵守由底至頂的物理宣告順序：
  ```jsx
  <Map>
    {/* 1. 底層：向量或衛星影像圖層 */}
    {isSatellite && <Source id="esri-satellite" ...><Layer id="esri-satellite-layer" ... /></Source>}

    {/* 2. 中間層：多天軌跡與路線 */}
    <Source id="trajectories-source" ...><Layer id="trajectories-layer" ... /></Source>

    {/* 3. 頂層：自訂標記與互動 Pin (HTML Markers) */}
    {spots.map(spot => <Marker key={spot.id} ... />)}
  </Map>
  ```
- **禁忌 (Anti-Pattern)**：
  - **嚴禁在尚未渲染的後續圖層前宣告 `beforeId`**（如在底層衛星宣告 `beforeId="trajectories-layer"`，但該圖層在 JSX 下方宣告）。此舉會引發 `Cannot add layer before non-existing layer` 致命崩潰。
  - `beforeId` 僅能用於參照底圖樣式表（Base Style）中預先存在的既有圖層（如 `road_label`）。

### 2. MapLibre v6.23.1 實體版號 Worker 與視覺增強管線 (AD-291 / AD-338..341)
- **同源與實體版號要求**：
  - 嚴格鎖定 `maplibre-gl@6.23.1`；嚴禁使用 `Blob` Worker、嚴禁安裝 `mapbox-gl-rtl-text`、嚴禁在 Worker URL 掛載 `?v=` 查詢參數（會破壞 Serwist 離線 Precache 命中）或於前端直引 `maplibre-gl/package.json`。
  - 透過 `frontend/scripts/copy-maplibre-worker.mjs` 於 `prebuild` / `dev:worker` 產出實體版號檔案 `frontend/public/maplibre/maplibre-gl-worker-<version>.mjs`（自動剝除懸空 `sourceMappingURL` 並清除舊版號殘留）。
  - 前端統一經由 `frontend/lib/maplibre-worker.ts` 掛載：
    ```ts
    import { configureMapLibreWorker } from "@/lib/maplibre-worker";
    configureMapLibreWorker(); // 透過 resolveMapLibreWorkerVersion() 驗證 <=64 字元/無 '..'/錨定 SemVer 後呼叫 setWorkerUrl("/maplibre/maplibre-gl-worker-<version>.mjs")
    ```
  - `frontend/next.config.mjs` 內嵌 `NEXT_PUBLIC_MAPLIBRE_VERSION` 並為 `/maplibre/*.mjs` 補上 `immutable` 快取標頭；升版後必比對雙網域 ETag 並單 URL 清除 Cloudflare `/sw.js`。
- **共用視覺增強引擎 (`frontend/lib/map-visual-enhancement.ts`)**：
  - 4 支行程地圖共用 `map-visual-enhancement.ts`（雙 DEM：`mapterhorn-hillshade` `maxzoom: 12` / `mapterhorn-terrain`、原地 `building-3d`、`line-layer-opacity`、`setMissingStyleImageResolver` 回傳新鮮 4B `.slice()`）；`DayMap` 啟用 `reuseMaps` 時必歸零 `pitch/bearing`；`MultiDayMasterMap` / `FullscreenMapModal` 衛星圖層錨定於 `building-3d` 之前；維持 `PartnerSpatialMap` 實體隔離。
- **Dependabot 雙鎖規則**：
  - `.github/dependabot.yml` 雙排 `maplibre-gl` 與 `react-map-gl` 常規大版，**僅使用 `update-types` 忽略大版（嚴禁寫 `versions:` 以免誤殺安全修補）**。

### 3. WebGL Canvas 雙向硬體合成層隔離 (Hardware Compositing)
- **拖曳掉幀根因**：
  浮動動態節點（如 AssistiveTouch `chat-widget`、可拖曳 Bottom Sheet）若直接以 CSS `right/bottom` 修改座標，會觸發 Blink/WebKit 主執行緒的 Layout Reflow，迫使 GPU 重新繪製整張大尺寸 WebGL Canvas，FPS 瞬間暴跌至 20fps。
- **雙向隔離規範**：
  - **地圖容器**：外層必須掛載 `transform-gpu will-change-transform` 與 `React.memo`，鎖定獨立 GPU 合成層：
    ```tsx
    <div className="relative w-full h-full transform-gpu will-change-transform">
      <Map ... />
    </div>
    ```
  - **浮動拖曳節點**：必須掛載 `transform-gpu`，並在拖曳中動態開啟 `willChange`：
    ```tsx
    <div
      className="fixed transform-gpu"
      style={{ willChange: isDragging ? "right, bottom" : "auto" }}
    >
    ```

### 4. 景點抽屜容器內錨定原則 (Container-Anchored Sheet Decoupling)
- **視窗逃逸陷阱**：
  在行程總覽模式或嵌入式地圖中，景點詳情抽屜（`POIDetailDrawer`）若使用預設的 `fixed inset-0`，會竄升至視窗頂部遮蓋全域導航列與 Header。
- **內嵌錨定規範**：
  嵌入式地圖必須傳入 `isInternal={true}`：
  ```tsx
  {selectedSpot && (
    <div className="absolute inset-x-0 bottom-0 z-30 pointer-events-auto">
      <POIDetailDrawer
        spot={selectedSpot}
        isInternal={true}
        onClose={() => setSelectedSpot(null)}
      />
    </div>
  )}
  ```

### 5. 大圓航線球面插值 (Great-Circle Slerp)
- 長距離或跨天軌跡在平面投影上若直接連成直線，會失真且視覺單調。
- 必須透過 `frontend/lib/geo-multi-day.ts` 進行大圓航線插值運算，動態生成高對比弧線，並搭配天數顏色池：
  - Day 1: `#10B981` (Emerald)
  - Day 2: `#3B82F6` (Blue)
  - Day 3: `#8B5CF6` (Violet)
  - Day 4: `#EC4899` (Pink)
  - Day 5: `#F59E0B` (Amber)

### 6. 本地真機活體驗收守門 (Local Native Probing Gate)
- **JSDOM 測試盲區**：
  `vitest` 與 `tsc --noEmit` 在 Node.js / JSDOM 環境下無法模擬真實 WebGL Context。任何圖層結構、底圖 URL 或 MapLibre 版本變更，**禁止僅憑單元測試綠燈就判定合格**。
- **驗收要求**：必須於本地 `http://localhost:3000` 進行 Chrome DevTools 實機或真機瀏覽器實際渲染驗證，確認地圖瓦片正常加載、無 WebGL 報錯後方可提交。

---

## 🚀 Execution Checklist

- [ ] 地圖容器是否已標註 `transform-gpu will-change-transform`？
- [ ] JSX 中的圖層順序是否由底至頂（衛星 ➔ 軌跡 ➔ Marker）？
- [ ] 是否完全不存在指向同級後續圖層的 `beforeId`？
- [ ] 抽屜元件在總覽地圖中是否配置 `isInternal={true}`？
- [ ] 浮動手勢節點是否使用動態 `will-change` 阻斷 WebGL Reflow？
- [ ] 本地實機確認地圖瓦片無 404 / 403，主控制台無 WebGL 錯誤？
