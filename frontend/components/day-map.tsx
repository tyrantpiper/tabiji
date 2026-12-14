"use client"

// TODO: MLT (MapLibre Tile) upgrade path
// When OpenFreeMap/Protomaps releases MLT tiles:
// 1. Change source encoding: { type: "vector", encoding: "mlt", url: "..." }
// 2. Expected: 6x smaller tiles, 2-3x faster render
// See: https://maplibre.org/news/2026-01-23-mlt-release/

import { useEffect, useState, useRef, useCallback, useMemo } from "react"
import Map, { Marker, Popup, Source, Layer, AttributionControl } from "react-map-gl/maplibre"
import type { MapRef, LngLatBoundsLike, MapLayerMouseEvent, MapLayerTouchEvent, MapEvent, MapStyleDataEvent } from "react-map-gl/maplibre"
import "maplibre-gl/dist/maplibre-gl.css"
import { configureMapLibreWorker } from "@/lib/maplibre-worker"

configureMapLibreWorker()
import { Bus, Car, Footprints, Satellite, Map as MapIcon, Search, X, Loader2, MapPin, Clock, Trash, Plane, Eye, Bookmark } from "lucide-react"
import { usePoiPool } from "@/lib/hooks/usePoiPool"
import { POIItem } from "@/lib/poi-types"
import { MAP_STYLES, MAPILLARY } from "@/lib/constants"
import {
    localizeOpenFreeMapStyle,
    syncMapLanguage,
    useMapLanguageSync,
    isLocalizableNameLayer,
    extractLocalizedFeatureName,
    formatLocalizedRouteMetric,
} from "@/lib/map-localization"
import MapillaryViewer from "@/components/MapillaryViewer"
import { isMapillaryAvailable } from "@/lib/mapillary"
import { useFlyoverController } from "@/hooks/useFlyoverController"
import { TourHudCapsule } from "@/components/TourHudCapsule"
import { Input } from "@/components/ui/input"
import { MapControlCapsule } from "@/components/MapControlCapsule"
import { geocodeApi, API } from "@/lib/api"
import { motion, AnimatePresence } from "framer-motion"
import { toast } from "sonner"
import POIDetailDrawer, { POIBasicData } from "@/components/POIDetailDrawer"
import { useLocalGeocode } from "@/hooks/useLocalGeocode"
import { cn } from "@/lib/utils"
import { debugLog, debugWarn } from "@/lib/debug"
import { useLanguage } from "@/lib/LanguageContext"
import { SearchResult } from "@/lib/itinerary-types"
import { getDistanceKm, getSmartZoomConfig, isMacroGeoResult, isUsableMacroExtent, dedupeGeocodeResults } from "@/lib/location-utils"

const INCOMPLETE_ZHUYIN_RE = /[\u3100-\u312F\u31A0-\u31BF]/

// Activity 類型定義
interface Activity {
    id?: string
    lat?: number
    lng?: number
    place?: string
    time?: string
    time_slot?: string
    desc?: string
    category?: string
    memo?: string
    notes?: string
}

// Marker 必須有座標
interface MarkerData {
    id?: string
    lat: number
    lng: number
    place?: string
    time?: string
    desc?: string
    category?: string
    number: number
    memo?: string
    notes?: string
}

// 路線顏色對照
const routeColors = {
    walk: "#22c55e",    // 綠色 - 步行
    drive: "#3b82f6",   // 藍色 - 開車
    transit: "#f59e0b", // 橘色 - 大眾運輸
}

// 搜尋歷史 Hook
const HISTORY_KEY = "map_search_history"
function useSearchHistory() {
    const [history, setHistory] = useState<SearchResult[]>(() => {
        if (typeof window === 'undefined') return []
        try {
            const stored = localStorage.getItem(HISTORY_KEY)
            return stored ? JSON.parse(stored) : []
        } catch { return [] }
    })

    const addToHistory = useCallback((item: SearchResult) => {
        setHistory(prev => {
            const updated = [item, ...prev.filter(h => h.name !== item.name)].slice(0, 5)
            localStorage.setItem(HISTORY_KEY, JSON.stringify(updated))
            return updated
        })
    }, [])

    // 🆕 清除歷史記錄
    const clearHistory = useCallback(() => {
        setHistory([])
        localStorage.removeItem(HISTORY_KEY)
    }, [])

    return { history, addToHistory, clearHistory }
}

// 路線規劃模組級記憶體快取 (拒存 straight-line，避免切頁重掛載重複打 /api/route)
const DAY_ROUTE_MEMORY_CACHE = new globalThis.Map<string, { route: GeoJSON.Feature; routeInfo: { distance: string; duration: string; source?: string } }>()
const DAY_ROUTE_CACHE_MAX = 64
const CURSOR_BOUND_MAPS = new WeakSet<object>()
const STYLE_MISSING_BOUND_MAPS = new WeakSet<object>()

export function __resetDayRouteCacheForTesting() {
    DAY_ROUTE_MEMORY_CACHE.clear()
}

// 路線規劃 Hook (使用後端 /api/route 代理，內建 AbortController 與記憶體快取)
function useRoute(markersKey: string, markers: MarkerData[], mode: string, optimize: boolean = false) {
    const [route, setRoute] = useState<GeoJSON.Feature | null>(null)
    const [routeInfo, setRouteInfo] = useState<{ distance: string; duration: string; source?: string } | null>(null)
    const [loading, setLoading] = useState(false)

    useEffect(() => {
        if (markers.length < 2) {
            setRoute(null)
            setRouteInfo(null)
            return
        }

        // 取得有效 markers
        const stopsPayload = markers.map(m => ({ lat: m.lat, lng: m.lng, name: m.place }))
        const validStops = stopsPayload.filter(s =>
            s.lat && s.lng &&
            typeof s.lat === 'number' && typeof s.lng === 'number' &&
            s.lat !== 0 && s.lng !== 0
        )

        if (validStops.length < 2) {
            debugWarn("⚠️ [Route Debug] 少於 2 個有效座標，跳過路線計算")
            setRoute(null)
            setRouteInfo(null)
            setLoading(false)
            return
        }

        // 檢測跨區域路線 (跨國/跨海) - 緯度差超過 5 度視為跨區域
        const lats = validStops.map(s => s.lat)
        const latSpan = Math.max(...lats) - Math.min(...lats)

        if (latSpan > 5) {
            debugWarn("⚠️ [Route Debug] 跨區域路線 (緯度差:", latSpan.toFixed(2), "度)，使用直線連接")
            const straightLineRoute: GeoJSON.Feature = {
                type: "Feature",
                properties: {},
                geometry: {
                    type: "LineString",
                    coordinates: validStops.map(s => [s.lng, s.lat])
                }
            }
            setRoute(straightLineRoute)
            setRouteInfo({
                distance: "",
                duration: "",
                source: "cross-region"
            })
            setLoading(false)
            return
        }

        const coordSig = validStops.map(s => `${s.lng.toFixed(4)},${s.lat.toFixed(4)}`).join(';')
        const cacheKey = `${mode}:${optimize ? '1' : '0'}:${coordSig}`
        const cached = DAY_ROUTE_MEMORY_CACHE.get(cacheKey)
        if (cached) {
            setRoute(cached.route)
            setRouteInfo(cached.routeInfo)
            setLoading(false)
            return
        }

        let isActive = true
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 10000)

        const fetchRoute = async () => {
            setLoading(true)
            try {
                const res = await fetch(API.ROUTE, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        stops: validStops,
                        mode,
                        optimize
                    }),
                    signal: controller.signal
                })

                if (!res.ok) {
                    const errorText = await res.text()
                    console.error("❌ [Route Debug] API Error:", res.status, errorText)
                    throw new Error(`Route API failed: ${res.status}`)
                }

                const data = await res.json()
                if (!isActive || controller.signal.aborted) return

                if (data.route) {
                    const info = {
                        distance: data.distance,
                        duration: data.duration,
                        source: data.source
                    }
                    if (String(data.source || '').toLowerCase() !== 'straight-line') {
                        DAY_ROUTE_MEMORY_CACHE.set(cacheKey, { route: data.route, routeInfo: info })
                        if (DAY_ROUTE_MEMORY_CACHE.size > DAY_ROUTE_CACHE_MAX) {
                            const oldestKey = DAY_ROUTE_MEMORY_CACHE.keys().next().value
                            if (oldestKey !== undefined) DAY_ROUTE_MEMORY_CACHE.delete(oldestKey)
                        }
                    }
                    setRoute(data.route)
                    setRouteInfo(info)
                }
            } catch (e) {
                if (!isActive || (e as Error)?.name === 'AbortError') return
                console.error("❌ [Route Debug] Fetch error:", e)
                setRoute(null)
                setRouteInfo(null)
            } finally {
                clearTimeout(timeoutId)
                if (isActive) setLoading(false)
            }
        }

        fetchRoute()
        return () => {
            isActive = false
            clearTimeout(timeoutId)
            controller.abort()
        }
        // Note: Only use markersKey (stable string) as dependency, NOT markers array (recreated every render)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [markersKey, mode, optimize])

    return { route, routeInfo, loading }
}

interface DayMapProps {
    activities: Activity[]
    onAddPOI?: (poi: POIBasicData, time: string, notes?: string) => void
    dailyLoc?: { lat: number; lng: number; name?: string }  // 🆕 當日預設中心點
    tripTitle?: string  // 🆕 行程標題（用於智能搜尋）
}

export default function DayMap({ activities, onAddPOI, dailyLoc, tripTitle }: DayMapProps) {
    const { t, lang } = useLanguage()
    const mapRef = useRef<MapRef>(null)
    const langRef = useRef(lang)
    useEffect(() => {
        langRef.current = lang
    }, [lang])
    const [mode, setMode] = useState<'walk' | 'drive' | 'transit'>('walk')
    const [popupInfo, setPopupInfo] = useState<MarkerData | null>(null)
    const [mapLoaded, setMapLoaded] = useState(false)
    const initialGlobalState = useMemo(() => ({ lang }), [lang])

    const bindMapRef = useMapLanguageSync(mapRef, lang, mapLoaded)

    // 🆕 Terra-Cognita: 底圖模式 (標準/衛星)
    const [mapMode, setMapMode] = useState<'standard' | 'satellite'>('standard')

    // 🆕 POI Detail Drawer 狀態
    const [poiDrawerOpen, setPoiDrawerOpen] = useState(false)
    const [selectedPOI, setSelectedPOI] = useState<POIBasicData | null>(null)

    // 🔖 全局景點庫釘選清單 (Active Pinned POIs)
    const [localUserId, setLocalUserId] = useState<string | null>(null)
    useEffect(() => {
        if (typeof window !== "undefined") {
            setLocalUserId(localStorage.getItem("user_uuid"))
        }
    }, [])
    const { poiList } = usePoiPool(localUserId)
    const activePinnedPois = useMemo(() => {
        const list = poiList || []
        return list.filter(p => Boolean(p.is_pinned) && typeof p.lat === 'number' && typeof p.lng === 'number' && !isNaN(p.lat) && !isNaN(p.lng))
    }, [poiList])

    // 🔍 搜尋狀態
    const [isSearchOpen, setIsSearchOpen] = useState(false)
    const [isSearchMinimized, setIsSearchMinimized] = useState(false)  // 🆕 最小化狀態
    const [query, setQuery] = useState("")
    const [selectedQuery, setSelectedQuery] = useState<string | null>(null)
    const [results, setResults] = useState<SearchResult[]>([])
    const [isTyping, setIsTyping] = useState(false)     // 🆕 輸入中（debounce 期間）
    const [isSearching, setIsSearching] = useState(false)
    const { history, addToHistory, clearHistory } = useSearchHistory()
    const inputRef = useRef<HTMLInputElement>(null)
    const abortControllerRef = useRef<AbortController | null>(null)
    const requestSeqRef = useRef(0)
    const isComposingRef = useRef(false)
    const touchStartPosRef = useRef<{ x: number; y: number } | null>(null)
    const longPressTimerRef = useRef<NodeJS.Timeout | null>(null)
    const isMoveDetectedRef = useRef(false)

    // 🆕 輸入變更處理（立即回饋）
    const handleQueryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value
        setSelectedQuery(null)
        setQuery(value)
        if (value.length >= 2 && !INCOMPLETE_ZHUYIN_RE.test(value)) {
            setIsTyping(true)
        } else {
            setIsTyping(false)
            if (value.length < 2) {
                setResults([])
            }
        }
    }

    // 📍 自定義定位功能 (取代有 bug 的 GeolocateControl)
    const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null)
    const [isLocating, setIsLocating] = useState(false)

    // 🆕 搜尋結果標記（紅色大頭針）
    const [searchResultMarker, setSearchResultMarker] = useState<{ lat: number; lng: number; name: string } | null>(null)

    // 📸 Mapillary 街景狀態
    const [showMapillaryCoverage, setShowMapillaryCoverage] = useState(false)
    const [mapillaryViewerOpen, setMapillaryViewerOpen] = useState(false)
    const [mapillaryTarget, setMapillaryTarget] = useState<{
        imageId?: string; lat?: number; lng?: number
    } | null>(null)
    const [streetViewLocation, setStreetViewLocation] = useState<{ lat: number; lng: number; bearing: number } | null>(null)

    // ✈️ 3D 航線飛機視角控制器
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

    // 🌐 3D 地球儀切換狀態 (純指令式呼叫底層，不傳入 Map props，零干擾拖曳)
    const [isGlobe, setIsGlobe] = useState<boolean>(true) // DayMap 原生預設為 globe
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

    // 🗺️ 地圖拖曳中狀態 (用於驅動 MapControlCapsule 呼吸降敏)
    const [isMapMoving, setIsMapMoving] = useState<boolean>(false)

    const handleLocateMe = () => {
        if (!("geolocation" in navigator)) {
            toast.error(t('map_geolocation_unsupported'))
            return
        }
        setIsLocating(true)
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const { latitude, longitude } = position.coords
                setUserLocation({ lat: latitude, lng: longitude })
                setIsLocating(false)
                // 飛到用戶位置
                if (mapRef.current) {
                    mapRef.current.flyTo({
                        center: [longitude, latitude],
                        zoom: 15,
                        duration: 2000
                    })
                }
            },
            (error) => {
                setIsLocating(false)
                console.error("Geolocation error:", error)
                if (error.code === error.PERMISSION_DENIED) {
                    toast.error(t('map_geolocation_denied'))
                } else {
                    toast.error(t('map_geolocation_failed') + error.message)
                }
            },
            { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 }
        )
    }


    // 🏕️ Local Geocode Hook (L1 本地秒回)
    const { search: localSearch, isLoaded: localDataLoaded } = useLocalGeocode()

    // Debounced 搜尋 (L1 本地 + L2 API，AbortController + requestSeq 防競態 + 保留後端智慧排序全量顯示)
    useEffect(() => {
        if (query.length < 2) {
            abortControllerRef.current?.abort()
            requestSeqRef.current += 1
            setResults([])
            setIsTyping(false)
            setIsSearching(false)
            return
        }

        // 關閉搜尋面板或剛點選某筆結果重開時，不重複發送 L2 API 請求（保留既有結果列表）
        if (!isSearchOpen || selectedQuery === query) {
            abortControllerRef.current?.abort()
            requestSeqRef.current += 1
            setIsTyping(false)
            setIsSearching(false)
            return
        }

        // 進入新防抖週期前中止舊請求並清掉舊 loading 態，避免鍵入新字時舊 spinner 殘留
        abortControllerRef.current?.abort()
        setIsSearching(false)

        const currentQuery = query  // 🆕 快照防止競態
        let localMapped: SearchResult[] = []

        // 🏕️ L1: 本地即時搜尋 (毫秒級，全量回傳精準匹配結果)
        if (localDataLoaded) {
            const localResults = localSearch(currentQuery)
            if (localResults.length > 0) {
                const mapped: SearchResult[] = localResults
                    .filter(r => r.lat && r.lng)  // 只取有座標的
                    .map(r => ({
                        name: r.display,
                        lat: r.lat!,
                        lng: r.lng!,
                        address: r.country || '',
                        country: r.country,
                        type: r.type,
                        source: 'local' as const
                    }))
                if (mapped.length > 0) {
                    localMapped = mapped
                    setResults(localMapped)
                    setIsTyping(false)
                    debugLog(`🏕️ L1 本地秒回: ${mapped.length} 筆結果`)
                }
            }
        }

        // 🛡️ 未完成注音符號早退：僅呈現 L1 本地結果，重設輸入/搜尋狀態，不消耗 L2 API（不阻斷 Android Gboard 英文輸入）
        if (INCOMPLETE_ZHUYIN_RE.test(currentQuery)) {
            abortControllerRef.current?.abort()
            requestSeqRef.current += 1
            setIsTyping(false)
            setIsSearching(false)
            setResults(localMapped)
            return
        }

        // 🌐 L2: API 搜尋 (300ms debounce)
        const timer = setTimeout(async () => {
            abortControllerRef.current?.abort()
            const controller = new AbortController()
            abortControllerRef.current = controller
            const seq = ++requestSeqRef.current

            setIsTyping(false)    // debounce 結束
            setIsSearching(true)
            setResults(localMapped)  // 保留 L1 本地結果，僅清空舊的過期雲端結果
            try {
                const center = mapRef.current?.getCenter()
                const currentZoom = mapRef.current?.getZoom()

                const data = await geocodeApi.search({
                    query: currentQuery,
                    tripTitle,
                    lat: center?.lat ?? dailyLoc?.lat,
                    lng: center?.lng ?? dailyLoc?.lng,
                    zoom: currentZoom,
                    locale: lang,
                    signal: controller.signal
                })

                // 🛡️ 嚴格序號與中止守衛：僅允許最新且未取消的請求寫入狀態
                if (seq !== requestSeqRef.current || controller.signal.aborted) {
                    return
                }

                const rawResults: SearchResult[] = data.results || []
                // 優先保留後端智慧排序 ([...rawResults])，再併入未重複之 L1 本地結果（(normOsmType, osm_id) + 同名 50m 全域去重）
                const combined: SearchResult[] = dedupeGeocodeResults([...rawResults, ...localMapped])

                // 計算距離標籤供 UI 顯示（尊重後端 _score 智慧排序，不再以純距離覆寫遠方城市/國家順位）
                const latestCenter = mapRef.current?.getCenter()
                const targetLat = userLocation?.lat ?? latestCenter?.lat ?? dailyLoc?.lat
                const targetLng = userLocation?.lng ?? latestCenter?.lng ?? dailyLoc?.lng
                const hasRefCoord = typeof targetLat === 'number' && typeof targetLng === 'number'

                const withDistance = combined.map(r => ({
                    ...r,
                    _distKm: hasRefCoord ? getDistanceKm(targetLat, targetLng, r.lat, r.lng) : null
                }))

                setResults(withDistance)
            } catch (e) {
                if (e instanceof Error && e.name === 'AbortError') {
                    return
                }
                if (seq === requestSeqRef.current && !controller.signal.aborted) {
                    setResults(localMapped)
                }
            } finally {
                if (seq === requestSeqRef.current && !controller.signal.aborted) {
                    setIsSearching(false)
                }
            }
        }, 300)

        return () => {
            clearTimeout(timer)
            abortControllerRef.current?.abort()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query, selectedQuery, isSearchOpen, tripTitle, localDataLoaded, localSearch, lang])

    // 自動 focus
    useEffect(() => {
        if (isSearchOpen && inputRef.current) {
            setTimeout(() => inputRef.current?.focus(), 100)
        }
    }, [isSearchOpen])

    // 飛到指定位置（L2-1 智慧分流：宏觀行政區僅 fitBounds/flyTo 展開視野不開抽屜；具體 POI 插紅針並開抽屜）
    const flyTo = useCallback((result: SearchResult) => {
        debugLog("✈️ FlyTo triggered:", result)
        addToHistory(result)
        setSelectedQuery(result.name)
        setQuery(result.name)
        setIsSearchOpen(false)

        if (!mapRef.current) {
            console.error("❌ Map ref is null")
            return
        }

        const lng = Number(result.lng)
        const lat = Number(result.lat)

        if (isNaN(lng) || isNaN(lat)) {
            console.error("❌ Invalid coordinates:", result)
            return
        }

        const zoomConfig = getSmartZoomConfig(result)

        if (isMacroGeoResult(result)) {
            setSearchResultMarker(null)
            setPoiDrawerOpen(false)
            if (isUsableMacroExtent(result.extent)) {
                const [minLon, minLat, maxLon, maxLat] = result.extent
                mapRef.current.fitBounds(
                    [[minLon, minLat], [maxLon, maxLat]],
                    {
                        padding: 48,
                        duration: zoomConfig.duration,
                        maxZoom: zoomConfig.zoom,
                        bearing: 0,
                        pitch: 0,
                    }
                )
            } else {
                mapRef.current.flyTo({
                    center: [lng, lat],
                    zoom: zoomConfig.zoom,
                    duration: zoomConfig.duration,
                    bearing: 0,
                    pitch: 0,
                })
            }
            return
        }

        mapRef.current.flyTo({
            center: [lng, lat],
            zoom: zoomConfig.zoom,
            duration: zoomConfig.duration
        })

        // 🆕 設置搜尋結果標記（紅色大頭針）
        setSearchResultMarker({ lat, lng, name: result.name })

        // 建立 POI 並開啟 Drawer
        setSelectedPOI({
            name: result.name,
            type: result.type || "place",
            lat: result.lat,
            lng: result.lng,
            address: result.address
        })
        setPoiDrawerOpen(true)
    }, [addToHistory])

    // 🆕 2026 Sequential Index Lock + Geometric Identity Clustering
    // 算法描述：
    // 1. 遍歷活動計算順序數字 (displayCounter)
    // 2. 使用 ε-Logic (精度 0.0001, 約 11公尺) 進行地理群聚
    const allMarkers: MarkerData[] = []
    let displayCounter = 0

    activities.forEach((a) => {
        const isHeader = a.category === 'header' || (a.time || "00:00") === '00:00' || a.time_slot === '00:00'
        if (!isHeader) {
            displayCounter++
            if (typeof a.lat === 'number' && typeof a.lng === 'number') {
                allMarkers.push({
                    ...a,
                    lat: a.lat,
                    lng: a.lng,
                    number: displayCounter
                })
            }
        }
    })

    // 🧠 ε-Clustering: 將極近距離的點歸類至同一個 Cluster
    const groupedMarkers: { [key: string]: MarkerData[] } = {}
    allMarkers.forEach(m => {
        // 使用 4 位小數位作為 Key (~11m 精度)
        const clusterKey = `${m.lat.toFixed(4)},${m.lng.toFixed(4)}`
        if (!groupedMarkers[clusterKey]) groupedMarkers[clusterKey] = []
        groupedMarkers[clusterKey].push(m)
    })

    // 將分群結果轉回陣列供渲染
    const clusters = Object.values(groupedMarkers)

    // 用於圖資管線的 Markers (維持原本邏輯，確保路線不斷裂)
    const markers = allMarkers

    const markersKey = markers.map(m => `${m.lat},${m.lng}`).join('|')
    const { route, routeInfo, loading } = useRoute(markersKey, markers, mode)
    const normalizedRouteSource = String(routeInfo?.source || '').toLowerCase()
    const isStraightLine = normalizedRouteSource === 'straight-line' || normalizedRouteSource === 'cross-region'

    // 🧭 監聽外部時間軸卡片點擊聚焦廣播 (Click-to-Focus)
    useEffect(() => {
        const handleFocusActivity = (e: Event) => {
            const customEvent = e as CustomEvent<{ id: string; lat: number; lng: number; place?: string }>
            const { lat, lng, id, place } = customEvent.detail || {}
            if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return

            // 🛡️ 地圖生命週期防護：未就緒時跳過
            if (!mapRef.current) return

            try {
                // 平滑飛向目標景點
                mapRef.current.flyTo({
                    center: [lng, lat],
                    zoom: 16.5,
                    essential: true,
                    duration: 1200
                })

                // 標記高亮與 Popup
                const targetMarker = markers.find(m => m.id === id || (Math.abs(m.lat - lat) < 0.0001 && Math.abs(m.lng - lng) < 0.0001))
                if (targetMarker) {
                    setPopupInfo(targetMarker)
                } else if (place) {
                    setPopupInfo({
                        id,
                        lat,
                        lng,
                        place,
                        number: 0
                    })
                }
            } catch (err) {
                debugWarn("Failed to flyTo targeted activity:", err)
            }
        }

        window.addEventListener('tabidachi-focus-map-activity', handleFocusActivity)
        return () => window.removeEventListener('tabidachi-focus-map-activity', handleFocusActivity)
    }, [markers])

    // 🆕 Terra-Cognita: 切換圖層可見性
    const updateLayerVisibility = useCallback((isSatellite: boolean) => {
        const map = mapRef.current?.getMap()
        if (!map || !map.isStyleLoaded()) return

        const layers = map.getStyle()?.layers || []

        layers.forEach(layer => {
            const layerId = layer.id.toLowerCase()

            // 衛星模式：隱藏背景類圖層
            if (MAP_STYLES.LAYERS_HIDE_ON_SATELLITE.some(hide => layerId.includes(hide))) {
                map.setLayoutProperty(layer.id, 'visibility', isSatellite ? 'none' : 'visible')
            }

            // 衛星模式：調整道路透明度
            if (MAP_STYLES.LAYERS_TRANSPARENT_ON_SATELLITE.some(road => layerId.includes(road))) {
                if (layer.type === 'line') {
                    try {
                        map.setPaintProperty(
                            layer.id,
                            'line-opacity',
                            isSatellite ? MAP_STYLES.ROAD_OPACITY_ON_SATELLITE : 1
                        )
                    } catch {
                        // 某些圖層可能不支援此屬性
                    }
                }
            }
        })

        // 切換衛星圖層可見性
        if (map.getLayer('satellite-layer')) {
            map.setLayoutProperty('satellite-layer', 'visibility', isSatellite ? 'visible' : 'none')
        }
    }, [])

    // 模式切換時更新圖層
    useEffect(() => {
        if (mapLoaded) {
            updateLayerVisibility(mapMode === 'satellite')
        }
    }, [mapMode, mapLoaded, updateLayerVisibility])

    // 自動縮放到所有點 (只在初次載入時執行)
    const hasInitialized = useRef(false)

    const fitBounds = useCallback(() => {
        if (markers.length === 0 || !mapRef.current || !mapLoaded) return
        if (hasInitialized.current) return  // 🆕 只執行一次

        hasInitialized.current = true

        if (markers.length === 1) {
            mapRef.current.flyTo({
                center: [markers[0].lng, markers[0].lat],
                zoom: 15
            })
            return
        }

        const lngs = markers.map(m => m.lng)
        const lats = markers.map(m => m.lat)
        const bounds: LngLatBoundsLike = [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)]
        ]

        mapRef.current.fitBounds(bounds, { padding: 60, duration: 500 })
    }, [markers, mapLoaded])

    useEffect(() => {
        const timer = setTimeout(fitBounds, 100)
        return () => clearTimeout(timer)
    }, [fitBounds])

    // 🧭 羅盤正北歸零與全景置中 (與行程總覽完全相同邏輯)
    const handleCompassReset = useCallback((e: React.MouseEvent) => {
        e.stopPropagation()
        if (isTouring || isFlying) cancelFlight()
        const map = mapRef.current
        if (!map) return

        if (markers.length > 0) {
            const lngs = markers.map(m => m.lng)
            const lats = markers.map(m => m.lat)
            const bounds: LngLatBoundsLike = [
                [Math.min(...lngs), Math.min(...lats)],
                [Math.max(...lngs), Math.max(...lats)]
            ]
            map.fitBounds(bounds, { padding: 60, bearing: 0, pitch: 0, duration: 600 })
        } else {
            map.easeTo({ bearing: 0, pitch: 0, duration: 500 })
        }
    }, [isTouring, isFlying, cancelFlight, markers])

    // 🆕 地圖載入後添加衛星圖層（優先取 e?.target 以防 reuseMaps={true} 同步 ref === null）
    const handleMapLoad = useCallback((e?: MapEvent) => {
        setMapLoaded(true)

        const map = e?.target ?? mapRef.current?.getMap()
        if (!map) return

        syncMapLanguage(map, langRef.current)

        // 🆕 處理缺失的圖標（靜默替換為空圖片，避免 console 錯誤；WeakSet 防 reuseMaps 重複註冊）
        if (!STYLE_MISSING_BOUND_MAPS.has(map)) {
            STYLE_MISSING_BOUND_MAPS.add(map)
            map.on('styleimagemissing', (ev) => {
                const id = ev.id
                // 建立 1x1 透明圖片作為 fallback
                if (!map.hasImage(id)) {
                    map.addImage(id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) })
                }
            })
        }

        // 🏔️ Mapterhorn 3D DEM Terrain Elevation
        // ⚠️ 關鍵防禦：Mapterhorn 使用 Terrarium 編碼，必須明確宣告 encoding: 'terrarium'，否則 MapLibre 預設 mapbox 解碼會導致 Mt. Fuji 高程暴衝破 90 萬米！
        if (!map.getSource(MAP_STYLES.TERRAIN_3D.SOURCE_ID)) {
            map.addSource(MAP_STYLES.TERRAIN_3D.SOURCE_ID, {
                type: 'raster-dem',
                url: MAP_STYLES.TERRAIN_3D.URL,
                tileSize: MAP_STYLES.TERRAIN_3D.TILE_SIZE,
                encoding: 'terrarium'
            })
        }

        // 添加 Esri 衛星 Source
        if (!map.getSource('satellite')) {
            map.addSource('satellite', {
                type: 'raster',
                tiles: [MAP_STYLES.SATELLITE],
                tileSize: 256,
                attribution: '© Esri'
            })
        }

        // 添加衛星圖層 (最底層，預設隱藏)
        if (!map.getLayer('satellite-layer')) {
            const firstLayerId = map.getStyle()?.layers?.[0]?.id
            map.addLayer({
                id: 'satellite-layer',
                type: 'raster',
                source: 'satellite',
                layout: { visibility: 'none' },
                paint: { 'raster-opacity': 1 }
            }, firstLayerId)
        }

        // 找出文字標籤層的 ID (確保 3D 建築與軌跡插在文字下面)
        const layers = map.getStyle()?.layers || []
        const labelLayerId = layers.find(
            (layer) => layer.type === 'symbol' && 'layout' in layer && layer.layout?.['text-field']
        )?.id

        // 🆕 3D 建築層 (OpenMapTiles Schema)
        if (!map.getLayer('3d-buildings')) {

            map.addLayer({
                id: '3d-buildings',
                source: 'openmaptiles',
                'source-layer': 'building',
                filter: ['==', 'extrude', 'true'],
                type: 'fill-extrusion',
                minzoom: MAP_STYLES.BUILDING_3D.MIN_ZOOM,
                paint: {
                    'fill-extrusion-color': MAP_STYLES.BUILDING_3D.COLOR,
                    // 🆕 Terra-Cognita v3: PLOD Rendering (Progressive Level of Detail)
                    // Fix: Expected value to be of type number, but found null instead.
                    'fill-extrusion-height': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        MAP_STYLES.BUILDING_3D.MIN_ZOOM, 0,
                        MAP_STYLES.BUILDING_3D.MIN_ZOOM + 0.5, ['coalesce', ['get', 'render_height'], 0]
                    ],
                    'fill-extrusion-base': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        MAP_STYLES.BUILDING_3D.MIN_ZOOM, 0,
                        MAP_STYLES.BUILDING_3D.MIN_ZOOM + 0.5, ['coalesce', ['get', 'render_min_height'], 0]
                    ],
                    'fill-extrusion-opacity': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        MAP_STYLES.BUILDING_3D.MIN_ZOOM, 0,
                        MAP_STYLES.BUILDING_3D.MIN_ZOOM + 0.5, MAP_STYLES.BUILDING_3D.OPACITY
                    ]
                }
            }, labelLayerId)
        }

        // 📸 Mapillary Coverage Tiles (帶 token 的 Vector Tiles URL)
        if (MAPILLARY.TOKEN && !map.getSource('mapillary-coverage')) {
            map.addSource('mapillary-coverage', {
                type: 'vector',
                tiles: [MAPILLARY.TILES_URL],
                minzoom: MAPILLARY.COVERAGE_MIN_ZOOM,
                maxzoom: MAPILLARY.COVERAGE_MAX_ZOOM,
            })
        }

        // Mapillary 軌跡線 (綠色)
        if (MAPILLARY.TOKEN && !map.getLayer('mapillary-sequences')) {
            map.addLayer({
                id: 'mapillary-sequences',
                type: 'line',
                source: 'mapillary-coverage',
                'source-layer': 'sequence',
                layout: { visibility: 'none' },
                paint: {
                    'line-color': '#05CB63',
                    'line-width': 2,
                    'line-opacity': 0.7,
                }
            }, labelLayerId)
        }

        // Mapillary 影像點 (綠色圓點，zoom >= 14 才顯示)
        if (MAPILLARY.TOKEN && !map.getLayer('mapillary-images')) {
            map.addLayer({
                id: 'mapillary-images',
                type: 'circle',
                source: 'mapillary-coverage',
                'source-layer': 'image',
                minzoom: MAPILLARY.IMAGE_POINT_MIN_ZOOM,
                layout: { visibility: 'none' },
                paint: {
                    'circle-radius': 4,
                    'circle-color': '#05CB63',
                    'circle-stroke-width': 1,
                    'circle-stroke-color': '#fff',
                }
            }, labelLayerId)
        }

        // 🆕 POI Hover 游標優化 (移至 onLoad，直接接 map 並以 WeakSet 防止 reuseMaps 重複綁定)
        const updateCursor = (targetMap: typeof map) => {
            if (CURSOR_BOUND_MAPS.has(targetMap)) return
            CURSOR_BOUND_MAPS.add(targetMap)
            const poiLayers = targetMap.getStyle()?.layers
                ?.filter(l => l.id.includes('poi') || l.id.includes('label'))
                .map(l => l.id) || []

            poiLayers.forEach(layerId => {
                targetMap.on('mouseenter', layerId, () => {
                    targetMap.getCanvas().style.cursor = 'pointer'
                })
                targetMap.on('mouseleave', layerId, () => {
                    targetMap.getCanvas().style.cursor = ''
                })
            })
        }
        updateCursor(map)
    }, [])

    const handleStyleData = useCallback((e?: MapStyleDataEvent) => {
        const map = e?.target ?? mapRef.current?.getMap()
        if (map) {
            syncMapLanguage(map, langRef.current)
        }
    }, [])

    // 🏔️ 動態 3D 地形傾斜聯動 (當相機傾斜 pitch > 30° 時自動啟用 1.2 倍真實地貌，恢復小於 15° 時卸載歸零以維持 60 FPS)
    const handlePitchCheck = useCallback(() => {
        const map = mapRef.current?.getMap()
        if (!map || !map.getSource(MAP_STYLES.TERRAIN_3D.SOURCE_ID)) return
        const pitch = map.getPitch()
        const hasTerrain = Boolean(map.getTerrain())
        if (pitch >= MAP_STYLES.TERRAIN_3D.PITCH_TRIGGER_THRESHOLD && !hasTerrain) {
            map.setTerrain({
                source: MAP_STYLES.TERRAIN_3D.SOURCE_ID,
                exaggeration: MAP_STYLES.TERRAIN_3D.EXAGGERATION
            })
        } else if (pitch <= MAP_STYLES.TERRAIN_3D.PITCH_RELEASE_THRESHOLD && hasTerrain) {
            map.setTerrain(null)
        }
    }, [])

    // 🆕 2026 Logic: 統一地圖點擊處理 (Base Map POIs)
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
                // Vector tile feature ID 可能在 properties.id 或 feature.id
                const feat = mlyFeatures[0]
                const rawId = feat.properties?.id ?? feat.id
                const imageId = rawId ? String(rawId) : ''
                console.log('[Mapillary] Click green dot:', { rawId, imageId, properties: feat.properties })
                if (imageId) {
                    setMapillaryTarget({ imageId })
                    setMapillaryViewerOpen(true)
                    return  // 攔截，不繼續查 POI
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
                name: extractLocalizedFeatureName(props, lang, t('map_location_point')),
                type: String(props.class || props.subclass || props.type || 'place'),
                lat: coords[1],
                lng: coords[0],
                address: (props.address || props.addr_street || props['addr:full']) as string | undefined,
                phone: (props.phone || props['contact:phone']) as string | undefined,
                website: (props.website || props['contact:website']) as string | undefined,
                opening_hours: props.opening_hours as string | undefined
            }

            // 🆕 設置標記點（紅色大頭針）- 達成點選即出現大頭針需求
            setSearchResultMarker({ lat: poiData.lat, lng: poiData.lng, name: poiData.name })

            setSelectedPOI(poiData)
            setPoiDrawerOpen(true)
        }
    }, [t, lang, showMapillaryCoverage])

    // 🆕 2026 Logic: 處理地圖長按 (任意取點)
    const handleMapLongPress = useCallback((e: MapLayerMouseEvent) => {
        const { lng, lat } = e.lngLat

        const poiData: POIBasicData = {
            name: t('map_location_point'),
            type: 'place',
            lat: lat,
            lng: lng,
        }

        debugLog("📍 Long press at:", { lat, lng })

        // 設置標記點（紅色大頭針）
        setSearchResultMarker({ lat, lng, name: poiData.name })

        setSelectedPOI(poiData)
        setPoiDrawerOpen(true)
    }, [t])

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

        // 🆕 2026 修復：若移動超過 5 像素，判定為平移並鎖定狀態，取消長按計時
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

    // 🆕 MapLibre v6.11+ 原生觸控 contextmenu 支援：單指按下時重置平移鎖，不重複加 500ms timer；多指手勢立即上鎖防誤觸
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

    // 🆕 監聽地圖原生移動事件，一旦開始平移則鎖定狀態並取消計時
    const handleMapMoveStart = useCallback(() => {
        isMoveDetectedRef.current = true
        touchStartPosRef.current = null
        setIsMapMoving(true)
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current)
            longPressTimerRef.current = null
        }
    }, [])

    // 🆕 卸載時清理定時器
    useEffect(() => {
        return () => {
            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current)
        }
    }, [])

    // 🆕 即使沒有活動也顯示地圖 (優先順序: 活動 -> 當日地點 -> 台灣全景)
    const center = markers.length > 0
        ? { longitude: markers[0].lng, latitude: markers[0].lat }
        : dailyLoc
            ? { longitude: dailyLoc.lng, latitude: dailyLoc.lat }
            : { longitude: 120.9, latitude: 23.5 }  // 台灣中心點

    // 預設縮放等級：有活動時 zoom 13，無活動時 zoom 7 (顯示全台灣)
    const defaultZoom = markers.length > 0 || dailyLoc ? 13 : 7

    return (
        <div className="space-y-2">
            {/* 交通模式選擇器 + 底圖工具列 (現代流體毛玻璃膠囊) */}
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 mb-2">
                {/* 交通模式切換膠囊 */}
                <div className="flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/60 dark:border-slate-700/60 shadow-xs backdrop-blur-xs">
                    <button
                        type="button"
                        onClick={() => setMode('walk')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                            mode === 'walk'
                                ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs border border-slate-200/40 dark:border-slate-800'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-700/50'
                        }`}
                    >
                        <Footprints className="w-3.5 h-3.5" />
                        {t('map_walk')}
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode('drive')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                            mode === 'drive'
                                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs border border-slate-200/40 dark:border-slate-800'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-700/50'
                        }`}
                    >
                        <Car className="w-3.5 h-3.5" />
                        {t('map_drive')}
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode('transit')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                            mode === 'transit'
                                ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs border border-slate-200/40 dark:border-slate-800'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-700/50'
                        }`}
                    >
                        <Bus className="w-3.5 h-3.5" />
                        {t('map_transit')}
                    </button>
                </div>

                {/* 右側工具列 (路線資訊 badge + 底圖切換 + Mapillary 街景) */}
                <div className="flex items-center gap-1.5">
                    {routeInfo && (
                        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-100/80 dark:border-indigo-900/50 text-xs font-bold shadow-xs">
                            <span>
                                📏 {routeInfo.source === "cross-region"
                                    ? t('map_cross_region')
                                    : formatLocalizedRouteMetric(routeInfo.distance, lang)}
                            </span>
                            <span>
                                ⏱️ {routeInfo.source === "cross-region"
                                    ? t('map_includes_flight')
                                    : formatLocalizedRouteMetric(routeInfo.duration, lang)}
                            </span>
                            {loading && <span className="text-amber-500 animate-pulse">{t('map_loading')}</span>}
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={() => setMapMode(m => m === 'standard' ? 'satellite' : 'standard')}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer border ${
                            mapMode === 'satellite'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs'
                        }`}
                        title={mapMode === 'satellite' ? t('map_switch_standard') : t('map_switch_satellite')}
                    >
                        {mapMode === 'satellite' ? (
                            <><MapIcon className="w-3.5 h-3.5" /> {t('map_standard')}</>
                        ) : (
                            <><Satellite className="w-3.5 h-3.5" /> {t('map_satellite')}</>
                        )}
                    </button>
                    {/* 📸 Mapillary 街景覆蓋 toggle */}
                    {isMapillaryAvailable() && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowMapillaryCoverage(prev => {
                                    const next = !prev
                                    const map = mapRef.current?.getMap()
                                    if (map) {
                                        if (map.getLayer('mapillary-sequences')) {
                                            map.setLayoutProperty('mapillary-sequences', 'visibility', next ? 'visible' : 'none')
                                        }
                                        if (map.getLayer('mapillary-images')) {
                                            map.setLayoutProperty('mapillary-images', 'visibility', next ? 'visible' : 'none')
                                        }
                                    }
                                    return next
                                })
                            }}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer border ${
                                showMapillaryCoverage
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs'
                            }`}
                            title={t('mapillary_coverage')}
                        >
                            <Eye className="w-3.5 h-3.5" />
                            {t('mapillary_coverage')}
                        </button>
                    )}
                    {/* ✈️ 3D 航線巡航導覽 (Tour Mode) */}
                    {markers && markers.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                if (isTouring || isFlying) {
                                    cancelFlight()
                                } else {
                                    const validTourPois = (markers || [])
                                        .filter(it => Number.isFinite(it.lat) && Number.isFinite(it.lng) && it.lat !== 0 && it.lng !== 0)
                                        .map(it => ({
                                            lat: it.lat,
                                            lng: it.lng,
                                            name: it.place,
                                        }))

                                    if (validTourPois.length === 0) {
                                        toast.info(t('flyover_no_spots') || '目前沒有可導覽的景點')
                                        return
                                    }

                                    startTour(
                                        validTourPois,
                                        (poi) => {
                                            setMapillaryTarget({ lat: poi.lat, lng: poi.lng })
                                        },
                                        () => {
                                            toast.success(t('flyover_completed') || '🎉 本日行程導覽完畢')
                                        }
                                    )
                                }
                            }}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer border ${
                                isTouring
                                    ? 'bg-linear-to-r from-indigo-600 to-purple-600 text-white border-transparent shadow-xs animate-pulse'
                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs'
                            }`}
                            title={isTouring ? (t('flyover_stop') || '停止導覽') : (t('flyover_tour') || '3D 導覽')}
                        >
                            <Plane className={`w-3.5 h-3.5 ${isTouring ? 'animate-bounce' : ''}`} />
                            {isTouring ? (t('flyover_stop') || '停止導覽') : (t('flyover_tour') || '3D 導覽')}
                        </button>
                    )}
                </div>
            </div>

            {/* 地圖容器 - 全裝置統一加大 h-[480px] 向上調整為響應式 500~600px，防止捲動干擾 + 消除震動 */}
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm h-125 sm:h-135 lg:h-150 w-full z-0 relative overscroll-none isolate transform-gpu will-change-transform">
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
                    isTouring={isTouring}
                    isMapMoving={isMapMoving}
                />

                {/* 🔍 搜尋按鈕 (左下角) */}
                <button
                    onClick={() => setIsSearchOpen(true)}
                    className="absolute bottom-2 left-2 z-10 bg-white/90 backdrop-blur-md rounded-lg p-3 shadow-md hover:bg-white transition-all"
                    title={t('map_search')}
                >
                    <Search className="w-5 h-5 text-slate-600" />
                </button>

                {/* 🔍 搜尋 Overlay (底部展開) */}
                <AnimatePresence>
                    {isSearchOpen && (
                        <motion.div
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            transition={{ type: "spring", damping: 25, stiffness: 300 }}
                            className="absolute inset-x-0 bottom-0 z-20 bg-white rounded-t-2xl shadow-2xl flex flex-col"
                            style={{ height: isSearchMinimized ? "auto" : "85%" }}
                        >
                            {/* 🆕 拖曳手把 + 最小化切換 */}
                            <button
                                onClick={() => setIsSearchMinimized(!isSearchMinimized)}
                                className="w-full py-3 flex justify-center items-center gap-2 hover:bg-slate-100 transition-colors cursor-pointer group"
                                title={isSearchMinimized ? t('map_expand_search') : t('map_collapse_search')}
                            >
                                <div className="w-12 h-1.5 bg-slate-300 rounded-full group-hover:bg-slate-400 transition-colors" />
                                <span className="text-xs text-slate-400 group-hover:text-slate-600 transition-colors">
                                    {isSearchMinimized ? t('map_expand') : t('map_collapse')}
                                </span>
                            </button>
                            {/* 搜尋輸入區 */}
                            <div className="p-4 border-b shrink-0 flex gap-2">
                                <div className="relative flex-1">
                                    <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                                    <Input
                                        ref={inputRef}
                                        value={query}
                                        onChange={handleQueryChange}
                                        onCompositionStart={() => { isComposingRef.current = true }}
                                        onCompositionEnd={() => { setTimeout(() => { isComposingRef.current = false }, 0) }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                if (e.nativeEvent.isComposing || isComposingRef.current || e.nativeEvent.keyCode === 229) return
                                                if (results.length > 0 && !isTyping && !isSearching) {
                                                    flyTo(results[0])
                                                }
                                            }
                                        }}
                                        placeholder={t('map_search_placeholder')}
                                        className="h-9 pl-9 pr-8 text-base shadow-none border-slate-200 focus-visible:ring-1"
                                        onFocus={() => setIsSearchMinimized(false)}
                                    />
                                    {query && (
                                        <button
                                            onClick={() => {
                                                setSelectedQuery(null)
                                                setQuery("")
                                                setIsTyping(false)
                                                setResults([])
                                            }}
                                            className="absolute right-2 top-2.5 text-slate-400"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    )}
                                </div>
                                <button
                                    onClick={() => { setIsSearchOpen(false); setIsSearchMinimized(false); }}
                                    className="px-2 text-sm text-slate-500 font-medium"
                                >
                                    {t('cancel')}
                                </button>
                            </div>

                            {/* 結果列表 (四重軸向鎖定，防止水平溢位與連鎖捲動) */}
                            {!isSearchMinimized && (
                                <div
                                    className="flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none overscroll-y-contain touch-pan-y"
                                    style={{ touchAction: "pan-y" }}
                                >
                                    {/* 歷史 */}
                                    {query.length === 0 && history.length > 0 && (
                                        <>
                                            <div className="px-4 py-2 text-xs font-medium text-slate-400 uppercase bg-slate-50/50 flex justify-between items-center">
                                                <span>{t('map_recent_search')}</span>
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation()
                                                        if (confirm(t('map_clear_confirm'))) {
                                                            clearHistory()
                                                        }
                                                    }}
                                                    className="flex items-center gap-1 hover:text-red-500 transition-colors"
                                                    title={t('map_clear')}
                                                >
                                                    <Trash className="w-3 h-3" />
                                                    <span>{t('map_clear')}</span>
                                                </button>
                                            </div>
                                            {history.map((h, i) => (
                                                <button
                                                    key={i}
                                                    onClick={() => flyTo(h)}
                                                    className="w-full max-w-full min-w-0 overflow-hidden px-4 py-3 text-left hover:bg-slate-50 flex items-start gap-3 border-b border-slate-50"
                                                >
                                                    <Clock className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />
                                                    <span className="min-w-0 flex-1 text-sm wrap-break-word [word-break:break-word] whitespace-normal line-clamp-2 leading-snug">{h.name}</span>
                                                </button>
                                            ))}
                                        </>
                                    )}

                                    {/* 🆕 輸入中（debounce 期間）- 淡色提示 */}
                                    {isTyping && !isSearching && (
                                        <div className="px-4 py-4 flex items-center gap-2 text-slate-400">
                                            <div className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-pulse" />
                                            <span className="text-sm">{t('map_enter_query')}</span>
                                        </div>
                                    )}

                                    {/* 搜尋中（API 調用中）- Loading */}
                                    {isSearching && (
                                        <div className="px-4 py-6 flex items-center justify-center gap-2 text-indigo-500">
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                            <span className="text-sm">{t('map_searching')}</span>
                                        </div>
                                    )}

                                    {/* 🆕 統一搜尋完成狀態（排除未完成注音與剛點選結果重開狀態，避免誤閃「無結果」） */}
                                    {(() => {
                                        const hasIncompleteZhuyin = INCOMPLETE_ZHUYIN_RE.test(query)
                                        const searchDone = query.length >= 2 && !hasIncompleteZhuyin && selectedQuery !== query && !isTyping && !isSearching
                                        const showList = query.length >= 2 && !isTyping && results.length > 0
                                        const noResults = searchDone && results.length === 0

                                        return (
                                            <>
                                                {/* 結果（全量智慧排序顯示於可滾動容器，長地名自動換行不撐寬） */}
                                                {showList && results.map((r, i) => (
                                                    <button
                                                        key={r.osm_id ? `${r.osm_type || 'x'}-${r.osm_id}-${i}` : i}
                                                        onClick={() => flyTo(r)}
                                                        className="w-full max-w-full min-w-0 overflow-hidden px-4 py-3 text-left hover:bg-slate-50 flex items-start gap-3 border-b border-slate-50"
                                                    >
                                                        <MapPin className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />
                                                        <div className="min-w-0 flex-1">
                                                            <div className="text-sm font-medium wrap-break-word [word-break:break-word] whitespace-normal leading-snug">{r.name}</div>
                                                            {r.address && <div className="text-xs text-slate-500 wrap-break-word [word-break:break-word] whitespace-normal line-clamp-2 leading-snug">{r.address}</div>}
                                                            {(r.city || r.country) && !r.address && (
                                                                <div className="text-[11px] text-slate-400 wrap-break-word [word-break:break-word] whitespace-normal leading-snug">
                                                                    {[r.city, r.country].filter(Boolean).join(" · ")}
                                                                </div>
                                                            )}
                                                            {r._distKm != null && (
                                                                <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                                                                    <span className="bg-slate-100 px-1.5 py-0.5 rounded-md font-medium">
                                                                        📍 {r._distKm.toFixed(1)} km
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </button>
                                                ))}

                                                {/* 無結果提示 */}
                                                {noResults && (
                                                    <div className="px-4 py-4 text-center text-slate-500 text-sm">
                                                        {t('map_no_results', { query })}
                                                    </div>
                                                )}

                                                {/* AI 選項 - 暫時隱藏，保留程式碼供未來開發 */}
                                                {/* {searchDone && (
                                                    <button
                                                        onClick={handleAISearch}
                                                        disabled={aiSearching}
                                                        className="w-full px-4 py-4 text-left hover:bg-purple-50 flex items-center gap-3 text-sm border-t border-slate-100"
                                                    >
                                                        {aiSearching ? (
                                                            <>
                                                                <Loader2 className="w-4 h-4 text-purple-500 animate-spin" />
                                                                <span className="text-purple-600">正在詢問 AI...</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Sparkles className="w-4 h-4 text-purple-500" />
                                                                <span className="text-purple-600 font-medium">✨ 使用 AI 搜尋「{query}」</span>
                                                            </>
                                                        )}
                                                    </button>
                                                )} */}
                                            </>
                                        )
                                    })()}
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
                <Map
                    ref={bindMapRef}
                    reuseMaps={true}
                    initialViewState={{
                        longitude: center.longitude,
                        latitude: center.latitude,
                        zoom: defaultZoom
                    }}
                    style={{ width: "100%", height: "100%" }}
                    mapStyle={MAP_STYLES.VECTOR}
                    transformStyle={localizeOpenFreeMapStyle}
                    globalState={initialGlobalState}
                    onLoad={handleMapLoad}
                    onStyleData={handleStyleData}
                    onMoveStart={handleMapMoveStart}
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
                        // 防止點擊 UI 時觸發地圖點擊
                        if ((e.originalEvent.target as HTMLElement).closest('button')) return
                        handleMapClick(e)
                    }}
                    onContextMenu={(e) => {
                        // 🆕 2026 修復：僅在非觸控移動時允許觸發長按邏輯
                        e.originalEvent.preventDefault()
                        if (!isMoveDetectedRef.current) {
                            handleMapLongPress(e)
                        }
                    }}
                    attributionControl={false}
                    minZoom={1}
                    maxZoom={20}
                    projection="globe"
                >

                    <AttributionControl
                        customAttribution="© OpenStreetMap · © OpenFreeMap · © Esri"
                        position="bottom-right"
                        compact={true}
                    />

                    {/* 📍 用戶位置藍點標記 */}
                    {userLocation && (
                        <Marker
                            longitude={userLocation.lng}
                            latitude={userLocation.lat}
                            anchor="center"
                        >
                            <div className="relative">
                                {/* 外層脈動圓 */}
                                <div className="absolute -inset-3 bg-blue-400/30 rounded-full animate-ping" />
                                {/* 藍點 */}
                                <div className="w-4 h-4 bg-blue-500 border-2 border-white rounded-full shadow-lg" />
                            </div>
                        </Marker>
                    )}

                    {/* 路線繪製 */}
                    {route && (
                        <Source id="route" type="geojson" data={route}>
                            <Layer
                                id="route-line"
                                type="line"
                                paint={{
                                    "line-color": isStraightLine ? '#94a3b8' : routeColors[mode],
                                    "line-width": isStraightLine ? 3 : 5,
                                    "line-opacity": isStraightLine ? 0.6 : 0.8,
                                    "line-dasharray": isStraightLine || mode === 'transit' ? [2, 2] : [1, 0]
                                }}
                            />
                        </Source>
                    )}

                    {/* 🆕 2026 Stacked Deck Rendering Engine */}
                    {clusters.map((cluster, cIdx) => {
                        const isCluster = cluster.length > 1
                        const m = cluster[0] // 主標記
                        const isFirst = allMarkers.findIndex(am => am.id === m.id) === 0
                        const isLast = allMarkers.findIndex(am => am.id === m.id) === allMarkers.length - 1
                        const color = isCluster ? "#6366f1" : (isFirst ? "#22c55e" : isLast ? "#ef4444" : "#0f172a")

                        return (
                            <Marker
                                key={`cluster-${cIdx}-${m.id || cIdx}`}
                                longitude={m.lng}
                                latitude={m.lat}
                                anchor="bottom"
                                onClick={(e) => {
                                    e.originalEvent.stopPropagation()
                                    if (isCluster) {
                                        setSelectedPOI({
                                            name: t('map_cluster', { count: String(cluster.length) }),
                                            type: "cluster",
                                            lat: m.lat,
                                            lng: m.lng,
                                            address: cluster.map(item => `[${item.number}] ${item.place}`).join(' | '),
                                            // @ts-expect-error: Custom property for Clustering
                                            clusterItems: cluster
                                        })
                                        setPoiDrawerOpen(true)
                                    } else {
                                        setPopupInfo(m)
                                    }
                                }}
                            >
                                <div className="flex flex-col items-center group cursor-pointer relative">
                                    <AnimatePresence>
                                        {m.place && (
                                            <motion.div
                                                initial={{ opacity: 0, y: 5, scale: 0.9 }}
                                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                                exit={{ opacity: 0, scale: 0.8 }}
                                                className="mb-1.5 px-2 py-0.5 bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border border-white/60 dark:border-slate-800 rounded-full shadow-[0_2px_10px_rgba(0,0,0,0.1)] pointer-events-none z-20"
                                            >
                                                <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap block max-w-30 truncate">
                                                    {m.place} {isCluster && <span className="text-indigo-500 ml-1">(+{cluster.length - 1})</span>}
                                                </span>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>

                                    {/* 📍 IDENTITY PIN(S) */}
                                    <div className="relative h-7 w-7 flex items-center justify-center">
                                        {/* 🎨 [BACK] Stack Layers Visual Effect */}
                                        {isCluster && (
                                            <>
                                                <div className="absolute -top-0.75 left-0.75 w-6 h-6 rounded-full bg-slate-300 dark:bg-slate-700 border-2 border-white dark:border-slate-800 opacity-60 scale-95" />
                                                <div className="absolute top-[-1.5px] left-[1.5px] w-6 h-6 rounded-full bg-slate-400 dark:bg-slate-600 border-2 border-white dark:border-slate-800 opacity-80" />
                                            </>
                                        )}

                                        {/* 📍 [FRONT] Main Numeric Identity Pin */}
                                        <div
                                            className={cn(
                                                "relative z-10 transition-all duration-300",
                                                "group-hover:scale-125 group-hover:-translate-y-1 active:scale-95 shadow-xl",
                                                isCluster ? "ring-2 ring-indigo-500/30 rounded-full" : ""
                                            )}
                                            style={{
                                                backgroundColor: color,
                                                color: "white",
                                                width: 26,
                                                height: 26,
                                                borderRadius: "50%",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                fontWeight: "black",
                                                border: "2.5px solid white",
                                                boxShadow: isCluster ? "0 4px 15px rgba(99, 102, 241, 0.4)" : "0 4px 12px rgba(0,0,0,0.25)",
                                                fontSize: 11,
                                            }}
                                        >
                                            {isCluster ? `${m.number}..` : m.number}
                                            {/* Pin Pointer */}
                                            <div
                                                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-0 h-0"
                                                style={{
                                                    borderLeft: '4px solid transparent',
                                                    borderRight: '4px solid transparent',
                                                    borderTop: `6px solid ${color}`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </Marker>
                        )
                    })}

                    {/* 🔖 全局景點口袋庫釘選標記 (Pinned POI Markers) */}
                    {activePinnedPois.map((poi: POIItem) => (
                        <Marker
                            key={`pinned-poi-${poi.id}`}
                            longitude={poi.lng}
                            latitude={poi.lat}
                            anchor="bottom"
                            onClick={(e) => {
                                e.originalEvent.stopPropagation()
                                setSelectedPOI({
                                    name: poi.title,
                                    type: poi.category || "sightseeing",
                                    lat: poi.lat,
                                    lng: poi.lng,
                                    address: poi.address || poi.title,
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

                    {/* 🆕 搜尋結果標記（紅色大頭針） */}
                    {searchResultMarker && (
                        <Marker
                            longitude={searchResultMarker.lng}
                            latitude={searchResultMarker.lat}
                            anchor="bottom"
                        >
                            <div className="relative animate-bounce" style={{ animationDuration: '0.6s', animationIterationCount: 3 }}>
                                {/* 陰影 */}
                                <div
                                    className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-1 bg-black/30 rounded-full blur-sm"
                                />
                                {/* 大頭針 */}
                                <div className="relative">
                                    {/* 針體 */}
                                    <div
                                        className="w-8 h-8 bg-red-500 rounded-full border-3 border-white shadow-lg flex items-center justify-center"
                                        style={{
                                            boxShadow: '0 4px 12px rgba(239, 68, 68, 0.5), 0 2px 4px rgba(0,0,0,0.2)'
                                        }}
                                    >
                                        <div className="w-2 h-2 bg-white rounded-full" />
                                    </div>
                                    {/* 針尖 */}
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

                    {/* 🆕 街景視角同步標記 (視角扇形) */}
                    {streetViewLocation && mapillaryViewerOpen && (
                        <Marker
                            longitude={streetViewLocation.lng}
                            latitude={streetViewLocation.lat}
                            anchor="center"
                            style={{ pointerEvents: 'none' }} // 避免阻擋點擊
                        >
                            <div 
                                className="relative flex items-center justify-center transition-transform duration-300 ease-out"
                                style={{ transform: `rotate(${streetViewLocation.bearing}deg)` }}
                            >
                                {/* 視角扇形 (View Cone) SVG */}
                                <svg 
                                    width="80" 
                                    height="80" 
                                    viewBox="0 0 100 100" 
                                    fill="none" 
                                    xmlns="http://www.w3.org/2000/svg"
                                    className="absolute -top-8.75 opacity-70"
                                >
                                    <path d="M50 100 L10 0 C 30 -10, 70 -10, 90 0 Z" fill="url(#cone-gradient)" />
                                    <defs>
                                        <linearGradient id="cone-gradient" x1="50" y1="0" x2="50" y2="100" gradientUnits="userSpaceOnUse">
                                            <stop stopColor="#05CB63" stopOpacity="0.8"/>
                                            <stop offset="1" stopColor="#05CB63" stopOpacity="0"/>
                                        </linearGradient>
                                    </defs>
                                </svg>
                                {/* 中心點相機圖示 (綠色圓點) */}
                                <div className="w-5 h-5 bg-[#05CB63] border-2 border-white rounded-full shadow-md z-10 relative flex items-center justify-center">
                                    <div className="w-1.5 h-1.5 bg-white rounded-full"></div>
                                </div>
                            </div>
                        </Marker>
                    )}


                    {/* 彈出視窗 */}
                    {popupInfo && (
                        <Popup
                            longitude={popupInfo.lng}
                            latitude={popupInfo.lat}
                            anchor="bottom"
                            onClose={() => setPopupInfo(null)}
                            closeOnClick={false}
                        >
                            <div className="min-w-37.5 p-1">
                                <div className="font-bold text-sm">{popupInfo.number}. {popupInfo.place}</div>
                                {popupInfo.time && <div className="text-xs text-slate-500 mt-1">🕐 {popupInfo.time}</div>}
                                {popupInfo.desc && <div className="text-xs text-slate-600 mt-1">{popupInfo.desc}</div>}
                                <a
                                    href={`https://www.google.com/maps/dir/?api=1&destination=${popupInfo.lat},${popupInfo.lng}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block mt-2 text-xs text-blue-500 hover:underline"
                                >
                                    📍 {t('map_open_gmaps_nav')}
                                </a>

                                {/* 🆕 2026 Bridge: See More (Open Detail Drawer) */}
                                <button
                                    onClick={() => {
                                        const marker = popupInfo
                                        setSelectedPOI({
                                            name: marker.place || t('map_current_point'),
                                            type: marker.category || 'sightseeing',
                                            lat: marker.lat,
                                            lng: marker.lng,
                                            address: marker.desc || marker.memo,
                                            number: marker.number
                                        })
                                        setPoiDrawerOpen(true)
                                        setPopupInfo(null) // 關閉 Popup
                                    }}
                                    className="w-full mt-3 py-2 px-3 bg-indigo-50 text-indigo-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-indigo-100 transition-colors border border-indigo-100/50"
                                >
                                    <span>✨ {t('map_view_more')}</span>
                                </button>
                            </div>
                        </Popup>
                    )}
                </Map>

                {/* 🆕 POI Detail Drawer (Moved INSIDE container for Local Containment) */}
                <POIDetailDrawer
                    isOpen={poiDrawerOpen}
                    onClose={() => {
                        setPoiDrawerOpen(false)
                        setSearchResultMarker(null)
                    }}
                    poi={selectedPOI}
                    isInternal={true}
                    suggestedTime={(() => {
                        // 智慧時間計算：最後活動 +1.5 小時
                        if (activities.length > 0) {
                            const lastActivity = activities[activities.length - 1]
                            if (lastActivity.time) {
                                const [h, m] = lastActivity.time.split(":").map(Number)
                                const totalMinutes = h * 60 + m + 90
                                const newH = Math.min(23, Math.floor(totalMinutes / 60))
                                const newM = totalMinutes % 60
                                return `${newH.toString().padStart(2, "0")}:${newM.toString().padStart(2, "0")}`
                            }
                        }
                        return "10:00"
                    })()}
                    onAddToItinerary={(poi, time, aiSummary) => {
                        if (onAddPOI) {
                            const notes = aiSummary
                                ? `${aiSummary.summary}\n${t('map_must_try')}${aiSummary.must_try?.join(', ') || ''}`
                                : undefined
                            onAddPOI(poi, time, notes)
                        }
                        setSearchResultMarker(null)
                    }}
                    onSelectClusterItem={(item) => {
                        // 🧠 點擊群聚項目：聚焦地圖並顯示單點細節
                        mapRef.current?.flyTo({
                            center: [item.lng, item.lat],
                            zoom: 17,
                            duration: 1200
                        })

                        setSelectedPOI({
                            name: item.place,
                            type: item.category || 'sightseeing',
                            lat: item.lat,
                            lng: item.lng,
                            address: item.desc || item.notes,
                            number: item.number
                        })
                        // 注意：這裡不關閉 Drawer，而是切換它進入單點顯示模式 (POIDetailDrawer 內部會自動切換，因為 poi.type 不再是 'cluster')
                    }}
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
            </div>

            {/* 📸 Mapillary Street View Drawer — 必須在 overflow-hidden 容器外部 */}
            {/* MapLibre GL 的 transform 會建立 containing block，導致 fixed 定位失效 */}
            <MapillaryViewer
                isOpen={mapillaryViewerOpen}
                onClose={() => {
                    setMapillaryViewerOpen(false)
                    setStreetViewLocation(null) // 清除街景標記
                }}
                imageId={mapillaryTarget?.imageId}
                lat={mapillaryTarget?.lat}
                lng={mapillaryTarget?.lng}
                onPositionChange={(lat, lng, bearing) => {
                    setStreetViewLocation({ lat, lng, bearing })
                    // 平滑跟隨地圖 (Auto-pan)
                    if (mapRef.current) {
                        mapRef.current.easeTo({
                            center: [lng, lat],
                            duration: 300,
                            easing: (t) => t * (2 - t) // 簡單的 ease-out
                        })
                    }
                }}
            />
        </div >
    )
}
