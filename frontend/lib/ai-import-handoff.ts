/**
 * Single-consume sessionStorage handoff for cross-view `ai-import-itinerary` delivery.
 * Eliminates the 3.5s stealth-preheat mount race when triggering import from non-itinerary tabs
 * while remaining completely safe under Safari Private Browsing / restricted iframe storage errors.
 */

export const PENDING_AI_IMPORT_STORAGE_KEY = "tabiji_pending_ai_import_content"
const PENDING_AI_IMPORT_TTL_MS = 60_000
export const MAX_PENDING_AI_IMPORT_CHARS = 100_000

export function stashPendingAiImport(content: string): void {
    if (typeof window === "undefined") return
    const trimmed = typeof content === "string" ? content.trim() : ""
    if (!trimmed) return
    try {
        window.sessionStorage.setItem(
            PENDING_AI_IMPORT_STORAGE_KEY,
            JSON.stringify({
                content: trimmed.slice(0, MAX_PENDING_AI_IMPORT_CHARS),
                ts: Date.now(),
            })
        )
    } catch {
        // Safari Private Browsing / restricted iframe: ignore gracefully
    }
}

export function clearPendingAiImport(): void {
    if (typeof window === "undefined") return
    try {
        window.sessionStorage.removeItem(PENDING_AI_IMPORT_STORAGE_KEY)
    } catch {
        // ignore storage errors
    }
}

export function consumePendingAiImport(): string | null {
    if (typeof window === "undefined") return null
    try {
        const raw = window.sessionStorage.getItem(PENDING_AI_IMPORT_STORAGE_KEY)
        if (!raw) return null
        window.sessionStorage.removeItem(PENDING_AI_IMPORT_STORAGE_KEY)
        try {
            const parsed = JSON.parse(raw) as { content?: unknown; ts?: unknown }
            if (typeof parsed?.content === "string" && parsed.content.trim()) {
                if (typeof parsed.ts === "number" && Date.now() - parsed.ts > PENDING_AI_IMPORT_TTL_MS) {
                    return null
                }
                return parsed.content.trim().slice(0, MAX_PENDING_AI_IMPORT_CHARS)
            }
        } catch {
            if (raw.trim()) return raw.trim().slice(0, MAX_PENDING_AI_IMPORT_CHARS)
        }
        return null
    } catch {
        return null
    }
}
