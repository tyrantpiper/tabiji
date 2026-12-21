# Security Sentinel Adversarial Audit Report — Gemini Decision 2 Full-Repo Upgrade & Post-Audit Remediation (`1A + 2A + P0 + P1 + P2`)

- **Audit Date**: `2026-12-17` (Post-Audit R4/R4b + R5/R5b/R5c + Group A/B R6/R6a–R6d + Independent Adversarial Review R7/R7b/R7c/R7d Deep Remediation completed `2026-12-20`)
- **Topic**: `gemini_decision2`
- **Baseline Commit**: `7145195` (`main`)
- **Validator Engine**: Security Sentinel v2.4.0 (`runner.py --mode adaptive` & `--mode fast` with physically isolated `agy.exe --sandbox` subagents + Phase 0 `GitWorktreePool` pre-execution sandbox spiking & Mantis Block G)
- **Candidate Patch Artifact**: `docs/security/history/patches/patch_candidate_gemini_decision2_2026-12-17.diff` (`PATCH_EXACT_MATCH: True`)
- **Harness² Conservation**: `total_validated (36) == remediated (9) + dismissed (27) + inconclusive (0)` ✅ (R1+R2: 8/8 DISMISSED; R3+R3b+R3g: 3 DISMISSED + 1 REMEDIATED; R4+R4b: 4 DISMISSED + 2 CONFIRMED→REMEDIATED→DISMISSED; R5+R5b+R5c: 4 DISMISSED + 1 CONFIRMED→REMEDIATED→DISMISSED; R6a+R6_mem+R6b+R6c+R6d: 5 DISMISSED + 3 CONFIRMED→REMEDIATED→DISMISSED; R7+R7b+R7c+R7d: 3 DISMISSED + 2 CONFIRMED→REMEDIATED→DISMISSED)

---

## 1. Executive Summary

| Metric | Count |
|---|---:|
| Total Targets Audited | 36 |
| Confirmed Vulnerabilities (Unresolved) | 0 |
| Remediated Vulnerabilities (CONFIRMED → Patched → Re-verified DISMISSED) | 9 |
| Dismissed / Verified Safe | 27 |
| Inconclusive | 0 |
| Phase 0 + Deep Audit + Adversarial Sentinel Defects Caught & Eliminated | 48 |

### Phase 0 Pre-Execution Worktree Spiking Summary
1. **Initial Upgrade Spike (`.worktrees/d2-sandbox`)**: Caught and eliminated 3 defects prior to live promotion (`routers/ai.py` typing/offline leak, `deps.py` direct DI default `Header`, and live calibration thresholds).
2. **Post-Audit Remediation Spike (`.worktrees/d2-remediation-sandbox`)**: Implemented and validated all `1A + 2A + P0 + P1 + P2` remediations inside an isolated worktree (`1758 passed, 5 skipped` backend pytest + `tsc --noEmit` 0 errors + `itinerary-dashboard-metrics.test.ts` 27/27 Red→Green) before live workspace promotion.
3. **R4 → R4b Live Adversarial Confrontation (`agy.exe --sandbox`)**: Caught 2 subtle `CONFIRMED` findings after promotion (`frontend/lib/itinerary-metrics.ts` multi-digit decimal backtracking & bare-prose unit boundary; `backend/services/poi_service.py` Photon retry reverting to raw Chinese `clean_kw` & default `category="food"` hijacking explicit Chinese keywords) plus 3 defense-in-depth edge cases in `backend/routers/ai.py`. All remediated and re-verified **`3/3 DISMISSED`** in R4b.
4. **R5 → R5b → R5c Independent Adversarial Review & Sentinel Confrontation (`agy.exe --sandbox`)**: Caught and remediated 10 additional real bugs across frontend & backend (`itinerary-metrics.ts` no-space backtick info string narrative wipe, mid-line ```` ```evaluation ```` leakage, Stage 2 `20 分鐘`/`22:00` backtracking & falsy-0 overwrite, inline empty tilde & unclosed mid-line prose guards, colon-inside-bold `- **SCORE:** 86/100`; `routers/ai.py` single-line `~~~STATUS: CRITICAL~~~` narrative wipe before later `~~~` eval block & colon-inside-bold stripping; `routers/trips.py` leading-zero `"01"` day-key RPC bypass & uppercase UUID normalization; `main.py` 1A dietary/pace cue gaps & mid-low confidence `0.55–0.69` CHAT image tool drop & `bool` confidence guard & `decision_cat_pre == "none"` guard; `geocode_service.py` direct auth-failure propagation; `model_manager.py` dangling `tool_config` cleanup). R5b Sentinel caught 1 further `CONFIRMED` defect in `model_manager.py` (partial tool stripping leaving dangling `allowed_function_names` / grounding-only `function_calling_config`), remediated immutably with `retrieval_config` preservation and re-verified **`1/1 DISMISSED`** in R5c.
5. **R6 (`R6a + R6_mem + R6b + R6c + R6d`) Group A (Batch Itinerary 4-Layer Fix) & Group B (Pre-Launch Protection) Adversarial Sentinel (`agy.exe --sandbox`)**: Audited all 8 newly added/hardened trust boundaries. Caught and remediated **3 real `CONFIRMED` findings** prior to release:
   - `memory_service.py`: (a) TOCTOU stale writeback overwriting concurrent invalidations (fixed via bounded `_PREF_USER_EPOCHS` generation fencing); (b) soft-error / non-list `res.data` negative-cache poisoning for 60s (fixed via typed `raw_err` + `isinstance(rows, list)` check); (c) whitespace-only `user_id` cache asymmetry (fixed via early `if not norm_uid: return ""`) → re-verified **`DISMISSED`** in R6b.
   - `main.py`: (a) iOS curly apostrophe `don’t` (U+2019), `不需要`/`免了`/`no need`, and 0–24 char gap decline bypasses; (b) bare noun `schedule` ("Show me my Day 2 schedule") and non-add itinerary mutation verbs (`修改`/`改到`/`移動`/`update`/`move`/`reschedule`); (c) unpunctuated composite factual questions ("順便告訴我地址跟怎麼走", "tell me when they open and where they are") → fixed with synchronized bounded linear O(N) patterns and re-verified **`DISMISSED`** in R6d.
   - `stream_sanitizer.py`: `_MAX_JSON_ACCUMULATOR_CHARS` length cap checked AFTER `if start_idx == -1: return`, permitting unbounded memory growth if `in_json=True` lacked `{`/`[` → moved length cap BEFORE `_find_earliest_json_start` preserving zero-swallow flush and re-verified **`DISMISSED`** in R6d.
   - Remaining 5 targets (`main.py` B2 image tool strip & `chat_sync_summary` zero-PII, `trips.py` 2A Fail-Closed join clear, `trips.py` async `delete_item` + `update_item` BOLA & single-day clear, `ai-import-handoff.ts` `sessionStorage` boundary, `ai.py` B1/B3 zero-PII calibration) verified **`5/5 DISMISSED`** across R6a & R6c.
6. **R7 (`R7 + R7b + R7c + R7d`) Independent Maker-Checker Adversarial Audit & Sentinel Confrontation (`agy.exe --sandbox`)**: Caught and eliminated 10 additional real functional & security defects prior to release:
   - `stream_sanitizer.py` + `main.py`: (a) parent-day + alias-named `items[]` & mixed top+`items[]` JSON leaks; (b) arbitrary key order (`duration`/`sub_items`/`notes` first); (c) `>30`-char indented fenced array chunk-split leak (fixed via bounded 80-char `_find_partial_trigger_holdback`); (d) multi-object `flush()` dropping parent `day`; (e) split closing fence leaking stray ```` ``` ````; (f) non-numeric `amount` swallow + expense-without-currency misrouting as `add_itinerary_item`; (g) R7c `CONFIRMED`: `_is_finite_amount` `OverflowError` on 400-digit ints & unguarded comma strings, plus `_is_protocol_json` prose `{"items":["apple"]}` / generic-parent-key swallowing (fixed with `_ITINERARY_PARENT_CTX_KEYS` + `OverflowError` catch + 64-char pre-check) → re-verified **`DISMISSED`** in R7d.
   - `main.py` + `intent_router.py`: colloquial decline bypasses (`先不加入`/`不想加入行程`/`先不排進去`/`不加了`/`暫不加入`/`rather not add`/`won't add`), invisible zero-width char `\u200b` bypass in `_should_retain_search_itinerary_tools`, and B2 receipt + `ITINERARY` (`intent_hint="itinerary"`) dropping `ADD_ITINERARY_TOOL` → fixed and verified **`DISMISSED`** in R7.
   - `trips.py`: (a) Fail-Open soft-error `priv_res.error` in `_clear_trip_day_ai_reviews_on_join` (verified **`DISMISSED`** in R7); (b) R7b & R7c `CONFIRMED`: Fail-Open exception swallowing when clearing `day_ai_reviews` failed + half-locked TOCTOU BOLA & `res.data` private disclosure in `update_item` and unguarded pre-lock `delete_item` → unconditionally wrapped both `update_item` and `delete_item` in `trip_lock(tid)` with locked auth/privacy re-check and Fail-Closed HTTP `503` abort before mutating/deleting → re-verified **`DISMISSED`** in R7d.
   - `ai.py` + Frontend (`POIPreviewCard.tsx`, `BatchPOIPreviewCard.tsx`, `TripDialogs.tsx`, `itinerary-view.tsx`): fixed `header` false `跨無座標站` annotation, added Chinese numeral day parsing (`第二天`/`第十二天`), per-item single-add double-click lock, modal-close stale import text cleanup, and `useCallback`-stabilized `onOpenChange`.

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Verdict (`agy.exe --sandbox`) | Evidence |
|---|---|---|---|---|
| `backend/services/decision_client.py:d2_retry_clamp_and_circuit_isolation` | `authenticated_to_internal` | `timeout_retry_and_numeric_boundary` | `DISMISSED` | R2 (`findings_gemini_decision2_r2_2026-12-17.json`) |
| `backend/utils/deps.py:get_optional_verified_user_local_jwt_boundary` | `public_to_authenticated` | `authentication_bypass_and_jwt_validation` | `DISMISSED` | R2 (`findings_gemini_decision2_r2_2026-12-17.json`) |
| `backend/services/memory_service.py:dual_xml_sanitization_and_pii_log_boundary` | `authenticated_to_internal` | `prompt_boundary_escape_and_pii_logging` | `DISMISSED` | R2 (`findings_gemini_decision2_r2_2026-12-17.json`) |
| `backend/services/geocode_service.py:d2_country_lru_cache_and_prompt_boundary` | `public_to_authenticated` | `shared_cache_poisoning_and_prompt_injection` | `DISMISSED` | R1 (`findings_gemini_decision2_2026-12-17.json`) |
| `backend/services/intent_router.py:multimodal_and_three_state_decision_routing` | `authenticated_to_internal` | `multimodal_routing_bypass_and_state_coercion` | `DISMISSED` | R2 (`findings_gemini_decision2_r2_2026-12-17.json`) |
| `backend/main.py:multimodal_chat_and_stream_memory_isolation` | `authenticated_to_internal` | `image_validation_order_and_privilege_boundary` | `DISMISSED` | R1 (`findings_gemini_decision2_2026-12-17.json`) |
| `backend/main.py:stream_chat_memory_and_background_task_boundary` | `authenticated_to_internal` | `privilege_boundary_and_timeout_isolation` | `DISMISSED` | R2 (`findings_gemini_decision2_r2_2026-12-17.json`) |
| `backend/routers/ai.py:day_review_rule1_privacy_and_score_calibration` | `authenticated_to_internal` | `private_item_disclosure_and_bola` | `DISMISSED` | R2 (`findings_gemini_decision2_r2_2026-12-17.json`) |
| `backend/services/intent_router.py:multimodal_fallback_and_stage2b_image_guard` | `authenticated_to_internal` | `multimodal_fallback_bypass_and_auth_fail_isolation` | `DISMISSED` | R3 (`findings_gemini_decision2_r3_2026-12-17.json`) |
| `backend/main.py:unclassified_image_tool_gate_and_poi_keyword_alignment` | `authenticated_to_internal` | `multimodal_thumbnail_dos_and_tool_escalation` | `DISMISSED` | R3 (`findings_gemini_decision2_r3_2026-12-17.json`) |
| `backend/routers/ai.py:decision_thumbnail_sync_boundary` | `authenticated_to_internal` | `image_processing_dos_and_alpha_handling` | `DISMISSED` | R3b (`findings_gemini_decision2_r3b_2026-12-17.json`) |
| `backend/routers/ai.py:eval_fence_stripper_redos_and_tamper_boundary` | `authenticated_to_internal` | `regex_redos_and_evaluation_block_tampering` | `REMEDIATED (R3g DISMISSED)` | R3c/R3e/R3f CONFIRMED → Patched → R3g (`findings_gemini_decision2_r3g_2026-12-17.json`) |
| `frontend/lib/itinerary-metrics.ts:non_cross_fence_eval_parser_r4` | `browser_to_edge` | `cross_fence_metric_corruption_and_narrative_strip` | `REMEDIATED (R4b DISMISSED)` | R4 (`findings_gemini_decision2_r4_fe_2026-12-17.json`) CONFIRMED → Patched → R4b (`findings_gemini_decision2_r4b_2026-12-17.json`, `worktree_verified=true`) |
| `backend/services/poi_service.py:photon_fallback_and_cafe_detection_r4` | `authenticated_to_internal` | `photon_chinese_term_regression_and_category_gap` | `REMEDIATED (R4b DISMISSED)` | R4 (`findings_gemini_decision2_r4_2026-12-17.json`) CONFIRMED → Patched → R4b (`findings_gemini_decision2_r4b_2026-12-17.json`) |
| `backend/routers/ai.py:eval_stripper_bare_line_and_toctou_r4` | `authenticated_to_internal` | `evaluation_parser_bypass_and_narrative_deletion` | `DISMISSED (R4b verified)` | R4 + R4b (`findings_gemini_decision2_r4b_2026-12-17.json`, `worktree_verified=true`) |
| `backend/routers/trips.py:join_trip_atomic_review_clear_2a` | `authenticated_to_internal` | `cross_temporal_private_review_disclosure` | `DISMISSED` | R4 (`findings_gemini_decision2_r4_2026-12-17.json`) |
| `backend/services/model_manager.py:gemma_caller_tool_preservation_r4` | `authenticated_to_internal` | `fallback_tool_drop_and_schema_depth_violation` | `DISMISSED` | R4 (`findings_gemini_decision2_r4_2026-12-17.json`) |
| `backend/utils/ai_config.py:decision_model_env_validation_r4` | `authenticated_to_internal` | `model_identifier_injection_and_routing_mismatch` | `DISMISSED` | R4 (`findings_gemini_decision2_r4_2026-12-17.json`) |
| `frontend/lib/itinerary-metrics.ts:r5_midline_backtick_bold_stage2_hardening` | `browser_to_edge` | `cross_fence_metric_corruption_and_narrative_strip` | `DISMISSED (R5/R5b verified)` | R5 + R5b (`findings_gemini_decision2_r5_2026-12-20.json`, `findings_gemini_decision2_r5b_2026-12-20.json`, `worktree_verified=true`) |
| `backend/routers/ai.py:r5_tilde_inline_and_bold_colon_hardening` | `authenticated_to_internal` | `evaluation_parser_bypass_and_narrative_deletion` | `DISMISSED` | R5 (`findings_gemini_decision2_r5_2026-12-20.json`) |
| `backend/routers/trips.py:r5_join_trip_2a_canonical_key_and_uid_norm` | `authenticated_to_internal` | `cross_temporal_private_review_disclosure` | `DISMISSED` | R5 (`findings_gemini_decision2_r5_2026-12-20.json`) |
| `backend/main.py:r5b_midconf_chat_image_tool_gate` | `authenticated_to_internal` | `regex_redos_and_tool_gate_regression` | `DISMISSED` | R5 + R5b (`findings_gemini_decision2_r5_2026-12-20.json`, `findings_gemini_decision2_r5b_2026-12-20.json`) |
| `backend/services/model_manager.py:r5b_gemma_tool_config_cleanup` | `authenticated_to_internal` | `fallback_tool_drop_and_400_tool_config_mismatch` | `REMEDIATED (R5c DISMISSED)` | R5b (`findings_gemini_decision2_r5b_2026-12-20.json`) CONFIRMED → Patched → R5c (`findings_gemini_decision2_r5c_2026-12-20.json`) DISMISSED |
| `backend/main.py:r6_mode_any_4layer_gate` | `authenticated_to_internal` | `forced_tool_calling_abuse_redos_and_decline_bypass` | `REMEDIATED (R6d DISMISSED)` | R6b (`findings_gemini_decision2_r6b_2026-12-20.json`) CONFIRMED → Patched → R6d (`findings_gemini_decision2_r6d_2026-12-20.json`) DISMISSED |
| `backend/main.py:r6_b2_image_tool_strip_and_sync_summary` | `authenticated_to_internal` | `multimodal_tool_escalation_and_pii_log_leakage` | `DISMISSED` | R6a (`findings_gemini_decision2_r6a_2026-12-20.json`) |
| `backend/services/stream_sanitizer.py:r6_protocol_json_whitelist_and_zero_swallow` | `authenticated_to_internal` | `memory_exhaustion_and_protocol_text_swallow` | `REMEDIATED (R6d DISMISSED)` | R6b (`findings_gemini_decision2_r6b_2026-12-20.json`) CONFIRMED → Patched → R6d (`findings_gemini_decision2_r6d_2026-12-20.json`) DISMISSED |
| `backend/services/memory_service.py:r6_threadsafe_ttl_cache_isolation` | `authenticated_to_internal` | `cross_tenant_cache_leakage_and_stale_invalidation` | `REMEDIATED (R6b DISMISSED)` | R6_mem (`findings_gemini_decision2_r6_mem_2026-12-20.json`) CONFIRMED → Patched → R6b (`findings_gemini_decision2_r6b_2026-12-20.json`) DISMISSED |
| `backend/routers/trips.py:r6_2a_single_day_and_join_failclosed_clear` | `authenticated_to_internal` | `cross_temporal_private_review_disclosure_and_lock_race` | `DISMISSED` | R6c (`findings_gemini_decision2_r6c_2026-12-20.json`) |
| `backend/routers/trips.py:r6_async_delete_and_update_item_bola` | `authenticated_to_internal` | `bola_authorization_before_deletion_and_private_declassify_leak` | `DISMISSED` | R6c (`findings_gemini_decision2_r6c_2026-12-20.json`) |
| `frontend/lib/ai-import-handoff.ts:r6_session_storage_handoff_boundary` | `browser_to_edge` | `storage_dos_replay_and_private_mode_crash` | `DISMISSED` | R6c (`findings_gemini_decision2_r6c_2026-12-20.json`) |
| `backend/routers/ai.py:r6_b1_time_sort_and_b3_zero_pii_calibrate` | `authenticated_to_internal` | `pii_log_leakage_and_score_coercion` | `DISMISSED` | R6c (`findings_gemini_decision2_r6c_2026-12-20.json`) |
| `backend/main.py:r7_b2_receipt_itinerary_and_decline_gates` | `authenticated_to_internal` | `multimodal_tool_escalation_on_receipt_itinerary` | `DISMISSED` | R7 (`findings_gemini_decision2_r7_2026-12-20.json`) |
| `backend/routers/trips.py:r7_2a_join_soft_error_failclosed` | `authenticated_to_internal` | `cross_temporal_private_review_soft_error_failopen` | `DISMISSED` | R7 (`findings_gemini_decision2_r7_2026-12-20.json`) |
| `backend/services/stream_sanitizer.py:r7_fence_strip_and_bounded_flush` | `authenticated_to_internal` | `memory_exhaustion_and_protocol_text_swallow` | `DISMISSED` | R7c (`findings_gemini_decision2_r7c_2026-12-20.json`) |
| `backend/routers/trips.py:r7_2a_atomic_lock_update_delete_item` | `authenticated_to_internal` | `toctou_private_review_disclosure_and_bola_on_delete_update` | `REMEDIATED (R7d DISMISSED)` | R7b/R7c (`findings_gemini_decision2_r7b_2026-12-20.json`, `findings_gemini_decision2_r7c_2026-12-20.json`) CONFIRMED → Patched → R7d (`findings_gemini_decision2_r7d_2026-12-20.json`) DISMISSED |
| `backend/services/stream_sanitizer.py:r7_protocol_whitelist_and_holdback` | `authenticated_to_internal` | `regex_redos_and_protocol_json_whitelist_bypass` | `REMEDIATED (R7d DISMISSED)` | R7c (`findings_gemini_decision2_r7c_2026-12-20.json`) CONFIRMED → Patched → R7d (`findings_gemini_decision2_r7d_2026-12-20.json`) DISMISSED |

---

## 3. Confirmed Vulnerability Remediation Details (R3 + R4 → R4b)

1. **`backend/routers/ai.py:eval_fence_stripper_redos_and_tamper_boundary` (R3 → R3g → R4b)**:
   - Replaced cross-fence regex with an O(N) CommonMark 4.5 line state machine; in Post-Audit R4/R4b further tightened `_BARE_EVAL_LINE_RE` (only pure `0-100`/`0-20` scores or `HEALTHY|WARNING|CRITICAL` at EOL so English `- **Pacing**: ...` bullets are never deleted) and added handling for literal `\\n`, mid-line ```` ```evaluation ```` (outside benign fences, with `(?<!`)(?<!~)` lookbehind), backtick info strings (including no-space ```` ```evaluation`x ````), single-line `~~~` before benign `~~~` blocks, and `TOTAL`/Chinese dimension keys.
2. **`frontend/lib/itinerary-metrics.ts:non_cross_fence_eval_parser_r4` (R4 CONFIRMED → R4b DISMISSED)**:
   - Replaced cross-fence regex with O(N) `scanFencedBlocks` prioritizing the LAST explicit `evaluation|eval|metrics|score` block.
   - R4 Sentinel proved two residual defects: (a) `FENCE_METRIC_LINE_RE` lacked `\d` in `(?!\.\d)` and allowed arbitrary words after `STATUS:`, letting a trailing benign `text` fence (`Total: 45.8 USD` / `Status: Confirmed`) hijack an earlier `yaml` evaluation block; (b) `extractVal` and Stage 2 fallback lacked trailing unit/denominator boundaries, misparsing `- **Total**: 3 days`, `- **活動時長**: 20 分鐘`, and `- **Score**: 4/5 stars`.
   - Patched with `(?!\d|\.\d)`, denominator-locked `/100`/`/20`/`分(?!鐘)`, known status allowlist, unprotected bare-text fallback, and Stage 2 `(?!\s*\/|\s*鐘|\s*秒)`. Re-verified `DISMISSED` (`worktree_verified=true`) in R4b and locked in `frontend/__tests__/itinerary-dashboard-metrics.test.ts`.
3. **`backend/services/poi_service.py:photon_fallback_and_cafe_detection_r4` (R4 CONFIRMED → R4b DISMISSED)**:
   - R4 Sentinel proved two residual defects in `execute_resilient_nearby_search` Photon fallback: (a) the `osm_tag`-free retry sent `clean_kw or category` instead of normalized `term`, reverting to raw Chinese or underscored `department_store`; (b) merging `category in ["restaurant", "food"]` with keyword checks in one chain allowed default `category="food"` to hijack explicit Chinese keywords like `咖啡廳` / `便利商店` / `百貨公司`.
   - Patched to two-stage keyword-first `category_rules` matching and retry `params["q"] = term`. Re-verified `DISMISSED` in R4b and locked in `backend/tests/test_gemini_decision2_upgrade_sentinel.py`.
4. **`backend/services/model_manager.py:r5b_gemma_tool_config_cleanup` (R5b CONFIRMED → R5c DISMISSED)**:
   - R5b Sentinel proved Section 3b only cleared `safe.tool_config` when `safe.tools` became completely empty, leaving dangling `allowed_function_names` after partial Gemma declaration stripping or orphaned `function_calling_config` on Grounding-only tools (triggering HTTP `400 INVALID_ARGUMENT`).
   - Patched Section 3b to aggregate surviving declaration names across SDK/dict/callable tools and immutably prune or drop `function_calling_config` while preserving `retrieval_config` and never mutating caller objects. Re-verified `DISMISSED` in R5c and locked in `backend/tests/test_gemini_decision2_upgrade_sentinel.py`.

---

## 4. Code Archaeology Matrix (Chesterton's Fence Verification)

| File / Area | Legacy Function | Design Intent | Regression Risk & Continuity |
|---|---|---|---|
| `backend/services/decision_client.py` + `intent_router.py` + `ai_config.py` | Inline `gemini-decision-1` call + unvalidated startup `DECISION_MODEL` | Prevent 30s Speakeasy retries, isolate generative circuit breakers, allow env rollback | Central client accepts caller `genai_client`; `_VALID_DECISION_MODEL_RE` validates startup & runtime env; `is_decision_model_source()` dynamically includes active `get_decision_model()`; `has_image=True` bypasses Stage 1 URL/`intent_hint` short-circuits |
| `backend/services/geocode_service.py` | Parallel `call_extraction_server` calls for `trip_title` and `query` | Infer country lock when coordinate & keyword heuristics miss | Title-first serial + bounded 512-entry LRU + `<=0.65s` `trip_title` sub-budget cap preventing query starvation + `ContextVar` `auth_failed` propagation preventing duplicate 401 calls + `_ORIGINAL_CALL_EXTRACTION_SERVER` mock bypass |
| `backend/main.py` + `utils/deps.py` + `memory_service.py` | Unconditional `/api/chat` preference extraction; unauthenticated `/api/chat/stream` | Low-latency SSE streaming + adaptive preference memory | Local-only HS256 `get_optional_verified_user`; Decision 2 3-state gate with 1A 0ms linear `_has_explicit_preference_cue` fallback when `has_explicit_preference is None`; `/api/chat` checks `response_text`; deferred generic `popular` avoids preempting P2-B; `location.name` sanitized; `HTTPException` re-raised on thumbnail bomb; `validated_image_mime` preserved |
| `backend/routers/ai.py` + `backend/routers/trips.py` + `frontend/lib/itinerary-metrics.ts` | Single-stage day review; simple `join_trip`; cross-fence frontend regex | Audit daily schedule with `evaluation` block and share trips via room code | Rule-1 Fail-Closed privacy + Decision 2A atomic `day_ai_reviews` clearing on non-owner `join_trip` (reusing `patch_trip_day_data_atomic` + RMW/legacy-col fallback, omitting `created_by`) + TOCTOU solo re-check under `trip_lock`; O(N) non-cross-fence eval parser symmetry across backend & frontend; capped Decision 2 `activity_summary` (30 items / 4000 chars); explicit cross-unmapped-stop distance & time-inversion annotations; removed production `is_legacy_nonlist_stub` bypass after aligning `test_post_audit_sentinel_poc.py:952` |
| `backend/services/model_manager.py` | `get_tools_for_model(model_name, intent_type)` override for Gemma | Enforce Depth=1 flat schemas for Gemma to prevent Google 500 | `_GEMMA_FLAT_DECL_BY_NAME` translates actual caller declarations in `safe.tools` to Depth=1 flat tools, preserving `force_expense_tool`, `force_itinerary_tool`, and `unclassified_image_upload` while stripping grounding/server-only tools |
| `backend/services/poi_service.py` | `detect_poi_query` & single-chain Photon fallback | Fast rule-based POI detection & English Photon fallback | Added `cafe` to `CATEGORY_KEYWORDS`; two-stage keyword-first `category_rules` covering `convenience`/`supermarket`/`department_store`/`cafe`/`pharmacy` with normalized English `term` in both primary and `osm_tag`-free retry |

---

## 5. Verification Artifacts

- **Candidate Specifications**:
  - `docs/security/history/candidates/candidates_gemini_decision2_2026-12-17.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r2_2026-12-17.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r3_2026-12-17.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r4_2026-12-17.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r4_fe_2026-12-17.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r4b_2026-12-17.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r5_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r5b_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r5c_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r6a_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r6_mem_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r6b_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r6c_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r6d_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r7_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r7b_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r7c_2026-12-20.json`
  - `docs/security/history/candidates/candidates_gemini_decision2_r7d_2026-12-20.json`
- **Validator Findings**:
  - `docs/security/history/findings/findings_gemini_decision2_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r2_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r3_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r3b_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r3g_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r4_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r4_fe_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r4b_2026-12-17.json`
  - `docs/security/history/findings/findings_gemini_decision2_r5_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r5b_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r5c_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r6a_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r6_mem_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r6b_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r6c_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r6d_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r7_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r7b_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r7c_2026-12-20.json`
  - `docs/security/history/findings/findings_gemini_decision2_r7d_2026-12-20.json`
- **Candidate Unified Diff**:
  - `docs/security/history/patches/patch_candidate_gemini_decision2_2026-12-17.diff`
- **In-Memory Mantis Block G Sentinel Suites**:
  - `backend/tests/test_gemini_decision2_upgrade_sentinel.py`
  - `backend/tests/test_batch_itinerary_and_prelaunch_guards_sentinel.py`
  - `frontend/__tests__/itinerary-dashboard-metrics.test.ts`
  - `frontend/__tests__/batch-poi-and-import-handoff-sentinel.test.tsx`
  - `frontend/__tests__/chat-rolling-memory-sentinel.test.tsx`
