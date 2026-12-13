import { setWorkerUrl } from "maplibre-gl"

/**
 * 🛡️ Physical Versioned Worker Filename Defense (MapLibre #9268 + Serwist Precache)
 * Uses a physical versioned filename (/maplibre/maplibre-gl-worker-<version>.mjs)
 * instead of a ?v= query parameter:
 * - Prevents main/worker struct mismatch (_mult crash) during Cloudflare 4h /sw.js cache & skipWaiting transitions
 * - Guarantees 100% Serwist PrecacheRoute offline hits (Serwist only ignores utm_* / fbclid queries)
 * - Inlined via next.config.mjs env (NEXT_PUBLIC_MAPLIBRE_VERSION) so maplibre-gl/package.json is never bundled into client chunks
 */
const FALLBACK_MAPLIBRE_VERSION = "6.22.0"

export const MAPLIBRE_WORKER_VERSION = String(
    process.env.NEXT_PUBLIC_MAPLIBRE_VERSION || FALLBACK_MAPLIBRE_VERSION
).replace(/[^0-9A-Za-z._-]/g, "")
export const MAPLIBRE_WORKER_FILENAME = `maplibre-gl-worker-${MAPLIBRE_WORKER_VERSION}.mjs`
export const MAPLIBRE_WORKER_URL = `/maplibre/${MAPLIBRE_WORKER_FILENAME}`

export function configureMapLibreWorker(): void {
    if (typeof window === "undefined") return
    setWorkerUrl(MAPLIBRE_WORKER_URL)
}
