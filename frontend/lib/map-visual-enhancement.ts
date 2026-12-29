import type {
    FillExtrusionLayerSpecification,
    HillshadeLayerSpecification,
    LayerSpecification,
    LightSpecification,
    RasterDEMSourceSpecification,
    SkySpecification,
    StyleSpecification,
    TransformStyleFunction,
} from "maplibre-gl"
import { MAP_STYLES } from "@/lib/constants"
import { localizeOpenFreeMapStyle } from "@/lib/map-localization"

export interface MapVisualTarget {
    getStyle?: () => StyleSpecification | undefined
    getSource?: (id: string) => unknown
    getLayer?: (id: string) => unknown
    setLayoutProperty?: (
        layerId: string,
        name: "visibility",
        value: "visible" | "none"
    ) => unknown
    getPitch?: () => number
    getTerrain?: () => unknown
    setTerrain?: (options: { source: string; exaggeration?: number } | null) => unknown
    hasImage?: (id: string) => boolean
    addImage?: (
        id: string,
        image: { width: number; height: number; data: Uint8Array }
    ) => unknown
    setMissingStyleImageResolver?: (
        resolver: ((id: string) => void | Promise<void>) | null
    ) => unknown
}

const MISSING_IMAGE_RESOLVER_MAPS = new WeakSet<object>()
const TRANSPARENT_1X1_RGBA = new Uint8Array([0, 0, 0, 0])

/**
 * Core Invariant #5: Export reset hook for module-level WeakSet/registry state
 * to guarantee zero cross-test state leakage.
 */
let activeMissingImageMaps = MISSING_IMAGE_RESOLVER_MAPS

export function __resetVisualEnhancementRegistryForTesting(): void {
    activeMissingImageMaps = new WeakSet<object>()
}

function buildTerrainDemSource(): RasterDEMSourceSpecification {
    return {
        type: "raster-dem",
        url: MAP_STYLES.TERRAIN_3D.URL,
        tileSize: MAP_STYLES.TERRAIN_3D.TILE_SIZE,
        encoding: "terrarium",
    }
}

function buildHillshadeDemSource(): RasterDEMSourceSpecification {
    return {
        type: "raster-dem",
        url: MAP_STYLES.TERRAIN_3D.URL,
        tileSize: MAP_STYLES.TERRAIN_3D.TILE_SIZE,
        encoding: "terrarium",
        maxzoom: MAP_STYLES.HILLSHADE.SOURCE_MAX_ZOOM,
    }
}

function buildHillshadeLayer(): HillshadeLayerSpecification {
    return {
        id: MAP_STYLES.HILLSHADE.LAYER_ID,
        type: "hillshade",
        source: MAP_STYLES.HILLSHADE.SOURCE_ID,
        minzoom: MAP_STYLES.HILLSHADE.MIN_ZOOM,
        maxzoom: MAP_STYLES.HILLSHADE.MAX_ZOOM,
        paint: {
            "hillshade-method": "multidirectional",
            "hillshade-illumination-anchor": "map",
            "hillshade-illumination-direction": [...MAP_STYLES.HILLSHADE.ILLUMINATION_DIRECTIONS],
            "hillshade-illumination-altitude": [...MAP_STYLES.HILLSHADE.ILLUMINATION_ALTITUDES],
            "hillshade-shadow-color": MAP_STYLES.HILLSHADE.SHADOW_COLOR,
            "hillshade-highlight-color": MAP_STYLES.HILLSHADE.HIGHLIGHT_COLOR,
            "hillshade-exaggeration": [
                "interpolate",
                ["linear"],
                ["zoom"],
                MAP_STYLES.HILLSHADE.MIN_ZOOM, 0.16,
                8, 0.3,
                11.5, 0.24,
                MAP_STYLES.HILLSHADE.FADE_OUT_ZOOM, 0,
            ],
        },
    }
}

function buildUpgradedBuilding3dLayer(
    existing?: FillExtrusionLayerSpecification
): FillExtrusionLayerSpecification {
    const minZoom = MAP_STYLES.BUILDING_3D.MIN_ZOOM
    const fadeZoom = minZoom + 0.5
    const baseLayer: FillExtrusionLayerSpecification = existing
        ? {
              ...existing,
              minzoom: minZoom,
          }
        : {
              id: MAP_STYLES.BUILDING_3D.LAYER_ID,
              type: "fill-extrusion",
              source: "openmaptiles",
              "source-layer": "building",
              minzoom: minZoom,
              filter: ["!", ["has", "hide_3d"]],
          }

    return {
        ...baseLayer,
        layout: {
            ...(existing?.layout ?? {}),
            "fill-extrusion-rounded-corner-distance": MAP_STYLES.BUILDING_3D.ROUNDED_CORNER_DISTANCE,
        },
        paint: {
            ...(existing?.paint ?? {}),
            "fill-extrusion-color": MAP_STYLES.BUILDING_3D.COLOR,
            "fill-extrusion-ambient-occlusion-wall-intensity": MAP_STYLES.BUILDING_3D.AO_WALL_INTENSITY,
            "fill-extrusion-ambient-occlusion-wall-radius": MAP_STYLES.BUILDING_3D.AO_WALL_RADIUS,
            "fill-extrusion-height": [
                "interpolate",
                ["linear"],
                ["zoom"],
                minZoom, 0,
                fadeZoom, ["coalesce", ["get", "render_height"], 0],
            ],
            "fill-extrusion-base": [
                "interpolate",
                ["linear"],
                ["zoom"],
                minZoom, 0,
                fadeZoom, ["coalesce", ["get", "render_min_height"], 0],
            ],
            "fill-extrusion-opacity": [
                "interpolate",
                ["linear"],
                ["zoom"],
                minZoom, 0,
                fadeZoom, MAP_STYLES.BUILDING_3D.OPACITY,
            ],
        },
    }
}

function isTextLabelSymbolLayer(layer: LayerSpecification | undefined): boolean {
    if (!layer || layer.type !== "symbol") return false
    const layout = layer.layout as Record<string, unknown> | undefined
    return Boolean(layout?.["text-field"])
}

/**
 * Stable module-level `transformStyle` for the 4 itinerary maps
 * (DayMap, FullscreenMapModal, MultiDayMasterMap, PoiPoolMap).
 *
 * Isolates PartnerSpatialMap (`AD-321/325`), which continues to use pure `localizeOpenFreeMapStyle`.
 * Composes:
 * 1. Four-language Local Gloss (`localizeOpenFreeMapStyle`)
 * 2. Dedicated Mapterhorn Terrarium `raster-dem` sources (`mapterhorn-terrain` uncapped for 3D terrain; `mapterhorn-hillshade` capped at `maxzoom: 12` for 2D overview hillshade)
 * 3. Apple Maps soft directional + ambient `light` and atmospheric `sky`
 * 4. Multi-directional overview `terrain-hillshade` (z5..z13, fade-out 12.9, strictly above background and below water layers)
 * 5. In-place upgraded `building-3d` (rounded corners, wall AO, safe coalesce PLOD, zero duplicate layer)
 */
export const enhanceItineraryMapStyle: TransformStyleFunction = (
    previous: StyleSpecification | undefined,
    next: StyleSpecification
): StyleSpecification => {
    const localized = localizeOpenFreeMapStyle(previous, next)
    if (!localized || !Array.isArray(localized.layers)) {
        return localized
    }

    const nextSources: StyleSpecification["sources"] = {
        ...(localized.sources ?? {}),
        ...(localized.sources?.[MAP_STYLES.TERRAIN_3D.SOURCE_ID]
            ? {}
            : { [MAP_STYLES.TERRAIN_3D.SOURCE_ID]: buildTerrainDemSource() }),
        ...(localized.sources?.[MAP_STYLES.HILLSHADE.SOURCE_ID]
            ? {}
            : { [MAP_STYLES.HILLSHADE.SOURCE_ID]: buildHillshadeDemSource() }),
    }

    const nextLayers: LayerSpecification[] = [...localized.layers]

    // 1. Insert multidirectional hillshade strictly below water layers (and above any background layer) so rivers/oceans remain pure blue and background never occludes hillshade
    const hasHillshade = nextLayers.some((layer) => layer.id === MAP_STYLES.HILLSHADE.LAYER_ID)
    if (!hasHillshade) {
        const waterInsertIdx = nextLayers.findIndex(
            (layer) => layer.id === "waterway_tunnel" || layer.id === "water"
        )
        let insertAt: number
        if (waterInsertIdx >= 0) {
            insertAt = waterInsertIdx
        } else {
            const firstNonBackgroundIdx = nextLayers.findIndex(
                (layer) => layer.type !== "background"
            )
            insertAt = firstNonBackgroundIdx >= 0 ? firstNonBackgroundIdx : nextLayers.length
        }
        nextLayers.splice(insertAt, 0, buildHillshadeLayer())
    }

    // 2. Upgrade existing `building-3d` in-place (zero z-fighting); fallback insert only if `openmaptiles` source exists and no conflicting layer id occupies `building-3d`
    const existingBuildingIdx = nextLayers.findIndex(
        (layer) => layer.id === MAP_STYLES.BUILDING_3D.LAYER_ID && layer.type === "fill-extrusion"
    )
    const hasAnyBuilding3dId = nextLayers.some(
        (layer) => layer.id === MAP_STYLES.BUILDING_3D.LAYER_ID
    )
    if (existingBuildingIdx >= 0) {
        const existing = nextLayers[existingBuildingIdx] as FillExtrusionLayerSpecification
        nextLayers[existingBuildingIdx] = buildUpgradedBuilding3dLayer(existing)
    } else if (nextSources.openmaptiles && !hasAnyBuilding3dId) {
        const firstTextIdx = nextLayers.findIndex(isTextLabelSymbolLayer)
        const buildingLayer = buildUpgradedBuilding3dLayer()
        if (firstTextIdx >= 0) {
            nextLayers.splice(firstTextIdx, 0, buildingLayer)
        } else {
            nextLayers.push(buildingLayer)
        }
    }

    const light: LightSpecification = {
        anchor: MAP_STYLES.LIGHT.anchor,
        color: MAP_STYLES.LIGHT.color,
        intensity: MAP_STYLES.LIGHT.intensity,
        position: [...MAP_STYLES.LIGHT.position],
        "ambient-color": MAP_STYLES.LIGHT["ambient-color"],
        "ambient-intensity": MAP_STYLES.LIGHT["ambient-intensity"],
    }

    const sky: SkySpecification = {
        "sky-color": MAP_STYLES.SKY["sky-color"],
        "sky-horizon-blend": MAP_STYLES.SKY["sky-horizon-blend"],
        "horizon-color": MAP_STYLES.SKY["horizon-color"],
        "horizon-fog-blend": MAP_STYLES.SKY["horizon-fog-blend"],
        "fog-color": MAP_STYLES.SKY["fog-color"],
        "fog-ground-blend": MAP_STYLES.SKY["fog-ground-blend"],
        "atmosphere-blend": [...MAP_STYLES.SKY["atmosphere-blend"]],
    }

    return {
        ...localized,
        sources: nextSources,
        light,
        sky,
        layers: nextLayers,
    }
}

/**
 * Attach MapLibre v6 `setMissingStyleImageResolver` to supply a silent 1x1 transparent RGBA fallback.
 * Safe across `reuseMaps={true}`, React StrictMode, and minimal JSDOM mocks.
 * Uses a fresh 4-byte slice per missing icon to stay immune to worker ArrayBuffer transfer detachment.
 */
export function attachMissingStyleImageResolver(
    map: MapVisualTarget | null | undefined
): void {
    if (!map || typeof map !== "object") return
    if (typeof map.setMissingStyleImageResolver !== "function") return
    if (activeMissingImageMaps.has(map)) return

    activeMissingImageMaps.add(map)
    try {
        map.setMissingStyleImageResolver((id: string) => {
            if (typeof id !== "string" || id.length === 0) return
            try {
                if (typeof map.hasImage === "function" && map.hasImage(id)) return
                if (typeof map.addImage === "function") {
                    map.addImage(id, {
                        width: 1,
                        height: 1,
                        data: TRANSPARENT_1X1_RGBA.slice(),
                    })
                }
            } catch {
                // Never block MapLibre tile rendering pipeline on fallback image failures
            }
        })
    } catch {
        activeMissingImageMaps.delete(map)
    }
}

/**
 * Imperatively toggle 1.2x 3D terrain elevation on pitch hysteresis (`>= 30°` on, `<= 15°` off).
 * Never triggers React `setState` (`FP-003`). Safe on minimal mocks.
 */
export function syncDynamicTerrainByPitch(
    map: MapVisualTarget | null | undefined
): void {
    if (!map || typeof map !== "object") return
    if (
        typeof map.getSource !== "function" ||
        typeof map.getPitch !== "function" ||
        typeof map.getTerrain !== "function" ||
        typeof map.setTerrain !== "function"
    ) {
        return
    }
    try {
        if (!map.getSource(MAP_STYLES.TERRAIN_3D.SOURCE_ID)) return
        const pitch = map.getPitch()
        if (typeof pitch !== "number" || !Number.isFinite(pitch)) return
        const hasTerrain = Boolean(map.getTerrain())
        if (pitch >= MAP_STYLES.TERRAIN_3D.PITCH_TRIGGER_THRESHOLD && !hasTerrain) {
            map.setTerrain({
                source: MAP_STYLES.TERRAIN_3D.SOURCE_ID,
                exaggeration: MAP_STYLES.TERRAIN_3D.EXAGGERATION,
            })
        } else if (pitch <= MAP_STYLES.TERRAIN_3D.PITCH_RELEASE_THRESHOLD && hasTerrain) {
            map.setTerrain(null)
        }
    } catch {
        // Safe no-op on disposed or mid-swap map instances
    }
}

/**
 * Hide `terrain-hillshade` in satellite mode and restore it in standard mode.
 * Avoids `isStyleLoaded()` (`FP-173`) by guarding on `Boolean(map.getStyle?.())` and `getLayer(...)`.
 */
export function syncHillshadeVisibility(
    map: MapVisualTarget | null | undefined,
    isSatellite: boolean
): void {
    if (!map || typeof map !== "object") return
    if (
        typeof map.getLayer !== "function" ||
        typeof map.setLayoutProperty !== "function"
    ) {
        return
    }
    try {
        if (typeof map.getStyle === "function" && !map.getStyle()) return
        if (!map.getLayer(MAP_STYLES.HILLSHADE.LAYER_ID)) return
        map.setLayoutProperty(
            MAP_STYLES.HILLSHADE.LAYER_ID,
            "visibility",
            isSatellite ? "none" : "visible"
        )
    } catch {
        // Safe no-op if style is mid-swap
    }
}

/**
 * Resolve the anchor layer ID immediately above `satellite-layer`:
 * prefers `building-3d` (so translucent 3D building silhouettes float above satellite imagery),
 * falling back to the first `symbol` layer with `text-field` (`FP-172`).
 */
export function getSatelliteAnchorLayerId(
    map: MapVisualTarget | null | undefined
): string | undefined {
    if (!map || typeof map !== "object" || typeof map.getStyle !== "function") {
        return undefined
    }
    try {
        const layers = map.getStyle()?.layers
        if (!Array.isArray(layers) || layers.length === 0) return undefined

        const building3d = layers.find(
            (layer) => layer.id === MAP_STYLES.BUILDING_3D.LAYER_ID
        )
        if (building3d) return building3d.id

        const firstLabel = layers.find(isTextLabelSymbolLayer)
        return firstLabel?.id
    } catch {
        return undefined
    }
}
