import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

const idbMockStore = new Map<string, unknown>()
let idbShouldThrow = false

vi.mock('idb-keyval', () => ({
    get: vi.fn(async (key: string) => {
        if (idbShouldThrow) throw new Error('QuotaExceededError')
        return idbMockStore.get(key)
    }),
    set: vi.fn(async (key: string, val: unknown) => {
        if (idbShouldThrow) throw new Error('QuotaExceededError')
        idbMockStore.set(key, val)
    }),
    del: vi.fn(async (key: string) => {
        if (idbShouldThrow) throw new Error('QuotaExceededError')
        idbMockStore.delete(key)
    }),
}))

import {
    HOLIDAY_FETCH_TIMEOUT_MS,
    HOLIDAY_TTL_MS,
    HOLIDAY_UNSUPPORTED_TTL_MS,
    __resetHolidayStoreForTesting,
    buildHolidayCacheKey,
    ensureHolidays,
    useHolidayStore,
} from '@/lib/stores/holidayStore'
import { useTripHolidays } from '@/lib/hooks/useTripHolidays'
import type { Trip } from '@/lib/itinerary-types'

const JP_2026_RESPONSE = {
    year: 2026,
    country: 'JP',
    subdiv: null,
    supported: true,
    source: 'python-holidays',
    holidays: [
        {
            date: '2026-05-03',
            local_name: '憲法記念日',
            name: 'Constitution Day',
            display_name_zh: '憲法記念日',
            display_name_en: 'Constitution Day',
            is_global: true,
        },
        {
            date: '2026-05-06',
            local_name: '振替休日',
            name: 'Substitute Holiday',
            display_name_zh: '振替休日',
            display_name_en: 'Substitute Holiday',
            is_global: true,
        },
    ],
}

const JP_2027_RESPONSE = {
    year: 2027,
    country: 'JP',
    subdiv: null,
    supported: true,
    source: 'python-holidays',
    holidays: [
        {
            date: '2027-01-01',
            local_name: '元日',
            name: "New Year's Day",
            display_name_zh: '元日',
            display_name_en: "New Year's Day",
            is_global: true,
        },
    ],
}

describe('holidayStore (L1 Zustand + L2 per-key IDB, singleflight, offline & security)', () => {
    const origFetch = globalThis.fetch
    const origIndexedDB = globalThis.indexedDB

    beforeEach(() => {
        idbMockStore.clear()
        idbShouldThrow = false
        __resetHolidayStoreForTesting()
        Object.defineProperty(globalThis, 'indexedDB', {
            value: {},
            configurable: true,
        })
    })

    afterEach(() => {
        globalThis.fetch = origFetch
        Object.defineProperty(globalThis, 'indexedDB', {
            value: origIndexedDB,
            configurable: true,
        })
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('uses bare globalThis.fetch with credentials: omit, zero Authorization header, and deduplicates concurrent requests', async () => {
        let resolveFetch!: (res: Response) => void
        const fetchSpy = vi.fn(() => new Promise<Response>((resolve) => {
            resolveFetch = resolve
        }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const p1 = ensureHolidays(2026, 'jp')
        const p2 = ensureHolidays(2026, 'JP')

        // Wait a tick for async safeIdbGet to complete before fetch is invoked
        await new Promise((r) => setTimeout(r, 10))
        expect(fetchSpy).toHaveBeenCalledTimes(1)

        const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe('/api/travel-data/holidays/2026/JP.json')
        expect(init.credentials).toBe('omit')
        expect(init.headers).toBeUndefined()
        expect(init.signal).toBeInstanceOf(AbortSignal)

        resolveFetch(new Response(JSON.stringify(JP_2026_RESPONSE), { status: 200 }))
        const [r1, r2] = await Promise.all([p1, p2])
        expect(r1).toHaveLength(2)
        expect(r2).toEqual(r1)
        expect(idbMockStore.has('tabiji_holidays_v1_2026_JP')).toBe(true)

        // Subsequent call hits L1 memory with zero additional fetches
        const r3 = await ensureHolidays(2026, 'JP')
        expect(r3).toHaveLength(2)
        expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it('hydrates from L2 per-key IDB on cold start without network fetch', async () => {
        idbMockStore.set('tabiji_holidays_v1_2026_JP', {
            year: 2026,
            countrySpec: 'JP',
            supported: true,
            holidays: JP_2026_RESPONSE.holidays,
            fetchedAt: Date.now(),
        })
        const fetchSpy = vi.fn()
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const res = await ensureHolidays(2026, 'JP')
        expect(res).toHaveLength(2)
        expect(fetchSpy).not.toHaveBeenCalled()
        expect(useHolidayStore.getState().cache[buildHolidayCacheKey(2026, 'JP')]).toBeDefined()
    })

    it('falls back to stale IDB entry on HTTP 503 / offline error and applies 60s failure cooldown', async () => {
        idbMockStore.set('tabiji_holidays_v1_2026_JP', {
            year: 2026,
            countrySpec: 'JP',
            supported: true,
            holidays: JP_2026_RESPONSE.holidays,
            fetchedAt: Date.now() - HOLIDAY_TTL_MS - 10_000, // expired
        })
        const fetchSpy = vi.fn(async () => new Response('Service Unavailable', { status: 503 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const staleResult = await ensureHolidays(2026, 'JP')
        expect(staleResult).toHaveLength(2)
        expect(fetchSpy).toHaveBeenCalledTimes(1)

        // Immediately calling again respects 60s failure cooldown (no second fetch storm)
        const cooledResult = await ensureHolidays(2026, 'JP')
        expect(cooledResult).toHaveLength(2)
        expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it('short-circuits years outside [2020, 2035] and invalid country specs with zero fetch', async () => {
        const fetchSpy = vi.fn()
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        expect(await ensureHolidays(2019, 'JP')).toEqual([])
        expect(await ensureHolidays(2036, 'JP')).toEqual([])
        expect(await ensureHolidays(2026, 'JPN')).toEqual([])
        expect(await ensureHolidays(2026, null)).toEqual([])
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('fails silently in Safari private mode (IDB throws) and on malformed JSON payload', async () => {
        idbShouldThrow = true
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ bad: true }), { status: 200 })) as unknown as typeof fetch

        const res = await ensureHolidays(2026, 'TW')
        expect(res).toEqual([])
    })

    it('aborts hung fetch after 5000ms timeout and cleans up inFlight state', async () => {
        vi.useFakeTimers()
        const fetchSpy = vi.fn((_url: string, init?: RequestInit) => {
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    const err = new Error('Timeout aborted')
                    err.name = 'AbortError'
                    reject(err)
                })
            })
        })
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const promise = ensureHolidays(2026, 'FR')
        await vi.advanceTimersByTimeAsync(HOLIDAY_FETCH_TIMEOUT_MS + 50)
        const res = await promise
        expect(res).toEqual([])
        expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it('uses 1-day TTL (not 30-day) for supported=false entries to match edge/API max-age=86400', async () => {
        // Cached 2 days ago with supported: false -> MUST be treated as expired (> 1 day) and re-fetched
        idbMockStore.set('tabiji_holidays_v1_2026_XX', {
            year: 2026,
            countrySpec: 'XX',
            supported: false,
            holidays: [],
            fetchedAt: Date.now() - HOLIDAY_UNSUPPORTED_TTL_MS - 60_000,
        })
        const fetchSpy = vi.fn(async () => new Response(JSON.stringify({
            year: 2026,
            country: 'XX',
            subdiv: null,
            supported: true,
            source: 'python-holidays',
            holidays: JP_2026_RESPONSE.holidays,
        }), { status: 200 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const res = await ensureHolidays(2026, 'XX')
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        expect(res).toHaveLength(2)
    })

    it('evicts inFlightRequests after L2 IDB hit so advancing past HOLIDAY_UNSUPPORTED_TTL_MS triggers a fresh fetch', async () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))

        idbMockStore.set('tabiji_holidays_v1_2026_ZZ', {
            year: 2026,
            countrySpec: 'ZZ',
            supported: false,
            holidays: [],
            fetchedAt: Date.now(),
        })

        const fetchSpy = vi.fn(async () => new Response(JSON.stringify({
            year: 2026,
            country: 'ZZ',
            subdiv: null,
            supported: true,
            source: 'python-holidays',
            holidays: JP_2026_RESPONSE.holidays,
        }), { status: 200 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        // 1. Cold start within 1-day unsupported TTL -> hits L2 IDB and returns early (must still evict inFlightRequests)
        vi.advanceTimersByTime(1000)
        const first = await ensureHolidays(2026, 'ZZ')
        expect(first).toEqual([])
        expect(fetchSpy).toHaveBeenCalledTimes(0)

        // 2. Advance past HOLIDAY_UNSUPPORTED_TTL_MS (1 day) -> must trigger fresh network fetch (not leaked promise)
        vi.advanceTimersByTime(HOLIDAY_UNSUPPORTED_TTL_MS + 1000)
        const second = await ensureHolidays(2026, 'ZZ')
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        expect(second).toHaveLength(2)
    })

    it('degrades silently to network fetch without leaking inFlightRequests when opaque-origin indexedDB getter throws SecurityError', async () => {
        Object.defineProperty(globalThis, 'indexedDB', {
            get() {
                const err = new Error('The operation is insecure.')
                err.name = 'SecurityError'
                throw err
            },
            configurable: true,
        })

        const fetchSpy = vi.fn(async () => new Response(JSON.stringify(JP_2026_RESPONSE), { status: 200 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const first = await ensureHolidays(2026, 'JP')
        expect(first).toHaveLength(2)
        expect(fetchSpy).toHaveBeenCalledTimes(1)

        // Clear L1 cache and call again -> proves inFlightRequests did not leak on SecurityError
        useHolidayStore.getState().clearAll()
        const second = await ensureHolidays(2026, 'JP')
        expect(second).toHaveLength(2)
        expect(fetchSpy).toHaveBeenCalledTimes(2)
    })

    it('rejects corrupted IndexedDB cache entries containing invalid holiday items and recovers via fetch', async () => {
        idbMockStore.set('tabiji_holidays_v1_2026_JP', {
            year: 2026,
            countrySpec: 'JP',
            supported: true,
            holidays: [null, { bad: true }],
            fetchedAt: Date.now(),
        })

        const fetchSpy = vi.fn(async () => new Response(JSON.stringify(JP_2026_RESPONSE), { status: 200 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const res = await ensureHolidays(2026, 'JP')
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        expect(res).toHaveLength(2)
        expect(res[0].date).toBe('2026-05-03')
    })
})

describe('useTripHolidays hook (cross-year & zero Tokyo default)', () => {
    const origFetch = globalThis.fetch

    beforeEach(() => {
        idbMockStore.clear()
        idbShouldThrow = false
        __resetHolidayStoreForTesting()
    })

    afterEach(() => {
        globalThis.fetch = origFetch
        vi.restoreAllMocks()
    })

    it('prefetches cross-year holidays (2026-12-31 ~ 2027-01-02) and maps by day number', async () => {
        globalThis.fetch = vi.fn(async (url: string) => {
            if (url === '/api/travel-data/holidays/2026/JP.json') {
                return new Response(JSON.stringify(JP_2026_RESPONSE), { status: 200 })
            }
            if (url === '/api/travel-data/holidays/2027/JP.json') {
                return new Response(JSON.stringify(JP_2027_RESPONSE), { status: 200 })
            }
            return new Response('Not Found', { status: 404 })
        }) as unknown as typeof fetch

        const trip: Trip = {
            id: 'trip-1',
            title: '東京跨年之旅',
            start_date: '2026-12-31',
            end_date: '2027-01-02',
            days: [],
        }

        const { result } = renderHook(() => useTripHolidays(trip, [1, 2, 3], {}))

        await waitFor(() => {
            expect(result.current.holidaysByDay[2]?.date).toBe('2027-01-01')
        })
        expect(result.current.primaryCountryCode).toBe('JP')
        expect(result.current.holidaysByDay[1]).toBeUndefined()
    })

    it('never fetches or defaults to Tokyo on unknown trip with placeholder DEFAULT_FLIGHTS', async () => {
        const fetchSpy = vi.fn()
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const unknownTrip: Trip = {
            id: 'trip-unknown',
            title: '神秘小島之旅',
            start_date: '2026-05-03',
            end_date: '2026-05-05',
            flight_info: {
                outbound: [{ dep_airport: 'TPE', arr_airport: 'NRT', airline: '', code: '' }],
            },
            days: [],
        }

        const { result } = renderHook(() => useTripHolidays(unknownTrip, [1, 2, 3], {}))
        await new Promise((r) => setTimeout(r, 30))
        expect(result.current.primaryCountryCode).toBeNull()
        expect(result.current.holidaysByDay).toEqual({})
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('preserves trip.daily_locations when dailyLocs is empty {} and isolates cached trip switches without stale leakage', async () => {
        const TW_2026_RESPONSE = {
            year: 2026,
            country: 'TW',
            subdiv: null,
            supported: true,
            source: 'python-holidays',
            holidays: [
                {
                    date: '2026-10-10',
                    local_name: '國慶日',
                    name: 'National Day',
                    display_name_zh: '國慶日',
                    display_name_en: 'National Day',
                    is_global: true,
                },
            ],
        }
        const fetchSpy = vi.fn(async (url: string) => {
            if (url === '/api/travel-data/holidays/2026/JP.json') {
                return new Response(JSON.stringify(JP_2026_RESPONSE), { status: 200 })
            }
            if (url === '/api/travel-data/holidays/2026/TW.json') {
                return new Response(JSON.stringify(TW_2026_RESPONSE), { status: 200 })
            }
            return new Response('Not Found', { status: 404 })
        })
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const tripA: Trip = {
            id: 'trip-a',
            title: '2026 之旅',
            start_date: '2026-05-03',
            end_date: '2026-05-03',
            daily_locations: { 1: { name: 'Tokyo', lat: 35.6895, lng: 139.6917 } },
            days: [],
        }
        const tripB: Trip = {
            id: 'trip-b',
            title: '2026 假期',
            start_date: '2026-10-10',
            end_date: '2026-10-10',
            daily_locations: { 1: { name: 'Taipei', lat: 25.033, lng: 121.5654 } },
            days: [],
        }

        // 1. Initial mount with empty {} dailyLocs must still resolve tripA.daily_locations (JP)
        const { result, rerender } = renderHook(
            ({ trip, locs }: { trip: Trip | null; locs?: Record<number, { name: string; lat: number; lng: number }> }) =>
                useTripHolidays(trip, [1], locs),
            { initialProps: { trip: tripA as Trip | null, locs: {} as Record<number, { name: string; lat: number; lng: number }> | undefined } }
        )

        await waitFor(() => {
            expect(result.current.holidaysByDay[1]?.date).toBe('2026-05-03')
        })
        expect(result.current.primaryCountryCode).toBe('JP')

        // 2. While switching (!isTripSynced), gating trip=null & locs=undefined clears holidays immediately
        rerender({ trip: null, locs: undefined })
        expect(result.current.primaryCountryCode).toBeNull()
        expect(result.current.holidaysByDay).toEqual({})

        // 3. On cached switch to tripB with syncedDailyLocs=undefined (before dailyLocsTripId catches up),
        // resolves TW from tripB.daily_locations with zero stale JP holiday leakage
        rerender({ trip: tripB, locs: undefined })
        await waitFor(() => {
            expect(result.current.holidaysByDay[1]?.date).toBe('2026-10-10')
        })
        expect(result.current.primaryCountryCode).toBe('TW')
        expect(fetchSpy).toHaveBeenCalledTimes(2)
    })
})
