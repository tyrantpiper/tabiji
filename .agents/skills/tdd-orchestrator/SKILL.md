---
name: "TDD Orchestrator"
description: "Master-level Test-Driven Development and Vitest/Pytest test-generation orchestrator enforcing Google Mantis Block G benign control, strict exit code disambiguation, and Vercel/Supabase invariant contracts."
version: "2.1.0"
triggers:
  - "/tdd"
  - "TDD"
  - "測試驅動"
  - "先寫測試"
  - "生成測試"
  - "auto test"
  - "generate test"
  - "測試覆蓋"
---

# TDD Orchestrator 2.1 (Mantis Block G & Vitest/Pytest Test Generation Engine)

> **Iron Law of TDD**:
> **NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST.**
> If you haven't seen the test fail for the exact expected reason, you are not writing verified code.

---

## 🛡️ Mantis Block G Dual-Pass Contract
To prevent **Lobotomized Patches** (AI patches that turn tests green by hardcoding `return 0` or stripping functionality), all TDD suites MUST implement dual-pass contracts:

1. **`test_exploit` / defect test**: Targets the defect or missing capability.
2. **`test_benign*`**: Exercises legitimate business logic in the same module (must pass BEFORE and AFTER patch).

```mermaid
graph LR
    A["1. Write Dual Contract (Exploit + Benign)"] --> B["2. Verify Valid RED (Exploit: 1, Benign: 0)"]
    B --> C["3. Minimal Fix (Occam Bounds <= 20 lines)"]
    C --> D["4. Verify 100% GREEN (Exploit: 0, Benign: 0)"]
    D --> E["5. Architectural Invariant Check"]
```

---

## 🚦 Strict Exit Code Law (Pytest / Vitest Disambiguation)
- **`returncode == 1` (RED_CONFIRMED)**: Pure assertion failure. The test correctly captured the bug/missing feature.
- **`returncode == 0` (GREEN_SAFE)**: Test passes completely.
- **`returncode >= 2` or `< 0` (INVALID_RED)**: Syntax error, `ImportError`, missing fixture, or timeout. Fix test contract first; NEVER proceed to production code.

---

## 🧪 Automated Test Generation Standards (Frontend Vitest & Backend Pytest)
When generating new coverage for existing modules:
1. **Analyze Target & Plan Cases**: Cover happy path, boundary/empty/null inputs, error states, and module singleton reset (`__reset...ForTesting()`).
2. **Frontend (`frontend/__tests__/*.test.ts[x]`)**:
   - Use **Vitest** (`describe`, `it`, `expect`, `vi.mock`, `vi.fn`, `vi.spyOn`) + `@testing-library/react` (`render`, `screen`) + `@testing-library/user-event` (never use legacy Jest mocking APIs).
   - Mock external dependencies (`next/navigation`, `next/image`, network fetch) cleanly and reset mocks in `beforeEach`/`afterEach`.
   - Verify with `Push-Location frontend; npx vitest run __tests__/<file>.test.ts; Pop-Location`.
3. **Backend (`backend/tests/test_*.py`)**:
   - Use **Pytest** + `pytest-asyncio` + `FastAPI TestClient` / pure unit mocks — NEVER hit live production APIs or DBs.
   - Verify with `pytest backend/tests/test_<file>.py -v`.
4. **Safety**: Never weaken or delete existing tests to force green CI.

---

## 🏛️ Domain-Specific Invariant Checks
1. **Vercel / React 19 Compiler Invariants**:
   - Ensure components remain statically analyzable without artificial `useMemo` hacks.
   - Guard against SSR hydration mismatches in client state.
2. **Supabase / PostgREST Invariants**:
   - All bulk queries must observe `CHUNK_SIZE <= 50`.
   - Never expose credentials to `anon` role.
