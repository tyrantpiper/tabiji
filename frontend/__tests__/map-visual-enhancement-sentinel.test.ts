import fs from "node:fs"
import path from "node:path"
import { describe, it, expect, vi, beforeEach } from "vitest"
import {
    validateStyleMin,
    type FillExtrusionLayerSpecification,
    type HillshadeLayerSpecification,
    type SymbolLayerSpecification,
} from "@maplibre/maplibre-gl-style-spec"
import type { StyleSpecification } from "maplibre-gl"
import { MAP_STYLES } from "@/lib/constants"
import { localizeOpenFreeMapStyle } from "@/lib/map-localization"
import {
    enhanceItineraryMapStyle,
    attachMissingStyleImageResolver,
    syncDynamicTerrainByPitch,
    syncHillshadeVisibility,
    getSatelliteAnchorLayerId,
    __resetVisualEnhancementRegistryForTesting,
    type MapVisualTarget,
} from "@/lib/map-visual-enhancement"

function buildRealisticLibertyStyle(includeBuilding3d = true): StyleSpecification {
    const layers: StyleSpecification["layers"] = [
        { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
        {
            id: "natural_earth",
            type: "raster",
            source: "ne2_shaded",
            maxzoom: 7,
        },
        {
            id: "landuse_school",
            type: "fill",
            source: "openmaptiles",
            "source-layer": "landuse",
            paint: { "fill-color": "#f0e8d8" },
        },
        {
            id: "waterway_tunnel",
            type: "line",
            source: "openmaptiles",
            "source-layer": "waterway",
            paint: { "line-color": "#a0c8f0" },
        },
        {
            id: "water",
            type: "fill",
            source: "openmaptiles",
            "source-layer": "water",
            paint: { "fill-color": "#a0c8f0" },
        },
        {
            id: "road_one_way_arrow",
            type: "symbol",
            source: "openmaptiles",
            "source-layer": "transportation",
            layout: { "icon-image": "oneway" },
        },
        {
            id: "building",
            type: "fill",
            source: "openmaptiles",
            "source-layer": "building",
            paint: { "fill-color": "#dcd8d0" },
        },
    ]

    if (includeBuilding3d) {
        layers.push({
            id: "building-3d",
            type: "fill-extrusion",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 14,
            filter: ["!", ["has", "hide_3d"]],
            paint: {
                "fill-extrusion-base": ["get", "render_min_height"],
                "fill-extrusion-color": "hsl(35,8%,85%)",
                "fill-extrusion-height": ["get", "render_height"],
                "fill-extrusion-opacity": 0.8,
            },
        })
    }

    layers.push(
        {
            id: "boundary_2",
            type: "line",
            source: "openmaptiles",
            "source-layer": "boundary",
            paint: { "line-color": "#888" },
        },
        {
            id: "waterway_line_label",
            type: "symbol",
            source: "openmaptiles",
            "source-layer": "waterway",
            layout: {
                "symbol-placement": "line",
                "text-field": ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]] as unknown as NonNullable<SymbolLayerSpecification["layout"]>["text-field"],
            },
        },
        {
            id: "poi_r1",
            type: "symbol",
            source: "openmaptiles",
            "source-layer": "poi",
            layout: {
                "text-field": ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]] as unknown as NonNullable<SymbolLayerSpecification["layout"]>["text-field"],
            },
        }
    )

    return {
        version: 8,
        sources: {
            ne2_shaded: {
                type: "raster",
                tiles: ["https://tiles.openfreemap.org/natural_earth/{z}/{x}/{y}.png"],
                tileSize: 256,
            },
            openmaptiles: {
                type: "vector",
                tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"],
            },
        },
        layers,
    }
}

describe("MapLibre 6.23.1 Visual Enhancement Engine Sentinel", () => {
    beforeEach(() => {
        __resetVisualEnhancementRegistryForTesting()
    })

    it("AC-1 & AC-2: enhanceItineraryMapStyle passes validateStyleMin with 0 errors, places terrain-hillshade below water on dedicated maxzoom=12 DEM source, upgrades building-3d in-place, and injects light/sky without mutating input or localizeOpenFreeMapStyle", () => {
        const input = buildRealisticLibertyStyle(true)
        const snapshotBefore = JSON.stringify(input)

        const enhanced = enhanceItineraryMapStyle(undefined, input)

        // Immutability & zero style-spec errors
        expect(JSON.stringify(input)).toBe(snapshotBefore)
        expect(validateStyleMin(enhanced)).toEqual([])

        // Localization preserved
        expect(enhanced.state?.lang).toEqual({ default: "zh" })

        // Dedicated DEM sources injected with mandatory terrarium encoding:
        // - mapterhorn-terrain: uncapped TileJSON for 3D setTerrain (keeps JP z14-z16 detail)
        // - mapterhorn-hillshade: capped maxzoom=12 for 2D overview hillshade (prevents z13 404 & MapLibre shared-source warning)
        expect(enhanced.sources[MAP_STYLES.TERRAIN_3D.SOURCE_ID]).toEqual({
            type: "raster-dem",
            url: MAP_STYLES.TERRAIN_3D.URL,
            tileSize: 512,
            encoding: "terrarium",
        })
        expect(enhanced.sources[MAP_STYLES.HILLSHADE.SOURCE_ID]).toEqual({
            type: "raster-dem",
            url: MAP_STYLES.TERRAIN_3D.URL,
            tileSize: 512,
            encoding: "terrarium",
            maxzoom: 12,
        })

        // Apple soft light & atmospheric sky
        expect(enhanced.light).toEqual({
            anchor: "viewport",
            color: "#fff8ef",
            intensity: 0.42,
            position: [1.15, 210, 35],
            "ambient-color": "#dfe8f5",
            "ambient-intensity": 0.52,
        })
        expect(enhanced.sky).toEqual({
            "sky-color": "#7db9f0",
            "sky-horizon-blend": 0.55,
            "horizon-color": "#e8f1fb",
            "horizon-fog-blend": 0.65,
            "fog-color": "#eef4fa",
            "fog-ground-blend": 0.55,
            "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.85, 5, 0.65, 7, 0.15],
        })

        // Layer topology: terrain-hillshade strictly before waterway_tunnel / water
        const hillshadeIdx = enhanced.layers.findIndex((l) => l.id === "terrain-hillshade")
        const waterwayIdx = enhanced.layers.findIndex((l) => l.id === "waterway_tunnel")
        const waterIdx = enhanced.layers.findIndex((l) => l.id === "water")
        expect(hillshadeIdx).toBeGreaterThan(-1)
        expect(hillshadeIdx).toBeLessThan(waterwayIdx)
        expect(hillshadeIdx).toBeLessThan(waterIdx)

        const hillshade = enhanced.layers[hillshadeIdx] as HillshadeLayerSpecification
        expect(hillshade.type).toBe("hillshade")
        expect(hillshade.source).toBe(MAP_STYLES.HILLSHADE.SOURCE_ID)
        expect(hillshade.source).not.toBe(MAP_STYLES.TERRAIN_3D.SOURCE_ID)
        expect(hillshade.minzoom).toBe(5)
        expect(hillshade.maxzoom).toBe(13)
        expect(hillshade.paint?.["hillshade-method"]).toBe("multidirectional")
        expect(hillshade.paint?.["hillshade-illumination-anchor"]).toBe("map")
        expect(hillshade.paint?.["hillshade-illumination-direction"]).toEqual([270, 315, 0, 45])
        expect(hillshade.paint?.["hillshade-illumination-altitude"]).toEqual([30, 30, 30, 30])

        // Single upgraded building-3d in-place (zero duplicate 3d-buildings)
        const buildingLayers = enhanced.layers.filter((l) => l.type === "fill-extrusion")
        expect(buildingLayers).toHaveLength(1)
        expect(buildingLayers[0].id).toBe("building-3d")
        expect(enhanced.layers.some((l) => l.id === "3d-buildings")).toBe(false)

        const b3d = buildingLayers[0] as FillExtrusionLayerSpecification
        expect(b3d.minzoom).toBe(14)
        expect(b3d.layout?.["fill-extrusion-rounded-corner-distance"]).toBe(1)
        expect(b3d.paint?.["fill-extrusion-color"]).toBe("#e6e4df")
        expect(b3d.paint?.["fill-extrusion-ambient-occlusion-wall-intensity"]).toBe(0.38)
        expect(b3d.paint?.["fill-extrusion-ambient-occlusion-wall-radius"]).toBe(4)
        expect(b3d.paint?.["fill-extrusion-height"]).toEqual([
            "interpolate",
            ["linear"],
            ["zoom"],
            14,
            0,
            14.5,
            ["coalesce", ["get", "render_height"], 0],
        ])
        expect(b3d.paint?.["fill-extrusion-base"]).toEqual([
            "interpolate",
            ["linear"],
            ["zoom"],
            14,
            0,
            14.5,
            ["coalesce", ["get", "render_min_height"], 0],
        ])
        expect(b3d.paint?.["fill-extrusion-opacity"]).toEqual([
            "interpolate",
            ["linear"],
            ["zoom"],
            14,
            0,
            14.5,
            0.85,
        ])

        // Partner isolation: localizeOpenFreeMapStyle remains 100% pure (no light/sky/hillshade/DEM)
        const partnerStyle = localizeOpenFreeMapStyle(undefined, input)
        expect(partnerStyle.light).toBeUndefined()
        expect(partnerStyle.sky).toBeUndefined()
        expect(partnerStyle.sources[MAP_STYLES.TERRAIN_3D.SOURCE_ID]).toBeUndefined()
        expect(partnerStyle.sources[MAP_STYLES.HILLSHADE.SOURCE_ID]).toBeUndefined()
        expect(partnerStyle.layers.some((l) => l.id === "terrain-hillshade")).toBe(false)
    })

    it("fallback-inserts building-3d before first text symbol layer when custom openmaptiles style omits building-3d, and skips fallback when openmaptiles source is absent", () => {
        const withoutB3d = buildRealisticLibertyStyle(false)
        const enhanced = enhanceItineraryMapStyle(undefined, withoutB3d)
        expect(validateStyleMin(enhanced)).toEqual([])

        const b3dIdx = enhanced.layers.findIndex((l) => l.id === "building-3d")
        const firstLabelIdx = enhanced.layers.findIndex((l) => l.id === "waterway_line_label")
        expect(b3dIdx).toBeGreaterThan(-1)
        expect(b3dIdx).toBeLessThan(firstLabelIdx)

        // Idempotent on re-transform
        const twice = enhanceItineraryMapStyle(enhanced, enhanced)
        expect(twice.layers.filter((l) => l.id === "terrain-hillshade")).toHaveLength(1)
        expect(twice.layers.filter((l) => l.id === "building-3d")).toHaveLength(1)

        // Minimal custom style without openmaptiles source does not inject invalid building-3d referencing missing source
        // AND places terrain-hillshade strictly AFTER background so background never occludes hillshade
        const noOmtStyle: StyleSpecification = {
            version: 8,
            sources: {},
            layers: [{ id: "background", type: "background" }],
        }
        const enhancedNoOmt = enhanceItineraryMapStyle(undefined, noOmtStyle)
        expect(validateStyleMin(enhancedNoOmt)).toEqual([])
        expect(enhancedNoOmt.layers.some((l) => l.id === "building-3d")).toBe(false)
        const bgIdx = enhancedNoOmt.layers.findIndex((l) => l.id === "background")
        const hsIdxNoWater = enhancedNoOmt.layers.findIndex((l) => l.id === "terrain-hillshade")
        expect(bgIdx).toBe(0)
        expect(hsIdxNoWater).toBeGreaterThan(bgIdx)

        // Custom style with non-fill-extrusion layer occupying `building-3d` ID must NOT emit duplicate layer ID
        const conflictingIdStyle: StyleSpecification = {
            version: 8,
            sources: {
                openmaptiles: {
                    type: "vector",
                    tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"],
                },
            },
            layers: [
                { id: "background", type: "background" },
                {
                    id: "building-3d",
                    type: "fill",
                    source: "openmaptiles",
                    "source-layer": "building",
                    paint: { "fill-color": "#ccc" },
                },
            ],
        }
        const enhancedConflict = enhanceItineraryMapStyle(undefined, conflictingIdStyle)
        expect(validateStyleMin(enhancedConflict)).toEqual([])
        expect(enhancedConflict.layers.filter((l) => l.id === "building-3d")).toHaveLength(1)
    })

    it("AC-6: attachMissingStyleImageResolver is WeakSet-idempotent, supplies fresh 1x1 transparent RGBA buffers, guards empty/throwing inputs, and degrades safely on minimal mocks", () => {
        let registeredResolver: ((id: string) => void | Promise<void>) | null = null
        const images = new Map<string, { width: number; height: number; data: Uint8Array }>()
        const map: MapVisualTarget = {
            setMissingStyleImageResolver: vi.fn((fn) => {
                registeredResolver = fn
            }),
            hasImage: vi.fn((id: string) => images.has(id)),
            addImage: vi.fn((id: string, img: { width: number; height: number; data: Uint8Array }) => {
                images.set(id, img)
            }),
        }

        // First call binds; second call is WeakSet no-op
        attachMissingStyleImageResolver(map)
        attachMissingStyleImageResolver(map)
        expect(map.setMissingStyleImageResolver).toHaveBeenCalledTimes(1)
        expect(registeredResolver).not.toBeNull()

        // Empty ID ignored
        registeredResolver!("")
        expect(map.addImage).not.toHaveBeenCalled()

        // Valid missing ID injects 1x1 transparent RGBA with distinct ArrayBuffer instances
        registeredResolver!("missing-poi-icon-a")
        registeredResolver!("missing-poi-icon-b")
        expect(map.addImage).toHaveBeenCalledTimes(2)
        const imgA = images.get("missing-poi-icon-a")!
        const imgB = images.get("missing-poi-icon-b")!
        expect(imgA.width).toBe(1)
        expect(imgA.height).toBe(1)
        expect(Array.from(imgA.data)).toEqual([0, 0, 0, 0])
        expect(imgA.data.buffer).not.toBe(imgB.data.buffer)

        // Already-present image is skipped
        registeredResolver!("missing-poi-icon-a")
        expect(map.addImage).toHaveBeenCalledTimes(2)

        // Minimal mock / null / throwing addImage never crashes
        expect(() => attachMissingStyleImageResolver(null)).not.toThrow()
        expect(() => attachMissingStyleImageResolver({})).not.toThrow()

        const throwingMap: MapVisualTarget = {
            setMissingStyleImageResolver: (fn) => {
                fn?.("boom")
            },
            hasImage: () => false,
            addImage: () => {
                throw new Error("webgl context lost")
            },
        }
        expect(() => attachMissingStyleImageResolver(throwingMap)).not.toThrow()
    })

    it("AC-3: syncDynamicTerrainByPitch enforces 30°/15° hysteresis without setState and guards missing source/methods", () => {
        let currentPitch = 0
        let currentTerrain: unknown = null
        const setTerrain = vi.fn((opt: unknown) => {
            currentTerrain = opt
        })
        const map: MapVisualTarget = {
            getSource: vi.fn((id: string) => (id === MAP_STYLES.TERRAIN_3D.SOURCE_ID ? {} : undefined)),
            getPitch: vi.fn(() => currentPitch),
            getTerrain: vi.fn(() => currentTerrain),
            setTerrain,
        }

        // Flat / mid-pitch (< 30°) does not enable terrain
        currentPitch = 29.9
        syncDynamicTerrainByPitch(map)
        expect(setTerrain).not.toHaveBeenCalled()

        // >= 30° activates 1.2x terrain
        currentPitch = 30
        syncDynamicTerrainByPitch(map)
        expect(setTerrain).toHaveBeenCalledTimes(1)
        expect(setTerrain).toHaveBeenLastCalledWith({
            source: MAP_STYLES.TERRAIN_3D.SOURCE_ID,
            exaggeration: 1.2,
        })

        // Hysteresis deadband (16°..60°): remains ON without redundant setTerrain
        currentPitch = 20
        syncDynamicTerrainByPitch(map)
        expect(setTerrain).toHaveBeenCalledTimes(1)

        // <= 15° unloads terrain
        currentPitch = 15
        syncDynamicTerrainByPitch(map)
        expect(setTerrain).toHaveBeenCalledTimes(2)
        expect(setTerrain).toHaveBeenLastCalledWith(null)

        // Already unloaded at 0°: no redundant call
        currentPitch = 0
        syncDynamicTerrainByPitch(map)
        expect(setTerrain).toHaveBeenCalledTimes(2)

        // Missing source or minimal mock is safe no-op
        expect(() => syncDynamicTerrainByPitch({})).not.toThrow()
        const noSourceMap: MapVisualTarget = {
            getSource: () => undefined,
            getPitch: () => 60,
            getTerrain: () => null,
            setTerrain: vi.fn(),
        }
        syncDynamicTerrainByPitch(noSourceMap)
        expect(noSourceMap.setTerrain).not.toHaveBeenCalled()
    })

    it("AC-4: syncHillshadeVisibility & getSatelliteAnchorLayerId hide hillshade on satellite and anchor satellite below building-3d (fallback text-field symbol)", () => {
        const setLayoutProperty = vi.fn()
        const mapWithBoth: MapVisualTarget = {
            getStyle: () => buildRealisticLibertyStyle(true),
            getLayer: (id: string) => (id === "terrain-hillshade" ? { id } : undefined),
            setLayoutProperty,
        }

        expect(getSatelliteAnchorLayerId(mapWithBoth)).toBe("building-3d")

        syncHillshadeVisibility(mapWithBoth, true)
        expect(setLayoutProperty).toHaveBeenLastCalledWith("terrain-hillshade", "visibility", "none")

        syncHillshadeVisibility(mapWithBoth, false)
        expect(setLayoutProperty).toHaveBeenLastCalledWith("terrain-hillshade", "visibility", "visible")

        // Fallback when building-3d is absent: first text-field symbol (skips icon-only road_one_way_arrow -> FP-172)
        const mapWithoutB3d: MapVisualTarget = {
            getStyle: () => buildRealisticLibertyStyle(false),
        }
        expect(getSatelliteAnchorLayerId(mapWithoutB3d)).toBe("waterway_line_label")

        // Safe on null/minimal mock
        expect(getSatelliteAnchorLayerId(null)).toBeUndefined()
        expect(() => syncHillshadeVisibility({}, true)).not.toThrow()
    })

    it("Static structural isolation sentinel: all 4 itinerary maps use enhanceItineraryMapStyle + attachMissingStyleImageResolver, 0 legacy styleimagemissing listeners remain, and PartnerSpatialMap stays 100% isolated", () => {
        const frontendDir = path.resolve(__dirname, "..")
        const itineraryMaps = [
            "components/day-map.tsx",
            "components/FullscreenMapModal.tsx",
            "components/itinerary/MultiDayMasterMap.tsx",
            "components/poi/PoiPoolMap.tsx",
        ]

        for (const rel of itineraryMaps) {
            const src = fs.readFileSync(path.join(frontendDir, rel), "utf-8")
            expect(src, `${rel} must mount enhanceItineraryMapStyle`).toContain("enhanceItineraryMapStyle")
            expect(src, `${rel} must attach v6 missing style image resolver`).toContain("attachMissingStyleImageResolver")
            expect(src, `${rel} must not retain legacy styleimagemissing listener`).not.toContain("styleimagemissing")
        }

        // DayMap must not duplicate 3d-buildings layer and must reset pitch/bearing on reuseMaps={true}
        const dayMapSrc = fs.readFileSync(path.join(frontendDir, "components/day-map.tsx"), "utf-8")
        expect(dayMapSrc).not.toContain("'3d-buildings'")
        expect(dayMapSrc).not.toContain('"3d-buildings"')
        expect(dayMapSrc).toMatch(/initialViewState=\{\{[\s\S]*?pitch:\s*0[\s\S]*?bearing:\s*0/)

        // MultiDayMasterMap must wire pitch terrain sync, Esri attribution, anchored satellite-layer, and 4 split route layers
        const multiDaySrc = fs.readFileSync(
            path.join(frontendDir, "components/itinerary/MultiDayMasterMap.tsx"),
            "utf-8"
        )
        expect(multiDaySrc).toContain("syncDynamicTerrainByPitch")
        expect(multiDaySrc).toContain("getSatelliteAnchorLayerId")
        expect(multiDaySrc).toContain("© Esri")
        expect(multiDaySrc).toContain("multi-day-glow-dimmed-layer")
        expect(multiDaySrc).toContain("multi-day-core-dimmed-layer")
        expect(multiDaySrc).toContain("multi-day-glow-focus-layer")
        expect(multiDaySrc).toContain("multi-day-core-focus-layer")
        expect(multiDaySrc).not.toContain('id="satellite-source"')

        // FullscreenMapModal must wire pitch terrain sync, Esri attribution & getSatelliteAnchorLayerId
        const fullscreenSrc = fs.readFileSync(
            path.join(frontendDir, "components/FullscreenMapModal.tsx"),
            "utf-8"
        )
        expect(fullscreenSrc).toContain("syncDynamicTerrainByPitch")
        expect(fullscreenSrc).toContain("getSatelliteAnchorLayerId")
        expect(fullscreenSrc).toContain("© Esri")

        // PoiPoolMap stays flat (no setTerrain)
        const poiPoolSrc = fs.readFileSync(
            path.join(frontendDir, "components/poi/PoiPoolMap.tsx"),
            "utf-8"
        )
        expect(poiPoolSrc).not.toContain("syncDynamicTerrainByPitch")

        // PartnerSpatialMap isolation (`AD-321/325`): 0 imports of map-visual-enhancement, retains localizeOpenFreeMapStyle
        const partnerSrc = fs.readFileSync(
            path.join(frontendDir, "components/partners/PartnerSpatialMap.tsx"),
            "utf-8"
        )
        expect(partnerSrc).toContain("localizeOpenFreeMapStyle")
        expect(partnerSrc).not.toContain("map-visual-enhancement")
        expect(partnerSrc).not.toContain("enhanceItineraryMapStyle")
    })
})
