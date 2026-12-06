# Security Sentinel Report — Wave 4 AI Intent Routing & Search Simplification (Modules 4A–4E)

- **Audit Date**: `2026-12-04`
- **Baseline Git HEAD**: `c22bb968fcb712ea8a138e87e2aa2639e4de7b6c` (`main`)
- **Audit Mode**: 6-Phase Cloudflare ✕ Google Mantis (Block G Benign Control) ✕ Harness² Conservation ✕ Physical `agy.exe --sandbox` Isolation (`runner.py --mode fast`) + Isolated Git Worktree Sandbox (`.wt-wave4-sandbox`, unlinked & pruned post-verification)
- **Candidate Patch Artifact**: `docs/security/history/patches/patch_candidate_wave4_2026-12-04.diff`
- **Sentinel Test Suites**:
  - `backend/tests/test_wave4_ai_routing_simplification_sentinel.py` (86 cases: 6 benign controls + 80 exploit/regression assertions, incl. independent review hardening & Wave 4.1 Mantis Block G PoCs)
  - `frontend/__tests__/wave4-intent-hint-sentinel.test.tsx` (9 RTL & `streamChat` 401-retry cases)

---

## 1. Executive Summary & Harness² Conservation

| Phase / Run | Total Validated | Confirmed | Dismissed | Inconclusive | Conservation Check | Artifact |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Pre-Patch (merged: 90s + 240s retry)** | 4 | 3 | 1 | 0 | `3 + 1 + 0 == 4` ✅ | `docs/security/history/findings/findings_wave4_pre_2026-12-04.json` |
| **Post-Patch Round 1** | 4 | 2 | 2 | 0 | `2 + 2 + 0 == 4` ✅ | `docs/security/history/findings/findings_wave4_post_2026-12-04.json` |
| **Post-Patch Round 2** | 3 | 0 | 3 | 0 | `0 + 3 + 0 == 3` ✅ | `docs/security/history/findings/findings_wave4_post_r2_2026-12-04.json` |
| **Post-Patch Round 3 (Incremental Hardening Closeout)** | 6 | 0 | 6 | 0 | `0 + 6 + 0 == 6` ✅ | `docs/security/history/findings/findings_wave4_post_r3_2026-12-04.json` |
| **Post-Patch Round 4 (Final Adversarial Closeout)** | 5 | 0 | 5 | 0 | `0 + 5 + 0 == 5` ✅ | `docs/security/history/findings/findings_wave4_post_r4_2026-12-04.json` |
| **Wave 4.1 Pre-Patch (isolated `wt-wave4-1-sandbox`, merged 120s + 240s)** | 4 | 3 | 1 | 0 | `3 + 1 + 0 == 4` ✅ | Sandbox pre-patch proof (`wt-wave4-1-sandbox`, unlinked post-audit) |
| **Wave 4.1 Post-Patch Final (isolated `wt-wave4-1-sandbox`, R1 + R2 focused)** | 5 | 0 | 5 | 0 | `0 + 5 + 0 == 5` ✅ | Sandbox post-patch closeout (`wt-wave4-1-sandbox`, unlinked post-audit) |
| **Wave 4.1 Review Hardening (isolated `wt-wave4-1-review`, R1 + R2 focused)** | 5 | 0 | 5 | 0 | `0 + 5 + 0 == 5` ✅ | Sandbox post-review closeout (`wt-wave4-1-review`, unlinked post-audit) |
| **Final Post-Patch Clean Rounds Combined (R2 + R3 + R4 + Wave 4.1 + Review)** | **24** | **0** | **24** | **0** | `0 + 24 + 0 == 24` ✅ | Zero unresolved Wave 4 / 4.1 findings (`3 + 6 + 5 + 5 + 5 = 24`) |

### Phase 0 Sandbox Red-Light / Mantis Block G Evidence
- Unpatched `c22bb96` in `.wt-wave4-sandbox`:
  - `pytest -k "benign"`: `5 passed, 50 deselected` (`RC=0`)
  - `pytest -k "not benign"`: `41 failed, 9 passed, 5 deselected` (`RC=1` — strict Red confirmation)
- Patched `.wt-wave4-sandbox` after Round-2 remediation:
  - `test_wave4_ai_routing_simplification_sentinel.py`: `66 passed` (`RC=0`, including Round-1 Sentinel regression PoCs)
- Wave 4.1 Phase 0 Red-Light Proof in `wt-wave4-1-sandbox` (pre-4.1 Wave 4 working tree):
  - `pytest tests/test_wave4_ai_routing_simplification_sentinel.py -k "benign_wave4_1" -q`: `1 passed, 82 deselected` (`RC=0`)
  - `pytest tests/test_wave4_ai_routing_simplification_sentinel.py -k "exploit_wave4_1" -q`: `6 failed, 77 deselected` (`RC=1` — strict Red confirmation across 4.1-A..4.1-F)
- Patched `wt-wave4-1-sandbox` after Wave 4.1 remediation:
  - Targeted 8-suite regression: `218 passed` (`RC=0`)
  - Full backend suite: `1,464 passed, 5 skipped` (`RC=0`)
  - Independent `agy.exe --sandbox` (`runner.py --mode fast`): `5/5 DISMISSED` (`0 CONFIRMED`, `0 INCONCLUSIVE`)
- Wave 4.1 Independent Review Hardening in `wt-wave4-1-review`:
  - Pre-fix Red-Light Proof: `pytest -k "benign_wave4_1"` -> `1 passed` (`RC=0`); `pytest -k "exploit_wave4_1_review"` -> `3 failed` (`RC=1` — multi-label `www.` URL bypass & invalid hyphen false positive, all-CJK `precomputed_dual` empty-query / `clean_query` leak & city downgrade, edge/double hyphen + fullwidth punctuation + 64-char slice boundary word-split spoof)
  - Post-fix Green Proof: targeted 8-suite regression `221 passed` (`RC=0`); independent `agy.exe --sandbox` (`runner.py --mode fast`): `5/5 DISMISSED` (`0 CONFIRMED`, `0 INCONCLUSIVE`)

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Pre-Patch | Post-R1 | Post-R2 (Final) | Ledger Status |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| `backend/services/destination_taxonomy.py:wave4_4a_iso2_and_ascii_substring_hijack` | `public_to_authenticated` | 2-letter ASCII ISO hijack (`my`/`is`/`it`/`us`/`id`/`de`/`au`/`es`), uppercase ASCII substring hijack (`ASAKUSA`/`USAGI`/`MSG`/`OHK`), lowercase ambiguous English nouns (`turkey`/`china`/`jordan`/`georgia`/`oman`/`chile`), stale `(id, len)` cache ABA / same-length mutation | `CONFIRMED` | `CONFIRMED` (stale cache) | `DISMISSED` | `REMEDIATED` |
| `backend/services/destination_taxonomy.py:wave4_4a_4b_xml_sanitizer_and_trip_dest_injection` | `public_to_authenticated` | XML closing-tag escape & `user_input_*` ReDoS | `DISMISSED` | — | `DISMISSED` (angle-bracket escaping already blocks raw tags; `active_trip_context` strip retained for 80-char budget hygiene) | `DISMISSED` |
| `backend/services/destination_taxonomy.py:wave4_4b_query_rewrite_hallucination_and_dest_guard` | `authenticated_to_internal` | Untrusted `<trip_destination>` prompt injection omission, route-to-weather topic hallucination | `CONFIRMED` | — | Patched & unit-tested | `REMEDIATED` |
| `backend/services/intent_router.py:wave4_4b_4c_4d_4e_context_isolation_unified_rewrite_and_hint_guard` | `public_to_authenticated` | Nested `<active_trip_context>` reconstruction, `>=61`-char padding/unclosed tag bypass, `>80`-char inner context, `intent_hint` allowlist/non-string/guardrail bypass, invalid `ROUTER_MODE` fail-safe, malformed/non-dict Stage 2b JSON, timeout budget, ReDoS | — | `CONFIRMED` (nested/padded tag); `DISMISSED` (4C workhorse) | `DISMISSED` | `REMEDIATED` |
| `backend/main.py:wave4_4b_4c_ungated_focused_day_and_unbound_search_query` | `browser_to_edge` | Unbound `search_query` when `should_search=False`, default `focused_day=1` leak without active itinerary, landmark-only Stage 3 premature skip, unsanitized `prefetched_rewrite.landmark_name` | `CONFIRMED` | `DISMISSED` | `DISMISSED` | `REMEDIATED` |
| `frontend/components/chat-widget.tsx:wave4_4d_pending_intent_hint_lifecycle` | `browser_to_edge` | Stale `pendingIntentHintRef` leak across missing API key early return, Deep Research early return, manual edit, retry | — | — | `DISMISSED` | `DISMISSED` |

---

## 3. Defects Caught & Remediated During Independent Adversarial Confrontation

1. **Pre-Patch `CONFIRMED` #1 (`destination_taxonomy.py:197, 265-281`)**: `_match_taxonomy_in_text` lacked `not name.isascii()` on its `len(name) <= 3` substring check (`ASAKUSA`/`USAGI` -> `USA`, `MSG` -> `SG`, `OHK` -> `HK`); `detect_global_country_entity` matched 23 2-letter ASCII ISO codes and lowercase ambiguous nouns (`turkey`/`china`/`jordan`/`georgia`/`oman`/`chile`) ahead of known `trip_destination`, and `eng_name` lookup lacked a `len(k) > 2` preference.
   - **Fix**: Added `not name.isascii()` guard; isolated free-text scanning via `_get_country_scan_entries()` skipping `len <= 2` ASCII keys (leaving `geocode_service.COUNTRY_TO_ISO` untouched); enforced `m.group(0)[0].isupper()` on `query`/`history` and exact `/`-segment equality on `trip_destination` for `_AMBIGUOUS_EN_COUNTRY_WORDS`; preferred `len(k) > 2` for `eng_name`.
2. **Pre-Patch `CONFIRMED` #2 (`destination_taxonomy.py:648-671`)**: `extract_search_queries_with_lite()` embedded untrusted `<trip_destination>` without listing it in the `sys_inst` ignore-instructions boundary clause, and lacked an anti-topic-hallucination rule.
   - **Fix**: Added `<trip_destination>` to ignore-instructions in both `en` and `zh` `sys_inst`, added explicit anti-hallucination rule (forbidding rewriting route/detour questions into weather forecasts), and narrowed `should_search=false` to purely conversational acknowledgment or existing-itinerary pacing/routing evaluation with zero external fact/price/hours/weather/news need.
3. **Pre-Patch `CONFIRMED` #3 (`main.py:1886-1922, 2973-2995`)**: `search_query` was not pre-initialized before `if needs_lite_rewrite`, and `focused_day` had no active-itinerary gating.
   - **Fix**: Pre-initialized `search_query = local_q`; introduced shared `_extract_trip_context_params()` gating `focused_day` (`int`, `not bool`, `1 <= d <= 365`) on non-empty `dict` `current_itinerary` across `/api/chat` and `/api/chat/stream`.
4. **Post-Patch Round-1 `CONFIRMED` #4 (`destination_taxonomy.py` `_COUNTRY_SCAN_CACHE`)**: Independent validator discovered keying `_COUNTRY_SCAN_CACHE` on `(id(country_to_iso), len(country_to_iso))` suffered from same-length in-place mutation staleness (`KeyError`) and CPython dict freelist `id()` reuse ABA bugs.
   - **Fix (Round 2 -> `DISMISSED`)**: Keyed `_COUNTRY_SCAN_CACHE` on `tuple(country_to_iso.keys())` and exported `__reset_country_scan_cache_for_testing()`.
5. **Post-Patch Round-1 `CONFIRMED` #5 (`intent_router.py` `SPOOFED_TRIP_CONTEXT_TAG_RE`)**: Independent validator discovered single-pass `.sub()` allowed nested tag reconstruction (`<ac<active_trip_context>tive_trip_context>...`) and `[^>]{0,60}` missed `>=61`-char whitespace/attribute-padded tags and unclosed tags.
   - **Fix (Round 2 -> `DISMISSED`)**: Added bounded linear-time `r"</?[ \t\r\n]{0,512}active_trip_context[^>]{0,512}>?"` and fixed-point loop `_strip_spoofed_trip_context_tags()` (bounded `range(32)`, guaranteed `<= 25` iterations on `<= 500`-char `eval_text`) applied in both `_decision_classify()` and `_workhorse_classify_with_meta()`.
6. **Independent Adversarial Review Hardening (Post-Sentinel, unit-tested in `74` backend + `7` frontend sentinel cases)**:
   - Canonicalized untrusted `locale` (`"en" if is_en else "zh"`) in both Stage 2b `_workhorse_classify_with_meta()` and Stage 3 `extract_search_queries_with_lite()` prompts (blocked multi-line raw `<active_trip_context>` / `<trip_destination>` prompt injection outside XML boundaries).
   - Extended linear `SPOOFED_TRIP_CONTEXT_TAG_RE` to `r"<(?:[ \t\r\n]{0,512}/)?[ \t\r\n]{0,512}active_trip_context[^>]{0,512}>?"` (strips `< /active_trip_context>` whitespace before `/`) and applied `_sanitize_invisible_chars()` inside `_strip_spoofed_trip_context_tags()`.
   - Stripped dangling truncated HTML entities (`&`, `&l`, `&lt`, `&g`, `&gt`) in `_build_active_trip_context_tag()` to prevent `&lt` merging with `; focused_day=`.
   - Made URL scheme guardrail in `_fast_path_classify_with_source()` case-insensitive (`HTTPS://` / `Http://`) and eliminated double fast-path execution / misreported `source="fast_path"` on shortcut pills in `hybrid` mode.
   - Enforced `isinstance(..., str)` / `isinstance(..., dict)` checks in `build_prefetched_rewrite_from_parsed()`, `_extract_trip_context_params()`, and `stream_chat_generator()` `prefetched_rewrite` reuse (blocked Python `repr` search queries and HTTP 500 `AttributeError` on corrupt metadata).
   - Added multi-object `_parse_first_json_dict()` in `_workhorse_classify_with_meta()`, multi-word ALL-CAPS ambiguous-country guard, comma-separated TitleCase `City, Country` `trip_destination` matching, hyphenated `eng_name` matching (`Timor-Leste`), and SSOT `ChatIntentHint` import in `ChatComposer.tsx`.
7. **Post-Patch Round 4 Independent Review Remediation (`5/5 DISMISSED`, verified by `76` backend + `9` frontend sentinel tests & Production Next.js 16 Chrome E2E)**:
   - Closed Stage 1 spoofed `<active_trip_context>` empty/greeting guardrail bypass & pre-truncation mutilation in `intent_router.py`: upgraded `SPOOFED_TRIP_CONTEXT_TAG_RE` to Python 3.11+ possessive quantifiers (`r"<(?:[ \t\r\n]*+/)?[ \t\r\n]*+active_trip_context[^>]*+>?"`, 0-backtrack $O(N)$ on 32KB), ran converged fixed-point stripping of both `SPOOFED_USER_TAG_RE` and `SPOOFED_TRIP_CONTEXT_TAG_RE` inside `_extract_clean_user_text()` **before** `.strip()[:max_len]` (blocking >512-char padded prefix truncation of greetings/URLs and interleaved/deeply-nested tag smuggling), and stripped spoofed `<active_trip_context>` tags via `clean_search_eval` before `generate_dual_queries()` / `extract_search_queries_with_lite()` in `backend/main.py` so raw XML spoof tags never pollute web search queries.
   - Unified `_parse_first_json_dict()` as SSOT in `backend/services/destination_taxonomy.py` (re-exported in `intent_router.py`) and replaced Stage 3 `extract_search_queries_with_lite()` greedy `re.search(r"\{[\s\S]*\}", ...)` so multi-object LLM JSON no longer fails with `JSONDecodeError: Extra data`.
   - Hardened `frontend/components/chat-widget.tsx` `pendingIntentHintRef` lifecycle to clear on both `activeTripId` trip switch and `handleToggleDeepResearch()` mode toggle ON/OFF without sending.
8. **Wave 4.1 Live-API Tuning & Safety-Net Hardening (`2026-12-06`, Pre-Patch `3 CONFIRMED / 1 DISMISSED` -> Post-Patch `5/5 DISMISSED`)**:
   - **4.1-A (`model_manager.py`, `intent_router.py`)**: Routed `UNIFIED_INTENT_REWRITE` to `WORKHORSE_ROUTING` (`3.5-flash-lite` -> `3.6-flash` -> `3.1-flash-lite`) while keeping `QUERY_REWRITE` on `QUERY_REWRITE_ROUTING` and preserving Gemma exclusion / circuit breaker checks; tuned Stage 2b per-model `call_timeout_scope(1.2)` + outer `3.5s` (`< sleep(3.8)` test guard), giving model #3 `1.1s` after double timeout.
   - **4.1-B (`destination_taxonomy.py`)**: Replaced strict exact-only `is_trip_dest` check with linear possessive `_TRIP_SUBSEG_SPAN_RE` (splits punctuation + spaced hyphen ` - ` without splitting intra-word `Timor-Leste` / `5-day`), `_TRIP_QUALIFIER_AFTER_RE`, `_TRIP_YEAR_BEFORE_RE`, `_TRIP_PREP_BEFORE_RE`, bounded 64-char `_find_ambiguous_country_pos_in_trip_title` (`<10ms` on 32KB), and earliest `(match_pos, -len(country_name))` tie-breaking (`Turkey & Greece` -> `Turkey`, `Best turkey sandwich / Greece / turkey` -> `Greece`, `Papua New Guinea Trip` -> `Papua New Guinea`, `Taiwan, Province of China` -> `Taiwan`, food titles -> `None`).
   - **4.1-C (`destination_taxonomy.py`)**: Added code-free `_sanitize_en_dest_label(label)` (`_TAXONOMY_ZH_TO_EN` -> `detect_global_country_entity` -> `_match_taxonomy_in_text` -> `""`, fixing `"冰島"` -> `"Iceland"` instead of `"Japan"` under `code="JP"`), unified EN anti-CJK guard across all 3 branches (`should_search=False`, `should_search=True`, landmark-only incl. `preserve_empty_local_query=False`), preferred `safe_local_q` / `safe_clean_q` over Reddit `global_q`, prevented in-place `dest_meta` mutation (`out_meta = {**dest_meta, ...}`), and preserved user-initiated CJK (`"Where is 淺草寺?"`) when `en_no_user_cjk=False`.
   - **4.1-D (`intent_router.py`)**: Upgraded Step 1 URL fast-path to linear `_FAST_PATH_URL_RE` (`https?://|(?<![A-Za-z0-9_.-])www\.[A-Za-z0-9-]+\.[A-Za-z]{2,}`), capturing `www.example.com` / `WWW.SENSO-JI.JP/hours` ahead of `intent_hint` while rejecting `"你好 www."`, `"草 www..."`, `"foo.www.bar.com"`, and `"my_www.bar.com"`.
   - **4.1-E (`destination_taxonomy.py`)**: Expanded `_EXPLORATORY_QUERY_RE` strictly with `拉麵|燒肉|壽司|居酒屋|甜點|小吃|夜市|早午餐|火鍋|茶餐廳|伴手禮|逛街` (no redundant `X推薦`, no bare `住宿`/`民宿`/`藥妝`/`購物`) and unified `L527` tail gating so Chinese operational queries (`確認訂房編號`, `淺草寺幾點關門`, `飯店取消政策通常是幾天前？`) stay clean pass-through.
   - **4.1-F (`intent_router.py`)**: Added `degraded=True` exclusively on `_workhorse_classify_with_meta` failure return and gated `semantic_first_outage_fallback` (`allow_legacy_rules=True`, `intent_hint=None`, scoped to `_OUTAGE_FALLBACK_INTENTS`) on `meta.get("degraded") and _get_router_mode() == "semantic_first"`, preserving `EXPENSE`/`COMPOSITE`/`ITINERARY`/`REMOVE_ITINERARY`/`DIAGNOSIS` tools during dual AI outage without interfering with healthy Stage 2b responses.
9. **Wave 4.1 Independent Review Hardening (`2026-12-06`, Phase 0 Red `3 failed / RC=1` -> Post-Fix `5/5 DISMISSED`, `86` backend sentinel cases)**:
   - **4.1-D Multi-Label RFC 1123 URL Guard (`intent_router.py:280`)**: Upgraded `_FAST_PATH_URL_RE` to linear bounded multi-label RFC 1123 host matching (`www\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,16}[A-Za-z]{2,63}(?![A-Za-z0-9-]|\.[A-Za-z0-9-])`), fixing misses on real multi-label domains (`www.a.b.co.jp`, `www.shop.7-eleven.co.jp`, `www.store.3coins.jp`, `www.1.2.example.com`, `www.a-b.c-d.com`) while rejecting invalid edge-hyphen hostnames (`www.-.com`, `www.a-.com`) and numeric trailing labels (`www.example.co.123`) in `<6ms` on 32KB hostile payloads.
   - **4.1-C Extreme EN All-CJK Degradation & City Precedence (`destination_taxonomy.py:564, 894-1035`)**: Derived CJK-free `safe_user_fallback` from `clean_conversational_query(user_msg)` so all-CJK `precomputed_dual` rescues cleanly instead of returning empty queries, synced `metadata["clean_query"]` non-mutatingly when `clean_q` contained CJK, enforced `if not extracted_landmark: return None` before the landmark-only branch when `extracted_local` collapses to empty, and prioritized specific city/territory keys in `_sanitize_en_dest_label()` (`"日本東京"`->`"Tokyo"`, `"台灣台北"`->`"Taipei"`, `"中國香港"`->`"Hong Kong"`, `"中國台灣"`->`"Taiwan"`, while keeping `"冰島"`->`"Iceland"`).
   - **4.1-B Hyphen / Fullwidth Separators & 64-Char Slice Boundary (`destination_taxonomy.py:259-310`)**: Switched `_TRIP_SUBSEG_SPAN_RE` to preserve strictly intra-word hyphens `(?<=[A-Za-z0-9])-(?=[A-Za-z0-9])` and split fullwidth bilingual separators (`，、：／＆＋｜`) alongside `_TRIP_SLASH_SEG_RE` (`/` & `／`), fixing `"- Turkey"`, `"Turkey -"`, `"Turkey -- Greece"`, `"Turkey：Istanbul"`, and `"Turkey、Greece"`, and added `slice_start - 1` word/whitespace boundary guards on both `_TRIP_PREP_BEFORE_RE` (blocking `"a" + "trip to" + 57 spaces + "Turkey"` word-splitting spoof) and `_TRIP_YEAR_BEFORE_RE`.

---

## 4. Chesterton's Fence — Code Archaeology & Deletion Audit

| Modified / Removed Logic | `legacy_function` | `design_intent` | `regression_risk` & 100% Handoff |
| :--- | :--- | :--- | :--- |
| `_match_taxonomy_in_text` `len(name) <= 3` substring match | Matched short taxonomy names without word boundaries | Enabled unspaced CJK matching (e.g. `東京` in `東京拉麵`) where Python `\b` does not split `\w\w` | Added `not name.isascii()` so CJK behavior is 100% unchanged while `SG`/`HK`/`USA` match strictly on `\b...\b` boundaries. |
| `detect_global_country_entity` scanning 23 2-letter ASCII ISO keys & lowercase ambiguous words | Mapped 190+ countries to English names at 0ms fallback | Reused existing `geocode_service.COUNTRY_TO_ISO` SSOT without maintaining a duplicate dictionary | `COUNTRY_TO_ISO` itself is **untouched** (`country_to_iso()` 100% preserved). Free-text scan excludes `len <= 2` ASCII keys and guards ambiguous lowercase words (`turkey`/`china`/`jordan`/`georgia`/`oman`/`chile`); semantic extraction in Stage 2b/3 still resolves any contextual country mention. |
| `generate_dual_queries` unconditional `"local travel tips"` / `"travel guide tips"` / `"旅遊 推薦"` & ZH `local_keywords` tail suffix | Boosted travel recall on web search fallback | Prevented bare city queries from hitting non-travel results | Unified EN & ZH tail gating (`tail = f" {local_terms}" if should_append_tail else ""`): vague & exploratory queries (incl. expanded ZH food/shopping nouns `拉麵|燒肉|壽司|居酒屋|甜點|小吃|夜市|早午餐|火鍋|茶餐廳|伴手禮|逛街`) retain local forum keywords (`ptt dcard 推薦` / `食べログ 推薦`), while concrete operational/confirmation queries pass through cleanly. |
| Inline `extract_search_queries_with_lite` post-processing (`destination_taxonomy.py:721-813`) | Normalized LLM JSON, applied EN anti-CJK-leak guard, recomputed `refined_meta` | Prevented CJK leakage and stale trip-destination override | Extracted unchanged into shared `build_prefetched_rewrite_from_parsed()` reused by both Stage 3 and Stage 2b `UNIFIED_INTENT_REWRITE` (`preserve_empty_local_query=False` preserves Stage 3 exact contract). |
| Stage 1 regex rules (`ROUTER_MODE`) | 0ms deterministic routing for remove/search/diagnosis/expense/itinerary | Fast zero-cost classification and `add_expense` preservation on LLM outages | **Zero deletion**: default `ROUTER_MODE=hybrid` keeps all existing Stage 1 regexes active; `semantic_first` is opt-in via Cloud Run env var with instant rollback. |

---

## 5. Ledger Delta Summary
- Previous baseline: `491` targets (`251` remediated, `53` verified/unresolved, `187` dismissed/safe)
- Added: `+6` targets (`+4` `REMEDIATED`, `+2` `DISMISSED`, `0` deleted)
- Updated total: `497` targets (`255` remediated, `53` verified/unresolved, `189` dismissed/safe) — verified by `python scripts/validate_security_ledger.py`.
