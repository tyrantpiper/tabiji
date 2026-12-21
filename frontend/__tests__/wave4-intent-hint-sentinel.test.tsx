import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const {
    mockStreamChat,
    mockStreamDeepResearch,
    mockGetSecureApiKey,
    mockGetCachedToken,
    mockEnsureValidSession,
    mockWasTransientFailure,
    mockTripContext,
} = vi.hoisted(() => ({
    mockStreamChat: vi.fn(),
    mockStreamDeepResearch: vi.fn(),
    mockGetSecureApiKey: vi.fn(() => 'mock-wave4-widget-test-key'),
    mockGetCachedToken: vi.fn(() => 'mock-session-jwt'),
    mockEnsureValidSession: vi.fn().mockResolvedValue('mock-session-jwt'),
    mockWasTransientFailure: vi.fn(() => false),
    mockTripContext: {
        activeTrip: { id: 'trip-1', title: 'Tokyo 5 Days', destination: 'Tokyo' },
        activeTripId: 'trip-1',
        userId: 'user-1',
    },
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
    useTripContext: () => mockTripContext,
}))

vi.mock('@/lib/stores/tripStore', () => ({
    useFocusedDay: () => 2,
}))

vi.mock('@/lib/hooks', () => ({
    useTripDetail: () => ({
        trip: { id: 'trip-1', title: 'Tokyo 5 Days', destination: 'Tokyo', items: [] },
    }),
}))

vi.mock('@/lib/polling-manager', () => ({
    useDynamicPolling: () => 0,
}))

vi.mock('@/lib/security', () => ({
    getSecureApiKey: () => mockGetSecureApiKey(),
}))

vi.mock('@/lib/stores/weatherStore', () => ({
    useWeatherStore: () => ({
        getWeatherData: () => null,
    }),
}))

vi.mock('@/lib/search-cache', () => ({
    setSearchCache: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/auth-session', () => ({
    getCachedToken: mockGetCachedToken,
    ensureValidSession: mockEnsureValidSession,
    wasLastAuthExchangeTransientFailure: mockWasTransientFailure,
}))

vi.mock('sonner', () => ({
    toast: {
        error: vi.fn(),
        info: vi.fn(),
        success: vi.fn(),
    },
}))

import ChatWidget from '@/components/chat-widget'
import { LanguageProvider } from '@/lib/LanguageContext'

describe('Wave 4 Module 4D: Structured intent_hint Sentinel Tests', () => {
    const originalFetch = global.fetch

    beforeEach(() => {
        vi.clearAllMocks()
        mockGetSecureApiKey.mockReturnValue('mock-wave4-widget-test-key')
        mockTripContext.activeTrip = { id: 'trip-1', title: 'Tokyo 5 Days', destination: 'Tokyo' }
        mockTripContext.activeTripId = 'trip-1'
        mockTripContext.userId = 'user-1'
        mockGetCachedToken.mockReturnValue('mock-session-jwt')
        mockEnsureValidSession.mockResolvedValue('mock-session-jwt')
        mockWasTransientFailure.mockReturnValue(false)
        localStorage.setItem('user_uuid', 'user-1')
        localStorage.setItem('user_nickname', 'Ryan')
        Element.prototype.scrollIntoView = vi.fn()
        global.ResizeObserver = class {
            observe = vi.fn()
            unobserve = vi.fn()
            disconnect = vi.fn()
        } as unknown as typeof ResizeObserver
        mockStreamChat.mockImplementation(async (_url, _msg, _hist, _key, handlers) => {
            handlers?.onStart?.()
            handlers?.onText?.('Done')
            handlers?.onDone?.({ model_used: 'gemini-3.5-flash-lite', raw_parts: [{ text: 'Done' }], sources: [] })
        })
        mockStreamDeepResearch.mockResolvedValue({
            supported: true,
            text: 'Deep report done',
            engine: 'gemini-flash-stream',
            sources: [],
        })
    })

    afterEach(() => {
        global.fetch = originalFetch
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

    it('sends intent_hint="diagnosis" for unedited checkup pill and clears after send', async () => {
        renderOpenChat()
        const checkupBtn = screen.getByRole('button', { name: /幫我看這行程順不順/ })
        fireEvent.click(checkupBtn)

        const sendBtn = screen.getByRole('button', { name: '發送訊息' })
        fireEvent.click(sendBtn)

        await waitFor(() => {
            expect(mockStreamChat).toHaveBeenCalledTimes(1)
        })
        expect(mockStreamChat.mock.calls[0][12]).toBe('diagnosis')

        // Subsequent manual message with identical text MUST NOT reuse stale hint
        const textarea = screen.getByRole('textbox')
        fireEvent.change(textarea, { target: { value: '幫我看這行程順不順？' } })
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => {
            expect(mockStreamChat).toHaveBeenCalledTimes(2)
        })
        expect(mockStreamChat.mock.calls[1][12]).toBeUndefined()
    })

    it('sends intent_hint="search" for greeting food/traffic pills and composer quick chips', async () => {
        renderOpenChat()

        fireEvent.click(screen.getByRole('button', { name: /推薦這附近必吃美食/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBe('search')

        fireEvent.click(screen.getByRole('button', { name: /今天行程交通怎麼搭/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(2))
        expect(mockStreamChat.mock.calls[1][12]).toBe('search')

        const exploreChip = screen.getByRole('button', { name: /探索周邊/ })
        fireEvent.click(exploreChip)
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(3))
        expect(mockStreamChat.mock.calls[2][12]).toBe('search')
    })

    it('clears intent_hint immediately when user manually edits text after clicking quick pill', async () => {
        renderOpenChat()
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))

        const textarea = screen.getByRole('textbox')
        fireEvent.change(textarea, { target: { value: '淺草寺怎麼樣？' } })
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))

        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBeUndefined()
    })

    it('clears intent_hint on missing API key early return and forwards intent_hint to /api/chat fallback', async () => {
        mockGetSecureApiKey.mockReturnValueOnce('')
        renderOpenChat()

        // 1. Click pill with no API key -> early return must clear ref, render localized notice, never touch sessionStorage
        window.sessionStorage.clear()
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        expect(mockStreamChat).not.toHaveBeenCalled()
        expect(screen.getByText(/請先設定 AI API Key/)).toBeInTheDocument()
        expect(window.sessionStorage.getItem('tabiji_pending_ai_import_content')).toBeNull()

        // Manual re-type after API key restored -> NO stale diagnosis hint and NO internal sentinel in chat history
        const textarea = screen.getByRole('textbox')
        fireEvent.change(textarea, { target: { value: '幫我看這行程順不順？' } })
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBeUndefined()
        const sentHistory = mockStreamChat.mock.calls[0][2] as Array<{ displayContent?: string }>
        expect(sentHistory.some((m) => m.displayContent === '__SETUP_REQUIRED__')).toBe(false)

        // 2. streamChat throws -> fallback POST /api/chat includes intent_hint
        mockStreamChat.mockRejectedValueOnce(new Error('stream down'))
        const fetchBodies: string[] = []
        global.fetch = vi.fn(async (_url, init) => {
            if (init?.body && typeof init.body === 'string') {
                fetchBodies.push(init.body)
            }
            return new Response(
                JSON.stringify({ response: 'fallback ok', raw_parts: [{ text: 'fallback ok' }], model_used: 'gemini-3.5-flash-lite' }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        }) as unknown as typeof fetch

        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))

        await waitFor(() => expect(fetchBodies.length).toBeGreaterThanOrEqual(1))
        const parsed = JSON.parse(fetchBodies[0])
        expect(parsed.intent_hint).toBe('diagnosis')
    })

    it('actual streamChat omits intent_hint when undefined and includes it across 401 retry when set', async () => {
        const { streamChat: realStreamChat } = await vi.importActual<typeof import('@/lib/sse-parser')>('@/lib/sse-parser')
        const seenBodies: Array<Record<string, unknown>> = []

        const makeOkStream = () =>
            new Response(
                new ReadableStream({
                    start(controller) {
                        controller.enqueue(new TextEncoder().encode('event: done\ndata: {"model_used":"m","raw_parts":[],"sources":[]}\n\n'))
                        controller.close()
                    },
                }),
                { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
            )

        // 1. Omitted when undefined
        global.fetch = vi.fn(async (_url, init) => {
            seenBodies.push(JSON.parse(String(init?.body || '{}')))
            return makeOkStream()
        }) as unknown as typeof fetch

        await realStreamChat('http://localhost:8008', 'hi', [], 'mock-stream-chat-test-key', {})
        expect('intent_hint' in seenBodies[0]).toBe(false)

        // 2. Included and preserved across 401 session JWT refresh retry
        seenBodies.length = 0
        let attempt = 0
        mockEnsureValidSession.mockResolvedValueOnce('refreshed-jwt')
        global.fetch = vi.fn(async (_url, init) => {
            attempt += 1
            seenBodies.push(JSON.parse(String(init?.body || '{}')))
            if (attempt === 1) {
                return new Response(JSON.stringify({ detail: 'Session expired' }), { status: 401 })
            }
            return makeOkStream()
        }) as unknown as typeof fetch

        await (realStreamChat as (...args: unknown[]) => Promise<void>)(
            'http://localhost:8008',
            '幫我看這行程順不順？',
            [],
            'mock-stream-chat-test-key',
            {},
            undefined,
            undefined,
            2,
            'user-1',
            undefined,
            undefined,
            'zh',
            'diagnosis'
        )
        expect(seenBodies).toHaveLength(2)
        expect(seenBodies[0].intent_hint).toBe('diagnosis')
        expect(seenBodies[1].intent_hint).toBe('diagnosis')
    })

    it('clears intent_hint on Deep Research early return so subsequent normal chat omits it', async () => {
        renderOpenChat()

        // Enable Deep Research via composer actions menu
        fireEvent.click(screen.getByRole('button', { name: '更多工具' }))
        fireEvent.click(screen.getByRole('button', { name: /深度研究/ }))

        // Click checkup quick pill (sets pendingIntentHintRef = diagnosis) and send under Deep Research
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamDeepResearch).toHaveBeenCalledTimes(1))
        expect(mockStreamChat).not.toHaveBeenCalled()

        // After Deep Research completes, mode auto-resets; sending same text manually omits hint
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '幫我看這行程順不順？' } })
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBeUndefined()
    })

    it('clears intent_hint when toggling Deep Research mode ON/OFF without sending', async () => {
        renderOpenChat()

        // Click checkup pill -> sets pendingIntentHintRef = diagnosis
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))

        // Toggle Deep Research ON via composer menu, then toggle OFF via active pill (without sending)
        fireEvent.click(screen.getByRole('button', { name: '更多工具' }))
        fireEvent.click(screen.getByRole('button', { name: /深度研究/ }))
        fireEvent.click(screen.getByRole('button', { name: '關閉深度研究模式' }))

        // Send unedited text -> hint MUST have been cleared by mode toggle
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBeUndefined()
    })

    it('clears intent_hint when activeTripId switches to another trip', async () => {
        const { rerender } = render(
            <LanguageProvider>
                <ChatWidget />
            </LanguageProvider>
        )
        fireEvent.click(screen.getByRole('button', { name: /Ryan AI/i }))

        // Select checkup pill on Trip 1 without sending
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))

        // Switch active trip to Trip 2 (effect closes chat and resets session state)
        mockTripContext.activeTrip = { id: 'trip-2', title: 'Osaka 3 Days', destination: 'Osaka' }
        mockTripContext.activeTripId = 'trip-2'
        rerender(
            <LanguageProvider>
                <ChatWidget />
            </LanguageProvider>
        )

        // Re-open chat and send -> stale hint from Trip 1 MUST NOT leak
        fireEvent.click(screen.getByRole('button', { name: /Ryan AI/i }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBeUndefined()
    })

    it('overwrites hint when switching pills, covers remaining quick chips, and clears hint on retry click', async () => {
        renderOpenChat()

        // Switch pill A (diagnosis) -> pill B (search) before sending
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))
        fireEvent.click(screen.getByRole('button', { name: /必吃拉麵/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(1))
        expect(mockStreamChat.mock.calls[0][12]).toBe('search')

        // Remaining quick chips: pharmacy & cafe
        fireEvent.click(screen.getByRole('button', { name: /應急藥妝/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(2))
        expect(mockStreamChat.mock.calls[1][12]).toBe('search')

        fireEvent.click(screen.getByRole('button', { name: /特色咖啡/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(3))
        expect(mockStreamChat.mock.calls[2][12]).toBe('search')

        // Trigger failure so retry button appears, click pill, then click retry -> hint cleared
        mockStreamChat.mockRejectedValueOnce(new Error('stream down'))
        global.fetch = vi.fn(async () => new Response(JSON.stringify({ detail: 'boom' }), { status: 500 })) as unknown as typeof fetch
        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        const retryBtn = await screen.findByRole('button', { name: /重新發送/ })

        fireEvent.click(screen.getByRole('button', { name: /幫我看這行程順不順/ }))
        fireEvent.click(retryBtn)
        fireEvent.click(screen.getByRole('button', { name: '發送訊息' }))
        await waitFor(() => expect(mockStreamChat).toHaveBeenCalledTimes(5))
        expect(mockStreamChat.mock.calls[4][12]).toBeUndefined()
    })
})
