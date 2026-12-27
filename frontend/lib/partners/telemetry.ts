import type { PartnerLanguage } from "./types"

export type PartnerTelemetryEvent =
  | "page_view"
  | "map_interact"
  | "alley_step"
  | "offer_open"
  | "rx_open"
  | "rx_save"
  | "taxi_open"
  | "order_open"
  | "nav_click"
  | "ig_click"
  | "share_click"
  | "claim_click"

const PRODUCTION_HOSTS = new Set(["tabijiapp.com", "www.tabijiapp.com"])
const ALLOWED_LANGS = new Set<PartnerLanguage>(["zh", "en", "ja", "ko"])
const SLUG_REGEX = /^[a-z0-9-]{1,32}$/
const TARGET_REGEX = /^[a-zA-Z0-9_-]{0,32}$/
const SID_REGEX = /^[a-f0-9]{16}$/

export const PARTNER_TELEMETRY_SID_KEY = "tabiji_pt_sid"

let inMemorySid: string | null = null

export function __resetPartnerTelemetryForTesting(): void {
  inMemorySid = null
}

function generatePartnerSessionId(): string {
  try {
    if (
      typeof globalThis !== "undefined" &&
      globalThis.crypto &&
      typeof globalThis.crypto.getRandomValues === "function"
    ) {
      const bytes = new Uint8Array(8)
      globalThis.crypto.getRandomValues(bytes)
      let hex = ""
      for (let i = 0; i < bytes.length; i += 1) {
        hex += bytes[i].toString(16).padStart(2, "0")
      }
      if (SID_REGEX.test(hex)) {
        return hex
      }
    }
  } catch {
    // Fall back to Math.random below
  }
  let fallback = ""
  for (let i = 0; i < 16; i += 1) {
    fallback += Math.floor(Math.random() * 16).toString(16)
  }
  return fallback
}

export function getPartnerSessionId(): string {
  if (typeof window !== "undefined") {
    try {
      const stored = window.sessionStorage.getItem(PARTNER_TELEMETRY_SID_KEY)
      if (typeof stored === "string" && SID_REGEX.test(stored)) {
        inMemorySid = stored
        return stored
      }
      if (stored !== null) {
        const regenerated = generatePartnerSessionId()
        inMemorySid = regenerated
        try {
          window.sessionStorage.setItem(PARTNER_TELEMETRY_SID_KEY, regenerated)
        } catch {
          // Keep in-memory fallback when sessionStorage write is blocked
        }
        return regenerated
      }
    } catch {
      // sessionStorage read blocked in Safari Private Mode / sandboxed IAB
    }
  }

  if (inMemorySid && SID_REGEX.test(inMemorySid)) {
    return inMemorySid
  }

  const fresh = generatePartnerSessionId()
  inMemorySid = fresh

  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(PARTNER_TELEMETRY_SID_KEY, fresh)
    } catch {
      // Keep in-memory fallback when sessionStorage write is blocked
    }
  }

  return fresh
}

export function trackPartnerEvent(
  slug: string,
  event: PartnerTelemetryEvent,
  lang: PartnerLanguage,
  target?: string
): void {
  if (typeof window === "undefined") return

  const hostname = window.location?.hostname?.toLowerCase() || ""
  if (!PRODUCTION_HOSTS.has(hostname)) {
    return
  }

  if (!SLUG_REGEX.test(slug)) {
    return
  }

  const safeLang: PartnerLanguage = ALLOWED_LANGS.has(lang) ? lang : "zh"
  const safeTarget =
    typeof target === "string" && TARGET_REGEX.test(target) ? target : ""
  const sid = getPartnerSessionId()

  const fetchImpl =
    typeof globalThis !== "undefined" && typeof globalThis.fetch === "function"
      ? globalThis.fetch
      : undefined
  if (!fetchImpl) return

  fetchImpl("/api/pt/event", {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      slug,
      event,
      lang: safeLang,
      target: safeTarget,
      sid,
    }),
  }).catch(() => {})
}
