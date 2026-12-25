"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Map, {
  AttributionControl,
  Layer,
  Marker,
  Source,
  type MapRef,
  type MapStyleDataEvent,
} from "react-map-gl/maplibre"
import "maplibre-gl/dist/maplibre-gl.css"
import { configureMapLibreWorker } from "@/lib/maplibre-worker"
import { MAP_STYLES } from "@/lib/constants"
import {
  localizeOpenFreeMapStyle,
  syncMapLanguage,
  useMapLanguageSync,
} from "@/lib/map-localization"
import {
  pickPartnerText,
  type PartnerConfig,
  type PartnerLanguage,
  type PartnerTransitAnchor,
  type RouteGeoJsonPayload,
} from "@/lib/partners/types"
import { partnerTranslations } from "@/lib/i18n/partner"
import { Crosshair, MapPin } from "lucide-react"

configureMapLibreWorker()

const PAPER_VECTOR_MAP_STYLE =
  MAP_STYLES.VECTOR || "https://tiles.openfreemap.org/styles/liberty"

export interface PartnerMapFocusTarget {
  lat: number
  lng: number
  zoom?: number
  bounds?: [[number, number], [number, number]]
  seq: number
}

interface WebGLErrorBoundaryProps {
  children: React.ReactNode
  partner: PartnerConfig
  language: PartnerLanguage
}

function getLocalizedAddress(partner: PartnerConfig, language: PartnerLanguage): string {
  return pickPartnerText(language, {
    zh: partner.addressZh,
    en: partner.addressEn,
    ja: partner.addressJa,
    ko: partner.addressKo,
  })
}

function getLocalizedVenueName(partner: PartnerConfig, language: PartnerLanguage): string {
  return pickPartnerText(language, {
    zh: partner.nameZh,
    en: partner.nameEn,
    ja: partner.nameJa,
    ko: partner.nameKo,
  })
}

function collapseCompactAttribution(
  map: { getContainer?: () => HTMLElement | null } | null | undefined
): void {
  if (!map || typeof map.getContainer !== "function") return
  try {
    const container = map.getContainer()
    const attrib = container ? container.querySelector(".maplibregl-ctrl-attrib") : null
    if (attrib) {
      attrib.classList.remove("maplibregl-compact-show")
      attrib.removeAttribute("open")
    }
  } catch {
    // Ignore DOM attribution collapse errors in mocked environments
  }
}

function getLocalizedAnchorName(
  anchor: PartnerTransitAnchor,
  language: PartnerLanguage
): string {
  return pickPartnerText(language, {
    zh: anchor.nameZh,
    en: anchor.nameEn,
    ja: anchor.nameJa,
    ko: anchor.nameKo,
  })
}

class WebGLErrorBoundary extends React.Component<
  WebGLErrorBoundaryProps,
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error) {
    console.warn("[PartnerSpatialMap] WebGL fallback triggered:", error)
  }

  render() {
    if (this.state.hasError) {
      const t = partnerTranslations[this.props.language]
      const { partner, language } = this.props
      return (
        <div className="w-full h-full min-h-[300px] rounded-xs bg-[#EFECE2] border border-[#1C1B18]/15 p-5 flex flex-col justify-between text-[#1C1B18]">
          <div className="space-y-2">
            <div className="text-xs font-medium tracking-wide text-[#0B3026]">
              {t.pt_map_fallback_title}
            </div>
            <p className="text-xs text-[#625E56] leading-relaxed">
              {t.pt_map_fallback_desc}
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-[#1C1B18]/14 flex items-center gap-2 text-xs text-[#1C1B18]">
            <MapPin className="w-3.5 h-3.5 text-[#B4532A] shrink-0" />
            <span>{getLocalizedAddress(partner, language)}</span>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

interface PartnerSpatialMapProps {
  partner: PartnerConfig
  language: PartnerLanguage
  initialRouteGeoJson?: RouteGeoJsonPayload | null
  focusedTarget?: PartnerMapFocusTarget | null
  activeStepNumber?: number | null
  onSelectStep?: (stepNumber: number) => void
  onInteract?: (target?: string) => void
}

export function PartnerSpatialMap({
  partner,
  language,
  initialRouteGeoJson,
  focusedTarget,
  activeStepNumber,
  onSelectStep,
  onInteract,
}: PartnerSpatialMapProps) {
  const mapRef = useRef<MapRef | null>(null)
  const langRef = useRef<PartnerLanguage>(language)
  const [mapLoaded, setMapLoaded] = useState(false)
  const [webglFailed, setWebglFailed] = useState(false)
  const [clientRoute, setClientRoute] = useState<GeoJSON.Feature | null>(null)
  const [isAlleyZoom, setIsAlleyZoom] = useState(false)

  useEffect(() => {
    langRef.current = language
  }, [language])

  const bindMapRef = useMapLanguageSync(mapRef, language, mapLoaded)
  const t = partnerTranslations[language]

  const overviewBounds = useMemo(() => {
    const pts = [
      { lat: partner.coordinates.lat, lng: partner.coordinates.lng },
      { lat: partner.routeOrigin.lat, lng: partner.routeOrigin.lng },
      ...partner.transitAnchors.map((a) => ({ lat: a.lat, lng: a.lng })),
    ]
    let minLng = pts[0].lng
    let maxLng = pts[0].lng
    let minLat = pts[0].lat
    let maxLat = pts[0].lat
    for (const p of pts) {
      if (p.lng < minLng) minLng = p.lng
      if (p.lng > maxLng) maxLng = p.lng
      if (p.lat < minLat) minLat = p.lat
      if (p.lat > maxLat) maxLat = p.lat
    }
    return {
      sw: [minLng, minLat] as [number, number],
      ne: [maxLng, maxLat] as [number, number],
      centerLng: (minLng + maxLng) / 2,
      centerLat: (minLat + maxLat) / 2,
    }
  }, [partner.coordinates, partner.routeOrigin, partner.transitAnchors])

  const routeFeature = useMemo<GeoJSON.Feature | null>(() => {
    if (initialRouteGeoJson?.route) {
      return initialRouteGeoJson.route
    }
    return clientRoute
  }, [initialRouteGeoJson, clientRoute])

  useEffect(() => {
    if (initialRouteGeoJson?.route) {
      return
    }
    const controller = new AbortController()
    let active = true

    const fetchFallbackRoute = async () => {
      const fetchImpl =
        typeof globalThis !== "undefined" && typeof globalThis.fetch === "function"
          ? globalThis.fetch
          : undefined
      if (!fetchImpl) return

      const res = await fetchImpl("/api/route", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stops: [
            {
              lat: partner.routeOrigin.lat,
              lng: partner.routeOrigin.lng,
              name: partner.routeOrigin.nameZh,
            },
            {
              lat: partner.coordinates.lat,
              lng: partner.coordinates.lng,
              name: partner.nameZh,
            },
          ],
          mode: "walk",
          optimize: false,
        }),
        signal: controller.signal,
      }).catch(() => null)

      if (!active || !res || !res.ok) return
      const payload = (await res.json().catch(() => null)) as RouteGeoJsonPayload | null
      if (!active || !payload?.route) return
      setClientRoute(payload.route)
    }

    void fetchFallbackRoute()

    return () => {
      active = false
      controller.abort()
    }
  }, [initialRouteGeoJson, partner])

  const fitAnchorAndVenue = useCallback(
    (anchorLat: number, anchorLng: number) => {
      const map = mapRef.current
      if (!map) return
      const sw: [number, number] = [
        Math.min(anchorLng, partner.coordinates.lng),
        Math.min(anchorLat, partner.coordinates.lat),
      ]
      const ne: [number, number] = [
        Math.max(anchorLng, partner.coordinates.lng),
        Math.max(anchorLat, partner.coordinates.lat),
      ]
      try {
        map.fitBounds([sw, ne], {
          padding: { top: 64, bottom: 48, left: 72, right: 72 },
          maxZoom: 15.8,
          bearing: 0,
          pitch: 0,
          duration: 750,
        })
      } catch {
        // Ignore camera call errors in mocked/headless environments
      }
    },
    [partner.coordinates.lat, partner.coordinates.lng]
  )

  useEffect(() => {
    const map = mapRef.current
    if (!focusedTarget || !map) return
    if (focusedTarget.bounds) {
      try {
        map.fitBounds(focusedTarget.bounds, {
          padding: { top: 64, bottom: 48, left: 72, right: 72 },
          maxZoom: 15.8,
          bearing: 0,
          pitch: 0,
          duration: 750,
        })
      } catch {
        // Ignore camera call errors before map initialization
      }
      return
    }
    const zoom = focusedTarget.zoom ?? 17.4
    try {
      map.flyTo({
        center: [focusedTarget.lng, focusedTarget.lat],
        zoom,
        duration: 750,
      })
    } catch {
      // Ignore camera call errors before map initialization
    }
  }, [focusedTarget])

  const handleMapLoad = useCallback(() => {
    setMapLoaded(true)
    const map = mapRef.current?.getMap?.()
    if (map) {
      syncMapLanguage(map, langRef.current)
      collapseCompactAttribution(map)
      try {
        map.fitBounds([overviewBounds.sw, overviewBounds.ne], {
          padding: { top: 56, bottom: 44, left: 68, right: 68 },
          maxZoom: 14.8,
          bearing: 0,
          pitch: 0,
          duration: 0,
        })
      } catch {
        // Ignore fitBounds error in mocked/headless environments
      }
    }
  }, [overviewBounds])

  const handleStyleData = useCallback((e?: MapStyleDataEvent) => {
    const map = e?.target ?? mapRef.current?.getMap?.()
    if (map) {
      syncMapLanguage(map, langRef.current)
    }
  }, [])

  const handleResetView = useCallback(() => {
    onInteract?.("reset_venue")
    const map = mapRef.current
    if (!map) return
    try {
      map.flyTo({
        center: [partner.coordinates.lng, partner.coordinates.lat],
        zoom: 16.8,
        bearing: 0,
        pitch: 0,
        duration: 700,
      })
      setIsAlleyZoom(true)
    } catch {
      // Ignore camera call errors
    }
  }, [onInteract, partner.coordinates.lat, partner.coordinates.lng])

  const initialGlobalState = useMemo(() => ({ lang: "zh" }), [])
  const venueName = getLocalizedVenueName(partner, language)

  return (
    <div className="relative w-full h-[300px] sm:h-[360px] rounded-xs overflow-hidden border border-[#1C1B18]/15 bg-[#EFECE2] transform-gpu will-change-transform [&_.maplibregl-ctrl-attrib]:!bg-[#F6F5EE]/95 [&_.maplibregl-ctrl-attrib]:!text-[#625E56] [&_.maplibregl-ctrl-attrib]:!text-[10px] [&_.maplibregl-ctrl-attrib]:!leading-tight [&_.maplibregl-ctrl-attrib]:!border [&_.maplibregl-ctrl-attrib]:!border-[#1C1B18]/15 [&_.maplibregl-ctrl-attrib]:!rounded-none [&_.maplibregl-ctrl-attrib_a]:!text-[#625E56] [&_.maplibregl-ctrl-attrib_a:hover]:!text-[#0B3026]">
      <WebGLErrorBoundary partner={partner} language={language}>
        {webglFailed ? (
          <div className="w-full h-full p-5 flex flex-col justify-between bg-[#EFECE2] text-[#1C1B18]">
            <div className="space-y-2">
              <div className="text-xs font-medium tracking-wide text-[#0B3026]">
                {t.pt_map_fallback_title}
              </div>
              <p className="text-xs text-[#625E56] leading-relaxed">
                {t.pt_map_fallback_desc}
              </p>
            </div>
            <div className="text-xs text-[#1C1B18] border-t border-[#1C1B18]/14 pt-3">
              {getLocalizedAddress(partner, language)}
            </div>
          </div>
        ) : (
          <Map
            ref={bindMapRef}
            initialViewState={{
              longitude: overviewBounds.centerLng,
              latitude: overviewBounds.centerLat,
              zoom: 14.3,
            }}
            style={{ width: "100%", height: "100%" }}
            mapStyle={PAPER_VECTOR_MAP_STYLE}
            transformStyle={localizeOpenFreeMapStyle}
            globalState={initialGlobalState}
            onLoad={handleMapLoad}
            onStyleData={handleStyleData}
            onDragStart={() => onInteract?.("drag")}
            onZoomStart={() => onInteract?.("zoom")}
            onZoomEnd={(e) => {
              const nextZoom = e?.viewState?.zoom ?? 0
              setIsAlleyZoom(nextZoom >= 16.5)
            }}
            onMoveEnd={(e) => {
              const nextZoom = e?.viewState?.zoom ?? 0
              setIsAlleyZoom(nextZoom >= 16.5)
            }}
            onError={() => setWebglFailed(true)}
            attributionControl={false}
            minZoom={11}
            maxZoom={19.5}
          >
            <AttributionControl position="bottom-right" compact={true} />

            {routeFeature && (
              <Source id="partner-walk-route" type="geojson" data={routeFeature}>
                <Layer
                  id="partner-walk-line"
                  type="line"
                  paint={{
                    "line-color": "#0B3026",
                    "line-width": 3,
                    "line-opacity": 0.88,
                    "line-dasharray": [2, 1.5],
                  }}
                />
              </Source>
            )}

            {/* Transit Anchors — clicking fits both anchor & venue in frame */}
            {partner.transitAnchors.map((anchor) => (
              <Marker
                key={anchor.id}
                longitude={anchor.lng}
                latitude={anchor.lat}
                anchor="bottom"
                onClick={(e) => {
                  e.originalEvent.stopPropagation()
                  onInteract?.(anchor.id)
                  fitAnchorAndVenue(anchor.lat, anchor.lng)
                }}
              >
                <button
                  type="button"
                  className="px-2 py-0.5 rounded-xs bg-[#F6F5EE] hover:bg-[#EFECE2] border border-[#1C1B18]/30 text-[#1C1B18] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
                >
                  {getLocalizedAnchorName(anchor, language)}
                </button>
              </Marker>
            ))}

            {/* 3-Step Alley Corners (revealed at alley zoom) */}
            {isAlleyZoom &&
              partner.alleySteps.map((step) => {
                const isSelected = activeStepNumber === step.stepNumber
                const overlapsVenuePin =
                  Math.abs(step.lat - partner.coordinates.lat) < 0.00005 &&
                  Math.abs(step.lng - partner.coordinates.lng) < 0.00005
                const stepTitle = pickPartnerText(language, {
                  zh: step.titleZh,
                  en: step.titleEn,
                  ja: step.titleJa,
                  ko: step.titleKo,
                })
                return (
                  <Marker
                    key={`step-${step.stepNumber}`}
                    longitude={step.lng}
                    latitude={step.lat}
                    anchor="center"
                    offset={overlapsVenuePin ? [24, -10] : [0, 0]}
                    onClick={(e) => {
                      e.originalEvent.stopPropagation()
                      onSelectStep?.(step.stepNumber)
                    }}
                  >
                    <button
                      type="button"
                      aria-label={stepTitle}
                      className={`w-5 h-5 rounded-xs text-[10px] font-medium tabular-nums flex items-center justify-center border cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-[#0B3026] text-[#F6F5EE] border-[#F6F5EE]"
                          : "bg-[#F6F5EE] text-[#1C1B18] border-[#1C1B18]/40 hover:bg-[#EFECE2]"
                      }`}
                    >
                      {step.stepNumber}
                    </button>
                  </Marker>
                )
              })}

            {/* Venue Primary Pin (Terracotta accent #1 of 2, calm static dot) */}
            <Marker
              longitude={partner.coordinates.lng}
              latitude={partner.coordinates.lat}
              anchor="bottom"
              onClick={(e) => {
                e.originalEvent.stopPropagation()
                handleResetView()
              }}
            >
              <div className="flex flex-col items-center cursor-pointer">
                <div className="mb-1 px-2 py-0.5 rounded-xs bg-[#0B3026] text-[#F6F5EE] text-[11px] font-medium border border-[#F6F5EE] whitespace-nowrap">
                  {venueName}
                </div>
                <span
                  className="block w-3.5 h-3.5 rounded-full bg-[#B4532A] border-2 border-[#F6F5EE]"
                  aria-hidden="true"
                />
              </div>
            </Marker>
          </Map>
        )}
      </WebGLErrorBoundary>

      {!webglFailed && (
        <button
          type="button"
          onClick={handleResetView}
          className="absolute top-2.5 right-2.5 z-10 min-h-9 px-2.5 py-1 rounded-xs bg-[#F6F5EE] hover:bg-[#EFECE2] border border-[#1C1B18]/25 text-[#1C1B18] text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
          aria-label={t.pt_map_center}
        >
          <Crosshair className="w-3.5 h-3.5 text-[#0B3026]" />
          <span>{t.pt_map_center}</span>
        </button>
      )}
    </div>
  )
}
