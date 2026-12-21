import { describe, it, expect } from "vitest"
import {
  parseCostAmount,
  calculateDayCostsSummary,
  calculateChecklistProgress,
  extractAIReviewHighlights
} from "../lib/itinerary-metrics"

describe("itinerary-metrics - calculateDayCostsSummary", () => {
  it("handles empty or undefined costs gracefully", () => {
    expect(calculateDayCostsSummary([], "JPY")).toEqual({
      primaryTotal: 0,
      primaryCurrency: "JPY",
      hasMultipleCurrencies: false,
    })
    expect(calculateDayCostsSummary(undefined as unknown as Array<{ amount?: string }>, "USD")).toEqual({
      primaryTotal: 0,
      primaryCurrency: "USD",
      hasMultipleCurrencies: false,
    })
  })

  it("handles comma-separated and string amounts without NaN", () => {
    const costs = [
      { amount: "1,500", currency: "JPY" },
      { amount: "3,250.50", currency: "JPY" },
      { amount: " 250 ", currency: "JPY" },
    ]
    const summary = calculateDayCostsSummary(costs, "JPY")
    expect(summary.primaryTotal).toBe(5000.5)
    expect(summary.primaryCurrency).toBe("JPY")
    expect(summary.hasMultipleCurrencies).toBe(false)
  })

  it("detects multiple currencies and isolates primary currency", () => {
    const costs = [
      { amount: "1000", currency: "JPY" },
      { amount: "500", currency: "TWD" },
    ]
    const summary = calculateDayCostsSummary(costs, "JPY")
    expect(summary.primaryTotal).toBe(1000)
    expect(summary.primaryCurrency).toBe("JPY")
    expect(summary.hasMultipleCurrencies).toBe(true)
  })

  it("ignores non-numeric or negative values", () => {
    const costs = [
      { amount: "invalid", currency: "JPY" },
      { amount: "-500", currency: "JPY" },
      { amount: "1200", currency: "JPY" },
    ]
    const summary = calculateDayCostsSummary(costs, "JPY")
    expect(summary.primaryTotal).toBe(1200)
  })
})

describe("itinerary-metrics - calculateChecklistProgress", () => {
  it("handles empty checklist store", () => {
    expect(calculateChecklistProgress(null, 1)).toEqual({ completed: 0, total: 0 })
    expect(calculateChecklistProgress({}, 2)).toEqual({ completed: 0, total: 0 })
  })

  it("calculates regular day items correctly", () => {
    const dayChecklists = {
      "2": [
        { id: "1", text: "護照", is_completed: true },
        { id: "2", text: "日幣", is_completed: false },
        { id: "3", text: "相機", completed: true }, // handles both is_completed and completed
      ]
    }
    expect(calculateChecklistProgress(dayChecklists, 2)).toEqual({ completed: 2, total: 3 })
  })

  it("merges Day 0 (pre-trip) and Day 1 with de-duplication on day 1", () => {
    const dayChecklists = {
      "0": [
        { id: "p1", text: "買保險", is_completed: true },
        { id: "dup", text: "行動電源", is_completed: false },
      ],
      "1": [
        { id: "dup", text: "行動電源 (已確認)", is_completed: true },
        { id: "d1", text: "機場換票", is_completed: false },
      ]
    }
    // "dup" should be merged and de-duplicated
    const result = calculateChecklistProgress(dayChecklists, 1)
    expect(result.total).toBe(3) // p1, dup, d1
    expect(result.completed).toBe(2) // p1 (true), dup (from d1: true)
  })
})

describe("itinerary-metrics - extractAIReviewHighlights", () => {
  it("extracts score, rating, and warnings from review markdown", () => {
    const sampleReview = `
🎯 行程綜合評分：92 分（極佳）
✅ 時間規劃：節奏得宜
⚠️ 注意事項：傍晚景點可能人潮擁擠，建議提早 30 分鐘抵達
💡 文化禮儀：神社參拜請輕聲
`
    const highlights = extractAIReviewHighlights(sampleReview)
    expect(highlights.score).toBe(92)
    expect(highlights.hasWarning).toBe(true)
    expect(highlights.status).toBe("excellent")
    expect(highlights.warningSnippet).toContain("傍晚景點可能人潮擁擠")
  })

  it("handles undefined or empty review safely", () => {
    const emptyHighlights = extractAIReviewHighlights(undefined)
    expect(emptyHighlights.score).toBeNull()
    expect(emptyHighlights.dimensions).toBeNull()
    expect(emptyHighlights.hasWarning).toBe(false)
    expect(emptyHighlights.status).toBe("pending")
    expect(emptyHighlights.warningSnippet).toBeNull()
    expect(emptyHighlights.cleanReviewText).toBe("")
  })

  it("parses ```evaluation machine block with 5 dimensions and strips raw block from clean text", () => {
    const sampleReview = `
[🎯 總評]
行程整體充實，涵蓋多處代表性地標。

[✅ 優點]
時間節奏得宜，動線極為順暢。

\`\`\`evaluation
SCORE: 88
PACING: 18
ROUTE: 19
DURATION: 17
FATIGUE: 16
TIMING: 18
STATUS: HEALTHY
\`\`\`
`
    const highlights = extractAIReviewHighlights(sampleReview)
    expect(highlights.score).toBe(88)
    expect(highlights.status).toBe("excellent")
    expect(highlights.dimensions).toEqual({
      pacing: 18,
      route: 19,
      duration: 17,
      fatigue: 16,
      timing: 18,
    })
    // 機器代碼必須被剝離
    expect(highlights.cleanReviewText).not.toContain("```evaluation")
    expect(highlights.cleanReviewText).toContain("[🎯 總評]")
  })

  it("🛡️ 核心防禦：文字中出現『建議預留 20 分鐘車程』時，絕不可誤判為 20 分", () => {
    const reviewWithMinutes = `
[🎯 總評]
行程規劃得宜，建議交通時間預留 20 分鐘以防延誤。
景點停留約 30 分鐘。
`
    const highlights = extractAIReviewHighlights(reviewWithMinutes)
    // 絕不可把「20 分鐘」或「30 分鐘」當成評分！
    expect(highlights.score).toBeNull()
    expect(highlights.status).toBe("pending")
  })

  it("🛡️ 語意強型別鎖定：低於 70 分絕對不可標註為 good 或健康", () => {
    const lowScoreReview = `
\`\`\`evaluation
SCORE: 45
PACING: 8
ROUTE: 10
DURATION: 9
FATIGUE: 8
TIMING: 10
STATUS: CRITICAL
\`\`\`
`
    const highlights = extractAIReviewHighlights(lowScoreReview)
    expect(highlights.score).toBe(45)
    expect(highlights.status).toBe("needs_attention") // 絕對不可為 good
  })

  it("clamps dimension values to 0-20 and score to 0-100", () => {
    const overflowReview = `
\`\`\`evaluation
SCORE: 120
PACING: 25
ROUTE: -5
DURATION: 20
FATIGUE: 18
TIMING: 19
STATUS: HEALTHY
\`\`\`
`
    const highlights = extractAIReviewHighlights(overflowReview)
    expect(highlights.score).toBe(100) // clamped to 100
    expect(highlights.dimensions?.pacing).toBe(20) // clamped to 20
    expect(highlights.dimensions?.route).toBe(0) // clamped to 0
  })

  it("supports dual-track Chinese dimension keys and ratings", () => {
    const chineseReview = `
[🎯 總評]
全天行程流暢，景點集中。

\`\`\`yaml
總評分: 86
時間節奏: 18/20
動線順暢: 17/20
停留合理: 16/20
體力負荷: 18/20
時段契合: 17/20
STATUS: HEALTHY
\`\`\`
`
    const highlights = extractAIReviewHighlights(chineseReview)
    expect(highlights.score).toBe(86)
    expect(highlights.status).toBe("excellent")
    expect(highlights.dimensions).toEqual({
      pacing: 18,
      route: 17,
      duration: 16,
      fatigue: 18,
      timing: 17,
    })
  })

  it("tolerates unclosed code fence block at EOF gracefully", () => {
    const unclosedReview = `
[🎯 總評]
行程時間適當。

\`\`\`evaluation
SCORE: 82
PACING: 16
ROUTE: 17
DURATION: 16
FATIGUE: 17
TIMING: 16
STATUS: HEALTHY
`
    const highlights = extractAIReviewHighlights(unclosedReview)
    expect(highlights.score).toBe(82)
    expect(highlights.dimensions?.pacing).toBe(16)
  })

  it("handles empty blueprint review without false pending status", () => {
    const emptyReview = "💡 當天尚未安排任何景點藍圖，建議先添加一些行程點，我才能為您進行深度審核。"
    const highlights = extractAIReviewHighlights(emptyReview)
    expect(highlights.score).toBeNull()
    expect(highlights.warningSnippet).toBe("當天尚未安排景點藍圖，請先添加行程點")
  })

  it("🛡️ Red Test 1: Extracts score correctly even when preceding code fences exist in review", () => {
    const reviewWithMultipleBlocks = `
\`\`\`markdown
[🎯 總評]
這是一份緊湊但合理的東京一日遊。
\`\`\`

\`\`\`
交通備註：搭乘 JR 山手線
\`\`\`

\`\`\`evaluation
SCORE: 89
PACING: 18
ROUTE: 17
DURATION: 18
FATIGUE: 18
TIMING: 18
STATUS: HEALTHY
\`\`\`
`
    const highlights = extractAIReviewHighlights(reviewWithMultipleBlocks)
    expect(highlights.score).toBe(89)
    expect(highlights.status).toBe("excellent")
    expect(highlights.dimensions?.pacing).toBe(18)
  })

  it("🛡️ Red Test 2: Auto-sums total score when 5 dimensions exist but SCORE line is missing", () => {
    const reviewWithoutTotalScore = `
[🎯 總評]
全天時間分配合理。

\`\`\`evaluation
PACING: 18
ROUTE: 17
DURATION: 16
FATIGUE: 17
TIMING: 18
STATUS: HEALTHY
\`\`\`
`
    const highlights = extractAIReviewHighlights(reviewWithoutTotalScore)
    expect(highlights.score).toBe(86) // 18 + 17 + 16 + 17 + 18 = 86
    expect(highlights.status).toBe("excellent")
  })

  it("🛡️ Red Test 3: Infers status from statusTag when numeric score is missing", () => {
    const statusTagReview = `
[🎯 總評]
行程整體安排得宜，時間節奏從容，適合家庭出遊。

\`\`\`evaluation
STATUS: HEALTHY
\`\`\`
`
    const highlights = extractAIReviewHighlights(statusTagReview)
    expect(highlights.status).toBe("excellent")
    expect(highlights.cleanReviewText).toContain("行程整體安排得宜")
  })

  it("🛡️ Red Test 4: Extracts score from Chinese colon or bold formatting without code fence", () => {
    const rawChineseReview = `
[🎯 總評]
**總評分**：87分
整體節奏舒適，動線順暢。
`
    const highlights = extractAIReviewHighlights(rawChineseReview)
    expect(highlights.score).toBe(87)
    expect(highlights.status).toBe("excellent")
  })

  it("🛡️ Sentinel Guard: handles malformed non-array checklist stores without throwing TypeError", () => {
    // Malformed input where Day 0 is an object instead of an array
    const malformedStoreDay1 = {
      "0": { items: [] },
      "1": "invalid_string_instead_of_array",
    }
    expect(() => calculateChecklistProgress(malformedStoreDay1, 1)).not.toThrow()
    expect(calculateChecklistProgress(malformedStoreDay1, 1)).toEqual({ completed: 0, total: 0 })

    // Malformed input on Day 2
    const malformedStoreDay2 = {
      "2": 42,
    }
    expect(() => calculateChecklistProgress(malformedStoreDay2, 2)).not.toThrow()
    expect(calculateChecklistProgress(malformedStoreDay2, 2)).toEqual({ completed: 0, total: 0 })
  })

  it("🛡️ Sentinel Guard: handles non-string or malformed currency in cost calculation", () => {
    const costsWithMalformedCurrency = [
      { amount: 1000, currency: 123 as unknown as string },
      { amount: "500", currency: null as unknown as string },
      { amount: "2000", currency: "  jpy  " },
    ]
    expect(() => calculateDayCostsSummary(costsWithMalformedCurrency, "JPY")).not.toThrow()
    const result = calculateDayCostsSummary(costsWithMalformedCurrency, "JPY")
    expect(result.primaryTotal).toBe(2500) // 500 (fallback JPY) + 2000 (trimmed JPY)
  })

  it("parses embedded currency codes/symbols, commas, and preserves free/range text safely", () => {
    expect(parseCostAmount("1,200", undefined, "JPY")).toEqual({
      amount: 1200,
      currency: "JPY",
      extractedCurrency: null,
      isNegative: false,
      normalizedAmount: "1200",
    })
    expect(parseCostAmount("28,000", "JPY", "JPY")).toEqual({
      amount: 28000,
      currency: "JPY",
      extractedCurrency: null,
      isNegative: false,
      normalizedAmount: "28000",
    })
    expect(parseCostAmount("1500 THB", undefined, "JPY")).toEqual({
      amount: 1500,
      currency: "THB",
      extractedCurrency: "THB",
      isNegative: false,
      normalizedAmount: "1500",
    })
    expect(parseCostAmount("THB 1,500", undefined, "JPY")).toEqual({
      amount: 1500,
      currency: "THB",
      extractedCurrency: "THB",
      isNegative: false,
      normalizedAmount: "1500",
    })
    expect(parseCostAmount("¥1,500", undefined, "TWD")).toEqual({
      amount: 1500,
      currency: "JPY",
      extractedCurrency: "JPY",
      isNegative: false,
      normalizedAmount: "1500",
    })
    expect(parseCostAmount("NT$300", undefined, "JPY")).toEqual({
      amount: 300,
      currency: "TWD",
      extractedCurrency: "TWD",
      isNegative: false,
      normalizedAmount: "300",
    })
    expect(parseCostAmount("$20", undefined, "JPY")).toEqual({
      amount: 20,
      currency: "USD",
      extractedCurrency: "USD",
      isNegative: false,
      normalizedAmount: "20",
    })
    expect(parseCostAmount("-500", "JPY", "JPY")).toEqual({
      amount: -500,
      currency: "JPY",
      extractedCurrency: null,
      isNegative: true,
      normalizedAmount: "-500",
    })
    expect(parseCostAmount("-$20", undefined, "JPY")).toEqual({
      amount: -20,
      currency: "USD",
      extractedCurrency: "USD",
      isNegative: true,
      normalizedAmount: "-20",
    })
    // Full-width digits and commas
    expect(parseCostAmount("１，２００", undefined, "JPY")).toEqual({
      amount: 1200,
      currency: "JPY",
      extractedCurrency: null,
      isNegative: false,
      normalizedAmount: "1200",
    })
    // Redundant matching dual currency markers parse cleanly ("¥1,500 JPY", "NT$300 TWD", "$20 USD")
    expect(parseCostAmount("¥1,500 JPY", undefined, "TWD")).toEqual({
      amount: 1500,
      currency: "JPY",
      extractedCurrency: "JPY",
      isNegative: false,
      normalizedAmount: "1500",
    })
    expect(parseCostAmount("NT$300 TWD", undefined, "JPY")).toEqual({
      amount: 300,
      currency: "TWD",
      extractedCurrency: "TWD",
      isNegative: false,
      normalizedAmount: "300",
    })
    expect(parseCostAmount("$20 USD", undefined, "JPY")).toEqual({
      amount: 20,
      currency: "USD",
      extractedCurrency: "USD",
      isNegative: false,
      normalizedAmount: "20",
    })
    // Free / range / conflicting currency / malformed comma / unknown-suffix text must NOT be misparsed
    for (const nonNumeric of [
      "免費",
      "Free",
      "1,000-2,000",
      "1,000~2,000",
      "¥1,000~¥2,000",
      "100 PAX",
      "--500",
      "$20 JPY",
      "1,20",
      "1,2,3",
      "",
    ]) {
      const parsed = parseCostAmount(nonNumeric, "JPY", "JPY")
      expect(parsed.amount).toBeNull()
      expect(parsed.normalizedAmount).toBeNull()
      expect(parsed.isNegative).toBe(false)
    }
  })

  it("calculateDayCostsSummary recognizes embedded currencies like '1500 THB', '¥1,500', 'NT$300', '$20' and ignores ranges/negatives", () => {
    const summary = calculateDayCostsSummary(
      [
        { amount: "¥1,500" },
        { amount: "1,200" },
        { amount: "1500 THB" },
        { amount: "NT$300" },
        { amount: "$20" },
        { amount: "-500", currency: "JPY" },
        { amount: "1,000~2,000", currency: "JPY" },
        { amount: "免費", currency: "JPY" },
      ],
      "JPY"
    )
    expect(summary).toEqual({
      primaryTotal: 2700,
      primaryCurrency: "JPY",
      hasMultipleCurrencies: true,
    })

    // Single embedded non-default currency becomes primaryCurrency
    const thbOnly = calculateDayCostsSummary([{ amount: "1500 THB" }], "JPY")
    expect(thbOnly).toEqual({
      primaryTotal: 1500,
      primaryCurrency: "THB",
      hasMultipleCurrencies: false,
    })
  })
})

describe("itinerary-metrics - HIGH-1 & HIGH-2 Cross-Fence & English Narrative Guard (Mantis Block G)", () => {
  it("🛡️ HIGH-2 Exploit: benign text fence + decimal rating in prose MUST NOT swallow narrative and corrupt 85 HEALTHY into score 4", () => {
    const reviewWithBenignFence = [
      "[🎯 總評]",
      "```text",
      "09:00 淺草寺 -> 11:00 晴空塔",
      "```",
      "",
      "[✅ 優點]",
      "這家拉麵評分：4.8 顆星，動線順暢。",
      "",
      "```evaluation",
      "SCORE: 85",
      "PACING: 17",
      "ROUTE: 17",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 17",
      "STATUS: HEALTHY",
      "```",
    ].join("\n")

    const highlights = extractAIReviewHighlights(reviewWithBenignFence)
    expect(highlights.score).toBe(85)
    expect(highlights.status).toBe("excellent")
    expect(highlights.dimensions).toEqual({
      pacing: 17,
      route: 17,
      duration: 17,
      fatigue: 17,
      timing: 17,
    })
    expect(highlights.cleanReviewText).toContain("09:00 淺草寺 -> 11:00 晴空塔")
    expect(highlights.cleanReviewText).toContain("這家拉麵評分：4.8 顆星")
    expect(highlights.cleanReviewText).not.toContain("SCORE: 85")
  })

  it("🛡️ HIGH-2 Exploit: prioritizes LAST explicit evaluation block when multiple evaluation fences exist", () => {
    const multiEval = [
      "[🎯 Overall Summary]",
      "```evaluation",
      "SCORE: 10",
      "PACING: 2",
      "ROUTE: 2",
      "DURATION: 2",
      "FATIGUE: 2",
      "TIMING: 2",
      "STATUS: CRITICAL",
      "```",
      "",
      "[✅ Strengths]",
      "- **Pacing**: Balanced morning and afternoon stops.",
      "- **Route**: Minimal backtracking along Ginza Line.",
      "- **Duration**: 90 minutes at museum is comfortable.",
      "- **Fatigue**: Low walking strain.",
      "- **Timing**: Sunset viewpoint timed for 17:30.",
      "",
      "```evaluation",
      "SCORE: 88",
      "PACING: 18",
      "ROUTE: 18",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 18",
      "STATUS: HEALTHY",
      "```",
    ].join("\n")

    const highlights = extractAIReviewHighlights(multiEval)
    expect(highlights.score).toBe(88)
    expect(highlights.status).toBe("excellent")
    expect(highlights.dimensions).toEqual({
      pacing: 18,
      route: 18,
      duration: 17,
      fatigue: 17,
      timing: 18,
    })
    // HIGH-1 parity: English narrative bullets starting with Pacing/Route/Duration/Fatigue/Timing MUST survive
    expect(highlights.cleanReviewText).toContain("- **Pacing**: Balanced morning and afternoon stops.")
    expect(highlights.cleanReviewText).toContain("- **Route**: Minimal backtracking along Ginza Line.")
    expect(highlights.cleanReviewText).toContain("- **Timing**: Sunset viewpoint timed for 17:30.")
    expect(highlights.cleanReviewText).not.toContain("SCORE: 88")
    expect(highlights.cleanReviewText).not.toContain("SCORE: 10")
  })

  it("🛡️ HIGH-2 Benign + Exploit: supports tilde/4-backtick evaluation fences and ignores decimal ratings in unfenced prose", () => {
    const tildeEval = [
      "餐廳評分：4.8 分，非常推薦！",
      "~~~evaluation",
      "SCORE: 90",
      "PACING: 18",
      "ROUTE: 18",
      "DURATION: 18",
      "FATIGUE: 18",
      "TIMING: 18",
      "STATUS: HEALTHY",
      "~~~",
    ].join("\n")
    const h = extractAIReviewHighlights(tildeEval)
    expect(h.score).toBe(90)
    expect(h.status).toBe("excellent")
    expect(h.cleanReviewText).toContain("餐廳評分：4.8 分")
    expect(h.cleanReviewText).not.toContain("SCORE: 90")

    const proseDecimalOnly = "[🎯 總評]\n這間居酒屋在 Tabelog 評分：4.8 分，值得排隊。"
    const h2 = extractAIReviewHighlights(proseDecimalOnly)
    expect(h2.score).toBeNull()
    expect(h2.status).toBe("pending")

    // Inline ```SCORE: 85``` preserves key, stray backtick info string never swallows evaluation fence, and 4-digit year never truncates
    const inlineScore = extractAIReviewHighlights("[🎯 總評]\n行程佳。\n```SCORE: 85```")
    expect(inlineScore.score).toBe(85)
    expect(inlineScore.cleanReviewText).not.toContain("SCORE: 85")

    const strayBacktickBeforeEval = [
      "```foo `bar",
      "[🎯 總評]",
      "行程佳，2026 年旅遊評分參考：2026",
      "```evaluation",
      "SCORE: 87",
      "PACING: 18",
      "ROUTE: 17",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 18",
      "STATUS: HEALTHY",
      "```",
    ].join("\n")
    const h3 = extractAIReviewHighlights(strayBacktickBeforeEval)
    expect(h3.score).toBe(87)
    expect(h3.status).toBe("excellent")

    const yearOnly = extractAIReviewHighlights("[🎯 總評]\n旅遊評分參考：2026 年最新版")
    expect(yearOnly.score).toBeNull()

    // R4 Sentinel CONFIRMED remediation: trailing benign text fence (45.8 USD / Status: Confirmed) MUST NOT hijack earlier yaml eval or get stripped
    const trailingBenignBlock = [
      "[🎯 總評]",
      "```yaml",
      "SCORE: 86",
      "PACING: 18",
      "ROUTE: 17",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 17",
      "STATUS: HEALTHY",
      "```",
      "",
      "```text",
      "Total: 45.8 USD",
      "Total: 2026",
      "Duration: 20 minutes",
      "Status: Confirmed",
      "```",
    ].join("\n")
    const hBenignTrail = extractAIReviewHighlights(trailingBenignBlock)
    expect(hBenignTrail.score).toBe(86)
    expect(hBenignTrail.status).toBe("excellent")
    expect(hBenignTrail.cleanReviewText).toContain("Total: 45.8 USD")
    expect(hBenignTrail.cleanReviewText).toContain("Status: Confirmed")
    expect(hBenignTrail.cleanReviewText).not.toContain("SCORE: 86")

    // Bare prose units & alternate denominators MUST NOT corrupt score/dimensions
    const bareProseUnits = [
      "- **Total**: 3 days in Tokyo with balanced transit.",
      "- **活動時長**: 20 分鐘 at Sensoji is too short.",
      "- **Score**: 4/5 stars on Tabelog.",
    ].join("\n")
    const hBareUnits = extractAIReviewHighlights(bareProseUnits)
    expect(hBareUnits.score).toBeNull()
    expect(hBareUnits.dimensions).toBeNull()
  })

  it("🛡️ HIGH-2 Deep Review Regressions: no-space backtick info string, mid-line eval fence, colon-inside-bold, and Stage 2 time/minute/zero guards", () => {
    // 1. No-space backtick info string (```evaluation`x) MUST NOT leak opener or wipe subsequent narrative
    const noSpaceBt = [
      "```evaluation`x",
      "SCORE: 10",
      "STATUS: CRITICAL",
      "```",
      "",
      "[🎯 總評]",
      "行程規劃順暢！",
      "",
      "```evaluation",
      "SCORE: 85",
      "PACING: 17",
      "ROUTE: 17",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 17",
      "STATUS: HEALTHY",
      "```",
    ].join("\n")
    const rNoSpace = extractAIReviewHighlights(noSpaceBt)
    expect(rNoSpace.score).toBe(85)
    expect(rNoSpace.status).toBe("excellent")
    expect(rNoSpace.cleanReviewText).toContain("行程規劃順暢！")
    expect(rNoSpace.cleanReviewText).not.toContain("evaluation`x")
    expect(rNoSpace.cleanReviewText).not.toContain("SCORE: 10")

    // 2. Mid-line ```evaluation outside benign fences MUST extract cleanly and strip all fence markers while preserving prefix/suffix narrative
    const midLineEval = [
      "整體行程流暢。```evaluation",
      "SCORE: 88",
      "PACING: 18",
      "ROUTE: 18",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 18",
      "STATUS: HEALTHY",
      "```",
      "",
      "[💡 在地小撇步]",
      "記得帶傘。",
    ].join("\n")
    const rMid = extractAIReviewHighlights(midLineEval)
    expect(rMid.score).toBe(88)
    expect(rMid.status).toBe("excellent")
    expect(rMid.dimensions).toEqual({ pacing: 18, route: 18, duration: 17, fatigue: 17, timing: 18 })
    expect(rMid.cleanReviewText).toContain("整體行程流暢。")
    expect(rMid.cleanReviewText).toContain("記得帶傘。")
    expect(rMid.cleanReviewText).not.toContain("```")

    // Benign control: ```evaluation mentioned INSIDE a benign markdown fence MUST remain intact
    const benignNested = [
      "[🎯 總評]",
      "```markdown",
      "Example note mentioning ```evaluation inline",
      "```",
      "```evaluation",
      "SCORE: 90",
      "PACING: 18",
      "ROUTE: 18",
      "DURATION: 18",
      "FATIGUE: 18",
      "TIMING: 18",
      "STATUS: HEALTHY",
      "```",
    ].join("\n")
    const rNested = extractAIReviewHighlights(benignNested)
    expect(rNested.score).toBe(90)
    expect(rNested.cleanReviewText).toContain("Example note mentioning ```evaluation inline")

    // 3. Colon-inside-bold (- **SCORE:** 86/100) parses cleanly while preserving narrative (- **Pacing:** Smooth...)
    const colonInsideBold = [
      "[🎯 Overall Summary]",
      "- **Pacing:** Smooth 25-minute buffers between stops.",
      "",
      "```evaluation",
      "- **SCORE:** 86/100",
      "- **PACING:** 18/20",
      "- **ROUTE:** 17/20",
      "- **DURATION:** 17/20",
      "- **FATIGUE:** 17/20",
      "- **TIMING:** 17/20",
      "- **STATUS:** HEALTHY",
      "```",
    ].join("\n")
    const rBold = extractAIReviewHighlights(colonInsideBold)
    expect(rBold.score).toBe(86)
    expect(rBold.status).toBe("excellent")
    expect(rBold.dimensions).toEqual({ pacing: 18, route: 17, duration: 17, fatigue: 17, timing: 17 })
    expect(rBold.cleanReviewText).toContain("- **Pacing:** Smooth 25-minute buffers between stops.")
    expect(rBold.cleanReviewText).not.toContain("SCORE:")

    // 4. Stage 2 fallback: MUST NOT backtrack into "20 分鐘" or clock time "22:00", MUST NOT overwrite score 0, and MUST keep "score is 85 out of 100"
    expect(extractAIReviewHighlights("[🎯 總評]\n綜合評分待確認，交通約 20 分鐘。").score).toBeNull()
    expect(extractAIReviewHighlights("[🎯 總評]\n評分參考：本景點營業至 22:00。").score).toBeNull()
    expect(extractAIReviewHighlights("總分約 0 分（暫缺）\n參考分數 80 分").score).toBe(0)
    expect(extractAIReviewHighlights("Overall score is 85 out of 100.").score).toBe(85)

    // 5. R5 Sentinel archaeology edge cases: inline empty tilde mention + unclosed mid-line prose mention MUST NOT swallow narrative
    const inlineTildeProse = [
      "Please avoid ~~~evaluation~~~ tags in prose.",
      "[🎯 總評]",
      "很棒的行程！",
      "```evaluation",
      "SCORE: 85",
      "PACING: 17",
      "ROUTE: 17",
      "DURATION: 17",
      "FATIGUE: 17",
      "TIMING: 17",
      "STATUS: HEALTHY",
      "```",
    ].join("\n")
    const rTildeProse = extractAIReviewHighlights(inlineTildeProse)
    expect(rTildeProse.score).toBe(85)
    expect(rTildeProse.cleanReviewText).toContain("很棒的行程！")

    const unclosedMidlineProse = "Mentioning ```evaluation in prose without closing.\n[🎯 總評]\n行程很棒！"
    const rUnclosedProse = extractAIReviewHighlights(unclosedMidlineProse)
    expect(rUnclosedProse.score).toBeNull()
    expect(rUnclosedProse.cleanReviewText).toContain("行程很棒！")
  })
})




