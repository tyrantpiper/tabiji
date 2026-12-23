# 📅 Daily Report - 2026-12-23 (`gemini-decision-2` 全棧升級與多模態路由、批次加卡 4 層根治與帶書籤滾動記憶、CodeQL `#182–#200` 歸零、串流延遲 ✕ 503 風暴極速容錯、9 關實機五雲驗證與 `final_first_chunk_ms` 原子對齊)

> **時間範圍**: `2026-12-17 01:51 ~ 2026-12-23 12:37` (UTC+8，接續 [2026-12-17-daily-report.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-17-daily-report.md) 提交 `4ddde0f` 之後，涵蓋 GitHub Code Scanning 16 告警清零、`gemini-decision-2` 全倉評估與 P0–P3 升級、獨立回溯審查與真實 A/B 體感對照、`18:15–18:19` 批次加行程五雲 Bug Hunt 與 4 層修復、Security Sentinel R1–R7（36 標的）與 `stream_latency_503` R1–R2（8 標的）沙盒攻防、雙波五雲有序發布、CodeQL `#198–#200` 即時修復、`22:02–22:09` 串流降級與 503 風暴加速工程、9 關真實 Chrome F12 ✕ 五雲日誌 1 對 1 實測、正式庫孤兒範例行程精準清理、以及工作區 2 筆收尾修復)
> **Git 確定性增量 (`4ddde0f..f147cb8`, 6 Commits + 2 筆本地未提交收尾變更)**:
> - `7145195` (`2026-12-17 07:58`): `test(security): use strict URL hostname checks in search-proxy sentinel to resolve CodeQL #183-#197`
> - `3eafbad` (`2026-12-21 19:19`): `feat(ai,trips): upgrade Decision API to gemini-decision-2 with multimodal routing, 4-layer batch guards, and 2A atomic locks`
> - `7fbf7bc` (`2026-12-21 19:25`): `feat(frontend): harden O(N) review metrics parser, batch POI cards, rolling chat memory, and AI import handoff`
> - `86cdb8c` (`2026-12-21 19:25`): `docs(security): archive gemini-decision-2 R1-R7 Sentinel report, candidates, synced patch, and ledger (575 targets)`
> - `5d6dc24` (`2026-12-21 19:53`): `fix(security): remove geocode PII clear-text logs and chat missing-key taint flow (CodeQL #198-#200)`
> - `f147cb8` (`2026-12-22 00:45`): `perf(ai,poi): optimize stream latency and harden 503 failover`
> - **Diff 統計 (`4ddde0f..HEAD`)**: `62 files changed, +23,086 insertions / -848 deletions`
> - **本地尚未提交收尾異動（待下輪確認後推送 Cloud Run，Vercel 自動跳過）**: `2 files changed, +592 insertions / -6 deletions`（[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) `+19/-4` 補齊 `final_first_chunk_ms` 與切換前原子重置；[backend/tests/test_stream_latency_and_503_resilience_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_stream_latency_and_503_resilience_sentinel.py) `+573/-2` 補齊斷線／多跳重置測試並修復 `_MockAsyncStream` `Pyrefly(bad-raise)`）
> **全棧 Quality Gate 與五雲線上實測結果 (`2026-12-23` 含本地收尾異動實跑驗證)**:
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`583 targets`** 數學守恆 (`301 remediated, 53 verified/unresolved, 229 dismissed/safe`, `RC=0`) ✅
> - **Security Sentinel (`agy.exe --sandbox`)**:
>   - `gemini_decision2`（R1–R7d）：**`36 targets == 9 REMEDIATED + 27 DISMISSED + 0 INCONCLUSIVE`**（累計 Phase 0＋R1–R7 攔截並清零 48 項真實缺陷），報告歸檔於 [security_sentinel_report_2026-12-17_gemini_decision2.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-17_gemini_decision2.md) ✅
>   - `stream_latency_503`（R1–R2＋Pass 2）：**`8 targets == 4 REMEDIATED + 4 DISMISSED + 0 INCONCLUSIVE`**（累計攔截 9 項直播與併發阻塞缺陷），報告歸檔於 [security_sentinel_report_2026-12-21_stream_latency_503.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-21_stream_latency_503.md) ✅
> - **Backend Gates**: `pytest -q` **`1,799 passed, 5 skipped, 0 failed`**（`154.51s`, `PYTEST_EXIT=0`）✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings)、`npx vitest run` **`153/153 files / 1,498 passed, 4 skipped`**（`24.19s`, `VITEST_EXIT=0`）✅
> - **GitHub Actions & Security Live Audit（`gh` 實查 `2026-12-23`，線上基準 `f147cb8` / `5d6dc24`）**: `CI`、`Deploy Backend to Cloud Run`、`CodeQL` 全綠；**Code Scanning `0 open`**（`#182` false positive、`#183–#197` 15 筆轉 Fixed、`#198–#200` 3 筆轉 Fixed）、**Secret Scanning `0 open`**；**Dependabot `1 open`**（`#128` `vite` **`critical`**, `development` scope）；**Open PRs**: 既有 `#50`/`#51` 已於 `12/22` 由 Dependabot 關閉取代，現行開放 **PR `#52`**（`google-genai >=3.12.0`, CI PASS）、**PR `#53`**（`rapidfuzz >=4.0.1`, CI PASS）、**PR `#54`**（`npm-dependencies` 27 套件, Frontend Vitest FAIL）✅
> - **五雲正式環境實機驗證（`12/21` 上線複測 ＋ `12/23` 9 關真實 Chrome F12 ✕ 五雲日誌 1 對 1 對照，`https://www.tabijiapp.com/`）**:
>   - **Cloud Run (`antigravity-backend-00283-wck`, `f147cb8`, 100% 流量)**: `severity>=ERROR == 0`；`12/21` 上線複測證實咖啡廳遇 Overpass 502 由 `4.04s→1.04s`、5 分鐘快取 `1ms` 命中、批次加卡 `1.43s` 實吐 `["北海道神宮", "六花亭 圓山店"]`；`12/23` 9 關 Chrome F12 實測中 Gate 2(a) 實戰遇 Google 真實 503，合規送 `event: reset` 並以 **`2ms`** 秒切 `gemini-3.1-flash-lite` 完賽，且 **20s 軟排尾**使 3.5s 後背景記憶萃取自動避開故障模型一次成功、20s 後自動恢復；偏好記憶搜尋並行匯合 `+1.3ms`/`+0.7ms`（`0ms` 體感負擔）、300s 暖快取純聊 `pre_stream_ms=187ms`/`0.85s` TTFT、UI 刪除偏好 `<60s` 即時 `0` 殘留；Gate 4(b)「兩個都加入」`2.09s` 實吐 `北海道神宮＋圓山公園` 2 張卡、Gate 5 婉拒「這兩個先不加入」`0` 卡片 ✅
>   - **Vercel (`dpl_5zhN4ohiVUMzQdd3QiiacsD5mFuK`, `5d6dc24`, `READY`)**: `f147cb8` 純後端提交由 `ignoreCommand` 自動跳過打包；正式站 `readyState=complete`、`brokenImgs=0`、`swControlled=true` ✅
>   - **Supabase (`oudnkmigfueuyvxqpqwn`)**: Security Advisors **`0 ERROR`**；實測期間 `0` 應用錯誤；測試後殘留之 1 筆 0 成員 `SYSTEM` 範例行程（「3 天台北範例行程」＋ 12 景點）已完成本地受 `.gitignore` 保護之脫敏備份並精準歸零，真實用戶與測試池 100% 完好 ✅
>   - **Cloudflare 4 Workers & Cloudinary**: `edge-shield`、`poi-service`、`cloudinary-proxy` 全 `0` 錯誤（圖片二次命中 `HIT`：`image/avif` `760ms→33ms`、`image/webp` `437ms→25ms`；首頁因 `sw.ts#L103-L114` 攔截使頁面層 F12 隱藏 `cf-cache-status`，邊緣快取實際 100% 命中；`.svg` 回 `415`、未授權 `/api/poi/all` 回 `401`）；`search-proxy` `0` 崩潰（實測確認 `ddgStatus=202` 佔 7/11 為免費無 Key 搜尋拖至 8s 唯一主因）✅

---

## 1. 工程與檔案異動總覽

1. **GitHub Code Scanning `#182–#197` 歸零（`7145195`）**：
   - 經 `gh api` 與 SARIF 資料流實證確認 `#182`（`model_manager.py:1870` 變數更名 `api_key -> clean_key` 觸發既有誤報 `#101` 指紋重開）為高熵 API Key 記憶體鍵值誤報並標記 `false positive`；於 [frontend/\_\_tests\_\_/five-clouds-waves-1-to-3-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/five-clouds-waves-1-to-3-sentinel.test.tsx) 新增 `parseRequestUrl()` 與 `isHttpsHost()` 取代 18 處寬鬆 `.includes(...)`，15 筆測試告警自動轉 `Fixed`。
2. **`gemini-decision-2` 全棧升級、多模態路由、批次加卡 4 層防線與 `2A` 全鎖隔離（`3eafbad`、`86cdb8c`、`5d6dc24`）**：
   - 新增 [backend/services/decision_client.py](file:///d:/Project/tabiji/travel-pwa/backend/services/decision_client.py)，統一封裝 `v1beta /v1beta/decisions` 呼叫（接收呼叫端 `genai_client` 保護單測鉤子、停用 Speakeasy 30s 重試、絕不呼叫 `record_model_error`、`clamp_unit_prob`/`clamp_finite_float` 數值守衛、`emit_decision_fallback_log` 無 PII 降級日誌）；[backend/utils/ai_config.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/ai_config.py) 新增 `_VALID_DECISION_MODEL_RE`、`get_decision_model()` 與 `is_decision_model_source()` 支援環境變數 `DECISION_MODEL` 零部署秒退。
   - [backend/services/intent_router.py](file:///d:/Project/tabiji/travel-pwa/backend/services/intent_router.py)、[backend/utils/deps.py](file:///d:/Project/tabiji/travel-pwa/backend/utils/deps.py)、[backend/services/geocode_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/geocode_service.py)、[backend/services/model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py)、[backend/services/poi_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/poi_service.py)：升級意圖路由與多模態附圖分流（`has_image=True` 繞過 Stage 1 短路）；新增純本地 HS256 `get_optional_verified_user` 讓串流聊天零阻塞接通個人偏好；地圖判國改標題優先串行＋512 筆 LRU＋`<=0.65s` 標題子預算＋`ContextVar` 認證短路，並於 `5d6dc24` 移除 `sanitized[:40]` 與原始例外字串日誌清零 CodeQL `#198/#199`；Gemma 工具轉譯改依實際呼叫端 `safe.tools` 扁平化並不可變清理懸空 `tool_config.function_calling_config`；`poi_service.py` 補 `"cafe"` 四表映射且 Photon 回退改雙階段關鍵字優先與正規化英文 `term` 重試。
   - [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)、[backend/services/stream_sanitizer.py](file:///d:/Project/tabiji/travel-pwa/backend/services/stream_sanitizer.py)、[backend/routers/ai.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/ai.py)、[backend/routers/trips.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py)、[backend/services/memory_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/memory_service.py)、[backend/routers/users.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/users.py)、[backend/routers/gdpr.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/gdpr.py)：
     - 批次加入 4 層根治：提示詞支援單／多筆批次並移除假裝已確認歷史污染、無 `thought_signature` 舊卡片自動補官方哨兵防 `400`、僅 Gemini 啟用 4 層線性安全閘受控 `mode=ANY`（排除 U+2019 彎引號、`\u200b` 零寬字元、口語婉拒、疑問與複合問答）、`StreamLookaheadSanitizer` 前置 65536 上限與 80 字 holdback＋`_ITINERARY_PARENT_CTX_KEYS` 防一般 JSON 誤吞＋`_is_finite_amount` `OverflowError` 防護。
     - 單日 AI 健檢：`routers/ai.py` 採 O(N) CommonMark 4.5 行狀態機、收緊 `_BARE_EVAL_LINE_RE` 保護英文條列、時間優先排序消除 53 分 `sort_order` 假斷崖、規則 1 共編過濾私密項；`routers/trips.py` `join_trip`（僅存私密項或查錯保守清除）與 `update_item`/`delete_item` 全面包裹 `trip_lock(tid)` 鎖內重驗成員與 `is_private`，清舊健檢失敗 Fail-Closed 回 `503`。
     - 偏好記憶：有界線程安全 `OrderedDict(512)` ＋ `weakref.ref` ＋單調 `_PREF_USER_EPOCHS(4096)` 世代圍欄＋非 `list`/軟錯拒寫負快取，且寫／刪／GDPR 同步呼叫 `invalidate_user_cache`。
3. **前端 O(N) 評分解析、批次 POI 卡、帶書籤滾動記憶與跨頁 AI 匯入交接（`7fbf7bc`、`5d6dc24`）**：
   - [frontend/lib/itinerary-metrics.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/itinerary-metrics.ts)：與後端對稱之 O(N) CommonMark 4.5 狀態機，優先最後明確評分圍欄並鎖定分數／單位／狀態白名單防 `text` 圍欄與內文數字劫持。
   - [frontend/components/chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx)：`(summary, coveredCount)` 帶書籤滾動記憶＋對齊用戶切點＋`summaryTripGenRef` 防串場（搭配後端 `[對話記憶摘要]` 1,200 字放寬）；`5d6dc24` 新增 `MISSING_KEY_SENTINEL = "__SETUP_REQUIRED__"` 於渲染期翻譯並自歷史排除，清零 CodeQL `#200`。
   - [frontend/components/chat/BatchPOIPreviewCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/BatchPOIPreviewCard.tsx)、[POIPreviewCard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat/POIPreviewCard.tsx)、[frontend/lib/ai-import-handoff.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/ai-import-handoff.ts)、[TripDialogs.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/TripDialogs.tsx)、[itinerary-view.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/views/itinerary-view.tsx)、[AiImportTripWizard.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/itinerary/AiImportTripWizard.tsx)：支援中文數字天數（`第二天`/`第十二天`）、外層＋`items[]` 與別名相容、取消 3 筆截斷、全部加入錯誤回報、單筆防連點鎖、`sessionStorage` 單次消費匯入交接（60s TTL、100K 上限、全 `try/catch`）與關窗清殘留。
4. **串流延遲優化 ✕ 503 風暴極速容錯與雙軌遙測收尾（`f147cb8` + 本地未提交 `backend/main.py` & 測試檔）**：
   - [backend/services/memory_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/memory_service.py)：`_PREF_CACHE_TTL_SEC` 由 `60s` 升至 `300s`。
   - [backend/services/poi_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/poi_service.py)：`search_poi_combined()` 改 `FIRST_COMPLETED` 寬限早退（Photon 非空寬限 Overpass `0.6s`、Overpass 非空寬限 `0.3s`、空回退維持全等、預掛 `_consume_task_exception` 僅攔 `asyncio.TimeoutError`）。
   - [backend/services/model_manager.py](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py)：新增 20s `SOFT_DEMOTION_COOLDOWN`、`not isinstance(..., bool) and math.isfinite(...)` 守衛與 `build_effective_routing` 單趟分割（軟降級 Gemini 排至健康 Gemini 之後、仍在 Gemma 之前）。
   - [backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py)、[destination_taxonomy.py](file:///d:/Project/tabiji/travel-pwa/backend/services/destination_taxonomy.py)、[smart_search_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/smart_search_service.py)：`memory_task`（內層 `3.5s` 覆蓋美澳 `1.59s` 實測 RTT）與 `price_task` 背景並行啟動、`max(0.4, remaining_direct)` 匯合＋早退斷線檢查＋外層 `finally` 回收；網頁就緒時以非取消 `asyncio.wait({geo_task}, timeout=0.6)`＋`0.5s` 清理；首字預算壓為 `35s/12s/7s` 扣抵 `pre_stream_sec` 且底限 `min(PRIMARY+FALLBACK, BUDGET)`（`19.0s` 防備援餓死）；`upstream_5xx_seen` 僅首模 `i==0` 短重試並保留末位 `gemini-3-flash-preview`；`QueryRewrite` 逾時／降級補無 PII 告警；本地收尾再補 `_mark_first_chunk()` 與 `final_first_chunk_ms`（切換前原子清空）及測試檔 `_MockAsyncStream` 型別＋`None` 守衛與 3 組斷線／多跳重置回歸測試。

---

## 2. 本日實戰事件、架構決策與經驗沉澱

### 🟢 Features & Fixes
- **`gemini-decision-2` 零停機全面接管**：意圖路由、地圖判國、多模態附圖與單日健檢五維評分全面升級，線上實測 100% 命中、`0` 降級、附圖收據實吐 `add_expense`、串流聊天低成本接入個人偏好記憶。
- **「我要兩個都加入」批次加卡從 `0% → 100%` 並根除 25 句中段失憶**：五雲日誌還原 `18:15–18:19` 四層連環失效，以受控 `mode=ANY`＋無簽名哨兵＋帶書籤滾動記憶＋`sessionStorage` 跨頁交接一次根治，正式站實測 `1.43–2.13s` 精準吐出多筆批次卡且口語婉拒 `0` 誤觸。
- **串流延遲 ✕ 503 風暴極速止血並在真實 Google 503 事故下實戰驗收**：咖啡廳遇 Overpass 502 由 `4.04s` 壓至 `1.04s`、搜尋偏好並行 `+0ms`、5 分鐘快取 `1ms` 命中；2026-12-23 Gate 2(a) 真實 503 下僅花 **`2ms`** 秒切備援完賽且 **20s 軟排尾**使後續萃取自動繞過故障模型，並精準收尾正式庫孤兒範例行程與 `final_first_chunk_ms` 報表錯位。

### 🏛️ Architecture Decisions
- **AD-306（`gemini-decision-2` 統一決策客戶端、多模態附圖路由、1A 偏好保底與本地 JWT 零阻塞串流偏好契約）**：[backend/services/decision_client.py](file:///d:/Project/tabiji/travel-pwa/backend/services/decision_client.py) 統一收斂所有 `v1beta /v1beta/decisions` 呼叫，必須接收呼叫端已解析之 `genai_client`（保護單測 `get_cached_client` patch）、關閉 Speakeasy 30s 重試、嚴禁呼叫 `record_model_error()`、以 `clamp_unit_prob`/`clamp_finite_float` 拒收 `bool`/`NaN`/`Inf`、以 `emit_decision_fallback_log` 輸出無 PII JSON 告警（因應聊天／地圖／健檢共享同配額池，測試鍵 ~35 req/min 即觸 429），並透過 `get_decision_model()`（`_VALID_DECISION_MODEL_RE`）與 `is_decision_model_source()` 支援 `DECISION_MODEL` 環境變數秒退。地圖判國採標題優先串行＋512 筆 LRU＋`<=0.65s` 標題子預算＋`ContextVar` `auth_failed` 短路，日誌嚴禁印出查詢明文或原始例外訊息（改記 `type(e).__name__`，CodeQL `#198/#199`）。多模態附圖由 `has_image=True` 繞過 Stage 1 短路以辨識圖類，但於非 URL／非短問候／非認證失敗時仍保留白名單 `intent_hint`（[intent_router.py#L1026-L1039](file:///d:/Project/tabiji/travel-pwa/backend/services/intent_router.py#L1026-L1039)）；附圖於**非 `REMOVE_ITINERARY` 意圖**時一律剝除 `remove_itinerary_item`（[main.py#L1827](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L1827)，明示刪行程仍保留、`unclassified_image_upload` `<0.70`/`None` 保留 `[ADD_ITINERARY_TOOL, EXPENSE_TOOL]`、收據＋`ITINERARY` 保留 `ADD_ITINERARY_TOOL`）。串流聊天以本地 HS256 `get_optional_verified_user` 免外網查驗，並於 `has_explicit_preference is None`（URL／快捷鈕／`hybrid`）以 **決策 1A** 0ms 線性 `_has_explicit_preference_cue()`（[main.py#L385-L421](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L385-L421)）保底防漏記；Gemma 工具轉譯須依實際呼叫端 `safe.tools` 扁平化並不可變修剪懸空 `tool_config.function_calling_config.allowed_function_names`（保留 `retrieval_config`）。
- **AD-307（單日行程健檢雙端 O(N) CommonMark 圍欄解析、時間優先防斷崖與 2A 全鎖 Fail-Closed 私密隔離契約）**：[backend/routers/ai.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/ai.py) 與 [frontend/lib/itinerary-metrics.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/itinerary-metrics.ts) 雙端廢除跨圍欄回溯正則，統一採 O(N) CommonMark 4.5 狀態機（優先取最後明確 `evaluation|eval|metrics|score` 區塊、鎖定 `/100`/`/20`/`分(?!鐘)` 與狀態白名單防 `text` 圍欄與內文單位劫持、`_BARE_EVAL_LINE_RE` 僅刪純分數／狀態字護英文條列）；健檢排序採時間優先以防未重算 `sort_order` 觸發 53 分 `[時段倒置]` 假紅燈，且 `header` 不標誤導性 `跨無座標站`（亦刻意不動只讀公開分享頁 [trips.py#L771](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py#L771) 與古董 `/itinerary/latest`）。規則 1 共編健檢過濾 `is_private=true`、獨旅全計；[backend/routers/trips.py](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py) `join_trip` 僅於存有私密項（或查庫軟錯保守清除）時原子清空 `day_ai_reviews`；`update_item` 與 `delete_item` 全路徑無條件包裹 `trip_lock(tid)`、鎖內重驗成員與最新 `is_private`，清除當日健檢失敗一律 Fail-Closed 回 `503`。
- **AD-308（批次加入行程 4 層受控 `mode=ANY` 閘道、有界 O(N) 協定 JSON 零吞字消毒與 Photon 雙階段關鍵字優先契約）**：批次加行程採 4 層防線：① 提示詞支援單／多筆批次並移除假確認歷史污染；② 歷史缺 `thought_signature` 舊卡片自動注入官方哨兵 `b"skip_thought_signature_validator"`（[model_manager.py#L3243](file:///d:/Project/tabiji/travel-pwa/backend/services/model_manager.py#L3243)）防 Gemini `3.5/3.1-flash-lite` 合併回合爆 `400`；③ 僅 Gemini 啟用受控 `mode=ANY`，前置 4 層有界線性安全閘排除 iOS 彎引號 `U+2019`、零寬字元 `\u200b`、口語婉拒、疑問句、複合問答與非新增異動詞；④ [backend/services/stream_sanitizer.py](file:///d:/Project/tabiji/travel-pwa/backend/services/stream_sanitizer.py) 將 `65536` 上限前置於 `_find_earliest_json_start`、採 80 字元 `_PARTIAL_TRIGGER_HOLDBACK_CHARS` 與 `_ITINERARY_PARENT_CTX_KEYS` 防一般 JSON 誤吞、`_is_finite_amount` 捕獲 `OverflowError` 與 64 字元預檢。`poi_service.py` 補 `"cafe"` 四表映射，Photon 回退採雙階段「明確關鍵字優先於預設 `category="food"`」且無 `osm_tag` 重試一律用正規化英文 `term`。
- **AD-309（串流並行偏好記憶 300s/3.5s、Photon 先達早退、20s 5xx 短期排尾與雙軌初始／最終遙測對齊契約）**：[backend/services/memory_service.py](file:///d:/Project/tabiji/travel-pwa/backend/services/memory_service.py) 採線程安全有界 `OrderedDict(512)` 300s TTL ＋ `weakref.ref` ＋單調 `_PREF_USER_EPOCHS(4096)` 世代圍欄防 TOCTOU 舊值回寫、拒寫非 `list`/軟錯負快取、寫／刪／GDPR 同步失效；`main.py` 以背景 `create_task` 並行 `memory_task`（內層 `3.5s` 覆蓋美澳 `1.59s` RTT）與 `price_task`，嚴格匯合至尾端 `role="user"`（永不入 `system_instruction`），以 `max(0.4, remaining_direct)` 防誤殺並前置斷線檢核與外層 `finally` 回收。`poi_service.py` `search_poi_combined()` 採 `FIRST_COMPLETED` 寬限早退（Photon `0.6s` / Overpass `0.3s` / 空回退全等、預掛 `_consume_task_exception` 僅攔 `TimeoutError` 禁吞 `CancelledError`）；`main.py` 網頁就緒時改非取消 `asyncio.wait({geo_task}, timeout=0.6)`＋`0.5s` 清理。`model_manager.py` 新增 20s `SOFT_DEMOTION_COOLDOWN`（`not isinstance(..., bool) and math.isfinite(...)`＋單趟分割防 TTL 過期 TOCTOU、軟降級 Gemini 排健康 Gemini 後且在 Gemma 前）；`main.py` 首字預算 `35s/12s/7s` 扣 `pre_stream_sec` 且底限 `min(PRIMARY+FALLBACK, BUDGET)`（`19.0s` 防備援餓死）、`upstream_5xx_seen` 僅首模 `i==0` 短重試保留末位救場；`chat_stream_summary` 以 `_mark_first_chunk()`/`_mark_first_output()` 成對維護初始（`first_chunk_ms <= first_token_ttft_ms`）與最終（`final_first_chunk_ms <= final_first_token_ttft_ms`）指標及 `reset_count`，切模前原子歸零 `final_*`。
- **AD-310（前端帶書籤滾動聊天記憶、單次消費 `sessionStorage` 跨頁 AI 匯入交接與無污點 `MISSING_KEY_SENTINEL` 契約）**：[frontend/components/chat-widget.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/chat-widget.tsx) 以 `(summary, coveredCount)` 帶書籤滾動壓縮確保 `[0..coveredCount-1 摘要] + [coveredCount..最新原文]` 零中段蒸發，切點對齊用戶回合並以 `summaryTripGenRef` 防跨行程串場（後端摘要對 `[對話記憶摘要]` 放寬至 `1,200` 字防二輪腰斬）；缺金鑰改以 `MISSING_KEY_SENTINEL = "__SETUP_REQUIRED__"` 於渲染期翻譯並自歷史排除，消滅 CodeQL `#200` 污點流且支援即時切換語系。[frontend/lib/ai-import-handoff.ts](file:///d:/Project/tabiji/travel-pwa/frontend/lib/ai-import-handoff.ts) 採 60s TTL、100K 上限、全 `try/catch` 單次消費交接，解決詳情頁缺 `<CreateTripModal>` 事件蒸發；關窗清草稿並以 `useCallback` 穩定 `onOpenChange`；批次卡支援中文數字天數、混合／別名結構、取消 3 筆截斷、錯誤提示與單筆防連點鎖。
- **AD-311（GitHub Code Scanning 開放告警實查門禁、發布前衛生四檢與並排實機 A/B 驗收契約）**：因 CodeQL Workflow 於 `main` 新開 High 告警仍回 `success` 綠燈，發布驗收必補查 `gh api "repos/tyrantpiper/tabiji/code-scanning/alerts?state=open"` 確認 `0 open`；測試檔 URL 模擬比對一律採 `new URL()` 驗 `protocol === 'https:' && hostname === ...`（防 `#183–#197`），測試假金鑰採字串拼接防觸發 Secret Scanning。推送前必清本機 `semantic_fallback_audit.log`（含 `backend/` 內本機日誌）與重複候選檔；測試樁可為 `None` 之例外屬性必標註 `BaseException | None` 並於 `raise` 前判空（防 `Pyrefly(bad-raise)`）。大型 AI／排序／權限變更禁止單靠離線單測綠燈與台帳守恆放行，必執行「舊版 vs 新版同題真實模型 A/B 對打 ＋ 線上真實 DB 統計盤點 ＋ 0% Canary 預檢 ＋ 實機 `@mcp:chrome` 1 對 1 F12／五雲日誌對照」。

### 🔴 Technical Debt & Resolution Register
- **`[RESOLVED in 7145195..f147cb8 + 本地收尾]` 本週核心缺陷全數清零**：GitHub Code Scanning `#182–#200` 歸零、`gemini-decision-2` 升級與 R1–R7 48 項缺陷清零、批次加行程 4 層失效與 25 句中段失憶根治、`22:02–22:09` 串流延遲與 503 61s 風暴止血、正式庫孤兒範例行程精準清理、`final_first_chunk_ms` 報表倒置與 `Pyrefly(bad-raise)` 修復。
- **DEBT-UNCOMMITTED-TELEMETRY-PUSH-01（待提交推送）**：本地工作區現有 2 支收尾檔（[backend/main.py](file:///d:/Project/tabiji/travel-pwa/backend/main.py) 與 [test_stream_latency_and_503_resilience_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_stream_latency_and_503_resilience_sentinel.py)）加上本輪日報與領域記憶更新待確認後統一提交並推送 Cloud Run（因無前端改動，Vercel 自動跳過）。
- **DEBT-SEARCH-API-KEYS-01（高體感收益選配）**：`tabidachi-search-proxy` 尚未注入免費額度 `TAVILY_API_KEY`／`FIRECRAWL_API_KEY`（2026-12-23 實測 DDG 7/11 回 `202` 驗證碼），同時 [backend/services/web_search_engine.py#L444-L450](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L444-L450) 於空回時重複查維基造成三輪撞滿 8s，後續可一併注入 Key 並跳過重複維基查詢。
- **DEBT-DECLINE-TOOL-UNLOAD-01（低優先縱深防禦）**：在 `SEARCH` 路徑 [backend/main.py#L327-L341](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L327-L341)（`_should_retain_search_itinerary_tools`，`_DECLINE_ACTION_RE` 僅攔 `_SEARCH_EXPLICIT_ACTION_RE`、未優先於 `decision_retain`/`_SEARCH_RECOMMEND_RE`）與 `ITINERARY` 路徑 [backend/main.py#L302](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L302) / [#L3383-L3427](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L3383-L3427) 偵測到口語婉拒加入行程時，目前退回 `mode=AUTO`（實測 `0` 誤加），後續可補 1 行直接卸載行程新增工具強化 Fail-Closed。
- **DEBT-DOCKERIGNORE-LOG-01 & DEBT-PR-HOUSEKEEPING-02（低優先衛生與依賴升級）**：[backend/.dockerignore](file:///d:/Project/tabiji/travel-pwa/backend/.dockerignore) 尚未納入 `*.log`（手動 Canary 前未清 `backend/semantic_fallback_audit.log` 可能打進映像）；GitHub 現行開放 Dependabot `#128`（`vite`, **`critical`** `development` scope）、**PR `#52`**（`google-genai >=3.12.0`, CI PASS）、**PR `#53`**（`rapidfuzz >=4.0.1`, CI PASS）、**PR `#54`**（`npm-dependencies` 27 套件, **Frontend Vitest FAIL** 須排查；原 `#50`/`#51` 已於 `12/22` 關閉取代）；併同低優先項：[.agents/skills/push/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/push/SKILL.md) 補 `code-scanning/alerts?state=open` 自動查核、[backend/routers/cloudinary.py#L148-L153](file:///d:/Project/tabiji/travel-pwa/backend/routers/cloudinary.py#L148-L153) 限流鍵對齊 SHA-256 與 `O(1)` 淘汰。

### 🛡️ Failed Paths
- **FP-184（CodeQL Workflow 綠燈遮蔽 16 筆新告警、變數改名指紋重開與明文地名日誌／狀態污點流陷阱）**：CodeQL Workflow 於 `main` 新開 High 告警仍回 `success` 綠燈，未另查 `gh api` 會漏看；將 `model_manager.py` 既關誤報變數 `api_key` 改名 `clean_key` 令 `#101` 同秒關閉重開 `#182`；測試檔 `url.includes(...)` 一次觸發 15 筆 `#183–#197`；`geocode_service.py` 印出 `sanitized[:40]` 或 `{e}` 觸發 `#198/#199`，`chat-widget.tsx` 將缺金鑰文案直接存入訊息陣列觸發 `#200`。
- **FP-185（評分圍欄前後端失配毀分、裸行誤刪英文條列、拖曳 `sort_order` 53 分假斷崖與半鎖 TOCTOU BOLA 陷阱）**：後端 `_BARE_EVAL_LINE_RE` 不分右值刪除 `Pacing:`/`Route:` 行會蒸發英文健檢 `[Strengths]`；前端 `itinerary-metrics.ts` 跨圍欄正則與無單位邊界比對會遭文內普通 `text` 圍欄或 `20 分鐘`/`4/5 stars` 劫持毀分；健檢改依未隨改時間更新之 `sort_order` 排序使正常行程由 92 分暴跌 39 分（實盤線上 8/562 行程日受影響）；`trips.py` `update_item`/`delete_item` 未全路徑包 `trip_lock` 且清舊健檢失敗吞錯會暴露私密劇透與 BOLA 競態。
- **FP-186（批次加入 4 層失效、無 `thought_signature` 歷史爆 `400`、一般 JSON 誤吞與 400 位數 `OverflowError` 陷阱）**：`18:15–18:19` 實證單改提示詞批次加入僅 40% 成功，舊卡片缺 `thought_signature` 且合併連續用戶回合會讓 `3.5/3.1-flash-lite` 100% 爆 `400`；婉拒過濾漏掉 iOS 彎引號 `don’t` (U+2019)、零寬字元 `\u200b` 與口語「先不加入」會誤觸工具；`stream_sanitizer.py` 長度上限置於 `start_idx == -1` 後會無限膨脹、400 位整數在 `math.isfinite` 拋 `OverflowError`、未驗 `_ITINERARY_PARENT_CTX_KEYS` 會誤吞普通 `{"items":["apple"]}`。
- **FP-187（聊天一次摘要缺 `coveredCount` 挖空中段記憶、後端 200 字腰斬舊摘要與詳情頁 `<CreateTripModal>` 缺席事件蒸發陷阱）**：舊版聊滿 21 句壓縮第 0–10 句後永不更新且不記書籤，超過 25 句硬接最後 10 句時直接挖空第 11–16 句；後端摘要端點原把每條歷史硬截 200 字致二輪滾動腰斬舊小抄；行程詳情頁未掛載 `<CreateTripModal>` 導致「立即匯入行程」自訂事件石沉大海。
- **FP-188（美澳跨洋 1.59s RTT 撞死 0.8s 偏好逾時、Overpass 拖尾、503 失憶重踩 61 秒與 4 大併發／預算回歸陷阱）**：`[StreamMemory]` 串行置於搜尋前設 `0.8s`/`60s TTL` 撞美澳實測 `812–1,591ms` RTT 固定浪費 `+800ms` 且漏讀；`cafe` 改動後 `asyncio.gather` 死等 Overpass 拖慢 `+2.29s`；遇 503 風暴因 `ERROR_THRESHOLD=3` 無跨請求軟排尾且每層硬卡 20s＋短重試釀成 57–61s 洗白卡死。修補期再攔獲 4 暗坑：① `min_stream_floor=12s` 等於主模型上限會在 `pre_stream>=23s` 餓死備援（必設 `19s`）；② `asyncio.wait_for(geo_task)` 取消死等頑固任務（必改非取消 `asyncio.wait`）；③ `except BaseException: pass` 吞掉外部 `CancelledError`；④ `build_effective_routing` 兩次呼叫 `_is_model_soft_demoted()` 存在 TTL 過期 TOCTOU 漏刪／重複風險。
- **FP-189（503 切換重置 `first_chunk_ms` 卻留 `first_token_ttft_ms` 遙測倒置、測試樁 `raise None` 與 Gemma 懸空 `tool_config` 陷阱）**：2026-12-23 線上 Gate 2(a) 真實 503 揭露切模清空 `summary_first_chunk_ms` 卻留 `summary_first_token_ttft_ms` 導致 `first_token_ttft_ms (1169ms) < first_chunk_ms (4526ms)` 語意倒置，必拆成初始／最終成對欄位並於切模前同步歸零 `final_*`；`model_manager.py` 僅在 `safe.tools` 全空才清 `tool_config` 致部分剝離後殘留 `allowed_function_names` 炸 `400`；`poi_service.py` Photon 重試傳原中文 `clean_kw` 且預設 `category="food"` 壓過明確中文關鍵字；測試樁 `_MockAsyncStream` 未標型別直接 `raise self._error` 觸發 `Pyrefly(bad-raise)` 與執行期 `TypeError`。
- **FP-190（離線綠燈與台帳守恆盲區、孤兒 `SYSTEM` 範例行程殘留、SW 頁面層快取標頭遮蔽與免費無 Key 搜尋三輪撞滿 8 秒陷阱）**：離線單測全綠與 562/562 台帳守恆測不出真實 AI 判斷飄移、線上既有資料分布（8/562 行程日 `sort_order` 錯置）與跨洋真實延遲，必做並排 A/B 與實機 F12／五雲日誌對照；測試帳號登入自動種下 `created_by='SYSTEM'` 範例行程（繞過 [trips.py#L2674](file:///d:/Project/tabiji/travel-pwa/backend/routers/trips.py#L2674) 房主禁退守衛）後 `POST /leave` 僅刪成員不刪主檔，會在正式庫遺留 0 成員範例副本（須於 `docs/migrations/backups/` 脫敏備份後精準刪除，或滿 1h 冷卻跑 `manage_test_accounts.py --purge`）；首頁 Serwist SW（[frontend/app/sw.ts#L103-L114](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts#L103-L114)）攔截圖片請求會使 F12 頁面層隱藏 `cf-cache-status`（實測 Cloudflare 邊緣實際 `avif 33ms`/`webp 25ms` 100% `HIT`）；`tabidachi-search-proxy` 無 Tavily/Firecrawl Key 時遇 DDG 7/11 `202` 疊加 `web_search_engine.py:444-450` 重複查維基三輪撞滿 8s。

### 🎯 Next Steps
1. **本聊天室歷史資產已 100% 固化（`AD-300`–`AD-311`、`FP-177`–`FP-190`）**：橫跨 10 天（`2026-12-13` 至 `2026-12-23`）之五雲稽核、`/profile` 鎖門、`gemini-decision-2` 升級、批次加卡與滾動記憶根治、串流加速與 503 實戰容錯、9 關實機對照與正式庫清理已完整收斂至 [2026-12-17-daily-report.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-17-daily-report.md)、本報告及 3-Tier 領域大腦；待您另開新對話（或本對話最後）把目前工作區的 2 支收尾程式檔＋本日報／記憶更新提交推送即可，**此超長聊天室可安全刪除**。
2. **新對話建議承接的獨立後續事項**：
   - **短期收尾**：提交並推送工作區 2 支後端收尾檔（`final_first_chunk_ms`＋測試檔）與本日報／領域記憶更新至 `origin/main`（觸發 Cloud Run 部署，Vercel 自動跳過）。
   - **高體感優化（可選）**：申請免費 Tavily 或 Firecrawl Key 寫入 `tabidachi-search-proxy` 並優化 [web_search_engine.py#L444-L450](file:///d:/Project/tabiji/travel-pwa/backend/services/web_search_engine.py#L444-L450) 跳過重複維基查詢，將聯網搜尋從 8s 壓回 2–4s。
   - **依賴升級與雜項衛生 `chore`**：審核合併已全綠的 **PR `#52`**（`google-genai >=3.12.0`）與 **PR `#53`**（`rapidfuzz >=4.0.1`），排查 **PR `#54`**（`npm-dependencies` 27 套件）之 Frontend Vitest 失敗原因並處置 Dependabot `#128`（`vite` `critical` devDependency）；順手於 [backend/.dockerignore](file:///d:/Project/tabiji/travel-pwa/backend/.dockerignore) 補 `*.log`、[backend/main.py#L327-L341](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L327-L341)/[#L3383-L3427](file:///d:/Project/tabiji/travel-pwa/backend/main.py#L3383-L3427) 婉拒直接卸載工具、[.agents/skills/push/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/push/SKILL.md) 補 `code-scanning/alerts?state=open` 自動查核、[backend/routers/cloudinary.py#L148-L153](file:///d:/Project/tabiji/travel-pwa/backend/routers/cloudinary.py#L148-L153) 限流鍵對齊 SHA-256。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-DECISION2-CLIENT-MULTIMODAL-AND-LOCAL-JWT-01",
    "title": "gemini-decision-2 統一決策客戶端、多模態附圖路由、1A 偏好保底與本地 JWT 零阻塞串流偏好契約 (AD-306)",
    "content": "backend/services/decision_client.py 統一收斂所有 v1beta /v1beta/decisions 呼叫：必接收呼叫端已解析之 genai_client（禁內部呼 get_cached_client 以保單測 patch）、停用 Speakeasy 30s 重試、嚴禁呼 record_model_error()、以 clamp_unit_prob/clamp_finite_float 拒收 bool/NaN/Inf、以 emit_decision_fallback_log 寫無 PII JSON 告警（因應聊天/地圖/健檢共享同配額池），並透過 ai_config.py get_decision_model()（_VALID_DECISION_MODEL_RE）與 is_decision_model_source() 支援環境變數 DECISION_MODEL 零部署秒退。geocode_service.py 判國採標題優先串行＋512 筆 LRU＋<=0.65s 標題子預算＋ContextVar auth_failed 短路，日誌嚴禁印出使用者查詢明文或原始例外字串（改記 type(e).__name__，CodeQL #198/#199）。多模態附圖由 has_image=True 繞過 Stage 1 短路以辨識圖類，於非 URL/非短問候/非 auth_failed 時仍保留白名單 intent_hint（intent_router.py#L1026-L1039）；附圖於非 REMOVE_ITINERARY 意圖時剝除 remove_itinerary_item（main.py#L1827，明示刪行程仍保留、unclassified_image_upload <0.70/None 保留 [ADD_ITINERARY_TOOL, EXPENSE_TOOL]、收據＋ITINERARY 保留 ADD_ITINERARY_TOOL）。串流聊天以純本地 HS256 get_optional_verified_user 零阻塞接通偏好，並於 has_explicit_preference is None（URL/快捷鈕/hybrid）以決策 1A 0ms 線性 _has_explicit_preference_cue()（main.py#L385-L421）保底；model_manager.py 對 Gemma 須依呼叫端實際 safe.tools 扁平化並不可變修剪懸空 tool_config.function_calling_config.allowed_function_names（保留 retrieval_config）。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-DAY-REVIEW-COMMONMARK-TIME-SORT-AND-2A-LOCK-01",
    "title": "單日行程健檢雙端 O(N) CommonMark 圍欄解析、時間優先防斷崖與 2A 全鎖 Fail-Closed 私密隔離契約 (AD-307)",
    "content": "backend/routers/ai.py 與 frontend/lib/itinerary-metrics.ts 雙端嚴禁跨圍欄回溯正則，必採 O(N) CommonMark 4.5 行狀態機（優先取最後明確 evaluation|eval|metrics|score 區塊、鎖定 /100 與 /20 與 分(?!鐘) 及狀態白名單防 text 圍欄與內文單位劫持、_BARE_EVAL_LINE_RE 僅刪純分數或狀態字以護英文條列）；健檢景點排序必以時間優先杜絕未重算 sort_order 觸發 53 分假紅燈，header 不標誤導性跨無座標站。規則 1 共編行程健檢過濾 is_private=true、獨旅全計；backend/routers/trips.py 非房主 join_trip 僅於存有私密項（或查庫軟錯保守清除）時原子清空 day_ai_reviews；update_item 與 delete_item 一律無條件包裹 trip_lock(tid)、鎖內重驗成員資格與最新 is_private，清除當日健檢失敗一律 Fail-Closed 回 503 中止變更。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-BATCH-ITINERARY-4LAYER-GATE-SANITIZER-AND-PHOTON-01",
    "title": "批次加入行程 4 層受控 mode=ANY 閘道、有界 O(N) 協定 JSON 零吞字消毒與 Photon 雙階段關鍵字優先契約 (AD-308)",
    "content": "批次加入行程必落實 4 層防線：(1) 提示詞顯式支援單/多筆批次並移除假裝已確認之歷史污染；(2) 歷史缺 thought_signature 舊卡片自動補官方哨兵 b'skip_thought_signature_validator'（model_manager.py#L3243）防 Gemini 3.5/3.1-flash-lite 合併回合爆 400；(3) 僅對 Gemini 啟用受控 mode=ANY，前置 4 層有界線性安全閘排除 iOS 彎引號 U+2019、零寬字元 \\u200b、口語婉拒、疑問句、複合問答與非新增異動詞；(4) backend/services/stream_sanitizer.py 必將 _MAX_JSON_ACCUMULATOR_CHARS (65536) 上限前置於 _find_earliest_json_start、採 80 字元 _PARTIAL_TRIGGER_HOLDBACK_CHARS 與 _ITINERARY_PARENT_CTX_KEYS 防一般 JSON 誤吞、_is_finite_amount 捕獲 OverflowError 並做 64 字元預檢。poi_service.py 補齊 cafe 四表映射，execute_resilient_nearby_search Photon 回退採兩階段明確關鍵字優先於預設 category='food' 且無 osm_tag 重試一律用正規化英文 term。"
  },
  {
    "domain": "backend_concurrency",
    "type": "INVARIANT_RULE",
    "id": "INV-PARALLEL-MEMORY-PHOTON-EARLY-EXIT-SOFT-DEMOTE-AND-TELEMETRY-PARITY-01",
    "title": "串流並行偏好記憶 300s/3.5s、Photon 先達早退、20s 5xx 短期排尾與雙軌初始/最終遙測對齊契約 (AD-309)",
    "content": "memory_service.py 採線程安全 OrderedDict(512) 300s TTL＋weakref.ref＋單調 _PREF_USER_EPOCHS(4096) 世代圍欄防 TOCTOU 舊值回寫、拒寫非 list/軟錯負快取、寫/刪/GDPR 同步 invalidate_user_cache；main.py 背景並行 memory_task（內層 3.5s 覆蓋美澳 1.59s RTT）與 price_task 並嚴格匯合至尾端 role='user'（永不入 system_instruction），以 max(0.4, remaining_direct) 防誤殺並前置斷線檢核與外層 finally 回收。poi_service.py search_poi_combined 採 FIRST_COMPLETED 寬限早退（Photon 0.6s / Overpass 0.3s / 空回退全等、預掛 _consume_task_exception 僅攔 TimeoutError 禁吞 CancelledError）；main.py 網頁就緒時改非取消 asyncio.wait({geo_task}, timeout=0.6)＋0.5s 清理。model_manager.py 新增 20s SOFT_DEMOTION_COOLDOWN（not isinstance(..., bool) and math.isfinite(...)＋單趟分割防 TTL 過期 TOCTOU、軟降級 Gemini 排健康 Gemini 後且在 Gemma 前）；main.py 首字預算 35s/12s/7s 扣 pre_stream_sec 且底限 min(PRIMARY+FALLBACK, BUDGET)（19.0s 防備援餓死）、upstream_5xx_seen 僅首模 i==0 短重試保留末位救場；chat_stream_summary 以 _mark_first_chunk()/_mark_first_output() 成對維護初始（first_chunk_ms <= first_token_ttft_ms）與最終（final_first_chunk_ms <= final_first_token_ttft_ms）指標及 reset_count，切模前原子歸零 final_*。"
  },
  {
    "domain": "state_cache",
    "type": "INVARIANT_RULE",
    "id": "INV-ROLLING-CHAT-MEMORY-IMPORT-HANDOFF-AND-SENTINEL-01",
    "title": "前端帶書籤滾動聊天記憶、單次消費 sessionStorage 跨頁 AI 匯入交接與無污點 MISSING_KEY_SENTINEL 契約 (AD-310)",
    "content": "frontend/components/chat-widget.tsx 必採 (summary, coveredCount) 帶書籤滾動壓縮確保送往後端之歷史為 [0..coveredCount-1 摘要] + [coveredCount..最新原文] 零中段蒸發，切點經 computeRollingSummaryCutIndex 對齊用戶回合並以 summaryTripGenRef 阻斷跨行程串場；後端摘要端點對 [對話記憶摘要] 放寬至 1,200 字防二輪腰斬。缺金鑰提示必以 MISSING_KEY_SENTINEL='__SETUP_REQUIRED__' 於渲染期翻譯並自歷史陣列排除（消滅 CodeQL #200 污點流且即時切換語系）。frontend/lib/ai-import-handoff.ts 採 60s TTL、100K 上限、全 try/catch 單次消費 sessionStorage 交接以解詳情頁缺 CreateTripModal 事件蒸發，關窗清草稿並以 useCallback 穩定 onOpenChange；批次卡支援中文數字天數、混合/別名結構、取消 3 筆截斷、錯誤提示與單筆防連點鎖。"
  },
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-CODEQL-OPEN-ALERT-GATE-HYGIENE-AND-LIVE-AB-VERIFICATION-01",
    "title": "GitHub Code Scanning 開放告警實查門禁、發布前衛生四檢與並排實機 A/B 驗收契約 (AD-311)",
    "content": "因 GitHub Actions CodeQL Workflow 於 main 新開 High 告警仍回傳 success 綠燈，發布驗收必補查 gh api 'repos/tyrantpiper/tabiji/code-scanning/alerts?state=open' 確認 0 open；測試檔 URL 模擬比對一律用 new URL() 嚴驗 protocol === 'https:' && hostname === ...（防 CodeQL #183-#197），測試假金鑰一律採字串拼接防 Secret Scanning。推送前必清本機 semantic_fallback_audit.log（含 backend/ 內本機日誌免手動 Canary 打進映像）與重複候選檔；測試樁可為 None 之例外屬性必宣告 BaseException | None 並於 raise 前判空防 Pyrefly(bad-raise)。大型 AI/排序/權限變更禁單靠離線單測綠燈與台帳守恆結案，必執行舊版 vs 新版同題真實模型 A/B 對打、線上 DB 統計盤點、0% Canary 預檢與 @mcp:chrome 1 對 1 F12/五雲日誌對照。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-184",
    "title": "CodeQL Workflow 綠燈遮蔽 16 筆新告警、變數改名指紋重開與明文地名日誌/狀態污點流陷阱 (FP-184)",
    "content": "GitHub CodeQL Workflow 預設於推送 main 新開 16 筆 High 告警仍亮 success 綠燈，未主動查開放告警列表會漏看；將 model_manager.py 既關誤報變數 api_key 改名 clean_key 會使 #101 指紋漂移同秒關閉重開 #182；測試檔 url.includes(...) 一次觸發 15 筆 #183-#197；geocode_service.py 印出 sanitized[:40] 或 {e} 觸發 #198/#199，chat-widget.tsx 將缺金鑰文案直接存入訊息陣列觸發 #200。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-185",
    "title": "評分圍欄前後端失配毀分、裸行誤刪英文條列、拖曳 sort_order 53 分假斷崖與半鎖 TOCTOU BOLA 陷阱 (FP-185)",
    "content": "後端 _BARE_EVAL_LINE_RE 不分右值刪 Pacing:/Route: 行會整段蒸發英文健檢 Strengths；前端 itinerary-metrics.ts 跨圍欄正則與無單位邊界比對會遭文內普通 text 圍欄（Total: 45.8 USD）或 20 分鐘/4/5 stars 劫持毀分；健檢改依未隨改時間更新之 sort_order 排序使正常行程由 92 分暴跌 39 分（實盤線上 8/562 行程日受影響）；trips.py update_item/delete_item 未全路徑包 trip_lock 且清舊健檢失敗吞錯會暴露私密劇透與 BOLA 競態。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-186",
    "title": "批次加入 4 層失效、無 thought_signature 歷史爆 400、一般 JSON 誤吞與 400 位數 OverflowError 陷阱 (FP-186)",
    "content": "18:15-18:19 實證單改提示詞批次加入僅 40% 成功，歷史缺 thought_signature 舊卡片合併連續用戶回合會讓 3.5/3.1-flash-lite 100% 爆 400；婉拒過濾漏掉 iOS 彎引號 don't (U+2019)、零寬字元 \\u200b 與口語「先不加入」會誤觸工具；stream_sanitizer.py 65536 上限置於 start_idx==-1 之後會無限膨脹，400 位整數觸發 math.isfinite OverflowError，未驗 _ITINERARY_PARENT_CTX_KEYS 會誤吞普通正文 {\"items\":[\"apple\"]}。"
  },
  {
    "domain": "state_cache",
    "type": "FAILED_PATH",
    "id": "FP-187",
    "title": "聊天一次摘要缺 coveredCount 挖空中段記憶、後端 200 字腰斬舊摘要與詳情頁 CreateTripModal 缺席事件蒸發陷阱 (FP-187)",
    "content": "舊版聊天記憶聊滿 21 句壓縮第 0-10 句後永不更新也不記書籤，超過 25 句硬接最後 10 句時直接挖空第 11-16 句蒸發剛推薦景點；後端摘要端點原把每條歷史硬截 200 字致二輪滾動腰斬舊小抄；行程詳情頁未掛載 CreateTripModal 導致點擊「立即匯入行程」自訂事件石沉大海，必改採 sessionStorage 單次交接。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-188",
    "title": "美澳跨洋 1.59s RTT 撞死 0.8s 偏好逾時、Overpass 拖尾、503 失憶重踩 61 秒與 4 大併發/預算回歸陷阱 (FP-188)",
    "content": "[StreamMemory] 串行置於搜尋前設 0.8s/60s TTL 撞美澳實測 812-1591ms RTT 固定浪費 +800ms 且漏讀；補 cafe 後 asyncio.gather 死等 Overpass 拖慢 +2.29s；遇 503 風暴因 ERROR_THRESHOLD=3 無跨請求軟排尾且每層硬卡 20s＋短重試演變為 57-61s 洗白卡死。修補期再攔獲 4 暗坑：(1) min_stream_floor=12s 等於主模型上限會在 pre_stream>=23s 餓死備援（必設 PRIMARY+FALLBACK=19s）；(2) asyncio.wait_for(geo_task) 取消死等頑固任務（必改非取消 asyncio.wait）；(3) except BaseException: pass 吞掉外部 CancelledError；(4) build_effective_routing 兩次呼叫 _is_model_soft_demoted() 有 TTL 過期 TOCTOU 漏刪或重複模型風險。"
  },
  {
    "domain": "backend_concurrency",
    "type": "FAILED_PATH",
    "id": "FP-189",
    "title": "503 切換重置 first_chunk_ms 卻留 first_token_ttft_ms 遙測倒置、測試樁 raise None 與 Gemma 懸空 tool_config 陷阱 (FP-189)",
    "content": "2026-12-23 線上 Gate 2(a) 真實 503 揭露切模清空 summary_first_chunk_ms 卻保留 summary_first_token_ttft_ms 導致 first_token_ttft_ms (1169ms) < first_chunk_ms (4526ms) 語意倒置，必拆為初始/最終成對欄位並於切模前同步歸零 final_*；model_manager.py 僅在 safe.tools 全空才清 tool_config 致部分剝離 Gemma 工具後殘留 allowed_function_names 炸 400；poi_service.py Photon 重試傳原中文 clean_kw 且預設 category='food' 壓過明確中文關鍵字；測試樁 _MockAsyncStream 未標型別直接 raise self._error 觸發 Pyrefly(bad-raise) 與執行期 TypeError。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-190",
    "title": "離線綠燈與台帳守恆盲區、孤兒 SYSTEM 範例行程殘留、SW 頁面層快取標頭遮蔽與免費無 Key 搜尋三輪撞滿 8 秒陷阱 (FP-190)",
    "content": "離線單測全綠與 562/562 台帳守恆無法驗證真實 AI 判斷飄移、線上既有資料分布（8/562 行程日 sort_order 錯置）與跨洋真實延遲，必做同題並排 A/B 與實機 F12/五雲日誌對照；測試帳號登入自動種下 created_by='SYSTEM' 範例行程（繞過 trips.py#L2674 房主禁退守衛）後 POST /leave 僅刪成員不刪主檔，會在正式庫遺留 0 成員範例副本須於 docs/migrations/backups/ 脫敏備份後精準清理（或滿 1h 冷卻跑 manage_test_accounts.py --purge）；首頁 Serwist SW（frontend/app/sw.ts#L103-L114）攔截圖片會使 F12 頁面層隱藏 cf-cache-status（邊緣實際 avif 33ms/webp 25ms 100% HIT）；tabidachi-search-proxy 未注入 Tavily/Firecrawl Key 時遇 DDG 7/11 202 疊加 web_search_engine.py:444-450 重複查維基三輪撞滿 8s。"
  }
]
```
