import React from "react"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react"
import "@testing-library/jest-dom"

import {
    MAX_TRIP_DAYS,
    parseLocalYmd,
    formatLocalYmd,
    addDaysLocal,
    diffDaysLocal,
    resolveTripTotalDays,
    clampTripDay,
} from "@/lib/trip-days"
import { getLeanItinerary } from "@/lib/getLeanItinerary"

const mockCreateItem = vi.fn()
const mockEnrichPoi = vi.fn()
const mockMutate = vi.fn()
const mockGlobalMutate = vi.fn()
let mockLang: "zh" | "en" = "zh"
let mockActiveTrip: Record<string, unknown> | null = {
    id: "trip-3day",
    title: "3 Day Kyoto Trip",
    start_date: "2026-05-01",
    end_date: "2026-05-03",
    // Deliberately NO `total_days` — mirrors real /api/trips payload before Phase 2
}

vi.mock("@/lib/LanguageContext", () => ({
    useLanguage: () => ({
        lang: mockLang,
        setLang: vi.fn(),
        t: (k: string) => k,
        isReady: true,
    }),
}))

vi.mock("@/lib/hooks", () => ({
    useHaptic: () => ({ tap: vi.fn(), selection: vi.fn(), success: vi.fn() }),
}))

vi.mock("@/lib/currency", () => ({
    getExchangeRate: vi.fn(async () => 0.22),
    getAllSupportedCurrencies: vi.fn(async () => []),
}))

vi.mock("@/lib/trip-context", () => ({
    useTripContext: () => ({
        activeTripId: mockActiveTrip?.id ?? null,
        activeTrip: mockActiveTrip,
        mutate: mockMutate,
        userId: "user-test-1",
    }),
}))

vi.mock("swr", () => ({
    useSWRConfig: () => ({ mutate: mockGlobalMutate }),
}))

vi.mock("@/lib/hooks/useTripRealtime", () => ({
    broadcastTripEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/api", () => ({
    itemsApi: {
        create: (...args: unknown[]) => mockCreateItem(...args),
    },
    poiApi: {
        enrich: (...args: unknown[]) => mockEnrichPoi(...args),
    },
    expensesApi: {
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    aiApi: {
        parseReceipt: vi.fn(),
    },
}))

vi.mock("next/dynamic", () => ({
    default: () => function MockDynamicComponent() {
        return <div data-testid="mock-dynamic-map" />
    },
}))

vi.mock("@/lib/hooks/usePoiPool", () => ({
    usePoiPool: () => ({
        poiList: [
            {
                id: "poi-1",
                title: "Senso-ji",
                category: "sightseeing",
                address: "Asakusa, Tokyo",
                lat: 35.7148,
                lng: 139.7967,
                is_pinned: false,
            },
        ],
        isLoading: false,
        importLink: vi.fn(),
        updateNote: vi.fn(),
        updateCategory: vi.fn(),
        togglePin: vi.fn(),
        deletePoi: vi.fn(),
    }),
}))

vi.mock("@/components/ui/dialog", () => ({
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div data-testid="mock-dialog">{children}</div> : null),
    DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
    DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("sonner", () => ({
    toast: {
        info: vi.fn(),
        success: vi.fn(),
        error: vi.fn(),
    },
}))

// Render Radix Popover inline so jsdom tests can interact with PopoverContent deterministically
vi.mock("@/components/ui/popover", () => {
    const PopoverContext = React.createContext<{ open: boolean; onOpenChange: (v: boolean) => void }>({
        open: false,
        onOpenChange: () => {},
    })

    return {
        Popover: ({
            open,
            onOpenChange,
            children,
        }: {
            open: boolean
            onOpenChange: (v: boolean) => void
            children: React.ReactNode
        }) => (
            <PopoverContext.Provider value={{ open, onOpenChange }}>
                <div>{children}</div>
            </PopoverContext.Provider>
        ),
        PopoverTrigger: ({ children }: { children: React.ReactElement<{ onClick?: () => void }> }) => {
            const { open, onOpenChange } = React.useContext(PopoverContext)
            return React.cloneElement(children, {
                onClick: () => onOpenChange(!open),
            })
        },
        PopoverContent: ({ children }: { children: React.ReactNode }) => {
            const { open } = React.useContext(PopoverContext)
            return open ? <div data-testid="popover-content">{children}</div> : null
        },
    }
})

import { SingleDateCalendarPopover } from "@/components/chat/DateTimePickers"
import POIPreviewCard from "@/components/chat/POIPreviewCard"
import BatchPOIPreviewCard from "@/components/chat/BatchPOIPreviewCard"
import { PoiPoolView } from "@/components/poi/PoiPoolView"
import { ExpenseDialog } from "@/components/expense-dialog"

describe("trip-days Single Source of Truth", () => {
    it("parseLocalYmd rejects malformed strings and JS silent date rollover", () => {
        expect(parseLocalYmd(null)).toBeNull()
        expect(parseLocalYmd(undefined)).toBeNull()
        expect(parseLocalYmd("")).toBeNull()
        expect(parseLocalYmd("TBD")).toBeNull()
        expect(parseLocalYmd("2026-02-31")).toBeNull()
        expect(parseLocalYmd("2026-02-29")).toBeNull()
        expect(parseLocalYmd("2026-04-31")).toBeNull()

        const leap = parseLocalYmd("2024-02-29")
        expect(leap).not.toBeNull()
        expect(formatLocalYmd(leap!)).toBe("2024-02-29")

        const iso = parseLocalYmd("2026-05-01T00:00:00Z")
        expect(iso).not.toBeNull()
        expect(formatLocalYmd(iso!)).toBe("2026-05-01")
    })

    it("diffDaysLocal and addDaysLocal are immune to DST 23h/25h transitions", () => {
        const springStart = parseLocalYmd("2026-03-07")!
        const springEnd = parseLocalYmd("2026-03-09")!
        expect(diffDaysLocal(springStart, springEnd)).toBe(2)

        const fallStart = parseLocalYmd("2026-10-31")!
        const fallEnd = parseLocalYmd("2026-11-02")!
        expect(diffDaysLocal(fallStart, fallEnd)).toBe(2)

        expect(formatLocalYmd(addDaysLocal(parseLocalYmd("2026-05-28")!, 9))).toBe("2026-06-06")
    })

    it("resolveTripTotalDays resolves 1/3/14-day trips accurately without defaulting to 7", () => {
        expect(resolveTripTotalDays(null)).toBe(1)
        expect(resolveTripTotalDays({})).toBe(1)
        expect(resolveTripTotalDays({ start_date: "2026-05-01", end_date: "2026-05-01" })).toBe(1)
        expect(resolveTripTotalDays({ start_date: "2026-05-01", end_date: "2026-05-03" })).toBe(3)
        expect(resolveTripTotalDays({ start_date: "2026-05-25", end_date: "2026-06-07" })).toBe(14)
    })

    it("guards 0ms optimistic shorten by excluding stale daily_locations when explicit dates exist", () => {
        const shortenedTrip = {
            start_date: "2026-05-01",
            end_date: "2026-05-03",
            total_days: 5,
            daily_locations: { "1": { name: "Tokyo" }, "5": { name: "Hakone" } },
            days: [{ day: 1 }, { day: 3 }],
        }
        expect(resolveTripTotalDays(shortenedTrip)).toBe(3)
    })

    it("preserves existing higher-day items on dirty trips and prefers primary tripDetail over stale fallback", () => {
        const dirtyTrip = {
            start_date: "2026-05-01",
            end_date: "2026-05-03",
            days: [{ day: 1 }, { day: 5 }],
        }
        expect(resolveTripTotalDays(dirtyTrip)).toBe(5)

        const freshDetail = { start_date: "2026-05-01", end_date: "2026-05-03", days: [{ day: 1 }] }
        const staleList = { start_date: "2026-05-01", end_date: "2026-05-07", total_days: 7 }
        expect(resolveTripTotalDays(freshDetail, staleList)).toBe(3)
    })

    it("handles draft trips without dates using positive integer daily_locations keys and MAX_TRIP_DAYS cap", () => {
        const draftTrip = {
            daily_locations: { "0": {}, foo: {}, "4": {} },
        }
        expect(resolveTripTotalDays(draftTrip)).toBe(4)

        const badOnlyKeys = {
            daily_locations: { "0": {}, bar: {} },
        }
        expect(resolveTripTotalDays(badOnlyKeys)).toBe(1)

        // Draft trip: primary daily_locations takes precedence over stale fallback daily_locations
        expect(
            resolveTripTotalDays(
                { daily_locations: { "1": {}, "2": {} } },
                { daily_locations: { "1": {}, "5": {} } }
            )
        ).toBe(2)

        const hugeTrip = {
            start_date: "2026-01-01",
            end_date: "2028-12-31",
        }
        expect(resolveTripTotalDays(hugeTrip)).toBe(MAX_TRIP_DAYS)
        expect(clampTripDay(999, 3)).toBe(3)
        expect(clampTripDay(-5, 3)).toBe(1)
        expect(clampTripDay(undefined, 3)).toBe(1)
    })
})

describe("SingleDateCalendarPopover strict day locking", () => {
    beforeEach(() => {
        mockLang = "zh"
    })

    it("AC-1: 3-day trip renders only Day 1..3 pills and disables out-of-range calendar dates", () => {
        const onChangeDay = vi.fn()
        render(
            <SingleDateCalendarPopover
                dayNumber={1}
                totalDays={3}
                tripStartDate="2026-05-01"
                onChangeDay={onChangeDay}
            />
        )

        fireEvent.click(screen.getByRole("button", { name: /Day 1/i }))

        // Quick Day Switch pills: strictly Day 1..3 (never Day 4..7)
        const popover = screen.getByTestId("popover-content")
        expect(popover).toHaveTextContent("Day 1")
        expect(popover).toHaveTextContent("Day 2")
        expect(popover).toHaveTextContent("Day 3")
        expect(popover).not.toHaveTextContent("Day 4")
        expect(popover).not.toHaveTextContent("Day 5")
        expect(popover).not.toHaveTextContent("Day 7")

        // Calendar cells: 1, 2, 3 enabled; 4..31 disabled
        const day2Cell = screen.getByRole("button", { name: "2" })
        const day4Cell = screen.getByRole("button", { name: "4" })
        const day25Cell = screen.getByRole("button", { name: "25" })
        expect(day2Cell).not.toBeDisabled()
        expect(day4Cell).toBeDisabled()
        expect(day25Cell).toBeDisabled()

        fireEvent.click(day4Cell)
        expect(onChangeDay).not.toHaveBeenCalled()

        // Single-month trip disables both prev & next month arrows so users cannot wander into empty months
        expect(screen.getByRole("button", { name: "上個月" })).toBeDisabled()
        expect(screen.getByRole("button", { name: "下個月" })).toBeDisabled()

        fireEvent.click(day2Cell)
        expect(onChangeDay).toHaveBeenCalledWith(2, "2026-05-02")
    })

    it("AC-2: 10-day cross-month trip shows Day 1..10 and aligns view month to selected day (bilingual header)", () => {
        mockLang = "en"
        const onChangeDay = vi.fn()
        render(
            <SingleDateCalendarPopover
                dayNumber={6}
                totalDays={10}
                tripStartDate="2026-05-28"
                onChangeDay={onChangeDay}
            />
        )

        // Day 6 of 2026-05-28 is 2026-06-02
        fireEvent.click(screen.getByRole("button", { name: /Day 6/i }))
        const popover = screen.getByTestId("popover-content")
        expect(popover).toHaveTextContent("Day 10")
        expect(popover).not.toHaveTextContent("Day 11")
        expect(popover).toHaveTextContent("Jun 2026")
        expect(popover).not.toHaveTextContent("年")

        // June 6 = Day 10 (enabled), June 7 = Day 11 (disabled)
        expect(screen.getByRole("button", { name: "6" })).not.toBeDisabled()
        expect(screen.getByRole("button", { name: "7" })).toBeDisabled()

        // Cross-month trip allows navigating back to May 2026, blocks July 2026
        expect(screen.getByRole("button", { name: "Previous month" })).not.toBeDisabled()
        expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled()

        fireEvent.click(screen.getByRole("button", { name: "Previous month" }))
        expect(popover).toHaveTextContent("May 2026")
        expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled()
        expect(screen.getByRole("button", { name: "Next month" })).not.toBeDisabled()

        // Navigate back to June and pick June 6 (Day 10)
        fireEvent.click(screen.getByRole("button", { name: "Next month" }))
        fireEvent.click(screen.getByRole("button", { name: "6" }))
        expect(onChangeDay).toHaveBeenCalledWith(10, "2026-06-06")
    })

    it("AC-3: draft trip without valid tripStartDate hides mini-calendar to prevent Day 25 bug", () => {
        const onChangeDay = vi.fn()
        const { rerender } = render(
            <SingleDateCalendarPopover
                dayNumber={1}
                totalDays={4}
                tripStartDate={null}
                onChangeDay={onChangeDay}
            />
        )

        fireEvent.click(screen.getByRole("button", { name: /Day 1/i }))
        const popover = screen.getByTestId("popover-content")
        expect(popover).toHaveTextContent("Day 4")
        expect(popover).not.toHaveTextContent("Day 5")
        expect(screen.queryByRole("button", { name: "25" })).not.toBeInTheDocument()

        // Malformed start_date ("TBD") also hides mini-calendar and renders no NaN/NaN
        rerender(
            <SingleDateCalendarPopover
                dayNumber={1}
                totalDays={3}
                tripStartDate="TBD"
                onChangeDay={onChangeDay}
            />
        )
        expect(document.body.textContent).not.toContain("NaN")
        expect(screen.queryByRole("button", { name: "25" })).not.toBeInTheDocument()
    })
})

describe("POIPreviewCard & BatchPOIPreviewCard clamping against real API activeTrip", () => {
    afterEach(() => {
        cleanup()
    })

    beforeEach(() => {
        mockLang = "zh"
        mockCreateItem.mockReset().mockResolvedValue({ status: "success" })
        mockEnrichPoi.mockReset().mockResolvedValue(null)
        mockActiveTrip = {
            id: "trip-3day",
            title: "3 Day Kyoto Trip",
            start_date: "2026-05-01",
            end_date: "2026-05-03",
            // Intentionally omitting total_days
        }
    })

    it("AC-4: POIPreviewCard clamps AI hallucinated day_number=9 to Day 3 on display & submit", async () => {
        render(
            <POIPreviewCard
                poiData={{
                    place_name: "Kiyomizu-dera",
                    category: "sightseeing",
                    day_number: 9,
                    time_slot: "10:00",
                    lat: 34.9949,
                    lng: 135.785,
                }}
            />
        )

        const trigger = screen.getByRole("button", { name: /Day 3/i })
        expect(trigger).toHaveTextContent("(05/03)")

        fireEvent.click(trigger)
        const popover = screen.getByTestId("popover-content")
        expect(popover).toHaveTextContent("Day 3")
        expect(popover).not.toHaveTextContent("Day 4")

        fireEvent.click(screen.getByRole("button", { name: /加入行程/i }))
        await waitFor(() => expect(mockCreateItem).toHaveBeenCalledTimes(1))
        expect(mockCreateItem).toHaveBeenCalledWith(expect.objectContaining({ day: 3 }))
    })

    it("AC-4: BatchPOIPreviewCard clamps hallucinated day_number=9 on render and Add All submit", async () => {
        render(
            <BatchPOIPreviewCard
                items={[
                    { place_name: "Fushimi Inari", day_number: 9, time_slot: "09:00", lat: 34.9671, lng: 135.7727 },
                    { place_name: "Gion", day_number: 2, time_slot: "15:00", lat: 35.0037, lng: 135.7786 },
                ]}
            />
        )

        expect(screen.getByRole("button", { name: /Day 3/i })).toHaveTextContent("(05/03)")
        expect(screen.getByRole("button", { name: /Day 2/i })).toHaveTextContent("(05/02)")

        fireEvent.click(screen.getByRole("button", { name: /全部加入行程/i }))
        await waitFor(() => expect(mockCreateItem).toHaveBeenCalledTimes(2))
        expect(mockCreateItem.mock.calls[0][0].day).toBe(3)
        expect(mockCreateItem.mock.calls[1][0].day).toBe(2)
    })
})

describe("getLeanItinerary total_days and timezone-safe dates", () => {
    it("AC-5: empty and sparse 5-day trips preserve total_days=5 and exact local YYYY-MM-DD dates", () => {
        const emptyFiveDay = getLeanItinerary(
            {
                title: "5 Day Hokkaido",
                start_date: "2026-05-01",
                end_date: "2026-05-05",
            },
            []
        )
        expect(emptyFiveDay).not.toBeNull()
        expect(emptyFiveDay!.total_days).toBe(5)
        expect(emptyFiveDay!.days).toEqual([])

        const sparseFiveDay = getLeanItinerary(
            {
                title: "5 Day Hokkaido",
                start_date: "2026-05-01",
                end_date: "2026-05-05",
            },
            [{ day_number: 1, time_slot: "09:00", place_name: "Sapporo Station" }]
        )
        expect(sparseFiveDay!.total_days).toBe(5)
        expect(sparseFiveDay!.days[0].date).toBe("2026-05-01")
    })

    it("accounts for second-parameter items max day_number (capped at 365)", () => {
        const noDateWithItems = getLeanItinerary(
            { title: "Draft Trip" },
            [{ day_number: 6, time_slot: "12:00", place_name: "Spot A" }]
        )
        expect(noDateWithItems!.total_days).toBe(6)

        const capped = getLeanItinerary(
            { title: "Extreme Draft" },
            [{ day_number: 999, time_slot: "12:00", place_name: "Spot B" }]
        )
        expect(capped!.total_days).toBe(MAX_TRIP_DAYS)
    })
})

describe("PoiPoolView & ExpenseDialog DOM regression coverage", () => {
    beforeEach(() => {
        mockLang = "en"
    })

    it("AC-5 (DOM): PoiPoolView renders exact trip day count & bilingual scheduling modal without stale totalDays inflation", async () => {
        const onAddPoiToTrip = vi.fn().mockResolvedValue(undefined)
        const fiveDayTrip = {
            id: "trip-5d",
            title: "5 Day Tokyo",
            start_date: "2026-05-01",
            end_date: "2026-05-05",
            // Intentionally omitting `days` array like real /api/trips
        } as unknown as import("@/lib/itinerary-types").Trip

        const twoDayTrip = {
            id: "trip-2d",
            title: "2 Day Weekend",
            start_date: "2026-06-01",
            end_date: "2026-06-02",
        } as unknown as import("@/lib/itinerary-types").Trip

        render(
            <PoiPoolView
                userId="user-test-1"
                currentTrip={null}
                allTrips={[fiveDayTrip, twoDayTrip]}
                totalDays={7}
                onBack={vi.fn()}
                onAddPoiToTrip={onAddPoiToTrip}
            />
        )

        // Open scheduling modal from POI card (homepage mode triggers Step 1 trip picker)
        const scheduleBtn = screen.getByRole("button", { name: /poi_add_to_trip/i })
        fireEvent.click(scheduleBtn)

        const dialog = screen.getByTestId("mock-dialog")
        // Step 1 shows exact day counts ("5 days", "2 days"), NOT "1 天"
        expect(dialog).toHaveTextContent("5 days")
        expect(dialog).toHaveTextContent("2 days")
        expect(dialog).not.toHaveTextContent("1 天")

        // Pick 5-day trip -> Step 2 renders 5 days (not hardcoded [1, 2, 3]) + English time presets
        fireEvent.click(screen.getByRole("button", { name: /5 Day Tokyo/i }))
        expect(dialog).toHaveTextContent("5/5")
        expect(dialog).toHaveTextContent("09:00 Morning")
        expect(dialog).not.toHaveTextContent("未定")
        expect(dialog).not.toHaveTextContent("上午")

        // Select Day 5, then go back and pick 2-day trip -> selected day MUST reset to Day 1 (not stay 5!)
        fireEvent.click(screen.getByRole("button", { name: /5\/5/i }))
        expect(dialog).toHaveTextContent("Add to Day 5")

        fireEvent.click(screen.getByRole("button", { name: /poi_back_to_trips/i }))
        fireEvent.click(screen.getByRole("button", { name: /2 Day Weekend/i }))
        expect(dialog).toHaveTextContent("Add to Day 1")
        expect(dialog).not.toHaveTextContent("6/3")

        fireEvent.click(screen.getByRole("button", { name: /Add to Day 1/i }))
        await waitFor(() => expect(onAddPoiToTrip).toHaveBeenCalledWith("trip-2d", 1, expect.objectContaining({ id: "poi-1" }), "未定"))
    })

    it("AC-5 (DOM): ExpenseDialog lists exact DST-safe days and degrades safely on malformed start_date", () => {
        const { rerender } = render(
            <ExpenseDialog
                open={true}
                onOpenChange={vi.fn()}
                editItem={null}
                activeTripId="trip-dst"
                activeTrip={{
                    id: "trip-dst",
                    title: "Autumn DST Trip",
                    start_date: "2026-10-31",
                    end_date: "2026-11-02",
                }}
                selectedCurrency="JPY"
                onSaveSuccess={vi.fn()}
            />
        )

        const options = screen.getAllByRole("option").map((o) => o.textContent)
        const dayOptions = options.filter((text) => text?.startsWith("Day "))
        expect(dayOptions).toEqual([
            "Day 1 (10/31)",
            "Day 2 (11/1)",
            "Day 3 (11/2)",
        ])

        // Malformed start_date ("TBD") degrades cleanly with zero NaN options
        rerender(
            <ExpenseDialog
                open={true}
                onOpenChange={vi.fn()}
                editItem={null}
                activeTripId="trip-bad"
                activeTrip={{
                    id: "trip-bad",
                    title: "Malformed Trip",
                    start_date: "TBD",
                    end_date: "2026-11-02",
                }}
                selectedCurrency="JPY"
                onSaveSuccess={vi.fn()}
            />
        )
        expect(document.body.textContent).not.toContain("NaN")
        expect(document.body.textContent).toContain("exp_select_trip_first")
    })

    it("AC-5 (DOM): ExpenseDialog preserves out-of-range existing expenseDate option when editing", async () => {
        render(
            <ExpenseDialog
                open={true}
                onOpenChange={vi.fn()}
                editItem={{
                    id: "exp-pretrip-1",
                    title: "Pre-booked Shinkansen",
                    amount: 14000,
                    amount_jpy: 14000,
                    category: "transport",
                    payment_method: "Credit Card",
                    is_public: true,
                    expense_date: "2026-04-20",
                    currency: "JPY",
                }}
                activeTripId="trip-3day"
                activeTrip={{
                    id: "trip-3day",
                    title: "3 Day Kyoto Trip",
                    start_date: "2026-05-01",
                    end_date: "2026-05-03",
                }}
                selectedCurrency="JPY"
                onSaveSuccess={vi.fn()}
            />
        )

        const dateSelect = screen
            .getAllByRole("combobox")
            .find((el) => el.tagName === "SELECT" && Array.from((el as HTMLSelectElement).options).some((o) => o.value === "2026-05-01")) as HTMLSelectElement | undefined

        expect(dateSelect).toBeDefined()
        await waitFor(() => {
            expect(dateSelect!.value).toBe("2026-04-20")
        })

        const optionValues = Array.from(dateSelect!.options).map((o) => o.value)
        expect(optionValues).toEqual(["2026-04-20", "2026-05-01", "2026-05-02", "2026-05-03"])

        // Switching to an in-range day works cleanly
        fireEvent.change(dateSelect!, { target: { value: "2026-05-02" } })
        expect(dateSelect!.value).toBe("2026-05-02")
        expect(Array.from(dateSelect!.options).map((o) => o.value)).toEqual([
            "2026-05-01",
            "2026-05-02",
            "2026-05-03",
        ])
    })

    it("AC-5b (DOM): ExpenseDialog normalizes space-separated Postgres timestamps for in-range, out-of-range, and new expenses", async () => {
        const trip = {
            id: "trip-pg-ts",
            title: "PG Timestamp Trip",
            start_date: "2026-05-01 00:00:00",
            end_date: "2026-05-03 00:00:00",
        }
        const getDateSelect = () =>
            screen
                .getAllByRole("combobox")
                .find(
                    (el) =>
                        el.tagName === "SELECT" &&
                        Array.from((el as HTMLSelectElement).options).some((o) => o.value === "2026-05-01")
                ) as HTMLSelectElement | undefined

        // 1. In-range space-separated timestamp folds cleanly onto Day 2 without spurious duplicate option
        const { rerender } = render(
            <ExpenseDialog
                open={true}
                onOpenChange={vi.fn()}
                editItem={{
                    id: "exp-pg-inrange",
                    title: "Ramen",
                    amount: 1200,
                    amount_jpy: 1200,
                    category: "food",
                    payment_method: "Cash",
                    is_public: true,
                    expense_date: "2026-05-02 12:30:00+00",
                    currency: "JPY",
                }}
                activeTripId="trip-pg-ts"
                activeTrip={trip}
                selectedCurrency="JPY"
                onSaveSuccess={vi.fn()}
            />
        )

        await waitFor(() => {
            expect(getDateSelect()?.value).toBe("2026-05-02")
        })
        expect(Array.from(getDateSelect()!.options).map((o) => o.value)).toEqual([
            "2026-05-01",
            "2026-05-02",
            "2026-05-03",
        ])

        // 2. Out-of-range space-separated timestamp normalizes cleanly to YYYY-MM-DD option
        rerender(
            <ExpenseDialog
                open={true}
                onOpenChange={vi.fn()}
                editItem={{
                    id: "exp-pg-outofrange",
                    title: "Flight Deposit",
                    amount: 35000,
                    amount_jpy: 35000,
                    category: "transport",
                    payment_method: "Credit Card",
                    is_public: true,
                    expense_date: "2026-04-20 08:15:00+00",
                    currency: "JPY",
                }}
                activeTripId="trip-pg-ts"
                activeTrip={trip}
                selectedCurrency="JPY"
                onSaveSuccess={vi.fn()}
            />
        )
        await waitFor(() => {
            expect(getDateSelect()?.value).toBe("2026-04-20")
        })
        expect(Array.from(getDateSelect()!.options).map((o) => o.value)).toEqual([
            "2026-04-20",
            "2026-05-01",
            "2026-05-02",
            "2026-05-03",
        ])

        // 3. New expense against space-separated trip start_date never creates a spurious raw timestamp option
        rerender(
            <ExpenseDialog
                open={true}
                onOpenChange={vi.fn()}
                editItem={null}
                activeTripId="trip-pg-ts"
                activeTrip={trip}
                selectedCurrency="JPY"
                onSaveSuccess={vi.fn()}
            />
        )
        await waitFor(() => {
            expect(["2026-05-01", "2026-05-02", "2026-05-03"]).toContain(getDateSelect()?.value)
        })
        expect(Array.from(getDateSelect()!.options).map((o) => o.value)).toEqual([
            "2026-05-01",
            "2026-05-02",
            "2026-05-03",
        ])
    })
})
