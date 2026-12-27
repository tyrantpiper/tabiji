import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import {
    isValidWeatherCoord,
    formatDateInTimeZone,
    resolveWeatherLocation,
} from '@/lib/weather-location'

const {
    mockStreamChat,
    mockStreamDeepResearch,
    mockFetchWeatherApi,
    tripContextRef,
    tripDetailRef,
    focusedDayRef,
    weatherStoreRef,
} = vi.hoisted(() => ({
    mockStreamChat: vi.fn(),
    mockStreamDeepResearch: vi.fn(),
    mockFetchWeatherApi: vi.fn(),
    tripContextRef: {
        current: {
            activeTrip: { id: 'trip-1', title: 'london trip', start_date: '2026-05-03', end_date: '2026-05-05' } as Record<string, unknown>,
            activeTripId: 'trip-1',
            userId: 'user-1',
        },
    },
    tripDetailRef: {
        current: {
            trip: { id: 'trip-1', title: 'london trip', start_date: '2026-05-03', end_date: '2026-05-05', items: [] } as Record<string, unknown>,
        },
    },
    focusedDayRef: { current: 1 },
    weatherStoreRef: {
        current: {
            getWeatherData: vi.fn(() => null) as ReturnType<typeof vi.fn>,
            getFiveDayData: vi.fn(() => null) as ReturnType<typeof vi.fn> | undefined,
        },
    },
}))

vi.mock('openmeteo', () => ({
    fetchWeatherApi: (...args: unknown[]) => mockFetchWeatherApi(...args),
}))

vi.mock('@/lib/sse-parser', async () => {
    const actual = await vi.importActual<typeof import('@/lib/sse-parser')>('@/lib/sse-parser')
    return {
        ...actual,
        streamChat: (...args: unknown[]) => mockStreamChat(...args),
        streamDeepResearch: (...args: unknown[]) => mockStreamDeepResearch(...args),
    }
})

vi.mock('@/lib/trip-context', () => ({
    useTripContext: () => tripContextRef.current,
}))

vi.mock('@/lib/stores/tripStore', () => ({
    useFocusedDay: () => focusedDayRef.current,
}))

vi.mock('@/lib/hooks', () => ({
    useTripDetail: () => tripDetailRef.current,
}))

vi.mock('@/lib/polling-manager', () => ({
    useDynamicPolling: () => 0,
}))

vi.mock('@/lib/security', () => ({
    getSecureApiKey: () => 'AIzaSyMockWeatherSentinelKey123456',
}))

vi.mock('@/lib/stores/weatherStore', () => ({
    useWeatherStore: () => weatherStoreRef.current,
}))

vi.mock('@/lib/search-cache', () => ({
    setSearchCache: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/auth-session', () => ({
    getCachedToken: vi.fn(() => 'mock-jwt'),
    ensureValidSession: vi.fn().mockResolvedValue('mock-jwt'),
    wasLastAuthExchangeTransientFailure: vi.fn(() => false),
}))

vi.mock('sonner', () => ({
    toast: {
        error: vi.fn(),
        info: vi.fn(),
        success: vi.fn(),
    },
}))

import { fetchWeatherWithSDK } from '@/lib/weather-api'
import ChatWidget from '@/components/chat-widget'
import { LanguageProvider } from '@/lib/LanguageContext'

describe('weather-location: global coordinates, timezone formatting & 4-tier resolution', () => {
    it('validates coordinates safely (preserves Greenwich lng=0 & Quito lat=0, rejects Null Island & NaN)', () => {
        expect(isValidWeatherCoord(51.4769, 0)).toBe(true)
        expect(isValidWeatherCoord(0, -78.4678)).toBe(true)
        expect(isValidWeatherCoord(25.033, 121.5654)).toBe(true)

        expect(isValidWeatherCoord(0, 0)).toBe(false)
        expect(isValidWeatherCoord(NaN, 139.6917)).toBe(false)
        expect(isValidWeatherCoord(35.6895, Infinity)).toBe(false)
        expect(isValidWeatherCoord(91, 10)).toBe(false)
        expect(isValidWeatherCoord(10, -181)).toBe(false)
    })

    it('formats destination date adaptively across global timezones', () => {
        // 2026-05-01 01:00 UTC -> 2026-05-01 in Asia/Tokyo (UTC+9), 2026-04-30 in America/Los_Angeles (UTC-7)
        const instant = new Date('2026-05-01T01:00:00Z')
        expect(formatDateInTimeZone(instant, 'Asia/Tokyo')).toBe('2026-05-01')
        expect(formatDateInTimeZone(instant, 'America/Los_Angeles')).toBe('2026-04-30')
    })

    it('resolves Taipei, Seoul, lowercase "london trip", daily_locations priority, focusedDay=0, and unknown fallback', () => {
        const taipei = resolveWeatherLocation({ day: 1, tripTitle: '台北美食三日遊' })
        expect(taipei.name).toBe('台北')
        expect(taipei.timezone).toBe('Asia/Taipei')
        expect(taipei.isDefaultFallback).toBe(false)

        const seoul = resolveWeatherLocation({ day: 1, tripTitle: '首爾購物之旅' })
        expect(seoul.name).toBe('首爾')
        expect(seoul.timezone).toBe('Asia/Seoul')
        expect(seoul.isDefaultFallback).toBe(false)

        // Lowercase English title must match London (NOT default Tokyo!)
        const london = resolveWeatherLocation({ day: 1, tripTitle: 'london trip' })
        expect(london.name).toBe('London')
        expect(london.lat).toBeCloseTo(51.5074, 3)
        expect(london.timezone).toBe('Europe/London')
        expect(london.isDefaultFallback).toBe(false)

        // Priority 1 daily_locations timezone must NOT be overwritten by Priority 3 title
        const stopover = resolveWeatherLocation({
            day: 1,
            dailyLocs: { 1: { name: '東京', lat: 35.6895, lng: 139.6917 } },
            tripTitle: '巴黎轉機長途行',
        })
        expect(stopover.name).toBe('東京')
        expect(stopover.timezone).toBe('Asia/Tokyo')
        expect(stopover.timezoneResolved).toBe(true)

        // focusedDay === 0 gracefully falls back to Day 1 daily_locations
        const dayZero = resolveWeatherLocation({
            day: 0,
            dailyLocs: { 1: { name: '首爾', lat: 37.5665, lng: 126.978 } },
            tripTitle: '隨意散步',
        })
        expect(dayZero.name).toBe('首爾')
        expect(dayZero.isDefaultFallback).toBe(false)

        // Unknown title marks isDefaultFallback: true
        const unknown = resolveWeatherLocation({ day: 1, tripTitle: '火星漫步之旅' })
        expect(unknown.isDefaultFallback).toBe(true)
    })
})

describe('weather-api: global-adaptive AQI (forecast_days=1), zero-coord & QuotaExceededError safety', () => {
    const originalFetch = global.fetch

    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
    })

    afterEach(() => {
        global.fetch = originalFetch
        localStorage.clear()
    })

    it('uses forecast_days=1&timezone=auto for AQI & Ensemble when targetDate is null, accepts Greenwich lng=0, and verifies cross-midnight date match', async () => {
        const fetchedUrls: string[] = []
        global.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            fetchedUrls.push(url)
            if (url.includes('elevation')) {
                return new Response(JSON.stringify({ elevation: [25] }), { status: 200 })
            }
            if (url.includes('air-quality')) {
                return new Response(
                    JSON.stringify({
                        hourly: {
                            time: ['2026-05-01T00:00', '2026-05-01T01:00'],
                            us_aqi: [35, 40],
                        },
                    }),
                    { status: 200 }
                )
            }
            if (url.includes('ensemble')) {
                return new Response(
                    JSON.stringify({
                        hourly: {
                            temperature_2m_member01: [14, 15],
                            temperature_2m_member02: [15, 16],
                        },
                    }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 404 })
        }) as unknown as typeof fetch

        const baseEpoch = Math.floor(Date.UTC(2026, 4, 1, 0, 0, 0) / 1000)
        mockFetchWeatherApi.mockResolvedValueOnce([
            {
                utcOffsetSeconds: () => 0,
                hourly: () => ({
                    time: () => BigInt(baseEpoch),
                    timeEnd: () => BigInt(baseEpoch + 7200),
                    interval: () => 3600,
                    variables: (idx: number) => ({
                        valuesArray: () => {
                            if (idx === 0) return new Float32Array([15, 16])
                            if (idx === 1) return new Float32Array([1, 2])
                            if (idx === 2) return new Float32Array([60, 65])
                            if (idx === 3) return new Float32Array([10, 20])
                            if (idx === 4) return new Float32Array([14, 15])
                            if (idx === 5) return new Float32Array([3, 4])
                            if (idx === 6) return new Float32Array([10, 12])
                            return new Float32Array([10000, 10000])
                        },
                    }),
                }),
            },
        ])

        // Greenwich (lng = 0) MUST succeed and use forecast_days=1 globally
        const res = await fetchWeatherWithSDK(51.4769, 0, null, 0)
        expect(res).not.toBeNull()
        expect(res?.forecast).toHaveLength(2)
        expect(res?.forecast[0].airQuality).toBe(35)

        const aqiUrl = fetchedUrls.find((u) => u.includes('air-quality'))
        expect(aqiUrl).toBeDefined()
        expect(aqiUrl).toContain('forecast_days=1')
        expect(aqiUrl).toContain('timezone=auto')
        expect(aqiUrl).not.toContain('start_date=')

        const ensUrl = fetchedUrls.find((u) => u.includes('ensemble'))
        expect(ensUrl).toBeDefined()
        expect(ensUrl).toContain('forecast_days=1')
    })

    it('drops stale cross-midnight cached AQI when cached date mismatches forecast date', async () => {
        localStorage.setItem(
            'aqi_51.48_0.00_today',
            JSON.stringify({ data: [99, 99], ts: Date.now(), date: '2026-04-30' })
        )
        global.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            if (url.includes('elevation')) return new Response(JSON.stringify({ elevation: [10] }), { status: 200 })
            return new Response(JSON.stringify({ hourly: {} }), { status: 200 })
        }) as unknown as typeof fetch

        const baseEpoch = Math.floor(Date.UTC(2026, 4, 1, 0, 0, 0) / 1000)
        mockFetchWeatherApi.mockResolvedValueOnce([
            {
                utcOffsetSeconds: () => 0,
                hourly: () => ({
                    time: () => BigInt(baseEpoch),
                    timeEnd: () => BigInt(baseEpoch + 3600),
                    interval: () => 3600,
                    variables: () => ({ valuesArray: () => new Float32Array([15]) }),
                }),
            },
        ])

        const res = await fetchWeatherWithSDK(51.4769, 0, null, 0)
        expect(res).not.toBeNull()
        expect(res?.forecast[0].airQuality).toBeUndefined()
    })
})

describe('ChatWidget C1 + C2 + C4 Neural Integration Sentinel', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.setItem('user_uuid', 'user-1')
        localStorage.setItem('user_nickname', 'Ryan')
        focusedDayRef.current = 1
        Element.prototype.scrollIntoView = vi.fn()
        global.ResizeObserver = class {
            observe = vi.fn()
            unobserve = vi.fn()
            disconnect = vi.fn()
        } as unknown as typeof ResizeObserver
    })

    afterEach(() => {
        localStorage.clear()
    })

    function renderOpenChat() {
        render(
            <LanguageProvider>
                <ChatWidget />
            </LanguageProvider>
        )
        fireEvent.click(screen.getByRole('button', { name: /Ryan AI/i }))
    }

    it('injects real Open-Meteo weather (no fake WBGT, no stale flag on seasonal) and renders neutral thinking pill', async () => {
        tripContextRef.current = {
            activeTrip: { id: 'trip-london', title: 'london trip', start_date: '2026-05-03', end_date: '2026-05-05' },
            activeTripId: 'trip-london',
            userId: 'user-1',
        }
        tripDetailRef.current = {
            trip: { id: 'trip-london', title: 'london trip', start_date: '2026-05-03', end_date: '2026-05-05', items: [] },
        }
        // Seasonal entry older than 3 hours MUST NOT show 3h stale warning
        weatherStoreRef.current = {
            getWeatherData: vi.fn(() => ({
                forecast: [
                    { time: '0:00', temp: 11, code: 2, apparent_temperature: 10, precipitation_probability: 30, uvIndex: 4, windSpeed: 14 },
                    { time: '12:00', temp: 19, code: 61, apparent_temperature: 18, precipitation_probability: 65, uvIndex: 6, windSpeed: 20 },
                ],
                mode: 'seasonal',
                source: 'fallback',
                timestamp: Date.now() - 10 * 60 * 60 * 1000,
            })),
            getFiveDayData: undefined, // verify compatibility when mock omits getFiveDayData
        }

        let capturedLean: Record<string, unknown> | undefined
        mockStreamChat.mockImplementationOnce(async (_url, _msg, _hist, _key, handlers, _signal, leanItinerary) => {
            capturedLean = leanItinerary as Record<string, unknown> | undefined
            handlers.onStart?.()
            handlers.onThinking?.('thinking', { thought: '正在查詢 倫敦 與 東京 當前時間與時區...' })
            await new Promise((r) => setTimeout(r, 30))
            handlers.onText?.('已收到天氣與時間。')
            handlers.onDone?.({ model_used: 'gemini-3.8-flash', raw_parts: [{ text: '已收到天氣與時間。' }], sources: [] })
        })

        renderOpenChat()
        const textarea = screen.getByRole('textbox')
        fireEvent.change(textarea, { target: { value: '天氣如何？' } })
        fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false })

        await waitFor(() => {
            expect(screen.getByText(/正在查詢 倫敦 與 東京 當前時間與時區/)).toBeInTheDocument()
        })

        await waitFor(() => {
            expect(capturedLean).toBeDefined()
        })
        const wCtx = String(capturedLean?.weather_context || '')
        expect(wCtx).toContain('London')
        expect(wCtx).toContain('11°C ~ 19°C')
        expect(wCtx).toContain('65%')
        expect(wCtx).not.toContain('WBGT')
        expect(wCtx).not.toContain('已超過 3 小時')
    })

    it('falls back to getFiveDayData on single-day miss and ignores empty forecast arrays', async () => {
        tripContextRef.current = {
            activeTrip: { id: 'trip-tpe', title: '台北二日遊', start_date: '2026-05-03', end_date: '2026-05-04' },
            activeTripId: 'trip-tpe',
            userId: 'user-1',
        }
        tripDetailRef.current = {
            trip: { id: 'trip-tpe', title: '台北二日遊', start_date: '2026-05-03', end_date: '2026-05-04', items: [] },
        }
        weatherStoreRef.current = {
            getWeatherData: vi.fn(() => ({ forecast: [], mode: 'live', source: 'sdk', timestamp: Date.now() })),
            getFiveDayData: vi.fn(() => [
                {
                    date: '2026-05-03',
                    dayLabel: '今日',
                    weatherCode: 63,
                    tempMax: 28,
                    tempMin: 22,
                    apparentMax: 30,
                    apparentMin: 23,
                    precipProb: 80,
                    uvIndex: 7,
                    windSpeed: 15,
                },
            ]),
        }

        let capturedLean: Record<string, unknown> | undefined
        mockStreamChat.mockImplementationOnce(async (_url, _msg, _hist, _key, handlers, _signal, leanItinerary) => {
            capturedLean = leanItinerary as Record<string, unknown> | undefined
            handlers.onDone?.({ model_used: 'gemini-3.8-flash', raw_parts: [{ text: 'ok' }], sources: [] })
        })

        renderOpenChat()
        const textarea = screen.getByRole('textbox')
        fireEvent.change(textarea, { target: { value: '台北會下雨嗎' } })
        fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false })

        await waitFor(() => expect(capturedLean).toBeDefined())
        const wCtx = String(capturedLean?.weather_context || '')
        expect(wCtx).toContain('台北')
        expect(wCtx).toContain('22°C ~ 28°C')
        expect(wCtx).toContain('80%')
    })

    it('deep research filters placeholder DEFAULT_FLIGHTS (TPE->NRT) and passes start_date & end_date', async () => {
        tripContextRef.current = {
            activeTrip: { id: 'trip-edi', title: '愛丁堡歷史之旅', start_date: '2026-08-02', end_date: '2026-08-05' },
            activeTripId: 'trip-edi',
            userId: 'user-1',
        }
        tripDetailRef.current = {
            trip: {
                id: 'trip-edi',
                title: '愛丁堡歷史之旅',
                start_date: '2026-08-02',
                end_date: '2026-08-05',
                items: [],
                // Unconfigured placeholder default flight must be stripped!
                flight_info: {
                    outbound: [{ dep_airport: 'TPE', arr_airport: 'NRT' }],
                },
            },
        }
        weatherStoreRef.current = {
            getWeatherData: vi.fn(() => null),
            getFiveDayData: vi.fn(() => null),
        }

        mockStreamDeepResearch.mockResolvedValueOnce({
            supported: true,
            text: '愛丁堡深度研究完成。',
            engine: 'gemini-flash-stream',
        })

        renderOpenChat()
        const textarea = screen.getByRole('textbox')
        fireEvent.change(textarea, { target: { value: '/research 愛丁堡城堡開放時間' } })
        fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false })

        await waitFor(() => expect(mockStreamDeepResearch).toHaveBeenCalledTimes(1))
        const callArg = mockStreamDeepResearch.mock.calls[0][0]
        expect(callArg.origin).toBeUndefined()
        expect(callArg.destination).toBe('愛丁堡歷史之旅')
        expect(callArg.destination).not.toBe('NRT')
        expect(callArg.start_date).toBe('2026-08-02')
        expect(callArg.end_date).toBe('2026-08-05')
    })

    it('resolves Traditional 臺北 and country-only trip titles without falling back to Tokyo', () => {
        const resTpe = resolveWeatherLocation({ day: 1, tripTitle: '臺北美食三日遊' })
        expect(resTpe.isDefaultFallback).toBe(false)
        expect(resTpe.timezone).toBe('Asia/Taipei')
        expect(resTpe.lat).toBeCloseTo(25.033, 2)

        const resFr = resolveWeatherLocation({ day: 1, tripTitle: '法國自由行' })
        expect(resFr.isDefaultFallback).toBe(false)
        expect(resFr.timezone).toBe('Europe/Paris')

        const resAu = resolveWeatherLocation({ day: 1, tripTitle: 'Australia summer trip' })
        expect(resAu.isDefaultFallback).toBe(false)
        expect(resAu.timezone).toBe('Australia/Sydney')
    })

    it('evicts cross-midnight stale AQI cache and survives localStorage SecurityError', async () => {
        const key = 'aqi_35.69_139.69_today'
        localStorage.setItem(key, JSON.stringify({ data: [42, 43], ts: Date.now(), date: '2026-05-01' }))
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input)
            if (url.includes('elevation')) {
                return new Response(JSON.stringify({ elevation: [40] }), { status: 200 })
            }
            if (url.includes('ensemble-api')) {
                return new Response(JSON.stringify({ hourly: {} }), { status: 200 })
            }
            return new Response(JSON.stringify({ hourly: { time: ['2026-05-02T00:00'], us_aqi: [25] } }), { status: 200 })
        })

        // Mock SDK returning 2026-05-02 (after destination midnight!)
        const startSec = Math.floor(Date.UTC(2026, 4, 2, 0, 0, 0) / 1000)
        mockFetchWeatherApi.mockResolvedValueOnce([
            {
                utcOffsetSeconds: () => 0,
                hourly: () => ({
                    time: () => BigInt(startSec),
                    timeEnd: () => BigInt(startSec + 3600),
                    interval: () => 3600,
                    variables: (idx: number) => ({
                        valuesArray: () => new Float32Array([idx === 0 ? 22 : idx === 1 ? 1 : 50]),
                    }),
                }),
            },
        ])

        const res = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
        expect(res).not.toBeNull()
        expect(res?.forecast[0]?.airQuality).toBeUndefined()
        // Stale cross-midnight entry MUST be evicted immediately
        expect(localStorage.getItem(key)).toBeNull()

        // Verify localStorage.getItem throwing SecurityError does NOT abort weather fetch
        const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new DOMException('Blocked', 'SecurityError')
        })
        mockFetchWeatherApi.mockResolvedValueOnce([
            {
                utcOffsetSeconds: () => 0,
                hourly: () => ({
                    time: () => BigInt(startSec),
                    timeEnd: () => BigInt(startSec + 3600),
                    interval: () => 3600,
                    variables: (idx: number) => ({
                        valuesArray: () => new Float32Array([idx === 0 ? 22 : idx === 1 ? 1 : 50]),
                    }),
                }),
            },
        ])
        const resPrivate = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
        expect(resPrivate).not.toBeNull()
        expect(resPrivate?.forecast.length).toBe(1)

        getItemSpy.mockRestore()
        fetchSpy.mockRestore()
    })

    it('survives window.localStorage getter SecurityError without dropping fetched elevation/AQI, and rejects dateless AQI cache entries', async () => {
        const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
        const startSec = Math.floor(Date.UTC(2026, 4, 2, 0, 0, 0) / 1000)
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input)
            if (url.includes('elevation')) {
                return new Response(JSON.stringify({ elevation: [88] }), { status: 200 })
            }
            if (url.includes('air-quality')) {
                return new Response(
                    JSON.stringify({
                        hourly: {
                            time: ['2026-05-02T00:00'],
                            us_aqi: [31],
                        },
                    }),
                    { status: 200 }
                )
            }
            return new Response(JSON.stringify({ hourly: {} }), { status: 200 })
        })

        // 1. Legacy/corrupt dateless AQI cache entry must NOT bypass cross-midnight verification (must refetch)
        localStorage.setItem(
            'aqi_35.69_139.69_today',
            JSON.stringify({ data: [199], ts: Date.now() })
        )
        mockFetchWeatherApi.mockResolvedValueOnce([
            {
                utcOffsetSeconds: () => 0,
                hourly: () => ({
                    time: () => BigInt(startSec),
                    timeEnd: () => BigInt(startSec + 3600),
                    interval: () => 3600,
                    variables: (idx: number) => ({
                        valuesArray: () => new Float32Array([idx === 0 ? 22 : idx === 1 ? 1 : 50]),
                    }),
                }),
            },
        ])
        const resDateless = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
        expect(resDateless).not.toBeNull()
        expect(resDateless?.forecast[0]?.airQuality).toBe(31)

        // 1b. Benign control: valid dated AQI cache hits without refetching air-quality
        const aqiCallsBeforeHit = fetchSpy.mock.calls.filter(([u]) => String(u).includes('air-quality')).length
        mockFetchWeatherApi.mockResolvedValueOnce([
            {
                utcOffsetSeconds: () => 0,
                hourly: () => ({
                    time: () => BigInt(startSec),
                    timeEnd: () => BigInt(startSec + 3600),
                    interval: () => 3600,
                    variables: (idx: number) => ({
                        valuesArray: () => new Float32Array([idx === 0 ? 22 : idx === 1 ? 1 : 50]),
                    }),
                }),
            },
        ])
        const resCacheHit = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
        expect(resCacheHit?.forecast[0]?.airQuality).toBe(31)
        const aqiCallsAfterHit = fetchSpy.mock.calls.filter(([u]) => String(u).includes('air-quality')).length
        expect(aqiCallsAfterHit).toBe(aqiCallsBeforeHit)

        // 2. Adversarial: globalThis.localStorage getter itself throws SecurityError (sandboxed iframe / restricted WebView)
        try {
            Object.defineProperty(globalThis, 'localStorage', {
                configurable: true,
                get() {
                    throw new DOMException(
                        "Failed to read the 'localStorage' property from 'Window': Access is denied for this document.",
                        'SecurityError'
                    )
                },
            })

            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(startSec),
                        timeEnd: () => BigInt(startSec + 3600),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            valuesArray: () => new Float32Array([idx === 0 ? 20 : idx === 1 ? 2 : 55]),
                        }),
                    }),
                },
            ])

            const resBlocked = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
            expect(resBlocked).not.toBeNull()
            expect(resBlocked?.forecast).toHaveLength(1)
            expect(resBlocked?.elevation).toBe(88)
            expect(resBlocked?.forecast[0]?.airQuality).toBe(31)

            // 2b. Adversarial: cross-midnight eviction path (safeRemoveStorageItem) under throwing localStorage getter MUST NOT abort forecast mapping
            const nextDaySec = Math.floor(Date.UTC(2026, 4, 3, 0, 0, 0) / 1000)
            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(nextDaySec),
                        timeEnd: () => BigInt(nextDaySec + 3600),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            valuesArray: () => new Float32Array([idx === 0 ? 19 : idx === 1 ? 1 : 50]),
                        }),
                    }),
                },
            ])
            const resBlockedMismatch = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
            expect(resBlockedMismatch).not.toBeNull()
            expect(resBlockedMismatch?.forecast).toHaveLength(1)
            expect(resBlockedMismatch?.forecast[0]?.airQuality).toBeUndefined()
        } finally {
            if (originalDescriptor) {
                Object.defineProperty(globalThis, 'localStorage', originalDescriptor)
            }
            fetchSpy.mockRestore()
        }
    })

    it('rejects corrupted NaN elevation cache, future-skewed AQI cache, dateless fresh AQI, and malformed targetDate query injection', async () => {
        const startSec = Math.floor(Date.UTC(2026, 4, 2, 0, 0, 0) / 1000)
        const requestedUrls: string[] = []
        let returnDatelessAqi = false

        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input)
            requestedUrls.push(url)
            if (url.includes('elevation')) {
                return new Response(JSON.stringify({ elevation: [45] }), { status: 200 })
            }
            if (url.includes('air-quality')) {
                return new Response(
                    JSON.stringify({
                        hourly: returnDatelessAqi
                            ? { us_aqi: [77] }
                            : { time: ['2026-05-02T00:00'], us_aqi: [28] },
                    }),
                    { status: 200 }
                )
            }
            return new Response(JSON.stringify({ hourly: {} }), { status: 200 })
        })

        try {
            // 1. Corrupted 'NaN' elevation cache + future-skewed AQI cache + malformed targetDate injection
            localStorage.setItem('elev_35.690_139.692', 'NaN')
            localStorage.setItem(
                'aqi_35.69_139.69_today',
                JSON.stringify({ data: [188], ts: Date.now() + 86_400_000, date: '2026-05-02' })
            )
            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(startSec),
                        timeEnd: () => BigInt(startSec + 3600),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            valuesArray: () => new Float32Array([idx === 0 ? 21 : idx === 1 ? 1 : 50]),
                        }),
                    }),
                },
            ])

            const resSanitized = await fetchWeatherWithSDK(35.6895, 139.6917, '2026-05-02&injected=1', 0)
            expect(resSanitized).not.toBeNull()
            expect(resSanitized?.elevation).toBe(45)
            expect(Number.isFinite(resSanitized?.elevation)).toBe(true)
            expect(resSanitized?.forecast[0]?.airQuality).toBe(28)
            expect(requestedUrls.some((u) => u.includes('injected=1'))).toBe(false)
            expect(requestedUrls.some((u) => u.includes('air-quality') && u.includes('forecast_days=1'))).toBe(true)

            // 2. Dateless fresh AQI response (no hourly.time and null targetDate) must NOT bypass verification or poison cache
            localStorage.clear()
            returnDatelessAqi = true
            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(startSec),
                        timeEnd: () => BigInt(startSec + 3600),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            valuesArray: () => new Float32Array([idx === 0 ? 21 : idx === 1 ? 1 : 50]),
                        }),
                    }),
                },
            ])
            const resDatelessFresh = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
            expect(resDatelessFresh).not.toBeNull()
            expect(resDatelessFresh?.forecast[0]?.airQuality).toBeUndefined()
            expect(localStorage.getItem('aqi_35.69_139.69_today')).toBeNull()

            // 3. Corrupted non-numeric AQI cache (['bad']), calendar-invalid targetDate ('2026-02-31'), partial-null CAMS AQI ([null, 34]), and short/NaN uv_index
            localStorage.clear()
            localStorage.setItem(
                'aqi_35.69_139.69_today',
                JSON.stringify({ data: ['bad', {}], ts: Date.now(), date: '2026-05-02' })
            )
            fetchSpy.mockImplementation(async (input) => {
                const url = String(input)
                requestedUrls.push(url)
                if (url.includes('elevation')) {
                    return new Response(JSON.stringify({ elevation: [45] }), { status: 200 })
                }
                if (url.includes('air-quality')) {
                    return new Response(
                        JSON.stringify({
                            hourly: {
                                time: ['2026-05-02T00:00', '2026-05-02T01:00'],
                                us_aqi: [null, 34],
                            },
                        }),
                        { status: 200 }
                    )
                }
                return new Response(JSON.stringify({ hourly: {} }), { status: 200 })
            })
            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(startSec),
                        timeEnd: () => BigInt(startSec + 7200),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            // uv_index (idx 5) has NaN at hour 0 and is shorter (missing hour 1)
                            valuesArray: () =>
                                idx === 5
                                    ? new Float32Array([Number.NaN])
                                    : new Float32Array([idx === 0 ? 21 : idx === 1 ? 1 : 50, idx === 0 ? 22 : idx === 1 ? 2 : 55]),
                        }),
                    }),
                },
            ])
            const resPartialNull = await fetchWeatherWithSDK(35.6895, 139.6917, '2026-02-31', 0)
            expect(resPartialNull).not.toBeNull()
            expect(resPartialNull?.forecast).toHaveLength(2)
            expect(resPartialNull?.forecast[0]?.airQuality).toBeUndefined()
            expect(resPartialNull?.forecast[1]?.airQuality).toBe(34)
            expect(resPartialNull?.forecast[0]?.uvIndex).toBe(0)
            expect(resPartialNull?.forecast[1]?.uvIndex).toBe(0)
            expect(requestedUrls.some((u) => u.includes('2026-02-31'))).toBe(false)

            // 3b. Benign control: cached partial-null AQI ([null, 34]) hits cache without refetching and preserves undefined vs 34
            const aqiCallsBeforePartialHit = requestedUrls.filter((u) => u.includes('air-quality')).length
            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(startSec),
                        timeEnd: () => BigInt(startSec + 7200),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            valuesArray: () =>
                                new Float32Array([idx === 0 ? 21 : idx === 1 ? 1 : 50, idx === 0 ? 22 : idx === 1 ? 2 : 55]),
                        }),
                    }),
                },
            ])
            const resPartialCacheHit = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
            expect(resPartialCacheHit?.forecast[0]?.airQuality).toBeUndefined()
            expect(resPartialCacheHit?.forecast[1]?.airQuality).toBe(34)
            expect(requestedUrls.filter((u) => u.includes('air-quality')).length).toBe(aqiCallsBeforePartialHit)

            // 4. Corrupt non-numeric AQI cache MUST be evicted even when network refetch fails
            localStorage.setItem(
                'aqi_35.69_139.69_today',
                JSON.stringify({ data: ['bad'], ts: Date.now(), date: '2026-05-02' })
            )
            fetchSpy.mockImplementation(async () => new Response('error', { status: 503 }))
            mockFetchWeatherApi.mockResolvedValueOnce([
                {
                    utcOffsetSeconds: () => 0,
                    hourly: () => ({
                        time: () => BigInt(startSec),
                        timeEnd: () => BigInt(startSec + 3600),
                        interval: () => 3600,
                        variables: (idx: number) => ({
                            valuesArray: () => new Float32Array([idx === 0 ? 21 : idx === 1 ? 1 : 50]),
                        }),
                    }),
                },
            ])
            const resOfflineCorrupt = await fetchWeatherWithSDK(35.6895, 139.6917, null, 0)
            expect(resOfflineCorrupt).not.toBeNull()
            expect(resOfflineCorrupt?.forecast[0]?.airQuality).toBeUndefined()
            expect(localStorage.getItem('aqi_35.69_139.69_today')).toBeNull()
        } finally {
            fetchSpy.mockRestore()
        }
    })
})
