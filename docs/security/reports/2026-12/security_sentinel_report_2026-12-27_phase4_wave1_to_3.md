# Security Sentinel Audit Report — Phase 4 Waves 4.1–4.3 Hardening & Evolution

- **Audit Date**: `2026-12-27` (UTC+8)
- **Baseline Commit**: `e3e8891` (`main`)
- **Audit Engine**: `security-sentinel` v2.4.0 (`agy.exe --sandbox --disable-slash-commands`, physically isolated OS sub-processes, all inline prompts `< 23.5KB`)
- **Final Verdict**: **PASS (`0` unresolved `CONFIRMED` / `0` `INCONCLUSIVE` / `10/10` targets verified clean)**
- **Ledger Reconciliation**: Historical `53` open items reconciled (`52 REMEDIATED` incl. `#19` `useTripRealtime.ts` + `1 DISMISSED` `#12` `auth-session.ts` Web Locks superseded) + `10` Phase 4 targets archived (`3 REMEDIATED`, `7 DISMISSED`) ➔ **`697` total (`408` remediated, `0` verified/unresolved, `289` dismissed)**.

---

## 1. Executive Summary & Harness² Conservation

| Round | Mode | Total Targets | Confirmed | Dismissed | Inconclusive | Conservation Check |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Round 1** | `fast` (isolated) | 10 | 3 | 6 | 1 (import slice) | `3 + 6 + 1 = 10` ✅ |
| **Round 2** | `fast` (isolated) | 4 | 0 | 3 | 1 (truncated slice) | `0 + 3 + 1 = 4` ✅ |
| **Round 2b** | `fast` (isolated) | 1 | 0 | 1 | 0 | `0 + 1 + 0 = 1` ✅ |
| **Final Net** | — | **10** | **0 unresolved** (`3` remediated) | **7** | **0** | **`3 + 7 + 0 = 10` ✅** |

---

## 2. Attack Surface Coverage Matrix

| Ledger Target ID | File(s) | Trust Boundary | Round 1 | Round 2 / 2b | Final Ledger Status |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `backend/routers/cloudinary.py:phase4_cloudinary_uid_hash` | `backend/routers/cloudinary.py` | `authenticated_to_internal` | `DISMISSED` | — | `DISMISSED` |
| `backend/routers/capsules.py:phase4_capsules_public_bypass` | `backend/routers/capsules.py` | `authenticated_to_internal` | `DISMISSED` | — | `DISMISSED` |
| `backend/main.py:phase4_main_decline_regex_helpers` | `backend/main.py`, `backend/services/model_manager.py` | `authenticated_to_internal` | **`CONFIRMED`** | `DISMISSED` (R2b) | `REMEDIATED` |
| `backend/main.py:phase4_main_decline_stream_and_intercept` | `backend/main.py` | `authenticated_to_internal` | `DISMISSED` | — | `DISMISSED` |
| `frontend/lib/hooks/useTripRealtime.ts:phase4_realtime_queue_bounds` | `frontend/lib/hooks/useTripRealtime.ts` | `browser_to_edge` | **`CONFIRMED`** | `DISMISSED` (R2) | `REMEDIATED` |
| `frontend/app/share/[shareCode]/page.tsx:phase4_share_page_use_cache` | `frontend/app/share/[shareCode]/page.tsx`, `error.tsx` | `public_to_authenticated` | `DISMISSED` | — | `DISMISSED` |
| `frontend/lib/citation-markdown.ts:phase4_citation_markdown_xss` | `frontend/lib/citation-markdown.ts` | `browser_to_edge` | `DISMISSED` | — | `DISMISSED` |
| `frontend/components/chat-widget.tsx:phase4_citation_wiring_components` | `chat-widget.tsx`, `DeepResearchCard.tsx`, `citation-markdown.ts` | `browser_to_edge` | `INCONCLUSIVE` | `DISMISSED` (R2) | `DISMISSED` |
| `backend/scripts/eval_golden_chat.py:phase4_eval_golden_chat_cli` | `backend/scripts/eval_golden_chat.py` | `authenticated_to_internal` | `DISMISSED` | — | `DISMISSED` |
| `.agents/skills/push/SKILL.md:phase4_dependabot_and_push_gate` | `.agents/skills/push/SKILL.md`, `.github/dependabot.yml` | `authenticated_to_internal` | **`CONFIRMED`** | `DISMISSED` (R2) | `REMEDIATED` |

---

## 3. Confirmed Findings (Round 1) & Verified Remediations (Round 2 / 2b)

### Finding 1 — `backend/main.py` + `backend/services/model_manager.py`: Image-Attached Decline Bypass & Empty `tools=[]` / Dangling `tool_config`
- **Root Cause**: In `/api/chat` (`backend/main.py:2296-2302`), both empty-list normalization (`chat_tools=[] -> None`) and `_is_pure_decline_add_itinerary` stripping were nested inside `if validated_image_data is None:`. Multimodal image requests could leak `tools=[]` or retain `add_itinerary_item` on explicit decline. Further deep review also uncovered that `sanitize_config_for_model` cleared `tools=[] -> None` before `if not caps:` without clearing dangling `tool_config` on unknown models.
- **Remediation**:
  - Unnested empty-list normalization and pure-decline `add_itinerary_item` stripping outside `if validated_image_data is None:` (keeping ONLY `sync_pre_skip_web_search` text-only).
  - Introduced `_TOOLS_UNSET` sentinel in `call_with_fallback` and cleared dangling `safe.tool_config` when `safe.tools` is falsy on both `not caps` and known-model paths in `sanitize_config_for_model`.
- **Verification**: Re-verified `DISMISSED` in Round 2b; locked by `backend/tests/test_decline_tool_stripping_sentinel.py` (33 passed).

### Finding 2 — `frontend/lib/hooks/useTripRealtime.ts`: Subscribe/Detach Concurrency Races, ABA Listener Duplication & Re-Entrant Queue Drain
- **Root Cause**:
  1. `setSubscribed(tripId)` mutated `statusMap` before confirming channel presence/identity, leaking orphaned entries on late callbacks after `detach()`.
  2. `broadcast()` fell through to `queueMap` after an in-flight `await channel.send(...)` failed during `detach()`, resurrecting zombie entries.
  3. Same-instance Supabase channel reuse (ABA) allowed superseded `channel.on("broadcast")` closures to fire twice, and `setSubscribed` queue draining lacked per-iteration active-attachment checks.
- **Remediation**:
  - Added monotonic `epochMap` and `isAttachmentActive(tripId, channel, epoch)` checks across `setSubscribed`, `detach`, `broadcast`, queue-drain loop, and `useTripRealtime` `channel.on("broadcast")` callback (`isEffectActive && isAttachmentActive`).
- **Verification**: Re-verified `DISMISSED` in Round 2; locked by `frontend/__tests__/trip-realtime-queue-sentinel.test.ts` (16 passed).

### Finding 3 — `.agents/skills/push/SKILL.md`: Windows PowerShell 5.1 CodeQL Gate Fail-Open
- **Root Cause**: Checking `$LASTEXITCODE -ne 0` + `[int]$codeqlCount -ne 0` failed open in Windows PowerShell 5.1 when `gh` was missing from `PATH` (stale `$LASTEXITCODE=0` + `[int]$null == 0`), when `$LASTEXITCODE` was locally shadowed, or when stdout was empty / non-numeric / Unicode digits.
- **Remediation**: Upgraded gate to fail-closed: `Get-Command gh`, pre-seeded `$global:LASTEXITCODE = 1`, `-not $? -or $global:LASTEXITCODE -ne 0`, scalar `($codeqlOutput | Out-String).Trim()`, strict ASCII `-notmatch '\A[0-9]+\z'`, and literal `-ne '0'`.
- **Verification**: Re-verified `DISMISSED` in Round 2; live PowerShell 5.1 matrix tested across 19 hostile & benign scenarios.

---

## 4. Code Archaeology Matrix (Chesterton's Fence Audit)

| Modified / Removed Logic | `legacy_function` | `design_intent` | `regression_risk` & Coverage |
| :--- | :--- | :--- | :--- |
| `cloudinary.py` plaintext `uid:` key | Per-user SlowAPI bucket key | Share limit bucket across case variations without re-decoding JWT | Replaced with `uid:<sha256[:24]>` preserving case-insensitive normalization & IP fallback (`test_cloudinary_sign_sentinel.py`). |
| `capsules.py:89-90` `status == "public"` | Bypassed membership check for public trips | Early prototype public view before `/api/trips/share/{public_id}` existed | Removed safely; `"SYSTEM"` demo branch strictly preserved (`test_trip_capsules.py`). |
| `useTripRealtime.ts` `fallbackChannel` | Ad-hoc unsubscribed broadcast send | Avoided dropping broadcasts during handshake | Replaced by bounded TTL `queueMap` (32 trips / 20 items / 30s) + epoch/channel identity guards (`trip-realtime-queue-sentinel.test.ts`). |
| `share/[shareCode]/page.tsx` `fetch` + `API_HOST` | ISR fetch via client `lib/api` module | Next.js 14/15 `revalidate: 60` public trip SSR | Migrated to pure-server `getServerApiHost()`, `PUBLIC_ID_REGEX` pre-guard, `'use cache'` (`60/60/3600` & 404 `10/10/30`), `throw` on 429/5xx, retry `error.tsx`; `PublicTripView.tsx` untouched (`share-page-cache-sentinel.test.tsx`, `remediation-t1-to-t9.test.tsx`). |
| `main.py` decline tool stripping | Retained `add_itinerary_item` for MiniMap cards | Enabled venue cards on search replies | Pure decline strips `add_itinerary_item`, removes `geo_prompt` card guidance, blocks `intercepted_json` synthesis, preserves `remove_itinerary_item`/`add_expense` & mixed positive-add clauses (`test_decline_tool_stripping_sentinel.py`). |
