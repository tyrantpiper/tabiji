import { ChecklistItem } from "@/lib/itinerary-types"
import { FIAT_TO_COUNTRY } from "@/lib/currency"

export interface CostSummary {
  primaryTotal: number
  primaryCurrency: string
  hasMultipleCurrencies: boolean
}

export interface ParsedCostAmount {
  amount: number | null
  currency: string
  extractedCurrency: string | null
  isNegative: boolean
  normalizedAmount: string | null
}

export interface ChecklistProgress {
  completed: number
  total: number
}

export interface AIReviewDimensions {
  pacing: number
  route: number
  duration: number
  fatigue: number
  timing: number
}

export interface AIReviewHighlights {
  score: number | null
  dimensions: AIReviewDimensions | null
  status: "excellent" | "good" | "needs_attention" | "pending"
  hasWarning: boolean
  warningSnippet: string | null
  cleanReviewText: string
}

interface FencedBlock {
  startLine: number
  endLine: number
  lang: string
  infoRest: string
  body: string
  closed: boolean
  isInline: boolean
  prefixText?: string
  suffixText?: string
}

const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*([a-zA-Z0-9_-]*)(.*)$/
const MIDLINE_EVAL_FENCE_RE = /(`{3,}|~{3,})[ \t]*(?:evaluation|eval|metrics|score)\b/gi
const EXPLICIT_EVAL_FENCE_LANGS = new Set(["evaluation", "eval", "metrics", "score"])
const GENERIC_EVAL_FENCE_LANGS = new Set(["", "yaml", "yml", "text", "txt", "markdown", "md"])

// Tight metric key line patterns (matches pure score or status lines inside generic fences or bare lines;
// prevents multi-digit decimal backtracking like "Total: 45.8 USD", 4-digit years "2026", and non-eval "Status: Confirmed";
// supports both "**SCORE**: 85" and colon-inside-bold "**SCORE:** 85")
const FENCE_METRIC_LINE_RE =
  /^(?:[-*•][ \t]*)?(?:\*\*)?(?:(?:SCORE|TOTAL_SCORE|TOTAL|OVERALL|總評分|綜合評分|總分|得分|總得分|行程評分|評分|分數)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?-?\d{1,3}(?!\d|\.\d)(?:[ \t]*(?:\/[ \t]*100(?!\d)|分(?!鐘)))?(?:\*\*)?|(?:PACING|ROUTE|DURATION|FATIGUE|TIMING|時間節奏|節奏緩衝|動線順暢|路線順暢|停留合理|活動時長|體力負荷|體能負荷|時段契合|營業契合)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?-?\d{1,3}(?!\d|\.\d)(?:[ \t]*(?:\/[ \t]*20(?!\d)|分(?!鐘)))?(?:\*\*)?|(?:STATUS|評估狀態)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?(?:HEALTHY|WARNING|CRITICAL|EXCELLENT|GOOD|NEEDS_ATTENTION|PERFECT|健康|良好|正常|警告|警示|注意|危險|嚴重)(?:\*\*)?)[ \t]*(?:$|[#(\[（].*$)/i

// Strict bare metric line filter for cleanReviewText (matches HIGH-1 backend guard: preserves "- **Pacing**: narrative...")
const STRICT_BARE_EVAL_LINE_RE =
  /^(?:[-*•][ \t]*)?(?:\*\*)?(?:(?:SCORE|TOTAL_SCORE|TOTAL|OVERALL|總評分|綜合評分|總分|得分|總得分|行程評分|評分|分數)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?(?:100|[0-9]{1,2})(?:[ \t]*(?:\/[ \t]*100|分))?(?:\*\*)?|(?:PACING|ROUTE|DURATION|FATIGUE|TIMING|時間節奏|節奏緩衝|動線順暢|路線順暢|停留合理|活動時長|體力負荷|體能負荷|時段契合|營業契合)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?(?:20|1[0-9]|0?[0-9])(?:[ \t]*(?:\/[ \t]*20|分))?(?:\*\*)?|(?:STATUS|評估狀態)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?(?:HEALTHY|WARNING|CRITICAL)(?:\*\*)?)[ \t]*$/i

function countExpandedIndent(line: string): number {
  let indent = 0
  for (let idx = 0; idx < line.length; idx++) {
    const ch = line[idx]
    if (ch === " ") indent += 1
    else if (ch === "\t") indent += 4 - (indent % 4)
    else break
  }
  return indent
}

function findMidlineEvalFenceStart(line: string): number {
  MIDLINE_EVAL_FENCE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MIDLINE_EVAL_FENCE_RE.exec(line)) !== null) {
    const idx = match.index
    if (idx > 0 && line[idx - 1] !== "`" && line[idx - 1] !== "~") {
      return idx
    }
  }
  return -1
}

/**
 * 🛡️ O(N) single-pass CommonMark-aligned fenced code block scanner.
 * Never crosses closing fences into subsequent narrative prose, and handles
 * mid-line ```evaluation / ~~~evaluation openers ONLY outside open fences.
 */
function scanFencedBlocks(lines: string[]): FencedBlock[] {
  const blocks: FencedBlock[] = []
  let i = 0
  const n = lines.length
  while (i < n) {
    let effectiveLine = lines[i]
    let prefixText: string | undefined
    let m = effectiveLine.match(FENCE_OPEN_RE)
    if (!m) {
      const midIdx = findMidlineEvalFenceStart(effectiveLine)
      if (midIdx > 0) {
        const trimmedPrefix = effectiveLine.slice(0, midIdx).trimEnd()
        if (trimmedPrefix) {
          prefixText = trimmedPrefix
        }
        effectiveLine = effectiveLine.slice(midIdx)
        m = effectiveLine.match(FENCE_OPEN_RE)
      }
    }
    if (!m) {
      i += 1
      continue
    }
    const fenceStr = m[1]
    const fenceChar = fenceStr[0]
    const fenceLen = fenceStr.length
    const rawLang = (m[2] || "").trim().toLowerCase()
    const rawRest = m[3] || ""
    const rest = rawRest.trim()
    const trimmedLeading = effectiveLine.replace(/^[ \t]+/, "")
    const afterOpen = trimmedLeading.slice(fenceLen).trim()
    // Language tag is valid when followed by whitespace/EOL or stray backtick (e.g. ```evaluation`x),
    // never directly by key-value delimiter (e.g. ```SCORE: 85```)
    const lang = rawRest && !/^[ \t`]/.test(rawRest) ? "" : rawLang

    // Inline single-line fence (e.g. ```evaluation SCORE: 85```, ```SCORE: 85```, or ~~~STATUS: HEALTHY~~~)
    // Guard: "~~~evaluation ~~~\nSCORE: 90\n~~~" has empty restInner, so it is a multiline tilde opener, NOT inline.
    const inlineCloseIdx = afterOpen.indexOf(fenceStr)
    if (inlineCloseIdx > 0) {
      const fullInner = afterOpen.slice(0, inlineCloseIdx).trim()
      const restCloseIdx = rest.indexOf(fenceStr)
      const restInner = restCloseIdx >= 0 ? rest.slice(0, restCloseIdx).trim() : ""
      const inlineBody = FENCE_METRIC_LINE_RE.test(fullInner)
        ? fullInner
        : EXPLICIT_EVAL_FENCE_LANGS.has(lang)
          ? restInner
          : fullInner
      if (
        inlineBody.length > 0 &&
        (EXPLICIT_EVAL_FENCE_LANGS.has(lang) ||
          FENCE_METRIC_LINE_RE.test(fullInner) ||
          FENCE_METRIC_LINE_RE.test(restInner))
      ) {
        const trailingAfterClose = afterOpen.slice(inlineCloseIdx + fenceLen).trim()
        const suffixText =
          trailingAfterClose && trailingAfterClose !== "." && trailingAfterClose !== "。"
            ? trailingAfterClose
            : undefined
        blocks.push({
          startLine: i,
          endLine: i,
          lang,
          infoRest: rest,
          body: inlineBody,
          closed: true,
          isInline: true,
          prefixText,
          suffixText,
        })
        i += 1
        continue
      }
      if (fenceChar === "`" || (fenceChar === "~" && afterOpen.slice(inlineCloseIdx + fenceLen).trim().length > 0)) {
        i += 1
        continue
      }
    }

    // CommonMark 4.5: backtick info strings cannot contain backticks unless opening an explicit eval block
    if (fenceChar === "`" && afterOpen.includes("`") && !EXPLICIT_EVAL_FENCE_LANGS.has(lang)) {
      i += 1
      continue
    }

    const openIndent = prefixText !== undefined ? 0 : countExpandedIndent(lines[i])
    const maxCloseIndent = openIndent <= 3 ? 3 : openIndent + 3
    let j = i + 1
    let closed = false
    while (j < n) {
      const s = lines[j].trim()
      if (s.length >= fenceLen && s === fenceChar.repeat(s.length)) {
        const closeIndent = countExpandedIndent(lines[j])
        if (closeIndent <= maxCloseIndent) {
          closed = true
          break
        }
      }
      j += 1
    }
    const endLine = closed ? j : n - 1
    const bodyLines = lines.slice(i + 1, closed ? j : n)
    const body = bodyLines.join("\n")
    blocks.push({
      startLine: i,
      endLine,
      lang,
      infoRest: rest,
      body,
      closed,
      isInline: false,
      prefixText,
    })
    i = closed ? j + 1 : n
  }
  return blocks
}

function isEvaluationFencedBlock(block: FencedBlock): boolean {
  if (EXPLICIT_EVAL_FENCE_LANGS.has(block.lang)) {
    // Guard: an unclosed mid-line prose mention like "Mentioning ```evaluation in prose" with zero metric lines
    // must NOT swallow subsequent narrative to EOF.
    if (
      !block.closed &&
      block.prefixText !== undefined &&
      block.body.trim().length > 0 &&
      !FENCE_METRIC_LINE_RE.test(block.infoRest) &&
      !block.body.split("\n").some((ln) => FENCE_METRIC_LINE_RE.test(ln.trim()))
    ) {
      return false
    }
    return true
  }
  if (!GENERIC_EVAL_FENCE_LANGS.has(block.lang)) return false
  if (FENCE_METRIC_LINE_RE.test(block.infoRest)) return true
  return block.body
    .split("\n")
    .some((ln) => FENCE_METRIC_LINE_RE.test(ln.trim()))
}

/**
 * 🛡️ 具備極致容錯性之五維量規區塊解析器 (O(N) 非跨圍欄單一區塊解析、優先鎖定最後一個明確 evaluation 區塊)
 * 兼容: SCORE: 85, **SCORE**: 85/100, 總分: 85, PACING: 18/20, 時間節奏: 18 等格式
 */
function parseEvaluationBlock(
  text: string,
  fencedBlocks: FencedBlock[]
): {
  score: number | null
  dimensions: AIReviewDimensions | null
  statusTag: string | null
} {
  // 1. 優先鎖定「最後一個」明確標記 evaluation|eval|metrics|score 的非空圍欄區塊
  let lockedBlock: FencedBlock | null = null
  for (let idx = fencedBlocks.length - 1; idx >= 0; idx--) {
    const blk = fencedBlocks[idx]
    if (EXPLICIT_EVAL_FENCE_LANGS.has(blk.lang) && blk.body.trim().length > 0) {
      lockedBlock = blk
      break
    }
  }
  // 2. 次選：最後一個包含明確評分鍵值行的通用圍欄區塊 (如 ```yaml\n總評分: 86...)
  if (!lockedBlock) {
    for (let idx = fencedBlocks.length - 1; idx >= 0; idx--) {
      const blk = fencedBlocks[idx]
      if (isEvaluationFencedBlock(blk) && blk.body.trim().length > 0) {
        lockedBlock = blk
        break
      }
    }
  }

  const targetContent = lockedBlock ? lockedBlock.body : text

  const extractVal = (keyPattern: string, max: number): number | null => {
    // 嚴格防止小數（如 4.8 / 45.8）、四位數年份（如 2026）、異分母（4/5）與時間單位（20 分鐘 / 3 days）誤抓；
    // 同時相容 **SCORE**: 85 與 **SCORE:** 85；且當已鎖定單一圍欄區塊時，絕不回退全文污染
    const reg = new RegExp(
      `(?:^|\\n)[ \\t]*(?:[-*•][ \\t]*)?(?:\\*\\*)?(?:${keyPattern})(?:\\*\\*)?[ \\t]*[:：=＝](?:\\*\\*)?[ \\t]*(?:\\*\\*)?(-?\\d{1,3})(?!\\d|\\.\\d)(?:[ \\t]*(?:\\/[ \\t]*${max}(?!\\d)|分(?!鐘)))?(?:\\*\\*)?[ \\t]*(?=$|\\r?\\n|[#(\\[（])`,
      "i"
    )
    const match = targetContent.match(reg)
    if (!match) return null
    const num = parseInt(match[1], 10)
    return isNaN(num) ? null : Math.max(0, Math.min(max, num))
  }

  let score = extractVal("SCORE|TOTAL_SCORE|TOTAL|OVERALL|總評分|綜合評分|總分|得分|總得分|行程評分|評分|分數", 100)
  const pacing = extractVal("PACING|時間節奏|節奏緩衝", 20)
  const route = extractVal("ROUTE|動線順暢|路線順暢", 20)
  const duration = extractVal("DURATION|停留合理|活動時長", 20)
  const fatigue = extractVal("FATIGUE|體力負荷|體能負荷", 20)
  const timing = extractVal("TIMING|時段契合|營業契合", 20)

  const hasAllDimensions = pacing !== null && route !== null && duration !== null && fatigue !== null && timing !== null

  // 🛡️ 容錯補正：若 AI 未輸出 SCORE 總分，但輸出了全部 5 個維度，自動計算五維總和 (滿分 100)
  if (score === null && hasAllDimensions) {
    score = pacing + route + duration + fatigue + timing
  }

  const statusReg = /(?:^|\n)[ \t]*(?:[-*•][ \t]*)?(?:\*\*)?(?:STATUS|評估狀態)(?:\*\*)?[ \t]*[:：=＝](?:\*\*)?[ \t]*(?:\*\*)?([A-Za-z_\u4e00-\u9fa5]+)/i
  const statusMatch = targetContent.match(statusReg)
  const statusTag = statusMatch ? statusMatch[1].toUpperCase() : null

  return {
    score,
    dimensions: hasAllDimensions ? { pacing, route, duration, fatigue, timing } : null,
    statusTag,
  }
}

/**
 * 🤖 從 AI 審核報告文字萃取評分、五維量規、狀態與警訊快覽
 * 具備三階安全降級防線，徹底杜絕「20 分鐘」與「4.8 顆星」誤抓為評分
 */
export function extractAIReviewHighlights(
  reviewText: string | undefined | null
): AIReviewHighlights {
  if (!reviewText || typeof reviewText !== "string" || !reviewText.trim()) {
    return {
      score: null,
      dimensions: null,
      status: "pending",
      hasWarning: false,
      warningSnippet: null,
      cleanReviewText: "",
    }
  }

  const normalized = reviewText.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n")
  const rawLines = normalized.split(/\r?\n/)
  const fencedBlocks = scanFencedBlocks(rawLines)

  // 標記並移除評估圍欄區塊（非跨圍欄，完整保留良性 text/markdown 圍欄、行中圍欄前綴與正文）
  const removedLineIndices = new Set<number>()
  const protectedLineIndices = new Set<number>()
  const lineReplacements = new Map<number, string>()
  for (const blk of fencedBlocks) {
    if (isEvaluationFencedBlock(blk)) {
      for (let ln = blk.startLine; ln <= blk.endLine; ln++) {
        removedLineIndices.add(ln)
      }
      const retainedParts: string[] = []
      if (blk.prefixText && !STRICT_BARE_EVAL_LINE_RE.test(blk.prefixText.trim())) {
        retainedParts.push(blk.prefixText)
      }
      if (blk.suffixText && !STRICT_BARE_EVAL_LINE_RE.test(blk.suffixText.trim())) {
        retainedParts.push(blk.suffixText)
      }
      if (retainedParts.length > 0) {
        lineReplacements.set(blk.startLine, retainedParts.join(" "))
      }
    } else {
      for (let ln = blk.startLine; ln <= blk.endLine; ln++) {
        protectedLineIndices.add(ln)
      }
    }
  }

  // 若為無圍欄裸寫機器行，僅過濾右側為純分數或狀態枚舉的機器行（保留英文 - **Pacing**: narrative 正文）
  const keptLines: string[] = []
  for (let idx = 0; idx < rawLines.length; idx++) {
    if (removedLineIndices.has(idx)) {
      const replacement = lineReplacements.get(idx)
      if (replacement !== undefined) {
        keptLines.push(replacement)
      }
      continue
    }
    const line = rawLines[idx]
    if (!protectedLineIndices.has(idx) && STRICT_BARE_EVAL_LINE_RE.test(line.trim())) {
      continue
    }
    keptLines.push(line)
  }
  const cleanReviewText = keptLines.join("\n").trim()

  const lines = cleanReviewText.split("\n").map((l) => l.trim()).filter(Boolean)

  let warningSnippet: string | null = null
  let hasWarning = false

  // 0. 尚未安排景點專用友善快覽
  if (normalized.includes("尚未安排任何景點") || normalized.includes("尚未安排景點")) {
    return {
      score: null,
      dimensions: null,
      status: "pending",
      hasWarning: false,
      warningSnippet: "當天尚未安排景點藍圖，請先添加行程點",
      cleanReviewText,
    }
  }

  // 1. 搜尋警訊 (如: ⚠️, 🚨, 注意事項, 警示, 擁擠)
  for (const line of lines) {
    if (!warningSnippet && (/^[⚠️🚨❗]/.test(line) || /注意|警訊|提醒|擁擠/.test(line))) {
      hasWarning = true
      const cleanLine = line.replace(/^[⚠️🚨❗\s:：]+/, "").trim()
      warningSnippet = cleanLine.length > 45 ? `${cleanLine.slice(0, 45)}...` : cleanLine
    }
  }

  // 2. 第一階防禦：優先解析結構化機器標籤區塊 (非跨圍欄單一區塊鎖定；無圍欄時排除良性非評估代碼塊防污染)
  const unprotectedText = rawLines
    .filter((_, idx) => !protectedLineIndices.has(idx))
    .join("\n")
  const parsedBlock = parseEvaluationBlock(unprotectedText, fencedBlocks)
  let score: number | null = parsedBlock.score
  const dimensions: AIReviewDimensions | null = parsedBlock.dimensions

  // 3. 第二階防禦：若無機器區塊，採用嚴格關鍵字特徵掃描 (強制排除「分鐘/分車程/秒」、時刻「22:00」、小數「4.8」、四位數年份與非 /100 異分母如 4/5)
  if (score === null) {
    for (const line of lines) {
      if (score !== null) break
      // 必須包含明確的評分語境，且數字後方絕非時間單位（分鐘/分車程/minutes/hours/days）、時刻（22:00）、小數點或非 /100 異分母
      if (/(?:評分|綜合評分|總分|得分|score)/i.test(line)) {
        const scoreMatch = line.match(
          /(?:評分|綜合評分|總分|得分|score)[^\d]*(\d{1,3})(?!\d|\.\d|\s*[:：]\d|\s*分[鐘車路步])(?:\s*(?:分|\/\s*100(?!\d)))?(?!\s*\/|\s*鐘|\s*秒|\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours|day|days)\b)/i
        )
        if (scoreMatch) {
          const parsed = parseInt(scoreMatch[1], 10)
          if (parsed >= 0 && parsed <= 100) {
            score = parsed
          }
        }
      }
    }
  }

  // 4. 語意嚴格鎖定 (Zero-Semantic-Mismatch)
  let status: AIReviewHighlights["status"] = "pending"
  if (score !== null) {
    if (score >= 85) status = "excellent"
    else if (score >= 70) status = "good"
    else status = "needs_attention"
  } else if (parsedBlock.statusTag) {
    if (parsedBlock.statusTag.includes("HEALTHY") || parsedBlock.statusTag.includes("EXCELLENT")) status = "excellent"
    else if (parsedBlock.statusTag.includes("WARNING") || parsedBlock.statusTag.includes("CRITICAL")) status = "needs_attention"
    else status = "good"
  } else {
    status = hasWarning ? "needs_attention" : "pending"
  }

  return {
    score,
    dimensions,
    status,
    hasWarning,
    warningSnippet,
    cleanReviewText,
  }
}

const CURRENCY_CODE_ALIASES: Record<string, string> = {
  NTD: "TWD",
  RMB: "CNY",
}

// Longer/multi-char currency symbols MUST appear before single-char symbols (e.g. NT$ before $)
const CURRENCY_SYMBOL_PREFIXES: Array<[string, string]> = [
  ["NT$", "TWD"],
  ["TW$", "TWD"],
  ["US$", "USD"],
  ["HK$", "HKD"],
  ["SG$", "SGD"],
  ["S$", "SGD"],
  ["AU$", "AUD"],
  ["A$", "AUD"],
  ["CA$", "CAD"],
  ["C$", "CAD"],
  ["NZ$", "NZD"],
  ["CN¥", "CNY"],
  ["CN￥", "CNY"],
  ["JP¥", "JPY"],
  ["JP￥", "JPY"],
  ["¥", "JPY"],
  ["￥", "JPY"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["₩", "KRW"],
  ["฿", "THB"],
  ["₫", "VND"],
  ["₱", "PHP"],
  ["₹", "INR"],
  ["$", "USD"],
]

const CURRENCY_SYMBOL_SUFFIXES: Array<[string, string]> = [
  ["¥", "JPY"],
  ["￥", "JPY"],
  ["円", "JPY"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["₩", "KRW"],
  ["원", "KRW"],
  ["฿", "THB"],
  ["₫", "VND"],
  ["₱", "PHP"],
  ["₹", "INR"],
]

const STRICT_COST_NUMBER_RE = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/

function normalizeCostInputChars(input: string): string {
  return input
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\uFF0C/g, ",")
    .replace(/\uFF0E/g, ".")
    .replace(/[\uFF0D\u2212]/g, "-")
    .replace(/\uFF0B/g, "+")
    .replace(/\u3000/g, " ")
    .trim()
}

function resolveKnownCurrencyCode(token: string): string | null {
  const upper = token.trim().toUpperCase()
  if (!upper) return null
  if (Object.prototype.hasOwnProperty.call(CURRENCY_CODE_ALIASES, upper)) {
    return CURRENCY_CODE_ALIASES[upper]
  }
  if (Object.prototype.hasOwnProperty.call(FIAT_TO_COUNTRY, upper)) {
    return upper
  }
  return null
}

/**
 * 🛡️ 共用容錯金額與內嵌幣別解析器
 * 支援千分位逗號 ("1,200"、"28,000")、內嵌幣別代碼 ("1500 THB"、"THB 1,500") 與常見符號 ("¥1,500"、"NT$300"、"$20")，
 * 同時安全保留免費/區間等非單一數值文字 ("免費"、"1,000~2,000"、"1000-2000") 不誤拆。
 */
export function parseCostAmount(
  rawAmount: string | number | undefined | null,
  explicitCurrency?: string | null,
  defaultCurrency = "JPY"
): ParsedCostAmount {
  const fallbackCurr = String(defaultCurrency || "JPY").trim().toUpperCase() || "JPY"
  const explicitCurr =
    explicitCurrency !== undefined && explicitCurrency !== null && String(explicitCurrency).trim() !== ""
      ? String(explicitCurrency).trim().toUpperCase()
      : ""

  const emptyResult: ParsedCostAmount = {
    amount: null,
    currency: explicitCurr || fallbackCurr,
    extractedCurrency: null,
    isNegative: false,
    normalizedAmount: null,
  }

  if (typeof rawAmount === "number") {
    if (!Number.isFinite(rawAmount)) return emptyResult
    const normalizedNum = Object.is(rawAmount, -0) ? 0 : rawAmount
    return {
      amount: normalizedNum,
      currency: explicitCurr || fallbackCurr,
      extractedCurrency: null,
      isNegative: normalizedNum < 0,
      normalizedAmount: String(normalizedNum),
    }
  }

  if (rawAmount === undefined || rawAmount === null) {
    return emptyResult
  }

  const text = normalizeCostInputChars(String(rawAmount))
  if (!text) return emptyResult

  // Capture optional leading sign before symbol/code so "-$20" / "-¥1,500" / "-NT$300" are recognized as negative
  let leadingSign = ""
  let working = text
  if (working.startsWith("-") || working.startsWith("+")) {
    leadingSign = working[0]
    working = working.slice(1).trim()
  }

  let extractedCurrency: string | null = null

  // 1. Prefix currency symbol (case-insensitive for multi-char prefixes like NT$, US$)
  const upperWorking = working.toUpperCase()
  for (const [sym, code] of CURRENCY_SYMBOL_PREFIXES) {
    if (upperWorking.startsWith(sym)) {
      extractedCurrency = code
      working = working.slice(sym.length).trim()
      break
    }
  }

  // 2. Prefix 3-letter ISO currency code (e.g. "THB 1,500", "JPY1500", "NTD 300")
  if (!extractedCurrency) {
    const prefixCodeMatch = working.match(/^([A-Za-z]{3})(?:\s+|(?=[+-]?[\d.]))(.*)$/)
    if (prefixCodeMatch) {
      const resolved = resolveKnownCurrencyCode(prefixCodeMatch[1])
      if (resolved) {
        extractedCurrency = resolved
        working = prefixCodeMatch[2].trim()
      }
    }
  }

  // 3. Suffix currency symbol (e.g. "1,500円", "1500¥", "50€", or matching redundant suffix like "¥1,500円")
  for (const [sym, code] of CURRENCY_SYMBOL_SUFFIXES) {
    if (working.endsWith(sym)) {
      if (extractedCurrency && extractedCurrency !== code) {
        return emptyResult
      }
      extractedCurrency = code
      working = working.slice(0, -sym.length).trim()
      break
    }
  }

  // 4. Suffix 3-letter ISO currency code (e.g. "1500 THB", "1,500THB", "300 NTD", or redundant matching "¥1,500 JPY" / "NT$300 TWD")
  const suffixCodeMatch = working.match(/^(.*\d)\s*([A-Za-z]{3})$/)
  if (suffixCodeMatch) {
    const resolved = resolveKnownCurrencyCode(suffixCodeMatch[2])
    if (resolved) {
      if (extractedCurrency && extractedCurrency !== resolved) {
        return emptyResult
      }
      extractedCurrency = resolved
      working = suffixCodeMatch[1].trim()
    }
  }

  // Combine leading sign if working does not already have a sign (reject double signs like "--500")
  let numericCandidate = working
  if (leadingSign) {
    if (numericCandidate.startsWith("-") || numericCandidate.startsWith("+")) {
      return emptyResult
    }
    numericCandidate = `${leadingSign}${numericCandidate}`
  }

  if (!STRICT_COST_NUMBER_RE.test(numericCandidate)) {
    return emptyResult
  }

  const stripped = numericCandidate.replace(/,/g, "")
  const parsedNum = Number(stripped)
  if (!Number.isFinite(parsedNum)) {
    return emptyResult
  }

  const isNegative = parsedNum < 0
  const normalizedNum = Object.is(parsedNum, -0) ? 0 : parsedNum
  let normalizedAmount = stripped.startsWith("+") ? stripped.slice(1) : stripped
  if (normalizedNum === 0 && normalizedAmount.startsWith("-")) {
    normalizedAmount = normalizedAmount.slice(1)
  }

  return {
    amount: normalizedNum,
    currency: extractedCurrency || explicitCurr || fallbackCurr,
    extractedCurrency,
    isNegative,
    normalizedAmount,
  }
}

/**
 * 🛡️ 容錯清洗金額字串，防止千分位逗號引發 NaN
 * 支援多幣別分組統計，自動隔離主幣別總額
 */
export function calculateDayCostsSummary(
  costs: Array<{ amount?: string | number; currency?: string }> | undefined | null,
  defaultCurrency = "JPY"
): CostSummary {
  const normalizedDefault = String(defaultCurrency || "JPY").trim().toUpperCase() || "JPY"
  if (!costs || !Array.isArray(costs) || costs.length === 0) {
    return {
      primaryTotal: 0,
      primaryCurrency: normalizedDefault,
      hasMultipleCurrencies: false,
    }
  }

  const totalsByCurrency: Record<string, number> = {}

  for (const c of costs) {
    if (!c) continue
    const parsed = parseCostAmount(c.amount, c.currency, normalizedDefault)
    if (parsed.amount !== null && parsed.amount > 0) {
      totalsByCurrency[parsed.currency] = (totalsByCurrency[parsed.currency] || 0) + parsed.amount
    }
  }

  const currencies = Object.keys(totalsByCurrency)
  if (currencies.length === 0) {
    return {
      primaryTotal: 0,
      primaryCurrency: normalizedDefault,
      hasMultipleCurrencies: false,
    }
  }

  const primaryCurrency = totalsByCurrency[normalizedDefault] !== undefined
    ? normalizedDefault
    : currencies[0]

  return {
    primaryTotal: totalsByCurrency[primaryCurrency],
    primaryCurrency,
    hasMultipleCurrencies: currencies.length > 1,
  }
}

/**
 * 🛡️ 嚴格對齊 Day 0 + Day 1 去重合併清單進度計算
 */
export function calculateChecklistProgress(
  rawDayChecklists: unknown,
  day: number
): ChecklistProgress {
  if (!rawDayChecklists || typeof rawDayChecklists !== "object") {
    return { completed: 0, total: 0 }
  }

  const store = rawDayChecklists as Record<string, unknown>
  let items: ChecklistItem[] = []

  if (day === 1) {
    const raw0 = store[0] !== undefined ? store[0] : store["0"]
    const raw1 = store[1] !== undefined ? store[1] : store["1"]
    const d0 = Array.isArray(raw0) ? (raw0 as ChecklistItem[]) : []
    const d1 = Array.isArray(raw1) ? (raw1 as ChecklistItem[]) : []
    const map = new Map<string, ChecklistItem>()
    ;[...d0, ...d1].forEach((item) => {
      if (item && item.id) {
        map.set(item.id, item)
      }
    })
    items = Array.from(map.values())
  } else {
    const rawItems = store[day] !== undefined ? store[day] : store[String(day)]
    items = Array.isArray(rawItems) ? (rawItems as ChecklistItem[]) : []
  }

  if (!Array.isArray(items)) {
    return { completed: 0, total: 0 }
  }

  type LegacyChecklistProps = ChecklistItem & {
    is_completed?: boolean
    completed?: boolean
  }

  const total = items.length
  const completed = items.filter((i) => {
    if (!i) return false
    const item = i as LegacyChecklistProps
    return Boolean(item.checked) || Boolean(item.is_completed) || Boolean(item.completed)
  }).length

  return { completed, total }
}
