# 📅 Daily Report - 2026-12-27（Phase 3 Track C 免費 AI 升級、`/pt/fumu` 5 項實戰硬化、Phase 4 分享頁 `'use cache'`／`[n]` 引用膠囊／安全帳本 0 未解／Supabase Wave 4.4 正式落庫與跨午夜 UTC 時區修正）

> **時間範圍**: `2026-12-26 14:30 ~ 2026-12-28 00:15`（UTC+8，接續 [2026-12-26-daily-report-part2.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-26-daily-report-part2.md) 提交 `dacc5ee` 之後，完整涵蓋 Phase 3 Track C、`/pt/fumu` 硬化、Phase 4 Wave 4.1–4.4、跨午夜 `12/28 00:11` CI 修復 `4931a53`，以及雙聊天室商業／政府補助／安全資產全面固化）
> **Git 確定性增量 (`dacc5ee..4931a53`, 4 Commits)**:
> - `488b86f`（`2026-12-27 17:02:28 +0800`）: `feat(ai): ship Phase 3 Track C AI upgrades and OAuth token rate limiting`（`27 files, +7,619 / -448`）
> - `e3e8891`（`2026-12-27 20:32:54 +0800`）: `fix(partner): harden /pt/fumu dynamic Taipei dates, copy, media, sitemap SSOT, and edge sid`（`12 files, +1,034 / -52`）
> - `7db91d6`（`2026-12-27 23:59:18 +0800`）: `feat(platform): ship Phase 4 hardening, share cache, citations, and RLS`（`24 files, +4,101 / -237`）
> - `4931a53`（`2026-12-28 00:11:46 +0800`，跨午夜 CI 修復）: `fix(tests): align weather test dates with explicit query timezones`（`1 file, +11 / -6`）
> - **累計 Diff 統計 (`dacc5ee..4931a53`)**: `60 files changed, +12,754 insertions / -732 deletions`（6 大前端凍結檔、`PublicTripView.tsx`、`SourceCitation.tsx`、`frontend/public/sw.js` 皆 `0` 異動，`maplibre-gl` 鎖定 `6.22.0`）
> **全棧 Quality Gate、資安台帳與五雲實機終驗 (`HEAD = 4931a53` ＋ 本日資產歸檔)**:
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: `4931a53` 達成 **`697 targets`**（53 筆歷史開放項全清零：`408 remediated, 0 verified/unresolved, 289 dismissed/safe`），本日補齊歸檔 `e3e8891` 6 目標 Sentinel 審計後正式推進至 **`703 targets`（`408 remediated, 0 verified/unresolved, 295 dismissed/safe`、`exit 0`）** ✅
> - **Security Sentinel (`agy.exe -p --sandbox`, 3 大專題共 32 目標 100% 物理隔離守恆)**:
>   - `phase3_track_c`（16 目標，R1–R5，`671 → 687`）：[security_sentinel_report_2026-12-27_phase3_track_c.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-27_phase3_track_c.md)（[candidates](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_phase3_track_c_2026-12-26.json)）✅
>   - `partner_portal_hardening`（6 目標，R1 5/6 + R1b retry 1/1 = `6/6 DISMISSED`，`697 → 703`）：[security_sentinel_report_2026-12-27_partner_portal_hardening.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-27_partner_portal_hardening.md)（[candidates](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_partner_1to5_2026-12-27.json)）✅
>   - `phase4_wave1_to_3`（10 目標，R1 3 `CONFIRMED` → R2/R2b `0 CONFIRMED / 0 INCONCLUSIVE`，`687 → 697`）：[security_sentinel_report_2026-12-27_phase4_wave1_to_3.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-27_phase4_wave1_to_3.md)（[candidates](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_phase4_wave1_to_3_2026-12-27.json)）✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **`10/10`** 核心不變量完好無損 ✅
> - **測試規模跳升 (`HEAD = 4931a53`)**: Backend `pytest -q` **`2,093 passed, 5 skipped`**（基線 `1,918` ➔ `+175` 項）；Frontend `npx tsc --noEmit` (`0`) / `npm run lint` (`0/0`) / `npx vitest run` **`165/165 files / 1,637 passed | 4 skipped`**（React Compiler 核心 `err=0`） / `npx next build`（Next.js `16.5.3` Turbopack `Compiled in 752ms`, `exit 0`）✅
> - **五雲正式環境終驗 (`2026-12-27T16:17–16:19Z` / `2026-12-28 00:17+08:00`)**:
>   - **Google Cloud Run (`antigravity-backend`, `us-central1`)**: `00292-q7g` (`488b86f`, `#52085208067`) ➔ `00293-pxr` (`e3e8891`, `#52109096406`) ➔ **`antigravity-backend-00295-bfl`**（`4931a53`, `#52135639887`, `100%` 流量）；`/api/health` & `/api/health/deep` `200 healthy (database: connected)`；`severity>=ERROR = 0`；分享頁實測 `/share/invalid!!code` **`0` 次 Cloud Run 擊穿（`-100%`）**、連打 2 次 `/share/pub_mv77fhq7` 僅 **`1` 次 `200` (`0.602s`，10 人/分 `-95%`)** ✅
>   - **Cloudflare 5 Workers**: `e3e8891` 嚴守先部署 `tabijiapp-edge-shield` 至 **`44c30ba0-52f1-426f-a0fd-e55ec0e7fdc0`**（5 探針全過：`403` / 舊 4 鍵 `204` / 新 5 鍵 `sid` `204 Cloudflare-Worker-Active` / 非法 `sid` `400 INVALID_SID` / `>1024B` `413`）；5 Workers 全存活（`static-holidays` `200`、`poi-service` `200`）✅
>   - **Vercel Production (`https://www.tabijiapp.com`)**: **`dpl_GcfHmXLWV22wTATLSy15UeVmDwKh`**（`7db91d6` `READY / PROMOTED`；`4931a53` 僅改後端測試檔，依 `ignoreCommand` 正確跳過打包）；`/pt/fumu` `200 HIT`、`/maplibre/maplibre-gl-worker-6.22.0.mjs` `200`、`/share/*` 404 與非法碼皆輸出 `noindex` ✅
>   - **Supabase Production (`oudnkmigfueuyvxqpqwn`)**: 經 `BEGIN ... ROLLBACK` 4 角色驗證後正式 `apply_migration(consolidate_rls_and_fk_indexes)` 落庫；**Performance Advisors 全部 `WARN` 清零**（`unindexed_foreign_keys 4 → 0`、`auth_rls_initplan 18 → 0`、`multiple_permissive_policies 16 → 0`、`idx_capsule_trip_author` 移除）；Security Advisors 零新增警示、`public.users` 維持 `0` Data API 授權 ✅
>   - **GitHub CI & CodeQL**: `CI #52135639894`、`Deploy #52135639887`、`CodeQL #52135639427` 全綠；**`CODEQL_OPEN = 0`** ✅

---

## 軌道 A：人類高密度工程敘事 (Human-Readable Journal)

### 🟢 Features & Fixes

1. **Phase 3（Track C 免費 AI 四大體驗升級 ＋ Step 0 OAuth 限流，`488b86f` ＋ `4931a53`）**
   - **Step 0 (`3.3`)**：[backend/routers/mcp.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/mcp.py) `POST /api/oauth/token` 補掛 `60/min` 純 IP 限流（`429 + no-store + Retry-After`）與 `Basic \t` fail-closed 2-tuple 拒收（維持 `/api/mcp` HTTP `200/-32000` 護 Gemini Connected Apps）。
   - **C3 搜尋代理去重提速**：[web_search_engine.py](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py) 新增 `_search_cloudflare_edge_with_status()` 驗證 Edge HTTP 200 含合法 `results` list ＋ 非空 `source` ＋ `valid_dict_items > 0`，於生產環境跳過重複 Tier 4 維基查詢，同時完整保留 5xx/異常 JSON 兜底與 `_search_cloudflare_edge` monkeypatch 相容。
   - **C1 0ms 世界時間雙端全通**：[temporal_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/temporal_service.py) 實作 $O(n)$ `resolve_world_time_context()`（全球旅遊城＋雙城 DST 時差、排除營業時間／航班／裸「時間」、護 Google Maps `/@lat,lng,15z`、未知地名 Fail-Open 不誤退 `trip_dest`），接通 `/api/chat` 與 `/api/chat/stream`（含 `CHAT` 地標與附圖工具守衛），並於 [chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx) 顯示中性思考膠囊。
   - **C4 國定假日雙入口擴充**：[holiday_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/holiday_service.py) 新增線性日期抽取（`2020..2035`、`1..30` 天、無年份不猜）與雙優先序 `build_prompt_holidays_context()`，接通 [ai.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/ai.py)（`generate-trip*` 優先讀 XML `<destination>` 並保 `GB-SCT`/`GB-NIR`）與 [agents.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/agents.py)（`agents/research*` 優先讀題目國家，並於前端過濾未修改 `DEFAULT_FLIGHTS` 防 `"NRT"` 毒化）。
   - **C2 全球自適應 Open-Meteo 天氣前後端全通**：[weather-api.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/weather-api.ts) 升級全球座標自適應 `timezone=auto&forecast_days=1`（AQI＋Ensemble、1h TTL＋跨午夜驅逐、保格林威治 `lng=0` 與基多 `lat=0`）；新增 [weather-location.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/weather-location.ts) 統一 `itinerary-view.tsx` 與 `chat-widget.tsx` 快取鍵（根除小寫標題偷渡東京、防空陣列毒化、補回 `seasonal/trend` 寫回）；新增 SSRF 硬化 [weather_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/weather_service.py)（硬編碼 Open-Meteo 白名單、256KB 串流上限、256 格 30m LRU、$O(1)$ 閏安全歷史日、`10**400` `OverflowError` 防護）與 `conftest.py` 離線隔離；實測台北／羅馬／札幌 17/17 筆 Open-Meteo 全 `200 OK`；次日跨午夜 `4931a53` 修正 [test_weather_service_and_chat_context.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_weather_service_and_chat_context.py) 5 處裸 `date.today()` 為明確時區日期，根除 Ubuntu UTC CI `16:00–23:59 UTC` 漂移。

2. **Tabiji Partner `/pt/fumu` 5 項實戰硬化與歸因補齊（`e3e8891`）**
   - [partner_trips.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/partner_trips.py)：以 `safe_get_zoneinfo("Asia/Taipei")` ＋ `calculate_trip_days(trip_meta, max_item_day=max_day)` 動態寫入領取當日日期（保多日母版不被截斷、不異動母版常數與 `already_claimed` 舊日期、輸出零 PII 結構化日誌）。
   - [claim-handoff.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/partners/claim-handoff.ts)：清除「不佔行程上限」／`3-trip limit` 營運黑話；[PartnerOfferSheet.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerOfferSheet.tsx) 移除 `tracking-[0.18em] uppercase PREVIEW` 改為四語溫和標籤。
   - [registry.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/partners/registry.ts) & [PartnerVenueView.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/partners/PartnerVenueView.tsx)：新增 `https:`-only `toSafePartnerImageUrl()`（符 CSP `img-src https:`），接通 `heroImageUrl`、`step.imageUrl`（勘正非 `photoUrl`）與 `item.priceLabel` 安全渲染、`failedImageUrls` 單圖隔離與 `referrerPolicy="no-referrer"`。
   - [sitemap.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sitemap.ts) & [app/pt/[slug]/page.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/pt/%5Bslug%5D/page.tsx)：共用 `isPartnerIndexable()` / `getIndexablePartners()` SSOT（零 `new Date()` 護 Next.js 16 PPR）。
   - [cloudflare/edge-shield/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/worker.js) & [telemetry.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/partners/telemetry.ts)：新增選配 16 碼匿名 hex `sid`（寫 `blobs[4]`、IAB 無痕 `try/catch` 回退、損毀自癒、維持零 `TextDecoder`/零具名 `export`），嚴守先 `wrangler deploy` 再推前後端，並同步修正商業白皮書 12 事件實名與雙 SQL。

3. **Phase 4（Wave 4.1 衛生＋`'use cache'`＋帳本清零、Modified Wave 4.2、Wave 4.3 引用膠囊＋Eval、Wave 4.4 Supabase RLS 遷移，`7db91d6`）**
   - **Wave 4.1（5 處衛生＋D1＋帳本清零）**：[cloudinary.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/cloudinary.py) `uid:<sha256[:24]>`；[capsules.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/capsules.py) 移除潛伏 `status == "public"` 繞過並保留 `"SYSTEM"`；[main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) & [model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py) 雙路徑（含附圖請求）純婉拒加行程剝除 `add_itinerary_item`／`geo_prompt`／`intercepted_json` ＋ `_TOOLS_UNSET` ＋ 全模型（含 `not caps`）清懸空 `tool_config`；[useTripRealtime.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/hooks/useTripRealtime.ts) 拔除洩漏 `fallbackChannel` 改有界 TTL `queueMap`（32/20/30s）＋單調 `epochMap` 防 ABA 與重入；[share/[shareCode]/page.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/share/%5BshareCode%5D/page.tsx) ＋ [error.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/app/share/%5BshareCode%5D/error.tsx) 遷移 Next.js 16 `'use cache'`；[.agents/skills/push/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/push/SKILL.md) 補 PS 5.1 fail-closed CodeQL 門禁；安全帳本 53 筆歷史開放項全數對帳清零（`52 REMEDIATED` ＋ `#12 DISMISSED`）。
   - **Modified Wave 4.2**：[.github/dependabot.yml](file:///d:/Project/tabiji/travel-pwa/.github/dependabot.yml) 補排 `react-map-gl`（隔離 `8.2.0` 回歸並刻意鎖定 `maplibre-gl@6.22.0`）；[wave2-auth-and-refresh-storm-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-auth-and-refresh-storm-sentinel.test.ts) 補納第 5 支地圖 `PartnerSpatialMap.tsx`。
   - **Wave 4.3**：新增零依賴 [citation-markdown.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/citation-markdown.ts)（`unified@11` tuple、前置 `^https?:\/\/`＋raw `@` 封鎖、`WeakMap` 快取）接通 `chat-widget.tsx` 與 `DeepResearchCard.tsx`（維持 React Compiler `err=0`）；新增手動 CLI [backend/scripts/eval_golden_chat.py](file:///d:/Project/tabiji/travel-pwa/backend/scripts/eval_golden_chat.py)（36 題，嚴禁進 CI）。
   - **Wave 4.4**：[20261227_consolidate_rls_and_fk_indexes.sql](file:///d:/Project/tabiji/travel-pwa/supabase/migrations/20261227_consolidate_rls_and_fk_indexes.sql) 補 4 外鍵索引（實表勘正 `expenses.created_by`）、刪冗餘 `idx_capsule_trip_author`、9 表 RLS 整併為 `TO authenticated` ＋ `(SELECT auth.uid())` 且零異動 `public.users` GRANT，經 `BEGIN ... ROLLBACK` 4 角色驗證後正式落庫，Supabase 全部效能 `WARN` 清零。

4. **雙聊天室高價值商業、法規、規格與安全資產全面歸檔（本日知識固化）**
   - 新增 [2026-12-27-partner-pivot-and-gov-grant-addendum.md](file:///d:/Project/tabiji/travel-pwa/docs/research/business_strategy/2026-12-27-partner-pivot-and-gov-grant-addendum.md)（並在 `2026-12-26` 白皮書與 `2026-10-24` U-start 報告頂部掛上 `> [!IMPORTANT]` 增補導引，保留原史料完整）：固化 2026-12-27 二次商業壓力測試（凍結咖啡 B2B 與 `hotel_map` 轉向 Option A–D）、6 大政府補助稽核與教育部 U-start 116 年（2027）升級 NT\$80 萬／商號負責人禁入團改簽 MOU 紅線、浮暮現場 6 大賣點提案與貼文勘誤。
   - 新增 [in-trip-taxi-and-dining-card-spec.md](file:///d:/Project/tabiji/travel-pwa/docs/specs/ui/in-trip-taxi-and-dining-card-spec.md)：歸檔 Option B 主站離線工具規格書（`TaxiShowCardDialog.tsx` ＋ `LocalPhraseOrderCardDialog.tsx`，勘正 `step.imageUrl`）。
   - 補齊 `e3e8891` 6 目標 Sentinel 報告與候選檔並登錄帳本（`697 → 703`，正規化 `telemetry.ts` ID），並補存 Phase 4 候選清單 [candidates_phase4_wave1_to_3_2026-12-27.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_phase4_wave1_to_3_2026-12-27.json)。

---

### 🏛️ Architecture Decisions

- **AD-328（Windows PowerShell 5.1 Fail-Closed CodeQL 門禁與安全帳本 0 未解守恆契約）**：[.agents/skills/push/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/push/SKILL.md) 執行 `AD-311` CodeQL 檢查時必採嚴格 fail-closed 寫法（`Get-Command gh`、預置 `$global:LASTEXITCODE = 1`、`-not $? -or $global:LASTEXITCODE -ne 0`、純量 `($out | Out-String).Trim()`、嚴格 ASCII `\A[0-9]+\z` 與 `-ne '0'`），根除缺 `gh` 時殘留 `$LASTEXITCODE=0` ＋ `[int]$null == 0` 造成的靜默放行。安全帳本自 `7db91d6` 起達成並維持 **`verified_vulnerabilities == 0`**（現行 `703` 目標全數守恆）。
- **AD-329（Track C 0ms 世界時間、結構化 Edge HTTP 200 搜尋去重與 `/api/oauth/token` 限流契約）**：`mcp.py` `/api/oauth/token` 掛 `60/min` 純 IP 限流（`429 + no-store + Retry-After`）＋嚴拒 `Basic \t`（維持 `/api/mcp` HTTP `200/-32000` 護 Gemini Connected Apps）；`web_search_engine.py` 僅在 Edge HTTP 200 含 `results` list + 非空 `source` + `valid_dict_items > 0` 時於生產跳過重複 Tier 4 維基（留 `_search_cloudflare_edge` monkeypatch 相容）；`temporal_service.py` `resolve_world_time_context()` $O(n)$ `[:500]` 雙城 DST、嚴排營業時間／航班／裸「時間」、護 Google Maps `/@lat,lng,15z`、未知地名 Fail-Open 不退 `trip_dest`（註記無標點連寫中文未知城＋次意圖如「現在幾點？烏蘭巴托天氣」屬已知零 I/O 正則邊界）。
- **AD-330（C4 雙入口假日注入與 C2 Open-Meteo SSRF 硬化後端服務契約）**：`holiday_service.py` 線性日期抽取（`2020..2035`、`1..30` 天、無年份回空不猜）與雙優先序 `build_prompt_holidays_context()`（`generate-trip*` 優先讀 XML `<destination>`＋`pre_anchor` 座標保 `GB-SCT`/`GB-NIR`；`agents/research*` 優先讀題目國家＋前端過濾 `DEFAULT_FLIGHTS` 防 `"NRT"` 毒化）；`weather_service.py` 鎖定硬編碼 Open-Meteo HTTPS 白名單、`create_safe_client(follow_redirects=False)`、256KB 串流上限、256 格 30m LRU、$O(1)$ 閏安全歷史日、`10**400`/`10**5000` `OverflowError` 守衛與 `conftest.py` 離線測試隔離。
- **AD-331（全球自適應 Open-Meteo 前端天氣快取鍵統一契約）**：`frontend/lib/weather-api.ts` 統一 `timezone=auto&forecast_days=1`（AQI＋Ensemble）、`parseIsoYmdStrict`、`sanitizeAqiArray`、1h TTL＋跨午夜驅逐、`safe*StorageItem` 護無痕／滿配額，保格林威治 `lng=0` 與基多 `lat=0`（僅擋 `(0,0)`）；`frontend/lib/weather-location.ts` 統一 `itinerary-view.tsx` 與 `chat-widget.tsx` 座標解析（防小寫標題偷渡東京、`forecast.length > 0` 防空陣列毒化、`getFiveDayData?.()` 保單測相容）。
- **AD-332（純婉拒加行程雙路徑含附圖工具剝除與全模型懸空 `tool_config` 清理契約）**：`/api/chat`（必須獨立於 `if validated_image_data is None:` 之外以涵蓋附圖請求）與 `/api/chat/stream` 命中純婉拒加行程時，同步剝除 `add_itinerary_item`、移除 `geo_prompt` 卡片指引並阻斷 `intercepted_json` 合成派發（保留刪除／記帳與混合正向條款）；`model_manager.py` 導入 `_TOOLS_UNSET` 並於 `sanitize_config_for_model`（涵蓋未知模型 `not caps` 與已知模型雙路徑）清 `tools=[] → None` 與懸空 `tool_config`。
- **AD-333（Realtime 有界佇列＋單調 Epoch ABA 防線、DO 延後決議、鎖定 `maplibre-gl@6.22.0` 與 Next.js 16 `'use cache'` 分享頁契約）**：
  - `useTripRealtime.ts` 拔除洩漏 `fallbackChannel`，改以有界 TTL `queueMap`（32 trips / 20 items / 30s）＋單調 `epochMap` ＋ `isAttachmentActive`/`isEffectActive` 封堵 ABA 雙派發、重入排空與飛行中 `detach()` 殭屍復活；**明確決議旅遊低頻協同續用 \$0 Supabase Realtime（200 萬則/月）＋ Postgres 行鎖 ＋ `agent_fallback_tasks`，延後 \$5+/月且具雙腦同步風險之 Cloudflare Durable Objects**。
  - **刻意鎖定 `maplibre-gl@6.22.0` 並同步於 `dependabot.yml` 隔離 `react-map-gl`**：`6.23.1` 僅發布數日且 0 CVE，避免強迫全站用戶重抓 506KB `sw.js` Worker 並防 `react-map-gl 8.2.0` 回歸。
  - `share/[shareCode]/page.tsx` 改純伺服端 `getServerApiHost()`、外層 `PUBLIC_ID_REGEX` 短路（實測非法碼擊穿 `2 → 0` **-100%**）、`'use cache'` 顯式 `60/60/3600` 與 404 `10/10/30`、`8000ms` 逾時（容忍 Cloud Run 冷啟）、429/5xx/髒資料 `throw` ＋ `error.tsx` `router.refresh()` ＋ `noindex`（實測 10 人/分請求 `20 → 1` **-95%**；凍結檔 `PublicTripView.tsx` 0 異動）。
- **AD-334（零依賴 `[n]` Markdown 引用膠囊與手動黃金 Eval 契約）**：`frontend/lib/citation-markdown.ts` 採 `unified@11` 標準 `[remarkCitationChips, { sources }]` tuple 跳過 `code`/`link`/`html`、前置 `^https?:\/\/` 與 raw authority 封殺 `@`/控制字元、以 `WeakMap` 快取維持 `chat-widget.tsx`/`DeepResearchCard.tsx` React Compiler `err=0` 與 `rel="noopener noreferrer"`；`backend/scripts/eval_golden_chat.py`（36 題）嚴格限定手動 CLI 絕不進 CI。
- **AD-335（Supabase Wave 4.4 9 表 RLS InitPlan 整併、實表外鍵校對與安全衛生契約）**：Supabase DDL/RLS 遷移必先查 `pg_constraint` 核實真實欄名（攔下 `fk_expenses_user` 實為 `expenses.created_by` 非 `user_id`）並跑 `BEGIN ... ROLLBACK` 4 角色驗證；9 表統一 `TO authenticated` ＋ `(SELECT auth.uid())`、單動作單策略、不動 `public.users` GRANT、`pg_net`、`agent_fallback_tasks`、`push_subscriptions`（現表 `0–2,776` 列當下體感 `<1ms`，屬 10–100x 未來擴容與萬列級 RLS 50–90% CPU 節省地基）；同步固化 `capsules.py` 移除 `status=="public"`（保 `"SYSTEM"`）與 `cloudinary.py` `uid:<sha256[:24]>`。
- **AD-336（Partner `/pt/[slug]` 動態台北日期、`https:`-only 圖閘、SSOT Sitemap 與邊緣匿名 `sid` 契約）**：`partner_trips.py` 必採 `safe_get_zoneinfo("Asia/Taipei")`＋`calculate_trip_days(trip_meta, max_item_day=max_day)` 動態寫入當日日期（不改母版與 `already_claimed`、零 PII 日誌）；`registry.ts` `toSafePartnerImageUrl` 強制 `https:`-only 符 CSP `img-src https:`、`PartnerVenueView.tsx` 實作 `heroImageUrl`/`step.imageUrl`/`priceLabel` 渲染＋`failedImageUrls`＋`referrerPolicy="no-referrer"`；`PartnerOfferSheet.tsx` 禁 `uppercase tracking-[0.18em] PREVIEW`；`sitemap.ts`/`page.tsx` 共用 `getIndexablePartners()` SSOT（零 `new Date()` 護 PPR）；`edge-shield/worker.js` 與 `telemetry.ts` 導入選配 16 碼匿名 hex `sid`（寫 `blobs[4]`、IAB `try/catch` 回退、維持零 `TextDecoder`/零具名 `export`），**發佈必先 `wrangler deploy` 驗 `sid` 再推前後端**。

---

### 🔴 Technical Debt & Backlog Reconciliation（全 8 筆 `2026-12-25` 歷史 `DEBT-*` 精確對帳）

#### 1. `2026-12-25` 日報 8 筆歷史 `DEBT-*` 逐一結案對照表

| 歷史 `DEBT-*` ID | 最新狀態 | 結案提交與實據 | 殘餘項／備註 |
| :--- | :---: | :--- | :--- |
| **`DEBT-B2-INFRA-AND-DEPS-01`** | **`[RESOLVED]`** | `c3a3226` / `dacc5ee` / `7db91d6` | 雙容器、雙 Edge JWT、PR `#54`/`#55`、`@serwist/next`、UUID 守門、4 計時測試去抖動、以及末尾 3 衛生項（`push/SKILL.md` CodeQL、`cloudinary.py` SHA-256、`main.py` 婉拒剝除）已 **100% 結案**。 |
| **`DEBT-WORLD-TIME-PIPE-01`** | **`[RESOLVED]`** | `488b86f` | `resolve_world_time_context()` 0ms 雙端全通＋中性思考氣泡＋110 項測試全綠。 |
| **`DEBT-WEATHER-CHAT-CONTEXT-01`** | **`[RESOLVED]`** | `488b86f` / `4931a53` | 全球自適應 `weather-api.ts` ＋ 共用 `weather-location.ts` ＋ SSRF 硬化 `weather_service.py` ＋ 顯式時區測試全綠。 |
| **`DEBT-DB-MCP-AND-LEDGER-RESIDUAL-01`** | **`[RESOLVED]`** | `488b86f` / `7db91d6` | Supabase 全部效能 `WARN` 清零（`unindexed_fk 4→0`, `initplan 18→0`, `multi_perm 16→0`）、`/api/oauth/token` 60/min 限流＋`Basic \t` 落地、安全帳本 53 筆歷史開放項清零（`0 verified/unresolved`）；`pg_net`、`mcp` HTTP `200/-32000`、無伺服端 `jti` 黑名單表均屬刻意設計保留。 |
| **`DEBT-SEARCH-AND-HOLIDAYS-P2-01`** | **`[PARTIALLY RESOLVED]`** | `488b86f` | C3 搜尋去重與 C4 雙入口假日注入皆已上線；**餘項**：`tabidachi-search-proxy` 選配補入免費 `TAVILY_API_KEY` / `FIRECRAWL_API_KEY`（現行僅設 `PROXY_SECRET`）。 |
| **`DEBT-LONG-TERM-PLATFORM-01`** | **`[PARTIALLY RESOLVED]`** | `7db91d6` | ① `share/[shareCode]` `'use cache'` 與 ② `[1]` 引用膠囊＋36 題手動 Eval 已上線；**餘項**：③ Cloudflare Durable Objects 明確 Defer（續用 \$0 Supabase Realtime＋Postgres 行鎖）；④/⑤ 假日實機肉眼抽檢與 12/24 17 目標選配複審續留。 |
| **`DEBT-GEMINI-CACHE-PREFIX-02`** | **`[OPEN]`** | — | Cloud Run 線上目前僅累積 `n=2` 單輪樣本，待累積 `>= 30` 筆多輪 `gemini-*` 樣本（濾除 Gemma）後再評估不拆除隨機 `salt` 前提之系統指令前綴分層。 |
| **`DEBT-REACT-COMPILER-SECONDARY-02`** | **`[OPEN]`** | — | 實掃 `HEAD = 488b86f` 全前端 `270` 檔：核心 8 檔與 `/pt/*` 全 `err=0`，剩餘次要元件為 **Wave 4.5 四批次 `54` 檔 / `59` 函式 / `94` 事件**（詳見下方清冊）；另續留備忘：`chat-widget.tsx` `readSavedChatPosition` 若未來未登入即渲染須改 `useSyncExternalStore`。 |

#### 2. Wave 4.5 次要元件 React Compiler 四批次精準清冊（`54` 檔 / `59` 函式 / `94` 事件，66% 為 `try/finally`）
- **Batch 1（8 檔 / 30 事件 — 高 ROI）**：`TripSettingsView.tsx` (6)、`TripDialogs.tsx` (5)、`profile-view.tsx` (5)、`ActivityEditModal.tsx` (3)、`TripCoverMenu.tsx` (3)、`info-view.tsx` (3)、`tools-view.tsx` (3)、`timeline-card.tsx` (2)。
- **Batch 2a（10 檔 / 20 事件）**：`session-reauth-modal.tsx`、`expense-dialog.tsx`、`AiImportTripWizard.tsx`、`EditableDailyAIReview.tsx`、`LocationEditDialog.tsx`、`MultiDayMasterMap.tsx`、`PolaroidCapsuleModal.tsx`、`ledger-client.tsx`、`poi-search.tsx`、`POIDetailDrawer.tsx`（各 2 事件）。
- **Batch 2b（3 檔 / 6 事件 — ESLint Suppression 專項，嚴禁盲刪註解）**：`day-map.tsx`（`#L244, L535`）、`FullscreenMapModal.tsx`（`#L281`）、`ActuaryDialogCard.tsx`（`#L79`），須改 React 19 `useEffectEvent` 或穩定 `useRef` 並加防無限重打測試。
- **Batch 3（33 檔 / 38 事件 — 長尾 Hooks 與 1-event 元件）**：5 支 2-event Hooks/Lib ＋ 28 支 1-event 檔，並順手**移除 0 生產呼叫死碼 [frontend/components/ui/zen-renew.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/ui/zen-renew.tsx)**。

#### 3. 本期新增維運與產品待辦備忘
- **Dependabot PR `#56`–`#65`（10 筆，開於 `2026-12-27T16:01Z`）**：全數基於 `7db91d6`（比 `4931a53` 早 10 分鐘）觸發 UTC 跨午夜天氣測試假紅燈；後續審查必先 `@dependabot rebase` 至 `4931a53` 排除假紅燈，並獨立評估 `#64`（`maplibre-gl 6.23.1`，會撞 `6.22.0` Worker 哨兵）與大版本升級（`typescript 7.1.2`、`eslint 10.17.0`、`framer-motion 15.0.3`、`jsdom 31.3.0`、`@testing-library/jest-dom 8.0.0`、`html2canvas-pro 2.6.9`、`react-zoom-pan-pinch 4.4.0`、`@types/node 26.6.12`、`dotenv 18.0.10`）。
- **Option B 主站離線現場工具**：規格已歸檔於 [in-trip-taxi-and-dining-card-spec.md](file:///d:/Project/tabiji/travel-pwa/docs/specs/ui/in-trip-taxi-and-dining-card-spec.md)，待人類拍板啟動。
- **浮暮外部實務進度**：詳見 [2026-12-27-partner-pivot-and-gov-grant-addendum.md](file:///d:/Project/tabiji/travel-pwa/docs/research/business_strategy/2026-12-27-partner-pivot-and-gov-grant-addendum.md) §3.3（實景照／營業優惠拍板、iOS/IAB 真機驗收、CF Read Token、U-start 商號身分核對）。

---

### 🛡️ Failed Paths

- **FP-214（Ubuntu GitHub CI UTC 跨午夜裸 `date.today()` 失敗與連帶 Dependabot `#56`–`#65` 假紅燈陷阱）**：`test_weather_service_and_chat_context.py` 5 處使用裸 `date.today()`，本機 UTC+8 白天全綠，推上 Ubuntu UTC CI 於 `16:00–23:59 UTC`（台北 `00:00–07:59`）立即因 UTC 落後台北一天失敗（`4931a53` 改為顯式 `ZoneInfo("Asia/Taipei")` / `Asia/Seoul` / `UTC` 根治），並連帶讓早 10 分鐘基於 `7db91d6` 開單之 Dependabot PR `#56`–`#65` 集體出現跨日假紅燈。
- **FP-215（Phase 3 多項式 ReDoS、`10**400` `OverflowError`、Edge 根路徑 200 誤跳維基與 Google Maps URL 誤攔陷阱）**：`holiday_service.py` 舊 `_XML_DEST_TAG_RE` 遇 16KB 未閉合 XML 觸發多項式 ReDoS；`weather_service.py` 遇 `10**400`/`10**5000` 大整數拋 `OverflowError`/`ValueError`；`web_search_engine.py` 若只判 `status_code == 200` 會把 Edge 根路徑 `{"status": "..."}` 誤判已完整檢索而錯殺 Tier 4 維基；`temporal_service.py` 須保護 Google Maps `/@lat,lng,15z` 與排除航班／營業時間問句，且 `mcp.py` 攔截 `Basic \t` 必回 2-tuple `(True, None)` 防解包 500。
- **FP-216（`/api/chat` 附圖分支繞過純婉拒剝除、`not caps` 殘留 `tool_config` 與漏關 `geo_prompt`/`intercepted_json` 陷阱）**：Round 1 Sentinel 抓出 `/api/chat` 將 `tools=[] → None` 與 `_is_pure_decline_add_itinerary` 縮排於 `if validated_image_data is None:` 內，使附圖婉拒繞過剝除或外洩空 `tools=[]`；`model_manager.py` `sanitize_config_for_model` 若漏清理 `not caps` 分支會殘留懸空 `tool_config`；且僅刪 `add_itinerary_item` 工具卻漏關 `geo_prompt` 與 `intercepted_json` 仍會合成卡片。
- **FP-217（`useTripRealtime.ts` ABA 雙派發／飛行中 `detach()` 殭屍佇列復活與單測直連外網 CDN 抖動陷阱）**：Round 1 Sentinel 抓出 `setSubscribed()` 未驗通道身分與單調 `epoch` 會在晚到回呼洩漏 `statusMap`、相同 Supabase 通道實例重用（ABA）致 `channel.on("broadcast")` 雙重派發、飛行中 `broadcast()` 遇 `detach()` 回落 `queueMap` 復活殭屍佇列；另 `trip-days-and-picker.test.tsx` 漏 mock `@/lib/currency` 曾導致單測直打 `cdn.jsdelivr.net` 觸發超時抖動。
- **FP-218（Next.js 16 `'use cache'` 省略 `stale`/`expire` 負快取、`2500ms` 短於冷啟與 `unified@11` 非 tuple 靜默 0 膠囊陷阱）**：`'use cache'` 若省略 `stale`/`expire` 會繼承 `INFINITE_CACHE` 或預設 300s `stale` 讓 404 長留負快取；`AbortSignal.timeout(2500)` 短於 Cloud Run `minScale=0` 3–5s 冷啟動（必調高至 `8000ms`）；`unified@11` remark plugin 若未以 `[remarkCitationChips, { sources }]` 標準 attacher tuple 掛載會靜默產出 0 顆膠囊；`weather-api.ts` `!lat || !lng` 會誤殺格林威治 `lng=0` 與基多 `lat=0`。
- **FP-219（憑計畫書臆測外鍵欄名漏查 `pg_constraint` 陷阱）**：Wave 4.4 計畫書一度誤寫 `fk_expenses_user` 欄位為 `expenses.user_id`，實表查 `pg_constraint` 與 `BEGIN ... ROLLBACK` 才即時攔截真實欄位為 **`expenses.created_by`**，避免正式遷移失誤；且 `private.is_trip_creator()` 已涵蓋 `user_id`/`created_by`，不應重複跨表 `EXISTS`。
- **FP-220（Windows PowerShell 5.1 CodeQL 門禁 Fail-Open、Sentinel `runner.py` 24KB stdin 截斷與無本機 Docker 揭露陷阱）**：PowerShell 5.1 缺 `gh` 時殘留 `$LASTEXITCODE=0` 且 `[int]$null == 0` 會令 CodeQL 門禁靜默放行（Round 1 `CONFIRMED`，改 `Get-Command`＋`$global:LASTEXITCODE=1`＋`\A[0-9]+\z` 根治）；`runner.py` 單目標總 prompt 逾 24KB 走 Windows stdin 會遭截斷致 `INCONCLUSIVE`（須切片 `<22KB` 並對高負載目標重試）；無本機 Docker 環境之 Dockerfile 修改須明確揭露靜態／Moby 模擬邊界。
- **FP-221（`/pt/fumu` 靜態過期日、`parse_trip_date_span` 截斷多日母版、`http:` 撞 CSP、`uppercase PREVIEW` 違 `kill-ai-slop`、`sid` 部署顛倒全 400 與 `telemetry.ts` ID 漂移陷阱）**：`partner_trips.py` 靜態 `"2026-12-25"` 令新客領到已結束 `AFTER_TRIP`，且單用 `parse_trip_date_span` 會截斷缺 `end_date` 之多日母版（改 `calculate_trip_days`）；`toSafeExternalHref` 允 `http:` 會撞 CSP `img-src https:`；`PartnerOfferSheet` 殘留 `tracking-[0.18em] uppercase PREVIEW` 違 `kill-ai-slop #08/#35`；`types.ts#L47` 實為 `step.imageUrl` 非 `photoUrl`；先推前端 `sid` 再部署 `edge-shield` 會令舊 Worker 回 `400 UNEXPECTED_KEYS`；且 `findings_telemetry_retry.json` 回傳裸檔名 `"frontend/lib/partners/telemetry.ts"`，登錄台帳必正規化為帶冒號 canonical ID。

---

### 🎯 Next Steps
1. **確認雙聊天室資產已 100% 固化（零流失）**：本輪已完成兩份不可變日報、Auto Dream 2.0 領域注入、`.agents/memory.md`（`<=80` 行）同步、商業轉向與 6 大政府補助增補（含 U-start 116 年 80 萬紅線）、Option B 規格書與安全帳本 `703` 目標（`0` 未解）驗證；若要保留浮暮原始點陣 Logo（`media_1798215727417_8cc050d0.jpg`），請手動另存於專案外本機設計夾（**嚴禁入 `frontend/public/`**），待提交推送後 Chat A 與 Chat B 雙聊天室即可 100% 安全刪除。
2. **後續開發與維運優先序**：
   - **短期維運**：對 Dependabot PR `#56`–`#65` 執行 `@dependabot rebase` 消除跨午夜假紅燈，逐案審查主版本升級與獨立保留 `#64 (maplibre-gl 6.23.1)`。
   - **高價值產品推進**：拍板啟動 **Option B**（[in-trip-taxi-and-dining-card-spec.md](file:///d:/Project/tabiji/travel-pwa/docs/specs/ui/in-trip-taxi-and-dining-card-spec.md)），將離線司機卡與四語指讀溝通卡反哺 Tabiji 主站 C 端。
   - **中長期觀測與優化**：推進 Wave 4.5（54 檔 React Compiler 慢收＋移除 `zen-renew.tsx`）、累積 `>=30` 筆多輪 `gemini-*` 樣本評估 `DEBT-GEMINI-CACHE-PREFIX-02`、以及視需要補入 `tabidachi-search-proxy` 免費搜尋 Key。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-PS51-FAILCLOSED-CODEQL-AND-ZERO-UNRESOLVED-LEDGER-01",
    "title": "Windows PowerShell 5.1 Fail-Closed CodeQL 門禁與安全帳本 0 未解守恆契約 (AD-328)",
    "content": ".agents/skills/push/SKILL.md 執行 AD-311 CodeQL 開放告警檢查時必採 Windows PowerShell 5.1 嚴格 fail-closed 語法：前置 Get-Command gh、預置 $global:LASTEXITCODE = 1、檢查 -not $? -or $global:LASTEXITCODE -ne 0、以 ($out | Out-String).Trim() 轉純量並嚴驗 -notmatch '\\A[0-9]+\\z' 與 -ne '0'，杜絕缺 gh 時舊 $LASTEXITCODE=0 搭 [int]$null==0 靜默放行。docs/security/security-coverage-ledger.json 自 7db91d6 起達成 0 verified/unresolved（現 703 targets），任何新增審計須維持 0 未解與 validate_security_ledger.py 數學守恆。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-TRACK-C-WORLD-TIME-EDGE-DEDUP-AND-OAUTH-RATELIMIT-01",
    "title": "Track C 0ms 世界時間、結構化 Edge HTTP 200 搜尋去重與 /api/oauth/token 限流契約 (AD-329)",
    "content": "backend/routers/mcp.py POST /api/oauth/token 必掛 @limiter.limit('60/minute', key_func=get_public_ip_rate_limit_key)（429 + no-store + Retry-After）並於 _parse_basic_auth_client_id 遇 Basic \\t 回傳 2-tuple (True, None) 拒收，嚴禁更動 /api/mcp HTTP 200/-32000 契約。backend/services/web_search_engine.py 必驗證 Cloudflare Edge HTTP 200 具 results list + 非空 source + valid_dict_items > 0 始於生產跳過重複 Tier 4 維基，同時保留 5xx/畸形 200 兜底與 _search_cloudflare_edge monkeypatch 相容。backend/services/temporal_service.py resolve_world_time_context() 採 O(n) [:500] 支援雙城 DST 時差、嚴排營業時間/航班/裸「時間」、保護 Google Maps /@lat,lng,15z、未知城市 Fail-Open 不誤退 trip_dest，並同步接通 /api/chat 與 /api/chat/stream。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-C4-PROMPT-HOLIDAYS-AND-C2-OPEN-METEO-SSRF-01",
    "title": "C4 雙入口假日注入與 C2 Open-Meteo SSRF 硬化後端服務契約 (AD-330)",
    "content": "backend/services/holiday_service.py extract_date_range_from_text() 採線性 O(n) 嚴驗 2020..2035 與 1..30 天（無 4 碼西元年回 None 不猜測）；build_prompt_holidays_context() 分流優先序：generate-trip* 優先讀 XML <destination> 並藉 pre_anchor 座標保留 GB-SCT/GB-NIR，agents/research* 優先讀題目國家並由前端濾除 DEFAULT_FLIGHTS 佔位航班防 NRT 毒化。backend/services/weather_service.py 硬編碼 Open-Meteo HTTPS 白名單、create_safe_client(follow_redirects=False)、256KB 串流上限、256 格 30m LRU、O(1) 閏安全歷史日、10**400/10**5000 OverflowError 守衛，並於 conftest.py 預設離線隔離。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-GLOBAL-ADAPTIVE-WEATHER-API-AND-LOCATION-SSOT-01",
    "title": "全球自適應 Open-Meteo 前端天氣快取鍵統一契約 (AD-331)",
    "content": "frontend/lib/weather-api.ts 全面採用全球座標自適應 timezone=auto&forecast_days=1（AQI 與 Ensemble）、parseIsoYmdStrict Date.UTC 回驗、sanitizeAqiArray、1h TTL + 跨午夜日期比對驅逐、safe*StorageItem 防無痕 SecurityError/QuotaExceededError，並以 isValidWeatherCoord 保留格林威治 lng=0 與基多 lat=0（僅擋 Null Island (0,0)）。frontend/lib/weather-location.ts 統一 itinerary-view.tsx 與 chat-widget.tsx 座標與時區解析，根除小寫標題偷渡東京、以 res.ok + forecast.length > 0 防止空陣列毒化 24h/7d 快取、並以 getFiveDayData?.() 維護測試相容。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-DECLINE-TOOL-STRIPPING-AND-DANGLING-TOOL-CONFIG-01",
    "title": "純婉拒加行程雙路徑（含附圖）工具剝除與全模型懸空 tool_config 清理契約 (AD-332)",
    "content": "backend/main.py /api/chat（嚴禁縮排於 if validated_image_data is None: 內，確保附圖婉拒同樣受控）與 /api/chat/stream 命中 _is_pure_decline_add_itinerary 時，必同步剝除 add_itinerary_item、移除 geo_prompt 卡片指引並阻斷 intercepted_json 合成派發（保留 remove_itinerary_item/add_expense 與混合正向條款）。backend/services/model_manager.py 必導入 _TOOLS_UNSET 哨兵，並於 sanitize_config_for_model（涵蓋未知模型 not caps 與已知模型雙路徑）將空 tools=[] 正規化為 None 並清除懸空 tool_config。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-REALTIME-EPOCH-DO-DEFER-AND-SHARE-USE-CACHE-01",
    "title": "Realtime 有界佇列＋單調 Epoch ABA 防線、DO 延後決議、鎖定 maplibre-gl@6.22.0 與 Next.js 16 'use cache' 分享頁契約 (AD-333)",
    "content": "frontend/lib/hooks/useTripRealtime.ts 禁建未訂閱 fallbackChannel，採有界 TTL queueMap（32 trips / 20 items / 30s）＋單調 epochMap ＋ isAttachmentActive/isEffectActive 堵 ABA 雙派發、重入排空與飛行中 detach() 殭屍復活；旅遊低頻協同明確續用 $0 Supabase Realtime＋Postgres 行鎖＋agent_fallback_tasks，延後 $5+/月 Cloudflare Durable Objects。刻意鎖定 maplibre-gl@6.22.0 並於 dependabot.yml 雙排 maplibre-gl 與 react-map-gl（0 CVE 下免強迫重抓 506KB sw.js Worker 並避 8.2.0 回歸）。share/[shareCode]/page.tsx 必用純伺服端 getServerApiHost()、外層 PUBLIC_ID_REGEX 短路（-100% 非法擊穿）、'use cache' 顯式 60/60/3600 與 404 10/10/30、8000ms 逾時、429/5xx/髒資料 throw ＋ error.tsx router.refresh() ＋ noindex（10 人/分請求 -95%；不動 PublicTripView.tsx）。"
  },
  {
    "domain": "ios_ui",
    "type": "INVARIANT_RULE",
    "id": "INV-ZERO-DEP-CITATION-CHIPS-AND-MANUAL-EVAL-01",
    "title": "零依賴 [n] Markdown 引用膠囊與手動黃金 Eval 契約 (AD-334)",
    "content": "frontend/lib/citation-markdown.ts 實作零依賴 remark MDAST plugin，必以 unified@11 標準 [remarkCitationChips, { sources }] tuple 掛載、跳過 code/inlineCode/link/html 避免巢狀與誤轉、前置 ^https?:\\/\\/ 與 raw authority 禁 @/控制字元、以 WeakMap 快取與 rel='noopener noreferrer' + referrerPolicy='no-referrer' 接通 chat-widget.tsx 與 DeepResearchCard.tsx（維持 React Compiler err=0）。backend/scripts/eval_golden_chat.py（36 題）為純手動 CLI，嚴禁納入 pytest/CI 自動觸發。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-SUPABASE-WAVE44-RLS-INITPLAN-AND-FK-PARITY-01",
    "title": "Supabase Wave 4.4 9 表 RLS InitPlan 整併、實表外鍵校對與安全衛生契約 (AD-335)",
    "content": "凡 Supabase DDL/RLS 遷移必先查詢 pg_constraint 核實真實外鍵欄名（防計畫書臆測如 expenses.created_by 誤寫為 user_id）並於 BEGIN ... ROLLBACK 完成 anon/stranger/member/capsule 4 角色驗證始得 apply_migration。9 張核心表統一 TO authenticated ＋ (SELECT auth.uid()) InitPlan、單動作單策略消除 multiple_permissive_policies，絕不動 public.users GRANT、pg_net、agent_fallback_tasks 與 push_subscriptions。同步維持 capsules.py 移除 status=='public' 成員繞過（保 SYSTEM 示範隔離）與 cloudinary.py uid:<sha256[:24]> 脫敏限流鍵。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-PARTNER-PT-DYNAMIC-DATE-HTTPS-SSOT-AND-SID-01",
    "title": "Partner /pt/[slug] 動態台北日期、https:-only 圖閘、SSOT Sitemap 與邊緣匿名 sid 契約 (AD-336)",
    "content": "backend/routers/partner_trips.py 必採 safe_get_zoneinfo('Asia/Taipei') + calculate_trip_days(trip_meta, max_item_day=max_day) 動態覆寫領取當日日期（保多日母版、不動常數與 already_claimed、零 PII 結構化日誌）。frontend/lib/partners/registry.ts toSafePartnerImageUrl 強制 https:-only 符 CSP img-src https:；PartnerVenueView.tsx 渲染 heroImageUrl/step.imageUrl（非 photoUrl）/priceLabel 配 failedImageUrls 與 referrerPolicy='no-referrer'；PartnerOfferSheet 禁 uppercase tracking-[0.18em] PREVIEW；sitemap.ts 與 app/pt/[slug]/page.tsx 共用 getIndexablePartners() SSOT（0 new Date() 護 PPR）。cloudflare/edge-shield/worker.js 與 telemetry.ts 新增選配 16 碼匿名 hex sid 寫 blobs[4]（IAB try/catch 回退＋損毀自癒、維持 0 TextDecoder/0 具名 export），發佈必嚴守先 wrangler deploy 驗 sid 204 再推前後端。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-214",
    "title": "Ubuntu UTC CI 跨午夜裸 date.today() 失敗與連帶 Dependabot #56-#65 假紅燈陷阱 (FP-214)",
    "content": "test_weather_service_and_chat_context.py 5 處使用裸 date.today()，於台北時間 00:00-07:59（16:00-23:59 UTC）推上 Ubuntu UTC CI runner 時因 UTC 落後一天集體爆紅（4931a53 改顯式 ZoneInfo 根治），並連帶導致同時刻基於 7db91d6 開單之 Dependabot PR #56-#65 全線出現假紅燈（審查前必先 @dependabot rebase）。凡涉及跨時區日期之測試一律禁呼裸 date.today()。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-215",
    "title": "Phase 3 _XML_DEST_TAG_RE 多項式 ReDoS、10**400 OverflowError、Edge 根路徑 200 誤跳維基與 Google Maps URL 誤攔陷阱 (FP-215)",
    "content": "holiday_service.py 舊 _XML_DEST_TAG_RE 遇 16KB 未閉合 XML 觸發多項式 ReDoS；weather_service.py 遇 10**400/10**5000 大整數拋 OverflowError/ValueError；web_search_engine.py 若僅檢 status_code==200 會將 Edge 根路徑狀態 JSON 誤當已完整檢索而跳過 Tier 4 維基；temporal_service.py 須保護 Google Maps /@lat,lng,15z 與排除航班/營業時間；mcp.py _parse_basic_auth_client_id 攔截 Basic \\t 必回 2-tuple (True, None) 否則呼叫端解包拋 TypeError 500。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-216",
    "title": "/api/chat 附圖分支繞過純婉拒剝除、not caps 懸空 tool_config 與漏關 geo_prompt/intercepted_json 陷阱 (FP-216)",
    "content": "將 tools=[] -> None 正規化與 _is_pure_decline_add_itinerary 剝除置於 if validated_image_data is None: 內會讓多模態附圖請求繞過剝除或漏出 tools=[]；model_manager.py sanitize_config_for_model 若漏 not caps 未知模型路徑會殘留懸空 tool_config；僅剝 add_itinerary_item 工具卻未同步關閉 geo_prompt 卡片指引與 intercepted_json 合成派發仍會在串流末端生出卡片。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-217",
    "title": "useTripRealtime.ts ABA 監聽器雙派發／飛行中 detach() 殭屍佇列復活與單測直連外網 CDN 抖動陷阱 (FP-217)",
    "content": "useTripRealtime.ts setSubscribed() 未驗證通道身分與單調 epoch 會於晚到回呼洩漏 statusMap、於同實例通道重用（ABA）觸發 channel.on('broadcast') 雙重派發、並讓飛行中失敗之 broadcast() 在 detach() 後回落 queueMap 復活殭屍佇列；另 trip-days-and-picker.test.tsx 漏 mock @/lib/currency 會讓 Vitest 直連 cdn.jsdelivr.net 引發外網逾時抖動。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-218",
    "title": "Next.js 16 'use cache' 省略 stale/expire 負快取、2500ms 短於冷啟、unified@11 非 tuple 與 !lat||!lng 誤殺 0 度陷阱 (FP-218)",
    "content": "Next.js 16 'use cache' 省略 stale/expire 會繼承 INFINITE_CACHE 或預設 300s stale 讓 404 長留負快取；AbortSignal.timeout(2500) 短於 Cloud Run 3-5s 冷啟動必設 8000ms；unified@11 remark plugin 未以 [plugin, options] 標準 tuple 傳入會靜默產出 0 顆引用膠囊；weather-api.ts 以 !lat || !lng 檢核座標會誤殺格林威治 lng=0 與基多 lat=0。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-219",
    "title": "憑計畫書臆測外鍵欄名漏查 pg_constraint（fk_expenses_user 實為 created_by 非 user_id）陷阱 (FP-219)",
    "content": "Supabase Wave 4.4 規劃階段曾誤假設 fk_expenses_user 指向 expenses.user_id，實表查 pg_constraint 與 BEGIN ... ROLLBACK 驗證即時揭露真實欄位為 expenses.created_by，且 private.is_trip_creator() 已涵蓋 user_id/created_by 不應重複跨表 EXISTS。任何 DDL 必先查系統目錄實表驗證再落庫。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-220",
    "title": "PS 5.1 CodeQL 門禁缺 gh Fail-Open、Sentinel 24KB stdin 截斷與無本機 Docker 靜態邊界陷阱 (FP-220)",
    "content": "Windows PowerShell 5.1 缺 gh 時 $LASTEXITCODE 殘留 0 且 [int]$null==0 會使 CodeQL 門禁 fail-open（必加 Get-Command + $global:LASTEXITCODE=1 + \\A[0-9]+\\z）；Sentinel runner.py 單目標 prompt 逾 24KB 走 Windows stdin 會遭截斷致 INCONCLUSIVE（須切片 <22KB 並重試逾時目標）；無本機 Docker 環境之 Dockerfile 修改須補 Moby patternmatcher 模擬並於報告透明揭露。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-221",
    "title": "/pt/fumu 靜態過期日、多日截斷、http: 撞 CSP、PREVIEW 違規、sid 部署顛倒 400 與 telemetry.ts ID 漂移陷阱 (FP-221)",
    "content": "partner_trips.py 靜態日期 2026-12-25 令新客領到 AFTER_TRIP，單靠 parse_trip_date_span 會截斷缺 end_date 之多日母版（改 calculate_trip_days）；toSafeExternalHref 允 http: 違 CSP img-src https:；PartnerOfferSheet 殘留 tracking-[0.18em] uppercase PREVIEW 違 kill-ai-slop #08/#35；types.ts 實欄名為 step.imageUrl 非 photoUrl；未先 wrangler deploy 即推前端 sid 會遭舊 edge-shield 回 400 UNEXPECTED_KEYS；且重試 findings 回傳裸檔名 telemetry.ts，歸檔台帳必正規化為帶冒號 canonical ID。"
  }
]
```
