/**
 * @vitest-environment jsdom
 * Wave 2 Track C — Real Mounted Component Integration Sentinel
 * Verifies real AppClientLayer CREDENTIAL_ROTATED { force: true } wiring and
 * real InfoView scoped refresh / session-restored skip / hidden-tab dirty-flag flush & trip-switch reset.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'

interface MockChannelRecord {
    broadcastHandlers: Record<string, () => void>
    on: ReturnType<typeof vi.fn>
    subscribe: ReturnType<typeof vi.fn>
}

const {
    createdChannels,
    mockFetchLatestRecoveryKey,
    mockReloadTripDetail,
    mockReloadExpenses,
    mockGetExchangeRate,
    mockTripMutate,
    mockHaptic,
    mockLanguage,
    tripCache,
    tripState,
} = vi.hoisted(() => {
    const createdChannels: MockChannelRecord[] = []
    const tripCache: Record<string, { id: string; title: string; flight_info: Record<string, never>; hotel_info: never[]; members: never[] }> = {
        'trip-1': { id: 'trip-1', title: 'Tokyo Trip', flight_info: {}, hotel_info: [], members: [] },
        'trip-2': { id: 'trip-2', title: 'Kyoto Trip', flight_info: {}, hotel_info: [], members: [] },
    }
    return {
        createdChannels,
        mockFetchLatestRecoveryKey: vi.fn().mockResolvedValue(null),
        mockReloadTripDetail: vi.fn().mockResolvedValue(undefined),
        mockReloadExpenses: vi.fn().mockResolvedValue(undefined),
        mockGetExchangeRate: vi.fn().mockResolvedValue(0.22),
        mockTripMutate: vi.fn().mockResolvedValue(undefined),
        mockHaptic: { tap: vi.fn(), success: vi.fn(), error: vi.fn(), selection: vi.fn() },
        mockLanguage: { lang: 'zh', setLanguage: vi.fn(), t: (k: string) => k },
        tripCache,
        tripState: { activeTripId: 'trip-1' as string },
    }
})

vi.mock('next/navigation', () => ({
    usePathname: () => '/',
}))

vi.mock('next/dynamic', () => ({
    default: () => {
        const MockDynamic = () => null
        MockDynamic.displayName = 'MockDynamic'
        return MockDynamic
    },
}))

vi.mock('next/image', () => ({
    default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => React.createElement('img', props),
}))

vi.mock('@/components/auth/session-reauth-modal', () => ({
    SessionReauthModal: () => null,
}))

vi.mock('@/lib/LanguageContext', () => ({
    useLanguage: () => mockLanguage,
}))

vi.mock('sonner', () => ({
    toast: { info: vi.fn(), error: vi.fn(), warning: vi.fn(), success: vi.fn() },
}))

vi.mock('@/lib/supabase', () => ({
    getSupabaseClient: vi.fn(() => ({
        channel: vi.fn(() => {
            const broadcastHandlers: Record<string, () => void> = {}
            const rec: MockChannelRecord = {
                broadcastHandlers,
                on: vi.fn((_type: string, filter: { event?: string }, cb: () => void) => {
                    if (filter?.event) broadcastHandlers[filter.event] = cb
                    return rec
                }),
                subscribe: vi.fn(() => rec),
            }
            createdChannels.push(rec)
            return rec
        }),
        removeChannel: vi.fn(),
    })),
}))

vi.mock('@/lib/auth-session', () => ({
    initSessionLifecycleListener: vi.fn(() => vi.fn()),
    fetchLatestRecoveryKey: mockFetchLatestRecoveryKey,
    isUserLoggedIn: vi.fn(() => true),
}))

vi.mock('@/lib/trip-context', () => ({
    useTripContext: () => ({
        activeTripId: tripState.activeTripId,
        activeTrip: tripCache[tripState.activeTripId],
        mutate: mockTripMutate,
        userId: '11111111-1111-4111-8111-111111111111',
    }),
}))

const EMPTY_EXPENSES: never[] = []

vi.mock('react-virtuoso', () => ({
    Virtuoso: () => null,
}))

vi.mock('@/lib/hooks', () => ({
    useHaptic: () => mockHaptic,
    useTripDetail: () => ({
        trip: tripCache[tripState.activeTripId],
        isLoading: false,
        mutate: mockReloadTripDetail,
    }),
    useExpenses: () => ({
        expenses: EMPTY_EXPENSES,
        isLoading: false,
        mutate: mockReloadExpenses,
    }),
}))

vi.mock('@/lib/currency', () => ({
    getExchangeRate: (...args: unknown[]) => mockGetExchangeRate(...args),
}))

vi.mock('@/components/tools/GlobalTaxActuary', () => ({
    GlobalTaxActuary: () => null,
}))

vi.mock('@/components/expense-chart', () => ({
    ExpenseChart: () => null,
    CATEGORY_COLORS: {},
}))

vi.mock('@/components/expense-dialog', () => ({
    ExpenseDialog: () => null,
}))

vi.mock('@/components/ActuaryDialogCard', () => ({
    ActuaryDialogCard: () => null,
}))

vi.mock('@/components/ui/SyncStatusBadge', () => ({
    SyncStatusBadge: () => null,
}))

vi.mock('@/components/ui/counting-number', () => ({
    CountingNumber: ({ value }: { value: number }) => React.createElement('span', null, String(value)),
}))

vi.mock('@/lib/stores/tripStore', () => ({
    useTargetExpenseId: () => null,
    useTripStore: (selector: (s: { setTargetExpenseId: () => void }) => unknown) =>
        selector({ setTargetExpenseId: vi.fn() }),
}))

vi.mock('@/lib/stores/syncStatusStore', () => ({
    useSyncStatusStore: (selector?: (s: { pendingCount: number }) => unknown) =>
        selector ? selector({ pendingCount: 0 }) : { pendingCount: 0 },
}))

vi.mock('@/components/trip-switcher', () => ({
    TripSwitcher: () => null,
}))

vi.mock('@/components/views/info/FlightCard', () => ({
    FlightCard: () => null,
}))

vi.mock('@/components/views/info/BookingTab', () => ({
    BookingTab: () => null,
}))

vi.mock('@/components/ui/image-upload', () => ({
    ImageUpload: () => null,
}))

import { AppClientLayer } from '@/components/app-client-layer'
import { InfoView } from '@/components/views/info-view'
import { ToolsView } from '@/components/views/tools-view'

describe('Wave 2 Track C: Real Mounted Component Integration Sentinel', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        createdChannels.length = 0
        localStorage.clear()
        tripState.activeTripId = 'trip-1'
    })

    afterEach(() => {
        localStorage.clear()
    })

    it('real AppClientLayer passes { force: true } when CREDENTIAL_ROTATED broadcast arrives', () => {
        localStorage.setItem('user_uuid', '11111111-1111-4111-8111-111111111111')
        const { unmount } = render(<AppClientLayer />)

        expect(createdChannels.length).toBe(1)
        act(() => {
            createdChannels[0].broadcastHandlers['CREDENTIAL_ROTATED']?.()
        })

        expect(mockFetchLatestRecoveryKey).toHaveBeenCalledTimes(1)
        expect(mockFetchLatestRecoveryKey).toHaveBeenCalledWith({ force: true })
        unmount()
    })

    it('real InfoView enforces scoped refresh-active-view, skips session-restored, queues hidden dirty-flag, flushes once on focus, and clears on trip switch', async () => {
        const { rerender, unmount } = render(<InfoView isActive={false} />)

        // 1. Targeted refresh for another tab ("itinerary") must NOT wake or dirty InfoView
        await act(async () => {
            window.dispatchEvent(new CustomEvent('refresh-active-view', { detail: { target: 'itinerary' } }))
        })
        expect(mockReloadTripDetail).not.toHaveBeenCalled()
        expect(mockTripMutate).not.toHaveBeenCalled()

        // 2. session-restored must NOT refresh or dirty InfoView
        await act(async () => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'session-restored' } }))
        })
        rerender(<InfoView isActive={true} />)
        expect(mockReloadTripDetail).not.toHaveBeenCalled()
        expect(mockTripMutate).not.toHaveBeenCalled()

        // 3. notification-bell while hidden queues dirty-flag (zero immediate network call), then flushes ONCE on isActive=true
        rerender(<InfoView isActive={false} />)
        await act(async () => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'notification-bell' } }))
        })
        expect(mockReloadTripDetail).not.toHaveBeenCalled()

        await act(async () => {
            rerender(<InfoView isActive={true} />)
        })
        expect(mockReloadTripDetail).toHaveBeenCalledTimes(1)
        expect(mockTripMutate).toHaveBeenCalledTimes(1)

        // 4. Targeted refresh for "info" refreshes immediately when active
        await act(async () => {
            window.dispatchEvent(new CustomEvent('refresh-active-view', { detail: { target: 'info' } }))
        })
        expect(mockReloadTripDetail).toHaveBeenCalledTimes(2)
        expect(mockTripMutate).toHaveBeenCalledTimes(2)

        // 4b. Targeted refresh for "info" while HIDDEN queues dirty-flag (zero background fetch) and flushes ONCE on focus
        rerender(<InfoView isActive={false} />)
        await act(async () => {
            window.dispatchEvent(new CustomEvent('refresh-active-view', { detail: { target: 'info' } }))
        })
        expect(mockReloadTripDetail).toHaveBeenCalledTimes(2)
        expect(mockTripMutate).toHaveBeenCalledTimes(2)
        await act(async () => {
            rerender(<InfoView isActive={true} />)
        })
        expect(mockReloadTripDetail).toHaveBeenCalledTimes(3)
        expect(mockTripMutate).toHaveBeenCalledTimes(3)

        // 5. Dirty flag set while hidden is cleared when activeTripId switches before returning to foreground
        rerender(<InfoView isActive={false} />)
        await act(async () => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'notification-bell' } }))
        })
        tripState.activeTripId = 'trip-2'
        await act(async () => {
            rerender(<InfoView isActive={false} />)
        })
        await act(async () => {
            rerender(<InfoView isActive={true} />)
        })
        expect(mockReloadTripDetail).toHaveBeenCalledTimes(3)
        expect(mockTripMutate).toHaveBeenCalledTimes(3)

        unmount()
    })

    it('real ToolsView enforces scoped refresh-active-view, skips session-restored, queues hidden dirty-flag, flushes once on focus, and clears on trip switch', async () => {
        const { rerender, unmount } = render(<ToolsView isActive={false} />)
        await act(async () => {
            await Promise.resolve()
        })
        mockReloadExpenses.mockClear()
        mockTripMutate.mockClear()
        mockGetExchangeRate.mockClear()

        // 1. Targeted refresh for another tab ("itinerary") must NOT wake or dirty ToolsView
        await act(async () => {
            window.dispatchEvent(new CustomEvent('refresh-active-view', { detail: { target: 'itinerary' } }))
        })
        expect(mockReloadExpenses).not.toHaveBeenCalled()
        expect(mockTripMutate).not.toHaveBeenCalled()

        // 2. session-restored must NOT refresh or dirty ToolsView
        await act(async () => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'session-restored' } }))
        })
        await act(async () => {
            rerender(<ToolsView isActive={true} />)
        })
        expect(mockReloadExpenses).not.toHaveBeenCalled()
        expect(mockTripMutate).not.toHaveBeenCalled()

        // 3. notification-bell while hidden queues dirty-flag (zero immediate network call), then flushes ONCE on isActive=true
        await act(async () => {
            rerender(<ToolsView isActive={false} />)
        })
        await act(async () => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'notification-bell' } }))
        })
        expect(mockReloadExpenses).not.toHaveBeenCalled()

        await act(async () => {
            rerender(<ToolsView isActive={true} />)
        })
        expect(mockGetExchangeRate).toHaveBeenCalledTimes(1)
        expect(mockReloadExpenses).toHaveBeenCalledTimes(1)
        expect(mockTripMutate).toHaveBeenCalledTimes(1)

        // 4. Targeted refresh for "tools" while hidden queues dirty-flag and flushes ONCE on focus
        await act(async () => {
            rerender(<ToolsView isActive={false} />)
        })
        await act(async () => {
            window.dispatchEvent(new CustomEvent('refresh-active-view', { detail: { target: 'tools' } }))
        })
        expect(mockReloadExpenses).toHaveBeenCalledTimes(1)
        await act(async () => {
            rerender(<ToolsView isActive={true} />)
        })
        expect(mockReloadExpenses).toHaveBeenCalledTimes(2)
        expect(mockTripMutate).toHaveBeenCalledTimes(2)

        // 5. Dirty flag set while hidden is cleared when activeTripId switches before returning to foreground
        await act(async () => {
            rerender(<ToolsView isActive={false} />)
        })
        await act(async () => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'notification-bell' } }))
        })
        tripState.activeTripId = 'trip-2'
        await act(async () => {
            rerender(<ToolsView isActive={false} />)
        })
        await act(async () => {
            rerender(<ToolsView isActive={true} />)
        })
        expect(mockReloadExpenses).toHaveBeenCalledTimes(2)
        expect(mockTripMutate).toHaveBeenCalledTimes(2)

        unmount()
    })
})
