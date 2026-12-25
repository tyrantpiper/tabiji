import React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import { ItineraryView } from "@/components/views/itinerary-view"
import { useTripStore } from "@/lib/stores/tripStore"

const {
  mockTripContextState,
  mockTripDetailState,
  holidayDailyLocsCalls,
  stableLanguage,
  stableHaptic,
  stableCapsules,
  stableWeatherStore,
  stableHolidaysResult,
} = vi.hoisted(() => ({
  mockTripContextState: {
    current: {
      activeTripId: "trip-A" as string | undefined,
      activeTrip: { id: "trip-A", title: "東京賞櫻" } as Record<string, unknown> | undefined,
      trips: [] as Array<Record<string, unknown>>,
      mutate: vi.fn(async () => undefined),
      userId: "user-1",
      setActiveTripId: vi.fn(),
      isLoading: false,
      handleTripNotFound: vi.fn(),
    },
  },
  mockTripDetailState: {
    current: {
      trip: undefined as Record<string, unknown> | undefined,
      mutate: vi.fn(async () => undefined),
      isValidating: false,
    },
  },
  holidayDailyLocsCalls: [] as Array<unknown>,
  stableLanguage: { t: (k: string) => k, lang: "zh" as const },
  stableHaptic: { tap: vi.fn(), success: vi.fn(), error: vi.fn(), selection: vi.fn() },
  stableCapsules: { capsules: [], summary: null, mutate: vi.fn(async () => undefined) },
  stableWeatherStore: {
    getWeatherData: () => null,
    setWeatherData: vi.fn(),
  },
  stableHolidaysResult: { holidaysByDay: {}, primaryCountryCode: null },
}))

vi.mock("@/lib/LanguageContext", () => ({
  useLanguage: () => stableLanguage,
}))

vi.mock("@/lib/trip-context", () => ({
  useTripContext: () => mockTripContextState.current,
}))

vi.mock("@/lib/hooks", () => ({
  useTripDetail: () => mockTripDetailState.current,
  useOnlineStatus: () => true,
  useHaptic: () => stableHaptic,
  useTripCapsules: () => stableCapsules,
}))

vi.mock("@/lib/hooks/useTripHolidays", () => ({
  useTripHolidays: (_trip: unknown, _days: number[], dailyLocs: unknown) => {
    holidayDailyLocsCalls.push(dailyLocs)
    return stableHolidaysResult
  },
}))

vi.mock("@/lib/polling-manager", () => ({
  useDynamicPolling: () => 0,
}))

vi.mock("@/lib/stores/weatherStore", () => ({
  useWeatherStore: () => stableWeatherStore,
}))

vi.mock("@/lib/weather-api", () => ({
  fetchWeatherWithSDK: vi.fn(async () => null),
  generateHourlyCurve: vi.fn(() => []),
}))

vi.mock("@/lib/idb-storage", () => ({
  saveTripSnapshot: vi.fn(async () => undefined),
}))

vi.mock("@/lib/api", () => ({
  tripsApi: {},
  itemsApi: {},
  geocodeApi: {},
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

vi.mock("@/components/itinerary/WeatherPanel", () => ({
  WeatherPanel: ({
    resolvedLocation,
    currentTimezone,
  }: {
    resolvedLocation: { name: string } | null
    currentTimezone: string
  }) => (
    <div
      data-testid="weather-probe"
      data-location={resolvedLocation?.name ?? ""}
      data-timezone={currentTimezone}
    />
  ),
}))

vi.mock("@/components/itinerary/LocationEditDialog", () => ({
  LocationEditDialog: ({ dailyLocs }: { dailyLocs: Record<number, { name: string }> }) => (
    <div data-testid="loc-dialog-probe" data-day1-loc={dailyLocs?.[1]?.name ?? ""} />
  ),
}))
vi.mock("@/components/itinerary/TabijiHomeDashboard", () => ({ TabijiHomeDashboard: () => <div data-testid="home-dashboard" /> }))
vi.mock("@/components/itinerary/ItineraryHeader", () => ({ ItineraryHeader: () => <div data-testid="itinerary-header" /> }))
vi.mock("@/components/itinerary/ItineraryTimeline", () => ({ ItineraryTimeline: () => <div data-testid="itinerary-timeline" /> }))
vi.mock("@/components/itinerary/TripMasterOverview", () => ({ TripMasterOverview: () => null }))
vi.mock("@/components/itinerary/CalendarRangeSheet", () => ({ CalendarRangeSheet: () => null }))
vi.mock("@/components/itinerary/FloatingMapCapsule", () => ({ FloatingMapCapsule: () => null }))
vi.mock("@/components/itinerary/TripSettingsView", () => ({ TripSettingsView: () => null }))
vi.mock("@/components/poi/PoiPoolView", () => ({ PoiPoolView: () => null }))
vi.mock("@/components/itinerary/ActivityEditModal", () => ({ ActivityEditModal: () => null }))
vi.mock("@/components/itinerary/TripDialogs", () => ({ CreateTripModal: () => null, JoinTripDialog: () => null }))
vi.mock("@/components/itinerary/EditableDailyTips", () => ({ default: () => null }))
vi.mock("@/components/itinerary/EditableDailyChecklist", () => ({ default: () => null }))
vi.mock("@/components/itinerary/EditableDailyAIReview", () => ({ default: () => null }))
vi.mock("@/components/itinerary/ItineraryDashboardHub", () => ({ default: () => null }))
vi.mock("@/components/itinerary/PolaroidCapsuleModal", () => ({ PolaroidCapsuleModal: () => null }))
vi.mock("@/components/itinerary/CapsuleUnveilingCeremony", () => ({ CapsuleUnveilingCeremony: () => null }))
vi.mock("@/components/itinerary/IOSBottomSheet", () => ({ default: () => null }))

describe("Slice A3: ItineraryView Render-Time State Sync & Weather Timezone Sentinel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    holidayDailyLocsCalls.length = 0
    window.history.replaceState({}, "", "/?trip=trip-A")
    useTripStore.setState({ activeTripId: "trip-A", focusedDay: 1 })
  })

  it("restores dailyLocs and syncedDailyLocs when switching Trip A -> Trip B (loading) -> back to cached Trip A", () => {
    const tripA = {
      id: "trip-A",
      title: "日本自由行",
      start_date: "2026-04-01",
      end_date: "2026-04-03",
      daily_locations: { "1": { name: "東京", lat: 35.6895, lng: 139.6917 } },
      days: [{ day: 1, activities: [] }],
    }

    mockTripContextState.current = {
      ...mockTripContextState.current,
      activeTripId: "trip-A",
      activeTrip: tripA,
      trips: [tripA],
    }
    mockTripDetailState.current = {
      trip: tripA,
      mutate: vi.fn(async () => undefined),
      isValidating: false,
    }

    const { rerender } = render(<ItineraryView isActive={true} />)
    expect(screen.getByTestId("loc-dialog-probe").getAttribute("data-day1-loc")).toBe("東京")
    expect(screen.getByTestId("weather-probe").getAttribute("data-location")).toBe("東京")
    expect(holidayDailyLocsCalls[holidayDailyLocsCalls.length - 1]).toEqual({
      1: { name: "東京", lat: 35.6895, lng: 139.6917 },
    })

    // Switch to Trip B while SWR is still loading (trip undefined)
    mockTripContextState.current = {
      ...mockTripContextState.current,
      activeTripId: "trip-B",
      activeTrip: { id: "trip-B", title: "首爾快閃" },
    }
    mockTripDetailState.current = {
      trip: undefined,
      mutate: vi.fn(async () => undefined),
      isValidating: true,
    }
    rerender(<ItineraryView isActive={true} />)
    expect(screen.getByTestId("loc-dialog-probe").getAttribute("data-day1-loc")).toBe("")

    // Switch BACK to Trip A where SWR immediately returns the EXACT SAME cached object reference `tripA`
    mockTripContextState.current = {
      ...mockTripContextState.current,
      activeTripId: "trip-A",
      activeTrip: tripA,
    }
    mockTripDetailState.current = {
      trip: tripA,
      mutate: vi.fn(async () => undefined),
      isValidating: false,
    }
    rerender(<ItineraryView isActive={true} />)

    // dailyLocs AND syncedDailyLocs (for useTripHolidays) MUST be restored, NOT stuck empty!
    expect(screen.getByTestId("loc-dialog-probe").getAttribute("data-day1-loc")).toBe("東京")
    expect(screen.getByTestId("weather-probe").getAttribute("data-location")).toBe("東京")
    expect(holidayDailyLocsCalls[holidayDailyLocsCalls.length - 1]).toEqual({
      1: { name: "東京", lat: 35.6895, lng: 139.6917 },
    })

    // Switch to Trip C while SWR transiently still hands back stale `tripA` -> MUST NOT leak Trip A dailyLocs onto Trip C
    mockTripContextState.current = {
      ...mockTripContextState.current,
      activeTripId: "trip-C",
      activeTrip: { id: "trip-C", title: "曼谷美食" },
    }
    mockTripDetailState.current = {
      trip: tripA,
      mutate: vi.fn(async () => undefined),
      isValidating: true,
    }
    rerender(<ItineraryView isActive={true} />)
    expect(screen.getByTestId("loc-dialog-probe").getAttribute("data-day1-loc")).toBe("")
    expect(holidayDailyLocsCalls[holidayDailyLocsCalls.length - 1]).toBeUndefined()
  })

  it("does not let Priority 3 trip title overwrite an explicitly resolved Priority 1 Asia/Tokyo timezone", () => {
    const tripParisStopoverTokyo = {
      id: "trip-tz",
      title: "巴黎長途轉機行",
      start_date: "2026-05-01",
      end_date: "2026-05-03",
      daily_locations: { "1": { name: "東京", lat: 35.6895, lng: 139.6917 } },
      days: [{ day: 1, activities: [] }],
    }

    mockTripContextState.current = {
      ...mockTripContextState.current,
      activeTripId: "trip-tz",
      activeTrip: tripParisStopoverTokyo,
      trips: [tripParisStopoverTokyo],
    }
    mockTripDetailState.current = {
      trip: tripParisStopoverTokyo,
      mutate: vi.fn(async () => undefined),
      isValidating: false,
    }

    render(<ItineraryView isActive={true} />)
    const probe = screen.getByTestId("weather-probe")
    expect(probe.getAttribute("data-location")).toBe("東京")
    expect(probe.getAttribute("data-timezone")).toBe("Asia/Tokyo")
  })
})
