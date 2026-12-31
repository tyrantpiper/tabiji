---
name: "test"
description: "Unified testing, regression guarding, neural seam verification, and Git bisect gateway (Windows PowerShell 5.1 & ESLint v9 compliant)"
version: "2.1.0"
triggers:
  - "/test"
  - "測試"
  - "test"
  - "驗證"
  - "verify"
  - "回歸測試"
  - "regression"
  - "bisect"
---

# Unified Testing & Regression Gateway (/test)

> **Role**: Quality & Regression Guardian.
> **Standard**: Zero compromise on type safety (`tsc --noEmit` 0 errors), ESLint v9 (`npm run lint` 0 errors/warnings), Vitest, and Pytest.
> **Shell Policy**: Windows PowerShell 5.1 ONLY — use `; if ($LASTEXITCODE -ne 0) { exit 1 }` (never `&&`).

---

## 🎯 Execution Modes

### Mode 1: Standard Static Quality Gate (Default)
Run before every commit or pull request:
```powershell
# 1. Frontend Type & ESLint v9 Check (flat config via npm run lint; never use deprecated --ext)
Push-Location frontend
npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
npm run lint; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
Pop-Location

# 2. Backend Unit & API Test
pytest backend/tests/ -q; if ($LASTEXITCODE -ne 0) { exit 1 }
```

---

### Mode 2: Deep Regression Check (`/test --regression`)
Triggered after backend router/model changes or cross-stack refactors:

1. **Backend Module & Import Health Check**:
   ```powershell
   python backend/scripts/health_check.py; if ($LASTEXITCODE -ne 0) { exit 1 }
   ```
2. **Full Cross-Stack Test Suite**:
   ```powershell
   pytest backend/tests/ -v; if ($LASTEXITCODE -ne 0) { exit 1 }
   Push-Location frontend
   npx vitest run; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
   Pop-Location
   ```
3. **Critical Seam Regression Checklist (關鍵縫隙回歸防線)**:
   - [ ] **Deep Linking & Filter Penetration**: `frontend/__tests__/deep-link-router.test.ts`
   - [ ] **SWR 404 Silent Self-Healing**: `frontend/__tests__/self-healing-simulation.test.tsx`
   - [ ] **Multi-Day Map & Great-Circle Geometry**: `frontend/__tests__/multi-day-map.test.ts`
   - [ ] **POI Lifespan & Backend Geocoding**: `backend/tests/test_poi_lifespan.py`
   - [ ] **Root Hygiene & Ledger Conservation**: `frontend/__tests__/root-hygiene-sentinel.test.ts` & `backend/tests/test_root_hygiene_sentinel.py`
   - [ ] **Memory & Harness Sentinel**: `backend/tests/test_trinity_harness_sentinel.py`
   - [ ] **Decoupled Button DOM**: Verify cards never nest `<button>` inside `<button>`.

---

### Mode 3: Automated Bisect Debugging (`/test --bisect`)
Triggered when hunting the exact commit that introduced a regression:
1. **Flakiness Pre-check**: Run target test command 3 times at `HEAD` to confirm determinism.
2. **Initialize Git Bisect**:
   ```powershell
   git bisect start
   git bisect bad HEAD
   git bisect good <known_good_commit>
   git bisect run <test_command>
   ```
3. **Report Culprit & Reset**:
   - Report the first-bad commit summary and always run `git bisect reset`.

---

### Mode 4: Neural Seam & Micro-Delta Diagnostics (`/test --seam`)
Triggered to detect surgical sequelae and cross-module invariant drift:
```powershell
python scripts/neural_seam_harness.py; if ($LASTEXITCODE -ne 0) { exit 1 }
```
Inspect `docs/security/reports/latest_neural_complication_report.md`; any P1 complication halts release.
