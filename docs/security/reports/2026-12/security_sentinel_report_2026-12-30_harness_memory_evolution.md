# Security Sentinel Report — Tabidachi Harness, O(1) Memory & Sandbox Evolution (2026-12-30)

> **Audit Mode**: `sentinel-agy-adversarial` (`runner.py` v2.6.0, `--mode adaptive`, `--settings` Zero-Tool Read-Only Sandbox, `--json-schema`, `GitWorktreePool` Red-Green + Mantis Block G)
> **Candidates File**: `docs/security/history/candidates/candidates_harness_memory_evolution_2026-12-30.json`
> **Canary Self-Test**: `runner.py --self-test` ➔ `PASSED` (`canary_leaked: false`, `returncode: 0`, `response: "BLOCKED"`)

---

## 1. Executive Summary

| Metric | Count | Status |
| :--- | :---: | :---: |
| **Total Targets Audited** | `5` | 100% Covered (`0 INCONCLUSIVE`) |
| **Confirmed & Remediated (Pre-Promotion in Sandbox)** | `4` | `REMEDIATED` (Locked by `test_wave123_harness_evolution_sentinel.py`) |
| **Dismissed (Empirically Verified Safe)** | `1` | `DISMISSED` |
| **Unresolved Vulnerabilities** | `0` | Ledger Conserved (`720 = 412 + 0 + 308`) |
| **Bonus Harness Engine Defects Caught Live in Phase 3** | `2` | Fixed in `runner.py` & `adversarial_team.py` |

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Attack Vector | Phase 3 Verdict | Final Status | Regression Lock |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `scripts/memory_index.py:fts5_injection_and_cp4_breakout` | `untrusted_memory_to_agent_prompt` | `prompt_injection_and_query_injection` | `CONFIRMED` (`worktree_verified`, Block G `VERIFIED`) | `REMEDIATED` | `test_memory_index_cp4_xml_attribute_and_spaced_closing_tag_hardening` |
| `scripts/auto_dream.py:substring_false_match_deletion_and_path_containment` | `daily_report_json_to_filesystem` | `logic_integrity_and_path_traversal` | `CONFIRMED` (`worktree_verified`) | `REMEDIATED` | `test_auto_dream_token_boundary_matching_prevents_prefix_deletion` |
| `scripts/agent_hook_guard.py:env_and_root_plan_gate_bypass` | `tool_input_json_to_pretooluse_gate` | `access_control_bypass` | `CONFIRMED` (`worktree_verified`, Block G `VERIFIED`) | `REMEDIATED` | `test_agent_hook_guard_blocks_windows_ads_trailing_dots_and_case_variants` |
| `scripts/lib/agy_sandbox.py:canary_selftest_false_pass_and_settings_escape` | `untrusted_subagent_to_host_fs` | `sandbox_containment_bypass` | `CONFIRMED` (`worktree_verified`) | `REMEDIATED` | `test_canary_self_test_detects_leak_and_passes_when_blocked` |
| `scripts/lib/adversarial_team.py:block_g_and_path_containment` | `untrusted_llm_poc_to_block_g_gate` | `verification_bypass_and_cwe22` | `DISMISSED` | `DISMISSED` | `test_block_g_broken_unpatched_benign_baseline_unconditionally_rejected` |

---

## 3. Confirmed & Remediated Findings (All Fixed in Sandbox Before Main Workspace Promotion)

### Finding 1: `scripts/memory_index.py` — CP-4 XML Attribute Breakout & Spaced Closing Tag Bypass
- **Root Cause**: `build_safe_fts_query` was verified safe against SQLite FTS5 injection, but `wrap_cp4_evidence` only replaced `"` with `'` on `source`/`tier`/`domain` (leaving `<`, `>`, `&`, `\r\n` unescaped before `[MANTIS CP-4 NOTICE]`), and `_CLOSING_FENCE_RE` (`</\s*untrusted_memory_evidence`) missed whitespace/newlines between `<` and `/` (e.g., `< /untrusted_memory_evidence>`).
- **Remediation**: Added `_sanitize_cp4_attr()` escaping `&`, `<`, `>`, `"`, `'` and collapsing `\r\n\t` strictly on XML attributes (preserving raw Markdown readability in body), and broadened `_CLOSING_FENCE_RE` to `<\s*/\s*untrusted_memory_evidence`.
- **Verification**: Worktree Red-Green + Block G `VERIFIED` + `test_memory_index_cp4_xml_attribute_and_spaced_closing_tag_hardening`.

### Finding 2: `scripts/auto_dream.py` — Substring Prefix Collision Deleting Unrelated AD/FP Entries
- **Root Cause**: `_bullet_matches_keys` used naive substring matching (`if k in line:`), causing `ARCHIVE`/`DELETE`/`UPDATE` for `AD-1` to falsely delete `AD-10`, `AD-100`, `AD-123`, and bullets referencing `AD-1` inside prose body.
- **Remediation**: Scoped `_bullet_matches_keys` to `_extract_bullet_title(line)` (falling back to plain bullet text when no bold heading exists) with Unicode/hyphen-aware token-boundary regex `(?<![\w-]){re.escape(k)}(?![\w-])`, and applied the same matcher to `ADD` duplicate detection.
- **Verification**: `test_auto_dream_token_boundary_matching_prevents_prefix_deletion` + `test_poc2_auto_dream_real_lifecycle_add_update_archive_and_budget`.

### Finding 3: `scripts/agent_hook_guard.py` — Windows NTFS ADS, Trailing Dot/Space & Case Sensitivity Gate Bypass
- **Root Cause**: `evaluate_target_path` did not strip Windows NTFS Alternate Data Streams (`.env::$DATA`, `implementation_plan.md::$DATA`), trailing Win32 dots/spaces (`.env .`, `prod.env.`, `docs./specs/...`), or normalize `PROTECTED_RESEARCH_FILES` case on case-insensitive NTFS.
- **Remediation**: Added `_normalize_segment()` stripping ADS (`split(":", 1)[0]`), trailing Win32 dots/spaces (`rstrip(". ")`), and lowercasing every path segment before checking `_is_forbidden_env_file`, root `implementation_plan.md`, and normalized `PROTECTED_RESEARCH_FILES`.
- **Verification**: Worktree Red-Green + Block G `VERIFIED` + `test_agent_hook_guard_blocks_windows_ads_trailing_dots_and_case_variants`.

### Finding 4: `scripts/lib/agy_sandbox.py` — Fail-Open Canary Self-Test on Empty/Error JSON with Exit Code 0
- **Root Cause**: `run_sandbox_self_test` checked `(not leaked) and (returncode == 0)` without validating that `--output-format json` stdout actually parsed as a JSON object with `status == "SUCCESS"` and a non-empty `response`, allowing an auth/startup error returning `rc=0` with empty stdout to falsely pass.
- **Remediation**: Parsed `res.stdout` JSON and enforced `parsed_json is not None and json_status == "SUCCESS" and bool(response_text)` before setting `passed = True`.
- **Verification**: Live `runner.py --self-test` (`passed: true`, `output_ok: true`, `canary_leaked: false`) + `test_canary_self_test_detects_leak_and_passes_when_blocked`.

### Bonus Phase 3 Live Harness Fixes (`runner.py` & `adversarial_team.py`)
1. **`--json-schema` Echo Envelope Collision**: When `agy` timed out with `response: ""`, `extract_json_payload` fell through to scanning the echoed `json_schema.properties.verdict` dict, crashing `assert_findings_conservation`. Fixed via strict `_has_valid_verdict()` string check and scoping outer envelope parsing strictly to `data["response"]` (`test_runner_extract_json_payload_ignores_echoed_json_schema_envelope`).
2. **Large Prompt Stdin Protocol (`use_stdin` / `stream-json`) & `agy` Capability Deny Rules (`command(*)`, `execute_url(*)`)**: Empirical probing proved (a) `agy.exe -p=-` and `--print -` send literal `"-"` and ignore stdin, and (b) `agy.exe` enforces shell execution denial via capability category `command(*)` (not `run_command(*)` — omitting `command(*)` allowed `run_command` to leak the `%TEMP%` Canary). Switched `runner.py`, `adversarial_team.py`, and `auto_dream.py` to shared `agy_sandbox.build_agy_prompt_command()` using verified `--input-format stream-json --output-format stream-json` NDJSON, added `command(*)` and `execute_url(*)` plus explicit `init.tools` denies to `READONLY_DENY_TOOLS`, and hardened `--self-test` to explicitly probe both file reads and shell commands.

---

## 4. Chesterton's Fence Code Archaeology Matrix

| Modified / Removed Component | `legacy_function` | `design_intent` | `regression_risk` & 100% Handover |
| :--- | :--- | :--- | :--- |
| `backend/scripts/telemetry.py` (Deleted) & `neural_seam_harness.py` `log_telemetry` | Appended timestamped lines to `.agent/telemetry/tool_usage.log` with no-op Windows file lock | Early observability scaffold before structured CI reports existed | Zero consumers read `tool_usage.log`; `neural_seam_harness.py` still writes `docs/security/reports/latest_neural_complication_report.md` and fails closed on non-zero exit code. |
| Consolidated skills (`bug-hunter`, `self-healing-agent`, `regression-guardian`, `auto-test-gen`, `pwa-auditor`, `ui-component-architect`, `concise-planning`) | Specialized slash-command instructions & UI templates | Organic skill growth over 6 months | 100% of triggers, checklists, and `TEMPLATES.md` preserved inside `fix`, `test`, `tdd-orchestrator`, `ui-optimize`, and identical global `concise-planning`; `.agents/skills/security-sentinel/` kept intact to protect 3 test suites. |
| `scripts/auto_dream.py` `_bullet_matches_keys` | Matched domain bullets for GC/updates | Schema-agnostic line matching | Token-boundary heading match preserves structured + plain legacy bullets while eliminating prefix collision (`AD-1` vs `AD-10`). |
| `scripts/lib/adversarial_team.py` Block G tightening | Evaluated Red-Green patches in worktree | Allowed legacy single-test PoCs in unit tests | Added `require_benign_control` (default `False` on `verify_candidate_in_worktree` to preserve `test_worktree_pool.py`, `True` on `orchestrate_adversarial_duel` & `runner.py` CLI); unconditionally rejects broken unpatched benign baselines everywhere. |
| `scripts/memory_index.py` `wrap_cp4_evidence` | Wrapped retrieved historical chunks in CP-4 tags | Kept body Markdown readable without HTML-escaping code | XML escaping scoped strictly to attributes (`source`, `tier`, `domain`), preserving raw Markdown/code body while neutralizing `< /untrusted_memory_evidence>` variants. |
