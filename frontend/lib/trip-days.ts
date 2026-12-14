export const MAX_TRIP_DAYS = 365

export interface TripDaysSource {
    start_date?: string | null
    end_date?: string | null
    total_days?: number | null
    days?: ReadonlyArray<unknown> | number | null
    items?: ReadonlyArray<unknown> | null
    daily_locations?: Record<string, unknown> | ReadonlyArray<unknown> | null
}

const YMD_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/
const POSITIVE_INT_KEY_RE = /^[1-9]\d*$/

/**
 * Safely parse a `YYYY-MM-DD` (or ISO timestamp prefix) into a local midnight Date.
 * Guards against malformed strings and JS silent rollover (e.g. `2026-02-31` -> `2026-03-03`).
 */
export function parseLocalYmd(dateStr?: string | null): Date | null {
    if (typeof dateStr !== "string") return null
    const raw = dateStr.trim().split("T")[0].split(" ")[0]
    const match = YMD_RE.exec(raw)
    if (!match) return null

    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return null

    const dt = new Date(year, month - 1, day)
    if (
        Number.isNaN(dt.getTime()) ||
        dt.getFullYear() !== year ||
        dt.getMonth() !== month - 1 ||
        dt.getDate() !== day
    ) {
        return null
    }
    return dt
}

/**
 * Format a local Date into `YYYY-MM-DD` without UTC timezone shift.
 */
export function formatLocalYmd(date: Date): string {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, "0")
    const d = String(date.getDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
}

/**
 * Add calendar days to a local Date safely without mutating the input.
 */
export function addDaysLocal(base: Date, offset: number): Date {
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset)
}

/**
 * Compute exact calendar day difference (`end - start`) via UTC timestamps.
 * Immune to spring (23h) and autumn (25h) DST transitions.
 */
export function diffDaysLocal(start: Date, end: Date): number {
    const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())
    const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate())
    return Math.round((endUtc - startUtc) / 86_400_000)
}

function clampTotalDays(value: number): number {
    if (!Number.isFinite(value) || value < 1) return 1
    return Math.min(MAX_TRIP_DAYS, Math.floor(value))
}

function getDateSpanDays(source?: TripDaysSource | null): number {
    if (!source) return 0
    const start = parseLocalYmd(source.start_date)
    const end = parseLocalYmd(source.end_date)
    if (!start || !end) return 0
    const span = diffDaysLocal(start, end) + 1
    return clampTotalDays(Math.max(1, span))
}

function getMaxActivityDay(source?: TripDaysSource | null): number | null {
    if (!source) return null
    let hasStructure = false
    let maxDay = 0

    if (Array.isArray(source.days)) {
        hasStructure = true
        for (const raw of source.days) {
            if (!raw || typeof raw !== "object") continue
            const d = raw as { day?: unknown; day_number?: unknown }
            const candidate = d.day ?? d.day_number
            if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 1) {
                maxDay = Math.max(maxDay, Math.floor(candidate))
            }
        }
    } else if (typeof source.days === "number" && Number.isFinite(source.days) && source.days >= 1) {
        hasStructure = true
        maxDay = Math.max(maxDay, Math.floor(source.days))
    }

    if (Array.isArray(source.items)) {
        hasStructure = true
        for (const raw of source.items) {
            if (!raw || typeof raw !== "object") continue
            const it = raw as { day_number?: unknown; day?: unknown }
            const candidate = it.day_number ?? it.day
            if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 1) {
                maxDay = Math.max(maxDay, Math.floor(candidate))
            }
        }
    }

    return hasStructure ? maxDay : null
}

function getDailyLocationsMaxDay(source?: TripDaysSource | null): number {
    if (!source || !source.daily_locations) return 0
    const locs = source.daily_locations
    if (Array.isArray(locs)) {
        return locs.length > 0 ? locs.length : 0
    }
    if (typeof locs === "object") {
        let maxKey = 0
        for (const key of Object.keys(locs)) {
            if (POSITIVE_INT_KEY_RE.test(key)) {
                const parsed = Number(key)
                if (Number.isSafeInteger(parsed) && parsed >= 1) {
                    maxKey = Math.max(maxKey, parsed)
                }
            }
        }
        return maxKey
    }
    return 0
}

function getExplicitTotalDays(source?: TripDaysSource | null): number {
    if (!source) return 0
    const raw = source.total_days
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 1) {
        return Math.floor(raw)
    }
    return 0
}

/**
 * Single Source of Truth for resolving a trip's total day count (`1..365`).
 *
 * Safety-Net Contract:
 * 1. When explicit `start_date` and `end_date` exist (`effectiveDates > 0`),
 *    returns `Math.max(1, effectiveDates, effectiveActivities)` clamped to `MAX_TRIP_DAYS`,
 *    deliberately EXCLUDING `daily_locations` / stale `total_days` so 0ms optimistic
 *    trip shortening in `ItineraryView` never gets stuck on stale keys.
 * 2. Only when `effectiveDates === 0` (draft trips without both dates) does it consult
 *    positive integer `daily_locations` keys and `total_days`.
 * 3. Floors at `1` (never defaults to `7`) and caps at `MAX_TRIP_DAYS` (`365`).
 */
export function resolveTripTotalDays(
    primary?: TripDaysSource | null,
    fallback?: TripDaysSource | null
): number {
    const primaryDates = getDateSpanDays(primary)
    const effectiveDates = primaryDates > 0 ? primaryDates : getDateSpanDays(fallback)

    const primaryActivityMax = getMaxActivityDay(primary)
    const fallbackActivityMax = primaryActivityMax === null ? getMaxActivityDay(fallback) : null
    const effectiveActivities = primaryActivityMax ?? fallbackActivityMax ?? 0

    if (effectiveDates > 0) {
        return clampTotalDays(Math.max(1, effectiveDates, effectiveActivities))
    }

    const primaryHasDailyLocations = primary?.daily_locations != null
    const dailyLocationsMax = primaryHasDailyLocations
        ? getDailyLocationsMaxDay(primary)
        : getDailyLocationsMaxDay(fallback)
    const explicitTotalDays = getExplicitTotalDays(primary) || getExplicitTotalDays(fallback)

    return clampTotalDays(Math.max(1, effectiveActivities, dailyLocationsMax, explicitTotalDays))
}

/**
 * Clamp any proposed day number into `[1, safeTotalDays]`.
 */
export function clampTripDay(day: number | undefined | null, totalDays: number): number {
    const safeTotal = clampTotalDays(totalDays)
    const raw = typeof day === "number" && Number.isFinite(day) ? Math.floor(day) : 1
    return Math.min(safeTotal, Math.max(1, raw))
}
