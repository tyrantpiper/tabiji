# Security Sentinel Adversarial Audit Report — Stream Latency Optimization & 503 Storm Fast-Fail (`stream_latency_503`)

- **Audit Date**: `2026-12-21`
- **Topic**: `stream_latency_503`
- **Baseline Commit**: `5d6dc24` (`main`)
- **Live Five-Cloud Grounding**: `https://www.tabijiapp.com/` (Vercel `5d6dc24`), Cloud Run `antigravity-backend-00282-9mz` (`us-central1`, `severity>=ERROR == 0`), Supabase `oudnkmigfueuyvxqpqwn` (`ap-southeast-2`, live `/api/health/deep` DB RTT `1591.24ms`), Cloudflare 4 Workers (`tabijiapp-edge-shield`, `tabijiapp-poi-service`, `tabidachi-search-proxy`, `cloudinary-proxy`), Cloudinary proxy (`no-store` on 400/404).
- **Validator Engine**: Security Sentinel v2.4.0 (`runner.py --mode adaptive` with physically isolated `agy.exe --sandbox` subagents + Phase 0 `GitWorktreePool` pre-execution sandbox spiking & Mantis Block G).
- **Candidate Patch Artifact**: `docs/security/history/patches/patch_candidate_stream_latency_503_2026-12-21.diff`
- **Harness² Conservation**: `total_validated (8) == remediated (4) + dismissed (4) + inconclusive (0)` (R1: 3 `CONFIRMED` + 5 `DISMISSED`; R2: 3/3 `DISMISSED`; Pass 2 adversarial review: 1 additional target upgraded to `REMEDIATED` + 3 targets hardened).

---

## 1. Executive Summary

| Metric | Count |
|---|---:|
| Total Targets Audited | 8 |
| Confirmed Vulnerabilities (Unresolved) | 0 |
| Remediated Vulnerabilities (R1 + Pass 2 `CONFIRMED` → Patched → Verified) | 4 |
| Dismissed / Verified Safe | 4 |
| Inconclusive | 0 |
| Live-Grounding & Safety-Net Blockers Caught Before Live Promotion | 9 |

### Phase 0 Pre-Execution Sandbox & R1→R2 Confrontation Highlights
1. **Live Production Grounding & Legacy Contract Protection (Pre-Implementation)**:
   - Live `/api/health/deep` measured trans-Pacific Supabase RTT at **`1,591.24ms`** (exceeding the initial plan's `1.5s` inner timeout on `memory_task`); raised `_STREAM_MEMORY_INNER_TIMEOUT = 3.5` while retaining `_STREAM_MEMORY_JOIN_CAP_DIRECT = 1.5` and `_STREAM_MEMORY_JOIN_CAP_AFTER_PREFETCH = 0.4`.
   - Protected Wave 5E initial TTFT contract (`test_wave5_live_telemetry_hardening_sentinel.py:1071,1125`): preserved `first_token_ttft_ms` as initial TTFT and added `final_first_token_ttft_ms` + `reset_count` across **both** `event: reset` sites (`empty_fallback` and `fallback`).
2. **R1 (`8 targets`) → R2 (`3/3 DISMISSED`) Physical `agy.exe --sandbox` Confrontation**:
   - **R1 `CONFIRMED #1` (`backend/services/model_manager.py`)**: Two-pass list comprehensions calling `_is_model_soft_demoted()` twice per candidate created a TTL-expiry TOCTOU race capable of dropping a recovering model or duplicating it under concurrent writes. Fixed via single-pass partition loops for both base and rescue tiers; locked in `test_sentinel_r1_single_pass_soft_demote_never_drops_or_duplicates_model`.
   - **R1 `CONFIRMED #2` (`backend/services/poi_service.py`)**: `except BaseException: pass` in `search_poi_combined()`'s `finally` swallowed external `asyncio.CancelledError` during early-exit teardown and missed late child exceptions after the 1.0s `wait_for` timeout. Fixed via pre-cancel `_consume_task_exception` done callbacks and narrowing `except` to `asyncio.TimeoutError`; locked in `test_sentinel_r1_poi_combined_propagates_external_cancel_during_cleanup_and_consumes_late_exc`.
   - **R1 `CONFIRMED #3` (`backend/main.py`)**: `except BaseException: pass` in `geo_task` timeout cleanup (and `pending_ctx_pairs` join cleanup) could swallow external `asyncio.CancelledError` on client disconnect and continue into LLM streaming. Fixed via explicit `except asyncio.CancelledError: raise` + `except Exception: pass` + done callbacks; locked in `test_sentinel_r1_geo_timeout_cleanup_propagates_external_cancelled_error`.
3. **Pass 2 Independent Skeptical Review Confrontation (4 Additional Empirical Defects Fixed & Locked)**:
   - **Pass 2 `CONFIRMED #1` (`backend/main.py` — AD-301 Fallback Starvation)**: `min_stream_floor = min(12.0, budget)` equaled `_STREAM_PRIMARY_FIRST_OUTPUT_CAP` (`12.0s`), so any request with `pre_stream_sec >= 23.0s` (e.g. 2 slow URL prefetches) starved 100% of fallback models after a single primary timeout. Fixed to `min(_STREAM_PRIMARY_FIRST_OUTPUT_CAP + _STREAM_FALLBACK_FIRST_OUTPUT_CAP, _STREAM_INTERACTIVE_FIRST_OUTPUT_BUDGET)` (`19.0s` in prod; still `0.12s` under test patches).
   - **Pass 2 `CONFIRMED #2` (`backend/main.py` — Fast Pre-Stream Context Truncation & Disconnect Waste)**: Flat `0.4s` `join_timeout` when `ran_prestream_io=True` prematurely killed `price_task` (`1.5s`) and `memory_task` (`1.5s`) on fast cached URLs/searches (`<1.1s`), omitted `summary_rewrite_ms`, lacked an early `_is_client_disconnected` check (wasting up to `1.5s` on disconnected clients), and cleared still-running task refs before outer `finally:`. Fixed with `max(0.4, remaining_direct)`, `summary_rewrite_ms`, early disconnect return, and `done()`-gated clearing.
   - **Pass 2 `CONFIRMED #3` (`backend/main.py` — Unbounded `geo_task` Teardown Blocking)**: `asyncio.wait_for(geo_task, timeout=0.6)` awaited stubborn `geo_task` cancellation unboundedly before raising `TimeoutError`, making the subsequent bounded cleanup block dead code. Fixed with non-cancelling `asyncio.wait({geo_task}, timeout=...)` followed by bounded `0.5s` cancel/gather cleanup.
   - **Pass 2 `CONFIRMED #4` (`backend/services/destination_taxonomy.py` & `model_manager.py`)**: Outer `5.0s` `QueryRewrite` budget timeout was silently swallowed without a zero-PII warning; `model_manager` `soft_demote_until` numeric checks lacked `not isinstance(..., bool) and math.isfinite(...)` guards. Both fixed and locked.

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Verdict (`agy.exe --sandbox`) | Evidence |
|---|---|---|---|---|
| `backend/services/memory_service.py:sl503_300s_ttl_cache_invalidation_and_toctou` | `authenticated_to_internal` | `cache_invalidation_and_cross_tenant_isolation` | `DISMISSED` | R1 (`candidates_stream_latency_503_2026-12-21.json`) |
| `backend/services/poi_service.py:sl503_photon_early_exit_task_cancellation_and_overpass_circuit` | `authenticated_to_internal` | `async_task_lifecycle_and_cancellation_safety` | `REMEDIATED (R2 DISMISSED)` | R1 `CONFIRMED` → Patched → R2 `DISMISSED` |
| `backend/services/model_manager.py:sl503_soft_demote_circuit_isolation_and_routing_order` | `authenticated_to_internal` | `multi_tenant_routing_isolation_and_state_decay` | `REMEDIATED (R2 DISMISSED)` | R1 `CONFIRMED` → Patched → R2 `DISMISSED` |
| `backend/main.py:sl503_geo_bounded_join_cancellation` | `authenticated_to_internal` | `async_task_cancellation_and_timeout_safety` | `REMEDIATED (R2 DISMISSED)` | R1 `CONFIRMED` → Patched → R2 `DISMISSED` |
| `backend/main.py:sl503_parallel_memory_join_and_budget_accounting` | `authenticated_to_internal` | `prompt_boundary_task_reclamation_and_budget_accounting` | `REMEDIATED (Pass 2 Verified)` | Pass 2 PoC + Mantis Block G (`test_stream_latency_and_503_resilience_sentinel.py`) |
| `backend/main.py:sl503_503_retry_suppression_and_event_reset_telemetry` | `authenticated_to_internal` | `retry_storm_and_reset_telemetry_consistency` | `DISMISSED` | R1 (`candidates_stream_latency_503_2026-12-21.json`) |
| `backend/main.py:sl503_finally_reap_and_summary_zero_pii` | `authenticated_to_internal` | `task_reclamation_and_pii_log_redaction` | `DISMISSED` | R1 (`candidates_stream_latency_503_2026-12-21.json`) |
| `backend/services/destination_taxonomy.py:sl503_query_rewrite_zero_pii_logging` | `authenticated_to_internal` | `pii_and_credential_log_redaction` | `DISMISSED` | R1 (`candidates_stream_latency_503_2026-12-21.json`) |

---

## 3. Code Archaeology & Deletion Audit Matrix (Chesterton's Fence)

| File | Removed / Replaced Logic | Legacy Intent | Continuity & Regression Proof |
|---|---|---|---|
| `backend/services/memory_service.py` | `_PREF_CACHE_TTL_SEC = 60.0` | Limit stale preference reads across multi-turn chats | Raised to `300.0`; all 3 mutation paths (`extract_preferences`, `users.py:678`, `gdpr.py:136`) invoke `invalidate_user_cache` + monotonic `_PREF_USER_EPOCHS` |
| `backend/services/poi_service.py` | Unconditional `asyncio.gather(overpass, opentripmap, fallback)` | Run Overpass & fallback in parallel instead of serially | Replaced with `asyncio.create_task` + `asyncio.wait(FIRST_COMPLETED)` grace window (`0.6s` after non-empty fallback / `0.3s` after non-empty Overpass), empty fallback preserves full Overpass wait, `finally` cancels & attaches exception consumers without swallowing external `CancelledError` |
| `backend/services/model_manager.py` | Linear un-demoted `base_routing` + loop appending `rescue_tier` | Preserve static priority and skip full circuit-broken (`>=3` errors) models | Single-pass `_is_model_soft_demoted` partition moves 20s soft-demoted models behind healthy peers in the same tier (Gemini always ahead of Gemma); `ERROR_THRESHOLD=3` and `is_model_circuit_broken()` untouched |
| `backend/main.py` | Synchronous pre-search `await asyncio.gather(_safe_memory_ctx(), _safe_price_ctx())` appending to `message` | Inject preferences & flight prices into user prompt before streaming | Launched non-blocking via `asyncio.create_task` (`_STREAM_MEMORY_INNER_TIMEOUT=3.5s`), joined strictly into trailing `role="user"` `contents` before `copy.deepcopy(contents)` (never `system_instruction`), `auth_failed` short-circuits & cancels, outer `finally` reaps all unfinished tasks |
| `backend/main.py` | Unconditional `await geo_task`, un-deducted `55s/25s/20s` stream caps, per-fallback 5xx short retry | Complete spatial POI lookup and tolerate isolated transient 503 blips | Non-cancelling `asyncio.wait` `0.6s` `geo_task` grace + `0.5s` bounded teardown when `candidate_sources` is ready (full wait when web empty); `35s/12s/7s` caps deducting `pre_stream_sec` with `min(_STREAM_PRIMARY_FIRST_OUTPUT_CAP + _STREAM_FALLBACK_FIRST_OUTPUT_CAP, _STREAM_INTERACTIVE_FIRST_OUTPUT_BUDGET)` floor (`19.0s` prod / `0.12s` test patch); single 5xx short retry preserved on `i == 0` while `upstream_5xx_seen` eliminates fallback retry cascades without removing final `gemini-3-flash-preview` rescue |
| `backend/services/smart_search_service.py` | Log string `via Overpass within 3.0s` | Record combined POI search count | Corrected to `via combined POI search within 3.0s` (behavior unchanged) |
| `backend/tests/test_batch_itinerary_and_prelaunch_guards_sentinel.py` | Hardcoded `base_t + 61.0` TTL expiry step | Verify cache expires after `_PREF_CACHE_TTL_SEC` | Strengthened to verify cache HIT at `_PREF_CACHE_TTL_SEC - 1.0` (299s) and MISS/refresh at `_PREF_CACHE_TTL_SEC + 1.0` (301s) |

---

## 4. Verification Artifacts

- **Candidates**:
  - `docs/security/history/candidates/candidates_stream_latency_503_2026-12-21.json`
  - `docs/security/history/candidates/candidates_stream_latency_503_r2_2026-12-21.json`
- **Unified Patch**:
  - `docs/security/history/patches/patch_candidate_stream_latency_503_2026-12-21.diff`
- **Automated Regression & Mantis Block G Suite**:
  - `backend/tests/test_stream_latency_and_503_resilience_sentinel.py` (23 tests)
  - Full `backend/tests/` regression suite + `python scripts/validate_security_ledger.py`
