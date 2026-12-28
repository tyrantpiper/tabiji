/**
 * @vitest-environment jsdom
 */
import React from "react"
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, act } from "@testing-library/react"

const {
    mockSetWorkerUrl,
    mockLocalSearch,
    mockGeocodeSearch,
    mockT,
    mockPoiPool,
    mockFlyover,
    getCapturedMapProps,
    resetCapturedMapProps,
    recordMapProps,
} = vi.hoisted(() => {
    let latest: Record<string, unknown> = {}
    return {
        mockSetWorkerUrl: vi.fn(),
        mockLocalSearch: vi.fn(() => []),
        mockGeocodeSearch: vi.fn(),
        mockT: (k: string) => k,
        mockPoiPool: { pois: [], addPoi: vi.fn(), removePoi: vi.fn(), refresh: vi.fn() },
        mockFlyover: {
            isTouring: false,
            isOrbiting: false,
            isPaused: false,
            currentTourIndex: -1,
            currentTourPOI: null,
            startTour: vi.fn(),
            togglePauseTour: vi.fn(),
            skipToNext: vi.fn(),
            cancelFlight: vi.fn(),
        },
        getCapturedMapProps: () => latest,
        resetCapturedMapProps: () => {
            latest = {}
        },
        recordMapProps: (props: Record<string, unknown>) => {
            latest = props
        },
    }
})

vi.mock("maplibre-gl", () => ({
    setWorkerUrl: mockSetWorkerUrl,
}))

vi.mock("react-map-gl/maplibre", () => {
    const MockMap = React.forwardRef(function MockMap(
        props: Record<string, unknown> & { children?: React.ReactNode },
        ref: React.ForwardedRef<unknown>
    ) {
        React.useEffect(() => {
            recordMapProps(props)
        })
        React.useImperativeHandle(ref, () => ({
            flyTo: vi.fn(),
            fitBounds: vi.fn(),
            getCenter: () => ({ lat: 35.6812, lng: 139.7671 }),
            getZoom: () => 13,
            getBounds: () => ({
                getWest: () => 139.5,
                getSouth: () => 35.5,
                getEast: () => 139.9,
                getNorth: () => 35.8,
            }),
            getMap: () => null,
        }))
        return <div data-testid="mock-map">{props.children}</div>
    })
    return {
        default: MockMap,
        Marker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
        Popup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
        Source: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
        Layer: () => null,
        NavigationControl: () => null,
        AttributionControl: () => null,
        GlobeControl: () => null,
    }
})

vi.mock("framer-motion", () => ({
    AnimatePresence: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    motion: {
        div: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => <div {...rest}>{children}</div>,
    },
}))

vi.mock("@/components/POIDetailDrawer", () => ({
    default: ({ isOpen, poi }: { isOpen: boolean; poi: { name?: string; lat?: number; lng?: number } | null }) =>
        isOpen ? (
            <div data-testid="poi-drawer-open">
                {poi?.name}:{poi?.lat},{poi?.lng}
            </div>
        ) : null,
}))

vi.mock("@/hooks/useLocalGeocode", () => ({
    useLocalGeocode: () => ({
        search: mockLocalSearch,
        isLoaded: true,
        isLoading: false,
    }),
}))

vi.mock("@/lib/api", () => ({
    API: { GEOCODE: "/api/geocode/search", POI: "/api/poi" },
    geocodeApi: { search: mockGeocodeSearch },
}))

vi.mock("@/lib/hooks/usePoiPool", () => ({
    usePoiPool: () => mockPoiPool,
}))

vi.mock("@/components/MapillaryViewer", () => ({ default: () => null }))
vi.mock("@/lib/mapillary", () => ({ isMapillaryAvailable: () => false }))
vi.mock("@/hooks/useFlyoverController", () => ({
    useFlyoverController: () => mockFlyover,
}))
vi.mock("@/components/TourHudCapsule", () => ({ TourHudCapsule: () => null }))
vi.mock("@/components/MapControlCapsule", () => ({ MapControlCapsule: () => null }))
vi.mock("@/lib/LanguageContext", () => ({
    useLanguage: () => ({ lang: "zh", t: mockT }),
}))
vi.mock("sonner", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

import {
    MAPLIBRE_WORKER_URL,
    MAPLIBRE_WORKER_VERSION,
    configureMapLibreWorker,
    resolveMapLibreWorkerVersion,
} from "@/lib/maplibre-worker"
import DayMap from "@/components/day-map"
import FullscreenMapModal from "@/components/FullscreenMapModal"
import { MultiDayMasterMap } from "@/components/itinerary/MultiDayMasterMap"
import type { Trip } from "@/lib/itinerary-types"

describe("Wave 3 MapLibre v6.23.1 Versioned Worker & Mobile Touch Long-Press Sentinel", () => {
    beforeEach(() => {
        resetCapturedMapProps()
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it("configures MapLibre worker with physical versioned filename (no ?v= query, no package.json bundle leak, no dangling sourceMappingURL) and purges stale files via copy-maplibre-worker.mjs", () => {
        mockSetWorkerUrl.mockClear()
        configureMapLibreWorker()
        expect(mockSetWorkerUrl).toHaveBeenCalledTimes(1)
        expect(mockSetWorkerUrl).toHaveBeenCalledWith("/maplibre/maplibre-gl-worker-6.23.1.mjs")
        expect(MAPLIBRE_WORKER_URL).toBe("/maplibre/maplibre-gl-worker-6.23.1.mjs")

        // Edge cases: empty/whitespace/malformed/path-traversal/oversized env inputs must safely fall back
        expect(resolveMapLibreWorkerVersion(undefined)).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("   !@# ")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("../6.23.1")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1..evil")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1-rc?v=1")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1-rc.")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1-.")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1-.rc")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1--rc")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.23.1-")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion(`6.23.1-${"a".repeat(65)}`)).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion(" 6.23.1 ")).toBe("6.23.1")
        expect(resolveMapLibreWorkerVersion("6.24.0-rc.1")).toBe("6.24.0-rc.1")
        expect(resolveMapLibreWorkerVersion("6.24.0-alpha-1.2")).toBe("6.24.0-alpha-1.2")

        const frontendDir = path.resolve(__dirname, "..")
        const installedPkg = JSON.parse(
            fs.readFileSync(path.join(frontendDir, "node_modules", "maplibre-gl", "package.json"), "utf-8")
        ) as { version: string }
        expect(MAPLIBRE_WORKER_VERSION).toBe(installedPkg.version)

        // Prevent Turbopack from bundling 6.7KB maplibre-gl/package.json devDependencies into client chunks
        const workerLibSrc = fs.readFileSync(path.join(frontendDir, "lib", "maplibre-worker.ts"), "utf-8")
        expect(workerLibSrc).not.toMatch(/from\s+["']maplibre-gl\/package\.json["']/)
        const nextConfigSrc = fs.readFileSync(path.join(frontendDir, "next.config.mjs"), "utf-8")
        expect(nextConfigSrc).toContain("NEXT_PUBLIC_MAPLIBRE_VERSION")

        const maplibrePublicDir = path.join(frontendDir, "public", "maplibre")
        fs.mkdirSync(maplibrePublicDir, { recursive: true })
        // Plant stale legacy / previous-version worker & source map artifacts
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-worker.mjs"), "// stale unversioned")
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-shared.mjs"), "// stale shared")
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-worker-6.9.0.mjs"), "// stale 6.9.0")
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-worker.mjs.map"), "{}")

        execFileSync(process.execPath, [path.join(frontendDir, "scripts", "copy-maplibre-worker.mjs")], {
            cwd: frontendDir,
            stdio: "pipe",
        })

        const files = fs.readdirSync(maplibrePublicDir)
        expect(files).toEqual(["maplibre-gl-worker-6.23.1.mjs"])
        const workerOutPath = path.join(maplibrePublicDir, "maplibre-gl-worker-6.23.1.mjs")
        expect(fs.statSync(workerOutPath).size).toBeGreaterThan(500_000)
        expect(fs.readFileSync(workerOutPath, "utf-8")).not.toMatch(/sourceMappingURL/i)
    })

    it("DayMap: resets isMoveDetectedRef on single-touch, re-locks on Finger1->Finger2 pinch, and prevents right-click hold double-trigger", () => {
        render(
            <DayMap
                activities={[]}
                dailyLoc={{ name: "Tokyo", lat: 35.6812, lng: 139.7671 }}
            />
        )

        const props = getCapturedMapProps()
        const onMoveStart = props.onMoveStart as () => void
        const onTouchStart = props.onTouchStart as (e: unknown) => void
        const onContextMenu = props.onContextMenu as (e: unknown) => void
        const onMouseDown = props.onMouseDown as (e: unknown) => void

        expect(typeof onTouchStart).toBe("function")
        expect(typeof onMouseDown).toBe("function")

        // 1. User pans map -> locks isMoveDetectedRef = true
        act(() => {
            onMoveStart()
        })

        // 2. Context menu while move-locked MUST NOT trigger long-press
        act(() => {
            onContextMenu({
                lngLat: { lat: 35.68, lng: 139.76 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // 3. Single-finger touch then 2nd finger joins (pinch gesture) -> MUST re-lock isMoveDetectedRef
        act(() => {
            onTouchStart({ originalEvent: { touches: [{}] } })
            onTouchStart({ originalEvent: { touches: [{}, {}] } })
            onContextMenu({
                lngLat: { lat: 35.68, lng: 139.76 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // 4. Desktop right-click hold (button === 2) resets lock for contextmenu WITHOUT starting a duplicate 500ms timer
        act(() => {
            onMouseDown({
                point: { x: 100, y: 100 },
                lngLat: { lat: 35.69, lng: 139.77 },
                originalEvent: { button: 2 },
            })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // 5. Single-finger touch resets isMoveDetectedRef WITHOUT firing a duplicate 500ms timer
        act(() => {
            onMoveStart()
            onTouchStart({ originalEvent: { touches: [{}] } })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // 6. MapLibre v6.11+ native contextmenu fires -> opens POI drawer at long-press coordinates
        act(() => {
            onContextMenu({
                lngLat: { lat: 35.71, lng: 139.81 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.getByTestId("poi-drawer-open")).toHaveTextContent("map_location_point:35.71,139.81")
    })

    it("FullscreenMapModal: resets isMoveDetectedRef on single-touch, re-locks on Finger1->Finger2 pinch, and prevents right-click hold double-trigger", () => {
        render(
            <FullscreenMapModal
                isOpen={true}
                onClose={vi.fn()}
                initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                activities={[]}
            />
        )

        const props = getCapturedMapProps()
        const onMoveStart = props.onMoveStart as () => void
        const onTouchStart = props.onTouchStart as (e: unknown) => void
        const onContextMenu = props.onContextMenu as (e: unknown) => void
        const onMouseDown = props.onMouseDown as (e: unknown) => void

        expect(typeof onTouchStart).toBe("function")

        // Pan -> lock -> Finger1->Finger2 pinch re-locks -> suppressed
        act(() => {
            onMoveStart()
            onTouchStart({ originalEvent: { touches: [{}] } })
            onTouchStart({ originalEvent: { touches: [{}, {}] } })
            onContextMenu({
                lngLat: { lat: 35.68, lng: 139.76 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // Desktop right-click hold (button === 2) does not fire duplicate 500ms timer
        act(() => {
            onMouseDown({
                point: { x: 80, y: 80 },
                lngLat: { lat: 35.69, lng: 139.77 },
                originalEvent: { button: 2 },
            })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // Single-touch reset -> no duplicate 500ms timer -> native contextmenu triggers
        act(() => {
            onMoveStart()
            onTouchStart({ originalEvent: { touches: [{}] } })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        act(() => {
            onContextMenu({
                lngLat: { lat: 35.6586, lng: 139.7454 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.getByTestId("poi-drawer-open")).toHaveTextContent("map_location_point:35.6586,139.7454")
    })

    it("MultiDayMasterMap: resets isMoveDetectedRef on single-touch, re-locks on Finger1->Finger2 pinch, and prevents right-click hold double-trigger", () => {
        const mockTrip = {
            id: "trip-wave3-test",
            title: "Tokyo Trip",
            days: [
                {
                    day: 1,
                    items: [
                        {
                            id: "act-1",
                            place: "Tokyo Station",
                            lat: 35.6812,
                            lng: 139.7671,
                        },
                    ],
                },
            ],
        } as unknown as Trip

        render(
            <MultiDayMasterMap
                trip={mockTrip}
                selectedDay={1}
            />
        )

        const props = getCapturedMapProps()
        const onMoveStart = props.onMoveStart as () => void
        const onTouchStart = props.onTouchStart as (e: unknown) => void
        const onContextMenu = props.onContextMenu as (e: unknown) => void
        const onMouseDown = props.onMouseDown as (e: unknown) => void

        expect(typeof onTouchStart).toBe("function")

        // Pan -> Finger1 -> Finger2 pinch -> locked
        act(() => {
            onMoveStart()
            onTouchStart({ originalEvent: { touches: [{}] } })
            onTouchStart({ originalEvent: { touches: [{}, {}] } })
            onContextMenu({
                lngLat: { lat: 35.68, lng: 139.76 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // Desktop right-click hold (button === 2) does not fire duplicate 500ms timer
        act(() => {
            onMouseDown({
                point: { x: 50, y: 50 },
                lngLat: { lat: 35.69, lng: 139.77 },
                originalEvent: { button: 2 },
            })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // Single-touch reset -> no duplicate 500ms timer -> native contextmenu triggers
        act(() => {
            onMoveStart()
            onTouchStart({ originalEvent: { touches: [{}] } })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        act(() => {
            onContextMenu({
                lngLat: { lat: 35.7023, lng: 139.7745 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.getByTestId("poi-drawer-open")).toHaveTextContent("35.7023,139.7745")
    })
})
