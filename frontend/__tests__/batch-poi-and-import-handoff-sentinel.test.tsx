import React from "react"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react"
import { extractItineraryFunctionCalls, parseRawPoiArgs, type POIData } from "@/components/chat/POIPreviewCard"
import BatchPOIPreviewCard from "@/components/chat/BatchPOIPreviewCard"
import { CreateTripModal } from "@/components/itinerary/TripDialogs"
import {
    PENDING_AI_IMPORT_STORAGE_KEY,
    stashPendingAiImport,
    consumePendingAiImport,
    clearPendingAiImport,
} from "@/lib/ai-import-handoff"
import { isGreetingMessage, computeRollingSummaryCutIndex } from "@/components/chat-widget"

const mockToastSuccess = vi.fn()
const mockToastError = vi.fn()
const mockToastWarning = vi.fn()
const mockToastInfo = vi.fn()
const mockCreateItem = vi.fn()
const mockMutateTrip = vi.fn()
const mockGlobalMutate = vi.fn()

vi.mock("sonner", () => ({
    toast: {
        success: (...args: unknown[]) => mockToastSuccess(...args),
        error: (...args: unknown[]) => mockToastError(...args),
        warning: (...args: unknown[]) => mockToastWarning(...args),
        info: (...args: unknown[]) => mockToastInfo(...args),
    },
}))

vi.mock("@/lib/LanguageContext", () => ({
    useLanguage: () => ({
        lang: "zh",
        t: (key: string) => key,
    }),
}))

vi.mock("@/lib/hooks", () => ({
    useHaptic: () => ({
        tap: vi.fn(),
        success: vi.fn(),
        error: vi.fn(),
        selection: vi.fn(),
    }),
}))

vi.mock("@/lib/trip-context", () => ({
    useTripContext: () => ({
        activeTripId: "trip-hkd-001",
        activeTrip: {
            id: "trip-hkd-001",
            title: "北海道 5 日遊",
            start_date: "2026-10-01",
            end_date: "2026-10-05",
            total_days: 5,
        },
        mutate: mockMutateTrip,
        userId: "user-001",
    }),
}))

vi.mock("swr", () => ({
    useSWRConfig: () => ({
        mutate: mockGlobalMutate,
    }),
}))

vi.mock("@/lib/api", () => ({
    API_HOST: "http://localhost:8008",
    itemsApi: {
        create: (...args: unknown[]) => mockCreateItem(...args),
    },
    tripsApi: {
        create: vi.fn(),
        save: vi.fn(),
        importToTrip: vi.fn(),
    },
    aiApi: {
        generateTrip: vi.fn(),
        generateTripStream: vi.fn(),
        parseMarkdown: vi.fn(),
    },
}))

vi.mock("@/lib/hooks/useTripRealtime", () => ({
    broadcastTripEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/components/chat/DateTimePickers", () => ({
    SingleDateCalendarPopover: ({ dayNumber, onChangeDay }: { dayNumber: number; onChangeDay: (d: number) => void }) => (
        <button
            type="button"
            data-testid="day-picker"
            onClick={() => onChangeDay(dayNumber + 1)}
        >
            Day {dayNumber}
        </button>
    ),
    ClockTimePickerPopover: ({ time, onChangeTime }: { time: string; onChangeTime: (t: string) => void }) => (
        <button
            type="button"
            data-testid="time-picker"
            onClick={() => onChangeTime("15:30")}
        >
            {time}
        </button>
    ),
}))

describe("Group A4: POIPreviewCard Normalizer (merge top + items[], stringified, aliases, dedup)", () => {
    it("merges top-level place with stringified items[], inherits top day, parses 'Day 2' & aliases, and dedupes", () => {
        const rawParts = [
            {
                functionCall: {
                    name: "add_itinerary_item",
                    args: {
                        day: "Day 2",
                        place: "北海道神宮",
                        lat: "43.0541",
                        lng: "141.3078",
                        items: JSON.stringify([
                            { name: "北海道神宮", desc: "札幌代表性神社" }, // same place & inherited day 2 -> merged, not duplicated
                            { title: "六花亭 圓山店", category: "cafe", lat: 43.0558, lng: 141.3144 },
                            { place_name: "圓山動物園", day: "第3天", lat: "not-a-number", lng: Infinity },
                        ]),
                    },
                },
            },
        ]

        const parsed = extractItineraryFunctionCalls(rawParts)
        expect(parsed).toHaveLength(3)

        expect(parsed[0].place_name).toBe("北海道神宮")
        expect(parsed[0].day_number).toBe(2)
        expect(parsed[0].lat).toBeCloseTo(43.0541)
        expect(parsed[0].desc).toBe("札幌代表性神社")

        expect(parsed[1].place_name).toBe("六花亭 圓山店")
        expect(parsed[1].day_number).toBe(2)

        expect(parsed[2].place_name).toBe("圓山動物園")
        expect(parsed[2].day_number).toBe(3)
        expect(parsed[2].lat).toBeUndefined()
        expect(parsed[2].lng).toBeUndefined()
    })

    it("parseRawPoiArgs falls back gracefully on invalid numbers and extracts ASCII & Chinese numeric days", () => {
        const p = parseRawPoiArgs({ title: "小樽運河", day: "Day 4", lat: Number.NaN, lng: "141.001" })
        expect(p.place_name).toBe("小樽運河")
        expect(p.day_number).toBe(4)
        expect(p.lat).toBeUndefined()
        expect(p.lng).toBeCloseTo(141.001)

        const pZh = parseRawPoiArgs({ place_name: "北海道神宮", day: "第二天" })
        expect(pZh.day_number).toBe(2)

        const pZh12 = parseRawPoiArgs({ place_name: "函館山", day_number: 0, day: "第十二天" })
        expect(pZh12.day_number).toBe(12)
    })
})

describe("Group A4: BatchPOIPreviewCard Streaming Append & Error Toasts", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterEach(() => {
        cleanup()
    })

    it("appends 3rd streamed POI without clobbering user's day/time edits on earlier items", async () => {
        const initialTwo: POIData[] = [
            { place_name: "北海道神宮", day_number: 2, time_slot: "09:00", lat: 43.0541, lng: 141.3078 },
            { place_name: "六花亭 圓山店", day_number: 2, time_slot: "11:00", lat: 43.0558, lng: 141.3144 },
        ]
        const { rerender } = render(
            <BatchPOIPreviewCard items={initialTwo} totalDays={5} tripStartDate="2026-10-01" />
        )

        expect(screen.getByText(/批次行程規劃 \(2 個地點\)/)).toBeInTheDocument()

        // User tweaks item 1 day from Day 2 -> Day 3 and time -> 15:30
        const dayButtons = screen.getAllByTestId("day-picker")
        const timeButtons = screen.getAllByTestId("time-picker")
        fireEvent.click(dayButtons[0])
        fireEvent.click(timeButtons[0])
        expect(screen.getAllByTestId("day-picker")[0]).toHaveTextContent("Day 3")
        expect(screen.getAllByTestId("time-picker")[0]).toHaveTextContent("15:30")

        // Stream delivers 3rd place!
        const streamedThree: POIData[] = [
            ...initialTwo,
            { place_name: "圓山公園", day_number: 2, time_slot: "13:30", lat: 43.0525, lng: 141.3121 },
        ]
        rerender(<BatchPOIPreviewCard items={streamedThree} totalDays={5} tripStartDate="2026-10-01" />)

        expect(screen.getByText(/批次行程規劃 \(3 個地點\)/)).toBeInTheDocument()
        expect(screen.getByText(/3\. 圓山公園/)).toBeInTheDocument()
        // User's edits on item 1 MUST survive the streaming append
        expect(screen.getAllByTestId("day-picker")[0]).toHaveTextContent("Day 3")
        expect(screen.getAllByTestId("time-picker")[0]).toHaveTextContent("15:30")
    })

    it("surfaces toast.warning on partial failure and toast.error on total failure during Add All", async () => {
        const items: POIData[] = [
            { place_name: "北海道神宮", day_number: 2, time_slot: "09:00" },
            { place_name: "六花亭 圓山店", day_number: 2, time_slot: "11:00" },
        ]
        const onAllAdded = vi.fn()

        // Case 1: Partial failure (1 ok, 1 fails) -> toast.warning, onAllAdded NOT called
        mockCreateItem
            .mockResolvedValueOnce({ id: "new-1" })
            .mockRejectedValueOnce(new Error("HTTP 500"))

        render(<BatchPOIPreviewCard items={items} totalDays={5} onAllAdded={onAllAdded} />)
        fireEvent.click(screen.getByRole("button", { name: /全部加入行程/ }))

        await waitFor(() => {
            expect(mockToastWarning).toHaveBeenCalledTimes(1)
        })
        expect(mockToastSuccess).not.toHaveBeenCalled()
        expect(onAllAdded).not.toHaveBeenCalled()

        // Case 2: Retry remaining 1 item and it fails -> toast.error
        mockCreateItem.mockRejectedValueOnce(new Error("Network offline"))
        fireEvent.click(screen.getByRole("button", { name: /全部加入行程/ }))

        await waitFor(() => {
            expect(mockToastError).toHaveBeenCalledTimes(1)
        })
    })

    it("prevents duplicate itemsApi.create calls when rapidly double-clicking single Add button", async () => {
        let resolveCreate!: (val: unknown) => void
        mockCreateItem.mockImplementationOnce(
            () => new Promise((resolve) => { resolveCreate = resolve })
        )
        const items: POIData[] = [
            { place_name: "北海道神宮", day_number: 2, time_slot: "09:00" },
            { place_name: "六花亭 圓山店", day_number: 2, time_slot: "11:00" },
        ]
        render(<BatchPOIPreviewCard items={items} totalDays={5} />)
        const addBtns = screen.getAllByRole("button", { name: /^加入$/ })
        fireEvent.click(addBtns[0])
        fireEvent.click(addBtns[0])
        expect(mockCreateItem).toHaveBeenCalledTimes(1)

        await act(async () => {
            resolveCreate({ id: "created-1" })
        })
        await waitFor(() => {
            expect(screen.getByText("已加")).toBeInTheDocument()
        })
    })
})

describe("Group A4: Root CreateTripModal ai-import-itinerary & Cross-Page Session Handoff", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        clearPendingAiImport()
    })

    afterEach(() => {
        cleanup()
        clearPendingAiImport()
    })

    it("opens AI Import wizard prefilled with Markdown on ai-import-itinerary event with exactly 1 toast", async () => {
        const mdSample = "## Day 1\n- 10:00 北海道神宮\n- 12:00 六花亭 圓山店"

        function Harness() {
            const [open, setOpen] = React.useState(false)
            return (
                <CreateTripModal
                    isOpen={open}
                    onOpenChange={setOpen}
                    userId="user-001"
                    activeTripId="trip-hkd-001"
                    trips={[{ id: "trip-hkd-001", title: "北海道 5 日遊", start_date: "2026-10-01", end_date: "2026-10-05", days: [] }]}
                    hideTrigger={true}
                    onSuccess={vi.fn()}
                />
            )
        }

        render(<Harness />)

        act(() => {
            window.dispatchEvent(new CustomEvent("ai-import-itinerary", { detail: { content: mdSample } }))
        })

        const textarea = await screen.findByRole("textbox")
        expect((textarea as HTMLTextAreaElement).value).toContain("北海道神宮")
        expect((textarea as HTMLTextAreaElement).value).toContain("六花亭 圓山店")
        expect(mockToastSuccess).toHaveBeenCalledTimes(1)

        // Closing modal clears stale importInitialText so a later manual open starts clean
        fireEvent.keyDown(document.body, { key: "Escape" })
        await waitFor(() => {
            expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
        })
    })

    it("consumes stashed sessionStorage payload once when CreateTripModal mounts after cross-page event", async () => {
        const mdSample = "## Day 2\n- 09:30 小樽運河\n- 13:00 三角市場"
        stashPendingAiImport(mdSample)
        expect(window.sessionStorage.getItem(PENDING_AI_IMPORT_STORAGE_KEY)).not.toBeNull()

        function Harness() {
            const [open, setOpen] = React.useState(false)
            return (
                <CreateTripModal
                    isOpen={open}
                    onOpenChange={setOpen}
                    userId="user-001"
                    activeTripId="trip-hkd-001"
                    trips={[{ id: "trip-hkd-001", title: "北海道 5 日遊", start_date: "2026-10-01", end_date: "2026-10-05", days: [] }]}
                    hideTrigger={true}
                    onSuccess={vi.fn()}
                />
            )
        }

        render(<Harness />)

        const textarea = await screen.findByRole("textbox")
        expect((textarea as HTMLTextAreaElement).value).toContain("小樽運河")
        expect(window.sessionStorage.getItem(PENDING_AI_IMPORT_STORAGE_KEY)).toBeNull()
        expect(consumePendingAiImport()).toBeNull()
        expect(mockToastSuccess).toHaveBeenCalledTimes(1)
    })

    it("handles Safari Private Mode sessionStorage SecurityError without throwing", () => {
        const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new DOMException("SecurityError")
        })
        const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new DOMException("SecurityError")
        })
        try {
            expect(() => stashPendingAiImport("## Day 1\n- Test")).not.toThrow()
            expect(consumePendingAiImport()).toBeNull()
        } finally {
            setSpy.mockRestore()
            getSpy.mockRestore()
        }
    })
})

describe("Group A3: Rolling Memory Summary Helpers (Zero Mid-Conversation Gap)", () => {
    it("filters __GREETING__ and aligns rolling cut index to role==='user' with zero gap past 25 messages", () => {
        expect(isGreetingMessage({ role: "model", displayContent: "__GREETING__" })).toBe(true)
        expect(isGreetingMessage({ role: "model", rawParts: [{ text: "__GREETING__" }] })).toBe(true)
        expect(isGreetingMessage({ role: "user", displayContent: "__GREETING__" })).toBe(false)
        expect(isGreetingMessage({ role: "model", displayContent: "Hello" })).toBe(false)

        // Build 26 non-greeting alternating messages: u0, m0, ..., u12, m12
        const msgs = Array.from({ length: 26 }, (_, idx) => ({
            role: (idx % 2 === 0 ? "user" : "model") as "user" | "model",
            id: idx,
        }))

        // At 20 messages, cut index with KEEP_RECENT=10 is 10 (role === 'user')
        const cut1 = computeRollingSummaryCutIndex(msgs.slice(0, 20), 10)
        expect(cut1).toBe(10)
        expect(msgs[cut1].role).toBe("user")

        // When 26 messages exist and coveredCount=10, slicing from coveredCount keeps ALL indices 10..25 (0 gap!)
        const uncoveredTail = msgs.slice(cut1)
        expect(uncoveredTail.map((m) => m.id)).toEqual(
            Array.from({ length: 16 }, (_, k) => k + 10)
        )

        // Odd-length array where rawCut lands on 'model' aligns cleanly to preceding 'user'
        const oddMsgs = msgs.slice(0, 21) // rawCut = 11 ('model') -> aligns to 10 ('user')
        const alignedOdd = computeRollingSummaryCutIndex(oddMsgs, 10)
        expect(alignedOdd).toBe(10)
        expect(oddMsgs[alignedOdd].role).toBe("user")
    })
})
