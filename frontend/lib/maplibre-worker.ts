import { setWorkerUrl } from "maplibre-gl"
import maplibrePkg from "maplibre-gl/package.json"

/**
 * 🛡️ Physical Versioned Worker Filename Defense (MapLibre #9268 + Serwist Precache)
 * Uses a physical versioned filename (/maplibre/maplibre-gl-worker-<version>.mjs)
 * instead of a ?v= query parameter:
 * - Prevents main/worker struct mismatch (_mult crash) during Cloudflare 4h /sw.js cache & skipWaiting transitions
 * - Guarantees 100% Serwist PrecacheRoute offline hits (Serwist only ignores utm_* / fbclid queries)
 */
export const MAPLIBRE_WORKER_VERSION = String(maplibrePkg.version || "").replace(/[^0-9A-Za-z._-]/g, "")
export const MAPLIBRE_WORKER_FILENAME = `maplibre-gl-worker-${MAPLIBRE_WORKER_VERSION}.mjs`
export const MAPLIBRE_WORKER_URL = `/maplibre/${MAPLIBRE_WORKER_FILENAME}`

export function configureMapLibreWorker(): void {
    if (typeof window === "undefined") return
    setWorkerUrl(MAPLIBRE_WORKER_URL)
}
