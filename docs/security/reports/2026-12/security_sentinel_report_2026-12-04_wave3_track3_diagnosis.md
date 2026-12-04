# 🛡️ Security Sentinel Adversarial Audit & Safety-Net Report — Wave 3 Track 3 (`DIAGNOSIS` 誤劫持修復)

> **Audit Date**: `2026-12-04`  
> **Pipeline**: Security Sentinel 6-Phase Pipeline (Phase 0 Isolated Git Worktree Spiking ✕ Phase 2–3 `runner.py --mode duel`/`--mode fast` ✕ Phase 4 Mantis Block G Red→Green & Post-Patch Adversarial Hardening ✕ Phase 5 Harness² Ledger Conservation)  
> **Baseline Commit**: `58d5f8e`  
> **Strict Scope**: Track 3 ONLY (`backend/services/model_manager.py`, `backend/main.py`, `backend/tests/test_wave3_track3_diagnosis_sentinel.py`, Sentinel 交付物)  
> **Candidate Diff**: [patch_candidate_wave3_track3_2026-12-04.diff](file:///d:/Project/tabiji/travel-pwa/docs/security/history/patches/patch_candidate_wave3_track3_2026-12-04.diff) (`8,096 bytes`，已與 `git diff` 逐位元組比對一致)

---

## 1. Executive Summary

| 維度 | 數量 / 結果 |
|---|---|
| 審計範圍 | Track 3 單一切片：`backend/services/model_manager.py` (`L780-865` 診斷意圖關鍵字、醫療/產品負向過濾與有界語境守衛) 與 `backend/main.py` (`L74`, `L2950-2975` `/api/chat/stream` 診斷系統提示詞單一真相來源)。零前端改動、零資料庫 Migration、零非選定軌道越界。 |
| 納管目標總數 (New Targets) | **2**（Pre-Patch `2/2 CONFIRMED` → 修補、二次對抗硬化並通過 Mantis Block G 雙面驗證與多輪 Post-Patch 獨立對抗審查 `2/2 + 4/4 DISMISSED` → `REMEDIATED`；台帳總數 `489 -> 491`） |
| Phase 0 隔離沙盒 Red→Green | 隔離 Git Worktree (`.worktrees/wave3-track3-review-sandbox` @ `58d5f8e`)：Pre-Patch Mantis Block G Benign **37/37 PASS (`RC=0`)** · Exploit Red **138 FAIL (`RC=1`)**（實體重現「淺草寺怎麼樣？」誤劫持與 Stage 2 E2E 失靈、英語寬鬆詞 `review`/`spacing`/`any recommendations`、航班/訂房 `Check my flight itinerary`、名詞 `review for an itinerary app`、醫療 `診斷書`/`medical checkup`、`Day 2 排得怎麼樣？` 與 `How does my Day 2 itinerary look?` 跌入 `ITINERARY`、`main.py:2962` 跨意圖提示詞污染與 `None` `AttributeError`）→ Post-Patch 沙盒綠燈 **325/325 PASS (`RC=0`)**、12 組 50K ReDoS 壓測 **`0.614ms`**；驗證完畢立即拆除 worktree（`git worktree list` 零殘留） |
| 獨立物理沙盒 `agy.exe` 審查 (`runner.py`) | Pre-Patch `--mode duel`（`2/2` 守恆執行、`RC=0`，受限於 `runner.py:248` 45s 上限與 `agy.exe --sandbox` attacker 非 JSON 輸出回報 `INCONCLUSIVE`，故輔以 `--mode fast` 完成實體對抗驗證）+ Pre-Patch `--mode fast`：**`2/2 CONFIRMED`**（0 `DISMISSED`、0 `INCONCLUSIVE`）；Post-Patch `--mode fast` 雙組最終驗證（原候選組 `findings_wave3_track3_post_fast_v3_2026-12-04.json` **`2/2 DISMISSED`** + 專項對抗組 `findings_wave3_track3_post_adv_v3_2026-12-04.json` **`4/4 DISMISSED`**）：全數 **`0 CONFIRMED / 0 INCONCLUSIVE`** |
| 主工作區全量回歸門禁 | Backend `python -m pytest -q`：**1,300 passed, 5 skipped** (`RC=0`，含 `test_wave3_track3_diagnosis_sentinel.py` 271 筆哨兵與 Stage 2 E2E 測試全過)；`python scripts/validate_security_ledger.py`：**PASS (`491 == 53 + 251 + 187`)** |

---

## 2. Attack Surface Coverage Matrix

| Target ID | Trust Boundary | Vectors Checked | Pre-Patch Proof | Post-Patch Verdict |
|---|---|---|---|---|
| `backend/services/model_manager.py:wave3_track3_diagnosis_keyword_false_positive_and_input_bounds` | `public_to_authenticated` | `intent_classification_hijack_and_unbounded_input`, `en_substring_boundary_misfire`, `null_non_string_attribute_error`, `polynomial_regex_redos`, `transport_booking_and_medical_false_positive` | `CONFIRMED` (`runner.py --mode fast`) + `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `2/2 + 4/4 DISMISSED`) |
| `backend/main.py:wave3_track3_chat_stream_diagnosis_prompt_bypass` | `browser_to_edge` | `cross_intent_system_prompt_pollution`, `fast_path_priority_bypass`, `dead_import_drift`, `stage2_diagnosis_e2e_handoff` | `CONFIRMED` (`runner.py --mode fast`) + `RED_CONFIRMED (RC=1)` | `REMEDIATED` (`runner.py --mode fast`: `2/2 + 4/4 DISMISSED`) |

---

## 3. Confirmed Vulnerabilities & Adversarial Hardening Catches

1. **`backend/services/model_manager.py` (`detect_diagnosis_intent` 寬鬆詞劫持、空值崩潰、ReDoS 靜態防呆與二次對抗審查攔截)**:
   - **Pre-Patch Confirmed**: 裸詞 `"怎麼樣"`, `"好不好"`, `"幫我看"`, `"評估"`, `"有什麼建議"`, `"review"`, `"suggestions"`, `"any recommendations"` 與缺乏 `\b` 詞邊界的英文子字串比對，導致線上真實查詢「淺草寺怎麼樣？」於 0ms `fast_path` 遭劫持為 `DIAGNOSIS`（跳過 `gemini-decision-1` `is_specific_landmark_inquiry` 與三源維基豐富化），且 `preview`/`spacing`/`一蘭拉麵好不好吃？`/`Write a review of Senso-ji` 全數誤觸，傳入 `None` 或非字串直接拋出 `AttributeError`，同時漏接 `"Check my itinerary"` 與 `"Check my Tokyo itinerary"`。
   - **Adversarial Hardening Beyond Base Plan (兩輪對抗審查補強)**:
     - **消除 CodeQL 多項式 ReDoS 與型別前置守衛**：4 組編譯正則全數採固定小上界（`{0,4}` / `{1,4}` / `{1,3}` / `{1,2}` / `{0,6}` / `{1,20}`，零 `*`、零 `+`），入口採 `if not isinstance(message, str) or not message: return False`（先檢查 `isinstance` 再求布林，亦防禦異常 `__bool__` 物件）搭配 `message[:500].strip().lower()`（12 組 50K 壓測合計 `0.614ms`）。
     - **阻斷交通/訂房行程與英文名詞 `review` 誤劫持**：`_EN_SCOPED_ITINERARY` 於修飾詞槽明確拒殺 `flights?|airlines?|trains?|bus(?:es)?|rail|ferry|hotels?|bookings?|tickets?|reservations?|confirmations?|boarding`（防 `"Check my flight/train/hotel/booking itinerary"`、`"Check my Tokyo flight itinerary"` 遭劫持），且 `review|evaluate` 接 `itinerary` 時強制要求所有格／指示詞 `(?:my|our|this)` 並對 `itinerary` 後續接 `app|website|site|tool|planner|template|blog|guide|tour|builder|generator|software|prices?|cost` 加負向前瞻（防 `"Write a review for an itinerary app"`、`"Read a review of this itinerary website"`）；同時支援 `&` 多城市（`"Check my Kyoto & Osaka itinerary"`, `"Review my 3-day Kyoto & Osaka itinerary"`）與完整動詞所有格對稱（`evaluate this/our trip`, `rate this/our itinerary`, `rate this trip`）。
     - **阻斷醫療問診與中文非診斷動詞誤劫持**：將裸詞 `"診斷"` 移入 `_DIAGNOSIS_SCOPED_RE` 改以 `(?<!醫療|醫院|醫生|醫師|診所|門診)診斷(?!書|證明|費|結果|報告)`（放行 `"行程診斷"`/`"幫我診斷一下"`，拒殺 `"請問東京哪裡可以開英文診斷書？"`/`"醫院診斷證明怎麼申請？"`）；英文 `diagnosis`/`checkup` 透過 `_DIAGNOSIS_EN_MEDICAL_CONTEXT_RE` 排除醫療語境（拒殺 `"I need a medical/health checkup in Tokyo"`，同時保護 `"Do an itinerary health checkup"`）；`_ZH_HAOBUHAO` 擴充排除 `走開拍訂搶停搭坐住睡約`（拒殺 `"這條登山路線好不好走？"`/`"這個行程好不好訂？"`）；`_ZH_NON_DIAG_TAIL` 與防回溯精確分支阻斷 `"幫我看一下富士山行程幾點集合"`、`"幫我看一下第 2 天行程幾點集合"`、`"這個行程幫我看一下幾點集合"`、`"這條公車路線幫我看一下怎麼去"`。
     - **補齊自然中英文按日診斷與小數點邊界**：Branch 3 補入 `(?:[ \t]{0,4}(?:排得|安排得))?` 與中文數字 `第[一二三四五六七八九十]{1,2}天`（救回 `"Day 2 排得怎麼樣？"`、`"第 2 天安排得好不好？"`、`"第二天這樣怎麼樣？"`、`"Day 2 的行程幫我看一下哪裡要改"` 免跌入 `ITINERARY`）；Branch 7 修正 `look|looking [so far]` 獨立於 `(?:itinerary|schedule|plan)?` 之後並涵蓋 `"How does my itinerary/route look?"`（救回 `"How does my Day 2 itinerary/schedule/plan look?"`、`"How does Day 2 look so far?"`）；`_EN_SENTENCE_END` 採 `(?:[ \t]{0,4}(?:[?!]|\.(?!\d))|$)`（容許 `"Can you review Day 1? Thanks!"` / emoji，並阻斷 `"Check my Day 2.5 budget"` / `"Review Day 1.5 restaurant"`）。
2. **`backend/main.py` (`L74` & `L2958-2964` `/api/chat/stream` 跨意圖提示詞污染與 Stage 2 E2E 驗證)**:
   - **Pre-Patch Confirmed**: `if (fast_intent == "DIAGNOSIS" or detect_diagnosis_intent(body.message))` 在 `fast_intent` 為高優先權 `REMOVE_ITINERARY`、`SEARCH`（含網址與強搜尋詞）時仍評估右側 `detect_diagnosis_intent(body.message)`，將 `[診斷模式啟用]` / `[Diagnosis Mode Active]` 注入非診斷對話系統提示詞。
   - **Remediation & E2E Proof**: 改為單一真相來源 `if fast_intent == "DIAGNOSIS" else None`，刪除 `L74` 未使用匯入 `detect_diagnosis_intent`，並以記憶體內完整 `stream_chat_generator` E2E 測試實證：(a) `"淺草寺怎麼樣？"` 實際進入 Stage 2 `gemini-decision-1` 並觸發維基百科豐富化且零 `[診斷模式啟用]` 洩漏；(b) 省略主詞之 `"明天會不會繞路？"` / `"Is tomorrow too tight?"` 於 Stage 2 回傳 `DIAGNOSIS` 時由 `main.py:1747` 動態補掛且僅出現一次；(c) Fast-path `DIAGNOSIS` 請求跳過 Stage 2 且不重複注入。

---

## 4. Candidate Fixes & Exact Block Replacements

### Target 1: `backend/services/model_manager.py` (`L782-L864`)
- **Exact Unified Diff**: 見 [patch_candidate_wave3_track3_2026-12-04.diff](file:///d:/Project/tabiji/travel-pwa/docs/security/history/patches/patch_candidate_wave3_track3_2026-12-04.diff#L23-L127)。
- **Block Replacement**:
  - `target_file`: `backend/services/model_manager.py`
  - `target_content`: 原 `L782-L799`（扁平 `DIAGNOSIS_KEYWORDS` 與未防護 `detect_diagnosis_intent`）。
  - `replacement_content`: 拆分 `_DIAGNOSIS_KEYWORDS_ZH` / `_DIAGNOSIS_KEYWORDS_EN`、保留 `DIAGNOSIS_KEYWORDS = _DIAGNOSIS_KEYWORDS_ZH + _DIAGNOSIS_KEYWORDS_EN` 匯出相容、加入 `\b...\b` + 產品名詞負向前瞻之 `_DIAGNOSIS_EN_BOUNDARY_RE`、醫療語境排除之 `_DIAGNOSIS_EN_GENERIC_CHECKUP_RE` / `_DIAGNOSIS_EN_MEDICAL_CONTEXT_RE`、零無界量詞之 `_DIAGNOSIS_SCOPED_RE`，與具備 `isinstance` 前置空值守衛＋`[:500].strip().lower()` 之 `detect_diagnosis_intent`。

### Target 2: `backend/main.py` (`L74` & `L2958-L2964`)
- **Exact Unified Diff**: 見 [patch_candidate_wave3_track3_2026-12-04.diff](file:///d:/Project/tabiji/travel-pwa/docs/security/history/patches/patch_candidate_wave3_track3_2026-12-04.diff#L1-L22)。
- **Block Replacement**:
  - `target_file`: `backend/main.py`
  - `target_content` (Edit 1): `    detect_diagnosis_intent, sanitize_config_for_model,` → `    sanitize_config_for_model,`
  - `target_content` (Edit 2): `        if (fast_intent == "DIAGNOSIS" or detect_diagnosis_intent(body.message))` → `        if fast_intent == "DIAGNOSIS"`

---

## 5. Code Archaeology Matrix (Chesterton's Fence Gate B)

| 變更 / 刪除項目 | Legacy Function (原職責) | Design Intent (設計初衷) | Regression Risk & Replacement Parity (刪除風險與 100% 承接) |
|---|---|---|---|
| **移除寬鬆中文裸詞與無條件 `"診斷"`**（`model_manager.py:783-787`：`"怎麼樣"`, `"好不好"`, `"幫我看"`, `"評估"`, `"有什麼建議"`, 裸 `"診斷"`） | 於 0ms 快路徑偵測口語化中文行程診斷問句（如「這行程怎麼樣」、「幫我看第 2 天」、「幫我診斷一下」） | 早期尚未引入 `gemini-decision-1` 語意路由器，透過單純子字串高召回率涵蓋各種省略主詞的健檢問法 | **零退化＋根除地標／醫療誤劫持**：保留明確語境詞（`"行程建議"`, `"順不順"`, `"這樣排"`, `"幫我看行程"`, `"行程診斷"`, `"分析行程"`, `"評估行程"`, `"行程怎麼樣"`），並以 `_DIAGNOSIS_SCOPED_RE` 精確承接非醫療 `診斷`、`行程/路線/這樣安排/Day N/第 N 天（含中文數字）` + `排得/安排得` + `怎麼樣/好不好(負向過濾)/幫我看一下/評估一下/有什麼建議`；其餘純口語省略主詞句由 Stage 2 `gemini-decision-1` 與 `main.py:1747` 動態補掛（已以 E2E 測試實證）。保留 `DIAGNOSIS_KEYWORDS` 模組符號相容。 |
| **移除寬鬆英文裸詞與無邊界比對**（`model_manager.py:789-791`：`"review"`, `"suggestions"`, `"any recommendations"`；原 `kw in message_lower`） | 偵測英文介面之行程健檢請求（如 `"Review my itinerary"`, `"Check itinerary"`） | 雙語上線初期以最短字根快速支援英文診斷指令 | **100% 承接且消滅 `preview`/`spacing`/`flight itinerary`/`review of itinerary app`/`medical checkup` 誤殺**：改以完整所有格限定片語搭配 `\b...\b` 詞邊界與產品負向前瞻 `_DIAGNOSIS_EN_BOUNDARY_RE`、醫療語境隔離 `_DIAGNOSIS_EN_MEDICAL_CONTEXT_RE` 及 `_DIAGNOSIS_SCOPED_RE` 精確承接按日／多城市行程句（含 `"How does my Day 2 itinerary look?"`、`"Check my Kyoto & Osaka itinerary"`、`"Can you review Day 1? Thanks!"`），並嚴拒航班/訂房行程、名詞 `review`、醫療檢查與 `Day 2.5` 小數點。 |
| **移除 `main.py:74,2962` 之 `or detect_diagnosis_intent(body.message)`** | 於 `/api/chat/stream` 進入 SSE 前為診斷請求預先組裝 `get_diagnosis_prompt(locale_val)` | 舊版尚未將 `DIAGNOSIS` 整合入 `_fast_path_classify` 優先權鏈時的過渡並聯補丁 | **100% 承接且杜絕跨意圖污染**：`_fast_path_classify` Step 5 已直接呼叫 `detect_diagnosis_intent(trimmed)` 並受 Steps 1–4（網址、問候、刪除行程、強搜尋詞）優先權保護；若 Stage 1 回傳 `None` 而 Stage 2 判定為 `DIAGNOSIS`，`stream_chat_generator` (`main.py:1747`) 仍會動態補掛 `get_diagnosis_prompt(locale)` 且不重複注入，與非串流端點 `/api/chat` (`main.py:1226`) 完全一致。 |

---

## 6. In-Memory PoC & Verification References

- **Mantis Block G Sentinel Suite**: [test_wave3_track3_diagnosis_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_wave3_track3_diagnosis_sentinel.py)（**271 筆**測試全綠：`37` 筆 Benign Controls + `234` 筆 False-Positive Hijack、航班/訂房/醫療/名詞 `review`/走開拍訂搶/集合時間阻斷、按日與多城市 Scoped 覆蓋、`main.py` 跨意圖防污染、空值與 12 組 50K ReDoS 線性壓測，以及 `stream_chat_generator` Stage 2 E2E 實證）
- **Existing Regression Suites**: [test_intent_router.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_intent_router.py)、[test_pwa_ai_bilingual_sentinel_poc.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_pwa_ai_bilingual_sentinel_poc.py)、[test_bilingual_e2e_remediation_sentinel.py](file:///d:/Project/tabiji/travel-pwa/backend/tests/test_bilingual_e2e_remediation_sentinel.py) 及全倉後端 **1,300 passed, 5 skipped** (`RC=0`)
- **Sentinel Candidates**:
  - [candidates_wave3_track3_2026-12-04.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_wave3_track3_2026-12-04.json)
  - [candidates_wave3_track3_post_patch_2026-12-04.json](file:///d:/Project/tabiji/travel-pwa/docs/security/history/candidates/candidates_wave3_track3_post_patch_2026-12-04.json)
- **Sentinel Findings Logs (gitignored runtime traces)**:
  - `docs/security/history/findings/findings_wave3_track3_duel_2026-12-04.json`
  - `docs/security/history/findings/findings_wave3_track3_pre_fast_2026-12-04.json` (`2/2 CONFIRMED`)
  - `docs/security/history/findings/findings_wave3_track3_post_fast_v3_2026-12-04.json` (`2/2 DISMISSED`, `0 CONFIRMED / 0 INCONCLUSIVE`)
  - `docs/security/history/findings/findings_wave3_track3_post_adv_v3_2026-12-04.json` (`4/4 DISMISSED`, `0 CONFIRMED / 0 INCONCLUSIVE`)
- **Deterministic Ledger Validator**: `python scripts/validate_security_ledger.py` (`491 == 53 + 251 + 187`)
