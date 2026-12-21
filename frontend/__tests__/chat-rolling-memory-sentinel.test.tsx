import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import ChatWidget from '@/components/chat-widget'

const mockStreamChat = vi.fn()
const mockToastSuccess = vi.fn()
const mockToastInfo = vi.fn()
const mockToastError = vi.fn()

vi.mock('@/lib/sse-parser', () => ({
    streamChat: (...args: unknown[]) => mockStreamChat(...args),
    streamDeepResearch: vi.fn(),
    sanitizeGroundingSources: (sources: unknown[]) => sources,
}))

vi.mock('@/lib/trip-context', () => ({
    useTripContext: () => ({
        activeTrip: { id: 'trip-roll-1', title: '北海道 5 日遊', start_date: '2026-10-01', end_date: '2026-10-05', total_days: 5 },
        activeTripId: 'trip-roll-1',
        userId: 'user-roll-1',
    }),
}))

vi.mock('@/lib/stores/tripStore', () => ({
    useFocusedDay: () => 2,
}))

vi.mock('@/lib/hooks', () => ({
    useTripDetail: () => ({ trip: null }),
    useHaptic: () => ({ tap: vi.fn(), success: vi.fn(), error: vi.fn(), selection: vi.fn() }),
}))

vi.mock('@/lib/polling-manager', () => ({
    useDynamicPolling: () => 0,
}))

vi.mock('@/lib/security', () => ({
    getSecureApiKey: () => 'AIzaSy' + 'DummyRollingTestKey000000000',
}))

vi.mock('@/lib/stores/weatherStore', () => ({
    useWeatherStore: () => ({ getWeatherData: () => null }),
}))

vi.mock('@/lib/LanguageContext', () => ({
    useLanguage: () => ({
        lang: 'zh',
        t: (key: string) => key,
    }),
}))

vi.mock('@/lib/auth-session', () => ({
    getCachedToken: () => 'valid-jwt-roll',
    ensureValidSession: vi.fn().mockResolvedValue('valid-jwt-roll'),
    wasLastAuthExchangeTransientFailure: () => false,
}))

vi.mock('sonner', () => ({
    toast: {
        success: (...args: unknown[]) => mockToastSuccess(...args),
        info: (...args: unknown[]) => mockToastInfo(...args),
        error: (...args: unknown[]) => mockToastError(...args),
        warning: vi.fn(),
    },
}))

vi.mock('@/lib/api', () => ({
    API_HOST: 'http://localhost:8008',
}))

describe('Group A3: ChatWidget Seamless Rolling Memory Summary (>25 Messages Zero Gap)', () => {
    const origFetch = global.fetch

    beforeEach(() => {
        vi.clearAllMocks()
        localStorage.clear()
        localStorage.setItem('user_uuid', 'user-roll-1')
        localStorage.setItem('user_nickname', 'Ryan')
        localStorage.setItem('tabiji_session_token', 'valid-jwt-roll')
        Element.prototype.scrollIntoView = vi.fn()
        global.ResizeObserver = class {
            observe = vi.fn()
            unobserve = vi.fn()
            disconnect = vi.fn()
        } as unknown as typeof ResizeObserver
    })

    afterEach(() => {
        cleanup()
        global.fetch = origFetch
    })

    it('preserves 100% of middle turns past 25 messages and rolls forward on 2nd summary without dropping turns', async () => {
        const capturedStreamHistories: Array<Array<{ role: string; displayContent?: string; rawParts?: Array<{ text?: string }> }>> = []
        const capturedSummarizeBodies: Array<{ history: Array<{ role: string; displayContent: string }> }> = []

        mockStreamChat.mockImplementation(async (_url, msg, hist, _key, handlers) => {
            capturedStreamHistories.push(hist)
            handlers.onStart?.()
            handlers.onText?.(`Reply_${msg}`)
            handlers.onDone?.({
                model_used: 'gemini-3.5-flash-lite',
                raw_parts: [{ text: `Reply_${msg}` }],
                sources: [],
            })
        })

        let summarizeCall = 0
        global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            if (String(input).endsWith('/api/chat/summarize')) {
                summarizeCall += 1
                const body = JSON.parse(String(init?.body || '{}'))
                capturedSummarizeBodies.push(body)
                return new Response(
                    JSON.stringify({ summary: `ROLLING_SUMMARY_V${summarizeCall}` }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 200 })
        }) as unknown as typeof fetch

        render(<ChatWidget />)
        fireEvent.click(screen.getByRole('button', { name: /AI/i }))
        const textarea = await screen.findByRole('textbox')

        // Drive 17 full turns (34 non-greeting messages > MAX_HISTORY=25, triggering both 1st and 2nd rolling summaries)
        for (let i = 1; i <= 17; i++) {
            fireEvent.change(textarea, { target: { value: `Msg_${i}` } })
            fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false })
            await waitFor(() => {
                expect(screen.getByText(`Reply_Msg_${i}`)).toBeInTheDocument()
            })
            if (i === 11) {
                await waitFor(() => {
                    expect(capturedSummarizeBodies.length).toBeGreaterThanOrEqual(1)
                })
            }
            if (i === 16) {
                await waitFor(() => {
                    expect(capturedSummarizeBodies.length).toBeGreaterThanOrEqual(2)
                })
            }
        }

        // 1st summary triggered at turn 11 (20 non-greeting msgs -> summarizes Msg_1..Msg_5 = 10 msgs)
        expect(capturedSummarizeBodies.length).toBeGreaterThanOrEqual(2)
        const firstSumTexts = capturedSummarizeBodies[0].history.map((m) => m.displayContent)
        expect(firstSumTexts).toHaveLength(10)
        expect(firstSumTexts[0]).toBe('Msg_1')
        expect(firstSumTexts[9]).toBe('Reply_Msg_5')
        expect(firstSumTexts.some((t) => t === '__GREETING__')).toBe(false)

        // At turn 14 (26 non-greeting msgs > MAX_HISTORY=25):
        // Old bug dropped Msg_6..Msg_8 (indices 10..15)!
        // New rolling memory MUST send [ROLLING_SUMMARY_V1, Msg_6, Reply_Msg_6, ..., Msg_13, Reply_Msg_13] with ZERO gap!
        const histTurn14 = capturedStreamHistories[13]
        const turn14Texts = histTurn14.map((m) => m.displayContent || m.rawParts?.[0]?.text || '')
        expect(turn14Texts[0]).toContain('[對話記憶摘要] ROLLING_SUMMARY_V1')
        expect(turn14Texts[1]).toBe('Msg_6')
        expect(turn14Texts).toContain('Msg_7')
        expect(turn14Texts).toContain('Msg_8')
        expect(turn14Texts[turn14Texts.length - 1]).toBe('Reply_Msg_13')

        // 2nd rolling summary triggered at turn 16 (30 non-greeting msgs, uncovered=20):
        // MUST carry previous [對話記憶摘要] ROLLING_SUMMARY_V1 + Msg_6..Reply_Msg_10 seamlessly!
        const secondSumTexts = capturedSummarizeBodies[1].history.map((m) => m.displayContent)
        expect(secondSumTexts[0]).toContain('[對話記憶摘要] ROLLING_SUMMARY_V1')
        expect(secondSumTexts[1]).toBe('Msg_6')
        expect(secondSumTexts[secondSumTexts.length - 1]).toBe('Reply_Msg_10')

        // At turn 17 (32 non-greeting msgs, coveredCount=20):
        // MUST send [ROLLING_SUMMARY_V2, Msg_11, ..., Reply_Msg_16] with ZERO gap!
        const histTurn17 = capturedStreamHistories[16]
        const turn17Texts = histTurn17.map((m) => m.displayContent || m.rawParts?.[0]?.text || '')
        expect(turn17Texts[0]).toContain('[對話記憶摘要] ROLLING_SUMMARY_V2')
        expect(turn17Texts[1]).toBe('Msg_11')
        expect(turn17Texts[turn17Texts.length - 1]).toBe('Reply_Msg_16')
    })
})
