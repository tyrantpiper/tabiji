import { setWorkerUrl } from "maplibre-gl"

/**
 * 🛡️ Physical Versioned Worker Filename Defense (MapLibre #9268 + Serwist Precache)
 * Uses a physical versioned filename (/maplibre/maplibre-gl-worker-<version>.mjs)
 * instead of a ?v= query parameter:
 * - Prevents main/worker struct mismatch (_mult crash) during Cloudflare 4h /sw.js cache & skipWaiting transitions
 * - Guarantees 100% Serwist PrecacheRoute offline hits (Serwist only ignores utm_* / fbclid queries)
 * - Inlined via next.config.mjs env (NEXT_PUBLIC_MAPLIBRE_VERSION) so maplibre-gl/package.json is never bundled into client chunks
 */
const FALLBACK_MAPLIBRE_VERSION = "6.23.1"
const MAX_MAPLIBRE_VERSION_LEN = 64
const SAFE_MAPLIBRE_VERSION_RE =
    /^[0-9]+(?:\.[0-9]+){1,2}(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/

export function resolveMapLibreWorkerVersion(rawVersion: string | undefined): string {
    const trimmed = String(rawVersion ?? "").trim()
    return trimmed.length <= MAX_MAPLIBRE_VERSION_LEN &&
        SAFE_MAPLIBRE_VERSION_RE.test(trimmed) &&
        !trimmed.includes("..")
        ? trimmed
        : FALLBACK_MAPLIBRE_VERSION
}

export const MAPLIBRE_WORKER_VERSION = resolveMapLibreWorkerVersion(
    process.env.NEXT_PUBLIC_MAPLIBRE_VERSION
)
export const MAPLIBRE_WORKER_FILENAME = `maplibre-gl-worker-${MAPLIBRE_WORKER_VERSION}.mjs`
export const MAPLIBRE_WORKER_URL = `/maplibre/${MAPLIBRE_WORKER_FILENAME}`

export function configureMapLibreWorker(): void {
    if (typeof window === "undefined") return
    setWorkerUrl(MAPLIBRE_WORKER_URL)
}
