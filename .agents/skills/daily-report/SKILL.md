---
name: Daily Report
description: Generates a master-level daily report using deterministic data gathering and tiered memory consolidation.
---

# Daily Report 2.0 Workflow (/daily-report)

> **架構守則 (Master-Level Doctrine)**: 
> 真正的 Master 級別報告絕對不是「流水帳」，而是「文件即程式碼 (Documentation-as-Code)」。
> 本工作流融合 **Cloudflare 確定性台帳**、**Google Mantis 顧問庫** 與 **Google Research Harness² 經驗反射器**，落實「雙軌輸出」與「大腦分層閉環」。

---

## 1. 確定性資料採集 (Hard Data Ingestion)
**禁止憑空想像。Agent 必須嚴格執行以下指令獲取真實數據：**
1. **Git 增量與攻擊面捕捉**: 執行 `git log --since="1am" --oneline` 與 `git diff HEAD~1 --stat`。
2. **資安台帳確定性核對**: 執行 `python scripts/validate_security_ledger.py`，確認 `security-coverage-ledger.json` 保持數學守恆。
3. **終端與會話日誌掃描**: 檢查今日對話中的踩坑紀錄 (Failed Paths) 與架構決策 (AD)。
4. **全棧 Quality Gate 驗證**: 確認 TypeScript (`tsc --noEmit`)、ESLint、Vitest 與 Pytest 全數綠燈。

---

## 2. 雙軌多維度知識提煉 (Dual-Track Synthesis)

### 軌道 A：人類高密度工程敘事 (Human-Readable Journal)
以資深架構師 (@architect) 視角分類：
- 🟢 **Features & Fixes**: 今日實際交付的架構與業務價值。
- 🏛️ **Architecture Decisions**: 今日做出的架構級決策（標註 AD 序號、Context、Decision 與 Trade-offs）。
- 🔴 **Technical Debt**: 今日留下的技術債與待辦清單（若已有 Commit 解決，顯式標註 `[RESOLVED in <commit>]`）。
- 🛡️ **Failed Paths**: 今日踩過的坑與失敗的嘗試（標註 FP 序號、Symptom 與 Lesson）。
- 🎯 **Next Steps**: 明日核心衝刺目標。

### 軌道 B：機器可執行不變量區塊 (Machine-Executable Invariant Rules — Auto Dream 3.0)
**在報告末端固定輸出標準 JSON 區塊，供 Auto Dream 3.0 (Mem0 生命週期引擎) 0ms 確定性分流至 6 大活躍領域庫（每檔 `<= 15 KB`）與冷封存層：**
```markdown
## 🧬 Machine-Executable Invariant Rules
```json
[
  {
    "op": "ADD" | "UPDATE" | "ARCHIVE" | "DELETE",
    "domain": "map_webgl" | "state_cache" | "ios_ui" | "offline_pwa" | "backend_concurrency" | "devops_security",
    "type": "INVARIANT_RULE" | "FAILED_PATH" | "TECHNICAL_DEBT_RESOLUTION",
    "id": "AD-..." | "FP-..." | "DEBT-...",
    "title": "Concise rule title",
    "cue": "When editing <module> or handling <condition>",
    "lesson": "Specific actionable rule (<= 450 chars total)",
    "evidence": "path/to/file.py#L10-L25",
    "supersedes": ["AD-old"],
    "ci_enforced_by": "backend/tests/test_xyz_sentinel.py",
    "status": "RESOLVED"
  }
]
```
```

---

## 3. 持久化日誌存檔 (Immutable Journaling)
1. 將完整雙軌報告存檔至：`docs/journals/YYYY-MM-DD-daily-report.md`。

---

## 4. 潛意識記憶分流、冷封存 GC 與 FTS5 重建 (Neural Memory Consolidation)
1. 執行 Auto Dream 3.0 注入指令（自動執行 `ADD`/`UPDATE`/`ARCHIVE`/`DELETE`、超 `15 KB` 預算自動驅逐至 `archive/` 並重建本地 FTS5 索引）：
   ```powershell
   python scripts/auto_dream.py --inject-report docs/journals/YYYY-MM-DD-daily-report.md; if ($LASTEXITCODE -ne 0) { exit 1 }
   python scripts/memory_index.py --rebuild; if ($LASTEXITCODE -ne 0) { exit 1 }
   ```
2. 凡具 `ci_enforced_by` 且測試檔存在者自動下沉至冷封存層；`ARCHIVE` / `RESOLVED` 項目會實體移出 Active 檔並歸檔至 `.agents/domains/archive/<domain>_archive.md`。
3. 向使用者回報：日誌存檔完畢、資安台帳守恆通過、活躍領域維持 O(1) 預算且 FTS5 索引已更新。
