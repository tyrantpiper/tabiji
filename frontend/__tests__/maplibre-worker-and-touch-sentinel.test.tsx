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

import { MAPLIBRE_WORKER_URL, configureMapLibreWorker } from "@/lib/maplibre-worker"
import DayMap from "@/components/day-map"
import FullscreenMapModal from "@/components/FullscreenMapModal"

describe("Wave 3 MapLibre v6.22.0 Versioned Worker & Mobile Touch Long-Press Sentinel", () => {
    beforeEach(() => {
        resetCapturedMapProps()
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it("configures MapLibre worker with physical versioned filename (no ?v= query) and purges stale files via copy-maplibre-worker.mjs", () => {
        mockSetWorkerUrl.mockClear()
        configureMapLibreWorker()
        expect(mockSetWorkerUrl).toHaveBeenCalledTimes(1)
        expect(mockSetWorkerUrl).toHaveBeenCalledWith("/maplibre/maplibre-gl-worker-6.22.0.mjs")
        expect(MAPLIBRE_WORKER_URL).toBe("/maplibre/maplibre-gl-worker-6.22.0.mjs")

        const frontendDir = path.resolve(__dirname, "..")
        const maplibrePublicDir = path.join(frontendDir, "public", "maplibre")
        fs.mkdirSync(maplibrePublicDir, { recursive: true })
        // Plant stale legacy / previous-version worker artifacts
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-worker.mjs"), "// stale unversioned")
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-shared.mjs"), "// stale shared")
        fs.writeFileSync(path.join(maplibrePublicDir, "maplibre-gl-worker-6.9.0.mjs"), "// stale 6.9.0")

        execFileSync(process.execPath, [path.join(frontendDir, "scripts", "copy-maplibre-worker.mjs")], {
            cwd: frontendDir,
            stdio: "pipe",
        })

        const files = fs.readdirSync(maplibrePublicDir)
        expect(files).toEqual(["maplibre-gl-worker-6.22.0.mjs"])
        expect(fs.statSync(path.join(maplibrePublicDir, "maplibre-gl-worker-6.22.0.mjs")).size).toBeGreaterThan(500_000)
    })

    it("DayMap: resets isMoveDetectedRef on single-touch onTouchStart without duplicate 500ms timer so native contextmenu works after drag", () => {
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

        // 3. Multi-touch pinch (2 fingers) MUST NOT unlock isMoveDetectedRef
        act(() => {
            onTouchStart({ originalEvent: { touches: [{}, {}] } })
            onContextMenu({
                lngLat: { lat: 35.68, lng: 139.76 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // 4. Single-finger touch resets isMoveDetectedRef WITHOUT firing a duplicate 500ms timer
        act(() => {
            onTouchStart({ originalEvent: { touches: [{}] } })
            vi.advanceTimersByTime(600)
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        // 5. MapLibre v6.11+ native contextmenu fires -> opens POI drawer at long-press coordinates
        act(() => {
            onContextMenu({
                lngLat: { lat: 35.71, lng: 139.81 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.getByTestId("poi-drawer-open")).toHaveTextContent("map_location_point:35.71,139.81")
    })

    it("FullscreenMapModal: resets isMoveDetectedRef on single-touch onTouchStart without duplicate 500ms timer so native contextmenu works after drag", () => {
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

        expect(typeof onTouchStart).toBe("function")

        // Pan -> lock -> single-touch reset -> no 500ms duplicate timer -> native contextmenu triggers
        act(() => {
            onMoveStart()
            onContextMenu({
                lngLat: { lat: 35.68, lng: 139.76 },
                originalEvent: { preventDefault: vi.fn() },
            })
        })
        expect(screen.queryByTestId("poi-drawer-open")).toBeNull()

        act(() => {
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
})
