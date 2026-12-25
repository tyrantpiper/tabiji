/**
 * Clipboard copy helper for /pt/[slug] partner portal cards.
 * - Uses modern `navigator.clipboard.writeText` when available and surfaces real rejection
 *   (never shows false "Copied" feedback if IAB/browser explicitly denies permission).
 * - Falls back to temporary off-screen `<textarea>` + `document.execCommand("copy")` ONLY
 *   when `navigator.clipboard.writeText` is unavailable in legacy WebViews.
 * - Strictly avoids `try/finally` (AD-315 React Compiler compatibility).
 */
export async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof text !== "string" || text.length === 0) return false

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false)
  }

  if (
    typeof document === "undefined" ||
    !document.body ||
    typeof document.execCommand !== "function"
  ) {
    return false
  }

  try {
    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.top = "-9999px"
    textarea.style.left = "-9999px"
    textarea.style.opacity = "0"
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const copied = Boolean(document.execCommand("copy"))
    textarea.remove()
    return copied
  } catch {
    return false
  }
}
