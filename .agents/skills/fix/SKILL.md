---
name: "fix"
description: "Unified bug diagnosis, root cause analysis, and disciplined remediation gateway integrating single-hypothesis RCA, call-graph tracing, Mantis Block G dual-pass tests, clean rollback (zero patch stacking), and 3-strike circuit breaker."
version: "3.1.0"
triggers:
  - "/fix"
  - "/bug-hunter"
  - "/hunt"
  - "/heal"
  - "/self-heal"
  - "fix"
  - "修復"
  - "bug"
  - "修復問題"
  - "除錯"
  - "debug"
  - "rca"
  - "根因分析"
  - "自動修復"
  - "auto-fix"
  - "fix build"
---

# /fix Gateway 3.1: Unified RCA, Dual-Pass TDD & Clean-Rollback Remediation

> **Master Standard**: Empirical verification before every edit. Zero guesswork, zero patch stacking, zero regression.

---

## 🏛️ Core Diagnostic & Healing Principles
1. **The Single Hypothesis Law**: Formulate exactly ONE testable hypothesis before editing any file. No parallel shotgun guessing.
2. **Hierarchical Localization & Call-Graph Trace**: Narrow progressively (`Repository -> File -> Function/Block -> Line Range <= 20 lines`) using `ast_grep_search` and stack-trace caller tracing. Cite exact `file:///path#Lxx-Lyy` evidence.
3. **Dual-Mode Sandboxing**:
   - **Mode A (In-Memory Trace)**: Pure unit/logic bugs -> verify with in-memory `pytest` / `vitest` mocks (<10s, zero disk residue).
   - **Mode B (Worktree Spiking)**: Cross-module, DB, or streaming defects -> acquire an ephemeral `.worktrees/sentinel-<uuid>` via `GitWorktreePool`.
4. **Mantis-Advise Historical Intent Check**: Before altering existing guards, query historical intents with `python scripts/memory_index.py --ledger-lookup "<target_file>"` (never load raw 678 KB JSON) and apply Chesterton's Fence (`legacy_function`, `design_intent`, `regression_risk`).
5. **Zero Patch Stacking & 3-Strike Circuit Breaker**:
   - Keep patches surgical (`<= 20` lines per target where feasible; never rewrite whole files).
   - Use exact `target_content` / `replacement_content` edits (Windows CRLF resilient).
   - If Attempt 1 fails or breaks `test_benign*`, **revert to clean state (`git checkout -- <file>`) before formulating Attempt 2**.
   - Maximum **3 attempts**. On 3rd failure, stop and emit `BLOCKED.md` for human intervention.
   - If an external dependency/credential blocks local verification, mark `INCONCLUSIVE` with an explicit action plan.

---

## 🔄 Four-Stage Execution Flow

### Stage 1: Symptom, Memory & Call-Graph RCA
1. Check `.agents/memory.md`, relevant `.agents/domains/<domain>.md`, and `python scripts/memory_index.py --query "<symptom>" --top 5`.
2. Trace callers via `ast_grep_search` to isolate root cause and record `file:///path#Lxx-Lyy` + Chesterton's Fence context.

### Stage 2: Mantis Block G Dual-Pass Reproduction Contract
Write minimal reproduction tests BEFORE changing production code:
- **`test_exploit` / defect test**: Fails on unpatched code with strict `returncode == 1` (`AssertionError`, not `ImportError`/`SyntaxError`).
- **`test_benign*`**: Passes on unpatched code (`returncode == 0`), guarding legitimate behavior against lobotomized fixes.

### Stage 3: Minimal Patch & Clean-Rollback Validation
1. Apply the minimal targeted edit.
2. Run BOTH defect and benign tests (`returncode == 0` required on both).
3. Run static/regression gates (`npx tsc --noEmit`, `npm run lint`, affected `vitest` / `pytest` suites using PS 5.1 `; if ($LASTEXITCODE -ne 0) { exit 1 }`).

### Stage 4: Confidence Gate & Memory Consolidation

| Confidence Level | Score | Protocol |
| :--- | :---: | :--- |
| 🟢 **HIGH** | > 85% | Defect + benign tests green, full affected suite green -> Ready for review/commit |
| 🟡 **MEDIUM** | 60-85% | Dual contract passes but crosses module boundaries -> Request human confirmation |
| 🔴 **LOW** | < 60% | Cannot isolate root cause or multiple hypotheses remain -> STOP and interview human |

If the fix establishes a durable architectural invariant, record it via `/daily-report` (`Machine-Executable Invariant Rules` JSON with `op`, `cue`, `lesson`, `evidence`, `ci_enforced_by`).
