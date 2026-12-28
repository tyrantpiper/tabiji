# 📅 Daily Report - 2026-12-26 Part 2（Phase 1＋Phase 2 安全加固：Next.js 16.5.3、雙 Cloudflare Worker JWT 6 層硬化、純 Uvicorn 容器齊平、UUID 守門升級與 Dependabot PR `#55`）

> **時間範圍**: `2026-12-26 01:32 ~ 2026-12-26 14:30`（UTC+8，接續不可變日誌 [2026-12-26-daily-report.md](file:///d:/Project/tabiji/travel-pwa/docs/journals/2026-12-26-daily-report.md) 提交 `d18d17a` 之後，完整涵蓋 Phase 1＋Phase 2 安全／容器／依賴加固與五雲部署實證）
> **Git 確定性增量 (`d18d17a..dacc5ee`, 2 Commits)**:
> - `c3a3226`（`2026-12-26 14:15:14 +0800`）: `chore(security): harden Next.js 16.5.3, Edge JWTs, Dockerfiles, and UUID sentinel`（`32 files changed, +1,845 / -636`）
> - `dacc5ee`（`2026-12-26 14:28:55 +0800`）: `chore(deps): bump the npm-dependencies group across 1 directory with 2 updates (#55)`（`2 files changed, +10 / -10`；`minisearch 7.2.0 → 7.3.0`、`zustand 5.1.0 → 5.1.1`）
> - **累計 Diff 統計 (`d18d17a..dacc5ee`)**: `32 files changed, +1,855 insertions / -646 deletions`（零 Supabase DDL/RLS 變更、零 `frontend/public/sw.js` 變更、`maplibre-gl` 維持 `6.22.0`）
> **全棧 Quality Gate、資安台帳與五雲實測結果 (`HEAD = dacc5ee`)**:
> - **Security Ledger (`scripts/validate_security_ledger.py`)**: **`671 targets`** 數學守恆（`341 remediated, 53 verified/unresolved, 277 dismissed/safe`，較 `d18d17a` 推進 `+12`：`+9 REMEDIATED / +3 DISMISSED`，`exit 0`）✅
> - **Security Sentinel (`agy.exe -p --sandbox`, 6 輪物理隔離 12 目標 100% 守恆)**: 報告歸檔於 [security_sentinel_report_2026-12-26_phase1_2_hardening.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-26_phase1_2_hardening.md)（候選檔：[candidates_phase1_2_hardening_2026-12-26.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_phase1_2_hardening_2026-12-26.json)、[candidates_phase1_2_prepush_reverify_2026-12-26.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_phase1_2_prepush_reverify_2026-12-26.json)；Round 6 複驗 `5/5 DISMISSED`，總計 `12 == 0 CONFIRMED + 9 REMEDIATED + 3 DISMISSED`）✅
> - **Neural Seam Harness (`scripts/neural_seam_harness.py`)**: **`10/10`** 核心不變量完好無損 (`exit 0`) ✅
> - **Backend Gates**: `pytest -q` **`1,918 passed, 5 skipped`**（含擴充版 `test_test_user_pool_sentinel.py` 13/13 變異外洩斷言、`exit 0`）✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0` errors)、`npm run lint` (`0` errors / `0` warnings)、`npx vitest run` **`161/161 files / 1,590 passed | 4 skipped`**、`npx next build`（Next.js `16.5.3` `exit 0`）、`npm audit --omit=dev == 0`、`npm ls semver --all`（`7.x → 7.8.6` / `6.x → 6.3.1`）✅
> - **五雲正式環境與實機驗收 (`2026-12-26`)**:
>   - **Google Cloud Run**: `Deploy Backend to Cloud Run`（Run `#51907893517`，純 Uvicorn `Dockerfile` 上線至 `antigravity-backend-00291-cx4`），`/api/health` `200 healthy` (`database: connected`) ✅
>   - **Cloudflare Workers（手動 `wrangler deploy` 有序上線）**: `tabijiapp-poi-service`（Version `07777dc6-f720-4c12-a599-4b79e3fc1eb3`）➔ `tabijiapp-edge-shield`（Version `cd87498e-c938-46a9-8396-bf93290cbb70`），線上實測 `/api/poi/all` 無票／偽造標頭均回 **`401` ＋ `Cache-Control: no-store`** ✅
>   - **Vercel Production**: `c3a3226` ➔ `dacc5ee` 皆 `READY / PROMOTED`，`https://www.tabijiapp.com/` `200 OK`、`/sw.js` `200`、`/maplibre/maplibre-gl-worker-6.22.0.mjs` `200` ✅
>   - **Chrome DevTools MCP Real-DOM E2E**: `1280×800` 與 `390×844` 亮／暗色 `0` hydration warnings、`0` JS errors、`0` broken images、`0px` overflow ✅
>   - **GitHub CI & Security**: `CodeQL` 開放告警 `0`、`Dependabot` 安全告警 `0`；PR `#54` 由 `c3a3226` 拆解取代關閉，PR `#55` 綠燈合併證實 `maplibre-gl` 群組隔離生效 ✅

---

## 軌道 A：人類高密度工程敘事 (Human-Readable Journal)

### 🟢 Features & Fixes

1. **PR `#54` 拆解取代、Next.js `16.5.3` 安全補丁與 `@serwist/next` 瘦身（`c3a3226`、`dacc5ee`）**
   - 拆解原本因夾帶鎖版 `maplibre-gl@6.23.0` 而全線紅燈的 Dependabot PR `#54`：升級 `next` 與 `eslint-config-next` `16.5.1 → 16.5.3`（修補 5 HIGH ＋ 3 MOD）、20 項安全小包與 `tw-animate-css 1.5.0`。
   - 移除全倉僅單點引入之冗餘 `@serwist/next`，將 [frontend/app/sw.ts](file:///d:/Project/tabiji/travel-pwa/frontend/app/sw.ts) 切換至位元完全等價之 `@serwist/turbopack/worker`，並保留 `"semver@^7.0.0": "^7.8.6"` override（因 `@serwist/turbopack` 仍依賴 `semver@7.8.5`）。
   - 於 [frontend/package.json](file:///d:/Project/tabiji/travel-pwa/frontend/package.json) 精確鎖定 `maplibre-gl@6.22.0`，並於 [.github/dependabot.yml](file:///d:/Project/tabiji/travel-pwa/.github/dependabot.yml) 加入 `exclude-patterns: ["maplibre-gl"]`；隨後 PR `#55`（`minisearch 7.3.0`、`zustand 5.1.1`）以 2 套件純綠燈自動過關並合併，驗證隔離有效。

2. **雙 Cloudflare Worker（`edge-shield` & `poi-service`）JWT 6 層硬化（`c3a3226`）**
   - 修補 `1338678` 上線 180 天 `type="mcp_refresh"` 後雖遭 Cloud Run `deps.py` 拒收、卻仍可能穿透邊緣存取 D1 `/api/poi/*` 的防線缺口。
   - 同步升級 [cloudflare/edge-shield/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/edge-shield/worker.js) 與 [cloudflare/poi-service/worker.js](file:///d:/Project/tabiji/travel-pwa/cloudflare/poi-service/worker.js) `verifyJwtSub()`：強制 `alg === "HS256"`、`iss === "tabiji-core"`、`type === "device_session"`（封殺 `mcp_refresh` 與 `tabiji-oauth-code`）、RFC 4648 §3.5 正規未填充 Base64url ＋ 嚴格 32-byte 簽章、$O(n)$ `jsonNestingExceeds(32)`、先驗證 HMAC 才執行 `JSON.parse`、以 `hasOwnProperty` 核驗 `exp`/`nbf`、嚴格 `Bearer ` 與小寫 RFC 4122 UUID v4 正規化（含 Service-Binding `X-User-ID` 回退路徑），並於 `401`/`503` 及 `poi-service` `jsonResponse()` 統一注入 `Cache-Control: no-store`（維持 0 `TextDecoder`、0 具名 `export` 守住 VM 測試沙盒）。

3. **後端雙容器純 Uvicorn 齊平與 `.dockerignore` 密鑰衛生（`c3a3226`）**
   - [backend/Dockerfile](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile) 拔除無效 `--threads 8` 與已棄用 Gunicorn `UvicornWorker`，改為 shell-form `exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8080} --timeout-keep-alive 65 --timeout-graceful-shutdown 8 --no-access-log`（保留 `SEAM-09` `>=65s` keep-alive、PID 1 `SIGTERM` 優雅停機與非 root `appuser`）。
   - 依 Round 5 Sentinel 審查同步齊平 [backend/Dockerfile.prod](file:///d:/Project/tabiji/travel-pwa/backend/Dockerfile.prod)（補非 root `appuser`、`--port ${PORT:-8000}`、`--timeout-graceful-shutdown 8`、`--no-access-log`）並擴充 [backend/.dockerignore](file:///d:/Project/tabiji/travel-pwa/backend/.dockerignore)（`.env.*`、`**/.env*`、`*.pem`、`*.key` 與尾端 `!.env.example`，以 20/20 Moby `patternmatcher` 模擬通過）。

4. **受保護 UUID 防外洩守門全面鎖死 ＋ 4 支計時測試去抖動（`c3a3226`）**
   - [backend/tests/test_test_user_pool_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_test_user_pool_sentinel.py) 鎖入 `MAIN_USER_SHA256`、`PIG_USER_SHA256`、`AIMEE_USER_SHA256`，擴大掃描根目錄至 `docs/security`、`supabase/migrations`、`cloudflare`（僅白名單不可變歷史遷移 `20261014_standardize_test_users.sql` 與 `.gitignore` 鏡像 `findings_*.json`），並以合成 RFC 4122 v4 佔位符清理 10 支追蹤測試檔與 1 支歷史補丁 diff 之殘留明文 UUID。
   - **架構裁決（Step 975）**：明確決定**不重寫舊 Git 歷史抹除既有提交中之 UUID**（UUID 非認證憑證，帳號權限由 `SESSION_SECRET_KEY` JWT 與後端授權把關；改歷史會破壞全部遠端 commit SHA 連結與 PR 稽核鏈，現改以 SHA-256 哨兵防未來誤複製打真資料）。
   - 去抖動 4 處計時測試（11 處 Python + 1 處 Node 改暖機 1 次＋取 3 次最小 `<250ms`；[expense-dialog.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/components/expense-dialog.tsx) 補 `runAsyncTask`、`Array.isArray(list)`、`isMounted` 與 `clearTimeout`；[trip-days-and-picker.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/trip-days-and-picker.test.tsx) 補 mock `@/lib/currency` 阻斷外網 `cdn.jsdelivr.net`；[partner-portal-sentinel.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/partner-portal-sentinel.test.tsx) 升級 lookahead-guarded $O(n)$ 隔離正則）。

---

### 🏛️ Architecture Decisions

- **AD-327（Edge Worker JWT 6 層硬化、純 Uvicorn 容器齊平、UUID 守門不洗舊史與 Dependabot 鎖版隔離契約）**：
  - **Context**：雙 Cloudflare Worker 原缺乏 JWT `type`/`iss`/正規 Base64url/深度/`no-store` 檢查；Gunicorn `UvicornWorker` 已棄用且 `Dockerfile.prod` 漏非 root 與優雅關機；Dependabot 單群組混入鎖版 `maplibre-gl` 連坐阻斷 Next.js 5 HIGH 安全修補；受保護 UUID 仍殘留於舊公開測試且 `test_test_user_pool_sentinel.py` 漏掃 `docs/security`/`supabase/migrations`/`cloudflare`。
  - **Decision**：
    1. `edge-shield/worker.js` 與 `poi-service/worker.js` `verifyJwtSub()` 強制 `alg==="HS256"`、`iss==="tabiji-core"`、`type==="device_session"`（擋 `mcp_refresh`/`tabiji-oauth-code`）、RFC 4648 §3.5 正規 base64url + 32B 簽章、$O(n)$ `jsonNestingExceeds(32)`、HMAC 先於 `JSON.parse`、`exp`/`nbf`（`hasOwnProperty`）、小寫 UUID v4、`Cache-Control: no-store`，並嚴禁引入 `TextDecoder` 或具名 `export`。
    2. `backend/Dockerfile` 與 `backend/Dockerfile.prod` 齊平非 root `appuser` 與純 Uvicorn `exec uvicorn ... --timeout-keep-alive 65 --timeout-graceful-shutdown 8 --no-access-log`；`.dockerignore` 必涵蓋 `.env.*`/`**/.env*`/`*.pem`/`*.key` 與 `!.env.example`。
    3. `.github/dependabot.yml` 排除刻意鎖版之 `maplibre-gl`（並於後續 Phase 4 同步排除 `react-map-gl`）免打包連坐；刪除冗餘 `@serwist/next` 切 `@serwist/turbopack/worker` 時必保留 `semver@^7.0.0` override。
    4. `test_test_user_pool_sentinel.py` 永久鎖定 `MAIN_USER`/`PIG`/`AIMEE` SHA-256 並擴大掃描至 `docs/security`/`supabase/migrations`/`cloudflare`；**明確決議不重寫舊 Git 歷史抹 UUID**。
  - **Trade-offs**：Windows 開發機無安裝 `docker` CLI，容器改動係透過靜態哨兵測試、Cloud Run 遠端雲端實建部署與 Moby `patternmatcher` 模擬雙重驗證（詳見安全報告揭露）。

---

### 🔴 Technical Debt（本波次結案進度）
- **`[PARTIALLY RESOLVED in c3a3226 / dacc5ee]` `DEBT-B2-INFRA-AND-DEPS-01`**：完成 `Dockerfile`/`Dockerfile.prod`/`.dockerignore` 清理、雙 Edge Worker JWT `iss`/`type` 硬化、拆解取代 PR `#54`、移除 `@serwist/next`、`MAIN_USER`/`PIG`/`AIMEE` UUID 守門與 4 支計時測試去抖動；尚餘末尾 3 項低優先衛生項（`push/SKILL.md` CodeQL、`cloudinary.py` SHA-256、`main.py` 婉拒卸載工具），將於次日 `7db91d6` 全部結案。

---

### 🛡️ Failed Paths

- **FP-212（Dependabot 群組連坐阻斷 Next.js 安全修補、刪 `@serwist/next` 誤撤 `semver` Override 與純 Uvicorn 預設關機／日誌陷阱）**：Dependabot 單一群組將 `maplibre-gl 6.23.0` 與 `next 16.5.3`（5 HIGH + 3 MOD）打包導致全案紅燈受阻；移除 `@serwist/next` 後若順手刪掉 `semver@^7.0.0` override 會立刻復活 `CVE-2026-137201`（`@serwist/turbopack` 仍依賴 `semver@7.8.5`）；由 Gunicorn 切換純 Uvicorn 時若漏設 `--timeout-graceful-shutdown 8` 與 `--no-access-log`，遇活躍 SSE 會於 Cloud Run 10s SIGKILL 跳過 `lifespan` 清理，且每 5s `/health` 與 query string 會灌爆 Cloud Logging。
- **FP-213（`partner-portal-sentinel` 二次回溯 ReDoS、全數字合成 UUID 空測 `.upper()`、雙 Worker 負例空測與 401 遭標 `public` 陷阱）**：Round 3 Sentinel 實證 `partner-portal-sentinel.test.tsx` 舊 `PARTNER_*k+x` 正則遇長字串觸發二次回溯 ReDoS（改為 lookahead-guarded $O(n)$ 正則並實測 27 組惡意輸入 `0.03ms–0.94ms`）；`test_cloudinary_sign_sentinel.py` 若將待測 UUID 換成全數字 `"00000000-0000-4000-8000-000000000006"` 會令 `uid_lower.upper()` 大小寫正規化防線空測化（須含十六進位字母）；`prod-auth-and-edge-resilience.test.ts` 中 `zeroExpJwt`/`nonUuidJwt` 若漏補 `type: "device_session"` 會提前死在缺 `type` 致既有負例空測；且線上實測發現 `poi-service` 與 `edge-shield` 漏設 `Cache-Control: no-store` 會使 401 回應被邊緣標記為 `public, max-age=0, must-revalidate`。

---

### 🎯 Next Steps
1. 推進 **Phase 3（Track C 免費 AI 體驗升級 ＋ Step 0 `/api/oauth/token` 限流）**：接通 C3 搜尋去重、C1 世界時間、C4 雙入口假日注入與 C2 全球自適應 Open-Meteo 天氣。
2. 推進 **Phase 4** 結案剩餘衛生項、公開分享頁 `'use cache'`、安全帳本 53 筆清零與 Supabase RLS/索引整併。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "INV-EDGE-JWT-PURE-UVICORN-AND-UUID-SENTINEL-01",
    "title": "Edge Worker JWT 6 層硬化、純 Uvicorn 容器齊平、UUID 守門不洗舊史與 Dependabot 隔離契約 (AD-327)",
    "content": "cloudflare/edge-shield/worker.js 與 cloudflare/poi-service/worker.js 之 verifyJwtSub() 必強制 alg==='HS256'、iss==='tabiji-core'、type==='device_session'（阻擋 mcp_refresh 與 tabiji-oauth-code 穿透 D1）、RFC 4648 §3.5 正規未填充 base64url + 32B 簽章、O(n) jsonNestingExceeds(32)、先驗 HMAC 再 JSON.parse、hasOwnProperty 驗 exp/nbf、嚴格 Bearer 單空格、小寫 UUID v4 正規化（含 Service-Binding X-User-ID）與 Cache-Control: no-store，並維持 0 TextDecoder / 0 具名 export。backend/Dockerfile 與 Dockerfile.prod 必齊平非 root appuser 與純 Uvicorn（exec uvicorn ... --timeout-keep-alive 65 --timeout-graceful-shutdown 8 --no-access-log），.dockerignore 必排除 .env.*/**/.env*/*.pem/*.key 並保留 !.env.example。.github/dependabot.yml 必排除刻意鎖版之 maplibre-gl（並隔離 react-map-gl）防連坐阻斷 Next.js 安全修補；刪 @serwist/next 切 @serwist/turbopack/worker 仍須保留 semver@^7.0.0 override。test_test_user_pool_sentinel.py 鎖定 MAIN_USER/PIG/AIMEE SHA-256 並覆蓋 docs/security、supabase/migrations、cloudflare；明確不重寫舊 Git 歷史抹 UUID。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-212",
    "title": "Dependabot 群組連坐阻斷安全修補、誤刪 semver Override 與純 Uvicorn 關機／日誌陷阱 (FP-212)",
    "content": "Dependabot 單群組混入鎖版 maplibre-gl 會連坐阻斷 Next.js 5 HIGH 安全補丁；刪除冗餘 @serwist/next 改用 @serwist/turbopack/worker 後若順手移除 semver@^7.0.0 override 會復活 CVE-2026-137201（@serwist/turbopack 仍依賴 7.8.5）；Cloud Run 切換純 Uvicorn 預設 timeout_graceful_shutdown=None 且 access_log=True，漏設 --timeout-graceful-shutdown 8 --no-access-log 會導致活躍 SSE 遭 10s SIGKILL 跳過 lifespan 清理，且每 5s /health 與 query string 灌爆 Cloud Logging。"
  },
  {
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-213",
    "title": "partner-portal-sentinel ReDoS、全數字 UUID 空測 .upper() 與雙 Worker 負例／no-store 陷阱 (FP-213)",
    "content": "partner-portal-sentinel.test.tsx 舊 PARTNER_*k+x 正則觸發二次回溯 ReDoS（必改 lookahead-guarded O(n) 正則）；測試大小寫正規化若換用全數字合成 UUID（00000000-0000-4000-8000-000000000006）會使 .upper() 防線空測化（必含十六進位字母）；prod-auth-and-edge-resilience.test.ts 舊負例（zeroExpJwt/nonUuidJwt）若漏補 type:'device_session' 會提前死於缺 type 致原斷言空測；雙 Worker 漏設 Cache-Control: no-store 會讓 401 回應遭邊緣標記為 public, max-age=0, must-revalidate。"
  }
]
```
