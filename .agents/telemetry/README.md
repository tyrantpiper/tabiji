# Telemetry Data Schema (Decommissioned Legacy Reference)

> **Status**: **Decommissioned as of commit `73f4d06`** (O(1) FTS5 memory & Sentinel v2.6.0 overhaul).
> The 3 legacy `.log` files below (`tool_usage.log`, `error_events.log`, `evolution_history.log`) are no longer written or consumed by any active workflow or script.
>
> **Active Replacements**:
> - Neural seam diagnostics: `docs/security/reports/latest_neural_complication_report.md` (via `scripts/neural_seam_harness.py`)
> - Security coverage & audit telemetry: `docs/security/security-coverage-ledger.json` (validated via `scripts/validate_security_ledger.py`)
> - Daily engineering & evolution history: `docs/journals/` + `.agents/domains/` (indexed via `scripts/memory_index.py`)

---

## Legacy Schemas (Archived — Do Not Recreate)

### 1. `tool_usage.log` *(Decommissioned)*
Previously recorded tool execution rows:
```csv
timestamp, tool_name, success(bool), duration_ms, context_task
2026-01-15T12:00:00Z, run_command, true, 1200, "build"
```

### 2. `error_events.log` *(Decommissioned)*
Previously recorded workflow failures:
```json
{
  "timestamp": "...",
  "workflow": "/dep-upgrade",
  "step": "3",
  "error": "Conflict in peerDependencies",
  "resolution": "manual"
}
```

### 3. `evolution_history.log` *(Decommissioned)*
Previously recorded Sentinel/Skill-Refiner edits:
```markdown
- [2026-01-15] Refined `dep-upgrade` to add safety valve (Approved by User)
```
