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
    }),
  }).catch(() => {})
}
