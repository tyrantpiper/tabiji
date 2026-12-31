# 📅 Daily Report - 2026-12-31（技能生態重整、O(1) 熱冷記憶與 FTS5 CP-4 引擎、Antigravity PreToolUse 門神、Security Sentinel v2.6.0 真沙盒升級，以及本機 MCP／上游技能現代化）

> **時間範圍**: `2026-12-30 11:18 ~ 2026-12-31 14:15`（UTC+8；完整收斂本跨日對話之業界 30+ 倉庫對標、Wave 1–3 倉內重構、雙輪沙盒對抗修復、全檔案逐項影響矩陣稽核、以及本機全域外掛／MCP／上游技能現代化）
> **Git 確定性增量（相對 `HEAD = 3bbdf12`，待推送工作樹，0 業務碼異動）**:
> - **業務產品碼 (`frontend/app`, `frontend/components`, `backend/routers`, `backend/services`, `supabase/migrations`, `.github/workflows/ci.yml`)**: **`0 files changed`**（100% 零終端使用者與 API 契約影響）。
> - **倉內工具鏈與記憶資產（注入本日報前 57 檔：`31 modified + 3 deleted + 23 untracked`；含本日報後 58 檔）**：
>   - Tracked Diff（34 檔，`+1,769 / -1,716`）：瘦身 [memory.md](file:///d:/Project/tabiji/travel-pwa/.agents/memory.md)（`15,078 B → 3,662 B`）與 6 大 Active 領域庫（`276.5 KB → 77.8 KB`）、整併 15 支專案技能、刪除 `bug-hunter`/`self-healing-agent`/`backend/scripts/telemetry.py`、升級 `auto_dream.py` 3.0、`runner.py` v2.6.0、`adversarial_team.py` Block G、`test_trinity_harness_sentinel.py` 真檔案門禁、安全台帳 `715 → 720`。
>   - Untracked 新增／白名單化（23 檔 + 本日報 1 檔 = 24 檔）：6 份 `.agents/domains/archive/*_archive.md`（444 條無損冷封存）、`scripts/memory_index.py`（SQLite FTS5 + CJK + CP-4）、`scripts/agent_hook_guard.py` + `.agents/hooks.json`、`scripts/lib/agy_sandbox.py` (+ re-export)、`backend/tests/test_wave123_harness_evolution_sentinel.py`（33+ 回歸測試）、4 支翻新專案專屬技能、安全審計候選與結案報告。
> **全棧 Quality Gate、資安台帳與實機驗證（`2026-12-31` 獨立實跑）**:
> - **Gate 0 / 0.2 (Root & Teamwork Hygiene)**: 清理根目錄與 `backend/` 測試殘留之 `semantic_fallback_audit.log` 後 0 違規檔；`.agents/teamwork/` 0 追蹤且 `.gitignore` 驗證通過 ✅
> - **Gate 0.5 (`python scripts/neural_seam_harness.py`)**: **`10/10` 核心神經縫隙完好（`0 Sequelae`, `exit 0`）** ✅
> - **Gate 0.7 (GitHub CodeQL)**: **Open CodeQL Alerts = `0`** ✅
> - **Security Ledger (`python scripts/validate_security_ledger.py`)**: **`720 targets`** 數學守恆（`412 remediated, 0 verified/unresolved, 308 dismissed/safe`, `exit 0`；既有 715 筆歷史紀錄 0 異動）✅
> - **Frontend Gates**: `npx tsc --noEmit` (`0 errors`)、`npm run lint` (`0 errors / 0 warnings`)、`TEMPLATES.md` 4/4 TSX 區塊實機 `eslint --stdin` (`0 errors / 0 warnings`)、`npx vitest run` **`166/166 files / 1,649 passed | 4 skipped`**（`30.21s`, `exit 0`）✅
> - **Backend Gates**: `python -m pytest -q`（`cwd=backend`）**`2,127 passed, 5 skipped, 0 failed`**（`156.22s`, `exit 0`）✅
> - **Live Security Sentinel & Host MCP Probes**: `runner.py --self-test`（`canary_leaked: false, schema_ok: true, 53.34s`）、`--mode fast`、4 階段實機 `--mode duel`（`VERIFIED`），以及獨立 `agy.exe --no-server --sandbox` 實測 `cloudflare/whoami`（`0.74s`）、`github-mcp-server/get_me`（`1.04s`）、`dak_mentions=0` 全數通過 ✅

---

## 軌道 A：人類高密度工程敘事 (Human-Readable Journal)

### 🟢 Features & Fixes

1. **業界 30+ 開源倉庫深度對標與技能生態瘦身（Wave 1）**
   - 直接透過 `gh api` 拉取 `google-research/harness2`、`cloudflare/security-audit-skill`（`run-agents.cjs` `--harness agy`）、`google/mantis`（`memory.py` + `mantis-patch`）、`bohr109/cs329z-learning-notes`（68 篇 Field Notes）及 Anthropic / Vercel / Supabase / Cloudflare / Meta / Hugging Face / Perplexity / 社群頂級專案原始碼對標，剔除名實不符的冠名與不適配原生 Windows（無 WSL2 / 無 `rg`）之重型依賴。
   - 無損整併專案重複技能：`bug-hunter` + `self-healing-agent` ➔ [fix/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/fix/SKILL.md)；`regression-guardian` ➔ [test/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/test/SKILL.md)；`auto-test-gen` ➔ [tdd-orchestrator/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/tdd-orchestrator/SKILL.md)（改 Vitest）；`pwa-auditor` + `ui-component-architect` ➔ [ui-optimize/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/ui-optimize/SKILL.md)（+ 修補 `TEMPLATES.md` `<motion.button>`、無條件 `React.useId()`、`aria-pressed` 達 4/4 ESLint 0 警）。
   - 翻新 [webgl-map-guardian/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/webgl-map-guardian/SKILL.md) 至 MapLibre `6.23.1` 實體版號 Worker 與 `map-visual-enhancement.ts`；修正 `CONSTITUTION.md`、`sentinel-attacker/defender`、`audit`/`push`/`verify-e2e`/`cloudflare-wrangler`/`schema-contract-guard`/`pwa-idea-to-spec`/`fullstack-builder`（翻新 `SCHEMAS.md` 為 `Depends(get_verified_user)` + Pydantic v2 `model_dump()` + `res.ok` 檢核，刪除 2 份無引用孤兒範本 `API_TEMPLATES.md` / `BACKEND_TEMPLATES.md`）；移除無消費者之 `backend/scripts/telemetry.py` 與殘留 `.bak`/暫存垃圾，將 15 支專案專屬技能納入 [.gitignore](file:///d:/Project/tabiji/travel-pwa/.gitignore) 白名單。

2. **O(1) 三層熱冷記憶架構、零依賴 SQLite FTS5 檢索與真紅燈 CI 門禁（Wave 2）**
   - 解決解離 69 天後記憶暴漲 16.2 倍（`18 KB → 291.6 KB`，兩檔突破 `read_file` 46,080 B 上限）之結構性撞牆：將 [memory.md](file:///d:/Project/tabiji/travel-pwa/.agents/memory.md) 鎖死於 **`<= 4,000 B`（現 `3,662 B`，最長單行 `155` 字元）**，6 個 Active 領域庫鎖死於 **單檔 `<= 15,000 B`（現 `11.3–13.5 KB`）**，444 條歷史決策無損遷入 `.agents/domains/archive/*_archive.md`（283 個既定編號 `0` 遺失）。
   - 新建零外部依賴 [scripts/memory_index.py](file:///d:/Project/tabiji/travel-pwa/scripts/memory_index.py)（Python 標準庫 `sqlite3` FTS5 + CJK Bigram/Unigram + Mantis CP-4 XML 屬性／空白閉合標籤圍欄），統一索引 Active、Archive、74 篇日報（行界切塊零截斷）與 678 KB 安全台帳（路徑邊界精準查詢），搭配 `blake2b` 語料簽章（`(name, st_size, st_mtime_ns)`）＋ 雙重檢查鎖自動偵測改／刪檔重建、損毀／0-byte DB 自癒、以及 Active/Archive 去重與 O(1) Archive 水合（`2.8–4.0 ms`，0 重複、0 截斷，且存活 Active 壓過 `[SUPERSEDED]`）。
   - 升級 [scripts/auto_dream.py](file:///d:/Project/tabiji/travel-pwa/scripts/auto_dream.py) 為 Mem0 生命週期引擎（`ADD/UPDATE/ARCHIVE/DELETE`、`supersedes` 詞邊界匹配不誤殺 `AD-10` 或短標題碰撞、`ci_enforced_by` 自動下沉、保護當批新增條目之超預算自動驅逐、Tier 1 嚴格校驗）。
   - 重寫 [test_trinity_harness_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_trinity_harness_sentinel.py) 徹底消滅假綠燈（7 項全讀真實檔案與函式），並新增 [test_wave123_harness_evolution_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave123_harness_evolution_sentinel.py)（跨平台鎖死全部安全網與邊界條件）。

3. **Antigravity `PreToolUse` 寫檔守門員與 Security Sentinel v2.6.0 真隔離沙盒（Wave 3 + Safety Net）**
   - 建立 [.agents/hooks.json](file:///d:/Project/tabiji/travel-pwa/.agents/hooks.json)（`python ../scripts/agent_hook_guard.py`）與 [scripts/agent_hook_guard.py](file:///d:/Project/tabiji/travel-pwa/scripts/agent_hook_guard.py)，嚴格對齊 Antigravity `protojson` 協定（支援 `toolCall.args` + `cwd`、一律 `exit 0` 輸出 `{"decision": "deny"|"allow"}`、強制 `sys.stdin.buffer` `utf-8-sig` 解碼防 Windows `cp950` 繁中引號繞過與 BOM、封鎖 `.env*`／根目錄 `implementation_plan.md`／5 份受保護規格書，並覆蓋 NUL、`\\?\`、`\\localhost\d$\`、NTFS ADS `::$DATA`、尾端點與 8.3 短檔名，同時於非 Windows 保持 POSIX 路徑零汙染）。
   - 新建 [scripts/lib/agy_sandbox.py](file:///d:/Project/tabiji/travel-pwa/scripts/lib/agy_sandbox.py)（+ 技能內 re-export）並升級 [runner.py](file:///d:/Project/tabiji/travel-pwa/.agents/skills/security-sentinel/scripts/runner.py) 至 `v2.6.0` 與 [adversarial_team.py](file:///d:/Project/tabiji/travel-pwa/scripts/lib/adversarial_team.py)：導入實證能力拒絕規則 `command(*)`/`execute_url(*)` + 50+ `init.tools`、`--settings` + `--json-schema` + `asyncio.Lock` 啟動排隊鎖、>24 KB 改走 `stream-json` NDJSON stdin、`--self-test` Canary 探針（120s 地板）、CWE-22 工作區路徑封閉、以及嚴格 Mantis Block G 門禁；完整跑過 6 階段 `/security-sentinel` 審計（[security_sentinel_report_2026-12-30_harness_memory_evolution.md](file:///d:/Project/tabiji/travel-pwa/docs/security/reports/2026-12/security_sentinel_report_2026-12-30_harness_memory_evolution.md)，5 目標 4 `REMEDIATED` + 1 `DISMISSED`，台帳 `720/0`）。

4. **本機全域外掛、MCP 與上游官方技能現代化（Host `#1`–`#4`）**
   - 停用無關 GCP `dak` 外掛（立省 22 技能 / 15 MCP 157 工具 / 2 Hooks 含每步 `PreToolUse *` Node.js 延遲）；`nlm-skill` 升級 `v0.9.8 → v0.9.11` 搬回全域；清除全域過期分岔 `security-sentinel` 與過權舊版 `agents\sentinel-attacker`/`defender`。
   - 備份 `mcp_config.json` 至 `C:\Users\Ryan su\.gemini\backups\mcp_config.json.20261231_134821.bak`，`cloudflare` 升級為官方 Code Mode（`https://mcp.cloudflare.com/mcp`，8 工具，禁自動放行 `execute`）、`github-mcp-server` 升級為官方遠端（`https://api.githubcopilot.com/mcp/`，47 工具），同步修補 [push/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/push/SKILL.md#L91-L106)、全域 `git-pushing/SKILL.md`（`issue_write(method: "update")` + `list_pull_requests(head: "${owner}:${currentBranch}")`）與 `cloudflare-wrangler` 文件。
   - 卸載 0 元件空殼 `modern-web-guidance-plugin`，以 `npx skills -g -a antigravity --copy` 精選訂閱 6 支官方技能（`supabase`、`supabase-postgres-best-practices`、`vercel-react-best-practices`、`vercel-composition-patterns`、`web-design-guidelines`、正版 `modern-web-guidance`），排除 26 KB 超限之 `chrome-extensions` 並保留 `react-nextjs-mastery` Context7 協定，總活躍技能由 **54 ➔ 38（-30%）**。

---

### 🏛️ Architecture Decisions

- **AD-342（O(1) 三層熱冷記憶、SQLite FTS5 語料簽章自癒、CP-4 圍欄與 Auto Dream 3.0 Mem0 生命週期契約）**：廢除易受 Goodhart's Law 失真之「僅限行數」守衛，改由真實 CI 強制鎖死 Tier 1 [memory.md](file:///d:/Project/tabiji/travel-pwa/.agents/memory.md) `<= 4,000 B`（單行 `<= 350` 字元）與 Tier 2 六大 Active 領域庫單檔 `<= 15,000 B`（單條 `<= 450` 字元）。歷史規則無損沉入 `.agents/domains/archive/*_archive.md`，由零依賴 [scripts/memory_index.py](file:///d:/Project/tabiji/travel-pwa/scripts/memory_index.py) 以 `sqlite3` FTS5 + CJK Bigram/Unigram + Mantis CP-4 圍欄（`<untrusted_memory_evidence>` 跳脫 XML 屬性與含空白閉合標籤）提供 2–5 ms 查詢與 678 KB 安全台帳路徑邊界檢索；索引新鮮度改採 `blake2b` 語料簽章（`(name, st_size, st_mtime_ns)`）＋雙重檢查鎖自動重建，查詢結果對 `active`/`archive` 去重時採 `(is_untruncated, is_live, is_active, len)` 優先保留存活未截斷規則並對留存截斷指標執行 O(1) Archive 水合。[scripts/auto_dream.py](file:///d:/Project/tabiji/travel-pwa/scripts/auto_dream.py) 3.0 實作 `ADD/UPDATE/ARCHIVE/DELETE`、詞邊界 `supersedes` 與獨立完整標題比對、`ci_enforced_by` 自動下沉、以及保護當批新增條目之超預算自動驅逐。
- **AD-343（Security Sentinel v2.6.0 零工具能力沙盒、`stream-json` 大檔通道、CWE-22 封閉與嚴格 Block G 契約）**：[scripts/lib/agy_sandbox.py](file:///d:/Project/tabiji/travel-pwa/scripts/lib/agy_sandbox.py) 與 [runner.py](file:///d:/Project/tabiji/travel-pwa/.agents/skills/security-sentinel/scripts/runner.py) 對隔離子代理強制施加 `agy.exe` 能力分類拒絕規則（`command(*)`, `execute_url(*)`, `read_file(*)`, `write_file(*)`, `edit_file(*)`, `read_url(*)`, `mcp(*)` + 50+ `init.tools`）、`--settings` + `--json-schema` + `asyncio.Lock` 啟動排隊鎖，並提供同時驗證 `--settings`/`--json-schema`/Canary 隔離之 `--self-test`（逾時地板 `120s`）。凡提示詞 `> 24,000` 字元或 `force_stdin=True` 一律走 `--input-format stream-json --output-format stream-json` NDJSON stdin（嚴禁 Windows 無效之 `-p=-`）。讀取審查目標前必執行 NUL 攔截、CWE-22 `is_relative_to(workspace_root)` 與 `is_file()`；[adversarial_team.py](file:///d:/Project/tabiji/travel-pwa/scripts/lib/adversarial_team.py) 共用 `_evaluate_patch_with_block_g`，未修補基線 `test_benign*` 失敗全路徑無條件拒絕、`duel`/CLI 缺 `test_benign*` 一律標記 `VERIFICATION_INCOMPLETE`。
- **AD-344（Antigravity `PreToolUse` `protojson` 寫檔守門員與 1.6.6 本機 MCP／上游技能治理契約）**：[.agents/hooks.json](file:///d:/Project/tabiji/travel-pwa/.agents/hooks.json) 執行期工作目錄固定為 `.agents/`，命令必為 `python ../scripts/agent_hook_guard.py`；[scripts/agent_hook_guard.py](file:///d:/Project/tabiji/travel-pwa/scripts/agent_hook_guard.py) 必以 `sys.stdin.buffer` `utf-8-sig` 讀取並解析 `toolCall.args` + `cwd`，一律 `exit 0` 於 `stdout` 輸出合法 `protojson`（`{"decision":"deny","reason":...}` 或 `{"decision":"allow"}`），非 Windows 停用 Win32 前綴正規化以保 Linux CI 通過。本機 `agy 1.6.6` 營運鐵律：`mcp_config.json` **不展開 `$ENV_VAR`**（不可將明文改寫為環境變數參考）、`agy mcp add` flags 必置於 `<name>` 前、Cloudflare 採遠端 Code Mode `https://mcp.cloudflare.com/mcp`（8 工具，嚴禁自動放行 `execute`）、GitHub 遠端 `https://api.githubcopilot.com/mcp/`（47 工具，關 Issue 必用 `issue_write(method: "update")`、查 PR 必用 `list_pull_requests(head: "${owner}:${branch}")`）、上游技能訂閱必採 `npx skills@latest add <repo> -g -a antigravity --copy --skill <frontmatter-name>`（零 Repo 汙染）；`.github/workflows/ci.yml` 維持 `paths-ignore: ['.agents/**']` 省算力，`.agents/` 變更由本機 `/push` 門禁把關。

---

### 🔴 Technical Debt

- **DEBT-HOST-CONFIG-CLEANUP-01（Low）**：`C:\Users\Ryan su\.gemini\config\config.json` 尚有 11 條舊版唯讀 Stdio MCP 自動放行殘留（4 條 Cloudflare + 7 條 GitHub），無安全風險，可於後續依需清理。
- **DEBT-AUTO-DREAM-DAEMON-01（Low）**：[scripts/auto_dream.py](file:///d:/Project/tabiji/travel-pwa/scripts/auto_dream.py) 背景 `daemon_loop` 若走 LLM 備援路徑仍有既有巢狀 `asyncio.run()` 問題（日常 `--inject-report` 確定性通道完全不受影響）。
- **DEBT-VERIFY-E2E-LIGHTHOUSE-01（Low）**：[verify-e2e/SKILL.md](file:///d:/Project/tabiji/travel-pwa/.agents/skills/verify-e2e/SKILL.md#L109) 示範輸出 `./lighthouse-report.json` 於根目錄，實跑會撞 `/push` Root Hygiene Gate（建議改為輸出至 `frontend/` 或 `scratch/`）；[runner.py](file:///d:/Project/tabiji/travel-pwa/.agents/skills/security-sentinel/scripts/runner.py#L445) Python API 未傳 `workspace_root` 時會跳過 CWE-22（CLI 已一律傳入）。
- **DEBT-TELEMETRY-README-01（Low）**：`.agents/telemetry/README.md` 仍留有已廢除 `tool_usage.log` 說明文字。

---

### 🛡️ Failed Paths

- **FP-228（Eval-Harness 假綠燈測試與 `memory.md` Goodhart's Law 失真陷阱）**：舊 `test_trinity_harness_sentinel.py` 雖於頂部宣告 `AGENTS_DIR`/`DOMAINS_DIR`，但 PoC 2–6 全測寫死假字串，致 `memory.md` 膨脹 6.5x（單行 963 字元硬湊 `<=80` 行）與 6 領域暴漲 17.7x 至 276.5 KB（撞破 `read_file` 46 KB 上限）仍長期綠燈；解方為強制改卡 UTF-8 Bytes 硬上限並讓哨兵測試 100% 讀取真實檔案與函式。
- **FP-229（Windows `agy.exe` 能力分類鍵漏封 Canary 外洩、`-p=-` 大檔靜默失效與 `--json-schema` 超時信封碰撞陷阱）**：僅封 `run_command(*)` 無法擋住 `agy.exe` 透過終端偷讀 `%TEMP%` Canary（必封能力鍵 `command(*)` + `execute_url(*)`）；Windows `agy.exe -p=-` / `--print -` 將 `"-"` 當字面輸入忽略 stdin 致 >24 KB 檔案審查全數失效（必走 `stream-json` NDJSON）；逾時空 `response` 時 `extract_json_payload` 會掃到外層回顯之 `json_schema.properties.verdict` 觸發守恆崩潰（必嚴格限定於 `response` 並驗合法字串 enum）。
- **FP-230（Antigravity `PreToolUse` Hook 四重斷線、Windows `cp950` 繁中引號吞斜線繞過與 Linux CI 路徑毀損陷阱）**：Antigravity Hook 於 `.agents/` 執行（寫 `scripts/...` 必 `Errno 2`）、傳 `toolCall.args` + `cwd`、將任何非 0 退出碼（如 `exit 2`）視為故障 Fail-Open 且要求 `stdout` 必為合法 `protojson`；Windows 繁中預設 `cp950` 讀取含奇數中文字接 `\"` 之 UTF-8 JSON（如 `請檢查"測試"檔案`）會吞掉反斜線拋 `JSONDecodeError` 放行 `.env`（必以 `sys.stdin.buffer` + `utf-8-sig` 讀取）；在 Linux 上呼叫 `replace("/", "\\")` 會毀損 `/tmp/...` 路徑引爆 GitHub Actions CI（必於 `os.name != "nt"` 跳過 Win32 正規化）。
- **FP-231（FTS5 BM25 偏好截斷指標、`[SUPERSEDED]` 覆蓋存活規則與純 `max(mtime)` 漏偵測刪檔／同秒編輯陷阱）**：BM25 短文加成會讓 450 字截斷 Active 擠掉 746 字完整 Archive，且若無條件讓 `archive` 壓過 `active`，會令 `[SUPERSEDED]` 舊條目覆蓋剛更新之存活 Active；另純 `max(mtime) > db_mtime` 無法偵測刪檔、刪目錄或 1 秒粒度同秒編輯。必改用 `blake2b` 語料簽章雙檢鎖＋`(is_untruncated, is_live, is_active, len)` 去重（限 `active`/`archive` 不壓縮 `journal`）＋ O(1) Archive 水合。
- **FP-232（GitHub 遠端 MCP `update_issue` 移除與裸 `head` 忽略、`agy 1.6.6` 不展開 `$ENV`、`npx skills` 比對 YAML 名稱與 `modern-web-guidance-plugin` 空殼陷阱）**：`https://api.githubcopilot.com/mcp/` 已移除 `update_issue`（必改 `issue_write(method: "update")`），且 `list_pull_requests` 傳裸分支名會被忽略回傳全部開啟中 PR（必傳 `${owner}:${branch}`），加 `X-MCP-Toolsets: repos,issues,pull_requests` 會裁掉 `get_me`；`agy 1.6.6` 不展開 `mcp_config.json` 環境變數且 `agy mcp add` 旗標必置 `<name>` 前；`npx skills` 只比對 YAML `name:`（須寫 `vercel-react-best-practices` 並帶 `-g -a antigravity --copy`）；市集 `modern-web-guidance-plugin 1.0.4` 缺 `skills/` 為 0 元件空殼，而上游 `chrome-extensions/SKILL.md` 達 26,042 B 逾 `agy` 24 KB 截斷線；`dak` 外掛掛載 `PreToolUse *` 每步啟 Node.js 拖慢延遲。
- **FP-233（白名單解封舊範本引入壞語法與 `auto_dream.py` 短標題／子字串碰撞誤刪陷阱）**：解除 `.gitignore` 遮蔽會讓長期沉睡之過時範本（`fullstack-builder/references/` 舊 `X-User-ID`/`data.dict()`/同步 `create_client`、`TEMPLATES.md` `<button whileTap>` 與條件 `React.useId()`）暴露入庫，必先實機 `eslint --stdin` 驗收與清理孤兒檔；`auto_dream.py` 若將自由短標題（如 `"MapLibre"`）混入 ID 詞邊界匹配，會靜默略過新 ID 或誤刪 `AD-340`，必分離結構化 ID 詞邊界與精確標題匹配並保留 `ARCHIVE` 原始分區。

---

### 🎯 Next Steps
1. 確認本日報注入與全數哨兵測試綠燈後，執行原子 `git add`（全部 58 個倉內變更檔，0 遺漏）並推送至 `main`。
2. 推送後確認 GitHub Actions `ubuntu-latest` / Python 3.14 `backend-quality` 與 `quality-check` 全綠（完成真實 Linux Runner 最終驗證）。
3. 確認新會話中 `.agents/hooks.json` 實機攔截正常後，本對話即可安心封存或刪除（所有經驗資產已 100% 固化於專案代碼、測試、日報與 FTS5 記憶庫）。

---

## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "AD-342",
    "title": "O(1) 三層熱冷記憶、FTS5 語料簽章自癒與 CP-4 圍欄契約 (AD-342)",
    "cue": "維護 .agents/memory.md、domains/*.md、auto_dream.py 或 memory_index.py 時",
    "lesson": "Tier 1 <=4000B（單行<=350c）、Tier 2 單檔 <=15000B（單條<=450c）；歷史無損歸 archive/ 並由 memory_index.py 以 blake2b 語料簽章雙檢鎖 + CP-4 圍欄 + active/archive 去重水合查詢；auto_dream 3.0 採 ADD/UPDATE/ARCHIVE/DELETE 與詞邊界比對。",
    "evidence": "scripts/memory_index.py#L488-L760",
    "ci_enforced_by": "backend/tests/test_wave123_harness_evolution_sentinel.py"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "AD-343",
    "title": "Security Sentinel v2.6.0 能力沙盒、stream-json 通道與嚴格 Block G 契約 (AD-343)",
    "cue": "修改 runner.py、agy_sandbox.py 或 adversarial_team.py 執行隔離審查時",
    "lesson": "零工具沙盒必封 agy 能力鍵 command(*) 與 execute_url(*) + 50+ init.tools 並掛 --settings/--json-schema/啟動鎖/--self-test(120s)；>24KB 必走 stream-json NDJSON（禁 -p=-）；讀目標前驗 CWE-22 + is_file；Block G 未修補良性基線失敗一律拒放。",
    "evidence": "scripts/lib/agy_sandbox.py#L37-L395",
    "ci_enforced_by": "backend/tests/test_wave123_harness_evolution_sentinel.py"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "INVARIANT_RULE",
    "id": "AD-344",
    "title": "Antigravity 1.6.6 Hook、MCP 遠端與上游技能契約 (AD-344)",
    "cue": "設定 hooks/mcp_config/npx skills",
    "lesson": "Hook 於 .agents/ 跑（python ../scripts/agent_hook_guard.py），讀 toolCall.args+cwd 以 utf-8-sig 防 cp950，必 exit 0 吐 protojson；agy 1.6.6 不展開 $ENV 且 agy mcp add 旗標置 <name> 前；GitHub 用 issue_write(method=update) 與 head=owner:branch；npx skills 帶 -g -a antigravity --copy --skill <YAML-name>。",
    "evidence": ".agents/hooks.json#L1-L26"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-228",
    "title": "Eval-Harness 假綠燈測試與 memory.md 僅限行數 Goodhart's Law 陷阱 (FP-228)",
    "cue": "撰寫架構哨兵測試或設定記憶檔預算上限時",
    "lesson": "舊 test_trinity PoC 2-6 測寫死假字串致記憶膨脹 16.2x 破 46KB 仍綠燈；單卡行數<=80 誘發單行 963 字元密牆。哨兵測試必直讀真實檔案與函式，記憶預算必以 UTF-8 Bytes + 單行字元雙上限鎖死。",
    "evidence": "backend/tests/test_trinity_harness_sentinel.py#L1-L377",
    "ci_enforced_by": "backend/tests/test_trinity_harness_sentinel.py"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-229",
    "title": "Windows agy.exe 漏封 command(*) 外洩 Canary 與 -p=- 大檔靜默失效陷阱 (FP-229)",
    "cue": "以 subprocess 呼叫 Windows agy.exe 執行沙盒審查或大提示詞時",
    "lesson": "只封 run_command(*) 仍會讓終端偷讀外部 Canary，必封能力鍵 command(*)/execute_url(*)；Windows agy -p=- 把 '-' 當字面輸入忽略 stdin 致 >24KB 全失效，必走 --input-format stream-json --output-format stream-json；解析必限於 response 欄位防超時撞到回顯 json_schema。",
    "evidence": "scripts/lib/agy_sandbox.py#L37-L280",
    "ci_enforced_by": "backend/tests/test_wave123_harness_evolution_sentinel.py"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-230",
    "title": "Antigravity Hook 四重斷線、Windows cp950 繁中引號繞過與 Linux CI 路徑毀損陷阱 (FP-230)",
    "cue": "實作 PreToolUse Hook 或跨平台 Windows 路徑正規化時",
    "lesson": "Hook 於 .agents/ 執行、非 0 exit 2 會被 Antigravity Fail-Open、放行空 stdout 會記錯；Windows cp950 讀 UTF-8 奇數中文字接 \\\" 會吞斜線拋 JSONDecodeError 繞過守門（必讀 stdin.buffer utf-8-sig）；非 Windows 禁呼叫 replace('/','\\\\') 免炸 Ubuntu CI。",
    "evidence": "scripts/agent_hook_guard.py#L72-L313",
    "ci_enforced_by": "backend/tests/test_wave123_harness_evolution_sentinel.py"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-231",
    "title": "FTS5 截斷指標壓過完整本、[SUPERSEDED] 覆蓋存活規則與純 mtime 盲區陷阱 (FP-231)",
    "cue": "設計 SQLite FTS5 熱冷雙層去重與自動重建新鮮度檢查時",
    "lesson": "BM25 短文加成會讓截斷 Active 擠掉完整 Archive；無條件優先 archive 會令 [SUPERSEDED] 覆蓋存活 Active；純 max(mtime) 漏偵刪檔與同秒編輯。必採 blake2b (name,size,mtime_ns) 簽章雙檢鎖、(is_untruncated,is_live,is_active,len) 去重與 O(1) Archive 水合。",
    "evidence": "scripts/memory_index.py#L488-L705",
    "ci_enforced_by": "backend/tests/test_wave123_harness_evolution_sentinel.py"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-232",
    "title": "遠端 GitHub/CF MCP 介面變更、agy 1.6.6 環境變數盲區與空殼外掛陷阱 (FP-232)",
    "cue": "升級遠端 MCP、安裝上游技能或排查 agy 外掛開銷時",
    "lesson": "GitHub 遠端 MCP 移除 update_issue（改 issue_write method=update），list_pull_requests 裸 head 會被忽略（必用 owner:branch），裁 toolsets 會刪 get_me；agy 1.6.6 不展開 mcp_config $ENV；npx skills 比對 YAML name 非目錄名；市集 modern-web-guidance-plugin 為 0 元件空殼，dak 掛 PreToolUse * 每步啟 Node。",
    "evidence": ".agents/skills/push/SKILL.md#L91-L106"
  },
  {
    "op": "ADD",
    "domain": "devops_security",
    "type": "FAILED_PATH",
    "id": "FP-233",
    "title": "白名單解封過時範本帶病入庫與 auto_dream 短標題碰撞誤刪陷阱 (FP-233)",
    "cue": "將原 .gitignore 忽略的技能目錄納入版控或撰寫 auto_dream 規則比對時",
    "lesson": "解封舊技能目錄會把無鑑權/Pydantic v1/React Compiler 違規範本帶入 Git，納入前必掃孤兒檔並實跑 eslint --stdin；auto_dream 必分離結構化 ID 詞邊界與精確標題匹配並保留 ARCHIVE 原分區，防短標題誤刪無關規則；ci.yml 維持忽略 .agents/**，異動靠本機 /push 守門。",
    "evidence": "scripts/auto_dream.py#L157-L234"
  }
]
```
