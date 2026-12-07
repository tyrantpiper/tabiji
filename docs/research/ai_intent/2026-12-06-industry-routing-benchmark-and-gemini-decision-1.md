# 2026 AI 意圖路由 27 專案業界對標與 `gemini-decision-1` 深度評估

> **調研日期**：`2026-12-06`（檢核來源：`@mcp:github-mcp-server`、`gh api graphql` 27 個 repo 即時星數與 `pushedAt`、NotebookLM `ff91f78d-55a7-4b56-b6b4-c1153de77a7a`（49 來源、`notes: []`）與 `0db90fb8-b0b5-4f44-bcbd-f0f4fd38977d`（3 來源）、`google-genai 3.6.1` SDK 與 `search_web`）
> **時間軸備註**：本報告評分與實碼行號反映 **Wave 4 未提交階段（`2026-12-06`）** 之體檢快照；其中多項 P0 項目（信任 `needs_query_rewrite`、並行 `geo_task`、Stage 2a 注入 `history`、修正 `SYSTEM_PROMPT` 幽靈工具、`DIAGNOSIS` `8192` tokens、單行 JSON `chat_stream_summary`）隨後已於 **Wave 5（`11c9416` / `034151e`）** 落地。

---

## 1. 一句話定位與綜合評分卡（Wave 4 基線）

**既非「獨步全球」，也不是「夜郎自大」。** 概念創新度為 0%（全屬 2024–2026 成熟開源範式），但前沿 API 採用速度居業界 **前 5%**（`gemini-decision-1` 2026-11-11 發布，25 天內完成落地並關閉 Speakeasy SDK 預設 4 次退避重試，且 Cloud Run 位於 **`us-central1`** 同區暖機 `155–195ms`），容錯與安全工程達獨立開發者 **前 10%–15%**。

| 評估維度 | 校正評分 | 依據摘要（Wave 4 快照） |
| :--- | :---: | :--- |
| 概念原創性 | **2.5 / 10** | 混合漏斗 + 零輸出決策模型 + 單次改寫 + 工具裁切皆為成熟範式 |
| 前沿 API 採用敏銳度 | **9.0 / 10** | `gemini-decision-1` 25 天落地 + 關閉 SDK `max_retries=4` + `us-central1` 同區 |
| 容錯與邊界安全（獨立開發者基準） | **7.5 / 10** | 雙 AI 全掛救援、佔有量詞防 ReDoS、`functionResponse` 補齊；弱項為 `random.choices` salt、非 CaMeL 隔離、非串流 `/api/chat` 缺預檢索 |
| 延遲與快取效率 | **4.0 / 10** | Wave 4 最差串行 Pre-TTFT 達 **`21.2–24.7s`**（含未並行 `6s` 空間 POI），URL 串行 `2×11s=22s`（*部分已於 Wave 5 並行化*） |
| 架構簡潔度 / 複雜度報酬比 | **5.0 / 10** | 駁斥「53 vs 3,944 行」誤比（實為 ~3.5–4×）；仍含 4 個 dead-on-the-wire 伺服端工具與 175 行 XML 剝殼 |
| 量化校準與可觀測成熟度 | **2.5 / 10** | 缺 100–200 題 Golden Eval、Shadow Mode、ECE/F1/Confusion Matrix 與自動閾值校準 |

---

## 2. `gemini-decision-1` 關鍵規格、配額與隱私事實

- **模型特性**：2026-11-11 發布，單次 Forward Pass 零輸出（`google-genai 3.6.1` 提供 `ChoiceAnswer`〔含 `probabilities`〕、`NoulAnswer`、`ScoreAnswer`），`256K` context、最多 `1,000` 題；定價 **`$0.10 / 1M` input / `$0` output**；`us-central1` Cloud Run 暖機延遲 **`155–195ms`**。
- **免費層硬配額**：**`200 RPM` / `10,000 RPD` / `50,000 TPM`**。以 Tabiji 現有 `questions` JSON（`2,518` chars ≈ `629` tok）加輸入約 `~800 tok/call` 換算，**TPM 有效上限約 `~62 RPM`**。
- **平台限制與隱私**：**不支援 Context Caching 與 Batch API**；Google AI Studio **免費層輸入資料可能用於產品改進**（Paid Tier 除外）— 對私人行程與記帳 BYOK 場景須留意前端隱私揭露。
- **外部實測基準**：
  - *DataCamp Banking77*：準確率 `84.4%` vs `83.9%`、中位 `325ms` vs `1,068ms`、p90 `412ms` vs `6,483ms`、最慢 `1.0s` vs `101.6s`、`>5s` `0/180` vs `33/180`、ECE `0.050` vs `0.124`、答錯平均信心 `0.686` vs `0.912`、門檻 `0.90` 達 `95.6%`、1 題 `318ms` vs 5 題 `353ms`、單筆便宜 `4.3×`。
  - *Artificial Analysis Decision Index v2.1*：`gemini-decision-1` `65.98`（`#9/18`, `~211ms`, `$0.10/1M`）、`Jev 1.14` `66.23`（`~92ms`）、`Drex Max v1.1`（`~72.6–73.4`）。

---

## 3. 8 大廠 + 27 開源專案即時對標矩陣 (`2026-12-06`)

| 陣營 / 代表專案 | Stars (`2026-12-06`) | 最後推送 | 核心模式與對 Tabiji 啟示 |
| :--- | :---: | :---: | :--- |
| **Google** (`adk-python` / `cookbook`) | `22,570★` / `18,152★` | `12-04` / `12-03` | ADK 條件工作流 + DeepMind CaMeL 能力隔離；官方 Codelab `gcp-gemini-decisions-hybrid-gateway` 示範**意圖分類 vs 自動放行權限正交雙問** |
| **Anthropic** (`claude-cookbooks`) | `55,747★` | `11-20` | `>10K` tok 或 `50+` 工具才用 `defer_loading`；**`<10` 工具（3–5 高頻）一律 Always-loaded**。Tabiji 實送僅 **3 個 client 工具**（`5,367` JSON chars） |
| **OpenAI** (`openai-agents-python`) | `31,063★` | `12-06` | Responses API `defer_loading: true`，同樣主張頂層工具表凍結保 KV Cache |
| **Perplexity 開源復刻** (`Vane` / `scira` / `morphic`) | `38,419★` / `11,974★` / `9,400★` | `12-01` / **`08-12`** / `12-05` | `Vane` 分類器含 prompt 共 `7,639B`（`~180–200` LOC；全 `search/` `>63.4KB`），與 Tabiji Stage 2b（`116` LOC）高度同構；Wave 4 快照完整 `intent_router.py`（`743` LOC；Wave 5 `034151e` 後為 `872` LOC）約其 `3.5–4×` |
| **Cloudflare** (`Clef` / AI Gateway / `agents`) | `6,235★` | `12-06` | 免費 **`10,000 Neurons/天`**（`$0.011/1K`）：**`clef-flash` (9B) = `3,455 neurons/1M`（`$0.038/1M` ➔ 免費 `~2.89M` input tok/天 ≈ `~3,600–4,800` 次路由/天）**、`clef-omni` `13,636`、`clef` (27B) `21,818`；零元跨廠商備援首選 |
| **Meta** (`Llama Prompt Guard 2` / `llama-stack`) | `8,475★` | `12-06` | `22M/86M` 專用 Prompt Injection Encoder |
| **Hugging Face** (`smolagents` / `setfit` / `GLiNER2` / `ModernBERT`) | `30,682★` / `2,875★` / `2,520★` / `1,786★` | `12-06` / `11-17` / `11-23` / `03-01` | Cloud Run `1 vCPU / 1 Gi` 塞入 `340M` 本地權重易 OOM／拖慢冷啟動，託管 Decision API 更適配 |
| **Vercel** (`vercel/ai`) | `28,397★` | `12-06` | `prepareStep`、`activeTools`、高風險工具 `needsApproval: true` 確認卡片 |
| **專職路由器** (`laya` / `plano` / `vllm-sr` v0.5 / `semantic-router`) | `36,206★` / `7,133★` / `6,638★` / `4,063★` | `12-05` / `12-01` / `12-06` / `11-27` | `laya`（Apache-2.0, `~2.3GB`）主張 `"Gate on route, never on a confidence number."`（Conformal Set + `fit()` ≥35 rows）；`vllm-sr` v0.5 已支援 **Standalone 免 Envoy** |
| **閘道／觀測／其他** (`litellm` / `langgraph` / `dspy` / `langfuse` / `pydantic-ai` / `portkey` / `bifrost` / `RouteLLM` / `LLMRouter`) | `64,579★` / `45,906★` / `39,387★` / `38,264★` / `21,552★` / `13,484★` / `10,228★` / `5,749★` / `3,109★` | `RouteLLM` **`2024-08-10`**（停更）；餘 `2026-11~12` | 多模型 Failover、Cache-Aware 路由與結構化 Eval／Tracing |

---

## 4. 社群與學術共識（附關鍵勘誤）

- **Reddit `r/LLMDevs`（`115d9fc2` 票數校正）**：高票共識（`Specialist_Golf8133` **14 upvotes**、`Next-Task-3905` **4 upvotes**）主張「確定性硬規則 + 遙測 + 每 route 20–50 題 Eval Set 先行」，且 **Retry（暫態錯誤）與 Fallback（限流／品質失敗）必須分離**；`PennyLawrence946` 懷疑論留言僅 **1 upvote**，不可誇大為多數共識。
- **Stack Overflow / GenAI SE（Prompt Caching 真相）**：
  - Gemini 3.x / 3.5 Implicit Caching 門檻為 **`≥ 4,096 tokens`**（Gemini 2.5 為 `2,048`），且 **原則不提供於 Free Tier**（Paid Tier 折扣 Gemini 3/2.5 `90%`、Gemini 4 `95%`）。Tabiji 單輪靜態前綴僅 `~2,100–2,700` tok，第 1 輪不觸發，僅多輪長對話生效。
  - `tools` + `tool_config` 位於 `system_instruction` 之前，**逐輪切換 `tool_config`（如 `mode="NONE"`）或主模型皆會破壞 KV Cache**；複雜度分流應優先採**同模型調 `thinking_level`**。
  - 跨輪壓縮不可切斷 `tool_use` / `tool_result` 配對（Tabiji 已正確實作 `functionResponse` 補齊）。
- **學術論文歸屬校正**：
  - **`arXiv:2303.06573`（LLM4CS, 2023）**：CAsT-20/21 相對提升 `>18%`（NDCG@3 `0.442` vs Human `0.422`，代名詞錯誤 `<3%`），並強調「多次 LLM 改寫延遲不可接受，應單次生成合併」。
  - **`arXiv:2410.07797`（Galimzhanova et al., 2024）**：CAsT-20 **MRR `+25.2%` / P@1 `+31.7%` / NDCG@3 `+27.0%` / R@500 `+11.5%`**。
  - **`arXiv:2511.20419`**：領域為 **SQL / Apache Spark 查詢重寫**（非網頁聊天搜尋）。
  - **`arXiv:2510.08731`（*When to Reason*）**：MMLU-Pro `+10.2pp` / 延遲 `-47.1%` / Token `-48.5%`。
  - **`arXiv:2510.26835`（*Category-Aware Semantic Caching*）**：混合 HNSW 使 miss 成本 `30ms → 2ms`、損益兩平命中率 `15–20% → 3–5%`（遠端 `pgvector` 需 `>15–20%` 命中率才划算）。

---

## 5. 保留提醒與未來藍圖（Wave 5F+）

1. **嚴禁刪除 `hybrid` 舊正則（僅 ~65–82 行）**：`semantic_first` 於雙 AI 全掛時透過 `allow_legacy_rules=True` 呼叫同一段救援邏輯（非前次誤傳 200+ 行）。
2. **`Tool.__repr__` 截斷警示**：`google-genai` 在 5 項後靜默截斷 repr；實際 `ALL_CHAT_TOOLS` `model_dump(exclude_none=True)` 為 **`7,804` JSON chars**（`NEURAL_LINK_TOOLS` 3 個 client 工具為 `5,367` chars，4 個 dead-on-the-wire 伺服端工具為 `2,429` chars）。
3. **尚未落地之高 ROI 藍圖（Wave 5F+）**：
   - `gemini-decision-1` 單次前向追加 **`complexity`（`score` 0–2）** 驅動同模型 `thinking_level`（`CHAT→minimal`、一般 `→low`、`DIAGNOSIS/COMPOSITE→medium`）、正交 **`can_auto_trigger_tool`** 與 **`is_prompt_injection` (`noul`)**。
   - 利用 **`ChoiceAnswer.probabilities`** 做 top-2 margin / 雙意圖聯集工具（如 `itinerary 0.48 + expense 0.45 → COMPOSITE`），取代單一硬寫門檻（`0.55`/`0.65`）。
   - 建立 **100–200 題雙語 Golden Eval** + Confusion Matrix / Per-Intent F1 / ECE 校準閉環。
   - 評估接入 **Cloudflare AI Gateway（免費）** 與 **`@cf/cloudflare/clef-flash`** 作跨供應商零輸出備援。
   - 補齊非串流附圖入口 **`/api/chat`**（`main.py:1067`）預檢索與原生多模態圖片傳遞；XML 信封 `salt` 已於 `11c9416`（Wave 5C，`main.py:1242,3274`）改採 `secrets.choice`；待實測 Paid Tier 僅切換 `thinking_level` 是否仍命中 `cached_content_token_count`。
