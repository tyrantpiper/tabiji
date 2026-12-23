"use client"

import { create } from 'zustand'
import { get as idbGet, set as idbSet } from 'idb-keyval'

/**
 * Offline-First Public Holiday Store
 * ----------------------------------
 * - L1 Zustand in-memory cache + L2 per-key `idb-keyval` (`tabiji_holidays_v1_${year}_${code}`, 30d TTL)
 * - Deliberately avoids Zustand async `persist` middleware to prevent cold-start hydration races
 * - Bare `globalThis.fetch` with `credentials: 'omit'` (zero Authorization header, zero guest bootstrap)
 * - 5000ms AbortController timeout + In-Flight Singleflight dedup + 60s failure cooldown + Stale-While-Offline
 * - Fail-silent on Safari private mode / IndexedDB quota errors
 */

export const MIN_HOLIDAY_YEAR = 2020
export const MAX_HOLIDAY_YEAR = 2035
export const HOLIDAY_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days (supported countries)
export const HOLIDAY_UNSUPPORTED_TTL_MS = 24 * 60 * 60 * 1000 // 1 day (supported: false parity with edge/API max-age=86400)
export const HOLIDAY_FAILURE_COOLDOWN_MS = 60 * 1000 // 60 seconds
export const HOLIDAY_FETCH_TIMEOUT_MS = 5000 // 5 seconds

const COUNTRY_SPEC_RE = /^[A-Z]{2}(?:-[A-Z0-9]{1,8})?$/
const IDB_KEY_PREFIX = 'tabiji_holidays_v1_'

export interface PublicHoliday {
    date: string
    local_name: string
    name: string
    display_name_zh: string
    display_name_en: string
    is_global: boolean
}

export interface HolidayCacheEntry {
    year: number
    countrySpec: string
    supported: boolean
    holidays: PublicHoliday[]
    fetchedAt: number
}

interface HolidayStoreState {
    cache: Record<string, HolidayCacheEntry>
    setEntry: (key: string, entry: HolidayCacheEntry) => void
    clearAll: () => void
}

const inFlightRequests = new Map<string, Promise<PublicHoliday[]>>()
const failedUntilMap = new Map<string, number>()

export const useHolidayStore = create<HolidayStoreState>()((set) => ({
    cache: {},
    setEntry: (key, entry) =>
        set((state) => ({
            cache: {
                ...state.cache,
                [key]: entry,
            },
        })),
    clearAll: () => set({ cache: {} }),
}))

export function buildHolidayCacheKey(year: number, countrySpec: string): string {
    return `${year}_${countrySpec.trim().toUpperCase()}`
}

export function normalizeCountrySpec(rawSpec?: string | null): string | null {
    if (!rawSpec || typeof rawSpec !== 'string') return null
    const upper = rawSpec.trim().toUpperCase()
    if (!COUNTRY_SPEC_RE.test(upper)) return null
    return upper
}

export function getHolidayDisplayName(holiday: PublicHoliday, lang: string): string {
    if (lang === 'en') {
        return holiday.display_name_en || holiday.name || holiday.local_name
    }
    return holiday.display_name_zh || holiday.local_name || holiday.name
}

function isValidPublicHoliday(item: unknown): item is PublicHoliday {
    if (!item || typeof item !== 'object') return false
    const rec = item as Record<string, unknown>
    return (
        typeof rec.date === 'string' &&
        rec.date.length >= 10 &&
        typeof rec.name === 'string' &&
        typeof rec.local_name === 'string'
    )
}

function isValidCacheEntry(val: unknown): val is HolidayCacheEntry {
    if (!val || typeof val !== 'object') return false
    const rec = val as Record<string, unknown>
    return (
        typeof rec.year === 'number' &&
        typeof rec.countrySpec === 'string' &&
        typeof rec.supported === 'boolean' &&
        typeof rec.fetchedAt === 'number' &&
        Number.isFinite(rec.fetchedAt) &&
        Array.isArray(rec.holidays) &&
        rec.holidays.every(isValidPublicHoliday)
    )
}

async function safeIdbGet(key: string): Promise<HolidayCacheEntry | null> {
    try {
        if (typeof indexedDB === 'undefined') return null
        const raw = await idbGet<unknown>(`${IDB_KEY_PREFIX}${key}`)
        return isValidCacheEntry(raw) ? raw : null
    } catch {
        return null
    }
}

async function safeIdbSet(key: string, entry: HolidayCacheEntry): Promise<void> {
    try {
        if (typeof indexedDB === 'undefined') return
        await idbSet(`${IDB_KEY_PREFIX}${key}`, entry)
    } catch {
        // Safari private mode / opaque-origin iframe / storage quota fail-silent
    }
}

function getEntryTtlMs(entry: HolidayCacheEntry): number {
    return entry.supported ? HOLIDAY_TTL_MS : HOLIDAY_UNSUPPORTED_TTL_MS
}

/**
 * Ensure public holidays for `(year, countrySpec)` are loaded into L1 Zustand store.
 * Returns PublicHoliday[] (empty array on unsupported country, out-of-range year, or offline miss).
 */
export async function ensureHolidays(
    year: number,
    countrySpec?: string | null
): Promise<PublicHoliday[]> {
    if (!Number.isInteger(year) || year < MIN_HOLIDAY_YEAR || year > MAX_HOLIDAY_YEAR) {
        return []
    }
    const spec = normalizeCountrySpec(countrySpec)
    if (!spec) {
        return []
    }

    const key = buildHolidayCacheKey(year, spec)
    const now = Date.now()

    // 1. L1 Zustand memory cache hit (fresh within 30d supported / 1d unsupported TTL)
    const l1 = useHolidayStore.getState().cache[key]
    if (l1 && now - l1.fetchedAt <= getEntryTtlMs(l1)) {
        return l1.holidays
    }

    // 2. Singleflight in-flight deduplication
    const existingFlight = inFlightRequests.get(key)
    if (existingFlight) {
        return existingFlight
    }

    // 3. Failure cooldown (60s)
    const failedUntil = failedUntilMap.get(key) ?? 0
    if (failedUntil > now) {
        return l1 ? l1.holidays : []
    }

    const fetchPromise = (async (): Promise<PublicHoliday[]> => {
        try {
            let staleEntry: HolidayCacheEntry | null = l1 ?? null

            // 4. L2 per-key IndexedDB check
            const idbEntry = await safeIdbGet(key)
            if (idbEntry) {
                if (Date.now() - idbEntry.fetchedAt <= getEntryTtlMs(idbEntry)) {
                    useHolidayStore.getState().setEntry(key, idbEntry)
                    return idbEntry.holidays
                }
                staleEntry = idbEntry
            }

            // 5. Bare globalThis.fetch (no Authorization, credentials: 'omit', 5000ms timeout)
            const controller = new AbortController()
            const timeoutId = setTimeout(() => controller.abort(), HOLIDAY_FETCH_TIMEOUT_MS)
            const url = `/api/travel-data/holidays/${year}/${encodeURIComponent(spec)}.json`

            try {
                const response = await globalThis.fetch(url, {
                    method: 'GET',
                    credentials: 'omit',
                    signal: controller.signal,
                })

                if (!response.ok) {
                    throw new Error(`Holiday fetch failed: HTTP ${response.status}`)
                }

                const data = (await response.json()) as {
                    supported?: unknown
                    holidays?: unknown
                }
                if (!data || !Array.isArray(data.holidays)) {
                    throw new Error('Malformed holiday response payload')
                }

                const validHolidays: PublicHoliday[] = data.holidays
                    .filter(isValidPublicHoliday)
                    .map((h) => ({
                        date: h.date,
                        local_name: h.local_name,
                        name: h.name,
                        display_name_zh: typeof h.display_name_zh === 'string' && h.display_name_zh ? h.display_name_zh : h.local_name,
                        display_name_en: typeof h.display_name_en === 'string' && h.display_name_en ? h.display_name_en : h.name,
                        is_global: Boolean(h.is_global),
                    }))

                const entry: HolidayCacheEntry = {
                    year,
                    countrySpec: spec,
                    supported: data.supported !== false,
                    holidays: validHolidays,
                    fetchedAt: Date.now(),
                }

                failedUntilMap.delete(key)
                useHolidayStore.getState().setEntry(key, entry)
                await safeIdbSet(key, entry)
                return validHolidays
            } catch {
                failedUntilMap.set(key, Date.now() + HOLIDAY_FAILURE_COOLDOWN_MS)
                if (staleEntry) {
                    useHolidayStore.getState().setEntry(key, staleEntry)
                    return staleEntry.holidays
                }
                return []
            } finally {
                clearTimeout(timeoutId)
            }
        } finally {
            inFlightRequests.delete(key)
        }
    })()

    inFlightRequests.set(key, fetchPromise)
    return fetchPromise
}

/**
 * Explicit module-singleton reset helper for deterministic Vitest isolation.
 */
export function __resetHolidayStoreForTesting(): void {
    inFlightRequests.clear()
    failedUntilMap.clear()
    useHolidayStore.getState().clearAll()
}
