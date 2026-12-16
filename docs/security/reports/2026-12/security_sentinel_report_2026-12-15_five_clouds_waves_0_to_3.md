# Security Sentinel Report — Five-Cloud Consolidated Remediation (Waves 0–3, 2026-12-15)

- **Audit Date**: `2026-12-15T17:29:00Z` (R1: `15:58:00Z`, R2: `16:25:39Z → 16:43:27Z`, R3–R4 Adversarial Hardening: `17:00:00Z → 17:29:00Z`)
- **Audit Mode**: `sentinel-agy-adversarial` (`runner.py --mode fast` via physically isolated `agy.exe -p --sandbox`, preceded by Phase 0 `GitWorktreePool` Red→Green Spiking & Mantis Block G Benign Control)
- **Total Targets Validated**: `10` (8 core runtime modules + 2 reversible Supabase SQL migrations)
- **Confirmed (Residual Unmitigated)**: `0`
- **Dismissed (Verified Safe / Remediated)**: `10`
- **Inconclusive**: `0`
- **Harness² Conservation Identity**: `0 + 10 + 0 == 10` (**PASS**)
- **Candidate Patch Artifact**: `docs/security/history/patches/patch_candidate_five_clouds_waves_0_to_3_2026-12-15.diff`

---

## 1. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Attack Vector | Post-Patch Verdict | Findings Artifact |
|---|---|---|---|---|
| `backend/routers/users.py:sec1_profile_auth_bola_rate_limit` | `public_to_authenticated` | `unauth_profile_enumeration_bola_and_rate_limit_bypass` | `DISMISSED` | `docs/security/history/findings/findings_five_clouds_waves_0_to_3_2026-12-15.json` |
| `backend/services/model_manager.py:rel1_bounded_circuit_breaker_and_budget` | `authenticated_to_internal` | `circuit_breaker_lru_pollution_and_retry_budget_overrun` | `DISMISSED` (R2+R3+R4 fixed) | `docs/security/history/findings/findings_five_clouds_review_r4_final2_2026-12-15.json` |
| `backend/main.py:rel1_sse_disconnect_aclose_and_timeout_ban` | `browser_to_edge` | `orphan_sse_compute_leak_unretrieved_task_exception_and_timeout_ban` | `DISMISSED` (R3+R4 fixed) | `docs/security/history/findings/findings_five_clouds_review_r4_2026-12-15.json` |
| `backend/services/destination_taxonomy.py:rel2_global_query_sanitization` | `authenticated_to_internal` | `non_latin_script_leakage_redos_or_destination_duplication` | `DISMISSED` (R3+R4 fixed) | `docs/security/history/findings/findings_five_clouds_review_r4_taxonomy_2026-12-15.json` |
| `cloudflare/edge-shield/worker.js:rel1_abort_signal_and_catch_guards` | `browser_to_edge` | `client_abort_fake_503_or_cache_fallthrough_duplicate_fetch` | `DISMISSED` (R3 fixed) | `docs/security/history/findings/findings_five_clouds_review_r3_2026-12-15.json` |
| `cloudflare/search-proxy/worker.js:rel2_shared_budget_and_auth_header` | `authenticated_to_internal` | `body_stall_timeout_bypass_api_key_in_body_and_budget_overrun` | `DISMISSED` (R3 fixed) | `docs/security/history/findings/findings_five_clouds_review_r3_2026-12-15.json` |
| `backend/routers/trips.py:perf1_get_trip_detail_authorized_rpc_bola` | `authenticated_to_internal` | `cross_tenant_trip_disclosure_or_private_item_leak_via_rpc` | `DISMISSED` (R2 fixed) | `docs/security/history/findings/findings_five_clouds_review_r2_retry_2026-12-15.json` |
| `backend/routers/mcp.py:gov2_mcp_pat_blocking_and_uid_log_exposure` | `public_to_authenticated` | `pat_sync_blocking_log_injection_and_raw_uid_exposure` | `DISMISSED` (R2) | `docs/security/history/findings/findings_five_clouds_review_r2_2026-12-15.json` |
| `supabase/migrations/20261215_get_trip_detail_authorized_rpc.sql:perf1_sql_rpc_bola_and_type_safety` | `authenticated_to_internal` | `security_definer_rpc_privilege_escalation_or_preauth_data_scan` | `DISMISSED` (R3 fixed) | `docs/security/history/findings/findings_five_clouds_review_r3_2026-12-15.json` |
| `supabase/migrations/20261215_private_rls_helpers_0028_0029.sql:gov2_sql_private_rls_migration_safety` | `public_to_authenticated` | `rls_helper_privilege_escalation_sql_injection_or_broken_regex_migration` | `DISMISSED` (R3 fixed) | `docs/security/history/findings/findings_five_clouds_review_r3_2026-12-15.json` |

---

## 2. Phase 0 Isolated Worktree Red → Green & Mantis Block G Verification

1. **Sandbox Isolation**: Spiked inside `GitWorktreePool` (`.worktrees/sentinel-895208fa`) prior to live workspace promotion.
2. **Pre-Patch RED Confirmation**:
   - Backend (`backend/tests/test_five_clouds_waves_0_to_3_sentinel.py -k "not benign"`): **13 failed (`exit=1`)**.
   - Frontend (`frontend/__tests__/five-clouds-waves-1-to-3-sentinel.test.tsx`): **7 failed (`exit=1`)**.
3. **Adversarial Sentinel Feedback Loop (4 Defense-in-Depth & Edge-Case Bugs Caught by Independent Validators across R1 & R2)**:
   - **`backend/main.py` (`stream_chat_generator`) [R1 + R2]**: Caught `stream_obj` open-race leak & unretrieved task exception on disconnect/GeneratorExit races. Hardened unified `finally` block to consume `pending_task.exception()`, harvest already-resolved `stream_obj`, and close both `stream_iter` & `stream_obj` with bounded `1.0s` `aclose()`. Re-verified `DISMISSED`.
   - **`backend/routers/trips.py` (`get_trip_by_id`) [R1 + R2]**: R1 added zero-RTT Python BOLA parity check; R2 caught a **CONFIRMED** subtle defect where `member_flag` lacked `clean_uid != ""` (allowing empty/whitespace `user_id` to match `NULL` member rows), RPC passed unstripped `str(user_id)`, and 3-query fallback called `_maybe_automigrate_public_id` before 403. Fixed both paths cleanly, added regression tests, and re-verified `DISMISSED`.
   - **`backend/services/model_manager.py` (`is_model_circuit_broken`) [R2]**: R2 caught a **CONFIRMED** LRU pollution defect where decaying a global circuit entry during a BYOK (`api_key != None`) check zeroed the shared dict in-place and popped only bare `model_name`, leaving `global:{model_name}` as a permanent un-decayable zombie entry. Fixed with `elif matched_key in (model_name, f"global:{model_name}"):` popping both aliases, upgraded regression test to assert `len(_CIRCUIT_STATE) == 0`, and re-verified `DISMISSED`.
   - **Cross-Cloud R2–R4 Hardening**: Added `signal: request.signal` + post-fetch abort guard to `POI_SERVICE.fetch`, post-request-body & post-response-body (`cloneResp.json()`) abort checks in `edge-shield`, full fetch+body `withCleanTimeout()` + strict `/^https?:\/\//i` URL filtering in `search-proxy`, CRLF/control-char log sanitization in `mcp.py`, `overall_deadline` clamping + scheduling-overshoot `pending_retry_kind`/`last_retryable_error` flushing in `model_manager.py` & `main.py`, lazy `_open_upstream_stream`/`_next_stream_chunk` coroutine wrapping (zero unawaited coroutine warnings), 500-char bounded non-Latin/emoji stripping + Latin-Extended boundary deduplication in `destination_taxonomy.py`, `lower(::text)` + 404-before-403 parity + mixed-anon `is_public|public_id` abort guard in Supabase SQL migrations, and `AiGenerateParams.signal` + 8s SWR `dedupingInterval` / 3.5s preheat alignment in frontend.
4. **Mantis Block G Benign Control**:
   - `TripDialogs.tsx` strictly suppresses `aiApi.generateTrip` sync fallback on `AbortError` while preserving fallback on genuine network/server errors.
   - `stream_chat_generator` preserves `AD-260` `partial_preserved: true` (no `event: reset`) when timeout occurs after `>= 140` chars.
   - `destination_taxonomy.py` + `main.py` retain Wave 5 operational fast-path skipping Stage 3 `QueryRewrite` for concrete operational queries (`"羽田機場利木津巴士時刻表"`, `"淺草寺幾點關門"`).

---

## 3. Chesterton's Fence Code Archaeology & Deletion Audit Matrix

| Location | Removed / Changed Logic | `legacy_function` | `design_intent` | `regression_risk` & 100% Replacement Coverage |
|---|---|---|---|---|
| `backend/main.py#L2867-L2868` (pre-patch) | Removed `elif isinstance(gen_error, asyncio.TimeoutError): record_model_error(...)` | Counted SSE generation timeouts toward the 3-error circuit breaker threshold. | Originally attempted to route around slow models during outages. | Under long-lived single containers (26h+), 2 stale errors + 1 transient timeout banned the primary fast model for 300s (`NEW-6`). Replaced by `isinstance(gen_error, _MODEL_API_ERRORS)` guard + 55s interactive first-output budget + Primary 25s / Fallback 20s caps + `gemini-3.1-flash-lite` Fallback #1. |
| `frontend/lib/hooks.ts#L190-L200` (pre-patch) | Removed unconditional `useEffect(() => { mutate(); }, [tripId, userId])` | Forced fresh trip detail fetch on user login/switch. | Worked around stale pre-auth SWR caches when `userId` transitioned from `null` to authenticated. | Fired a duplicate `/api/trips/{id}` request inside `dedupingInterval` on every iOS cold boot (`PERF-1`). Replaced by SWR reactive key `[tripId, userId]` (`revalidateOnMount: true`, `dedupingInterval: 8000` aligned with `app-shell.tsx` `3500ms` preheat); `__resetTripDetailMutateMapForTesting` export retained for test compatibility. |
| `cloudflare/search-proxy/worker.js` | Removed `api_key` from Tavily JSON body & deprecated Firecrawl `/v1/search`; reordered DDG+RSS ahead of Tavily/Firecrawl | Sent Tavily credentials in JSON body and invoked paid APIs before free DDG/RSS. | Early prototype prioritized Tavily availability over free-tier conservation. | Exposed key in request body logs, hit deprecated Firecrawl v1, burned free quota when DDG worked, and risked 9.6s serial latency. Replaced by `Authorization: Bearer`, Firecrawl `/v2/search` (`data?.data?.web`), DDG+RSS first (capped 1600/1800ms when API fallback available), 3800ms shared budget, and 401/402/403/429 provider cooldowns. |
| `backend/tests/test_orjson_removal_sentinel.py#L30-L32` | Replaced 3 exact version string assertions (`"google-genai>=3.7.0"` etc.) with `_assert_min_package_version()` semver floor checks | Guarded against accidental dependency downgrades. | Locked minimum security-patched versions in `requirements.txt`. | Blocked Dependabot PR #51 (`google-genai>=3.9.0`). Semver floor helper preserves downgrade protection while permitting forward minor/major upgrades. |
| `backend/utils/ai_config.py` | Reordered `gemini-3.1-flash-lite` ahead of `gemini-3.6-flash` in `DAILY_ROUTING`, `HEAVY_ROUTING`, `EXTRACTION_ROUTING`; explicitly pinned `SEARCH_MODEL = "gemini-3.6-flash"`; preserved `WORKHORSE_ROUTING` | Previously derived `SEARCH_MODEL = DAILY_ROUTING[1]` implicitly. | Placed reasoning-capable `3.6-flash` second for quality. | Caused 32–45s TTFT stalls when primary timed out (`NEW-6`). Explicitly pinning `SEARCH_MODEL` and preserving `WORKHORSE_ROUTING` (already `minimal` thinking) eliminates silent `SEARCH_MODEL` drift and preserves `test_model_manager.py` contract. |
| `backend/tests/test_users_profile_auth_sentinel.py#L175,L404` | Replaced real production owner UUID literal with synthetic UUIDs | Used two distinct UUIDs for cross-user 403 / owner 200 tests. | Copy-pasted from local debug trace during test authoring. | Violated `AD-254`/`FP-128` prohibition on real production UUIDs in tracked tests. Replaced with synthetic RFC-4122 UUIDs with zero behavioral change. |

---

## 4. Candidate Patch & Human-Gated Rollout Handover

- **Unified Diff**: `docs/security/history/patches/patch_candidate_five_clouds_waves_0_to_3_2026-12-15.diff`
- **Reversible SQL Migrations (Pending Human Execution on Supabase)**:
  1. `supabase/migrations/20261215_get_trip_detail_authorized_rpc.sql`
  2. `supabase/migrations/20261215_private_rls_helpers_0028_0029.sql`
- **Recommended Ordered Production Deployment**:
  1. Deploy Cloud Run (`backend/`) and verify live `GET /api/users/{id}/profile` returns `401 (no-store)` across all 4 public origins.
  2. Deploy Cloudflare Workers (`tabijiapp-edge-shield` & `tabidachi-search-proxy`) via `wrangler deploy` and inject optional Tavily/Firecrawl secrets.
  3. Apply reversible Supabase migrations and run `scripts/manage_test_accounts.py` dry-run → authorized `OPS-0` cleanup.
  4. Configure Vercel `commandForIgnoringBuildStep` and push to trigger frontend deployment.
