# Security Sentinel Report — Wave 5 AI Latency, Auth Fast-Fail & Telemetry Hardening (Modules 5A–5E)

- **Audit Date**: `2026-12-06`
- **Baseline Git HEAD**: `c22bb968fcb712ea8a138e87e2aa2639e4de7b6c` (`main`, layered atop uncommitted Wave 4 + 4.1)
- **Audit Mode**: 6-Phase Cloudflare ✕ Google Mantis (Block G Benign Control) ✕ Harness² Conservation ✕ Physical `agy.exe --sandbox` Isolation (`runner.py --mode fast`) + Isolated Git Worktree Sandbox (`.worktrees/wt-wave5-sandbox`, unlinked & pruned post-verification)
- **Candidate Patch Artifact**: `docs/security/history/patches/patch_candidate_wave5_2026-12-06.diff` (exact byte-match of `git diff HEAD -- backend/ frontend/`)
- **Preserved Wave 4 Artifact**: `docs/security/history/patches/patch_candidate_wave4_2026-12-04.diff` (`102,435 B`, untouched)
- **Deferred / Non-Scope**: Optional Module 5F (`/api/chat` non-streaming image pre-retrieval), `tabijiapp-edge-shield` (`request_limit_fail_open: false`), Supabase orphan trip `c1ba0577-7897-4b1a-b1a5-f0e391701f63`
- **Sentinel Test Suite**: `backend/tests/test_wave5_live_telemetry_hardening_sentinel.py` (30 cases: 6 Mantis Block G benign controls + 24 exploit/regression PoCs incl. seeded 600-case differential fuzzing covering Modules 5A–5E, Safety-Net Fixes ①–⑥ & Round 2 Review Hardening)

---

## 1. Executive Summary & Harness² Conservation

| Phase / Run | Total Validated | Confirmed | Dismissed | Inconclusive | Conservation Check | Artifact |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Pre-Patch (`wt-wave5-sandbox`, `runner.py --mode fast`, 180s)** | 5 | 4 | 0 | 1 | `4 + 0 + 1 == 5` ✅ | `docs/security/history/candidates/candidates_wave5_pre_2026-12-06.json` (`findings_wave5_pre_2026-12-06.json` gitignored) |
| **Post-Patch R1 (`wt-wave5-sandbox`, `runner.py --mode fast`, 180s)** | 6 | 0 | 6 | 0 | `0 + 6 + 0 == 6` ✅ | `docs/security/history/candidates/candidates_wave5_post_2026-12-06.json` (`findings_wave5_post_2026-12-06.json` gitignored) |
| **Post-Patch R2 (Review Hardening, `runner.py --mode fast`, 180s)** | 6 | 0 | 4 | 2 | `0 + 4 + 2 == 6` ✅ | `docs/security/history/candidates/candidates_wave5_post_r2_2026-12-06.json` (`findings_wave5_post_r2_2026-12-06.json` gitignored) |
| **Post-Patch R3 (5C split + 5D retry, `runner.py --mode fast`, 180s)** | 3 | 0 | 2 | 1 | `0 + 2 + 1 == 3` ✅ | `docs/security/history/candidates/candidates_wave5_post_r3_2026-12-06.json` (`findings_wave5_post_r3_2026-12-06.json` gitignored) |

*Note on Pre-Patch `INCONCLUSIVE`*: `backend/main.py:wave5_5b_spatial_substring_false_positive_and_serial_geo` returned a validator subagent formatting failure (`Validator subagent did not output valid JSON verdict structure`) on the ~300-line unpatched snippet; its exploit was empirically confirmed Red in Phase 0 (`pytest` `RC=1`) and re-audited post-patch with a targeted snippet (`DISMISSED`).

### Phase 0 Sandbox Red-Light / Mantis Block G Evidence (`.worktrees/wt-wave5-sandbox`)
- **Unpatched Wave 4 + 4.1 baseline**:
  - `pytest tests/test_wave5_live_telemetry_hardening_sentinel.py -k "benign" -q`: `6 passed, 19 deselected` (`RC=0`)
  - `pytest tests/test_wave5_live_telemetry_hardening_sentinel.py -k "not benign" -q`: `18 failed, 1 passed, 6 deselected` (`RC=1` — strict Red confirmation; the 1 passing case is the negative guard `test_exploit_5a_stage2a_403_region_block_does_not_trigger_auth_failed`)
- **Patched Wave 5 sandbox**:
  - `pytest tests/test_wave5_live_telemetry_hardening_sentinel.py -q`: `25 passed` (`RC=0`, `benign_control_passed == True`)
  - Self-audit during Green verification caught and fixed a `geo_task` cancellation leak when outer `asyncio.Task.cancel()` arrived during `await geo_task` (`finally:` now clears `geo_task = None` only when `geo_task.done()`, leaving active tasks for outer `finally:` cancel+drain; covered by dedicated task-cancellation assertion).

### Security Coverage Ledger Conservation
- Before Wave 5: `497` targets (`53` verified + `255` remediated + `189` dismissed)
- Added Wave 5 targets (R1 + R2): `+8` (`+6` `REMEDIATED`, `+2` `DISMISSED`, **0 deleted**)
- After Wave 5: **`505`** targets (`53` verified + `261` remediated + `191` dismissed; `53 + 261 + 191 == 505`)

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Pre-Patch | Post-Patch | Ledger Status |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `backend/services/model_manager.py:wave5_5a_strict_key_auth_failure_guard` | `authenticated_to_internal` | 403 single-model false positive, safety `'blocked'` false positive, `NonRetryableAuthError` dropped 401 status (`__cause__`/`__context__`), generic `RuntimeError` spoof | — | `DISMISSED` | `DISMISSED` |
| `backend/services/intent_router.py:wave5_5a_invalid_key_search_amplification` | `public_to_authenticated` | Invalid API key outbound search amplification (~8.1s), Stage 2b duplicate auth round-trip, `semantic_first` outage regex misfire (`degraded=True`), Stage 3 `auth_failed` skip, cold `_build_price_context` stall on invalid keys & pure greetings | `CONFIRMED` | `DISMISSED` | `REMEDIATED` |
| `backend/main.py:wave5_5b_spatial_substring_false_positive_and_serial_geo` | `browser_to_edge` | English substring misfire (`eat` in `weather`/`seat`, `spot` in `hotspot`), operational query misfire (queue/hours/ticket/cancel), single-worker regex ReDoS, double-negative Stage 3 gating, `precomputed_dual` validation & shallow copy, parallel `geo_task` disconnect/task cancellation | `INCONCLUSIVE` (Phase 0 Red `RC=1`) | `DISMISSED` | `REMEDIATED` |
| `backend/services/poi_service.py:wave5_5b_overpass_unbounded_failure_counter` | `authenticated_to_internal` | Unbounded failure counter retention (46.4h), strict `> 600.0s` boundary, `None` vs `0.0` sentinel compat, half-open probe cancel timestamp refresh | `CONFIRMED` | `DISMISSED` | `REMEDIATED` |
| `backend/main.py:wave5_5c_weak_prng_salt_and_prompt_contradiction` | `browser_to_edge` | Non-CSPRNG `random.choices` delimiter salt, removed `search_web` prompt contradiction, unused `CHAT_INTENT_PROMPT`, `DIAGNOSIS` stream 4096 truncation | `CONFIRMED` | `DISMISSED` (R2 `/api/chat` salt + R3 `/api/chat/stream` salt & prompts) | `REMEDIATED` |
| `backend/services/intent_router.py:wave5_5d_conversation_history_spoof_tag_omission` | `public_to_authenticated` | Raw `<conversation_history>` spoof, interleaved `<ac<conversation_history>tive_trip_context>` & `<con<active_trip_context>versation_history>` reconstruction, dangling HTML entity fragments (`&l`/`&lt`/`&g`/`&gt`), turn/char bounds (`<=4`, `<=120`, `<=500`), possessive quantifier ReDoS + 32KB O(N) stack tag-bomb defense | `CONFIRMED` | R1 `DISMISSED` / R2-R3 `INCONCLUSIVE` (180s timeout; 4,000-case fuzz 0 diffs) | `REMEDIATED` |
| `backend/services/intent_router.py:wave5_5d_decision_nan_confidence_guard` | `public_to_authenticated` | IEEE-754 `NaN`/`Infinity` `conf < 0.55` guard bypass, invalid non-RFC-8259 JSON `NaN` in structured telemetry | R2 Review Reproduced | `DISMISSED` (R2) | `REMEDIATED` |
| `backend/main.py:wave5_5e_telemetry_geo_cancel_and_test_key_budget` | `browser_to_edge` | `api_key` / raw user message leak in JSON telemetry, `finally:` exception masking, `geo_task` disconnect leak, `/api/ai/test-key` 3-model 8.5s Vercel proxy budget | — | `DISMISSED` | `DISMISSED` |

---

## 3. Confirmed Findings & Remediations (Modules 5A–5E + Fixes ①–⑥)

1. **Module 5A — Confirmed Auth Failure Fast-Fail (`model_manager.py`, `intent_router.py`, `destination_taxonomy.py`, `main.py`)**
   - Added `is_confirmed_key_auth_failure(err)` with `_STRICT_KEY_INVALID_TOKENS` and aligned `"api_key_expired"` / `"invalid authentication credentials"` in `classify_api_error()`. Unwraps `NonRetryableAuthError.__cause__ or __context__` for HTTP `401` (`raise NonRetryableAuthError(...) from e`). Excludes HTTP 403 single-model/region `PERMISSION_DENIED`, safety `"blocked"`, 429, 5xx, timeouts, and arbitrary exceptions.
   - Stage 2a returns `decision_auth_fail` (`auth_failed=True`) and skips Stage 2b in `classify_chat_intent_with_meta()`.
   - Stage 2b returns `("SEARCH", {**base_meta, "auth_failed": True})` **without** `degraded=True` (blocking `semantic_first` emergency regex fallback while preserving `_workhorse_classify() -> "SEARCH"`).
   - Stage 3 returns `{**base_result, "auth_failed": True}` preserving `source="deterministic_fallback"`.
   - `main.py` moves `_build_price_context()` post-`IntentRouter` gated by `not auth_failed and not is_pure_greeting`; gates URL scrape, `SEARCH` pre-retrieval, and `CHAT` landmark enrichment on `not auth_failed`; flips `auth_failed = True`, `skip_web_search = True`, `extracted_landmark = ""` if Stage 3 signals `auth_failed`. Primary stream remains the single authoritative emitter of `event: error` (`API_KEY_INVALID`, `code=401`, HTTP 200 SSE contract).

2. **Module 5B — Pre-Stream Slimming, Parallel `geo_task`, Linear Spatial Regex & Overpass 600s TTL (`main.py`, `destination_taxonomy.py`, `poi_service.py`)**
   - Safe `meta_dict.get("source") == "gemini-decision-1"` (`stage2a_decided`) removes forced `trip_context_hint`/`len(clean_q)>=12` Stage 3 calls on double-negative Stage 2a decisions while preserving Stage 3 for Stage 2b minimal fallback (`{"intent": "search"}`), `fast_path`, `fast_path_hint`, and missing-`source` mocks.
   - `extract_search_queries_with_lite(..., precomputed_dual=None)` validates `(str, str, dict)` 3-tuples and shallow-copies `dest_meta`.
   - `_should_trigger_nearby_search()` slices input to `[:1000]`, enforces `\b` word boundaries on English tokens (blocking `eat` in `weather`/`seat`, `spot` in `hotspot`), and excludes pure queue/hours/ticket/cancellation queries unless explicit spatial exploration cues appear.
   - `geo_task` (`asyncio.wait_for(..., timeout=5.0)`, preserving lazy `from services.poi_service import execute_resilient_nearby_search`) launches before `primary_search` (does not stall empty-primary retry/heartbeat), joins after retry loop and before `retain_place_card_tools` / tool unloading, and cancels/drains cleanly on both `aclose()` and outer `asyncio.Task.cancel()`.
   - Emits `event: thinking` `{"status": "distilling"}` prior to Stage 3 in `SEARCH` and `CHAT` landmark paths.
   - `poi_service.py` adds `OVERPASS_FAILURE_WINDOW_SEC = 600.0`, `_overpass_last_failure_at: Optional[float] = None`, and strict `>` `_maybe_decay_overpass_failures(now)` in both `_record_overpass_transient_failure()` and `search_overpass()`, resetting to `None` on success and `__reset_overpass_state_for_testing()`, and refreshing non-`None` timestamp on failed probe cooldown renewal.

3. **Module 5C — Honest Prompts, Dead Code Removal, `DIAGNOSIS` 8192 Tokens & CSPRNG Salt (`main.py`, `intent_router.py`)**
   - Updated `SYSTEM_PROMPT` and `SYSTEM_PROMPT_EN` to reflect server-side pre-fetched grounding with zero `search_web` active-call instructions.
   - Removed 0-reference dead `CHAT_INTENT_PROMPT` from `intent_router.py`.
   - `DIAGNOSIS` streaming uses `get_generation_config("DIAGNOSIS").max_output_tokens` (`8192`); all other intents remain `4096`.
   - Replaced `random.choices` delimiter salt with `secrets.choice` at both `/api/chat` and `/api/chat/stream` (top-level `import secrets`; removed redundant inline `import random`/`import string`; kept top-level `import random` for jitter at retry lines).

4. **Module 5D — Stage 2a Bounded `history` + Interleaved XML Spoof Defense + 3-Model `/api/ai/test-key` (`intent_router.py`, `main.py`)**
   - Extended `SPOOFED_TRIP_CONTEXT_TAG_RE` to `(?:active_trip_context|conversation_history)` with Python 3.11+ possessive quantifiers inside the single fixed-point `while True:` loop.
   - Added `_build_conversation_history_tag()` (max 4 real turns, `<=120` chars/turn, `<=500` chars inner total, raw `<`/`>` escaping, dangling `&(?:l|lt|g|gt)?$` stripping); updated all 3 `_decision_classify` `questions[*]["instructions"]`; preserved bare `eval_text` when both history and `trip_context_hint` are empty.
   - `/api/ai/test-key` probes `list(dict.fromkeys([DAILY_ROUTING[0], "gemini-3.1-flash-lite", *WORKHORSE_ROUTING]))` (`[gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-3.6-flash]`) with `_TEST_KEY_MODEL_TIMEOUT_SEC = 3.0` and `_TEST_KEY_OVERALL_BUDGET_SEC = 8.5`.

5. **Module 5E — Single-Line Structured JSON Telemetry (`main.py`)**
   - Nested `try/finally` covering `hijack_reply` through `except Exception` emits compact 1-line JSON (`severity="INFO"`, `event="chat_stream_summary"`, `request_id`, `outcome`, `router_mode`, `intent`, `source`, `confidence`, `auth_failed`, `rewrite_ms`, `search_ms`, `geo_ms`, `pre_stream_ms`, `first_token_ttft_ms`, `total_ms`, `fallback_count`, `citations_final`, `api_key_present`). Preserves initial `first_token_ttft_ms` across `event: reset`, tracks all 6 output emission points, and logs **zero** `api_key` or raw user message text.

---

## 4. Chesterton's Fence & Code Archaeology (Deletion Audit)

| Deleted / Replaced Item | `legacy_function` | `design_intent` | `regression_risk` & 100% Replacement |
| :--- | :--- | :--- | :--- |
| `intent_router.py` `CHAT_INTENT_PROMPT` (16 lines) | Legacy Chinese JSON intent classifier prompt template | Used before Wave 4 unified `sys_inst` in Stage 2b | Zero callers/tests across entire repo (`Select-String` verified 0 refs); superseded by bilingual `sys_inst` in `_workhorse_classify_with_meta()`. |
| `main.py` forced `or bool(trip_context_hint) or len(clean_q) >= 12` on Stage 2a decisions | Always triggered Stage 3 query distillation when trip context existed or query >= 12 chars | Compensated for regex `fast_path` / unconfident fallback lacking `needs_query_rewrite` flag | Preserved unconditionally when `meta_dict.get("source") != "gemini-decision-1"` (`fast_path`, `fast_path_hint`, Stage 2b minimal fallback, mock); Stage 2a double-negative queries now skip redundant `+2.08s` rewrite. |
| `main.py` `SYSTEM_PROMPT` / `SYSTEM_PROMPT_EN` `search_web` instructions | Told LLM to call `search_web` for live facts/coords | Legacy function-calling loop before deterministic server-side pre-retrieval stripped `search_web` | Replaced with accurate guidance to synthesize and cite pre-fetched context blocks directly (eliminates tool-hallucination contradiction). |
| `main.py` inline `import random` / `import string` + `random.choices` at `/api/chat` & `/api/chat/stream` | Generated 8-char `<user_input_{salt}>` boundary nonce | Separated untrusted user text from system instructions | Replaced by top-level `import secrets` + `secrets.choice` (CSPRNG); top-level `import random` & `import string` retained for backoff jitter and alphabet constants. |
| `main.py` bare substring `spatial_keywords` list | Checked `any(kw in eval_lower for kw in spatial_keywords)` after web search | Enabled nearby POI MiniMap cards for food/shop/attraction questions | Replaced by pre-compiled linear `_SPATIAL_QUERY_RE` (same concepts + English `\b` boundaries) + `_SPATIAL_OPERATIONAL_EXCLUSION_RE` (overridden by `_SPATIAL_EXPLICIT_CUE_RE`). |

---

## 5. Exact Block Replacements Reference

All authoritative unified hunks are stored byte-for-byte in `docs/security/history/patches/patch_candidate_wave5_2026-12-06.diff` (verified identical to `git diff HEAD -- backend/ frontend/`). Modified files in Wave 5:
- `backend/services/model_manager.py`
- `backend/services/intent_router.py`
- `backend/services/destination_taxonomy.py`
- `backend/services/poi_service.py`
- `backend/main.py`

## 6. Gate Handover
Sandbox Phase 0 Red→Green, physical `agy.exe --sandbox` post-patch confrontation (R1 `6/6 DISMISSED`, R2 `4 DISMISSED / 0 CONFIRMED / 2 INCONCLUSIVE`, R3 `2 DISMISSED / 0 CONFIRMED / 1 INCONCLUSIVE`), 4,000-case differential fuzzing of `_strip_spoofed_tags_fixed_point`, and ledger math conservation (`505/505`) are complete. Full idle regression verification and live isolated E2E logs are delivered in the companion completion report.

### Round 2 Adversarial Review Hardening Summary
1. **SDK `.body` Auth Parity & `from e` (`model_manager.py`)**: Added `_extract_api_error_text()` with bounded `[:2048]` `.body` inspection for direct `google.genai._interactions_errors.BadRequestError` and `GenAiError` HTTP 400 `API_KEY_INVALID` parity; added explicit `from e` to remaining 3 `NonRetryableAuthError` raises (`L2216`, `L2302`, `L2598`).
2. **Spatial Recall, Operational Plurals, ZWSP & Wrapped Context (`main.py`)**: Restored English plural/accented spatial recall (`foods?/restaurants?/caf[eé]s?/pharmac(?:y|ies)/drugstores?/attractions?/spots?/snacks?`) with strict `\b` boundaries; expanded operational exclusions to plurals/inflections (`prices?/reservations?/queues?/bookings?/refunds?/holidays?/costs?/cancellations?/cancelling/wait times?`); stripped invisible format chars inside `_should_trigger_nearby_search()`; mapped `pharmacies`/`café` in `cat_mappings`; extracted cleaned user text (`_extract_clean_user_text(eval_message, max_len=1000)`) so wrapped system context (`raw_user_message=None`) never pollutes `nearby_search`.
3. **32KB Concentric Tag-Bomb $O(N)$ Reducer (`intent_router.py`)**: Upgraded `_strip_spoofed_tags_fixed_point()` to run up to 8 regex fixed-point passes then switch to a linear flat-stack reducer for >8-layer bombs (cutting 32KB bomb runtime from `153.3ms`/`65.6ms` to `9.0ms`/`6.2ms`; verified 0 residual tags & 0 diffs across 4,000 fuzzed inputs).
4. **`NaN`/`Infinity` Confidence Guard & RFC-8259 JSON (`intent_router.py`, `main.py`)**: Added `_finite_prob()` in `_decision_classify()`, `math.isfinite()` on `summary_confidence`, and `allow_nan=False` in `json.dumps(summary_payload, ...)`.
5. **Telemetry & Task Hygiene (`main.py`)**: Moved `try:` above `yield "event: start\ndata: {}\n\n"`; gathered completed `geo_task` in `finally:` (preventing unretrieved exceptions and preserving `geo_ms`/`search_ms` on mid-search disconnect); fixed `fallback_count` off-by-one when the final model fails (`i + 1 < len(effective_routing)`).
6. **Overpass Test Hardening (`test_wave5_live_telemetry_hardening_sentinel.py`)**: Verified `_overpass_probe_in_flight is False` during HTTP `post()` and single post-decay timeout does NOT trip 120s cooldown.
