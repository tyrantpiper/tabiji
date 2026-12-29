"use client"

import React, { useState, useRef, useEffect, useMemo, useCallback } from "react"
import Map, { MapRef, Marker, Source, Layer, NavigationControl, AttributionControl } from "react-map-gl/maplibre"
import type { MapLayerMouseEvent, MapLayerTouchEvent, MapEvent, MapStyleDataEvent } from "react-map-gl/maplibre"
import { Satellite, Map as MapIcon, Route, ArrowRight, Plane, Footprints, Car, Bus, Eye, Calendar, Bookmark } from "lucide-react"
import "maplibre-gl/dist/maplibre-gl.css"
import { configureMapLibreWorker } from "@/lib/maplibre-worker"

configureMapLibreWorker()

import { Trip, Activity } from "@/lib/itinerary-types"
import { MAP_STYLES, MAPILLARY } from "@/lib/constants"
import {
    syncMapLanguage,
    useMapLanguageSync,
    isLocalizableNameLayer,
    extractLocalizedFeatureName,
} from "@/lib/map-localization"
import {
    enhanceItineraryMapStyle,
    attachMissingStyleImageResolver,
    syncDynamicTerrainByPitch,
    syncHillshadeVisibility,
    getSatelliteAnchorLayerId,
} from "@/lib/map-visual-enhancement"
import { resolveTripTotalDays } from "@/lib/trip-days"
import { useLanguage } from "@/lib/LanguageContext"
import POIDetailDrawer, { POIBasicData } from "@/components/POIDetailDrawer"
import {
    buildMultiDayFeatureCollection,
    computeSafeMultiDayBounds,
    getDayColor
} from "@/lib/geo-multi-day"
import { useFlyoverController } from "@/hooks/useFlyoverController"
import { TourHudCapsule } from "@/components/TourHudCapsule"
import MapillaryViewer from "@/components/MapillaryViewer"
import { isMapillaryAvailable } from "@/lib/mapillary"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { MapControlCapsule } from "@/components/MapControlCapsule"
import { API } from "@/lib/api"
import { usePoiPool } from "@/lib/hooks/usePoiPool"
import { POIItem } from "@/lib/poi-types"

interface MultiDayMasterMapProps {
    trip?: Trip
    selectedDay?: number
    onSelectDay?: (day: number) => void
    onScrollToDay?: (day: number) => void
    onAddPOI?: (poi: POIBasicData, time: string, notes?: string, targetDay?: number) => void
    pinnedPois?: POIItem[]
}

/**
 * 🛡️ 跨海／跨區守衛（比照 day-map.tsx）：
 * 單日停靠點緯度或經度跨距 > 5°（例如台北⇄東京搭機日）直接略過陸路路網 API，
 * 避免白跑 OSRM 400 -> Valhalla 400 浪費 2.5–3 秒。
 */
export function isCrossRegionDayStops(stops: Array<{ lat: number; lng: number }>): boolean {
    if (stops.length < 2) return false
    let minLat = Infinity
    let maxLat = -Infinity
    let minLng = Infinity
    let maxLng = -Infinity
    for (const s of stops) {
        if (s.lat < minLat) minLat = s.lat
        if (s.lat > maxLat) maxLat = s.lat
        if (s.lng < minLng) minLng = s.lng
        if (s.lng > maxLng) maxLng = s.lng
    }
    return (maxLat - minLat) > 5 || (maxLng - minLng) > 5
}

/**
 * 🚀 將目前選中天數置頂於路網排程佇列（其餘維持原順序）
 */
export function prioritizeDayRouteSpecs<T extends { dayNum: number }>(
    specs: T[],
    priorityDay: number
): T[] {
    if (!priorityDay || priorityDay <= 0 || specs.length <= 1) return specs
    const idx = specs.findIndex((s) => s.dayNum === priorityDay)
    if (idx <= 0) return specs
    return [specs[idx], ...specs.slice(0, idx), ...specs.slice(idx + 1)]
}

function MultiDayMasterMapComponent({ trip, selectedDay, onSelectDay, onScrollToDay, onAddPOI, pinnedPois }: MultiDayMasterMapProps) {
    const { lang } = useLanguage()
    const zh = lang === 'zh'
    const langRef = useRef(lang)
    useEffect(() => {
        langRef.current = lang
    }, [lang])
    const [mapLoaded, setMapLoaded] = useState(false)
    const initialGlobalState = useMemo(() => ({ lang }), [lang])

    const [localUserId, setLocalUserId] = useState<string | null>(null)
    useEffect(() => {
        if (typeof window !== "undefined") {
            setLocalUserId(localStorage.getItem("user_uuid"))
        }
    }, [])
    const { poiList } = usePoiPool(localUserId)
    const activePinnedPois = useMemo(() => {
        const list = pinnedPois || poiList || []
        return list.filter(p => Boolean(p.is_pinned) && typeof p.lat === 'number' && typeof p.lng === 'number' && !isNaN(p.lat) && !isNaN(p.lng))
    }, [pinnedPois, poiList])

    const [activeDay, setActiveDay] = useState<number>(0) // 0 = ALL (全天高亮)
    const [mapMode, setMapMode] = useState<'standard' | 'satellite'>('standard')
    const mapModeRef = useRef(mapMode)
    useEffect(() => {
        mapModeRef.current = mapMode
    }, [mapMode])

    // POI 抽屜狀態
    const [selectedPOI, setSelectedPOI] = useState<POIBasicData | null>(null)
    const [poiDrawerOpen, setPoiDrawerOpen] = useState<boolean>(false)
    // 🆕 搜尋與長按結果標記（紅色跳動大頭針）
    const [searchResultMarker, setSearchResultMarker] = useState<{ lat: number; lng: number; name: string } | null>(null)

    // 🆕 多日天數選擇彈窗狀態 (在 ALL 模式下加入行程時彈出)
    const [isDayPickerOpen, setIsDayPickerOpen] = useState<boolean>(false)
    const [pendingPoiData, setPendingPoiData] = useState<{ poi: POIBasicData; time: string; notes?: string } | null>(null)
    const [isAddingActivity, setIsAddingActivity] = useState<boolean>(false)

    // 🗺️ 地圖拖曳中狀態 (用於驅動 MapControlCapsule 呼吸降敏)
    const [isMapMoving, setIsMapMoving] = useState<boolean>(false)

    // 🆕 跨設備長按防手震手勢引用 (500ms / 5px 門檻)
    const longPressTimerRef = useRef<NodeJS.Timeout | null>(null)
    const touchStartPosRef = useRef<{ x: number; y: number } | null>(null)
    const isMoveDetectedRef = useRef<boolean>(false)

    // 兩階段道路 Polyline 快取 (DayNum ➔ Coordinates)
    const [roadRoutesByDay, setRoadRoutesByDay] = useState<Record<number, [number, number][]>>({})
    // 交通模式狀態 (預設 'walk')
    const [mode, setMode] = useState<'walk' | 'drive' | 'transit'>('walk')
    // 模式二級快取引用 (以座標簽章為鍵，杜絕跨模式軌跡混雜與重複請求，並拒絕寫入 straight-line)
    const modeCacheRef = useRef<Record<string, Record<string, [number, number][]>>>({
        walk: {},
        drive: {},
        transit: {}
    })

    // GPS 定位狀態
    const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null)
    const [isLocating, setIsLocating] = useState<boolean>(false)

    // 🌐 3D 地球儀切換狀態
    const [isGlobe, setIsGlobe] = useState<boolean>(false)
    const toggleGlobeProjection = useCallback((e: React.MouseEvent) => {
        e.stopPropagation()
        const rawMap = mapRef.current?.getMap() as unknown as {
            getProjection?: () => { type: string } | undefined
            setProjection?: (spec: { type: string }) => void
        } | undefined
        const current = rawMap?.getProjection?.()?.type
        if (current === 'globe') {
            rawMap?.setProjection?.({ type: 'mercator' })
            setIsGlobe(false)
        } else {
            rawMap?.setProjection?.({ type: 'globe' })
            setIsGlobe(true)
        }
    }, [])

    // 街景覆蓋圖層開關
    const [showMapillaryCoverage, setShowMapillaryCoverage] = useState<boolean>(false)

    const mapRef = useRef<MapRef>(null)
    const bindMapRef = useMapLanguageSync(mapRef, lang, mapLoaded)

    // 🛰️ 同步衛星底圖與山脈陰影可見性（避開 isStyleLoaded() 載磚誤判 FP-173）
    useEffect(() => {
        if (!mapLoaded) return
        const map = mapRef.current?.getMap?.()
        if (!map || !map.getStyle?.()) return
        const isSatellite = mapMode === 'satellite'
        if (map.getLayer?.('satellite-layer')) {
            try {
                map.setLayoutProperty('satellite-layer', 'visibility', isSatellite ? 'visible' : 'none')
            } catch {
                // 樣式重載中略過
            }
        }
        syncHillshadeVisibility(map, isSatellite)
    }, [mapMode, mapLoaded])

    // 🏔️ 動態 3D 地形傾斜聯動（含 3D 巡航導覽 CRUISE_PITCH=60° 與手動傾斜）
    const handlePitchCheck = useCallback(() => {
        syncDynamicTerrainByPitch(mapRef.current?.getMap?.())
    }, [])

    // 🌐 2026 神經地圖雙向聯動監聽器 (接收 ChatWidget / POIPreviewCard 運鏡信號)
    useEffect(() => {
        if (typeof window === "undefined") return

        const handleFlyToEvent = (e: Event) => {
            const customEv = e as CustomEvent<{ lng: number; lat: number; zoom?: number; place_name?: string }>
            if (!customEv.detail) return
            const { lng, lat, zoom = 16, place_name = "" } = customEv.detail

            // 🛡️ WebGL 奇異矩陣與邊界守衛防禦
            if (
                typeof lng !== "number" || typeof lat !== "number" ||
                !Number.isFinite(lng) || !Number.isFinite(lat) ||
                (lng === 0 && lat === 0) ||
                lng < -180 || lng > 180 || lat < -85.051129 || lat > 85.051129
            ) {
                console.warn("[NeuralMap] Ignored invalid flyTo coordinates:", lng, lat)
                return
            }

            // 更新跳動大頭針標記
            setSearchResultMarker({
                lat,
                lng,
                name: place_name || (langRef.current === 'zh' ? "選定地點" : "Selected Location")
            })

            const map = mapRef.current?.getMap()
            if (map) {
                mapRef.current?.flyTo({
                    center: [lng, lat],
                    zoom,
                    duration: 1800,
                    essential: true
                })
            }
        }

        window.addEventListener("tabidachi:map-flyto", handleFlyToEvent)
        return () => {
            window.removeEventListener("tabidachi:map-flyto", handleFlyToEvent)
        }
    }, [])

    // 🆕 處理底圖 POI 點擊 (MapLibre queryRenderedFeatures 查詢)
    const handleMapClick = useCallback((e: MapLayerMouseEvent) => {
        const map = mapRef.current?.getMap()
        if (!map) return

        // 查詢點擊位置 (使用 5px 緩衝區增加命中率)
        const bbox: [[number, number], [number, number]] = [
            [e.point.x - 5, e.point.y - 5],
            [e.point.x + 5, e.point.y + 5]
        ]

        // ① 優先查詢 Mapillary 影像點 (circle 圖層，僅在覆蓋層可見時)
        if (showMapillaryCoverage && map.getLayer('mapillary-images')) {
            const mlyFeatures = map.queryRenderedFeatures(bbox, {
                layers: ['mapillary-images']
            })
            if (mlyFeatures.length > 0) {
                const feat = mlyFeatures[0]
                const rawId = feat.properties?.id ?? feat.id
                const imageId = rawId ? String(rawId) : ''
                if (imageId) {
                    setMapillaryTarget({ lat: e.lngLat.lat, lng: e.lngLat.lng })
                    setMapillaryViewerOpen(true)
                    return // 攔截，不繼續查 POI
                }
            }
        }

        // ② 原有 POI symbol 查詢（採單一真相過濾名稱層，自動排除公路編號盾牌）
        const features = map.queryRenderedFeatures(bbox, {
            layers: map.getStyle()?.layers
                ?.filter(isLocalizableNameLayer)
                .map(l => l.id) || []
        })

        if (features && features.length > 0) {
            const feature = features[0]
            const props = (feature.properties || {}) as Record<string, unknown>
            const coords = feature.geometry.type === 'Point'
                ? (feature.geometry as GeoJSON.Point).coordinates
                : [e.lngLat.lng, e.lngLat.lat]

            const poiData: POIBasicData = {
                name: extractLocalizedFeatureName(props, lang, zh ? "地圖上的點" : "Map Point"),
                type: String(props.class || props.subclass || props.type || 'place'),
                lat: coords[1],
                lng: coords[0],
                address: (props.address || props.addr_street || props['addr:full']) as string | undefined,
                phone: (props.phone || props['contact:phone']) as string | undefined,
                website: (props.website || props['contact:website']) as string | undefined,
                opening_hours: props.opening_hours as string | undefined
            }

            setSearchResultMarker({ lat: poiData.lat, lng: poiData.lng, name: poiData.name })
            setSelectedPOI(poiData)
            setPoiDrawerOpen(true)
        }
    }, [showMapillaryCoverage, lang, zh])

    // 🆕 處理地圖長按 (任意取點)
    const handleMapLongPress = useCallback((e: MapLayerMouseEvent) => {
        const { lng, lat } = e.lngLat

        const poiData: POIBasicData = {
            name: zh ? "地圖上的點" : "Map Point",
            type: 'place',
            lat: lat,
            lng: lng,
        }

        // 設置跳動大頭針標記
        setSearchResultMarker({ lat, lng, name: poiData.name })
        setSelectedPOI(poiData)
        setPoiDrawerOpen(true)
    }, [zh])

    // 🆕 跨設備長按偵測 (手機/平板/電腦)
    const handlePointerStart = useCallback((e: MapLayerMouseEvent) => {
        // 僅限單指觸控或滑鼠左鍵
        const isTouchEvent = 'touches' in e.originalEvent
        if (isTouchEvent && (e.originalEvent as unknown as TouchEvent).touches?.length > 1) return

        const { x, y } = e.point
        touchStartPosRef.current = { x, y }
        isMoveDetectedRef.current = false

        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current)
            longPressTimerRef.current = null
        }

        // 右鍵/中鍵交由原生 onContextMenu 觸發，不重複啟動 500ms 計時器避免長按右鍵雙重觸發
        const mouseButton = !isTouchEvent ? (e.originalEvent as MouseEvent | undefined)?.button : undefined
        if (typeof mouseButton === "number" && mouseButton !== 0) return

        longPressTimerRef.current = setTimeout(() => {
            handleMapLongPress(e)
            longPressTimerRef.current = null
        }, 500)
    }, [handleMapLongPress])

    const handlePointerMove = useCallback((e: MapLayerMouseEvent) => {
        if (!touchStartPosRef.current) return

        const { x, y } = e.point
        const dist = Math.sqrt(
            Math.pow(x - touchStartPosRef.current.x, 2) +
            Math.pow(y - touchStartPosRef.current.y, 2)
        )

        // 若移動超過 5 像素，判定為平移並鎖定狀態，取消長按計時
        if (dist > 5) {
            isMoveDetectedRef.current = true
            if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current)
                longPressTimerRef.current = null
            }
        }
    }, [])

    const handlePointerEnd = useCallback(() => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current)
            longPressTimerRef.current = null
        }
        touchStartPosRef.current = null
    }, [])

    // MapLibre v6.11+ 原生觸控 contextmenu 支援：單指按下時重置平移鎖，不重複加 500ms timer；多指手勢立即上鎖防誤觸
    const handleTouchStart = useCallback((e: MapLayerTouchEvent) => {
        if ((e.originalEvent?.touches?.length ?? 1) <= 1) {
            isMoveDetectedRef.current = false
        } else {
            isMoveDetectedRef.current = true
            if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current)
                longPressTimerRef.current = null
            }
        }
    }, [])

    // 監聽地圖原生移動事件，一旦開始平移則鎖定狀態並取消計時
    const handleMapMoveStart = useCallback(() => {
        isMoveDetectedRef.current = true
        touchStartPosRef.current = null
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current)
            longPressTimerRef.current = null
        }
    }, [])

    const handleContextMenu = useCallback((e: MapLayerMouseEvent) => {
        e.originalEvent.preventDefault()
        if (!isMoveDetectedRef.current) {
            handleMapLongPress(e)
        }
    }, [handleMapLongPress])

    // 卸載時清理長按定時器
    useEffect(() => {
        return () => {
            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current)
        }
    }, [])

    // ✈️ 3D 航線巡航控制器
    const {
        isFlying,
        isTouring,
        isOrbiting,
        isPaused,
        currentTourIndex,
        currentTourPOI,
        triggerFlyover,
        startTour,
        skipToNext,
        togglePauseTour,
        cancelFlight
    } = useFlyoverController(mapRef)

    // 街景狀態
    const [mapillaryViewerOpen, setMapillaryViewerOpen] = useState(false)
    const [mapillaryTarget, setMapillaryTarget] = useState<{ lat: number; lng: number } | null>(null)

    // 切換交通模式 (帶相機鎖釋放與座標簽章二級快取極速載入)
    const handleModeChange = useCallback((newMode: 'walk' | 'drive' | 'transit') => {
        if (mode === newMode) return
        if (isTouring || isFlying) cancelFlight()
        setMode(newMode)
        const modeCache = modeCacheRef.current[newMode] || {}
        const hydrated: Record<number, [number, number][]> = {}
        if (trip?.days) {
            for (const dayPlan of trip.days) {
                const acts: Activity[] = dayPlan.activities || (dayPlan as { items?: Activity[] }).items || []
                const sig = acts
                    .filter((a: Activity) => a.category !== 'header' && !isNaN(Number(a.lat)) && !isNaN(Number(a.lng)) && Number(a.lat) !== 0 && Number(a.lng) !== 0)
                    .map((a: Activity) => `${Number(a.lng).toFixed(4)},${Number(a.lat).toFixed(4)}`)
                    .join(';')
                if (sig && modeCache[sig]) {
                    hydrated[dayPlan.day] = modeCache[sig]
                }
            }
        }
        setRoadRoutesByDay(hydrated)
    }, [mode, trip, isTouring, isFlying, cancelFlight])

    // GPS 定位到我 (帶相機鎖釋放、高精度防禦與平滑 flyTo)
    const handleLocateMe = useCallback(() => {
        if (typeof window === 'undefined' || !navigator?.geolocation) {
            toast.error(zh ? "您的瀏覽器不支援地理定位功能" : "Geolocation not supported")
            return
        }
        if (isTouring || isFlying) cancelFlight()
        setIsLocating(true)
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const { latitude, longitude } = position.coords
                if (Number.isFinite(latitude) && Number.isFinite(longitude) && latitude !== 0 && longitude !== 0) {
                    setUserLocation({ lat: latitude, lng: longitude })
                    mapRef.current?.flyTo({
                        center: [longitude, latitude],
                        zoom: 15,
                        duration: 1800,
                        essential: true
                    })
                    toast.success(zh ? "已定位至當前位置" : "Located to your position")
                }
                setIsLocating(false)
            },
            (error) => {
                setIsLocating(false)
                if (error.code === error.PERMISSION_DENIED) {
                    toast.error(zh ? "定位權限遭拒，請至瀏覽器設定允許" : "Location permission denied")
                } else {
                    toast.error(zh ? "無法取得定位，請稍後再試" : "Location acquisition failed")
                }
            },
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
        )
    }, [zh, isTouring, isFlying, cancelFlight])

    // 1. 構建全行程 GeoJSON
    const { featureCollection, validPoints } = useMemo(() => {
        return buildMultiDayFeatureCollection(trip, roadRoutesByDay)
    }, [trip, roadRoutesByDay])

    // 2. 計算安全外接邊界
    const bounds = useMemo(() => {
        return computeSafeMultiDayBounds(validPoints)
    }, [validPoints])

    // 3. 初始中心點
    const initialCenter = useMemo(() => {
        if (validPoints.length > 0) {
            return { longitude: validPoints[0].lng, latitude: validPoints[0].lat, zoom: 12 }
        }
        return { longitude: 121.5654, latitude: 25.0339, zoom: 11 }
    }, [validPoints])

    // 4. 天數標籤清單 (依單一真相總天數生成，確保空天亦可選取)
    const dayTabs = useMemo(() => {
        if (!trip) return [0]
        const total = resolveTripTotalDays(trip)
        return [0, ...Array.from({ length: total }, (_, i) => i + 1)]
    }, [trip])

    // 可選的天數清單 (排除 0 全體，保底至少 Day 1)
    const availableDayNumbers = useMemo(() => {
        const days = dayTabs.filter(d => d !== 0)
        return days.length > 0 ? days : [1]
    }, [dayTabs])

    // 4.5 穩定座標指紋（避免 SWR 背景重抓相同行程時觸發無謂路線請求風暴；跨海/跨區日自動略過路網 API）
    const dayRouteSpecs = useMemo(() => {
        if (!trip || !trip.days || trip.days.length === 0) return []
        return trip.days
            .map((dayPlan) => {
                const acts: Activity[] = dayPlan.activities || (dayPlan as { items?: Activity[] }).items || []
                const validDayStops = acts
                    .filter((a: Activity) => a.category !== 'header' && !isNaN(Number(a.lat)) && !isNaN(Number(a.lng)) && Number(a.lat) !== 0 && Number(a.lng) !== 0)
                    .map((a: Activity) => ({
                        lat: Number(a.lat),
                        lng: Number(a.lng),
                        name: a.place || a.place_name || undefined
                    }))
                const coordSignature = validDayStops
                    .map((s) => `${s.lng.toFixed(4)},${s.lat.toFixed(4)}`)
                    .join(';')
                return {
                    dayNum: dayPlan.day,
                    validDayStops,
                    coordSignature,
                }
            })
            .filter((spec) => spec.validDayStops.length >= 2 && !isCrossRegionDayStops(spec.validDayStops))
    }, [trip])

    const routeCoordsFingerprint = useMemo(
        () => dayRouteSpecs.map((spec) => `${spec.dayNum}:${spec.coordSignature}`).join('|'),
        [dayRouteSpecs]
    )
    const dayRouteSpecsRef = useRef(dayRouteSpecs)
    useEffect(() => {
        dayRouteSpecsRef.current = dayRouteSpecs
    }, [dayRouteSpecs])

    const priorityDayRef = useRef<number>(activeDay !== 0 ? activeDay : (selectedDay ?? 0))
    useEffect(() => {
        priorityDayRef.current = activeDay !== 0 ? activeDay : (selectedDay ?? 0)
    }, [activeDay, selectedDay])

    // 5. 兩階段漸進式路網請求 (快取優先 + 穩定指紋依賴 + 選中天數置頂優先 + 併發上限 2 防 OSRM 429 洪峰)
    useEffect(() => {
        const specs = dayRouteSpecsRef.current
        if (!routeCoordsFingerprint || specs.length === 0) {
            setRoadRoutesByDay((prev) => (Object.keys(prev).length === 0 ? prev : {}))
            return
        }

        let isMounted = true
        const globalController = new AbortController()
        if (!modeCacheRef.current[mode]) {
            modeCacheRef.current[mode] = {}
        }
        const modeCache = modeCacheRef.current[mode]

        const cachedHydration: Record<number, [number, number][]> = {}
        const rawPendingSpecs: typeof specs = []

        for (const spec of specs) {
            const cachedCoords = modeCache[spec.coordSignature]
            if (cachedCoords && cachedCoords.length >= 2) {
                cachedHydration[spec.dayNum] = cachedCoords
            } else {
                rawPendingSpecs.push(spec)
            }
        }

        // 以當前有效快取快照取代舊映射，防止跨區/刪改/切行程後殘留舊天數路網折線
        setRoadRoutesByDay(cachedHydration)

        const pendingSpecs = prioritizeDayRouteSpecs(rawPendingSpecs, priorityDayRef.current)

        if (pendingSpecs.length === 0) {
            return () => {
                isMounted = false
                globalController.abort()
            }
        }

        const fetchSingleDayRoute = async (spec: (typeof specs)[number]) => {
            if (!isMounted || globalController.signal.aborted) return

            const dayController = new AbortController()
            const timeoutId = setTimeout(() => dayController.abort(), 15000)
            const onGlobalAbort = () => dayController.abort()
            globalController.signal.addEventListener('abort', onGlobalAbort, { once: true })

            try {
                const res = await fetch(API.ROUTE, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        stops: spec.validDayStops,
                        mode: mode,
                        optimize: false
                    }),
                    signal: dayController.signal
                })

                if (res.ok && isMounted) {
                    const data = await res.json()
                    const coords = data?.route?.geometry?.coordinates
                    const isStraightFallback = String(data?.source || '').toLowerCase() === 'straight-line'
                    if (coords && Array.isArray(coords) && isMounted) {
                        // 拒絕將 straight-line 降級結果寫入二級快取
                        if (!isStraightFallback) {
                            if (!modeCacheRef.current[mode]) {
                                modeCacheRef.current[mode] = {}
                            }
                            modeCacheRef.current[mode][spec.coordSignature] = coords
                        }

                        setRoadRoutesByDay(prev => ({
                            ...prev,
                            [spec.dayNum]: coords
                        }))
                    }
                }
            } catch {
                // 容錯靜默降級，維持第一階段幾何線
            } finally {
                clearTimeout(timeoutId)
                globalController.signal.removeEventListener('abort', onGlobalAbort)
            }
        }

        // 限制併發上限為 2，並動態優先拉取目前選中天數，根除 10+ 併發觸發 OSRM 429 與 15s Abort 超時
        const MAX_CONCURRENCY = 2
        const remainingQueue = [...pendingSpecs]
        const dequeueNextSpec = () => {
            if (remainingQueue.length === 0) return undefined
            const wantedDay = priorityDayRef.current
            if (wantedDay > 0) {
                const priIdx = remainingQueue.findIndex((s) => s.dayNum === wantedDay)
                if (priIdx !== -1) {
                    return remainingQueue.splice(priIdx, 1)[0]
                }
            }
            return remainingQueue.shift()
        }
        const runWorker = async () => {
            while (isMounted && !globalController.signal.aborted && remainingQueue.length > 0) {
                const nextSpec = dequeueNextSpec()
                if (!nextSpec) break
                await fetchSingleDayRoute(nextSpec)
            }
        }
        const workerCount = Math.min(MAX_CONCURRENCY, pendingSpecs.length)
        for (let w = 0; w < workerCount; w += 1) {
            void runWorker()
        }

        return () => {
            isMounted = false
            globalController.abort()
        }
    }, [routeCoordsFingerprint, mode])

    // 6. 安全縮放聚焦 (Fit Bounds)
    const fitMapToBounds = useCallback((targetMap: MapRef | null, resetBearingPitch = false) => {
        if (!targetMap || validPoints.length === 0) return
        try {
            targetMap.fitBounds(bounds, {
                padding: { top: 60, bottom: 60, left: 50, right: 50 },
                ...(resetBearingPitch ? { bearing: 0, pitch: 0 } : {}),
                duration: 900,
                maxZoom: 16
            })
        } catch {
            // 防禦性捕獲
        }
    }, [bounds, validPoints.length])

    // 🧭 羅盤正北歸零與全景置中 (正北歸零 + 俯視角歸零 + 智能行程聚焦)
    const handleCompassReset = useCallback(() => {
        if (isTouring || isFlying) cancelFlight()
        const targetMap = mapRef.current
        if (!targetMap) return

        if (activeDay !== 0) {
            const dayPoints = validPoints.filter(p => p.day === activeDay)
            if (dayPoints.length > 0) {
                const dayBounds = computeSafeMultiDayBounds(dayPoints)
                targetMap.fitBounds(dayBounds, {
                    padding: { top: 60, bottom: 60, left: 40, right: 40 },
                    bearing: 0,
                    pitch: 0,
                    duration: 800,
                    maxZoom: 16
                })
                return
            }
        }
        fitMapToBounds(targetMap, true)
    }, [isTouring, isFlying, cancelFlight, activeDay, validPoints, fitMapToBounds])

    // 7. 切換天數篩選
    const handleSelectDayFilter = (dayNum: number) => {
        priorityDayRef.current = dayNum !== 0 ? dayNum : (selectedDay ?? 0)
        setActiveDay(dayNum)
        const targetMap = mapRef.current
        if (!targetMap) return

        if (dayNum === 0) {
            fitMapToBounds(targetMap)
        } else {
            const dayPoints = validPoints.filter(p => p.day === dayNum)
            if (dayPoints.length > 0) {
                const dayBounds = computeSafeMultiDayBounds(dayPoints)
                targetMap.fitBounds(dayBounds, {
                    padding: { top: 60, bottom: 60, left: 40, right: 40 },
                    duration: 800,
                    maxZoom: 16
                })
            }
        }
    }

    // 8. 3D 巡航導覽切換 (全部巡航 vs 當天巡航)
    const handleToggleTour = () => {
        if (isTouring || isFlying) {
            cancelFlight()
            return
        }

        const targetPoints = activeDay === 0
            ? validPoints
            : validPoints.filter(p => p.day === activeDay)

        if (targetPoints.length === 0) {
            toast.info(zh ? "目前沒有可導覽的景點" : "No spots to tour")
            return
        }

        const tourPois = targetPoints.map(p => ({
            lat: p.lat,
            lng: p.lng,
            name: p.place,
            day: p.day,
            sequence: p.sequence
        }))

        startTour(
            tourPois,
            (poi) => {
                setMapillaryTarget({ lat: poi.lat, lng: poi.lng })
                // 嚴格相機解耦：僅同步 activeDay 狀態以高亮彩帶與標記，絕不調用 fitBounds
                if (typeof poi.day === "number" && poi.day !== activeDay) {
                    setActiveDay(poi.day)
                }
            },
            () => {
                fitMapToBounds(mapRef.current)
                toast.success(
                    activeDay === 0
                        ? (zh ? "🎉 全行程 3D 巡航導覽完畢" : "🎉 Full trip 3D tour completed")
                        : (zh ? `🎉 Day ${activeDay} 3D 巡航導覽完畢` : `🎉 Day ${activeDay} 3D tour completed`)
                )
            }
        )
    }

    return (
        <>
            <div className="my-6 rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm will-change-transform transform-gpu">
                {/* 頂部操作列：第一排標題與景點統計，第二排左側交通方式膠囊、右側3大功能鍵 (3D導覽/街景/衛星) */}
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-2.5">
                    {/* 第一排：標題與景點計數 */}
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                            <Route className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {zh ? "全行程多天軌跡" : "Full-Trip Route Mesh"}
                                </span>
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800 shrink-0">
                                    {validPoints.length} {zh ? "個景點" : "Spots"}
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                                {zh ? "各天彩帶分色 · 支援自由縮放與漫遊" : "Multi-Day Routes · Zoom & Pan freely"}
                            </p>
                        </div>
                    </div>

                    {/* 第二排（下面那一排）：左側交通方式，右側3個旗艦功能鍵 */}
                    <div className="flex items-center justify-between gap-2 pt-0.5 overflow-x-auto scrollbar-none">
                        {/* 🚶🚗🚌 交通方式左邊 */}
                        <div className="flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/60 dark:border-slate-700/60 shadow-xs backdrop-blur-xs shrink-0">
                            <button
                                type="button"
                                onClick={() => handleModeChange('walk')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                                    mode === 'walk'
                                        ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs border border-slate-200/40 dark:border-slate-800'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                                title={zh ? "步行模式" : "Walking Mode"}
                            >
                                <Footprints className="w-3.5 h-3.5" />
                                <span>{zh ? "步行" : "Walk"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleModeChange('drive')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                                    mode === 'drive'
                                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs border border-slate-200/40 dark:border-slate-800'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                                title={zh ? "開車模式" : "Driving Mode"}
                            >
                                <Car className="w-3.5 h-3.5" />
                                <span>{zh ? "開車" : "Drive"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleModeChange('transit')}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                                    mode === 'transit'
                                        ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs border border-slate-200/40 dark:border-slate-800'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                                title={zh ? "大眾運輸模式" : "Transit Mode"}
                            >
                                <Bus className="w-3.5 h-3.5" />
                                <span>{zh ? "大眾運輸" : "Transit"}</span>
                            </button>
                        </div>

                        {/* ✈️👁️🛰️ 剩下的3個功能鍵在對應的右邊 */}
                        <div className="flex items-center gap-1.5 shrink-0">
                            {/* ✈️ 3D 巡航導覽按鈕 */}
                            {validPoints.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleToggleTour}
                                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer border ${
                                        isTouring
                                            ? "bg-linear-to-r from-indigo-600 to-purple-600 text-white border-transparent shadow-xs animate-pulse"
                                            : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-transparent"
                                    }`}
                                    title={isTouring ? (zh ? "停止 3D 導覽" : "Stop 3D Tour") : (zh ? "開啟 3D 巡航導覽" : "Start 3D Tour")}
                                    aria-label="Toggle 3D Tour"
                                >
                                    <Plane className={`w-3.5 h-3.5 ${isTouring ? "animate-bounce" : ""}`} />
                                    <span className="hidden sm:inline">
                                        {isTouring ? (zh ? "結束導覽" : "Stop") : (zh ? "3D 導覽" : "3D Tour")}
                                    </span>
                                </button>
                            )}

                            {/* 👁️ Mapillary 街景覆蓋綠網 toggle */}
                            {isMapillaryAvailable() && (
                                <button
                                    type="button"
                                    onClick={() => setShowMapillaryCoverage(prev => !prev)}
                                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer border ${
                                        showMapillaryCoverage
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                            : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-transparent'
                                    }`}
                                    title={zh ? "切換街景覆蓋圖層" : "Toggle Street View Coverage"}
                                    aria-label="Toggle Street View Coverage"
                                >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">{zh ? "街景" : "Street View"}</span>
                                </button>
                            )}

                            {/* 🛰️ 衛星/向量底圖切換 */}
                            <button
                                type="button"
                                onClick={() => setMapMode(prev => prev === 'standard' ? 'satellite' : 'standard')}
                                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer border ${
                                    mapMode === 'satellite'
                                        ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                                        : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-transparent"
                                }`}
                                title={mapMode === 'satellite' ? (zh ? "切換至向量地圖" : "Vector Map") : (zh ? "切換至衛星影像" : "Satellite")}
                                aria-label="Toggle Map Style"
                            >
                                {mapMode === 'satellite' ? <MapIcon className="w-3.5 h-3.5" /> : <Satellite className="w-3.5 h-3.5" />}
                                <span className="hidden sm:inline">{mapMode === 'satellite' ? (zh ? "地圖" : "Map") : (zh ? "衛星" : "Satellite")}</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* 天數切換膠囊橫向導航列 (支援 iOS Swift 風格 Tap-to-Focus / Tap-again-to-Drill-down) */}
                <div className="px-3 py-2 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-800/60 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                    {dayTabs.map(dayNum => {
                        const isSelected = activeDay === dayNum
                        const isDay = dayNum !== 0
                        const dayColor = getDayColor(dayNum)
                        return (
                            <button
                                key={dayNum}
                                type="button"
                                onClick={() => {
                                    if (isTouring || isFlying) {
                                        cancelFlight()
                                    }
                                    if (isSelected && isDay) {
                                        // 再次點選已選中天數：平滑滾動至該天卡片
                                        if (onScrollToDay) {
                                            onScrollToDay(dayNum)
                                        } else if (onSelectDay) {
                                            onSelectDay(dayNum)
                                        }
                                    } else {
                                        // 首次點選：地圖聚焦該天軌跡
                                        handleSelectDayFilter(dayNum)
                                    }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all duration-200 shrink-0 flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                                    isSelected
                                        ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs"
                                        : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                                }`}
                                aria-label={
                                    isSelected && isDay
                                        ? (zh ? `再次點擊跳轉至 Day ${dayNum} 卡片` : `Tap again to view Day ${dayNum}`)
                                        : (zh ? `切換至 Day ${dayNum}` : `Select Day ${dayNum}`)
                                }
                                title={
                                    isSelected && isDay
                                        ? (zh ? `再次點擊跳轉至 Day ${dayNum} 卡片` : `Tap again to view Day ${dayNum}`)
                                        : undefined
                                }
                            >
                                {isDay && (
                                    <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: dayColor }}
                                    />
                                )}
                                <span>{dayNum === 0 ? (zh ? "全部 (ALL)" : "ALL") : `Day ${dayNum}`}</span>
                                {isSelected && isDay && (
                                    <ArrowRight className="w-3 h-3 text-indigo-400 dark:text-indigo-600 shrink-0" />
                                )}
                            </button>
                        )
                    })}
                </div>

                {/* 地圖主容器：大視野自適應高度 (style 實體保底 65vh / 520px~780px，杜絕 Tailwind JIT 類別未掃描造成 height: 0px 塌陷) */}
                <div
                    className="relative w-full bg-slate-100 dark:bg-slate-800 overflow-hidden isolate transform-gpu will-change-transform"
                    style={{ height: "65vh", minHeight: "520px", maxHeight: "780px" }}
                >
                    {/* ✈️ 3D 巡航導覽懸浮膠囊 (共用 TourHudCapsule 元件) */}
                    <TourHudCapsule
                        isTouring={isTouring}
                        isOrbiting={isOrbiting}
                        isPaused={isPaused}
                        currentIndex={currentTourIndex}
                        currentPOI={currentTourPOI}
                        onTogglePause={togglePauseTour}
                        onSkipNext={skipToNext}
                        onCancel={cancelFlight}
                        onOpenStreetView={(lat, lng) => {
                            setMapillaryTarget({ lat, lng })
                            setMapillaryViewerOpen(true)
                        }}
                        hasStreetView={isMapillaryAvailable()}
                    />

                    {/* 🧭📍🌐 地圖右上角懸浮控制膠囊 (Liquid Glass 物理晶透，具備 Ryan AI 同款 isIdle 呼吸降敏) */}
                    <MapControlCapsule
                        isGlobe={isGlobe}
                        onToggleGlobe={toggleGlobeProjection}
                        isLocating={isLocating}
                        onLocateMe={handleLocateMe}
                        onCompassReset={handleCompassReset}
                        compassTitle={activeDay === 0 ? (zh ? "全景置中 (正北歸零)" : "Fit All Bounds (North)") : (zh ? `聚焦 Day ${activeDay} (正北歸零)` : `Fit Day ${activeDay}`)}
                        isTouring={isTouring}
                        isMapMoving={isMapMoving}
                    />

                    <Map
                        ref={bindMapRef}
                        initialViewState={initialCenter}
                        mapStyle={MAP_STYLES.VECTOR}
                        transformStyle={enhanceItineraryMapStyle}
                        globalState={initialGlobalState}
                        onLoad={(e: MapEvent) => {
                            setMapLoaded(true)
                            const map = e?.target ?? mapRef.current?.getMap()
                            if (map) {
                                syncMapLanguage(map, langRef.current)
                                attachMissingStyleImageResolver(map)
                                const isSatellite = mapModeRef.current === 'satellite'
                                const satelliteVisibility = isSatellite ? 'visible' : 'none'
                                try {
                                    if (typeof map.getSource === 'function' && typeof map.addSource === 'function' && !map.getSource('satellite')) {
                                        map.addSource('satellite', {
                                            type: 'raster',
                                            tiles: [MAP_STYLES.SATELLITE],
                                            tileSize: 256,
                                            attribution: '© Esri',
                                        })
                                    }
                                    if (typeof map.getLayer === 'function' && typeof map.addLayer === 'function' && !map.getLayer('satellite-layer')) {
                                        const anchorLayerId = getSatelliteAnchorLayerId(map)
                                        map.addLayer({
                                            id: 'satellite-layer',
                                            type: 'raster',
                                            source: 'satellite',
                                            layout: { visibility: satelliteVisibility },
                                        }, anchorLayerId)
                                    } else if (typeof map.setLayoutProperty === 'function' && map.getLayer?.('satellite-layer')) {
                                        map.setLayoutProperty('satellite-layer', 'visibility', satelliteVisibility)
                                    }
                                } catch {
                                    // 安全降級：避免樣式切換中斷或極簡 mock 拋錯
                                }
                                syncHillshadeVisibility(map, isSatellite)
                                syncDynamicTerrainByPitch(map)
                            }
                            fitMapToBounds(mapRef.current)
                        }}
                        onStyleData={(e: MapStyleDataEvent) => {
                            const map = e?.target ?? mapRef.current?.getMap()
                            if (map) {
                                attachMissingStyleImageResolver(map)
                                syncMapLanguage(map, langRef.current)
                            }
                        }}
                        onMoveStart={() => {
                            handleMapMoveStart()
                            setIsMapMoving(true)
                        }}
                        onMoveEnd={() => {
                            setIsMapMoving(false)
                            handlePitchCheck()
                        }}
                        onPitch={handlePitchCheck}
                        onMouseDown={handlePointerStart}
                        onMouseMove={handlePointerMove}
                        onMouseUp={handlePointerEnd}
                        onTouchStart={handleTouchStart}
                        onClick={(e) => {
                            if ((e.originalEvent.target as HTMLElement).closest('button')) return
                            handleMapClick(e)
                        }}
                        onContextMenu={handleContextMenu}
                        dragPan={true}
                        scrollZoom={true}
                        doubleClickZoom={true}
                        attributionControl={false}
                        style={{ width: "100%", height: "100%" }}
                    >
                        {/* 📸 Mapillary 街景覆蓋向量圖層 (宣告式拓撲，在彩帶之下；衛星圖層於 onLoad 錨定於 building-3d 之前) */}
                        {isMapillaryAvailable() && MAPILLARY.TOKEN && (
                            <Source
                                id="mapillary-coverage"
                                type="vector"
                                tiles={[MAPILLARY.TILES_URL]}
                                minzoom={MAPILLARY.COVERAGE_MIN_ZOOM}
                                maxzoom={MAPILLARY.COVERAGE_MAX_ZOOM}
                            >
                                <Layer
                                    id="mapillary-sequences"
                                    type="line"
                                    source-layer="sequence"
                                    layout={{ visibility: showMapillaryCoverage ? 'visible' : 'none' }}
                                    paint={{
                                        'line-color': '#05CB63',
                                        'line-width': 2,
                                        'line-opacity': 1,
                                        'line-layer-opacity': 0.7,
                                    }}
                                />
                                <Layer
                                    id="mapillary-images"
                                    type="circle"
                                    source-layer="image"
                                    minzoom={MAPILLARY.IMAGE_POINT_MIN_ZOOM}
                                    layout={{ visibility: showMapillaryCoverage ? 'visible' : 'none' }}
                                    paint={{
                                        'circle-radius': 4,
                                        'circle-color': '#05CB63',
                                        'circle-stroke-width': 1,
                                        'circle-stroke-color': '#fff',
                                    }}
                                />
                            </Source>
                        )}

                        {/* 路線渲染 Source（拆分淡化底層與焦點上層，全數升級 line-layer-opacity 消滅交叉折返疊色暗塊） */}
                        <Source id="multi-day-route-source" type="geojson" data={featureCollection}>
                            {/* 1a. 非焦點天柔光層 (下層，activeDay === 0 時隱藏零無效繪製) */}
                            <Layer
                                id="multi-day-glow-dimmed-layer"
                                type="line"
                                filter={["all", ["==", ["get", "isInterDay"], false], ["!=", ["get", "day"], activeDay]]}
                                layout={{
                                    "line-cap": "round",
                                    "line-join": "round",
                                    visibility: activeDay === 0 ? "none" : "visible",
                                }}
                                paint={{
                                    "line-color": ["get", "color"],
                                    "line-width": 3,
                                    "line-opacity": 1,
                                    "line-layer-opacity": 0.05,
                                    "line-blur": 3,
                                }}
                            />

                            {/* 1b. 非焦點天核心彩帶 (下層，activeDay === 0 時隱藏零無效繪製) */}
                            <Layer
                                id="multi-day-core-dimmed-layer"
                                type="line"
                                filter={["all", ["==", ["get", "isInterDay"], false], ["!=", ["get", "day"], activeDay]]}
                                layout={{
                                    "line-cap": "round",
                                    "line-join": "round",
                                    visibility: activeDay === 0 ? "none" : "visible",
                                }}
                                paint={{
                                    "line-color": ["get", "color"],
                                    "line-width": 1.8,
                                    "line-opacity": 1,
                                    "line-layer-opacity": 0.2,
                                    "line-offset": ["*", ["-", ["get", "day"], 1], 1.2],
                                    ...(mode === 'transit' ? { "line-dasharray": [2, 2] } : {}),
                                }}
                            />

                            {/* 2a. 全覽或當日焦點柔光層 (上層) */}
                            <Layer
                                id="multi-day-glow-focus-layer"
                                type="line"
                                filter={
                                    activeDay === 0
                                        ? ["==", ["get", "isInterDay"], false]
                                        : ["all", ["==", ["get", "isInterDay"], false], ["==", ["get", "day"], activeDay]]
                                }
                                layout={{ "line-cap": "round", "line-join": "round" }}
                                paint={{
                                    "line-color": ["get", "color"],
                                    "line-width": activeDay === 0 ? 7.5 : 9,
                                    "line-opacity": 1,
                                    "line-layer-opacity": activeDay === 0 ? 0.24 : 0.38,
                                    "line-blur": 3,
                                }}
                            />

                            {/* 2b. 全覽或當日焦點核心彩帶 (最上層) */}
                            <Layer
                                id="multi-day-core-focus-layer"
                                type="line"
                                filter={
                                    activeDay === 0
                                        ? ["==", ["get", "isInterDay"], false]
                                        : ["all", ["==", ["get", "isInterDay"], false], ["==", ["get", "day"], activeDay]]
                                }
                                layout={{ "line-cap": "round", "line-join": "round" }}
                                paint={{
                                    "line-color": ["get", "color"],
                                    "line-width": activeDay === 0 ? 4 : 5.5,
                                    "line-opacity": 1,
                                    "line-layer-opacity": activeDay === 0 ? 0.92 : 1.0,
                                    // 依天數做輕量平行側移，避免相同幹道路段重疊覆蓋
                                    "line-offset": ["*", ["-", ["get", "day"], 1], 1.2],
                                    ...(mode === 'transit' ? { "line-dasharray": [2, 2] } : {}),
                                }}
                            />

                            {/* 3. 跨日過渡銜接虛線 (Inter-Day Transition Route) */}
                            <Layer
                                id="multi-day-inter-layer"
                                type="line"
                                filter={["==", ["get", "isInterDay"], true]}
                                layout={{ "line-cap": "round", "line-join": "round" }}
                                paint={{
                                    "line-color": "#94A3B8",
                                    "line-width": 2.2,
                                    "line-dasharray": ["literal", [2, 3]],
                                    "line-opacity": 1,
                                    "line-layer-opacity": activeDay === 0 ? 0.65 : 0.15,
                                }}
                            />
                        </Source>

                        {/* 🆕 搜尋與長按結果標記（紅色跳動大頭針） */}
                        {searchResultMarker && (
                            <Marker
                                longitude={searchResultMarker.lng}
                                latitude={searchResultMarker.lat}
                                anchor="bottom"
                            >
                                <div className="relative animate-bounce" style={{ animationDuration: '0.6s', animationIterationCount: 3 }}>
                                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-1 bg-black/30 rounded-full blur-sm" />
                                    <div className="relative">
                                        <div
                                            className="w-8 h-8 bg-red-500 rounded-full border-3 border-white shadow-lg flex items-center justify-center"
                                            style={{
                                                boxShadow: '0 4px 12px rgba(239, 68, 68, 0.5), 0 2px 4px rgba(0,0,0,0.2)'
                                            }}
                                        >
                                            <div className="w-2 h-2 bg-white rounded-full" />
                                        </div>
                                        <div
                                            className="absolute left-1/2 -translate-x-1/2 w-0 h-0"
                                            style={{
                                                borderLeft: '6px solid transparent',
                                                borderRight: '6px solid transparent',
                                                borderTop: '10px solid #ef4444',
                                                top: '26px'
                                            }}
                                        />
                                    </div>
                                </div>
                            </Marker>
                        )}

                        {/* 景點標記 Pin */}
                        {validPoints.map((pt, idx) => {
                            const isFocused = activeDay === 0 || activeDay === pt.day
                            const color = getDayColor(pt.day)
                            return (
                                <Marker
                                    key={pt.id || `pt-${pt.day}-${pt.sequence}-${idx}`}
                                    longitude={pt.lng}
                                    latitude={pt.lat}
                                    anchor="bottom"
                                    onClick={(e) => {
                                        e.originalEvent.stopPropagation()
                                        setSelectedPOI({
                                            name: pt.place,
                                            type: pt.category || "attraction",
                                            address: pt.place,
                                            lat: pt.lat,
                                            lng: pt.lng
                                        })
                                        setPoiDrawerOpen(true)
                                    }}
                                >
                                    <div
                                        className={`transition-all duration-300 transform flex flex-col items-center group cursor-pointer ${
                                            isFocused ? "scale-100 opacity-100 z-20" : "scale-75 opacity-30 z-10"
                                        }`}
                                    >
                                        {/* 景點名稱膠囊 */}
                                        <div className="mb-1 px-2 py-0.5 rounded-md bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 text-[10px] font-bold shadow-xs border border-slate-200/80 dark:border-slate-800 truncate max-w-30">
                                            {pt.place}
                                        </div>
                                        {/* 圓形彩球 Pin */}
                                        <div
                                            className="rounded-full text-white font-black text-[11px] shadow-lg border-2 border-white dark:border-slate-900 flex items-center justify-center transition-transform hover:scale-110"
                                            style={{
                                                backgroundColor: color,
                                                width: 26,
                                                height: 26
                                            }}
                                        >
                                            D{pt.day}-{pt.sequence}
                                        </div>
                                    </div>
                                </Marker>
                            )
                        })}

                        {/* 🔖 全局景點口袋庫釘選標記 (Pinned POI Markers) */}
                        {activePinnedPois.map((poi: POIItem) => (
                            <Marker
                                key={`master-pinned-poi-${poi.id}`}
                                longitude={poi.lng}
                                latitude={poi.lat}
                                anchor="bottom"
                                onClick={(e) => {
                                    e.originalEvent.stopPropagation()
                                    setSelectedPOI({
                                        name: poi.title,
                                        type: poi.category || "attraction",
                                        address: poi.address || poi.title,
                                        lat: poi.lat,
                                        lng: poi.lng
                                    })
                                    setPoiDrawerOpen(true)
                                }}
                            >
                                <div className="flex flex-col items-center group cursor-pointer relative transition-transform hover:scale-115 active:scale-95 z-20">
                                    <div className="mb-1 px-2 py-0.5 rounded-full bg-amber-500/90 text-white text-[10px] font-bold shadow-md border border-white/80 truncate max-w-30 pointer-events-none">
                                        {poi.title}
                                    </div>
                                    <div className="w-7 h-7 rounded-full bg-[#E56E25] text-white flex items-center justify-center shadow-lg border-2 border-white">
                                        <Bookmark className="w-3.5 h-3.5 fill-white" />
                                    </div>
                                </div>
                            </Marker>
                        ))}

                        {/* 📍 使用者位置藍點脈衝標記 */}
                        {userLocation && (
                            <Marker
                                longitude={userLocation.lng}
                                latitude={userLocation.lat}
                                anchor="center"
                            >
                                <div className="relative">
                                    {/* 外層脈動圓 */}
                                    <div className="absolute -inset-3 bg-blue-400/30 rounded-full animate-ping pointer-events-none" />
                                    {/* 藍點實體 */}
                                    <div className="w-4 h-4 bg-blue-500 border-2 border-white rounded-full shadow-lg" />
                                </div>
                            </Marker>
                        )}

                        {/* 縮放與旋轉控制器 */}
                        <NavigationControl position="bottom-right" showCompass={true} />
                        <AttributionControl position="bottom-left" compact={true} />
                    </Map>

                    {/* 🆕 POI 詳情抽屜 (置於地圖容器內部，受控於 bottom-0，不再彈到頂部) */}
                    <POIDetailDrawer
                        isOpen={poiDrawerOpen}
                        onClose={() => {
                            setPoiDrawerOpen(false)
                            setSearchResultMarker(null)
                        }}
                        poi={selectedPOI}
                        isInternal={true}
                        onAddToItinerary={onAddPOI ? (poi, time, aiSummary) => {
                            const notes = aiSummary
                                ? `${aiSummary.summary}\n${zh ? '必訪/必點' : 'Must try'}: ${aiSummary.must_try?.join(', ') || ''}`
                                : undefined

                            if (activeDay !== 0) {
                                // 智能判斷：若上方已選定某天，直接加入該天
                                onAddPOI(poi, time, notes, activeDay)
                                setPoiDrawerOpen(false)
                                setSearchResultMarker(null)
                            } else {
                                // 若在全部 (ALL) 狀態，暫存並喚起天數選擇視窗
                                setPendingPoiData({ poi, time, notes })
                                setIsDayPickerOpen(true)
                            }
                        } : undefined}
                        onOpenStreetView={(lat, lng) => {
                            setMapillaryTarget({ lat, lng })
                            setMapillaryViewerOpen(true)
                        }}
                        onFlyover={(lat, lng) => {
                            triggerFlyover({ lat, lng, name: selectedPOI?.name }, () => {
                                setMapillaryTarget({ lat, lng })
                            }, true)
                        }}
                    />

                    {/* 🆕 Mapillary 實景街景 Viewer */}
                    <MapillaryViewer
                        isOpen={mapillaryViewerOpen}
                        lat={mapillaryTarget?.lat}
                        lng={mapillaryTarget?.lng}
                        onClose={() => setMapillaryViewerOpen(false)}
                    />
                </div>

                {/* 🆕 天數選擇彈窗 (在 ALL 模式下加入行程時，透過 Portal 掛載於 body，杜絕容器裁切) */}
                <Dialog open={isDayPickerOpen} onOpenChange={setIsDayPickerOpen}>
                    <DialogContent className="sm:max-w-xs rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xl">
                        <DialogHeader>
                            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                <Calendar className="w-4 h-4 text-indigo-500" />
                                {zh ? "選擇加入天數" : "Select Target Day"}
                            </DialogTitle>
                            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {pendingPoiData?.poi.name}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="grid grid-cols-3 gap-2 py-3">
                            {availableDayNumbers.map(d => (
                                <Button
                                    key={d}
                                    disabled={isAddingActivity}
                                    onClick={async () => {
                                        if (!pendingPoiData || !onAddPOI) return
                                        setIsAddingActivity(true)
                                        try {
                                            await onAddPOI(pendingPoiData.poi, pendingPoiData.time, pendingPoiData.notes, d)
                                            setIsDayPickerOpen(false)
                                            setPoiDrawerOpen(false)
                                            setSearchResultMarker(null)
                                            setPendingPoiData(null)
                                        } finally {
                                            setIsAddingActivity(false)
                                        }
                                    }}
                                    variant="outline"
                                    className="h-12 rounded-xl font-bold hover:border-indigo-500 hover:text-indigo-600 transition-all flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                                >
                                    <span className="text-[10px] text-slate-400 font-normal">Day</span>
                                    <span className="text-sm font-black leading-none">{d}</span>
                                </Button>
                            ))}
                        </div>
                    </DialogContent>
                </Dialog>
            </div>
        </>
    )
}

export const MultiDayMasterMap = React.memo(MultiDayMasterMapComponent)
