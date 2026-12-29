/**
 * @vitest-environment jsdom
 */
import React from "react"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, fireEvent, waitFor, act } from "@testing-library/react"
import "@testing-library/jest-dom"

const {
    getCapturedLayer,
    recordLayer,
    clearCapturedLayers,
    createFakeMap,
    getCreatedMaps,
    setLatestOnLoad,
    triggerLatestMapLoad,
    resetMockState,
    mockLocalSearch,
    mockGeocodeSearch,
    mockPoiPool,
    mockFlyover,
    mockT,
} = vi.hoisted(() => {
    const layers = new Map<string, Record<string, unknown>>()

    interface FakeMapInstance {
        id: number
        sources: Set<string>
        layers: Map<string, Record<string, unknown>>
        addSource: ReturnType<typeof vi.fn>
        getSource: ReturnType<typeof vi.fn>
        addLayer: ReturnType<typeof vi.fn>
        getLayer: ReturnType<typeof vi.fn>
        setLayoutProperty: ReturnType<typeof vi.fn>
        setPaintProperty: ReturnType<typeof vi.fn>
        getPitch: ReturnType<typeof vi.fn>
        getTerrain: ReturnType<typeof vi.fn>
        setTerrain: ReturnType<typeof vi.fn>
        getStyle: ReturnType<typeof vi.fn>
        getGlobalState: ReturnType<typeof vi.fn>
        setGlobalStateProperty: ReturnType<typeof vi.fn>
        on: ReturnType<typeof vi.fn>
        off: ReturnType<typeof vi.fn>
        once: ReturnType<typeof vi.fn>
    }

    let mapSeq = 0
    let currentMap: FakeMapInstance | null = null
    let latestOnLoad: ((e?: { target?: FakeMapInstance }) => void) | null = null
    let createdMaps: FakeMapInstance[] = []

    function createFakeMap(): FakeMapInstance {
        const sources = new Set<string>()
        const mapLayers = new Map<string, Record<string, unknown>>()
        const inst: FakeMapInstance = {
            id: ++mapSeq,
            sources,
            layers: mapLayers,
            addSource: vi.fn((id: string) => {
                sources.add(id)
            }),
            getSource: vi.fn((id: string) => (sources.has(id) ? { id } : undefined)),
            addLayer: vi.fn((layer: { id: string } & Record<string, unknown>) => {
                mapLayers.set(layer.id, layer)
            }),
            getLayer: vi.fn((id: string) => mapLayers.get(id)),
            setLayoutProperty: vi.fn((layerId: string, prop: string, val: unknown) => {
                const existing = mapLayers.get(layerId)
                if (existing) {
                    existing.layout = { ...(existing.layout as Record<string, unknown> | undefined), [prop]: val }
                }
            }),
            setPaintProperty: vi.fn(),
            getPitch: vi.fn(() => 0),
            getTerrain: vi.fn(() => null),
            setTerrain: vi.fn(),
            getStyle: vi.fn(() => ({
                version: 8,
                sources: {},
                layers: [
                    { id: "background", type: "background" },
                    { id: "waterway_line_label", type: "symbol", layout: { "text-field": ["get", "name"] } },
                ],
            })),
            getGlobalState: vi.fn(() => ({ lang: "zh" })),
            setGlobalStateProperty: vi.fn(),
            on: vi.fn(),
            off: vi.fn(),
            once: vi.fn(),
        }
        currentMap = inst
        createdMaps.push(inst)
        return inst
    }

    return {
        getCapturedLayer: (id: string) => layers.get(id),
        recordLayer: (id: string, props: Record<string, unknown>) => {
            layers.set(id, props)
        },
        clearCapturedLayers: () => {
            layers.clear()
        },
        createFakeMap,
        getCreatedMaps: () => createdMaps,
        setLatestOnLoad: (fn: ((e?: { target?: FakeMapInstance }) => void) | null) => {
            latestOnLoad = fn
        },
        triggerLatestMapLoad: () => {
            if (!latestOnLoad || !currentMap) {
                throw new Error("Map not mounted or onLoad missing")
            }
            latestOnLoad({ target: currentMap })
        },
        resetMockState: () => {
            layers.clear()
            mapSeq = 0
            currentMap = null
            latestOnLoad = null
            createdMaps = []
        },
        mockLocalSearch: vi.fn(() => []),
        mockGeocodeSearch: vi.fn().mockResolvedValue({ results: [] }),
        mockPoiPool: { poiList: [] },
        mockFlyover: {
            isFlying: false,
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
        mockT: (k: string) => k,
    }
})

vi.mock("maplibre-gl", () => ({
    setWorkerUrl: vi.fn(),
}))

vi.mock("react-map-gl/maplibre", () => {
    const MockMap = React.forwardRef(function MockMap(
        props: {
            children?: React.ReactNode
            onLoad?: (e?: { target?: unknown }) => void
        },
        ref: React.ForwardedRef<unknown>
    ) {
        const [mapInst] = React.useState(() => createFakeMap())

        React.useEffect(() => {
            setLatestOnLoad(props.onLoad ?? null)
        }, [props.onLoad])

        React.useImperativeHandle(
            ref,
            () => ({
                flyTo: vi.fn(),
                fitBounds: vi.fn(),
                getCenter: () => ({ lat: 35.6812, lng: 139.7671 }),
                getZoom: () => 12,
                getBounds: () => ({
                    getWest: () => 139.5,
                    getSouth: () => 35.5,
                    getEast: () => 139.9,
                    getNorth: () => 35.8,
                }),
                getMap: () => mapInst,
            }),
            [mapInst]
        )

        return <div data-testid="mock-map">{props.children}</div>
    })

    function MockLayer(props: { id: string } & Record<string, unknown>) {
        React.useEffect(() => {
            recordLayer(props.id, props)
        })
        return <div data-testid={`layer-${props.id}`} />
    }

    return {
        default: MockMap,
        Marker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
        Popup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
        Source: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
        Layer: MockLayer,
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
    default: () => null,
}))

vi.mock("@/hooks/useLocalGeocode", () => ({
    useLocalGeocode: () => ({
        search: mockLocalSearch,
        isLoaded: true,
        isLoading: false,
    }),
}))

vi.mock("@/lib/api", () => ({
    API: {
        GEOCODE: "/api/geocode/search",
        POI: "/api/poi",
        ROUTE: "/api/route",
    },
    geocodeApi: {
        search: mockGeocodeSearch,
    },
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
    useLanguage: () => ({
        lang: "zh",
        t: mockT,
    }),
}))
vi.mock("sonner", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

import DayMap, { __resetDayRouteCacheForTesting } from "@/components/day-map"
import FullscreenMapModal from "@/components/FullscreenMapModal"

describe("DayMap cross-region & straight-line route-line styling regression", () => {
    const originalFetch = globalThis.fetch

    beforeEach(() => {
        resetMockState()
        __resetDayRouteCacheForTesting()
    })

    afterEach(() => {
        globalThis.fetch = originalFetch
        vi.restoreAllMocks()
    })

    it("renders dashed gray straight-line styling when routeInfo.source === 'cross-region' (latSpan > 5°)", async () => {
        const fetchSpy = vi.fn()
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        render(
            <DayMap
                activities={[
                    { id: "a1", place: "Taipei 101", time: "09:00", lat: 25.0339, lng: 121.5645 },
                    { id: "a2", place: "Tokyo Tower", time: "14:00", lat: 35.6586, lng: 139.7454 },
                ]}
            />
        )

        await waitFor(() => {
            expect(getCapturedLayer("route-line")).toBeDefined()
        })

        expect(fetchSpy).not.toHaveBeenCalled()
        const paint = getCapturedLayer("route-line")?.paint as Record<string, unknown>
        expect(paint).toEqual({
            "line-color": "#94a3b8",
            "line-width": 3,
            "line-opacity": 1,
            "line-layer-opacity": 0.6,
            "line-dasharray": [2, 2],
        })
    })

    it("renders dashed gray styling for backend 'straight-line' and solid green styling for 'osrm' walk routes", async () => {
        // 1. Backend straight-line fallback
        globalThis.fetch = vi.fn().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    route: {
                        type: "Feature",
                        properties: {},
                        geometry: { type: "LineString", coordinates: [[139.7, 35.68], [139.75, 35.66]] },
                    },
                    distance: "5.2 km",
                    duration: "15 分鐘",
                    source: "straight-line",
                }),
                { status: 200 }
            )
        ) as unknown as typeof fetch

        const { unmount } = render(
            <DayMap
                activities={[
                    { id: "s1", place: "Shinjuku", time: "09:00", lat: 35.68, lng: 139.7 },
                    { id: "s2", place: "Tokyo Tower", time: "11:00", lat: 35.66, lng: 139.75 },
                ]}
            />
        )

        await waitFor(() => {
            expect(getCapturedLayer("route-line")).toBeDefined()
        })
        expect(getCapturedLayer("route-line")?.paint).toEqual({
            "line-color": "#94a3b8",
            "line-width": 3,
            "line-opacity": 1,
            "line-layer-opacity": 0.6,
            "line-dasharray": [2, 2],
        })

        unmount()
        clearCapturedLayers()
        __resetDayRouteCacheForTesting()

        // 2. Real road route (OSRM)
        globalThis.fetch = vi.fn().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    route: {
                        type: "Feature",
                        properties: {},
                        geometry: { type: "LineString", coordinates: [[139.7, 35.68], [139.75, 35.66]] },
                    },
                    distance: "5.8 km",
                    duration: "18 分鐘",
                    source: "osrm",
                }),
                { status: 200 }
            )
        ) as unknown as typeof fetch

        render(
            <DayMap
                activities={[
                    { id: "r1", place: "Shinjuku", time: "09:00", lat: 35.68, lng: 139.7 },
                    { id: "r2", place: "Tokyo Tower", time: "11:00", lat: 35.66, lng: 139.75 },
                ]}
            />
        )

        await waitFor(() => {
            expect(getCapturedLayer("route-line")).toBeDefined()
        })
        expect(getCapturedLayer("route-line")?.paint).toEqual({
            "line-color": "#22c55e",
            "line-width": 5,
            "line-opacity": 1,
            "line-layer-opacity": 0.8,
            "line-dasharray": [1, 0],
        })
    })

    it("keeps dashed gray across mode switches on cross-region and recovers solid road styling on in-place day transition", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    route: {
                        type: "Feature",
                        properties: {},
                        geometry: { type: "LineString", coordinates: [[139.7, 35.68], [139.75, 35.66]] },
                    },
                    distance: "5.8 km",
                    duration: "18 分鐘",
                    source: "osrm",
                }),
                { status: 200 }
            )
        )
        globalThis.fetch = fetchMock as unknown as typeof fetch

        const { container, rerender } = render(
            <DayMap
                activities={[
                    { id: "a1", place: "Taipei 101", time: "09:00", lat: 25.0339, lng: 121.5645 },
                    { id: "a2", place: "Tokyo Tower", time: "14:00", lat: 35.6586, lng: 139.7454 },
                ]}
            />
        )

        await waitFor(() => {
            expect(getCapturedLayer("route-line")?.paint).toEqual({
                "line-color": "#94a3b8",
                "line-width": 3,
                "line-opacity": 1,
                "line-layer-opacity": 0.6,
                "line-dasharray": [2, 2],
            })
        })

        // Switch transport mode to 'drive' while still on cross-region day -> MUST remain dashed gray
        const driveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes("map_drive")
        )
        expect(driveBtn).toBeDefined()
        fireEvent.click(driveBtn!)
        expect(fetchMock).not.toHaveBeenCalled()
        expect(getCapturedLayer("route-line")?.paint).toEqual({
            "line-color": "#94a3b8",
            "line-width": 3,
            "line-opacity": 1,
            "line-layer-opacity": 0.6,
            "line-dasharray": [2, 2],
        })

        // In-place rerender to same-region day -> MUST recover solid blue drive road styling ([1, 0])
        rerender(
            <DayMap
                activities={[
                    { id: "r1", place: "Shinjuku", time: "09:00", lat: 35.68, lng: 139.7 },
                    { id: "r2", place: "Tokyo Tower", time: "11:00", lat: 35.66, lng: 139.75 },
                ]}
            />
        )

        await waitFor(() => {
            expect(getCapturedLayer("route-line")?.paint).toEqual({
                "line-color": "#3b82f6",
                "line-width": 5,
                "line-opacity": 1,
                "line-layer-opacity": 0.8,
                "line-dasharray": [1, 0],
            })
        })
    })

    it("synchronously reconciles stale satellite layers and unloads leftover 3D terrain on reuseMaps={true} onLoad", () => {
        render(<DayMap activities={[]} />)

        const mapInst = getCreatedMaps()[0]
        // Simulate a reused MapLibre instance that was unmounted while in satellite mode with 3D terrain ON
        mapInst.sources.add("satellite")
        mapInst.sources.add("mapterhorn-terrain")
        mapInst.layers.set("background", { id: "background", type: "background", layout: { visibility: "none" } })
        mapInst.layers.set("satellite-layer", { id: "satellite-layer", type: "raster", layout: { visibility: "visible" } })
        mapInst.layers.set("terrain-hillshade", { id: "terrain-hillshade", type: "hillshade", layout: { visibility: "none" } })
        mapInst.getStyle.mockReturnValue({
            version: 8,
            sources: {},
            layers: [
                { id: "satellite-layer", type: "raster" },
                { id: "background", type: "background" },
                { id: "terrain-hillshade", type: "hillshade" },
                { id: "waterway_line_label", type: "symbol", layout: { "text-field": ["get", "name"] } },
            ],
        })
        mapInst.getPitch.mockReturnValue(0)
        mapInst.getTerrain.mockReturnValue({ source: "mapterhorn-terrain", exaggeration: 1.2 })

        act(() => {
            triggerLatestMapLoad()
        })

        // All stale satellite/background/hillshade/terrain states must be reconciled synchronously on load
        expect(mapInst.setLayoutProperty).toHaveBeenCalledWith("background", "visibility", "visible")
        expect(mapInst.setLayoutProperty).toHaveBeenCalledWith("satellite-layer", "visibility", "none")
        expect(mapInst.setLayoutProperty).toHaveBeenCalledWith("terrain-hillshade", "visibility", "visible")
        expect(mapInst.setTerrain).toHaveBeenCalledWith(null)
    })
})

describe("FullscreenMapModal close/reopen mapMode & mapLoaded sync regression", () => {
    beforeEach(() => {
        resetMockState()
    })

    it("resets mapLoaded and mapMode on close so reopened map starts synchronized with satellite-layer", () => {
        const { container, rerender } = render(
            <FullscreenMapModal
                isOpen={true}
                onClose={vi.fn()}
                initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                activities={[]}
            />
        )

        // Initial map loads -> satellite-layer created with visibility: 'none'
        expect(getCreatedMaps()).toHaveLength(1)
        const firstMap = getCreatedMaps()[0]
        act(() => {
            triggerLatestMapLoad()
        })
        expect(firstMap.addLayer).toHaveBeenCalledWith(
            expect.objectContaining({
                id: "satellite-layer",
                layout: { visibility: "none" },
            }),
            "waterway_line_label"
        )

        // Click satellite toggle button (bottom-24 right-4)
        const getSatelliteBtn = () => container.querySelector("button.bottom-24.right-4") as HTMLButtonElement
        fireEvent.click(getSatelliteBtn())
        expect(firstMap.setLayoutProperty).toHaveBeenCalledWith("satellite-layer", "visibility", "visible")

        // Close modal -> unmounts <Map> and resets mapLoaded & mapMode
        rerender(
            <FullscreenMapModal
                isOpen={false}
                onClose={vi.fn()}
                initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                activities={[]}
            />
        )

        // Reopen modal -> mounts fresh <Map> instance
        rerender(
            <FullscreenMapModal
                isOpen={true}
                onClose={vi.fn()}
                initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                activities={[]}
            />
        )
        expect(getCreatedMaps()).toHaveLength(2)
        const secondMap = getCreatedMaps()[1]

        // Clicking toggle BEFORE fresh map fires onLoad must be safely ignored (mapLoaded === false)
        fireEvent.click(getSatelliteBtn())
        expect(secondMap.setLayoutProperty).not.toHaveBeenCalled()

        // Fresh map fires onLoad -> satellite-layer created as 'none' (synced with reset mapMode === 'standard')
        act(() => {
            triggerLatestMapLoad()
        })
        expect(secondMap.addLayer).toHaveBeenCalledWith(
            expect.objectContaining({
                id: "satellite-layer",
                layout: { visibility: "none" },
            }),
            "waterway_line_label"
        )

        // Now clicking toggle cleanly enables satellite on the fresh map
        fireEvent.click(getSatelliteBtn())
        expect(secondMap.setLayoutProperty).toHaveBeenCalledWith("satellite-layer", "visibility", "visible")

        // Rapid double-toggle inside a single act() batch stays synchronized (visible -> none -> visible)
        act(() => {
            fireEvent.click(getSatelliteBtn())
            fireEvent.click(getSatelliteBtn())
        })
        expect(secondMap.layers.get("satellite-layer")?.layout).toEqual({ visibility: "visible" })

        // Re-firing onLoad on existing satellite-layer syncs visibility with current mode ('visible')
        act(() => {
            triggerLatestMapLoad()
        })
        expect(secondMap.setLayoutProperty).toHaveBeenLastCalledWith("satellite-layer", "visibility", "visible")
    })

    it("maintains close/reopen synchronization under React.StrictMode", () => {
        const { container, rerender } = render(
            <React.StrictMode>
                <FullscreenMapModal
                    isOpen={true}
                    onClose={vi.fn()}
                    initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                    activities={[]}
                />
            </React.StrictMode>
        )

        act(() => {
            triggerLatestMapLoad()
        })
        const getSatelliteBtn = () => container.querySelector("button.bottom-24.right-4") as HTMLButtonElement
        fireEvent.click(getSatelliteBtn())

        rerender(
            <React.StrictMode>
                <FullscreenMapModal
                    isOpen={false}
                    onClose={vi.fn()}
                    initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                    activities={[]}
                />
            </React.StrictMode>
        )
        rerender(
            <React.StrictMode>
                <FullscreenMapModal
                    isOpen={true}
                    onClose={vi.fn()}
                    initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                    activities={[]}
                />
            </React.StrictMode>
        )

        const latestMap = getCreatedMaps()[getCreatedMaps().length - 1]
        act(() => {
            triggerLatestMapLoad()
        })
        expect(latestMap.addLayer).toHaveBeenCalledWith(
            expect.objectContaining({
                id: "satellite-layer",
                layout: { visibility: "none" },
            }),
            "waterway_line_label"
        )
    })

    it("anchors satellite-layer before building-3d when present and hides terrain-hillshade in satellite mode", () => {
        const { container } = render(
            <FullscreenMapModal
                isOpen={true}
                onClose={vi.fn()}
                initialViewState={{ latitude: 35.6812, longitude: 139.7671, zoom: 12 }}
                activities={[
                    { id: "p1", place: "Shinjuku", lat: 35.68, lng: 139.7 },
                    { id: "p2", place: "Tokyo Tower", lat: 35.66, lng: 139.75 },
                ]}
            />
        )

        const mapInst = getCreatedMaps()[0]
        mapInst.layers.set("terrain-hillshade", { id: "terrain-hillshade", type: "hillshade", layout: { visibility: "visible" } })
        mapInst.getStyle.mockReturnValue({
            version: 8,
            sources: {},
            layers: [
                { id: "background", type: "background" },
                { id: "terrain-hillshade", type: "hillshade" },
                { id: "building-3d", type: "fill-extrusion" },
                { id: "waterway_line_label", type: "symbol", layout: { "text-field": ["get", "name"] } },
            ],
        })

        act(() => {
            triggerLatestMapLoad()
        })

        expect(mapInst.addLayer).toHaveBeenCalledWith(
            expect.objectContaining({
                id: "satellite-layer",
                layout: { visibility: "none" },
            }),
            "building-3d"
        )
        expect(mapInst.setLayoutProperty).toHaveBeenCalledWith("terrain-hillshade", "visibility", "visible")

        // Route layer uses line-layer-opacity
        expect(getCapturedLayer("route")?.paint).toEqual({
            "line-color": "#6366f1",
            "line-width": 4,
            "line-opacity": 1,
            "line-layer-opacity": 0.8,
        })

        // Switching to satellite hides terrain-hillshade
        const satelliteBtn = container.querySelector("button.bottom-24.right-4") as HTMLButtonElement
        fireEvent.click(satelliteBtn)
        expect(mapInst.setLayoutProperty).toHaveBeenCalledWith("satellite-layer", "visibility", "visible")
        expect(mapInst.setLayoutProperty).toHaveBeenCalledWith("terrain-hillshade", "visibility", "none")

        // Mid-style-swap safety: if setLayoutProperty('satellite-layer', ...) throws 'Style is not done loading',
        // toggleMapMode must NOT crash and must still invoke syncHillshadeVisibility for the new mode
        mapInst.setLayoutProperty.mockImplementation((layerId: string, prop: string, val: unknown) => {
            if (layerId === "satellite-layer") {
                throw new Error("Style is not done loading")
            }
            const existing = mapInst.layers.get(layerId)
            if (existing) {
                existing.layout = { ...(existing.layout as Record<string, unknown> | undefined), [prop]: val }
            }
        })
        expect(() => fireEvent.click(satelliteBtn)).not.toThrow()
        expect(mapInst.layers.get("terrain-hillshade")?.layout).toEqual({ visibility: "visible" })
    })
})
