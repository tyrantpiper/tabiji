import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, waitFor, act } from "@testing-library/react"
import { validateStyleMin, expression, latest, type StylePropertySpecification, type SymbolLayerSpecification } from "@maplibre/maplibre-gl-style-spec"
import type { StyleSpecification } from "maplibre-gl"
import {
    isLocalizableNameLayer,
    buildLocalizedTextField,
    localizeOpenFreeMapStyle,
    syncMapLanguage,
    useMapLanguageSync,
    extractLocalizedFeatureName,
    formatLocalizedRouteMetric,
    type MapLanguageTarget,
} from "@/lib/map-localization"
import { useLocalGeocode } from "@/hooks/useLocalGeocode"

function buildSampleLibertyStyle(): StyleSpecification {
    const pointLayerIds = [
        "label_country",
        "label_state",
        "label_city",
        "label_town",
        "label_village",
        "label_other",
        "poi_r1",
        "poi_r7",
        "poi_r20",
        "poi_transit",
        "airport",
        "label_water_point",
        "label_park",
        "label_peak",
        "label_suburb",
    ]
    const lineLayerIds = [
        "waterway_line_label",
        "road_label_motorway",
        "road_label_primary",
        "road_label_secondary",
        "road_label_minor",
    ]

    return {
        version: 8,
        sources: {
            openmaptiles: {
                type: "vector",
                tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"],
            },
        },
        layers: [
            { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
            {
                id: "road_one_way_arrow",
                type: "symbol",
                source: "openmaptiles",
                "source-layer": "transportation",
                layout: { "icon-image": "oneway" },
            },
            {
                id: "housenumber",
                type: "symbol",
                source: "openmaptiles",
                "source-layer": "housenumber",
                layout: { "text-field": ["get", "housenumber"] },
            },
            {
                id: "highway-shield-non-us",
                type: "symbol",
                source: "openmaptiles",
                "source-layer": "transportation_name",
                layout: { "text-field": ["to-string", ["get", "ref"]] },
            },
            {
                id: "highway-shield-us-interstate",
                type: "symbol",
                source: "openmaptiles",
                "source-layer": "transportation_name",
                layout: { "text-field": ["to-string", ["get", "ref"]] },
            },
            {
                id: "road_shield_us",
                type: "symbol",
                source: "openmaptiles",
                "source-layer": "transportation_name",
                layout: { "text-field": ["to-string", ["get", "ref"]] },
            },
            ...lineLayerIds.map((id) => ({
                id,
                type: "symbol" as const,
                source: "openmaptiles",
                "source-layer": "transportation_name",
                layout: {
                    "symbol-placement": "line" as const,
                    "text-field": ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]] as SymbolLayerSpecification["layout"] extends { "text-field"?: infer T } ? T : never,
                },
            })),
            ...pointLayerIds.map((id) => ({
                id,
                type: "symbol" as const,
                source: "openmaptiles",
                "source-layer": "poi",
                layout: {
                    "text-field": ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]] as SymbolLayerSpecification["layout"] extends { "text-field"?: infer T } ? T : never,
                },
            })),
        ],
    }
}

function evaluateTextField(
    expr: unknown,
    lang: "zh" | "en",
    properties: Record<string, unknown>
): { fullText: string; sections: Array<{ text: string; scale: number | null }> } {
    const compiled = expression.createPropertyExpression(
        expr,
        "text-field",
        latest.layout_symbol["text-field"] as unknown as StylePropertySpecification,
        { lang }
    )
    if (compiled.result !== "success") {
        throw new Error(`Expression failed to compile: ${JSON.stringify(compiled.value)}`)
    }
    const evaluated = compiled.value.evaluate(
        { zoom: 14 },
        { type: 1, properties } as never
    ) as { sections: Array<{ text: string; scale: number | null }> }
    return {
        fullText: evaluated.sections.map((s) => s.text).join(""),
        sections: evaluated.sections.map((s) => ({ text: s.text, scale: s.scale })),
    }
}

describe("MapLibre v6 bilingual localization engine", () => {
    it("localizeOpenFreeMapStyle passes style-spec validation, rewrites 20 name layers, and protects 3 ref shields", () => {
        const input = buildSampleLibertyStyle()
        const output = localizeOpenFreeMapStyle(undefined, input)

        expect(validateStyleMin(output)).toEqual([])
        expect(output.state?.lang).toEqual({ default: "zh" })

        const shieldIds = ["highway-shield-non-us", "highway-shield-us-interstate", "road_shield_us"]
        for (const sid of shieldIds) {
            const shieldLayer = output.layers.find((l) => l.id === sid) as SymbolLayerSpecification | undefined
            expect(shieldLayer?.layout?.["text-field"]).toEqual([
                "to-string",
                ["get", "ref"],
            ])
            expect(isLocalizableNameLayer(shieldLayer)).toBe(false)
        }

        const houseLayer = output.layers.find((l) => l.id === "housenumber") as SymbolLayerSpecification | undefined
        expect(isLocalizableNameLayer(houseLayer)).toBe(false)
        expect(houseLayer?.layout?.["text-field"]).toEqual([
            "get",
            "housenumber",
        ])

        const localizedLayers = output.layers.filter((l) => isLocalizableNameLayer(l))
        expect(localizedLayers).toHaveLength(20)
    })

    it("isLocalizableNameLayer handles JSON expressions and legacy {name} token syntax", () => {
        expect(
            isLocalizableNameLayer({
                type: "symbol",
                layout: { "text-field": "{name:latin}\n{name:nonlatin}" },
            })
        ).toBe(true)
        expect(
            isLocalizableNameLayer({
                type: "symbol",
                layout: { "text-field": ["to-string", ["get", "ref"]] },
            })
        ).toBe(false)
        expect(isLocalizableNameLayer({ type: "fill", layout: {} })).toBe(false)
    })

    it("evaluates 10-city edge cases accurately with pure small-text Local Gloss (no parentheses)", () => {
        const pointExpr = buildLocalizedTextField(false, "bilingual")
        const lineExpr = buildLocalizedTextField(true, "bilingual")

        // 1. Kyoto / Tokyo in ZH: 0% hijacking by name:latin!
        const zhKyoto = evaluateTextField(pointExpr, "zh", {
            name: "京都市",
            "name:en": "Kyoto",
            "name:latin": "Kyoto",
        })
        expect(zhKyoto.fullText).toBe("京都市")
        expect(zhKyoto.sections).toHaveLength(1)

        // 2. Taipei EN-only POI (no `name`) rescued in both ZH and EN!
        const zhTaipeiEnOnly = evaluateTextField(pointExpr, "zh", { "name:en": "Not just Library" })
        const enTaipeiEnOnly = evaluateTextField(pointExpr, "en", { "name:en": "Not just Library" })
        expect(zhTaipeiEnOnly.fullText).toBe("Not just Library")
        expect(enTaipeiEnOnly.fullText).toBe("Not just Library")

        // 3. Tokyo in EN: primary "Tokyo" + newline BiDi-isolated small local "東京都" (0.82, NO parentheses!)
        const enTokyo = evaluateTextField(pointExpr, "en", {
            name: "東京都",
            "name:en": "Tokyo",
        })
        expect(enTokyo.sections[0].text).toBe("Tokyo")
        expect(enTokyo.sections[1].text).toBe("\n\u2068")
        expect(enTokyo.sections[2]).toEqual({ text: "東京都", scale: 0.82 })
        expect(enTokyo.sections[3].text).toBe("\u2069")
        expect(enTokyo.fullText).not.toContain("(")
        expect(enTokyo.fullText).not.toContain("（")

        // 4. Paris in ZH: primary "巴黎" + small local "Paris" (no parentheses)
        const zhParis = evaluateTextField(pointExpr, "zh", {
            name: "Paris",
            "name:zh": "巴黎",
            "name:en": "Paris",
        })
        expect(zhParis.sections[0].text).toBe("巴黎")
        expect(zhParis.sections[2]).toEqual({ text: "Paris", scale: 0.82 })

        // 5. Case & diacritic insensitive dedup in EN
        const enCafe = evaluateTextField(pointExpr, "en", {
            name: "Café",
            "name:en": "Cafe",
        })
        expect(enCafe.fullText).toBe("Cafe")
        expect(enCafe.sections).toHaveLength(1)

        // 6. Japanese & Korean romaji fallback in EN
        const enJaLatn = evaluateTextField(pointExpr, "en", {
            name: "浅草",
            "name:ja-Latn": "Asakusa",
        })
        expect(enJaLatn.sections[0].text).toBe("Asakusa")
        expect(enJaLatn.sections[2]).toEqual({ text: "浅草", scale: 0.82 })

        const enKoLatn = evaluateTextField(pointExpr, "en", {
            name: "명동",
            "name:ko-Latn": "Myeongdong",
        })
        expect(enKoLatn.sections[0].text).toBe("Myeongdong")
        expect(enKoLatn.sections[2]).toEqual({ text: "명동", scale: 0.82 })

        // 7. Double-empty guard: missing all name tags returns ""
        const emptyPoi = evaluateTextField(pointExpr, "en", {})
        expect(emptyPoi.fullText).toBe("")

        // 8. Line layer stays single-line (no newline gloss)
        const enRoad = evaluateTextField(lineExpr, "en", {
            name: "明治通り",
            "name:en": "Meiji-dori",
        })
        expect(enRoad.fullText).toBe("Meiji-dori")
        expect(enRoad.fullText).not.toContain("\n")

        // 9. Empty-string OSM tags ("") do NOT short-circuit fallback on point or line layers
        const enEmptyEnTagPoint = evaluateTextField(pointExpr, "en", {
            name: "東京駅",
            "name:en": "",
            "name:latin": "Tokyo Station",
        })
        expect(enEmptyEnTagPoint.sections[0].text).toBe("Tokyo Station")
        expect(enEmptyEnTagPoint.sections[2]).toEqual({ text: "東京駅", scale: 0.82 })

        const enEmptyEnTagLine = evaluateTextField(lineExpr, "en", {
            name: "明治通り",
            "name:en": "",
            "name:latin": "Meiji-dori",
        })
        expect(enEmptyEnTagLine.fullText).toBe("Meiji-dori")

        const zhEmptyZhHantTagPoint = evaluateTextField(pointExpr, "zh", {
            name: "Tokyo",
            "name:zh-Hant": "",
            "name:zh": "東京",
        })
        expect(zhEmptyZhHantTagPoint.sections[0].text).toBe("東京")
        expect(zhEmptyZhHantTagPoint.sections[2]).toEqual({ text: "Tokyo", scale: 0.82 })
    })

    it("supports ja and ko primary map labels with local Traditional Chinese gloss and route metrics", () => {
        const pointExpr = buildLocalizedTextField(false, "bilingual")
        const evaluate4 = (
            lang: "zh" | "en" | "ja" | "ko",
            properties: Record<string, unknown>
        ) => {
            const compiled = expression.createPropertyExpression(
                pointExpr,
                "text-field",
                latest.layout_symbol["text-field"] as unknown as StylePropertySpecification,
                { lang }
            )
            if (compiled.result !== "success") {
                throw new Error(`Expression failed to compile: ${JSON.stringify(compiled.value)}`)
            }
            const evaluated = compiled.value.evaluate(
                { zoom: 14 },
                { type: 1, properties } as never
            ) as { sections: Array<{ text: string; scale: number | null }> }
            return evaluated.sections.map((s) => ({ text: s.text, scale: s.scale }))
        }

        const jaStation = evaluate4("ja", {
            name: "高雄車站",
            "name:ja": "高雄駅",
            "name:en": "Kaohsiung Station",
        })
        expect(jaStation[0].text).toBe("高雄駅")
        expect(jaStation[2]).toEqual({ text: "高雄車站", scale: 0.82 })

        const koStation = evaluate4("ko", {
            name: "高雄車站",
            "name:ko": "가오슝역",
            "name:en": "Kaohsiung Station",
        })
        expect(koStation[0].text).toBe("가오슝역")
        expect(koStation[2]).toEqual({ text: "高雄車站", scale: 0.82 })

        expect(
            extractLocalizedFeatureName(
                { name: "高雄車站", "name:ja": "高雄駅", "name:ko": "가오슝역" },
                "ja",
                "Location"
            )
        ).toBe("高雄駅")
        expect(
            extractLocalizedFeatureName(
                { name: "高雄車站", "name:ja": "高雄駅", "name:ko": "가오슝역" },
                "ko",
                "Location"
            )
        ).toBe("가오슝역")

        expect(formatLocalizedRouteMetric("15 分鐘 (估計)", "ja")).toBe("15分 (概算)")
        expect(formatLocalizedRouteMetric("15 分鐘 (估計)", "ko")).toBe("15분 (예상)")
    })
})

describe("syncMapLanguage & useMapLanguageSync lifecycle guards", () => {
    it("defers via once('style.load') when map.getStyle() is undefined and cleans up via off()", () => {
        let listener: (() => void) | null = null
        const setGlobalStateProperty = vi.fn()
        const once = vi.fn((_ev: string, cb: () => void) => {
            listener = cb
        })
        const off = vi.fn((_ev: string, cb: () => void) => {
            if (listener === cb) listener = null
        })

        const map: MapLanguageTarget = {
            getStyle: () => undefined,
            setGlobalStateProperty,
            once,
            off,
        }

        const cleanup = syncMapLanguage(map, "en")
        expect(setGlobalStateProperty).not.toHaveBeenCalled()
        expect(once).toHaveBeenCalledWith("style.load", expect.any(Function))

        // Cleanup removes pending listener before it fires
        cleanup()
        expect(off).toHaveBeenCalledWith("style.load", expect.any(Function))
        expect(listener).toBeNull()

        // Re-sync and fire style.load
        syncMapLanguage(map, "en")
        expect(listener).not.toBeNull()
        listener!()
        expect(setGlobalStateProperty).toHaveBeenCalledWith("lang", "en")
    })

    it("supports reuseMaps where mapRef.current is null on load but e.target is live", () => {
        const setGlobalStateProperty = vi.fn()
        const reusedMap: MapLanguageTarget = {
            getStyle: () => ({ version: 8, sources: {}, layers: [] }),
            setGlobalStateProperty,
        }

        const mapRef = { current: null as { getMap: () => MapLanguageTarget } | null }
        const target = reusedMap ?? mapRef.current?.getMap()
        syncMapLanguage(target, "en")

        expect(setGlobalStateProperty).toHaveBeenCalledWith("lang", "en")
    })

    it("useMapLanguageSync does not bail early when mapLoaded is false", () => {
        const setGlobalStateProperty = vi.fn()
        const fakeMap: MapLanguageTarget = {
            getStyle: () => ({ version: 8, sources: {}, layers: [] }),
            setGlobalStateProperty,
        }
        const mapRef = {
            current: { getMap: () => fakeMap },
        } as unknown as React.RefObject<import("react-map-gl/maplibre").MapRef | null>

        const { rerender } = renderHook(
            ({ lang, loaded }) => useMapLanguageSync(mapRef, lang, loaded),
            { initialProps: { lang: "en" as "en" | "zh", loaded: false } }
        )

        expect(setGlobalStateProperty).toHaveBeenCalledWith("lang", "en")

        rerender({ lang: "zh", loaded: false })
        expect(setGlobalStateProperty).toHaveBeenCalledWith("lang", "zh")
    })

    it("syncMapLanguage short-circuits in O(1) without getStyle/repaint when globalState.lang already matches", () => {
        const getStyle = vi.fn(() => ({ version: 8 as const, sources: {}, layers: [] }))
        const setGlobalStateProperty = vi.fn()
        const map: MapLanguageTarget = {
            getGlobalState: () => ({ lang: "en" }),
            getStyle,
            setGlobalStateProperty,
        }

        syncMapLanguage(map, "en")
        expect(getStyle).not.toHaveBeenCalled()
        expect(setGlobalStateProperty).not.toHaveBeenCalled()

        syncMapLanguage(map, "zh")
        expect(getStyle).toHaveBeenCalledTimes(1)
        expect(setGlobalStateProperty).toHaveBeenCalledWith("lang", "zh")
    })

    it("bindMapRef wakes useMapLanguageSync on async Map attach even if onLoad never fires (reuseMaps race)", async () => {
        const setGlobalStateProperty = vi.fn()
        const reusedMap: MapLanguageTarget = {
            getGlobalState: () => ({ lang: "zh" }),
            getStyle: () => ({ version: 8, sources: {}, layers: [] }),
            setGlobalStateProperty,
        }
        const mapRef = {
            current: null as import("react-map-gl/maplibre").MapRef | null,
        } as React.RefObject<import("react-map-gl/maplibre").MapRef | null>

        const { result } = renderHook(
            ({ lang, loaded }) => useMapLanguageSync(mapRef, lang, loaded),
            { initialProps: { lang: "en" as "en" | "zh", loaded: false } }
        )

        // Before async import('maplibre-gl') completes, mapRef.current is null
        expect(setGlobalStateProperty).not.toHaveBeenCalled()

        // Simulate <Map> useImperativeHandle attaching ref WITHOUT firing onLoad (isStyleLoaded() === false)
        const fakeRef = { getMap: () => reusedMap } as unknown as import("react-map-gl/maplibre").MapRef
        act(() => {
            result.current(fakeRef)
        })

        await waitFor(() => expect(setGlobalStateProperty).toHaveBeenCalledWith("lang", "en"))
    })
})

describe("extractLocalizedFeatureName & formatLocalizedRouteMetric", () => {
    it("extracts localized names accurately for EN and ZH with fallback", () => {
        const props = { name: "東京タワー", "name:zh-Hant": "東京鐵塔", "name:en": "Tokyo Tower" }
        expect(extractLocalizedFeatureName(props, "en", "Location")).toBe("Tokyo Tower")
        expect(extractLocalizedFeatureName(props, "zh", "地點")).toBe("東京鐵塔")
        expect(extractLocalizedFeatureName({ name: "渋谷", "name:ja-Latn": "Shibuya" }, "en", "Location")).toBe("Shibuya")
        expect(extractLocalizedFeatureName({}, "en", "Location")).toBe("Location")
    })

    it("formats cached route distance/duration metrics into EN units while keeping ZH lossless", () => {
        expect(formatLocalizedRouteMetric("5.2 km (直線估計)", "en")).toBe("5.2 km (est.)")
        expect(formatLocalizedRouteMetric("15 分鐘 (估計)", "en")).toBe("15 min (est.)")
        expect(formatLocalizedRouteMetric("15 分鐘", "en")).toBe("15 min")
        expect(formatLocalizedRouteMetric("1h 20m", "en")).toBe("1h 20m")
        expect(formatLocalizedRouteMetric("5.2 km", "en")).toBe("5.2 km")
        expect(formatLocalizedRouteMetric("5.2 km (直線估計)", "zh")).toBe("5.2 km (直線估計)")
    })
})

describe("useLocalGeocode bilingual L1 display without index rebuild", () => {
    const originalFetch = globalThis.fetch

    beforeEach(() => {
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            if (url === "/data/landmarks.json") {
                return new Response(
                    JSON.stringify({
                        東京鐵塔: {
                            aliases: ["tokyo tower", "東京タワー"],
                            search: "Tokyo Tower",
                            display: "東京鐵塔",
                            country: "JP",
                            lat: 35.6586,
                            lng: 139.7454,
                        },
                    }),
                    { status: 200 }
                )
            }
            if (url === "/data/brands.json") {
                return new Response(
                    JSON.stringify({
                        cafes: {
                            Starbucks: {
                                aliases: ["星巴克", "スターバックス"],
                                search_term: "スターバックス コーヒー",
                                category: "food",
                            },
                            一蘭: {
                                aliases: ["ichiran", "一蘭拉麵"],
                                search_term: "一蘭 ラーメン",
                                category: "food",
                            },
                        },
                    }),
                    { status: 200 }
                )
            }
            if (url === "/data/regions-jp-kr.json") {
                return new Response(
                    JSON.stringify({
                        JP: {
                            東京都: [["新宿區", "新宿区", "Shinjuku", 35.6938, 139.7034, ["shinjuku"]]],
                        },
                    }),
                    { status: 200 }
                )
            }
            return new Response(null, { status: 404 })
        }) as unknown as typeof fetch
    })

    afterEach(() => {
        globalThis.fetch = originalFetch
    })

    it("AC-8 (L1): returns English display and parent in EN mode and Chinese in ZH mode", async () => {
        const { result, rerender } = renderHook(
            ({ lang }: { lang: "zh" | "en" }) => useLocalGeocode(lang),
            { initialProps: { lang: "zh" as "zh" | "en" } }
        )

        await waitFor(() => expect(result.current.isLoaded).toBe(true))

        const zhLandmark = result.current.search("Tokyo Tower")
        expect(zhLandmark[0]?.display).toBe("東京鐵塔")

        const zhRegion = result.current.search("Shinjuku")
        expect(zhRegion[0]?.display).toBe("新宿區")
        expect(zhRegion[0]?.parent).toBe("東京都")

        // Switch to EN: O(1) display switch without refetching
        rerender({ lang: "en" })

        const enLandmark = result.current.search("Tokyo Tower")
        expect(enLandmark[0]?.display).toBe("Tokyo Tower")

        const enRegion = result.current.search("Shinjuku")
        expect(enRegion[0]?.display).toBe("Shinjuku")
        expect(enRegion[0]?.parent).toBe("Tokyo")

        const enBrand = result.current.search("Starbucks")
        expect(enBrand[0]?.display).toBe("Starbucks")

        const enNonAsciiBrand = result.current.search("ichiran")
        expect(enNonAsciiBrand[0]?.display).toBe("Ichiran")
    })
})
