# `/security-sentinel` 開工前資安對抗審核報告（Tabiji Partner `/pt/[slug]` × 方案 B × Edge Shield）

> **審核範圍**：`ORIGINAL_REQUEST.md`、`implementation_plan.md` (v3.0)、`market_and_architecture_audit.md` 及目標實檔（Cloud Run FastAPI、Cloudflare `edge-shield`、Supabase Triggers/RPCs、Next.js 16 前端與凍結哨兵測試）  
> **審核原則**：遵循 `.agents/skills/security-sentinel/SKILL.md`、`.agents/domains/devops_security.md`、`docs/security/security-coverage-ledger.json`（Mantis-Advise）、切斯特頓圍欄三問（Chesterton's Fence）、Mantis Block G 良性對照原則，以及 **0 修改任何程式碼檔案**。

---

## 1. 執行摘要與 Harness² 守恆矩陣 (Executive Summary & Conservation)

### 1.1 統計總表（Harness² Identity: `15 + 2 + 1 == 18`）

| 狀態 Verdict | 數量 | 項目編號 |
| :--- | :---: | :--- |
| **CONFIRMED**（已實證風險／必須併入 `SPEC.md` 與實作） | **15** | `PT-SEC-01`, `02`, `03`, `04`, `06`, `07`, `08`, `09`, `11`, `12`, `13`, `14`, `15`, `16`, `17` |
| **DISMISSED**（經切斯特頓圍欄／實碼驗證屬安全刻意架構） | **2** | `PT-SEC-05`, `PT-SEC-10` |
| **INCONCLUSIVE**（受限本地範圍 R4，需線上五雲實測閉環） | **1** | `PT-SEC-18` |
| **Total Validated** | **18** | `15 + 2 + 1 = 18` (100% 守恆) |

### 1.2 前五大高風險實證發現（必須在實作前寫入 `SPEC.md`）

1. **`PT-SEC-02`（Critical/High）— `webhook_cleanup_cloudinary` 觸發器將誤刪 `/pt/fumu` 共享圖片**：`20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql` 與 `cleanup-cloudinary/index.ts` 對 `itineraries.cover_image` **無跨列引用計數**（GIN 引用計數僅涵蓋 `/ryan_travel/spots/`）。若方案 B 複製進 `PARTNER` 行程的 `cover_image` 或 `itinerary_items.image_url` 直接使用浮暮 Cloudinary 資產，第一位退團（`leave_trip`）或刪帳（`gdpr.py`）的用戶將直接銷毀線上公開圖片。
2. **`PT-SEC-01` & `PT-SEC-04`（High）— `claim-partner` 並發 TOCTOU 重複建單與 `leave_trip` 外鍵／鎖缺失**：無 DB Migration 唯一索引下，雙擊或並發 `POST /api/trips/claim-partner` 可建立多筆重複 `PARTNER` 行程；`leave_trip` 若直接刪 `itineraries` 卻漏刪 `expenses` 會觸發 Postgres `23503` 外鍵崩潰 500。
3. **`PT-SEC-07` / `08` / `09`（High）— `GET /api/trips/share/{public_id}` URL、NULL 與 `[PRIVATE]` 混淆缺口**：既有 `_is_safe_http_url` 放行 `https://@evil.com`（空 username 為 falsy）、`https://evil.com:99999` / `:0`（未檢查 `parsed.port`）、C0/C1 控制字元與全形字元；`public_id` 用 `re.match` 允許尾端 `\n`；且 `cover_image` / `preview_metadata` / `sub_items` 未強制過濾。
4. **`PT-SEC-11`（High）— Edge Shield `worker.js` VM 沙盒炸彈與串流未截斷風險**：`prod-auth-and-edge-resilience.test.ts` 的 VM 沙盒**未注入 `TextDecoder`** 且將 `export default` 替換為 `module.exports`，任何具名 `export` 或 `new TextDecoder()` 會直接讓既有測試 `ReferenceError` / `SyntaxError` 紅燈；串流上限必須於讀取迴圈即時 `reader.cancel()` 回 `413`。
5. **`PT-SEC-13` / `14` / `16`（High）— Safari 無痕 `localStorage` 崩潰、原型鏈鍵名 `constructor` 繞過與 12 處隔離細節**：`ThemeContext.tsx`（L78–80, L121, L127）與 `pwa-hard-skeleton.tsx`（L93）及 `trip-context.tsx` 多處直接存取 Storage 無 `try/catch`；`^[a-z0-9-]{1,32}$` 允許 `"constructor"`/`"tostring"` 命中原型屬性；`layout.tsx` 必須保留 `<ServiceWorkerRegister />` 以通過 `offline-pwa-integrity.test.ts` TC-4。

---

## 2. Mantis-Advise 與切斯特頓圍欄三問考古矩陣 (Chesterton's Fence Archaeology)

| 目標檔案／機制 | 1. 功能反推 (`legacy_function`) | 2. 設計初衷 (`design_intent`) | 3. 變更／刪除風險 (`regression_risk`) 與 100% 承接方案 |
| :--- | :--- | :--- | :--- |
| **`frontend/app/layout.tsx`**<br>收納 5 元件至 `<AppChromeRouteGate>` | 根佈局掛載 `SplashScreen`、`SyncManager`、`AppClientLayer`、`SpeculationRules`、`PWAInstallPrompt` 與 `ServiceWorkerRegister`。 | 確保主 App 全域開屏、離線同步、Session 重整與 SW 註冊在根層一次就緒；同時受 `zero-fouc-splash.test.ts`、`offline-pwa-integrity.test.ts`、`ios-standalone-viewport-sentinel.test.tsx` 等多支哨兵測試鎖定。 | **風險**：若拆 Route Groups 搬動 `app/page.tsx` 或從 `layout.tsx` 移除 `ServiceWorkerRegister` / `themeColor: "#fafaf9"` / `statusBarStyle: "default"`，將炸毀至少 6 支凍結測試。<br>**承接**：維持單一 `app/layout.tsx`，**原位保留** `<ServiceWorkerRegister />` 與全部 `<head>`/`viewport`/Providers，僅將 5 個 App-Chrome 元件移入同級 `<Suspense fallback={null}><AppChromeRouteGate /></Suspense>`，非 `/pt*` 路由渲染 100% 恆等。 |
| **`frontend/components/core/pwa-hard-skeleton.tsx`**<br>新增 `/pt` 早退與 `try/catch` | 於第 0ms 繪製夜幕骨架並在 `DOMContentLoaded`（非 PWA 首開時）加 `body.hydrated` 隱藏。 | 消除 iOS Standalone PWA 冷啟動白屏閃爍（`SEC-3`/`SEC-4`），並讓 `SplashScreen` 透過 `window.__dismissHardSkeleton` 交棒。 | **風險**：若誤刪 `#pwa-hard-skeleton`、`@media (display-mode: standalone)` 或 `tabiji_splash_shown`，將破壞 `zero-fouc-splash.test.ts`；若不處理 `sessionStorage` 例外，IAB 無痕模式會卡死夜幕遮罩。<br>**承接**：保留全部 CSS 與 `__dismissHardSkeleton`，僅於 inline `<script>` 最前段判斷 `p === '/pt' || p.indexOf('/pt/') === 0` 立即 `hideSkeleton(); return;`，並以 `try/catch` 包覆 `sessionStorage`。 |
| **`frontend/lib/trip-context.tsx`**<br>閘控 `/pt*` 與自動領取 `pending_partner_claim` | 在根層同步讀取 `user_uuid`、透過 `useTrips(userId)` 拉取行程、自動種下 `SYSTEM` 範例行程、驗證 `activeTripId` 有效性。 | 讓主 App 跨頁共用行程狀態並具備離線自癒與雙帳號切換防護（`tabiji_identity_transition_lock`）。 | **風險**：若靜態讀取 `window.location.pathname`（無 `usePathname()`），從 `/pt/fumu` 軟導航進 `/` 時不會解除閘門；若直接拿 `tbj_rec_*` 離線佔位碼自動領取會誤觸 401 重認證。<br>**承接**：子元件 `<PartnerPathObserver>` 訂閱 `usePathname()`；`/pt*` 時傳 `useTrips(null)` 並暫停自動 seed/校驗；非 `/pt*` 且具真 `UUID` + 在線時單次原子執行領取。 |
| **`frontend/lib/LanguageContext.tsx` & `html-lang-sync.tsx`** | 讀取 `?lang=` 寫入 `localStorage['app_language']` 與 cookie，並同步 `<html lang>`。 | 保留主 App 語言選擇與 SSR 一致性（已針對 `/official` 豁免）。 | **風險**：`/pt/fumu?lang=en` 若未豁免，會污染主 App 語言並用 `history.replaceState` 刪掉 `?lang=en`，且 `HtmlLangSync` 會搶回 `lang="zh-Hant"`。<br>**承接**：比照 `/official` 擴充為 `isOfficialOrPartnerPath(pathname)`（嚴格 `p === '/pt' || p.startsWith('/pt/')`）。 |
| **`backend/routers/trips.py`**<br>`leave_trip` 與 `get_public_trip_by_public_id` | `leave_trip` 退團僅刪 `trip_members`（禁止房主自退 400）；`get_public_trip_by_public_id` 回傳公開分享投影。 | 防止房主誤按退團遺棄共用行程（`test_trip_settings_sentinel.py` TC-2），並防護 `PGRST116` 與秘密洩漏（`test_post_audit_sentinel_poc.py`, `test_p0_auth_sentinel.py`）。 | **風險**：改變 `leave_trip` 的 `single()` 錯誤處理或非 `PARTNER` 行程行為會破壞既有測試；修改 `get_public_trip_by_public_id` 簽章未同步更新 `test_ig_resilient_funnel_sentinel.py#L817` 會引爆 `TypeError`。<br>**承接**：保留 `_safe_single_data` 與非 `PARTNER` 語意，僅當 `created_by == "PARTNER"` 且成員歸零時回收孤兒；為 `get_public_trip_by_public_id` 補 `request: Request` 並同步測試。 |
| **`backend/routers/gdpr.py`**<br>L68, L123 納入 `"PARTNER"` | 刪帳時回收無剩餘成員的 `created_by = "SYSTEM"` 孤兒範例行程。 | 避免 GDPR 刪帳後在 DB 留下 0 成員殭屍系統行程。 | **風險**：僅查 `SYSTEM` 會遺留 0 成員 `PARTNER` 行程。<br>**承接**：擴充為 `.in_("created_by", ["SYSTEM", "PARTNER"])`，並預先清理 `expenses`。 |
| **`cloudflare/edge-shield/worker.js`**<br>新增 `/api/pt/event` | 邊緣代理 Cloud Run 與 D1 `POI_SERVICE`，並針對 `/api/geocode/search`、`/api/poi/media-proxy`、`/api/route` 做快取與 `499` 中止防護。 | `AD-248`/`AD-299`/`FP-178` 規定：無 `TextDecoder` 相容 VM 單測、所有路徑檢查 `request.signal?.aborted`、不可影響現有 API 代理。 | **風險**：引入具名 `export` 或 `new TextDecoder()` 會直接弄炸 `prod-auth-and-edge-resilience.test.ts`。<br>**承接**：於 Section 2 前處理 `pathname === '/api/pt/event'`，純位元組迴圈驗證 ASCII，零 `export`、零 `TextDecoder`。 |

---

## 3. 各攻擊面深度審核發現與修補規格 (Findings & Security Patches)

---

### 攻擊面一：`POST /api/trips/claim-partner` 與孤兒清理 (`backend/routers/partner_trips.py`, `trips.py`, `gdpr.py`, `sample_trip.py`)

#### `[PT-SEC-01]` `CONFIRMED` (High, CWE-362) — 並發請求 TOCTOU 競態導致重複建立 `PARTNER` 行程
- **漏洞情境與證據**：
  - `implementation_plan.md` 採零 DB Migration 設計（`itineraries` 無 `(user_id, partner_slug)` 唯一約束）。
  - 若用戶雙擊領取鈕、多裝置同時登入、或離線佇列重播，兩個並發 `POST /api/trips/claim-partner` 請求同時在 Step 1 查無既有 `PARTNER` 行程，隨後在 `run_in_threadpool` 內各自 INSERT 一筆全新的 `itineraries` 與 `trip_members`，突破「每人每個 `slug` 僅一份」冪等契約並可無限灌水行程列。
- **強制修補規格**：
  1. 建立 per-`(user_id, slug)` 雙層非同步鎖（比照 `backend/utils/concurrency.py` `OrderedDict` 上限 2048，鍵值 `f"partner:{user_id}:{slug}"`）：`async with partner_claim_lock(user_id, slug):` 包覆完整「冪等查重 → 寫入 `itineraries` → 寫入 `trip_members` → 寫入 `itinerary_items`」。
  2. 支援選配 `Idempotency-Key`（複用 `utils/idempotency.py`）。
  3. **多實例防禦（Post-Insert Dedup）**：於插入 `trip_members` 後重新查詢該用戶下所有 `created_by == "PARTNER"` 且 `content.partner_slug == slug` 的行程（按 `created_at ASC, id ASC`）；若數量 `> 1`，保留最舊一筆並立刻呼叫 `_rollback_created_trip(supabase, new_trip_id)` 回滾新建副本，回傳 `already_claimed` 與既有 `trip_id`。
  4. **單次查詢排序確定性**：Step 1 去重查詢必須按 `created_at ASC, id ASC` 選取最早一筆，禁止未排序隨機回傳。

#### `[PT-SEC-02]` `CONFIRMED` (Critical/High, CWE-284 / `FP-203`) — `webhook_cleanup_cloudinary` 觸發器將連帶銷毀 `/pt/fumu` 共享圖片資產
- **漏洞情境與證據**：
  - 檢視 `supabase/migrations/20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql` (L68–218) 與 `supabase/functions/cleanup-cloudinary/index.ts` (L345–385)：
    - `itineraries` 刪除觸發器 `webhook_cleanup_cloudinary()` **對 `cover_image` 完全沒有跨列引用計數**；只要 `cover_image` 非空且為 `res.cloudinary.com` 網址，第一位用戶執行 `leave_trip` 或 `gdpr.py` 刪除該 `PARTNER` 行程時，Edge Function 就會呼叫 Cloudinary `/destroy` 永久刪圖！
    - `itinerary_items` 的 GIN 引用計數僅保護 `/ryan_travel/spots/<id>` 與 `/ryan_travel/streetview/mly_<id>`；若浮暮照片放在 `/partners/` 或其他路徑（且當全庫僅剩 1 筆副本時即使 `/ryan_travel/spots/` 也無其他列保護），刪列同樣會摧毀公開頁使用的 Cloudinary 資產！
- **強制修補規格**：
  1. `PARTNER` 複製行程寫入使用者帳號時，**嚴禁**將 `/pt/[slug]` 公開頁之 Cloudinary 資產 URL 寫入 `itineraries.cover_image` 或 `itinerary_items.image_url` / `image_urls` / `preview_metadata`。
  2. `PARTNER_TRIP_TEMPLATES["fumu"]` 的 `cover_image` 應設為 `None` 或穩定非 Cloudinary 圖源（比照 `sample_trip.py` L28 使用 Unsplash 或預設安全常數圖），且複製 `PARTNER_FUMU_LINKED_PUBLIC_ID` 母版行程時，若母版項目帶有 Cloudinary URL（非無關圖源），**必須清除**（`image_url = None`, `image_urls = []`, `preview_metadata = {}`）以免觸發誤刪。

#### `[PT-SEC-03]` `CONFIRMED` (Medium, CWE-770 / Runtime 500) — SlowAPI `request: Request` 簽章與咖啡店共用 Wi-Fi 限流誤殺
- **漏洞情境與證據**：
  - `implementation_plan.md` 擬對 `POST /api/trips/claim-partner` 掛 `@limiter.limit("10/minute", key_func=get_public_ip_rate_limit_key)`。
  - 若漏寫 `request: Request` 參數（SlowAPI 強制要求變數名為 `request`），FastAPI 啟動或請求時直接拋出 `Exception` 500。
  - **現場場景衝突**：浮暮咖啡店內同一台 Wi-Fi 共用單一出口 IP，若 15 位同學在 1 分鐘內同時掃描桌牌 QR 碼並按領取，純 IP `10/minute` 會導致第 11 位以後的正常新客遭到 `429 Too Many Requests` 封鎖！
- **強制修補規格**：
  1. 路由簽章務必包含 `request: Request`。
  2. 因端點已受 `Depends(get_verified_user)` 保護，限流鍵採**雙層或雜湊 `uid` 鍵**（比照 `AD-300`：`uid:{sha256(user_id.lower())[:24]}` 限制單一用戶 `10/minute`，搭配寬鬆純 IP 護欄 `120/minute`），既防單一帳號／腳本刷取，又避免店內同 Wi-Fi 客人互相誤殺。

#### `[PT-SEC-04]` `CONFIRMED` (High, CWE-400 / FK 500) — `leave_trip` 同步阻塞、缺 `expenses` 清理與鎖保護
- **漏洞情境與證據**：
  - `backend/routers/trips.py#L2662` 目前為同步 `def leave_trip(...)` 且無 `trip_lock(trip_id)`。
  - 用戶領取 `PARTNER` 行程後，若在行程內新增了記帳（`expenses.itinerary_id`），之後退團觸發孤兒回收時，若僅刪 `itinerary_items` 與 `trip_capsule_entries` 而漏刪 `expenses`，刪除 `itineraries` 會因外鍵約束噴發 PostgreSQL `23503`（回傳 500）！
  - 此外，若僅有單一 `trip_members` 刪除與空值檢查不在 `trip_lock(trip_id)` 內，亦可能發生檢核與刪除間的競態。
- **強制修補規格**：
  1. 將 `leave_trip` 改為 `async def leave_trip(...)` 並使用 `run_in_threadpool` 執行 DB 操作，同時**嚴格保留** `_safe_single_data(...)` 與既有 `400 Owner cannot leave trip` / `200 already left` 回應契約（確保 `test_trip_settings_sentinel.py` 與 `test_post_audit_sentinel_poc.py` 100% 通過）。
  2. 當 `res.data` 非空且 `trip.get("created_by") == "PARTNER"` 時，進入 `async with trip_lock(trip_id):` 檢查剩餘成員 `.select("user_id").eq("itinerary_id", trip_id).limit(1)`；若為空，依序刪除：
     1. `expenses` (`.eq("itinerary_id", trip_id)`)
     2. `itinerary_items` (`.eq("itinerary_id", trip_id)`)
     3. `trip_capsule_entries` (`.eq("trip_id", trip_id)`，並收集 `photo_url` 呼叫 `destroy_cloudinary_assets` 比照 `gdpr.py`)
     4. `itineraries` (`.eq("id", trip_id).eq("created_by", "PARTNER")`)
  3. 同步更新 `backend/routers/gdpr.py` L68 與 L123：`.in_("created_by", ["SYSTEM", "PARTNER"])`，並在刪除孤兒前補刪 `.table("expenses").delete().eq("itinerary_id", sys_tid)`，防止殘留其他費用造成 FK 失敗。

#### `[PT-SEC-05]` `DISMISSED` — `PARTNER` 配額豁免、`SYSTEM` 隔離與 `share_code = None`
- **考古與驗證證據**：
  - `trips.py` `save_itinerary` (L1930) 與 `create_manual_trip` (L1339) 僅計算 `.eq("created_by", user_id)`；`sample_trip.py` (L222) 僅計算 `.eq("created_by", "SYSTEM")`；`get_verified_user` (`deps.py`) 嚴格以 `UUID_V4_REGEX` 校驗 `user_id`，故真實用戶 `user_id` 絕不可能等於 `"PARTNER"` 或 `"SYSTEM"`。
  - `PARTNER` 行程設 `created_by = "PARTNER"`、`share_code = None`、`content.is_partner = True`（非 `is_sample`），完全不佔 3 行程上限、不觸發 `join_trip`（SQL `NULL` 不匹配 `.eq("share_code", ...)`）、不與 `SYSTEM` 範例行程去重衝突。

#### `[PT-SEC-06]` `CONFIRMED` (Medium, CWE-20 / CWE-200) — `claim-partner` 環境變數母版與 `str(e)` 訊息外洩風險
- **漏洞情境與證據**：
  - 若 `PARTNER_FUMU_LINKED_PUBLIC_ID` 環境變數誤植非 `pub_[a-z0-9]{8}` 字串，或母版行程含 `is_private = True` 項目、`[PRIVATE]` 行、`memo`、`reservation_code`、`javascript:` 外鏈、`day_costs`/`day_notes`，若未淨化即複製進新行程，會造成隱私與 XSS 注入擴散。
  - `claim-partner` 例外處理不可回傳 `detail=str(e)`（遵守 `AD-262`），且在 `PARTNER_TRIP_TEMPLATES` 查詢應使用 `.get(slug)` 搭配 `re.fullmatch(r"[a-z0-9-]{1,32}", slug)`。
- **強制修補規格**：
  - 僅當 `PARTNER_FUMU_LINKED_PUBLIC_ID` 符合 `re.fullmatch(r"pub_[a-z0-9]{8}", val)` 時才查詢母版。
  - 複製母版項目時：跳過 `is_private is True` 項目；對 `place_name`/`notes`/`address`/`sub_items` 執行 `_strip_private_lines`；透過 `_sanitize_item_links` 與硬化版 `_is_safe_http_url` 過濾 `link_url`/`website_link`/`sub_items`；強制置空 `memo = ""`、`reservation_code = ""`、`is_private = False`；不複製 `day_notes`/`day_costs`/`day_tickets`/`day_checklists`/`credit_cards`；異常一律回傳固定安全字串。

---

### 攻擊面二：`GET /api/trips/share/{public_id}` 強化 (`backend/routers/trips.py` L740–845)

#### `[PT-SEC-07]` `CONFIRMED` (High, CWE-770 / CWE-20) — 缺 `@limiter.limit` 與 `public_id` 尾端 `\n` 繞過
- **漏洞情境與證據**：
  - `trips.py#L740` 雖有 Docstring 宣稱限流，實際**未掛任何 `@limiter.limit` 裝飾器**，無認證即可高速暴力枚舉 `pub_*`。
  - `trips.py#L751` 使用 `re.match(r'^pub_[a-z0-9]{8}$', public_id)`：Python 中 `$` 會在字串尾端 `\n` 之前匹配，故 `"pub_abcd1234\n"` 可繞過格式驗證進入 PostgREST 查詢。
- **強制修補規格**：
  1. 加上 `@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)`（需從 `utils.limiter` 匯入 `limiter, get_public_ip_rate_limit_key`）與第一參數 `request: Request`。
  2. 將格式驗證改為 `re.fullmatch(r"pub_[a-z0-9]{8}", public_id)`。
  3. 同步更新 `backend/tests/test_ig_resilient_funnel_sentinel.py#L817` 傳入合成 `Starlette Request`（遵守測試相容契約）。

#### `[PT-SEC-08]` `CONFIRMED` (High, CWE-20 / CWE-79 / CWE-601) — `_is_safe_http_url` 空帳密 `@`、畸形埠號、C0/C1 控制字元與 RFC 1123 繞過
- **漏洞情境與證據**（`backend/routers/trips.py#L109-124`）：
  - **PoC 1（空 username `@` 欺騙）**：`_is_safe_http_url("https://@evil.com")` 回傳 `True`！因為 `urlparse("https://@evil.com").username` 為空字串 `""`（falsy），`if not parsed.hostname or parsed.username or parsed.password` 無法攔截 `https://@evil.com` 或 `https://user:@evil.com`！
  - **PoC 2（非法埠號與非規範整數）**：`_is_safe_http_url("https://example.com:99999")` 與 `"https://example.com:0"` 回傳 `True`！因為 `_is_safe_http_url` 從未存取 `parsed.port`！
  - **PoC 3（C0/C1 控制字元與引號／角括號）**：`_is_safe_http_url("https://example.com/\x00<script>")` 與 `"https://example.com/\x7f"` 回傳 `True`（現行僅查 `("\\", "\r", "\n", "\t")`）。
- **強制修補規格**：
  - 硬化 `_is_safe_http_url(url)`（比照 `models/base.py` `validate_cover_image_url` 與 `url_safety.py` `_validate_and_parse_host`）：
    1. 檢查原始字串長度 `<= 2048`，拒收任何 C0/C1 控制字元（`ord(ch) < 32 or 127 <= ord(ch) <= 159`）、孤立 surrogate（`0xD800 <= ord(ch) <= 0xDFFF`）、`\\`、`"`、`'`、`<`、`>`、`\ufeff`。
    2. `raw = url.strip(" ")` 檢查不可含空白 `any(ch.isspace() for ch in raw)`。
    3. `parsed = urlparse(raw)` 並強制存取 `port = parsed.port`（捕捉 `ValueError`），驗證 `port is None or (1 <= port <= 65535)`。
    4. 嚴禁 `@` 於 `parsed.netloc`、嚴驗 `parsed.scheme.lower() in ("http", "https")`、嚴格 RFC 1123 主機名語法與 `netloc.lower() == expected_netloc`（拒收前導零埠號如 `:080`、空冒號 `:`、多重點 `..`）。

#### `[PT-SEC-09]` `CONFIRMED` (High, CWE-200 / CWE-476 / CWE-79) — `NULL` 欄位、原始 `cover_image`/`preview_metadata` 未淨化與 `[PRIVATE]` 混淆繞過
- **漏洞情境與證據**（`backend/routers/trips.py#L774-825`）：
  1. **Postgres `NULL` 陷阱**：L794–795 `item.get("image_urls", [])` 與 `item.get("tags", [])` 當欄位存在但值為 SQL `NULL` (`None`) 時，`.get(..., [])` 仍回傳 `None`；新增的 `sub_items` 若為 `None` 同樣會造成呼叫端崩潰。
  2. **未淨化欄位外洩與 XSS**：
     - L796–799 直接回傳原始 `link_url`、`website_link`、`preview_metadata`（可能含歷史髒資料 `javascript:alert(1)` 或 `preview_metadata.url` / `preview_metadata.image` 惡意網址）。
     - L813 直接回傳原始 `trip.get("cover_image")`，未經驗證是否安全。
  3. **`[PRIVATE]` 隱藏與同形字繞過**：`notes` / `place_name` / `address` / `sub_items` 內的 `[PRIVATE]` 行未做過濾；若僅做 `"[PRIVATE]" not in line`，會被零寬字元（`[\u200bPRIVATE]`）、全形字元（`［ＰＲＩＶＡＴＥ］`）、或 Unicode 行分隔符（`\u2028` / `\u2029`）繞過！
- **強制修補規格**：
  1. 新增 `_strip_private_lines(val)`（完全對齊 `backend/main.py` L1095–1116 & L1370–1375 的 `_CTX_INVISIBLE_CHARS_RE` 與 `_CTX_DELIM_FOLD_TABLE`，並以 `splitlines()` 切分確保涵蓋 `\u2028`/`\u2029`）：先移除隱形字元並折疊全形 ASCII 與 `［`/`］` 後轉大寫檢查 `"[PRIVATE]"`，剔除命中行；若 `place_name` 整欄包含 `[PRIVATE]` 折疊標記，直接將整筆活動視為私密跳過！
  2. 新增 `_sanitize_public_sub_items(raw)`：`(raw or [])`，僅取 `dict` 元素並白名單輸出 `{"name": clean_name}`、選配 `"desc"`（經 `_strip_private_lines`）、選配 `"link"`（僅當 `_is_safe_http_url(link)` 為真時保留）。
  3. 新增 `_sanitize_public_preview_metadata(raw)`：僅保留白名單安全鍵（`title`, `description`, `site_name`, `image`, `og_image`, `map_image`, `mapillary_thumb`, `url`），文字經 `_strip_private_lines`，URL 鍵經 `_is_safe_http_url`（不合法者移除該鍵）。
  4. `cover_image` 經 `_is_safe_http_url`（不合法回 `None`）；`image_url` 經 `_is_safe_http_url`；`image_urls` 過濾為 `[u for u in (item.get("image_urls") or []) if isinstance(u, str) and _is_safe_http_url(u)]`；`tags` 為 `[str(t) for t in (item.get("tags") or []) if t is not None]`；`link_url` / `website_link` 僅於 `_is_safe_http_url` 通過時輸出。

#### `[PT-SEC-10]` `DISMISSED` — `GET /api/trips/share/{public_id}` `share_code` 與 `reservation_code` 隔離
- **驗證證據**：現行 `trips.py#L777-824` 明確僅投影白名單公開欄位，已排除 `share_code`、`reservation_code`、`memo`、`day_notes`、`day_costs`、`day_tickets`、`members`，且由 `test_p0_auth_sentinel.py` L518 測試鎖定。維持現有不變量並疊加 `PT-SEC-09` 過濾即可。

---

### 攻擊面三：Cloudflare `edge-shield` `POST /api/pt/event` (`cloudflare/edge-shield/worker.js`, `wrangler.jsonc`)

#### `[PT-SEC-11]` `CONFIRMED` (High, CWE-400 / CI 測試炸毀) — VM 沙盒無 `TextDecoder` / 具名 `export` 限制，及串流 `<= 1024B` 截斷與 `499` 防護
- **漏洞情境與證據**：
  - 實查 `frontend/__tests__/prod-auth-and-edge-resilience.test.ts#L31-51`：`loadWorkerModule` 僅替換 `export default {`，且沙盒全域**沒有 `TextDecoder`**！若 `worker.js` 出現任何 `export const` / `export function` 或 `new TextDecoder()`，將直接導致既有安全測試全部紅燈！
  - 針對 chunked transfer 或省略 `Content-Length` 之超大 Payload（或宣稱假 `Content-Length: 10` 實傳 5KB），若使用 `await request.text()` 或未即時 `reader.cancel()`，將突破 `<= 1024B` 記憶體與 CPU 預算。
- **強制修補規格**：
  1. `worker.js` **零具名 `export`**、**零 `new TextDecoder()`**。
  2. 於 Section 2（Proxy 到 Cloud Run）之前攔截 `pathname === '/api/pt/event'`（避免誤打後端）：
     - `if (request.signal?.aborted) return abortedResponse();` (`499`)
     - 若 `request.method` 非 `'POST'` 且非 `'OPTIONS'`，回傳 `405`（含 `Allow: POST, OPTIONS`）。
     - 驗證 `Origin`（見 `PT-SEC-12`），`OPTIONS` 預檢通過回 `204`。
     - **嚴格 `<= 1024B` 防線**：
       - 若 `Content-Length` 標頭存在：若非合法非負整數回 `400`；若 `> 1024` 立即 `await request.body?.cancel?.().catch(() => {})` 並回 `413`。
       - 若 `!request.body` 回 `400`。
       - 透過 `request.body.getReader()` 迴圈讀取 `Uint8Array` chunks：即時累加 `totalBytes += chunk.byteLength`，一旦 `totalBytes > 1024`，**立刻** `await reader.cancel().catch(() => {})` 並回傳 `413`（在任何字串解碼之前截斷！）。
       - 將讀取迴圈包於 `try/catch`，若 `isClientAbort(request, err)` 回傳 `499` (`abortedResponse()`)。

#### `[PT-SEC-12]` `CONFIRMED` (Medium, CWE-346 / CWE-20 / PII) — 嚴格生產 `Origin`、`OPTIONS` CORS、ASCII 結構空白邊界與零 PII 寫入
- **漏洞情境與證據**：
  - 若 `Origin` 檢核使用 `.includes('tabijiapp.com')` 或放行空 `Origin`，將遭 `https://evil.tabijiapp.com`、`https://tabijiapp.com.attacker.com` 或 `Origin: null` 繞過。
  - 若 ASCII 檢核嚴格限制 `0x20..0x7E`，當客戶端送出帶換行縮排的合法 JSON（如 `JSON.stringify(payload, null, 2)` 含 `\n` `0x0A`, `\r` `0x0D`, `\t` `0x09`）時會誤判 `400`。
- **強制修補規格**：
  1. **嚴格 Origin 白名單**：`const PT_ALLOWED_ORIGINS = new Set(['https://tabijiapp.com', 'https://www.tabijiapp.com']);`。`Origin` 必須存在且 `PT_ALLOWED_ORIGINS.has(origin)`，否則回傳 `403`（`OPTIONS` 與 `POST` 一律先驗 `Origin`，`OPTIONS` 絕不反射 `*`）。
  2. **純位元組 ASCII + JSON 結構空白驗證（免 `TextDecoder`）**：
     - 若 `totalBytes === 0` 回 `400`。
     - 逐 byte 檢查每個位元組 `b`：僅允許 `0x20 <= b <= 0x7E` 或 JSON 結構空白 `b === 0x09 || b === 0x0A || b === 0x0D`；任何其餘 C0/C1、DEL (`0x7F`) 或非 ASCII (`b >= 0x80`) 立即回傳 `400`！
     - 同時以 `String.fromCharCode(b)` 組合 ASCII 字串並 `JSON.parse`，必須為非陣列 plain object。
  3. **O(1) 事件枚舉與 0 PII 欄位規範**：
     - 白名單事件集合（含後續擴充之 `taxi_open`/`order_open`）與四語 `Set(['zh', 'en', 'ja', 'ko'])`，`slug` 符合 `/^[a-z0-9-]{1,32}$/`，絕不寫入 IP、User-Agent、Referer、Cookie 或 `user_id`。
  4. **回應標頭**：`204 No Content` 附帶 `X-Edge-Shield: Cloudflare-Worker-Active`、`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`、`Vary: Origin` 與精確反射 `Access-Control-Allow-Origin: origin`。

---

### 攻擊面四：前端 `/pt/[slug]`、方案 B 領取閉環、12 處隔離與 6 大凍結檔

#### `[PT-SEC-13]` `CONFIRMED` (High, WebKit / IAB Reliability & Availability) — Safari 無痕／IG IAB 封鎖 Storage 導致未捕獲例外崩潰
- **漏洞情境與證據**：
  - `frontend/lib/ThemeContext.tsx`、`frontend/components/core/pwa-hard-skeleton.tsx`、`frontend/lib/trip-context.tsx` 多處直接存取 Storage 無 `try/catch`，在禁用 Storage 的 WebView 中會直接噴錯或永久鎖死夜幕遮罩。
- **強制修補規格**：
  - `ThemeContext.tsx`、`pwa-hard-skeleton.tsx`（先 `/pt*` 早退再 `try/catch` 讀 `sessionStorage`）、`trip-context.tsx`、`claim-handoff.ts`、`PartnerLanguageContext.tsx` 所有 Storage 讀寫一律包裹 `try/catch`。

#### `[PT-SEC-14]` `CONFIRMED` (High, CWE-1321 / CWE-601 / CWE-362) — `?claim_partner=` 原型鏈鍵名繞過、`sessionStorage` 投毒、離線 `tbj_rec_*` 誤領與軟導航競態
- **漏洞情境與證據**：
  1. 正則 `^[a-z0-9-]{1,32}$` 允許 `"constructor"`、`"tostring"`、`"valueof"` 命中原型屬性。
  2. `sessionStorage` 時間戳與格式投毒可常駐觸發錯誤領取。
  3. 離線佔位 `tbj_rec_*` 觸發自動領取會誤打 401。
  4. `TripProvider` 位於 `RootLayout` 不卸載，軟導航回 `/` 須靠響應式 `usePathname()` 解除閘門並以 `inFlightClaimRef` 防 StrictMode 重複發射。
- **強制修補規格**：
  - `registry.ts` 以 `Object.prototype.hasOwnProperty.call(PARTNER_PAGES, slug)` 查表；`claim-handoff.ts` 嚴驗有界 10 分鐘 TTL；`landing-page.tsx` 僅刪 `claim_partner` 保留既有參數且僅渲染靜態安全標題；`trip-context.tsx` 僅在 `!isPartnerRoute && userId && !userId.toLowerCase().startsWith('tbj_rec_') && navigator.onLine` 執行單次自動領取。

#### `[PT-SEC-15]` `CONFIRMED` (Medium, CWE-79 / CWE-20) — `toSafeExternalHref` 與 `buildDirectCloudinaryOgUrl` 注入防禦
- **強制修補規格**：
  - `toSafeExternalHref(url)` 拒收控制字元與 `\\`，強制 `/^https?:\/\/[^/\\]/i` 與 `new URL()` 驗證無帳密，外鏈皆帶 `target="_blank" rel="noopener noreferrer"`。
  - `buildDirectCloudinaryOgUrl(url)` 嚴驗 `https:`、`hostname === 'res.cloudinary.com'`、無帳密/埠/query/hash/`..` 與非 `.svg` 路徑，重組字面量直連 JPEG OG 網址。

#### `[PT-SEC-16]` `CONFIRMED` (High, Architectural Invariant) — 12 處主 App 隔離、6 大凍結檔與 `ServiceWorkerRegister` 哨兵契約
- **強制修補規格**：
  - 6 大凍結檔（`app/page.tsx`、`public/manifest.json`、`pwa-install-prompt.tsx`、`app-client-layer.tsx`、`PublicTripView.tsx`、`app/sw.ts`）維持 **0 字節修改**。
  - `layout.tsx` 原位保留 `<ServiceWorkerRegister />` 與全部 head/viewport 設定，僅將 5 個 App-Chrome 元件移入同級 `<Suspense><AppChromeRouteGate /></Suspense>`；精確判斷 `p === '/pt' || p.startsWith('/pt/')`；`PartnerSpatialMap.tsx` 零接觸 `usePoiPool`/`user_uuid`。

#### `[PT-SEC-17]` `CONFIRMED` (Medium, Build / React Compiler / Legal Compliance) — Canvas 汙染、React Compiler 禁令、KMU 校徽紅線與 `cacheComponents`
- **強制修補規格**：
  - Canvas 僅採純 2D 向量繪圖與本地文字（零跨域外部圖片 CORS 汙染）；元件零 `try/finally`（`AD-315`）與 render 期零 `Date.now()`/`new Date()`（`FP-048`）；嚴禁高醫正式校徽或「官方授權」字樣；`app/pt/[slug]/layout.tsx` 禁渲染 `<html>`/`<body>`、`sitemap.ts` 使用靜態日期。

---

### 未決／線上驗證項目 (`INCONCLUSIVE` ➔ 已於 Section 6 線上閉環)

#### `[PT-SEC-18]` `INCONCLUSIVE` ➔ `REMEDIATED (Live Verified)` — 五雲線上拓撲與真實 IAB／Analytics Engine 實機驗證
- 原受限於本地 R4 範圍暫列 `INCONCLUSIVE`，已於後續五雲正式發佈階段完成線上實證閉環（詳見 Section 6）。

---

## 4. Mantis Block G 良性對照與迴歸測試要求 (Regression Test Requirements)

- 後端（`backend/tests/test_partner_claim_and_share_hardening.py` + `test_ig_resilient_funnel_sentinel.py`）：涵蓋攻擊向量與全部 `test_benign_*` 對照。
- 邊緣與前端（`frontend/__tests__/partner-portal-sentinel.test.tsx` + `prod-auth-and-edge-resilience.test.ts`）：涵蓋無 `TextDecoder` VM 沙盒、12 處隔離、方案 B 與 6 大凍結檔 0 異動斷言。

---

## 5. 唯讀合規聲明

- 原開工前審核階段嚴格遵守唯讀原則，未修改任何程式碼或測試檔案。

---

## 6. 修補閉環與五雲線上實測驗證紀錄 (Post-Remediation & Five-Cloud Verification Closure)

> **閉環時間**：2026-12-26T01:15:00+08:00  
> **實作提交**：`2943e49`（後端與邊緣強化）、`1a8e5c5`（`/pt/fumu` 隔離引擎與和紙四語重構）、`3a3a8a7`（Fumu 向量 OG／Favicon）  
> **最終守恆**：原 15 項 `CONFIRMED`（`PT-SEC-01..04, 06..09, 11..17`）全數修補並以單元／整合測試鎖定；原 1 項 `INCONCLUSIVE`（`PT-SEC-18`）已完成五雲線上實測驗證閉環；2 項 `DISMISSED`（`PT-SEC-05, PT-SEC-10`）維持安全設計不變量 ➔ 登錄於 `docs/security/security-coverage-ledger.json` 計 **18 目標（16 REMEDIATED + 2 DISMISSED）**。

1. **後端測試閉環（`backend/tests/test_partner_claim_and_share_hardening.py` + `test_ig_resilient_funnel_sentinel.py`）**：
   - 全倉 `pytest -q`：**1,918 passed, 5 skipped**。
   - 驗證 `PT-SEC-01..09` 全部安全修補與良性對照全綠。
2. **邊緣與前端隔離測試閉環（`frontend/__tests__/partner-portal-sentinel.test.tsx` + `prod-auth-and-edge-resilience.test.ts`）**：
   - 前端 `tsc --noEmit` 0 錯誤、`npm run lint` 0 錯誤/警告、`npx vitest run` **161/161 檔（1,588 passed | 4 skipped）**、React Compiler `err=0`、`npm run build` PASS。
   - 驗證 `PT-SEC-11..17`、6 大凍結檔 0 異動與 VM 沙盒相容。
3. **`PT-SEC-18` 五雲線上實測閉環**：
   - **Cloud Run**（Run `51816212245`）：`/health` `200`、未鑑權 `POST /api/trips/claim-partner` `401 Cache-Control: no-store`、`GET /api/trips/share/bad_id` `400`。
   - **Cloudflare `edge-shield`**（Version `5298380f-1791-43fe-8a26-1bcc9b0115b9`）：無 Origin `403 FORBIDDEN_ORIGIN`、合法 `POST /api/pt/event` (`ja/taxi_open`) `204 X-Edge-Shield: Cloudflare-Worker-Active`、逾 1024B `413 PAYLOAD_TOO_LARGE`。
   - **Vercel Production (`www.tabijiapp.com/pt/fumu`)**：Live Chrome `390×844` 75/75 網路請求全 200/204、0 Console 錯誤、0 出現 `PWAInstallPrompt`/`ChatWidget`、`POST /api/pt/event` 回 `204`；GitHub CodeQL **`0 open alerts`**。
