# Security Sentinel Adversarial Audit Report — Track A Hardening (`track_a_hardening`)

- **Audit Date**: `2026-12-25`
- **Topic**: `track_a_hardening` (Track A1 True Opaque Realtime Signal + Track A2 Gemini `usage_metadata` Telemetry + Track A3 React Compiler 1.0 Core Unlock)
- **Baseline Commit**: `fe3c510` (`main`)
- **Scope**: 18 Track A files (`13 modified + 5 new` across Realtime sync hook/callers, FastAPI Gemini telemetry/model manager, React Compiler async wrapper & 4 core UI components, and 4 sentinel test suites), with **6 security-critical audit targets** evaluated by physically isolated `agy.exe -p --sandbox` subagents.
- **Validator Engine & Transparency Disclosure**:
  - **6 / 6 targets** were evaluated by physically isolated `agy.exe -p --sandbox` subagents (`Security Sentinel v2.4.0`, `runner.py --mode fast --timeout 180`, Zero Prompt Contamination) across two rounds:
    - **Round 1 (`findings_track_a_post_impl.json`)**: 4 `DISMISSED`, **1 `CONFIRMED`** (`backend/main.py:track_a2_gemini_usage_telemetry_and_salt_guard` — unwrapped `getattr(chunk, "usage_metadata", None)` at pre-patch L3816), and 1 transient `INCONCLUSIVE` (`frontend/components/views/info-view.tsx:track_a1_info_scope_and_draft_guard` due to an upstream 400 tool-schema error).
    - **Round 2 (`findings_track_a_reverify.json`)**: After wrapping `getattr(chunk, "usage_metadata", None)` in `try/except Exception` at `backend/main.py:3815-3818` and adding regression test `test_stream_survives_chunk_raising_usage_metadata_property`, both remaining targets were re-audited by isolated `agy.exe -p --sandbox` subagents and returned **2 / 2 `DISMISSED`**.
- **Candidate Hypotheses Artifact**: `docs/security/history/candidates/candidates_track_a_hardening_2026-12-25.json`
- **Validator Findings Artifact (local archive, gitignored)**: `docs/security/history/findings/findings_track_a_hardening_2026-12-25.json`
- **Harness² Conservation**: `total_validated (6) == confirmed_unresolved (0) + dismissed (6) + inconclusive (0)` — **100% CONSERVED**.
- **Security Coverage Ledger**: Atomically updated from `630 → 636` targets (`312 remediated`, `53 verified/unresolved`, `271 dismissed/safe`; `+4 REMEDIATED`, `+2 DISMISSED`, 0 historical entries altered), validated by `python scripts/validate_security_ledger.py` (exit `0`).

---

## 1. Executive Summary

| Metric | Count | Breakdown |
|---|---:|---|
| Total Feature Files Covered | 18 | `13 M + 5 ??` across Track A1 / A2 / A3 |
| Total Sentinel Targets Audited | 6 | 100% evaluated via physically isolated `agy.exe -p --sandbox` |
| Confirmed Vulnerabilities (Unresolved) | 0 | Round 1 `CONFIRMED` finding patched & re-verified `DISMISSED` in Round 2 |
| Final Sentinel Verdicts (`DISMISSED`) | 6 | 4 in Round 1 + 2 re-verified in Round 2 (`6 == 0 + 6 + 0`) |
| Ledger Entries Added (`REMEDIATED`) | 4 | 3 Track A1 True Opaque Realtime targets + 1 Track A2 Round 1 `CONFIRMED → REMEDIATED` target |
| Ledger Entries Added (`DISMISSED`) | 2 | `model_manager.py` additive passthrough + `async-utils.ts` compiler helper |
| Inconclusive | 0 | Round 1 transient 400 error resolved in Round 2 |

**Pre-Push Gate Verdict**: **PASS (0 unresolved `CONFIRMED`, 0 `INCONCLUSIVE`, 6/6 Sentinel targets conserved, 636/636 ledger targets conserved, 10/10 Neural Seam invariants healthy)**.

---

## 2. 6-Target Attack Surface Coverage Matrix

| # | Target ID | Trust Boundary | Vectors Checked | Round 1 (`agy.exe`) | Round 2 (`agy.exe`) | Ledger Status | Key Evidence |
|---:|---|---|---|---|---|---|---|
| 1 | `frontend/lib/hooks/useTripRealtime.ts:track_a1_outbound_sanitizer` | `browser_to_edge` | `realtime_plaintext_leak_envelope_override_and_proto_pollution` | `DISMISSED` | — | `REMEDIATED` | Strict per-event allowlist `sanitizeOpaqueBroadcastPayload` (day `0..365`, `ReadonlySet` enums, `isSafeShortId <=64` blocking `__proto__`/`constructor`/`prototype`, `orderedItemIds <=500`, `getOwn` via `hasOwnProperty`); strips PNR/flight/hotel/checklist/tip/title/cover/UUID; spreads `...safeData` before trusted `tripId`/`senderSessionId`/`timestamp` |
| 2 | `frontend/lib/hooks/useTripRealtime.ts:track_a1_inbound_receiver` | `browser_runtime` | `cross_trip_spoofing_unknown_event_and_swr_poisoning` | `DISMISSED` | — | `REMEDIATED` | Rejects null/non-object/array payloads, blocks unknown events via `ALLOWED_REALTIME_EVENTS.has`, rejects mismatched `tripId`, re-sanitizes inbound payloads before `tabiji:collab-event`, and calls `mutate(..., undefined, { revalidate: true })` (0 untrusted SWR cache writes) |
| 3 | `frontend/components/views/info-view.tsx:track_a1_info_scope_and_draft_guard` | `browser_to_edge` | `pnr_hotel_plaintext_broadcast_and_draft_overwrite` | `INCONCLUSIVE` (transient 400) | `DISMISSED` | `REMEDIATED` | Broadcasts only `{ scope: "flight_hotel" }` (0 plaintext `flight_info`/`hotel_info`/PNR); removed unauthenticated `setFlights`/`setHotels` collab writes; preserves `isEditing \|\| innerEditing` draft guard; filters `detail.scope !== "flight_hotel"` so `cover_image`/`title` updates never trigger false draft toasts |
| 4 | `backend/main.py:track_a2_gemini_usage_telemetry_and_salt_guard` | `authenticated_to_internal` | `telemetry_crash_pii_leak_and_prompt_salt_regression` | **`CONFIRMED`** | `DISMISSED` | `REMEDIATED` | Round 1 caught unwrapped `getattr(chunk, "usage_metadata", None)` at pre-patch L3816; remediated with `try/except Exception` (`L3815-3818`) + regression test; Round 2 verified crash safety, 0 PII/HTTP telemetry leak, Proto3 zero-omission normalization & 3 fallback resets, and intact CSPRNG `<user_input_{salt}>` boundary |
| 5 | `backend/services/model_manager.py:track_a2_extract_response_usage` | `authenticated_to_internal` | `response_contract_regression_and_sdk_crash` | `DISMISSED` | — | `DISMISSED` | Additive `"usage_metadata": getattr(response, "usage_metadata", None)` safely returns `None` on missing/`None`/mock responses while preserving existing `text`/`raw_parts`/`model_used`/`grounding_metadata` keys |
| 6 | `frontend/lib/async-utils.ts:track_a3_async_wrapper_error_handling` | `browser_runtime` | `error_swallowing_and_finally_leak` | `DISMISSED` | — | `DISMISSED` | `runAsyncTask` awaits `onError` or rethrows (no silent swallow); `runAsyncResult` uses `return await fn()` with explicit fallback semantics; both execute `onFinally?.()` in `finally` preventing loading-state leaks |

---

## 3. Remediated Finding Details & In-Memory PoCs

### Finding 1 (Track A1 — Plaintext Realtime Broadcast & Unauthenticated SWR Cache Patching → `REMEDIATED`)
- **Targets Covered**:
  - `frontend/lib/hooks/useTripRealtime.ts:track_a1_outbound_sanitizer`
  - `frontend/lib/hooks/useTripRealtime.ts:track_a1_inbound_receiver`
  - `frontend/components/views/info-view.tsx:track_a1_info_scope_and_draft_guard`
- **Root Cause**:
  1. Legacy Supabase Realtime Broadcast rooms (`realtime-trip-${tripId}`) previously transmitted business plaintext on the wire: `flight_info` (PNRs/flight codes), `hotel_info` (booking IDs/addresses), checklist `items`, tip `data`, `cover_image` URLs, `title` strings, and raw `author_id` UUIDs.
  2. Inbound handlers in `useTripRealtime.ts`, `info-view.tsx`, `EditableDailyChecklist.tsx`, and `EditableDailyTips.tsx` patched broadcast payloads directly into SWR cache or live React component state without re-authentication, creating a wire-sniffing and cache-poisoning surface.
- **Fix Applied (True Opaque Realtime Signal)**:
  1. Implemented strict per-event allowlist `sanitizeOpaqueBroadcastPayload()` and `ALLOWED_REALTIME_EVENTS` in `frontend/lib/hooks/useTripRealtime.ts`, allowing only non-sensitive doorbell tokens (`scope`, `dayIndex`/`dayNumber`/`day_number` in `0..365`, `type`, `action`, bounded `orderedItemIds <= 500`, safe short IDs `<= 64` blocking `__proto__`/`constructor`/`prototype` and control characters via `Object.prototype.hasOwnProperty`).
  2. Reordered `broadcastTripEvent()` envelope construction (`...safeData` before trusted `tripId`, `senderSessionId`, `timestamp`) so caller data can never spoof envelope metadata.
  3. Removed all direct broadcast-to-SWR cache patching in `useTripRealtime.ts` (replaced with authenticated `mutate(..., undefined, { revalidate: true })`) and removed direct collab state writes from `info-view.tsx`, `EditableDailyChecklist.tsx`, and `EditableDailyTips.tsx`; migrated all broadcast emitters (`InfoView`, `PolaroidCapsuleModal`, `TripCoverMenu`, `TripSettingsView`, `TripSwitcher`, `ItineraryView`) to opaque signals (`scope`, `dayIndex`, `type`, `day_number`, `action`).
  4. Added `detail.scope && detail.scope !== "flight_hotel"` guard in `info-view.tsx` to preserve draft-conflict protection while preventing false toasts on `cover_image`/`title` updates.
- **In-Memory Regression PoCs** (`frontend/__tests__/opaque-realtime-signal-sentinel.test.tsx`, `frontend/__tests__/daily-dashboard-cards.test.tsx`):
  - Verifies zero plaintext/PNR/UUID leakage on outbound WebSocket frames, envelope override rejection, prototype-key rejection, cross-trip `tripId` / unknown-event rejection, zero untrusted SWR/DOM mutation, and authenticated SWR revalidation.

### Finding 2 (Track A2 — Unwrapped `getattr(chunk, "usage_metadata", None)` in SSE Streaming Loop, Round 1 `CONFIRMED` → `REMEDIATED` → Round 2 `DISMISSED`)
- **Target Covered**: `backend/main.py:track_a2_gemini_usage_telemetry_and_salt_guard`
- **Root Cause**: In `stream_chat_generator()` (`backend/main.py:3816`), `getattr(chunk, "usage_metadata", None)` was evaluated outside a `try/except` block before passing to `_extract_usage_token_counts()`. Because Python's `getattr()` catches only `AttributeError`, a malformed or raising SDK chunk descriptor throwing `RuntimeError`, `ValueError`, or `TypeError` escaped into the stream handler and aborted an otherwise valid SSE response.
- **Fix Applied**: Wrapped `getattr(chunk, "usage_metadata", None)` in `try/except Exception` defaulting `chunk_usage_meta = None` (`backend/main.py:3815-3818`), aligning with `_safe_usage_field` defensive handling while keeping all normal token extraction, Proto3 omitted-zero normalization (`_finalize_usage_telemetry`), 3 atomic fallback reset points, zero-PII/HTTP isolation, and CSPRNG `<user_input_{salt}>` prompt boundary intact.
- **In-Memory Regression PoC** (`backend/tests/test_gemini_cache_telemetry.py::test_stream_survives_chunk_raising_usage_metadata_property`):
  ```python
  class _RaisingUsageChunk:
      @property
      def usage_metadata(self):
          raise RuntimeError("Malformed SDK usage_metadata descriptor")
  # Asserts SSE stream still emits valid text + event: done with outcome="ok" and None token fields
  ```

---

## 4. Code Archaeology & Deletion Audit Matrix (Chesterton's Fence)

| File | Diff (`+` / `-` lines) | Original Responsibility Replaced | Replacement / Continuity Proof |
|---|---:|---|---|
| `backend/main.py` | `+85 / -0` | Additive Gemini telemetry helpers (`_safe_nonneg_int`, `_safe_usage_field`, `_extract_usage_token_counts`, `_finalize_usage_telemetry`), guarded chunk extraction (`L3815-3818`), 3 stream fallback resets, and `chat_sync_summary` / `chat_stream_summary` metrics | Zero existing lines deleted; CSPRNG `<user_input_{salt}>` boundary and HTTP JSON schema untouched (`test_gemini_cache_telemetry.py` passes) |
| `backend/services/model_manager.py` | `+1 / -0` | Additive `"usage_metadata": getattr(response, "usage_metadata", None)` in `_extract_response()` | Zero existing lines deleted; all 4 existing return keys preserved |
| `frontend/lib/hooks/useTripRealtime.ts` | `+204 / -110` | Removed partial `stripPrivateForBroadcast` outbound passthrough, inbound `filterVisiblePrivateItems` DOM passthrough, `userId` effect dependency, and 62-line untrusted SWR cache mutation closure (63 lines including `eslint-disable`) patching `day_checklists`/`day_notes`/`day_costs`/`day_tickets` directly from broadcast payloads | Replaced with strict `sanitizeOpaqueBroadcastPayload()` allowlist on both outbound & inbound paths, `ALLOWED_REALTIME_EVENTS` + `tripId` envelope checks, and authenticated `mutate(..., undefined, { revalidate: true })`; legacy helper exports preserved for backwards-compatible unit imports (`opaque-realtime-signal-sentinel.test.tsx`) |
| `frontend/components/views/info-view.tsx` | `+4 / -17` | Removed plaintext `flight_info`/`hotel_info` outbound broadcast fields and direct unauthenticated `setFlights()`/`setHotels()` writes inside `handleCollab` | Replaced with opaque `{ scope: "flight_hotel" }` doorbell, `detail.scope` filter, and SWR-authenticated `activeTripData` sync while retaining `isEditing \|\| innerEditing` draft lock |
| `frontend/components/itinerary/PolaroidCapsuleModal.tsx` | `+1 / -2` | Removed raw `author_id: userId` UUID from `capsule:update` broadcast | Preserves `{ day_number: day, action: "sealed" }` opaque doorbell signal |
| `frontend/components/itinerary/TripCoverMenu.tsx` | `+3 / -3` | Removed plaintext `cover_image` URLs from 3 `info:update` broadcast calls | Replaced with opaque `{ scope: "cover_image" }` doorbell signals |
| `frontend/components/itinerary/TripSettingsView.tsx` | `+4 / -4` | Removed plaintext `cover_image` URLs (3 sites) and `title` text (1 site) from `info:update` broadcasts | Replaced with opaque `{ scope: "cover_image" }` / `{ scope: "title" }` doorbell signals |
| `frontend/components/trip-switcher.tsx` | `+1 / -1` | Removed plaintext `title` text from `info:update` broadcast | Replaced with opaque `{ scope: "title" }` doorbell signal |
| `frontend/components/itinerary/EditableDailyChecklist.tsx` | `+178 / -158` | Removed unauthenticated `tabiji:collab-event` direct item injection listener, `useEffect` prop-sync + `lastSyncedItemsPropRef`, and inline component `try/catch/finally` blocks causing React Compiler 1.0 bailouts | Replaced with React 19 render-time prop sync (`syncedItemsProp`), `rollbackLocalItemsState` (preserving fresher concurrent SWR healing after failed mutations), and `runAsyncTask()` from `frontend/lib/async-utils.ts`; React Compiler `err=0` (`react-compiler-core-components-sentinel.test.ts`, `opaque-realtime-signal-sentinel.test.tsx`) |
| `frontend/components/itinerary/EditableDailyTips.tsx` | `+238 / -200` | Removed unauthenticated `tabiji:collab-event` direct `tip:update` DOM mutation listener, 3 `useEffect` prop-sync hooks (`notes`/`costs`/`tickets`), and inline `try/catch/finally` blocks | Replaced with React 19 render-time prop sync (`prevNotesProp`/`prevCostsProp`/`prevTicketsProp` + `latest*PropRef` commit stamping preserving L4 draft locks and newly committed costs) and `runAsyncTask()`; React Compiler `err=0` (`EditableDailyTips` + 3 subcomponents) |
| `frontend/components/chat-widget.tsx` | `+736 / -697` | Replaced `useEffect` idle-reset / `setImagePreviewError` state sync and inline `try/catch/finally` statements inside `ChatWidget` that triggered React Compiler 1.0 bailouts | Replaced with React 19 render-time state sync (`prevIdleResetKey`), hoisted `readResponseErrorDetail()` helper outside component, and extracted async error/cleanup flows to `runAsyncTask()` / `runAsyncResult()` preserving exact error messaging, retry semantics, and `finally` cleanup; React Compiler `err=0` |
| `frontend/components/views/itinerary-view.tsx` | `+798 / -736` | Removed plaintext `checklist:update` (`items`), `tip:update` (`data`), and `capsule:unveil` (`author_id`) broadcast payloads, `useEffect(() => setMounted(true), [])`, render-time `activeTripIdRef`/`undoManagerRef` mutations, `useEffect`-driven `dailyLocs`/`currentTimezone`/`day`-sheet resets, and inline `try/catch/finally` blocks | Replaced with opaque post-persist doorbell signals, `useSyncExternalStore(EMPTY_SUBSCRIBE, ...)`, `useEffect` ref syncing + `userIdRef`, render-time/derived state sync (preserving Trip A → B → cached Trip A recovery and Priority-1 timezone authority; `itinerary-view-state-sync-sentinel.test.tsx`), and `runAsyncTask()` / `runAsyncResult()`; React Compiler `err=0` |
| `frontend/__tests__/daily-dashboard-cards.test.tsx` | `+125 / -126` | Updated 5 realtime test assertions that previously expected legacy plaintext broadcast payloads and direct unauthenticated `tabiji:collab-event` DOM patching | Replaced with strict True Opaque Realtime Signal assertions verifying zero plaintext wire leak, SWR revalidation trigger, and blocking of untrusted DOM injection (0 tests skipped/deleted) |
| 5 New Files (`frontend/lib/async-utils.ts`, `backend/tests/test_gemini_cache_telemetry.py`, `frontend/__tests__/{itinerary-view-state-sync-sentinel.test.tsx,opaque-realtime-signal-sentinel.test.tsx,react-compiler-core-components-sentinel.test.ts}`) | `+1,679 / -0` | New compiler helper utility and 4 Track A1/A2/A3 sentinel test suites | Zero existing files removed; `frontend/public/sw.js` untouched (0 diff lines) |

---

## 5. Automated & Live `@mcp:chrome` E2E Verification

### Stage 2 & Stage 3 Full-Stack Verification (Completed Pre-Archive)
- **Backend Unit & Telemetry Suite**: `pytest -q` → **`1,873 passed, 5 skipped`** (including `test_stream_survives_chunk_raising_usage_metadata_property` and all Track A2 cache telemetry / salt-boundary checks).
- **Frontend Static, Build & Unit Suites**:
  - `npx tsc --noEmit` → `0` errors
  - `npm run lint` → `0` errors, `0` warnings
  - `npx vitest run` → **`160 files / 1,561 passed | 4 skipped`**
  - `npx next build` → `0` errors; `frontend/public/sw.js` `0` diff lines
- **React Compiler 1.0 Audit (240 files)**:
  - `okFns`: `235 → 239 (+4)`
  - `distinctErrFns`: `60 → 56 (-4)`
  - `errEvents`: `116 → 88 (-28)`
  - All 4 unlocked core components (`ItineraryView`, `ChatWidget`, `EditableDailyTips`, `EditableDailyChecklist`) + 4 clean baselines (`CalendarRangeSheet`, `ItineraryHeader`, `TripMasterOverview`, `useTripHolidays`) compile with **`err=0`**.
- **Live `@mcp:chrome` 2-Tab E2E Wire Proof**:
  - `0` hydration warnings, `0` uncaught JS errors, `0` broken images, `0` horizontal overflow.
  - Captured live Supabase Realtime WebSocket broadcast frame (`257` bytes):
    ```json
    {"dayIndex":1,"type":"notes","tripId":"...","senderSessionId":"...","timestamp":...,"event":"tip:update"}
    ```
  - **6/6 zero-leak assertions = `false`** (zero plaintext notes/costs/tickets/PNR/hotel/UUID on wire), immediately followed by authenticated `GET /api/trips/{id} [200]`.

### Pre-Flight Hygiene & Integrity Gates (Executed at Archive Time)
- **Root Hygiene Gate & Teamwork Scratch Gate**: `0` root offenders; `.agents/teamwork/` `0` tracked files and verified gitignored.
- **Security Ledger Guard**: `python scripts/validate_security_ledger.py` → `🟢 [LEDGER GUARD] Verified 636 targets (312 remediated, 53 verified/unresolved, 271 dismissed/safe).` (exit `0`).
- **Neural Seam Harness**: `python scripts/neural_seam_harness.py` → `✅ [Seams Intact] 10 大神經縫隙核心不變量 100% 完好無損，無手術後遺症！` (exit `0`).
- **Whitespace / Diff Integrity Gate**: `git diff --check -- . ':!docs/security/reports/latest_neural_complication_report.md'` (exit `0`).
- **Gitignore Verification**: `docs/security/history/findings/findings_track_a_hardening_2026-12-25.json` confirmed ignored by `docs/security/**/findings_*.json` (local archive only, never tracked).
