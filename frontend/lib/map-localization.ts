import { useCallback, useEffect, useState, type RefObject } from "react"
import type { MapRef } from "react-map-gl/maplibre"
import type { StyleSpecification, TransformStyleFunction } from "maplibre-gl"
import type { DataDrivenPropertyValueSpecification, FormattedSpecification } from "@maplibre/maplibre-gl-style-spec"
import type { Language } from "@/lib/LanguageContext"
import { MAP_LOCALIZATION } from "@/lib/constants"

export type MapLabelMode = "bilingual" | "single"
export type MapLocale = Language | "ja" | "ko"

export interface MapLanguageTarget {
    getStyle?: () => StyleSpecification | undefined
    getGlobalState?: () => Record<string, unknown> | undefined
    setGlobalStateProperty?: (propertyName: string, value: unknown) => unknown
    once?: (type: string, listener: () => void) => unknown
    off?: (type: string, listener: () => void) => unknown
}

type LayerLike = {
    id?: string
    type?: string
    layout?: Record<string, unknown>
}

/**
 * Build a MapLibre `case` expression that picks the first non-null AND non-empty tag value.
 * Guards against empty-string OSM tags (`"name:en": ""`), which MapLibre `coalesce` would NOT skip.
 */
function buildNonEmptyTagChain(keys: readonly string[]): unknown[] {
    const branches: unknown[] = []
    for (const key of keys) {
        branches.push(["!=", ["coalesce", ["get", key], ""], ""], ["get", key])
    }
    return ["case", ...branches, ""]
}

const ZH_PRIMARY_EXPR = buildNonEmptyTagChain([
    "name:zh-Hant",
    "name:zh",
    "name",
    "name:en",
    "name:latin",
])

const EN_PRIMARY_EXPR = buildNonEmptyTagChain([
    "name:en",
    "name:ja-Latn",
    "name:ko-Latn",
    "name:latin",
    "name",
])

const JA_PRIMARY_EXPR = buildNonEmptyTagChain([
    "name:ja",
    "name:en",
    "name:latin",
    "name",
])

const KO_PRIMARY_EXPR = buildNonEmptyTagChain([
    "name:ko",
    "name:en",
    "name:latin",
    "name",
])

const CASE_INSENSITIVE_COLLATOR = [
    "collator",
    {
        "case-sensitive": false,
        "diacritic-sensitive": false,
    },
]

/**
 * Single source of truth for deciding whether a MapLibre symbol layer renders place/road names.
 * Protects highway shields (`["to-string", ["get", "ref"]]`), house numbers, elevations,
 * and custom layers from being overwritten or falsely queried as POIs.
 */
export function isLocalizableNameLayer(layer: unknown): boolean {
    if (!layer || typeof layer !== "object") return false
    const candidate = layer as LayerLike
    if (candidate.type !== "symbol") return false
    const textField = candidate.layout?.["text-field"]
    if (textField === undefined || textField === null) return false

    let serialized: string
    if (typeof textField === "string") {
        serialized = textField
    } else {
        try {
            serialized = JSON.stringify(textField)
        } catch {
            return false
        }
    }
    return serialized.includes('"name') || serialized.includes("{name")
}

export function isLinePlacementLayer(layer: unknown): boolean {
    if (!layer || typeof layer !== "object") return false
    const placement = (layer as LayerLike).layout?.["symbol-placement"]
    return placement === "line" || placement === "line-center"
}

/**
 * Build a MapLibre v6 `global-state`-driven `text-field` expression.
 * - Point layers in `bilingual` mode render Local Gloss: primary language on line 1,
 *   smaller local script (`font-scale: 0.82`, no parentheses, BiDi isolated) on line 2
 *   when different (case & diacritic insensitive dedup + empty guards).
 * - Line layers (roads / waterways) always stay single-line to avoid curved overlap.
 */
export function buildLocalizedTextField(
    isLineLayer: boolean,
    mode: MapLabelMode = "bilingual"
): DataDrivenPropertyValueSpecification<FormattedSpecification> {
    const primaryExpr = [
        "case",
        ["==", ["global-state", "lang"], "en"],
        EN_PRIMARY_EXPR,
        ["==", ["global-state", "lang"], "ja"],
        JA_PRIMARY_EXPR,
        ["==", ["global-state", "lang"], "ko"],
        KO_PRIMARY_EXPR,
        ZH_PRIMARY_EXPR,
    ]

    if (isLineLayer || mode === "single") {
        return primaryExpr as unknown as DataDrivenPropertyValueSpecification<FormattedSpecification>
    }

    const bilingualExpr = [
        "let",
        "primary",
        primaryExpr,
        "local",
        ["coalesce", ["get", "name"], ""],
        [
            "case",
            ["==", ["var", "primary"], ""],
            ["var", "local"],
            [
                "any",
                ["==", ["var", "local"], ""],
                ["==", ["var", "primary"], ["var", "local"], CASE_INSENSITIVE_COLLATOR],
            ],
            ["var", "primary"],
            [
                "format",
                ["var", "primary"],
                {},
                "\n\u2068",
                {},
                ["var", "local"],
                { "font-scale": 0.82 },
                "\u2069",
                {},
            ],
        ],
    ]

    return bilingualExpr as unknown as DataDrivenPropertyValueSpecification<FormattedSpecification>
}

const BILINGUAL_POINT_TEXT_FIELD = buildLocalizedTextField(false, "bilingual")
const SINGLE_LINE_TEXT_FIELD = buildLocalizedTextField(true, "bilingual")

/**
 * Stable module-level `transformStyle` function for OpenFreeMap `liberty` vector styles.
 * Injects `state.lang` (default `"zh"`) and rewrites only localizable name layers,
 * leaving highway shields and custom layers intact and 100% offline-compatible.
 */
export const localizeOpenFreeMapStyle: TransformStyleFunction = (
    _previous: StyleSpecification | undefined,
    next: StyleSpecification
): StyleSpecification => {
    if (!next || !Array.isArray(next.layers)) {
        return next
    }

    const nextState = {
        ...(next.state ?? {}),
        lang: { default: "zh" },
    }

    const nextLayers = next.layers.map((layer) => {
        if (!isLocalizableNameLayer(layer)) {
            return layer
        }
        const lineLayer = isLinePlacementLayer(layer)
        return {
            ...layer,
            layout: {
                ...(layer.layout ?? {}),
                "text-field": lineLayer ? SINGLE_LINE_TEXT_FIELD : BILINGUAL_POINT_TEXT_FIELD,
            },
        }
    }) as StyleSpecification["layers"]

    return {
        ...next,
        state: nextState,
        layers: nextLayers,
    }
}

/**
 * Safely synchronize MapLibre v6 global state `lang` on a map instance.
 * Uses `Boolean(map.getStyle?.())` instead of `isStyleLoaded()` (which flips false during tile loads)
 * and falls back to `once('style.load')` with cleanup to avoid `"Style is not done loading."` crashes.
 */
export function syncMapLanguage(
    map: MapLanguageTarget | null | undefined,
    lang: MapLocale
): () => void {
    if (!map || typeof map.setGlobalStateProperty !== "function") {
        return () => {}
    }

    // O(1) short-circuit: before style loads `_globalState` is `{}` (lang === undefined);
    // once loaded, skip full `style.serialize()` and redundant `_update(true)` repaints on repeated `styledata`.
    try {
        const currentGlobalState = map.getGlobalState?.()
        if (currentGlobalState && currentGlobalState.lang === lang) {
            return () => {}
        }
    } catch {
        // Fall through to style readiness check
    }

    const apply = () => {
        try {
            const currentGlobalState = map.getGlobalState?.()
            if (currentGlobalState && currentGlobalState.lang === lang) {
                return
            }
            map.setGlobalStateProperty?.("lang", lang)
        } catch {
            // Safe no-op if map was removed or style is mid-swap
        }
    }

    let styleReady = false
    try {
        styleReady = Boolean(map.getStyle?.())
    } catch {
        styleReady = false
    }

    if (styleReady) {
        try {
            map.setGlobalStateProperty("lang", lang)
            return () => {}
        } catch {
            // Style object existed before load finalized; defer to style.load
        }
    }

    try {
        map.once?.("style.load", apply)
    } catch {
        return () => {}
    }

    return () => {
        try {
            map.off?.("style.load", apply)
        } catch {
            // Ignore cleanup errors on disposed map instances
        }
    }
}

/**
 * React hook keeping MapLibre v6 `global-state.lang` synchronized across:
 * - LanguageContext SSR hydration (`zh` -> `en`)
 * - AppShell keep-alive tab switches (hidden CSS without remount)
 * - Async `import('maplibre-gl')` + `reuseMaps={true}` mounts (even when `isStyleLoaded()` is false and `onLoad` does not fire)
 *
 * Returns a stable callback ref (`bindMapRef`) that keeps `mapRef.current` updated and wakes
 * the sync effect the instant `<Map>` attaches its imperative handle.
 * Intentionally does NOT bail out when `!mapLoaded`.
 */
export function useMapLanguageSync(
    mapRef: RefObject<MapRef | null>,
    lang: MapLocale,
    mapLoaded?: boolean
): (instance: MapRef | null) => void {
    const [mapAttached, setMapAttached] = useState(false)

    const bindMapRef = useCallback(
        (instance: MapRef | null) => {
            mapRef.current = instance
            setMapAttached(Boolean(instance))
        },
        [mapRef]
    )

    useEffect(() => {
        let map: MapLanguageTarget | null | undefined
        try {
            map = mapRef.current?.getMap?.() as unknown as MapLanguageTarget | undefined
        } catch {
            map = null
        }
        if (!map) return
        return syncMapLanguage(map, lang)
    }, [mapRef, lang, mapLoaded, mapAttached])

    return bindMapRef
}

/**
 * Extract the best localized feature name from a clicked MapLibre vector feature's properties.
 */
const JA_NAME_KEYS = ["name:ja", "name:en", "name:latin", "name"] as const
const KO_NAME_KEYS = ["name:ko", "name:en", "name:latin", "name"] as const

export function extractLocalizedFeatureName(
    props: Record<string, unknown> | null | undefined,
    lang: MapLocale,
    fallback: string
): string {
    if (!props || typeof props !== "object") return fallback
    const keys =
        lang === "en"
            ? MAP_LOCALIZATION.EN_NAME_KEYS
            : lang === "ja"
                ? JA_NAME_KEYS
                : lang === "ko"
                    ? KO_NAME_KEYS
                    : MAP_LOCALIZATION.ZH_NAME_KEYS
    for (const key of keys) {
        const val = props[key]
        if (typeof val === "string" && val.trim().length > 0) {
            return val.trim()
        }
    }
    return fallback
}

/**
 * Format cached `/api/route` distance/duration badge strings into the active UI language
 * without altering the AD-267 14-day edge cache key or backend response contract.
 */
export function formatLocalizedRouteMetric(
    text: string | null | undefined,
    lang: MapLocale
): string {
    if (!text) return ""
    if (lang === "zh") return text

    if (lang === "ja") {
        return text
            .replace(/\(直線估計\)/g, "(概算)")
            .replace(/\(估計\)/g, "(概算)")
            .replace(/(\d+)\s*小時\s*(\d+)\s*分鐘/g, "$1時間$2分")
            .replace(/(\d+)\s*小時/g, "$1時間")
            .replace(/(\d+)\s*分鐘/g, "$1分")
    }

    if (lang === "ko") {
        return text
            .replace(/\(直線估計\)/g, "(예상)")
            .replace(/\(估計\)/g, "(예상)")
            .replace(/(\d+)\s*小時\s*(\d+)\s*分鐘/g, "$1시간 $2분")
            .replace(/(\d+)\s*小時/g, "$1시간")
            .replace(/(\d+)\s*分鐘/g, "$1분")
    }

    return text
        .replace(/\(直線估計\)/g, "(est.)")
        .replace(/\(估計\)/g, "(est.)")
        .replace(/(\d+)\s*小時\s*(\d+)\s*分鐘/g, "$1h $2m")
        .replace(/(\d+)\s*小時/g, "$1h")
        .replace(/(\d+)\s*分鐘/g, "$1 min")
}
