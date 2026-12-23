/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import type { Trip } from '@/lib/itinerary-types'
import {
    PublicHoliday,
    __resetHolidayStoreForTesting,
    buildHolidayCacheKey,
    useHolidayStore,
} from '@/lib/stores/holidayStore'

let mockLang: 'zh' | 'en' = 'zh'

vi.mock('@/lib/LanguageContext', () => ({
    useLanguage: () => ({
        lang: mockLang,
        t: (key: string) => {
            const dict: Record<string, Record<string, string>> = {
                zh: {
                    hol_public_holiday: '國定假日',
                    hol_range_title: '行程區間含當地國定假日',
                    hol_day_banner_hint: '留意景點公休與人潮',
                    ov_overview_tab: '總覽',
                    ov_total_days: '天',
                    ov_total_spots: '個景點',
                    ov_total_budget: '預估總預算',
                    ov_cities_visited: '造訪城市',
                    ov_view_day: '查看當日',
                    ov_empty_day_prompt: '尚無行程',
                    add_activity: '新增景點',
                    cal_title: '調整旅行日期',
                    cal_select_range: '點選出發與結束日期',
                    cal_jump_to_today: '跳至今日',
                    cal_confirm_range: '確認變更日期',
                    cal_single_day: '1 天當日來回',
                    cal_days_nights: '{days} 天 {nights} 晚',
                },
                en: {
                    hol_public_holiday: 'Public Holiday',
                    hol_range_title: 'Local Public Holidays',
                    hol_day_banner_hint: 'Check closures & holiday crowds',
                    ov_overview_tab: 'Overview',
                    ov_total_days: 'Days',
                    ov_total_spots: 'Spots',
                    ov_total_budget: 'Budget',
                    ov_cities_visited: 'Cities',
                    ov_view_day: 'View Day',
                    ov_empty_day_prompt: 'No activities yet',
                    add_activity: 'Add Spot',
                    cal_title: 'Adjust Travel Dates',
                    cal_select_range: 'Select start and end dates',
                    cal_jump_to_today: 'Today',
                    cal_confirm_range: 'Confirm Dates',
                    cal_single_day: '1 Day Trip',
                    cal_days_nights: '{days}D {nights}N',
                },
            }
            return dict[mockLang][key] || key
        },
    }),
}))

vi.mock('@/lib/hooks', () => ({
    useHaptic: () => ({
        tap: vi.fn(),
        selection: vi.fn(),
        success: vi.fn(),
        error: vi.fn(),
    }),
}))

vi.mock('@/components/trip-switcher', () => ({
    TripSwitcher: () => <div data-testid="trip-switcher">TripSwitcher</div>,
}))

vi.mock('@/components/itinerary/ShareButton', () => ({
    ShareButton: () => <div data-testid="share-button" />,
}))

vi.mock('@/components/itinerary/TripMembersSheet', () => ({
    TripMembersSheet: () => <div data-testid="trip-members" />,
}))

vi.mock('@/components/itinerary/DailyWeatherStrip', () => ({
    DailyWeatherStrip: () => <div data-testid="daily-weather-strip" />,
}))

vi.mock('@/components/itinerary/MultiDayMasterMap', () => ({
    MultiDayMasterMap: () => <div data-testid="master-map" />,
}))

vi.mock('@/lib/stores/weatherStore', () => {
    const state = { fiveDayCache: {} as Record<string, unknown> }
    const useWeatherStore = Object.assign(
        (selector: (s: typeof state) => unknown) => selector(state),
        { getState: () => state }
    )
    return {
        useWeatherStore,
        fetchFiveDayForecastWithDedup: vi.fn(async () => ({})),
    }
})

vi.mock('@/components/ui/dialog', () => ({
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
        open ? <div role="dialog">{children}</div> : null,
    DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
        <div className={className}>{children}</div>
    ),
    DialogTitle: ({ children, className }: { children: React.ReactNode; className?: string }) => (
        <h2 className={className}>{children}</h2>
    ),
    DialogDescription: ({ children, className }: { children: React.ReactNode; className?: string }) => (
        <p className={className}>{children}</p>
    ),
}))

const MOTION_ONLY_PROPS = new Set([
    'layoutId',
    'initial',
    'animate',
    'exit',
    'transition',
    'whileHover',
    'whileTap',
])

vi.mock('framer-motion', () => ({
    motion: {
        div: ({
            children,
            ...props
        }: React.HTMLAttributes<HTMLDivElement> & Record<string, unknown>) => {
            const domProps: Record<string, unknown> = {}
            for (const [k, v] of Object.entries(props)) {
                if (!MOTION_ONLY_PROPS.has(k)) domProps[k] = v
            }
            return <div {...domProps}>{children}</div>
        },
    },
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

import { CalendarRangeSheet } from '@/components/itinerary/CalendarRangeSheet'
import { TripMasterOverview } from '@/components/itinerary/TripMasterOverview'
import { ItineraryHeader } from '@/components/itinerary/ItineraryHeader'

const CONSTITUTION_DAY: PublicHoliday = {
    date: '2026-05-03',
    local_name: '憲法記念日',
    name: 'Constitution Day',
    display_name_zh: '憲法記念日',
    display_name_en: 'Constitution Day',
    is_global: true,
}

const LONG_HOLIDAY: PublicHoliday = {
    date: '2026-05-04',
    local_name: 'Extremely Long Public Holiday Name That Must Truncate Cleanly On Mobile',
    name: 'Extremely Long Public Holiday Name That Must Truncate Cleanly On Mobile',
    display_name_zh: '超長國定假日名稱測試必須在小螢幕上正確截斷顯示避免破版',
    display_name_en: 'Extremely Long Public Holiday Name That Must Truncate Cleanly On Mobile',
    is_global: true,
}

describe('Public Holiday UI Component Rendering (Slice 4 RTL Verification)', () => {
    const origFetch = globalThis.fetch

    beforeEach(() => {
        mockLang = 'zh'
        __resetHolidayStoreForTesting()
    })

    afterEach(() => {
        globalThis.fetch = origFetch
        vi.restoreAllMocks()
    })

    it('CalendarRangeSheet renders dual non-overlapping dots when today is a holiday, scrollable range summary, and bilingual labels', async () => {
        const now = new Date()
        const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        const todayYear = now.getFullYear()

        const todayHoliday: PublicHoliday = {
            date: todayYmd,
            local_name: '今日國定假日',
            name: 'Today Public Holiday',
            display_name_zh: '今日國定假日',
            display_name_en: 'Today Public Holiday',
            is_global: true,
        }

        // Seed L1 cache for visible years to verify pure rendering without external network
        for (const y of [todayYear - 1, todayYear, todayYear + 1, todayYear + 2]) {
            useHolidayStore.getState().setEntry(buildHolidayCacheKey(y, 'JP'), {
                year: y,
                countrySpec: 'JP',
                supported: true,
                holidays: y === todayYear ? [todayHoliday] : [],
                fetchedAt: Date.now(),
            })
        }

        const { rerender } = render(
            <CalendarRangeSheet
                isOpen={true}
                onOpenChange={vi.fn()}
                currentStartDate={todayYmd}
                currentEndDate={todayYmd}
                countryCode="JP"
                onConfirm={vi.fn(async () => {})}
            />
        )

        // Day button contains accessible label and coexisting flex gap-0.5 dots (today + holiday = 2 dots)
        const todayBtn = screen.getByRole('button', { name: `${todayYmd} 今日國定假日` })
        const dotRow = todayBtn.querySelector('.gap-0\\.5')
        expect(dotRow).not.toBeNull()
        expect(dotRow?.querySelectorAll('span')).toHaveLength(2)

        // Bottom holiday range summary renders inside max-h-20 overflow-y-auto with truncate
        expect(screen.getByText('行程區間含當地國定假日')).toBeTruthy()
        expect(screen.getByText('今日國定假日')).toBeTruthy()
        const scrollWrap = document.querySelector('.max-h-20.overflow-y-auto')
        expect(scrollWrap).not.toBeNull()

        // Switch language to English
        mockLang = 'en'
        rerender(
            <CalendarRangeSheet
                isOpen={true}
                onOpenChange={vi.fn()}
                currentStartDate={todayYmd}
                currentEndDate={todayYmd}
                countryCode="JP"
                onConfirm={vi.fn(async () => {})}
            />
        )
        expect(screen.getByText('Local Public Holidays')).toBeTruthy()
        expect(screen.getByText('Today Public Holiday')).toBeTruthy()
    })

    it('CalendarRangeSheet performs zero fetches and renders zero holiday indicators when countryCode is null', async () => {
        const fetchSpy = vi.fn()
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        render(
            <CalendarRangeSheet
                isOpen={true}
                onOpenChange={vi.fn()}
                currentStartDate="2026-05-03"
                currentEndDate="2026-05-05"
                countryCode={null}
                onConfirm={vi.fn(async () => {})}
            />
        )

        await waitFor(() => {
            expect(fetchSpy).not.toHaveBeenCalled()
        })
        expect(screen.queryByText('行程區間含當地國定假日')).toBeNull()
    })

    it('TripMasterOverview renders truncated holiday pill only on holiday days and supports en/zh switching', async () => {
        const trip: Trip = {
            id: 'trip-gw',
            title: '東京黃金週',
            start_date: '2026-05-03',
            end_date: '2026-05-05',
            days: [
                { day: 1, activities: [] },
                { day: 2, activities: [] },
                { day: 3, activities: [] },
            ],
        }

        const holidaysByDay: Record<number, PublicHoliday> = {
            1: CONSTITUTION_DAY,
            2: LONG_HOLIDAY,
        }

        const { rerender } = render(
            <TripMasterOverview
                currentTrip={trip}
                dayNumbers={[1, 2, 3]}
                getDateInfo={(d) => ({ date: `05/0${2 + d}`, week: 'SUN' })}
                dailyLocs={{ 1: { name: 'Tokyo', lat: 35.69, lng: 139.69 } }}
                holidaysByDay={holidaysByDay}
                onSelectDay={vi.fn()}
                onAddActivityToDay={vi.fn()}
            />
        )

        await waitFor(() => {
            expect(screen.getByText('憲法記念日').className).toContain('truncate')
        })
        const badge2 = screen.getByText(LONG_HOLIDAY.display_name_zh)
        expect(badge2.className).toContain('truncate')

        // Day 3 card has NO holiday pill
        const day3Card = document.getElementById('overview-day-card-3')
        expect(day3Card?.querySelector('.bg-rose-500')).toBeNull()

        mockLang = 'en'
        rerender(
            <TripMasterOverview
                currentTrip={trip}
                dayNumbers={[1, 2, 3]}
                getDateInfo={(d) => ({ date: `05/0${2 + d}`, week: 'SUN' })}
                dailyLocs={{ 1: { name: 'Tokyo', lat: 35.69, lng: 139.69 } }}
                holidaysByDay={holidaysByDay}
                onSelectDay={vi.fn()}
                onAddActivityToDay={vi.fn()}
            />
        )
        await waitFor(() => {
            expect(screen.getByText('Constitution Day')).toBeTruthy()
        })
    })

    it('ItineraryHeader renders micro rose dot and accessible holiday aria-label only on holiday days', () => {
        const trip: Trip = {
            id: 'trip-hdr',
            title: '東京黃金週',
            start_date: '2026-05-03',
            end_date: '2026-05-04',
            days: [],
        }

        render(
            <ItineraryHeader
                currentTrip={trip}
                dayNumbers={[1, 2]}
                day={1}
                setDay={vi.fn()}
                onBack={vi.fn()}
                getDateInfo={(d) => ({ date: `05/0${2 + d}`, week: d === 1 ? 'SUN' : 'MON' })}
                holidaysByDay={{ 1: CONSTITUTION_DAY }}
                userId="u1"
                onRefresh={vi.fn(async () => {})}
                shouldShowDateSkeleton={false}
            />
        )

        const day1Btn = screen.getByRole('button', { name: 'Day 1, 05/03 (國定假日: 憲法記念日)' })
        expect(day1Btn.querySelector('.bg-rose-500')).not.toBeNull()

        const day2Btn = screen.getByRole('button', { name: 'Day 2, 05/04' })
        expect(day2Btn.querySelector('.bg-rose-500')).toBeNull()
    })
})
