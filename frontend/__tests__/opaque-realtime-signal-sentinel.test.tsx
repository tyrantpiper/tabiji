import React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, act } from "@testing-library/react"
import fs from "node:fs"
import path from "node:path"
import { toast } from "sonner"
import {
  ALLOWED_REALTIME_EVENTS,
  sanitizeOpaqueBroadcastPayload,
  broadcastTripEvent,
  useTripRealtime,
  getClientSessionId,
  stripPrivateForBroadcast,
  filterVisiblePrivateItems,
  mergeIncomingWithLocalPrivate,
  type RealtimeTripEvent,
} from "@/lib/hooks/useTripRealtime"
import { InfoView } from "@/components/views/info-view"
import EditableDailyChecklist from "@/components/itinerary/EditableDailyChecklist"
import EditableDailyTips from "@/components/itinerary/EditableDailyTips"

const {
  mockSwrMutate,
  realtimeHandlers,
  sentPayloads,
  mockSupabaseChannel,
  mockRemoveChannel,
  mockTripDetailState,
} = vi.hoisted(() => {
  const mockSwrMutate = vi.fn()
  const realtimeHandlers: Record<string, (arg: { payload: Record<string, unknown> }) => void> = {}
  const sentPayloads: unknown[] = []
  const mockRemoveChannel = vi.fn()
  const mockSupabaseChannel = vi.fn(() => {
    const ch = {
      on: vi.fn((_type: string, filter: { event?: string }, cb: (arg: { payload: Record<string, unknown> }) => void) => {
        if (filter?.event) realtimeHandlers[filter.event] = cb
        return ch
      }),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        cb?.("SUBSCRIBED")
        return ch
      }),
      send: vi.fn(async (arg: unknown) => {
        sentPayloads.push(arg)
        return "ok"
      }),
    }
    return ch
  })
  const mockTripDetailState: { current: Record<string, unknown> } = {
    current: {
      trip: {
        id: "trip-info-1",
        title: "Tokyo Spring",
        flight_info: {
          outbound: [{ airline: "ANA", code: "NH852", pnr: "INITIAL-PNR", dep_airport: "TPE", arr_airport: "HND" }],
          inbound: [],
        },
        hotel_info: [{ name: "Park Hyatt Tokyo", booking_id: "HTL-001", address: "Shinjuku" }],
      },
      mutate: vi.fn(async () => undefined),
    },
  }
  return {
    mockSwrMutate,
    realtimeHandlers,
    sentPayloads,
    mockSupabaseChannel,
    mockRemoveChannel,
    mockTripDetailState,
  }
})

vi.mock("swr", () => ({
  useSWRConfig: () => ({ mutate: mockSwrMutate }),
}))

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({
    channel: mockSupabaseChannel,
    removeChannel: mockRemoveChannel,
  }),
}))

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}))

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={String(props.src || "")} alt={String(props.alt || "")} />
  ),
}))

vi.mock("@/lib/LanguageContext", () => ({
  useLanguage: () => ({
    t: (key: string) => key,
    lang: "zh",
  }),
}))

vi.mock("@/lib/trip-context", () => ({
  useTripContext: () => ({
    activeTripId: "trip-info-1",
    activeTrip: { id: "trip-info-1", title: "Tokyo Spring" },
    mutate: vi.fn(async () => undefined),
    userId: "user-B",
  }),
}))

const mockHaptic = { tap: vi.fn(), success: vi.fn(), error: vi.fn(), selection: vi.fn() }
vi.mock("@/lib/hooks", () => ({
  useHaptic: () => mockHaptic,
  useTripDetail: () => mockTripDetailState.current,
}))

vi.mock("@/lib/idb-storage", () => ({
  saveTripSnapshot: vi.fn(async () => undefined),
}))

vi.mock("@/components/trip-switcher", () => ({
  TripSwitcher: () => <div data-testid="trip-switcher" />,
}))

vi.mock("@/components/views/info/FlightCard", () => ({
  FlightCard: ({ data, isEditing }: { data: { airline?: string; pnr?: string }; isEditing: boolean }) => (
    <div data-testid="flight-card" data-editing={String(isEditing)}>
      {data.airline}:{data.pnr}
    </div>
  ),
}))

vi.mock("@/components/views/info/BookingTab", () => ({
  BookingTab: () => <div data-testid="booking-tab" />,
}))

vi.mock("@/components/ui/image-upload", () => ({
  ImageUpload: () => <div data-testid="image-upload" />,
}))

describe("Slice A1: True Opaque Realtime Signal Sentinel", () => {
  const frontendDir = path.resolve(__dirname, "..")

  beforeEach(() => {
    vi.clearAllMocks()
    sentPayloads.length = 0
    for (const k of Object.keys(realtimeHandlers)) delete realtimeHandlers[k]
    mockTripDetailState.current = {
      trip: {
        id: "trip-info-1",
        title: "Tokyo Spring",
        flight_info: {
          outbound: [{ airline: "ANA", code: "NH852", pnr: "INITIAL-PNR", dep_airport: "TPE", arr_airport: "HND" }],
          inbound: [],
        },
        hotel_info: [{ name: "Park Hyatt Tokyo", booking_id: "HTL-001", address: "Shinjuku" }],
      },
      mutate: vi.fn(async () => undefined),
    }
  })

  it("enforces strict per-event allowlists across all 9 realtime event types and strips all sensitive plaintext & UUIDs", () => {
    expect(Array.from(ALLOWED_REALTIME_EVENTS).sort()).toEqual([
      "capsule:unveil",
      "capsule:update",
      "checklist:update",
      "expense:update",
      "info:update",
      "item:mutate",
      "item:reorder",
      "tip:typing",
      "tip:update",
    ])

    // 1. info:update
    expect(
      sanitizeOpaqueBroadcastPayload("info:update", {
        scope: "flight_hotel",
        flight_info: { outbound: [{ pnr: "SECRET-PNR-999", seat: "12A" }] },
        hotel_info: [{ name: "Secret Hotel", booking_id: "CONF-888" }],
        title: "Private Title",
        cover_image: "https://example.com/secret.jpg",
      })
    ).toEqual({ scope: "flight_hotel" })
    expect(sanitizeOpaqueBroadcastPayload("info:update", { scope: "cover_image" })).toEqual({ scope: "cover_image" })
    expect(sanitizeOpaqueBroadcastPayload("info:update", { scope: "title" })).toEqual({ scope: "title" })
    expect(sanitizeOpaqueBroadcastPayload("info:update", { scope: "evil_scope" })).toEqual({})

    // 2. checklist:update — strict int 0..365 (never coerces "" to 0)
    expect(
      sanitizeOpaqueBroadcastPayload("checklist:update", {
        dayIndex: 1,
        items: [{ id: "1", text: "Secret Passport", is_private: true, private_owner_id: "uid-1" }],
      })
    ).toEqual({ dayIndex: 1 })
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: 0 })).toEqual({ dayIndex: 0 })
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: 365 })).toEqual({ dayIndex: 365 })
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: "" })).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: "1" })).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: -1 })).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: 366 })).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: 1.5 })).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", { dayIndex: Number.NaN })).toEqual({})

    // 3 & 4. tip:update & tip:typing
    for (const ev of ["tip:update", "tip:typing"]) {
      expect(
        sanitizeOpaqueBroadcastPayload(ev, {
          dayIndex: 2,
          type: "costs",
          data: [{ item: "Secret Sushi", amount: "9999", private_owner_id: "uid-1" }],
        })
      ).toEqual({ dayIndex: 2, type: "costs" })
      expect(sanitizeOpaqueBroadcastPayload(ev, { dayIndex: 2, type: "notes" })).toEqual({ dayIndex: 2, type: "notes" })
      expect(sanitizeOpaqueBroadcastPayload(ev, { dayIndex: 2, type: "tickets" })).toEqual({ dayIndex: 2, type: "tickets" })
      expect(sanitizeOpaqueBroadcastPayload(ev, { dayIndex: "", type: "invalid" })).toEqual({})
    }

    // 5. capsule:update
    expect(
      sanitizeOpaqueBroadcastPayload("capsule:update", {
        day_number: 3,
        action: "sealed",
        author_id: "raw-author-uuid-1234",
        content: "Private Diary",
        photo_url: "https://example.com/private.jpg",
      })
    ).toEqual({ day_number: 3, action: "sealed" })
    expect(sanitizeOpaqueBroadcastPayload("capsule:update", { day_number: 3, action: "tampered" })).toEqual({ day_number: 3 })

    // 6. capsule:unveil
    expect(
      sanitizeOpaqueBroadcastPayload("capsule:unveil", {
        day_number: 0,
        author_id: "raw-author-uuid-1234",
      })
    ).toEqual({ day_number: 0 })

    // 7. item:reorder — preserves 0ms drag mirror up to 500 valid IDs (1..64 chars)
    const oversized = Array.from({ length: 520 }, (_, i) => `item-${i}`)
    const reorderOut = sanitizeOpaqueBroadcastPayload("item:reorder", {
      dayNumber: 4,
      orderedItemIds: ["id-a", "", "   ", "x".repeat(65), 123, "id-b"],
      place_name: "Should Be Stripped",
    })
    expect(reorderOut).toEqual({ dayNumber: 4, orderedItemIds: ["id-a", "id-b"] })
    const boundedOut = sanitizeOpaqueBroadcastPayload("item:reorder", {
      dayNumber: 1,
      orderedItemIds: oversized,
    })
    expect((boundedOut.orderedItemIds as string[]).length).toBe(500)

    // 8. item:mutate — preserves all 6 actions
    for (const action of ["create", "update", "delete", "delete_day", "update_dates", "import"]) {
      expect(
        sanitizeOpaqueBroadcastPayload("item:mutate", {
          action,
          id: "act-123",
          dayNumber: 2,
          place: "Secret Spot",
          reservation_code: "RES-999",
        })
      ).toEqual({ action, id: "act-123", dayNumber: 2 })
    }
    expect(sanitizeOpaqueBroadcastPayload("item:mutate", { action: "drop_table" })).toEqual({})

    // 9. expense:update
    for (const action of ["create", "update", "delete"]) {
      expect(
        sanitizeOpaqueBroadcastPayload("expense:update", {
          action,
          id: "exp-1",
          deleted_id: "exp-2",
          title: "Secret Dinner",
          amount: 50000,
        })
      ).toEqual({ action, id: "exp-1", deleted_id: "exp-2" })
    }

    // Unknown event & non-object inputs
    expect(sanitizeOpaqueBroadcastPayload("evil:event", { scope: "flight_hotel" })).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("info:update", null)).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("info:update", ["array"])).toEqual({})

    // Prototype-chain inherited properties and unsafe IDs (__proto__ / control chars) MUST be rejected
    const protoBacked = Object.create({ scope: "flight_hotel", dayIndex: 1, action: "create", id: "proto-id" })
    expect(sanitizeOpaqueBroadcastPayload("info:update", protoBacked)).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("checklist:update", protoBacked)).toEqual({})
    expect(sanitizeOpaqueBroadcastPayload("item:mutate", protoBacked)).toEqual({})
    expect(
      sanitizeOpaqueBroadcastPayload("item:reorder", {
        dayNumber: 1,
        orderedItemIds: ["__proto__", "constructor", "prototype", "bad\nid", "bad\x00id", "valid-1"],
      })
    ).toEqual({ dayNumber: 1, orderedItemIds: ["valid-1"] })
    expect(
      sanitizeOpaqueBroadcastPayload("item:mutate", { action: "delete", id: "__proto__" })
    ).toEqual({ action: "delete" })
  })

  it("blocks outbound envelope spoofing and unknown events in broadcastTripEvent", async () => {
    function SubscribedHost() {
      useTripRealtime("trip-sec-1", "user-A")
      return null
    }
    const { unmount } = render(<SubscribedHost />)

    // Attempt to spoof senderSessionId, tripId, timestamp, event AND smuggle PNR / UUIDs
    await broadcastTripEvent("trip-sec-1", "info:update", {
      scope: "flight_hotel",
      senderSessionId: "spoofed-session",
      tripId: "other-trip-id",
      timestamp: 1,
      event: "item:mutate",
      flight_info: { outbound: [{ pnr: "PNR-LEAK-777", seat: "1A" }] },
      hotel_info: [{ name: "Mandarin Oriental", booking_id: "HTL-LEAK-888" }],
    })

    // Attempt unknown event via type cast
    await broadcastTripEvent("trip-sec-1", "evil:inject" as unknown as RealtimeTripEvent, {
      secret: "should-never-send",
    })

    expect(sentPayloads).toHaveLength(1)
    const sent = sentPayloads[0] as { event: string; payload: Record<string, unknown> }
    expect(sent.event).toBe("collab:event")
    expect(sent.payload.event).toBe("info:update")
    expect(sent.payload.tripId).toBe("trip-sec-1")
    expect(sent.payload.senderSessionId).toBe(getClientSessionId())
    expect(typeof sent.payload.timestamp).toBe("number")
    expect((sent.payload.timestamp as number) > 1_000_000_000_000).toBe(true)
    expect(sent.payload.scope).toBe("flight_hotel")

    const wire = JSON.stringify(sent)
    expect(wire).not.toContain("PNR-LEAK-777")
    expect(wire).not.toContain("HTL-LEAK-888")
    expect(wire).not.toContain("Mandarin Oriental")
    expect(wire).not.toContain("spoofed-session")
    expect(wire).not.toContain("other-trip-id")
    expect(wire).not.toContain("should-never-send")
    unmount()
  })

  it("rejects unknown inbound events, sanitizes forged plaintext fields, and triggers SWR revalidation", () => {
    function ReceiverHost() {
      useTripRealtime("trip-rx-1", "user-B")
      return null
    }
    const received: Array<Record<string, unknown>> = []
    const onCollab = (e: Event) => received.push((e as CustomEvent).detail)
    window.addEventListener("tabiji:collab-event", onCollab)

    try {
      const { unmount } = render(<ReceiverHost />)
      const cb = realtimeHandlers["collab:event"]
      expect(typeof cb).toBe("function")

      // Unknown event MUST be rejected completely
      act(() => {
        cb({
          payload: {
            event: "admin:override",
            senderSessionId: "attacker-session",
            payload: "evil",
          },
        })
      })
      expect(received).toHaveLength(0)
      expect(mockSwrMutate).not.toHaveBeenCalled()

      // Forged info:update with PNR/hotel plaintext MUST be stripped before dispatch
      act(() => {
        cb({
          payload: {
            event: "info:update",
            senderSessionId: "remote-1",
            scope: "flight_hotel",
            flight_info: { outbound: [{ pnr: "FORGED-PNR" }] },
            hotel_info: [{ name: "Forged Hotel" }],
            author_id: "leaked-uuid",
          },
        })
      })
      expect(received).toHaveLength(1)
      expect(received[0]).toEqual({
        event: "info:update",
        senderSessionId: "remote-1",
        scope: "flight_hotel",
      })
      expect(mockSwrMutate).toHaveBeenCalledTimes(1)
      expect(mockSwrMutate.mock.calls[0][1]).toBeUndefined()
      expect(mockSwrMutate.mock.calls[0][2]).toEqual({ revalidate: true })

      // Forged capsule:update MUST strip author_id & content
      act(() => {
        cb({
          payload: {
            event: "capsule:update",
            senderSessionId: "remote-1",
            day_number: 2,
            action: "sealed",
            author_id: "raw-uuid-secret",
            content: "secret diary",
          },
        })
      })
      expect(received[1]).toEqual({
        event: "capsule:update",
        senderSessionId: "remote-1",
        day_number: 2,
        action: "sealed",
      })

      // Cross-trip mismatched tripId and array payload MUST be rejected completely
      act(() => {
        cb({
          payload: {
            event: "info:update",
            tripId: "other-trip-999",
            senderSessionId: "attacker-2",
            scope: "flight_hotel",
          },
        })
        cb({ payload: [] as unknown as Record<string, unknown> })
      })
      expect(received).toHaveLength(2)
      unmount()
    } finally {
      window.removeEventListener("tabiji:collab-event", onCollab)
    }
  })

  it("InfoView filters info:update by scope during editing and ignores untrusted wire flight_info/hotel_info", () => {
    const { rerender } = render(<InfoView isActive={true} />)
    expect(screen.getByTestId("flight-card").textContent).toContain("ANA:INITIAL-PNR")

    // 1. Not editing: direct untrusted flight_info in collab event MUST NOT overwrite state
    act(() => {
      window.dispatchEvent(
        new CustomEvent("tabiji:collab-event", {
          detail: {
            event: "info:update",
            scope: "flight_hotel",
            flight_info: { outbound: [{ airline: "EVIL", pnr: "HACKED" }] },
          },
        })
      )
    })
    expect(screen.getByTestId("flight-card").textContent).toContain("ANA:INITIAL-PNR")
    expect(toast.info).not.toHaveBeenCalled()

    // 2. Enter edit mode
    fireEvent.click(screen.getByRole("button", { name: /edit/i }))
    expect(screen.getByTestId("flight-card").getAttribute("data-editing")).toBe("true")

    // 3. Cover/title scope updates MUST NOT trigger a false flight-draft toast
    act(() => {
      window.dispatchEvent(
        new CustomEvent("tabiji:collab-event", {
          detail: { event: "info:update", scope: "cover_image" },
        })
      )
      window.dispatchEvent(
        new CustomEvent("tabiji:collab-event", {
          detail: { event: "info:update", scope: "title" },
        })
      )
    })
    expect(toast.info).not.toHaveBeenCalled()

    // 4. flight_hotel scope while editing MUST show draft-protection toast and preserve draft even if SWR updates
    act(() => {
      window.dispatchEvent(
        new CustomEvent("tabiji:collab-event", {
          detail: { event: "info:update", scope: "flight_hotel" },
        })
      )
    })
    expect(toast.info).toHaveBeenCalledTimes(1)

    // Simulate SWR revalidation arriving while still editing -> L4 lock preserves draft
    mockTripDetailState.current = {
      trip: {
        id: "trip-info-1",
        title: "Tokyo Spring",
        flight_info: {
          outbound: [{ airline: "JAL", code: "JL096", pnr: "SERVER-NEW-PNR", dep_airport: "TPE", arr_airport: "HND" }],
          inbound: [],
        },
        hotel_info: [{ name: "Updated Hotel", booking_id: "HTL-002", address: "Ginza" }],
      },
      mutate: vi.fn(async () => undefined),
    }
    rerender(<InfoView isActive={true} />)
    expect(screen.getByTestId("flight-card").textContent).toContain("ANA:INITIAL-PNR")
  })

  it("EditableDailyChecklist & EditableDailyTips preserve L4 active drafts across SWR prop updates", () => {
    const { rerender } = render(
      <div>
        <EditableDailyChecklist
          tripId="trip-l4"
          day={1}
          items={[{ id: "c1", text: "Passport", checked: false }]}
          onUpdate={vi.fn().mockResolvedValue(true)}
          userId="user-B"
        />
        <EditableDailyTips
          tripId="trip-l4"
          day={1}
          displaySection="notes"
          notes={[{ icon: "⚠️", title: "Original Note", content: "Details" }]}
          costs={[]}
          tickets={[]}
          onUpdate={vi.fn().mockResolvedValue(true)}
          userId="user-B"
        />
      </div>
    )

    // Enter edit mode on both cards
    const editButtons = screen.getAllByRole("button", { name: /編輯/ })
    fireEvent.click(editButtons[0])
    fireEvent.click(editButtons[1])

    // Mutate inputs as local drafts
    fireEvent.change(screen.getByDisplayValue("Passport"), { target: { value: "My Draft Passport" } })
    fireEvent.change(screen.getByDisplayValue("Original Note"), { target: { value: "My Draft Note" } })

    // Re-render with updated SWR props while editing -> active drafts MUST remain untouched
    rerender(
      <div>
        <EditableDailyChecklist
          tripId="trip-l4"
          day={1}
          items={[{ id: "c1", text: "Server Updated Passport", checked: true }]}
          onUpdate={vi.fn().mockResolvedValue(true)}
          userId="user-B"
        />
        <EditableDailyTips
          tripId="trip-l4"
          day={1}
          displaySection="notes"
          notes={[{ icon: "⚠️", title: "Server Updated Note", content: "New" }]}
          costs={[]}
          tickets={[]}
          onUpdate={vi.fn().mockResolvedValue(true)}
          userId="user-B"
        />
      </div>
    )
    expect(screen.getByDisplayValue("My Draft Passport")).toBeDefined()
    expect(screen.getByDisplayValue("My Draft Note")).toBeDefined()

    // Cancel edit -> L4 lock releases and latest authenticated SWR props sync in cleanly
    const cancelButtons = screen.getAllByRole("button", { name: /取消/ })
    fireEvent.click(cancelButtons[0])
    fireEvent.click(cancelButtons[1])
    expect(screen.getByText("Server Updated Passport")).toBeDefined()
    expect(screen.getByText("Server Updated Note")).toBeDefined()
  })

  it("EditableDailyChecklist heals to fresher concurrent SWR items after a failed mutation rollback", async () => {
    let resolveUpdate!: (val: boolean) => void
    const failingUpdate = vi.fn(() => new Promise<boolean>((resolve) => { resolveUpdate = resolve }))
    const initialItems = [{ id: "c1", text: "Passport", checked: false }]
    const fresherSwrItems = [
      { id: "c1", text: "Passport", checked: false },
      { id: "c2", text: "Remote Umbrella", checked: false },
    ]

    const { rerender } = render(
      <EditableDailyChecklist
        tripId="trip-race"
        day={1}
        items={initialItems}
        onUpdate={failingUpdate}
        userId="user-B"
      />
    )

    // Start adding a new item -> mutation is in-flight
    fireEvent.click(screen.getByRole("button", { name: /新增/ }))
    fireEvent.change(screen.getByPlaceholderText(/護照/), { target: { value: "Local Hat" } })
    fireEvent.click(screen.getByRole("button", { name: /確認|儲存|加入|新增項目/ }))
    expect(failingUpdate).toHaveBeenCalledTimes(1)

    // Concurrent SWR update arrives while mutation is still in-flight
    rerender(
      <EditableDailyChecklist
        tripId="trip-race"
        day={1}
        items={fresherSwrItems}
        onUpdate={failingUpdate}
        userId="user-B"
      />
    )

    // In-flight mutation fails -> rollback MUST NOT suppress fresher SWR prop
    await act(async () => {
      resolveUpdate(false)
    })

    // Close add form (still open because add failed) -> fresher SWR item MUST sync into DOM
    fireEvent.click(screen.getByRole("button", { name: /取消/ }))
    expect(screen.getByText("Remote Umbrella")).toBeDefined()
    expect(screen.queryByText("Local Hat")).toBeNull()
  })

  it("EditableDailyTips preserves newly committed cost when background SWR arrived during drafting", async () => {
    const succeedingUpdate = vi.fn().mockResolvedValue(true)
    const costs1 = [{ item: "Ramen", amount: "1200", currency: "JPY" }]
    const costs2 = [
      { item: "Ramen", amount: "1200", currency: "JPY" },
      { item: "Background Coffee", amount: "500", currency: "JPY" },
    ]

    const { rerender } = render(
      <EditableDailyTips
        tripId="trip-tips-race"
        day={1}
        displaySection="costs"
        notes={[]}
        costs={costs1}
        tickets={[]}
        defaultCurrency="JPY"
        onUpdate={succeedingUpdate}
        userId="user-B"
      />
    )

    // Open Add Cost draft
    fireEvent.click(screen.getByRole("button", { name: /新增/ }))
    fireEvent.change(screen.getByPlaceholderText(/項目/), { target: { value: "Sushi" } })
    fireEvent.change(screen.getByPlaceholderText(/金額/), { target: { value: "3000" } })

    // Background SWR poll delivers costs2 while user is drafting
    rerender(
      <EditableDailyTips
        tripId="trip-tips-race"
        day={1}
        displaySection="costs"
        notes={[]}
        costs={costs2}
        tickets={[]}
        defaultCurrency="JPY"
        onUpdate={succeedingUpdate}
        userId="user-B"
      />
    )

    // User saves Sushi (onUpdate returns true before parent delivers post-save costs3)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^新增$/ }))
    })
    expect(succeedingUpdate).toHaveBeenCalledTimes(1)

    // Freshly committed Sushi MUST remain visible (not clobbered by pre-save costs2!)
    expect(screen.getByText("Sushi")).toBeDefined()
  })

  it("keeps backward-compatible helper exports functional and verifies zero plaintext broadcast calls in all 6 source files", () => {
    expect(
      stripPrivateForBroadcast([
        { id: "1", is_private: false, private_owner_id: "uid-1" },
        { id: "2", is_private: true, private_owner_id: "uid-1" },
      ])
    ).toEqual([{ id: "1", is_private: false }])
    expect(
      filterVisiblePrivateItems(
        [
          { id: "1", is_private: true, private_owner_id: "u1" },
          { id: "2", is_private: true, private_owner_id: "u2" },
        ],
        "u1"
      )
    ).toEqual([{ id: "1", is_private: true, private_owner_id: "u1" }])
    expect(
      mergeIncomingWithLocalPrivate(
        [{ id: "own", is_private: true, private_owner_id: "u1" }],
        [{ id: "pub", is_private: false }],
        "u1"
      )
    ).toHaveLength(2)

    const auditedFiles = [
      "components/views/info-view.tsx",
      "components/itinerary/TripCoverMenu.tsx",
      "components/itinerary/TripSettingsView.tsx",
      "components/trip-switcher.tsx",
      "components/itinerary/PolaroidCapsuleModal.tsx",
      "components/views/itinerary-view.tsx",
    ]
    for (const rel of auditedFiles) {
      const src = fs.readFileSync(path.join(frontendDir, rel), "utf-8")
      const callRegex = /broadcastTripEvent\s*\([\s\S]*?\}\s*\)/g
      const calls = src.match(callRegex) || []
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) {
        expect(call).not.toMatch(/\b(flight_info|hotel_info|cover_image|author_id)\s*:/)
        expect(call).not.toMatch(/\btitle\s*:/)
        expect(call).not.toMatch(/\b(items|data)\s*:/)
      }
    }
  })
})
