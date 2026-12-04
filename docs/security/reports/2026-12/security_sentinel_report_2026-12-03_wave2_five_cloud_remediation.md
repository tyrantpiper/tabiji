# 🛡️ Security Sentinel Adversarial Audit & Safety-Net Report — Wave 2 Five-Cloud Remediation (Tracks A–D)

> **Audit Date**: `2026-12-03`  
> **Pipeline**: Security Sentinel 6-Phase Pipeline (Phase 0 Isolated Git Worktree Spiking ✕ Phase 2–3 `runner.py --mode duel`/`--mode fast` ✕ Phase 4 Mantis Block G Red→Green & Post-Patch Adversarial Hardening ✕ Phase 5 Harness² Ledger Conservation)  
> **Baseline Commit**: `79ad4d3`  
> **Candidate Diff**: [patch_candidate_wave2_2026-12-03.diff](file:///d:/Project/tabiji/travel-pwa/docs/security/history/patches/patch_candidate_wave2_2026-12-03.diff)

---

## 1. Executive Summary

| 維度 | 數量 / 結果 |
|---|---|
| 審計範圍 | Track A (`20261203` Migration / `notify-countdown` / `notify-event`) · Track B (`intent_router.py` / `model_manager.py` / `destination_taxonomy.py` / `main.py` Landmark Structured Output & `/api/ai/test-key`) · Track C (`app-client-layer.tsx` / `auth-session.ts` / `app-shell.tsx` / `useMapillaryAutoFill.ts` / 4 Views / `ai.py` / `model_manager.py`) · Track D (`sample_trip.py` / `main.py` `/health/deep` / `search-proxy/worker.js` / `robots.ts` / `sitemap.ts` / `apple-touch-icon.png` / `cross-spawn 7.1.2`) |
| 納管目標總數 (New Targets) | **7**（全數完成修補並通過 Mantis Block G 雙面驗證 → `REMEDIATED`；台帳總數 `482 -> 489`） |
| Phase 0 隔離沙盒 Red→Green | Backend Benign **2/2 PASS (`RC=0`)** · Exploit Red **12/12 FAIL (`RC=1`)**（實體重現「台北最熱門」pre-SSE 誤觸發）→ Post-Patch **14/14 PASS (`RC=0`)**；Frontend Red **14/15 FAIL (`RC=1`)** → Post-Patch **16/16 PASS (`RC=0`)** |
| 獨立物理沙盒 `agy.exe` 審查 (`runner.py`) | Pre-Patch `--mode duel` (`5/5` 守恆執行、`RC=0`) + `--mode fast` (`backend/main.py:test_key` `CONFIRMED` 並提供 `sample_trip.py` `copy.deepcopy` 建議)；Post-Patch `--mode fast` 累計 3 輪紅藍強化：初輪於 `auth-session.ts` 揪出登出 `activeTokenNow === null` 與 forced-vs-normal 競態並修補獲 `DISMISSED`；二輪於 `destination_taxonomy.py` `_sanitize_extracted_landmark` 攔截 `\n`/`\r` 壓平與內嵌引號逸出；三輪再揪出「引號內空白繞過 (`" www.evil.com"` / `" null "` / `" a "`)」與「中段嵌入式 URL/協定 (`Tokyo www.evil.com` / `東京javascript:alert(1)`)」並完成結構封堵，最終全 7 項目標達成 **7/7 結構化 `DISMISSED`（0 `CONFIRMED`、0 `INCONCLUSIVE`）** |
| 沙盒 + 主工作區全量回歸門禁 + Chrome DevTools 實機驗證 | Backend `pytest -q`: **1,029 passed, 5 skipped** · Frontend `vitest`: **142 files / 1,305 passed, 4 skipped**（含真實掛載 `AppClientLayer` 與 `InfoView` 元件整合測試）· `tsc --noEmit`: **0 errors** · `eslint`: **0 errors** · `next build --webpack`: **PASS**（`Cache Components enabled`，`○ /robots.txt`、`○ /sitemap.xml`）· `node --check worker.js`: **PASS** · `validate_security_ledger.py`: **PASS (`489 == 53 + 249 + 187`)** · Chrome DevTools 本機正式版建置實測：`/api/chat/stream` 暖 TTFB **`41.4ms`**、`/api/ai/test-key` 無效金鑰 **`401` (`414.2ms`)**、`hiddenCredCalls=0`、`firstVisibleCredCalls=1`、`secondVisibleCredCalls=1`、`afterWipeSelfHealCredCalls=2`（`restoredRecKeyIsModern=true`）、`legacyFirstCredCalls=1` / `legacySecondCredCalls=1`、`scopedItineraryLog=3 paths`、`targetedInfoWhileHiddenLog=[]` → `afterFocusInfoFlushLog=2 paths`、`sessionRestoredLog=[]`、隱藏 `ToolsView`/`ProfileView` 切回前景皆嚴格單次補刷 |

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Pre-Patch Proof | Post-Patch Verdict |
|---|---|---|---|---|
| `supabase/migrations/20261203_pg_net_timeout_and_push_resilience.sql:pg_net_20s_timeout_and_edge_push_batch_resilience` | `authenticated_to_internal` | `pg_net_5s_cold_start_timeout`, `push_endpoint_uri_http_414`, `serial_push_timeout_starvation`, `non_404_410_accidental_sub_deletion` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` |
| `backend/main.py:wave2_post_sse_structured_landmark_enrichment_and_regex_removal` | `browser_to_edge` | `pre_sse_regex_false_positive_ttfb_blocking`, `invalid_timeout_kwarg_typeerror`, `citation_pruner_poi_source_loss`, `query_rewrite_landmark_branch_drop` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `backend/main.py:wave2_test_key_dual_model_4_5s_budget_and_fast_fail` | `browser_to_edge` | `single_model_5xx_outage`, `proxy_10s_timeout_budget_overflow`, `auth_401_quota_429_retry_amplification`, `raw_exception_exposure` | `CONFIRMED` (`runner.py --mode fast` + `RED_CONFIRMED`) | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `frontend/lib/auth-session.ts:wave2_visibility_guard_token_bound_200_cooldown_and_cas_epoch` | `public_to_authenticated` | `hidden_tab_credential_sync_storm`, `stale_response_post_logout_resurrection`, `forced_vs_normal_rotation_race`, `non_200_cooldown_lockout` | `RED_CONFIRMED (RC=1)` + Post-Patch Adversarial Catch | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `frontend/components/views/app-shell.tsx:wave2_scoped_refresh_and_hidden_tab_dirty_flag` | `browser_to_edge` | `global_refresh_fanout_amplification`, `session_restored_duplicate_swr_storm`, `hidden_tab_sleep_healing_loss` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` |
| `backend/routers/ai.py:wave2_generate_trip_stream_disconnect_shield_and_api_error_log` | `browser_to_edge` | `orphan_generation_task_on_disconnect`, `unshielded_anyio_finally_cancellation`, `silent_stream_model_downgrade` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |
| `backend/routers/sample_trip.py:wave2_five_cloud_hygiene_deepcopy_health_3_5s_seo_cross_spawn` | `authenticated_to_internal` | `shared_template_mutation_unique_23505`, `deep_health_timeout_drift`, `empty_search_observability_blindspot`, `ppr_cache_components_dynamic_date_crash`, `dependabot_123_cross_spawn` | `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `DISMISSED`) |

---

## 3. Adversarial Hardening Catches During Sentinel Verification

1. **`frontend/lib/auth-session.ts` (`fetchLatestRecoveryKey` CAS/Epoch、防 `user_uuid` 外洩與舊帳號 `null` 冷卻)**:
   - Initial post-patch `runner.py --mode fast` flagged logout resurrection (`activeTokenNow === null`) and forced-vs-normal race. Adversarial review further uncovered:
     - Cooldown fallback `localStorage.getItem("user_recovery_key") || localStorage.getItem(RECOVERY_KEY)` leaked raw internal `user_uuid` (`RECOVERY_KEY`) and blocked vault self-healing if `user_recovery_key` was wiped externally.
     - Legacy accounts receiving HTTP 200 `{ recovery_key: null }` skipped cooldown timestamp writes and kept hammering `/api/auth/credential` on every `visibilitychange`.
   - **Hardening**: Strict `if (activeTokenNow !== token || syncId !== vaultSyncAttemptCounter) return null;`, track `lastVaultSyncHadKey = Boolean(data?.recovery_key)` on every CAS-verified HTTP 200 (covering legacy `null` 5-min cooldown), read strictly `localStorage.getItem("user_recovery_key")` on cooldown hit (falling through to self-heal if wiped, never returning raw `user_uuid`), and preserve 401 CAS cleanup without locking cooldown. Verified by Vitest + Chrome DevTools E2E + independent `runner.py --mode fast` → **`DISMISSED`**.
2. **`backend/routers/sample_trip.py` (`copy.deepcopy` Upgrade)**:
   - Pre-patch `runner.py --mode fast` recommended `copy.deepcopy(SAMPLE_TRIP_META)` over shallow copy `{**SAMPLE_TRIP_META}` so nested `content.daily_locations` is also strictly isolated from future mutation. Adopted and post-patch verified → **`DISMISSED`**.
3. **`backend/main.py` (`_fetch_landmark_enrichment` Empty-Content + Sink-Level Sanitizer Guard & `/api/ai/test-key` 404/Config Failover & Log Redaction)**:
   - Long unindexed landmark names (>20 chars) with empty `cultural_desc`/`travel_tips`/`official_url` could still pass `len(formatted_info) > 20`; gated on `has_reference_content` and added sink-level `_sanitize_extracted_landmark()` inside `_fetch_landmark_enrichment` plus primary-503 fallback retention test.
   - `/api/ai/test-key` extended backup failover to cover deprecated/missing primary model (`404`) and persistent post-downgrade `config_unsupported` (`400`), redacted `api_key` and flattened newlines (`[:240]`) in server-side `logger.warning`, while preserving 1-call fast-fail on `401`/`429`. Verified via `runner.py --mode fast` → **`DISMISSED`**.
4. **`backend/services/destination_taxonomy.py` (`_sanitize_extracted_landmark` Full Unicode Line-Break, Wrapper-Space & Embedded-Scheme Guard)**:
   - Post-patch Sentinel caught multi-line flattening (`\n`/`\r`/`\x0b`/`\x0c`/`\x1c`-`\x1e`/`\x85`/`\x00`), interior quote/bracket breakouts (`"` / `` ` `` / `「」『』【】《》[]{}< >＜＞`), wrapper-quoted whitespace bypasses (`" www.evil.com"`, `" null "`, `" a "`), and embedded URL/scheme bypasses (`Tokyo www.evil.com`, `東京javascript:alert(1)`).
   - **Hardening**: Reject all Unicode line breaks & NUL via `re.search(r"[\x00\n\r\x0b\x0c\x1c-\x1e\x85\u2028\u2029]", raw)` BEFORE control stripping, strip ASCII spaces jointly with outer wrapper quotes/brackets (`cleaned.strip(" \"'`「」『』【】()（）[]《》")`), and block embedded schemes via `re.search(r"(?<![a-z0-9_])(?:www\.|(?:javascript|data|vbscript|file):)", lowered)` while preserving benign landmarks (`"St. Peter's Basilica"`, `"Senso-ji Temple"`, `"Mt. Fuji"`, `"teamLab Borderless: Tokyo"`, `"Big Data Center"`). Re-verified via pytest + independent `runner.py --mode fast` → **`DISMISSED`**.
5. **`supabase/functions/notify-countdown/index.ts` & `notify-event/index.ts` (Socket Timeout `statusCode: null/0` Guard, Non-Finite Option Clamping & Batch Telemetry)**:
   - Added `isPushTimeoutError()`, restricted `hasHttpStatus` strictly to finite numbers `>= 100` (preventing `Number(null) === 0` / `statusCode: 0` from misclassifying `ETIMEDOUT`/`Socket timeout` as `failed`), clamped non-finite numeric options (`concurrency`/`deleteChunkSize` in `[1, 50]` preventing `NaN` zero-worker starvation), normalized `trip.start_date` via `.slice(0, 10)`, and added single-line `push_batch` summary telemetry warnings. Re-verified via Vitest + independent `runner.py --mode fast` → **`DISMISSED`**.
6. **`frontend/components/views/{itinerary,info,tools,profile}-view.tsx` (Targeted `refresh-active-view` Hidden-Tab Guard)**:
   - Fixed `if (!target && !isActive)` → `if (!isActive)` after `target` filtering so targeted `refresh-active-view` (e.g. `useMapillaryAutoFill` finishing after user switched tabs) queues `pendingRefreshRef.current = true` with zero hidden background fetch and flushes once upon returning to foreground. Verified by mounted `InfoView` Vitest + Chrome DevTools real-browser E2E (`targetedInfoWhileHiddenLog=[]`, `targetedProfileWhileHiddenLog=[]`).

---

## 4. Code Archaeology Matrix (Chesterton's Fence Gate B)

| 變更 / 刪除項目 | Legacy Function (原職責) | Design Intent (設計初衷) | Regression Risk & Replacement Parity (刪除風險與 100% 承接) |
|---|---|---|---|
| **刪除** `backend/main.py:2712-2785`（74 行 v3.7 pre-SSE 地標 Regex 與同步 `enrich_poi_complete`） | 於 `/api/chat/stream` 進入 SSE 前以中文單字尾詞（如「門」「城」）與英文名詞正則抓取單一地標 Wikipedia/Wikivoyage 摘要與來源 | v3.7 時期尚未導入 `gemini-decision-1` 與 `QUERY_REWRITE` Structured Output，為避免模型對具體古蹟憑空杜撰歷史細節所設的快速前處理 | **100% 承接且根除 4.173s TTFB 阻塞**：改由 `gemini-decision-1` `is_specific_landmark_inquiry` (`>=0.65`) + `QUERY_REWRITE` Structured Output `landmark_name`（搭純結構防呆 `_sanitize_extracted_landmark`，零詞彙黑名單）承接，移至 `event: start` 後以 `asyncio.wait_for(enrich_poi_complete(...), 2.2)` 與主搜尋平行執行，於 `L2109` (`prefetched_contents`) 前注入相同雙語參考模板，並於 `L2455` (`prune_and_align_citations`) 後以標準化 `uri` 去重合併 `poi_injected_sources`。既有用例 `test_bilingual_e2e_remediation_sentinel.py:561` 升級為真實串流端對端測試。 |
| `notify-countdown/index.ts` & `notify-event/index.ts`（序列推播 + `endpoint` 單刪 → 12 路併發 + 3s 硬逾時 + 14s 預算 + 主鍵 `id` `CHUNK=20` 刪 `404/410`） | 依序寄送 Web Push 並在遇到 `410` 時以 `.eq('endpoint', sub.endpoint)` 清理 | 早期訂閱量少（每用戶 1–2 筆）時簡單可靠 | **零退化＋防 12/25 爆雷**：單次 `.in('start_date', targetDates)` 查詢、`notify-countdown` 先送 Realtime Broadcast 再送 Push、懶載入外提 `npm:web-push@3`、以主鍵 `id` 分批 20 筆清理 `404/410`（杜絕 48 筆 9.1KB `endpoint` HTTP 414 且嚴保 `500/429/timeout` 不誤刪）、`finally` 保證 deadline 截斷仍完成清理。 |
| `frontend/lib/auth-session.ts` & `app-client-layer.tsx`（15s 無條件同步 → `visibilityState === 'visible'` + token-bound 5 分鐘 200-only 冷卻 + CAS/Epoch + `{ force: true }`） | 每次 `visibilitychange`/`online` 超過 15s 即向 `/api/auth/credential` 同步最新引繼碼 | 防止 PWA 休眠喚醒或跨裝置輪替後引繼碼脫節 | **100% 保留跨裝置 0ms 同步與 `TC-16` 401 自癒**：`CREDENTIAL_ROTATED` 廣播改傳 `{ force: true }` 0ms 穿透冷卻；鎖屏 (`hidden`) 零呼叫；僅於 HTTP 200 帶 `recovery_key` 且通過 CAS + Epoch 核對後寫入 5 分鐘冷卻；所有 4 支身分切換函式與孤兒清除同步歸零並遞增 Epoch。 |
| `app-shell.tsx` / `useMapillaryAutoFill.ts` / 4 大 View（全域無差別刷新 → 定向 `target` + `isActive` + 略過 `session-restored` + 隱藏分頁 dirty-flag） | `refresh-active-view` 與 `tabidachi-trigger-refresh` 喚醒全部已預熱分頁重新抓資料 | 單點觸發即可讓各分頁同步最新資料並支援手機休眠恢復 | **消除 10× 刷新風暴且保留休眠自癒**：`isActive = true` 預設相容既有單測；`refresh-active-view` 依 `detail.target` 僅刷目標分頁；4 大 View 略過已由 `SessionReauthModal` `globalMutate` 完成之 `session-restored`；隱藏分頁收到 `notification-bell` 僅標記 `pendingRefreshRef`（換行程歸零），切回前景補刷一次。 |
| `backend/main.py` `/api/ai/test-key`（單模型 10s → 雙模型 `[DAILY_ROUTING[0], gemini-3.1-flash-lite]` 各 4.5s） | 單鎖 `gemini-3.1-flash-lite` 做 1-token 金鑰連線測試 | 早期避免消耗主力模型額度 | **零 5xx 單點故障＋嚴守 Vercel 10s 上限**：每模型單調預算 4.5s（含 400 降級重試共用剩餘時間，最壞 9.0s < 10s），僅於暫態 5xx/timeout 切備援，401/429/確切 400 秒回不重試，並保留所有靜態脫敏訊息契約。 |
| `backend/routers/sample_trip.py`（直接寫入 `SAMPLE_TRIP_META` → `copy.deepcopy` + `generate_public_id()`） | 直接將 `SAMPLE_TRIP_META` (`public_id=None`) 寫入 `itineraries` | 早期範例行程不需公開分享 ID | **防 `23505` 並隔離嵌套突變**：保留模組常數 `SAMPLE_TRIP_META["public_id"] = None` 不變，每次寫入以 `copy.deepcopy` 產生全新 `pub_xxxxxxxx`。 |

---

## 5. In-Memory PoC & Verification References

- Backend Mantis Block G Suite: [test_wave2_landmark_and_test_key_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave2_landmark_and_test_key_sentinel.py) & [test_bilingual_e2e_remediation_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_bilingual_e2e_remediation_sentinel.py)
- Edge Push Batch Suite: [wave2-push-batch-resilience.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-push-batch-resilience.test.ts) & [supabase-edge-functions-secret-keys.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/supabase-edge-functions-secret-keys.test.ts)
- Frontend Auth / Scoped Refresh / SEO / Lockfile Suite: [wave2-auth-and-refresh-storm-sentinel.test.ts](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-auth-and-refresh-storm-sentinel.test.ts) & [wave2-scoped-view-refresh-integration.test.tsx](file:///d:/Project/tabiji/travel-pwa/frontend/__tests__/wave2-scoped-view-refresh-integration.test.tsx)
- Sentinel Findings Logs: `docs/security/history/findings/findings_wave2_duel_2026-12-03.json`, `findings_wave2_be_pre_fast_2026-12-03.json`, `findings_wave2_edge_fe_pre_2026-12-03.json`, `findings_wave2_post_fast_2026-12-03.json`, `findings_wave2_auth_session_check_2026-12-03.json`, `findings_wave2_retry2_2026-12-03.json` (3/3 `DISMISSED`)
- Deterministic Ledger Validator: `python scripts/validate_security_ledger.py`
