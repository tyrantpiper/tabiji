"use client"

import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
    Plane, Hotel as HotelIcon, ShoppingBag, Bed, Save, Edit3, Clock, MapPin,
    ExternalLink, Phone, Wifi, Link as LinkIcon, Plus, Trash2, Info, Navigation2, Search, Loader2, ChevronRight
} from "lucide-react"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useLanguage } from "@/lib/LanguageContext"
import { ImageUpload } from "@/components/ui/image-upload"
import { cn, openExternalLink } from "@/lib/utils"
import { useTripContext } from "@/lib/trip-context"
import { TripSwitcher } from "@/components/trip-switcher"
import { toast } from "sonner"
import { COUNTRY_REGIONS } from "@/lib/constants"
import { tripsApi, geocodeApi } from "@/lib/api"
import { useHaptic, useTripDetail } from "@/lib/hooks"
import { saveTripSnapshot } from "@/lib/idb-storage"
import { broadcastTripEvent } from "@/lib/hooks/useTripRealtime"
import { FlightCard } from "./info/FlightCard"
import { BookingTab } from "./info/BookingTab"
import { buildTripContext } from "@/lib/affiliate-utils"
import { buildContextualPlatformUrl, resolveTripComCityId } from "@/lib/affiliate-config"
import { ContextualAffiliatePillRow, type ContextualAffiliateItem } from "@/components/affiliate/ContextualAffiliatePill"
import { extractCoordsFromUrl, isGoogleMapsShortlink, dedupeGeocodeResults } from "@/lib/location-utils"

// --- 🛡️ Step 1: Type Infrastructure ---
import type { FlightData as FlightSegment } from "./info/FlightCard"

const EMPTY_FLIGHT_SEGMENT: FlightSegment = {
    dep_date: "", arr_date: "", airline: "", code: "",
    dep_time: "", arr_time: "", dep_airport: "", arr_airport: "",
    seat: "", terminal: "", pnr: "",
    seats: [], terminals: [], pnrs: []
}

/**
 * 🛡️ Step 2: Safety Migration Gate
 * 無論讀到的是舊物件還是新陣列，都強制輸出為陣列，防止程式碼崩潰
 */
const normalizeFlights = (data: unknown, type: 'outbound' | 'inbound'): FlightSegment[] => {
    const defaultAirport = type === 'outbound' ? { dep: "TPE", arr: "NRT" } : { dep: "NRT", arr: "TPE" }
    const baseSegment = { ...EMPTY_FLIGHT_SEGMENT, dep_airport: defaultAirport.dep, arr_airport: defaultAirport.arr }

    if (!data) return [baseSegment]
    if (Array.isArray(data)) {
        return data.length > 0 ? data.map(s => ({ ...baseSegment, ...s })) : [baseSegment]
    }
    // 舊資料物件相容 (Legacy Object fallback)
    return [{ ...baseSegment, ...data }]
}

const DEFAULT_FLIGHTS = {
    outbound: normalizeFlights(null, 'outbound'),
    inbound: normalizeFlights(null, 'inbound')
}

const DEFAULT_HOTEL = {
    name: "", address: "", booking_id: "",
    check_in: "15:00", check_out: "11:00", phone: "",
    memo: "",
    image_url: "",
    link_url: "", // 🆕 v4.8: Primary website parity with itinerary
    hide_navigation: false, // 🆕 v4.9: 住宿也支援隱藏導航
    lat: null as number | null,
    lng: null as number | null,
    links: [] as { title: string, url: string }[]
}

// Type definitions 
type Hotel = typeof DEFAULT_HOTEL

interface PlaceSearchResult {
    name: string
    display_name?: string
    address?: string
    lat?: number
    lng?: number
    latitude?: number
    longitude?: number
    osm_id?: number | string
    osm_type?: string | null
}

export function InfoView({ isActive = true }: { isActive?: boolean } = {}) {
    const pendingRefreshRef = useRef(false)
    const { t, lang } = useLanguage()
    const { activeTripId, activeTrip, mutate: tripMutate, userId } = useTripContext()
    const haptic = useHaptic()
    const [isEditing, setIsEditing] = useState(false)

    // 🚀 SWR Hook for Caching & Sync
    const { trip: activeTripData, mutate: reloadTripDetail } = useTripDetail(activeTripId, userId)

    const [flights, setFlights] = useState(DEFAULT_FLIGHTS)
    const [hotels, setHotels] = useState<Hotel[]>([DEFAULT_HOTEL])

    const [detailOpen, setDetailOpen] = useState(false)
    const [currentHotelIdx, setCurrentHotelIdx] = useState<number | null>(null)
    const [innerEditing, setInnerEditing] = useState(false)
    const [tempHotel, setTempHotel] = useState<Hotel | null>(null)
    const preserveInnerDraftRef = useRef<{ tripId: string | null; hotelIdx: number | null } | null>(null)
    const isSavingInnerRef = useRef(false)
    const lastSyncedTripRef = useRef<{ tripId: string | null; data: unknown }>({ tripId: null, data: null })

    // 🔧 使用 ref 來追蹤當前索引，解決異步回調的閉包問題
    const currentHotelIdxRef = useRef<number | null>(null)
    currentHotelIdxRef.current = currentHotelIdx

    // 🏨 飯店地點搜尋狀態
    const [hotelSearchQuery, setHotelSearchQuery] = useState("")
    const hotelSearchComposingRef = useRef(false)
    const hotelSearchAbortRef = useRef<AbortController | null>(null)
    const hotelSearchSeqRef = useRef(0)
    const [hotelSearchCountry, setHotelSearchCountry] = useState("")

    useEffect(() => {
        return () => {
            hotelSearchAbortRef.current?.abort()
        }
    }, [])
    const [hotelSearchRegion, setHotelSearchRegion] = useState("")
    const [hotelSearchResults, setHotelSearchResults] = useState<PlaceSearchResult[]>([])
    const [isHotelSearching, setIsHotelSearching] = useState(false)
    const [searchingHotelIdx, setSearchingHotelIdx] = useState<number | null>(null)
    const [resolutionState, setResolutionState] = useState<{ idx: number | null, status: 'idle' | 'success' | 'fallback' | 'error' }>({ idx: null, status: 'idle' })
    const [isResolvingHotel, setIsResolvingHotel] = useState(false)
    const [flightTab, setFlightTab] = useState<'outbound' | 'inbound'>('outbound')
    const [activeSection, setActiveSection] = useState("flights")

    const tripAffiliateContext = useMemo(
        () => buildTripContext(activeTrip, activeTripData, lang as 'en' | 'zh'),
        [activeTrip, activeTripData, lang]
    )

    // Reset inner modal draft state cleanly whenever switching trips so drafts never leak across trips
    useEffect(() => {
        preserveInnerDraftRef.current = null
        isSavingInnerRef.current = false
        setInnerEditing(false)
        setDetailOpen(false)
        setTempHotel(null)
    }, [activeTripId])

    useEffect(() => {
        if (detailOpen && currentHotelIdx !== null) {
            const preserved = preserveInnerDraftRef.current
            if (preserved && preserved.tripId === activeTripId && preserved.hotelIdx === currentHotelIdx) {
                return
            }
            preserveInnerDraftRef.current = null
            setInnerEditing(false)
            setTempHotel(hotels[currentHotelIdx])
        } else {
            preserveInnerDraftRef.current = null
        }
    }, [detailOpen, currentHotelIdx, hotels, activeTripId])

    const handleSaveInner = async () => {
        if (!activeTripId || currentHotelIdx === null || !tempHotel || isSavingInnerRef.current) return
        isSavingInnerRef.current = true
        const prevHotels = [...hotels]
        const draftHotel = { ...tempHotel }
        const newHotels = [...hotels]
        newHotels[currentHotelIdx] = draftHotel
        preserveInnerDraftRef.current = { tripId: activeTripId, hotelIdx: currentHotelIdx }
        setHotels(newHotels)
        try {
            const ok = await handleSave(newHotels) // 👈 消除 React 非同步更新延遲
            if (ok) {
                preserveInnerDraftRef.current = null
                setInnerEditing(false)
                haptic.success()
            } else {
                // Rollback optimistic hotels state and keep inner editing open with draft preserved
                setHotels(prevHotels)
                setTempHotel(draftHotel)
                setInnerEditing(true)
                haptic.error()
            }
        } finally {
            isSavingInnerRef.current = false
        }
    }

    // 🔄 Sync SWR Data to Local State (Hybrid Mode)
    // Only update when switching trips or when activeTripData actually changes, NOT while editing
    // and NOT merely because isEditing/innerEditing returned to false after an offline-queued save!
    useEffect(() => {
        if (!activeTripId) {
            lastSyncedTripRef.current = { tripId: null, data: null }
            setFlights(DEFAULT_FLIGHTS)
            setHotels([DEFAULT_HOTEL])
            return
        }

        // If we are editing, don't overwrite user's work with background revalidations
        if (isEditing || innerEditing) return

        if (activeTripData) {
            if (
                lastSyncedTripRef.current.tripId === activeTripId &&
                lastSyncedTripRef.current.data === activeTripData
            ) {
                return
            }
            lastSyncedTripRef.current = { tripId: activeTripId, data: activeTripData }
            setFlights({
                outbound: normalizeFlights(activeTripData.flight_info?.outbound, 'outbound'),
                inbound: normalizeFlights(activeTripData.flight_info?.inbound, 'inbound')
            })
            const hData = activeTripData.hotel_info || {}
            const parsedHotels = (Array.isArray(hData) ? hData : (Object.keys(hData).length ? [hData] : [DEFAULT_HOTEL]))
                .map((h: Partial<Hotel>) => ({ ...DEFAULT_HOTEL, ...h }))
            setHotels(parsedHotels)
        }
    }, [activeTripData, activeTripId, isEditing, innerEditing])

    // ⚡ 監聽跨裝置航班/住宿協同廣播 (<10ms 鏡像感知與草稿保護)
    useEffect(() => {
        const handleCollab = (e: Event) => {
            const detail = (e as CustomEvent).detail
            if (detail?.event === "info:update") {
                // 🛡️ 草稿隔離防護：若正在編輯，禁止覆蓋並提示
                if (isEditing || innerEditing) {
                    toast.info("🔄 旅伴已更新航班住宿資訊（您正在編輯中，未覆蓋草稿）")
                    return
                }
                if (detail.flight_info) {
                    const fi = detail.flight_info as { outbound?: unknown[]; inbound?: unknown[] }
                    setFlights({
                        outbound: normalizeFlights(fi.outbound, 'outbound'),
                        inbound: normalizeFlights(fi.inbound, 'inbound')
                    })
                }
                if (detail.hotel_info) {
                    const hData = detail.hotel_info
                    const parsedHotels = (Array.isArray(hData) ? hData : (typeof hData === 'object' && hData && Object.keys(hData).length ? [hData] : [DEFAULT_HOTEL]))
                        .map((h: Partial<Hotel>) => ({ ...DEFAULT_HOTEL, ...h }))
                    setHotels(parsedHotels)
                }
            }
        }
        window.addEventListener("tabiji:collab-event", handleCollab)
        return () => window.removeEventListener("tabiji:collab-event", handleCollab)
    }, [isEditing, innerEditing])

    // 獨立的刷新函數供全域通知鈴鐺與 Tab Hub 使用
    const refreshInfo = useCallback(async () => {
        if (!activeTripId) return
        try {
            await reloadTripDetail() // 🔄 Check server
            await tripMutate() // 🔄 Refresh global context
        } catch (e) {
            console.error(e)
            throw e
        }
    }, [activeTripId, reloadTripDetail, tripMutate])

    // 🛡️ 換行程時重置背景待補刷標記
    useEffect(() => {
        pendingRefreshRef.current = false
    }, [activeTripId])

    // 🔔 全域重新整理事件監聽 (通知鈴鐺連動 + 定向分頁刷新；略過 session-restored；隱藏分頁採 dirty-flag)
    useEffect(() => {
        const executeRefresh = async () => {
            try {
                await refreshInfo()
            } catch (err) {
                console.warn("[GlobalRefresh] Handled gracefully in InfoView:", err)
            }
        }
        if (isActive && pendingRefreshRef.current) {
            pendingRefreshRef.current = false
            void executeRefresh()
        }
        const handleGlobalRefresh = async (e: Event) => {
            const source = (e as CustomEvent<{ source?: string }>)?.detail?.source
            if (source === "session-restored") return
            if (!isActive) {
                pendingRefreshRef.current = true
                return
            }
            await executeRefresh()
        }
        const handleScopedRefresh = async (e: Event) => {
            const target = (e as CustomEvent<{ target?: string }>)?.detail?.target
            if (target && target !== "info") return
            if (!isActive) {
                pendingRefreshRef.current = true
                return
            }
            await executeRefresh()
        }
        window.addEventListener('tabidachi-trigger-refresh', handleGlobalRefresh)
        window.addEventListener('refresh-active-view', handleScopedRefresh)
        return () => {
            window.removeEventListener('tabidachi-trigger-refresh', handleGlobalRefresh)
            window.removeEventListener('refresh-active-view', handleScopedRefresh)
        }
    }, [isActive, refreshInfo])

    const updateFlightSegment = (type: 'outbound' | 'inbound', index: number, field: string, value: string | string[]) => {
        setFlights(prev => {
            const newList = [...prev[type]]
            newList[index] = { ...newList[index], [field]: value }
            return { ...prev, [type]: newList }
        })
    }

    const addFlightSegment = (type: 'outbound' | 'inbound') => {
        haptic.tap()
        setFlights(prev => ({
            ...prev,
            [type]: [...prev[type], { ...EMPTY_FLIGHT_SEGMENT, dep_airport: type === 'outbound' ? "TPE" : "NRT", arr_airport: type === 'outbound' ? "NRT" : "TPE" }]
        }))
    }

    const removeFlightSegment = (type: 'outbound' | 'inbound', index: number) => {
        haptic.tap()
        if (confirm(t('confirm_delete'))) {
            haptic.success()
            setFlights(prev => {
                const newList = prev[type].filter((_, i) => i !== index)
                return { ...prev, [type]: newList.length ? newList : normalizeFlights(null, type) }
            })
        }
    }

    const handleSave = async (overrideHotels?: Hotel[], overrideFlights?: typeof DEFAULT_FLIGHTS): Promise<boolean> => {
        if (!activeTripId) return false
        const targetHotels = overrideHotels || hotels
        const targetFlights = overrideFlights || flights
        try {
            const userId = localStorage.getItem("user_uuid") || ""

            // 🧠 v4.5: Use standardized API with identity guard + offlineFetch
            const res = await tripsApi.updateInfo(activeTripId, {
                flight_info: targetFlights,
                hotel_info: targetHotels
            }, userId)

            toast.success("Done")
            setIsEditing(false)
            // 🧠 v4.5: Absolute Fidelity Protocol - Trigger detail revalidation before list mutate
            // Skip revalidation when offline-queued so optimistic edits are preserved;
            // isolate post-commit SWR refresh errors so a committed 200 OK save never triggers false rollback
            if (!res?.offline) {
                await reloadTripDetail().catch(() => {})
                await tripMutate().catch(() => {}) // 🔄 Refresh global context
            }

            // 🛡️ L0 快照同步寫入
            if (activeTripData) {
                saveTripSnapshot(activeTripId, {
                    ...activeTripData,
                    flight_info: targetFlights,
                    hotel_info: targetHotels
                })
            }

            // ⚡ 跨端協同廣播 (<10ms)
            if (!res?.offline) {
                await broadcastTripEvent(activeTripId, "info:update", {
                    flight_info: targetFlights,
                    hotel_info: targetHotels
                }).catch(() => {})
            }
            return true
        } catch (e) {
            console.error("Save failed:", e)
            toast.error("Save failed. Please check your connection or permissions.")
            await reloadTripDetail().catch(() => {})
            return false
        }
    }

    const updateHotel = (index: number, field: string, value: string | number | null | undefined | { title: string; url: string }[]) => {
        setHotels(prev => {
            const newHotels = [...prev]
            newHotels[index] = { ...newHotels[index], [field]: value }
            return newHotels
        })
    }

    // 🆕 批量更新多個欄位（避免競態條件）
    const updateHotelFields = (index: number, fields: Partial<Hotel>) => {
        setHotels(prev => {
            const newHotels = [...prev]
            newHotels[index] = { ...newHotels[index], ...fields }
            return newHotels
        })
    }
    const addHotel = () => setHotels([...hotels, DEFAULT_HOTEL])
    const removeHotel = (index: number) => {
        haptic.tap()
        if (confirm(t('confirm_delete'))) {
            haptic.success()
            const newList = hotels.filter((_, i) => i !== index)
            setHotels(newList.length ? newList : [DEFAULT_HOTEL])
        }
    }

    // 🔍 飯店地點搜尋
    const handleSearchHotelPlace = async (hotelIdx: number) => {
        const trimmed = hotelSearchQuery.trim()
        if (!trimmed || /[\u3100-\u312F\u31A0-\u31BF]/.test(trimmed)) return
        hotelSearchAbortRef.current?.abort()
        const controller = new AbortController()
        hotelSearchAbortRef.current = controller
        const seq = ++hotelSearchSeqRef.current
        setIsHotelSearching(true)
        setSearchingHotelIdx(hotelIdx)
        try {
            // 🧠 Sequential Hotel Bias (旅人軌跡：優先參考上一間飯店的位置)
            let biasLat: number | undefined
            let biasLng: number | undefined
            if (hotelIdx > 0 && hotels[hotelIdx - 1]?.lat && hotels[hotelIdx - 1]?.lng) {
                biasLat = hotels[hotelIdx - 1].lat!
                biasLng = hotels[hotelIdx - 1].lng!
            }

            // 🆕 使用結構化參數（取代字串拼接，省略 limit 回傳全量智慧排序結果）
            const data = await geocodeApi.search({
                query: trimmed,  // 純淨的搜尋字串
                tripTitle: activeTrip?.title,
                lat: biasLat,
                lng: biasLng,
                country: hotelSearchCountry || undefined,  // 🆕 結構化國家過濾
                region: hotelSearchRegion || undefined,    // 🆕 結構化區域過濾
                locale: lang,
                signal: controller.signal
            })
            if (seq !== hotelSearchSeqRef.current || controller.signal.aborted) return
            const rawResults: PlaceSearchResult[] = data.results || []
            const deduped = dedupeGeocodeResults(rawResults)
            setHotelSearchResults(deduped)
        } catch (e) {
            if (e instanceof Error && e.name === 'AbortError') return
            if (seq !== hotelSearchSeqRef.current) return
            console.error("Hotel search failed:", e)
            toast.error(t('info_search_failed'))
        } finally {
            if (seq === hotelSearchSeqRef.current && !controller.signal.aborted) {
                setIsHotelSearching(false)
            }
        }
    }

    // 🎯 選擇搜尋結果（使用批量更新避免競態條件）
    const handleSelectHotelPlace = (hotelIdx: number, place: PlaceSearchResult) => {
        // 一次更新所有欄位，避免 race condition
        updateHotelFields(hotelIdx, {
            address: place.name || place.display_name || '',
            lat: place.latitude || place.lat || null,
            lng: place.longitude || place.lng || null
        })
        setHotelSearchResults([])
        setHotelSearchQuery("")
        setSearchingHotelIdx(null)
        toast.success(t('info_selected', { name: place.name }))
    }

    // 🧠 Magic Resolve for Hotel links
    const handleResolveHotelLink = async (idx: number) => {
        const hotel = hotels[idx]
        if (!hotel?.link_url?.trim()) return

        const url = hotel.link_url.trim()
        haptic.tap()

        // Tier 1: Regex
        const extracted = extractCoordsFromUrl(url)
        if (extracted.lat && extracted.lng) {
            updateHotelFields(idx, { lat: extracted.lat, lng: extracted.lng })
            setResolutionState({ idx, status: 'success' })
            toast.success(t('info_coords_extracted'))
            return
        }

        // Tier 2: API
        if (isGoogleMapsShortlink(url)) {
            setIsResolvingHotel(true)
            setResolutionState({ idx, status: 'idle' })
            try {
                const result = await geocodeApi.resolveLink(url)
                if (result.success && result.lat && result.lng) {
                    updateHotelFields(idx, { lat: result.lat, lng: result.lng })
                    setResolutionState({ idx, status: result.method.includes('jit') ? 'fallback' : 'success' })
                    toast.success(result.method.includes('jit') ? t('info_resolved_by_name') : t('info_resolved_url'))
                } else {
                    setResolutionState({ idx, status: 'error' })
                    toast.error(t('info_resolve_failed'))
                }
            } catch {
                setResolutionState({ idx, status: 'error' })
            } finally {
                setIsResolvingHotel(false)
            }
        } else {
            toast.info(t('info_link_no_coords'))
        }
    }


    return (
        <div className="h-full bg-[#F6F5EE] dark:bg-[#121A18] overflow-y-auto overflow-x-hidden overscroll-y-contain overscroll-x-none">
            <div className="min-h-screen pb-32">
                {/* 🆕 Tabiji Breathing Header */}
                <div className="pt-10 pb-5 px-5 sm:px-8 w-full max-w-4xl lg:max-w-5xl mx-auto">
                    <div className="space-y-4">
                        <div className="flex justify-between items-start">
                            <div>
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#E56E25]/10 border border-[#E56E25]/20 text-[#E56E25] text-xs font-semibold tracking-wider mb-2">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#E56E25] animate-pulse" />
                                    tabiji・資訊
                                </div>
                                <h1 className="text-2xl font-bold tracking-tight text-[#1E2927] dark:text-[#E5EBEA]">{t('trip_info')}</h1>
                                <p className="text-xs text-[#0B3026]/70 dark:text-[#88A29A] mt-0.5">{t('trip_details')}</p>
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                            <TripSwitcher showPencil={false} className="bg-white/80 dark:bg-[#1E2927]/80 text-[#1E2927] dark:text-[#E5EBEA] border border-[#0B3026]/10 dark:border-white/10 hover:bg-white dark:hover:bg-[#1E2927] flex-1" />
                            <Button
                                variant={isEditing ? "default" : "outline"}
                                size="sm"
                                disabled={!activeTripId}
                                onClick={() => isEditing ? handleSave() : setIsEditing(true)}
                                className={cn(
                                    "shrink-0 h-10 px-4 rounded-xl font-semibold transition-all shadow-xs",
                                    isEditing ? "bg-[#0B3026] text-white hover:bg-[#0B3026]/90 dark:bg-[#164E40]" : "bg-white/80 dark:bg-[#1E2927]/80 text-[#1E2927] dark:text-[#E5EBEA] border border-[#0B3026]/10 dark:border-white/10 hover:bg-white dark:hover:bg-[#1E2927]"
                                )}
                            >
                                {isEditing ? <><Save className="w-4 h-4 mr-1.5" /> {t('save')}</> : <><Edit3 className="w-4 h-4 mr-1.5" /> {t('edit')}</>}
                            </Button>
                        </div>
                    </div>
                </div>

                <div className="w-full max-w-4xl lg:max-w-5xl mx-auto px-5 sm:px-8">
                    {!activeTripId ? (
                        <div className="text-center py-20 text-[#1E2927]/40 dark:text-[#88A29A]/40 border-2 border-dashed border-[#0B3026]/10 dark:border-white/10 rounded-2xl bg-white/60 dark:bg-[#1E2927]/40 mt-4">
                            <Info className="w-12 h-12 mx-auto mb-4 opacity-20" />
                            <p className="font-semibold text-sm">No trip selected</p>
                            <p className="text-xs mt-1">Please select or create a trip to view details.</p>
                        </div>
                    ) : (
                        <Tabs value={activeSection} onValueChange={setActiveSection} className="space-y-6">
                            {/* Segmented Sliding Tab Menu */}
                            <div className="grid grid-cols-3 bg-white/70 dark:bg-[#1E2927]/60 backdrop-blur-md shadow-sm rounded-2xl p-1.5 mb-6 border border-[#0B3026]/10 dark:border-white/10">
                                {[
                                    { value: 'flights', label: t('flight_details'), icon: Plane },
                                    { value: 'hotels', label: t('accommodation'), icon: HotelIcon },
                                    { value: 'booking', label: t('booking_center'), icon: ShoppingBag }
                                ].map((tab) => (
                                    <button
                                        key={tab.value}
                                        onClick={() => setActiveSection(tab.value)}
                                        className={cn(
                                            "relative z-10 py-3 px-1.5 sm:px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-300 flex items-center justify-center",
                                            activeSection === tab.value
                                                ? "text-white"
                                                : "text-[#1E2927]/60 hover:text-[#1E2927] dark:text-[#88A29A] dark:hover:text-[#E5EBEA]"
                                        )}
                                    >
                                        {activeSection === tab.value && (
                                            <motion.div
                                                layoutId="info-tab-indicator"
                                                className="absolute inset-0 bg-[#0B3026] dark:bg-[#164E40] shadow-sm rounded-xl -z-10"
                                                transition={{ type: "spring", stiffness: 400, damping: 30 }}
                                            />
                                        )}
                                        <div className="relative z-10 flex items-center justify-center gap-1.5 min-w-0">
                                            <tab.icon className="w-4 h-4 shrink-0" />
                                            <span className="truncate">{tab.label}</span>
                                        </div>
                                    </button>
                                ))}
                            </div>

                            <TabsContent value="flights" className="mt-0 focus-visible:ring-0">
                                <motion.section
                                    initial={{ opacity: 0, scale: 0.98 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ duration: 0.3 }}
                                >
                                    <div className="flex items-center gap-3 mb-6">
                                        <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center shadow-sm">
                                            <Plane className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                                        </div>
                                        <h2 className="text-xs font-bold text-[#1E2927]/80 dark:text-[#E5EBEA]/80 uppercase tracking-wider">
                                            {t('flight_details')}
                                        </h2>
                                    </div>

                                    {/* Flight Tabs with Sliding Indicator */}
                                    <div className="w-full">
                                        <div className="grid grid-cols-2 mb-4 bg-white/70 dark:bg-[#1E2927]/60 p-1 rounded-xl relative border border-[#0B3026]/10 dark:border-white/10 shadow-xs">
                                            {(['outbound', 'inbound'] as const).map((tab) => (
                                                <button
                                                    key={tab}
                                                    onClick={() => setFlightTab(tab)}
                                                    className={`relative z-10 py-2.5 px-4 rounded-lg text-xs font-bold transition-all ${flightTab === tab ? 'text-white' : 'text-[#1E2927]/60 hover:text-[#1E2927] dark:text-[#88A29A] dark:hover:text-[#E5EBEA]'}`}
                                                >
                                                    {flightTab === tab && (
                                                        <motion.div
                                                            layoutId="flight-tab-indicator"
                                                            className="absolute inset-0 bg-[#0B3026] dark:bg-[#164E40] rounded-lg shadow-sm -z-10"
                                                            transition={{ type: "spring", stiffness: 500, damping: 30 }}
                                                        />
                                                    )}
                                                    {tab === 'outbound' ? t('info_outbound_tab') : t('info_inbound_tab')}
                                                </button>
                                            ))}
                                        </div>
                                        <AnimatePresence mode="wait">
                                            <motion.div
                                                key={flightTab}
                                                initial={{ opacity: 0, x: flightTab === 'outbound' ? -10 : 10 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                exit={{ opacity: 0, x: flightTab === 'outbound' ? 10 : -10 }}
                                                transition={{ duration: 0.2 }}
                                                className="space-y-6"
                                            >
                                                {isEditing && (
                                                    <div className="flex justify-end mb-2">
                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => addFlightSegment(flightTab)}
                                                            className="h-9 px-4 text-xs font-bold text-blue-600 hover:bg-blue-50 bg-white rounded-xl border border-blue-100 shadow-sm transition-all hover:shadow-md active:scale-95"
                                                        >
                                                            <Plus className="w-3 h-3 mr-1.5" /> {t('add_flight_segment') || (flightTab === 'outbound' ? "Add Outbound" : "Add Inbound")}
                                                        </Button>
                                                    </div>
                                                )}

                                                {flights[flightTab].map((segment, idx) => {
                                                    const hasNonEmptyPnrs = Array.isArray(segment.pnrs) && segment.pnrs.some((p) => Boolean(p?.trim()))
                                                    const isEmptySegment =
                                                        !isEditing &&
                                                        !segment.airline?.trim() &&
                                                        !segment.code?.trim() &&
                                                        !segment.pnr?.trim() &&
                                                        !segment.dep_time?.trim() &&
                                                        !hasNonEmptyPnrs
                                                    const segDep = segment.dep_airport?.trim().toUpperCase() || ''
                                                    const segArr = segment.arr_airport?.trim().toUpperCase() || ''
                                                    const isUntouchedDefaultAirports =
                                                        (flightTab === 'outbound' && segDep === 'TPE' && segArr === 'NRT') ||
                                                        (flightTab === 'inbound' && segDep === 'NRT' && segArr === 'TPE')
                                                    const hasCustomSegRoute = !isUntouchedDefaultAirports && /^[A-Z]{3}$/.test(segDep) && /^[A-Z]{3}$/.test(segArr)
                                                    const baseOrigin = tripAffiliateContext.departureAirport || 'TPE'
                                                    const baseDest = tripAffiliateContext.arrivalAirport
                                                    const legDep = hasCustomSegRoute ? segDep : (flightTab === 'outbound' ? baseOrigin : baseDest)
                                                    const legArr = hasCustomSegRoute ? segArr : (flightTab === 'outbound' ? baseDest : baseOrigin)
                                                    const canSuggestFlight = isEmptySegment && !!legDep && !!legArr && legDep !== legArr
                                                    const flightLegCtx = canSuggestFlight
                                                        ? {
                                                            ...tripAffiliateContext,
                                                            departureAirport: legDep,
                                                            arrivalAirport: legArr,
                                                            checkinDate: flightTab === 'outbound'
                                                                ? tripAffiliateContext.checkinDate
                                                                : (tripAffiliateContext.checkoutDate || tripAffiliateContext.checkinDate),
                                                            checkoutDate: flightTab === 'outbound' ? tripAffiliateContext.checkoutDate : undefined,
                                                            lang: lang as 'en' | 'zh',
                                                        }
                                                        : null

                                                    return (
                                                    <div key={idx} className="relative group space-y-2">
                                                        {isEditing && (
                                                            <div className="absolute -top-3 -right-3 z-30 flex gap-2">
                                                                {flights[flightTab].length > 1 && (
                                                                    <button
                                                                        onClick={() => removeFlightSegment(flightTab, idx)}
                                                                        className="p-2 bg-red-500 text-white rounded-full shadow-lg hover:bg-red-600 transition-all active:scale-90"
                                                                        title={t('remove_segment')}
                                                                    >
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                        <div className="relative">
                                                            {flights[flightTab].length > 1 && (
                                                                <div className="absolute -left-2 top-8 -rotate-90 origin-left text-[9px] font-black text-slate-300 dark:text-slate-500 uppercase tracking-widest pointer-events-none">
                                                                    {t('leg') || "Leg"} {idx + 1}
                                                                </div>
                                                            )}
                                                            <FlightCard
                                                                data={segment}
                                                                isEditing={isEditing}
                                                                onChange={(f, v) => updateFlightSegment(flightTab, idx, f, v)}
                                                                onClear={() => {
                                                                    const baseAirport = flightTab === 'outbound' ? { dep: "TPE", arr: "NRT" } : { dep: "NRT", arr: "TPE" }
                                                                    updateFlightSegment(flightTab, idx, 'dep_date', '')
                                                                    updateFlightSegment(flightTab, idx, 'arr_date', '')
                                                                    updateFlightSegment(flightTab, idx, 'airline', '')
                                                                    updateFlightSegment(flightTab, idx, 'code', '')
                                                                    updateFlightSegment(flightTab, idx, 'dep_time', '')
                                                                    updateFlightSegment(flightTab, idx, 'arr_time', '')
                                                                    updateFlightSegment(flightTab, idx, 'dep_airport', baseAirport.dep)
                                                                    updateFlightSegment(flightTab, idx, 'arr_airport', baseAirport.arr)
                                                                    updateFlightSegment(flightTab, idx, 'pnrs', [])
                                                                    updateFlightSegment(flightTab, idx, 'seats', [])
                                                                    updateFlightSegment(flightTab, idx, 'terminals', [])
                                                                }}
                                                            />
                                                        </div>
                                                        {flightLegCtx && (
                                                            <div className="px-3 py-2 rounded-xl bg-white/80 dark:bg-[#1E2927]/70 border border-[#0B3026]/8 dark:border-white/10">
                                                                <ContextualAffiliatePillRow
                                                                    placement="empty_flight"
                                                                    compact
                                                                    hint={`${t('booking_ctx_empty_flight_hint')} (${legDep} → ${legArr})`}
                                                                    items={[
                                                                        {
                                                                            id: "tripcom_flight",
                                                                            emoji: "🌏",
                                                                            label: lang === "zh" ? "Trip.com 查機票" : "Trip.com Flights",
                                                                            url: buildContextualPlatformUrl("tripcom", { ...flightLegCtx, serviceType: "flight" }, "empty_flight"),
                                                                            accent: "sky",
                                                                        },
                                                                        {
                                                                            id: "aviasales",
                                                                            emoji: "✈️",
                                                                            label: lang === "zh" ? "Aviasales 比價" : "Aviasales",
                                                                            url: buildContextualPlatformUrl("aviasales", flightLegCtx, "empty_flight"),
                                                                            accent: "amber",
                                                                        },
                                                                    ]}
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                    )
                                                })}
                                            </motion.div>
                                        </AnimatePresence>
                                    </div>
                                </motion.section>
                            </TabsContent>

                            <TabsContent value="hotels" className="mt-0 focus-visible:ring-0">
                                <motion.section
                                    initial={{ opacity: 0, scale: 0.98 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ duration: 0.3 }}
                                >
                                    <div className="flex justify-between items-center mb-6">
                                        <div className="flex items-center gap-3">
                                            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center shadow-sm">
                                                <Bed className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                                            </div>
                                            <h2 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-[0.2em]">
                                                {t('accommodation')}
                                            </h2>
                                        </div>
                                        {isEditing && (
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={addHotel}
                                                className="h-9 px-4 text-xs font-bold text-indigo-600 hover:bg-indigo-50 bg-white rounded-xl border border-indigo-100 shadow-sm transition-all hover:shadow-md active:scale-95"
                                            >
                                                <Plus className="w-3 h-3 mr-1.5" /> {t('add_hotel')}
                                            </Button>
                                        )}
                                    </div>

                                    <div className="space-y-4">
                                        <motion.div
                                            initial="hidden"
                                            animate="visible"
                                            variants={{
                                                hidden: {},
                                                visible: {
                                                    transition: {
                                                        staggerChildren: 0.08,
                                                        delayChildren: 0.2
                                                    }
                                                }
                                            }}
                                        >
                                            <AnimatePresence mode="popLayout">
                                                {hotels.map((item, idx) => (
                                                    <motion.div
                                                        key={idx}
                                                        layout
                                                        initial={{ opacity: 0, y: 20, scale: 0.98 }}
                                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                                        exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
                                                        transition={{ duration: 0.35, ease: "easeOut" }}
                                                    >
                                                        <Card className="border-0 shadow-sm relative group overflow-hidden">
                                                            <div className="absolute left-0 top-0 bottom-0 w-1 bg-indigo-500" />
                                                            <CardContent className="p-4 pl-6">
                                                                {isEditing && (
                                                                    <button
                                                                        onClick={() => removeHotel(idx)}
                                                                        className="absolute top-3 right-3 z-10 p-3 bg-red-50/90 dark:bg-red-950/40 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-full transition-all active:scale-90 shadow-sm border border-red-100/50 touch-manipulation"
                                                                        aria-label={t('info_delete_hotel_aria')}
                                                                    >
                                                                        <Trash2 className="w-5 h-5" />
                                                                    </button>
                                                                )}

                                                                <div className="space-y-3">
                                                                    <div className="space-y-1">
                                                                        <Label className="text-[10px] text-slate-400 uppercase">Hotel Name</Label>
                                                                        <Input disabled={!isEditing} value={item.name} onChange={e => updateHotel(idx, 'name', e.target.value)} className={isEditing ? "bg-white dark:bg-slate-800 h-9" : "bg-transparent border-0 p-0 h-auto text-lg font-bold text-slate-800 dark:text-slate-100 shadow-none focus-visible:ring-0"} placeholder="Hotel name..." />
                                                                    </div>

                                                                    {/* 🆕 Primary Address Input - Moved to main card for direct access */}
                                                                    {isEditing && (
                                                                        <div className="space-y-1 bg-amber-50/50 dark:bg-amber-900/10 p-2 rounded-lg border border-amber-100/50 dark:border-amber-800/50">
                                                                            <div className="flex justify-between items-center mb-1">
                                                                                <Label className="text-[10px] text-amber-600 dark:text-amber-400 uppercase flex items-center gap-1.5 font-bold">
                                                                                    <MapPin className="w-3 h-3" /> {t('primary_address') || "Primary Address / Nav Link"}
                                                                                </Label>
                                                                                {resolutionState.idx === idx && (
                                                                                    <div className="flex items-center gap-1.5">
                                                                                        {isResolvingHotel && <Loader2 className="w-2.5 h-2.5 text-amber-500 animate-spin" />}
                                                                                        {!isResolvingHotel && resolutionState.status === 'success' && <div className="text-[8px] bg-green-500 text-white px-1 rounded-sm uppercase font-black">Link Pin</div>}
                                                                                        {!isResolvingHotel && resolutionState.status === 'fallback' && <div className="text-[8px] bg-amber-500 text-white px-1 rounded-sm uppercase font-black">AI PIN</div>}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                            <div className="flex gap-2">
                                                                                <Input
                                                                                    className="h-8 text-xs font-mono bg-white dark:bg-slate-900 border-amber-100/50 flex-1"
                                                                                    placeholder={t('primary_address_placeholder') || "Paste address or Google Maps link..."}
                                                                                    value={item.link_url || ""}
                                                                                    onChange={e => {
                                                                                        updateHotel(idx, 'link_url', e.target.value)
                                                                                        if (resolutionState.idx === idx) setResolutionState({ idx: null, status: 'idle' })
                                                                                    }}
                                                                                />
                                                                                <Button
                                                                                    size="sm"
                                                                                    variant="secondary"
                                                                                    disabled={isResolvingHotel || !item.link_url?.trim()}
                                                                                    onClick={() => handleResolveHotelLink(idx)}
                                                                                    className="h-8 px-3 bg-amber-100/80 hover:bg-amber-200 text-amber-700 border-none transition-all active:scale-95 text-[10px] font-bold"
                                                                                >
                                                                                    {isResolvingHotel && resolutionState.idx === idx ? <Loader2 className="w-3 h-3 animate-spin" /> : t('info_resolve_btn')}
                                                                                </Button>
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                    {/* Place Search - 全寬顯示 */}
                                                                    <div className="space-y-2">
                                                                        <Label className="text-[10px] text-slate-400 uppercase flex items-center gap-1">
                                                                            <MapPin className="w-3 h-3" /> Place
                                                                        </Label>
                                                                        {isEditing ? (
                                                                            <div className="space-y-2">
                                                                                <div className="flex gap-1">
                                                                                    <select
                                                                                        className="h-8 text-xs rounded-md border border-slate-200 bg-white px-2"
                                                                                        value={hotelSearchCountry}
                                                                                        onChange={e => { setHotelSearchCountry(e.target.value); setHotelSearchRegion("") }}
                                                                                    >
                                                                                        <option value="">🌍 Country</option>
                                                                                        <option value="Japan">🇯🇵 Japan</option>
                                                                                        <option value="Taiwan">🇹🇼 Taiwan</option>
                                                                                        <option value="South Korea">🇰🇷 Korea</option>
                                                                                        <option value="Thailand">🇹🇭 Thailand</option>
                                                                                        <option value="Hong Kong">🇭🇰 HK</option>
                                                                                        <option value="Singapore">🇸🇬 SG</option>
                                                                                    </select>
                                                                                    {hotelSearchCountry && COUNTRY_REGIONS[hotelSearchCountry] && (
                                                                                        <select
                                                                                            className="h-8 text-xs rounded-md border border-slate-200 bg-white px-2 flex-1"
                                                                                            value={hotelSearchRegion}
                                                                                            onChange={e => setHotelSearchRegion(e.target.value)}
                                                                                        >
                                                                                            <option value="">🏙️ Region</option>
                                                                                            {COUNTRY_REGIONS[hotelSearchCountry].map(r => (
                                                                                                <option key={r} value={r}>{r}</option>
                                                                                            ))}
                                                                                        </select>
                                                                                    )}
                                                                                </div>
                                                                                <div className="flex gap-1">
                                                                                    <Input
                                                                                        className="h-8 text-xs flex-1"
                                                                                        placeholder={t('info_search_hotel_ph')}
                                                                                        value={hotelSearchQuery}
                                                                                        onChange={e => setHotelSearchQuery(e.target.value)}
                                                                                        onCompositionStart={() => { hotelSearchComposingRef.current = true }}
                                                                                        onCompositionEnd={() => { setTimeout(() => { hotelSearchComposingRef.current = false }, 0) }}
                                                                                        onKeyDown={e => {
                                                                                            if (e.key === 'Enter') {
                                                                                                if (e.nativeEvent.isComposing || hotelSearchComposingRef.current || e.nativeEvent.keyCode === 229) return
                                                                                                handleSearchHotelPlace(idx)
                                                                                            }
                                                                                        }}
                                                                                    />
                                                                                    <Button
                                                                                        size="sm"
                                                                                        variant="outline"
                                                                                        className="h-8 px-2"
                                                                                        onClick={() => handleSearchHotelPlace(idx)}
                                                                                        disabled={isHotelSearching && searchingHotelIdx === idx}
                                                                                    >
                                                                                        {isHotelSearching && searchingHotelIdx === idx ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                                                                                    </Button>
                                                                                </div>
                                                                                {/* 搜尋結果 */}
                                                                                {searchingHotelIdx === idx && hotelSearchResults.length > 0 && (
                                                                                    <div
                                                                                        className="bg-slate-50 dark:bg-slate-800 rounded-lg p-2 space-y-1 max-h-56 overflow-y-auto overflow-x-hidden touch-pan-y overscroll-x-none overscroll-y-contain border border-slate-200 dark:border-slate-700"
                                                                                        style={{ touchAction: "pan-y" }}
                                                                                    >
                                                                                        {hotelSearchResults.map((place, pIdx) => (
                                                                                            <button
                                                                                                key={place.osm_id ? `${place.osm_type || 'x'}-${place.osm_id}-${pIdx}` : pIdx}
                                                                                                className="w-full max-w-full min-w-0 overflow-hidden text-left p-2 text-xs rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                                                                                                onClick={() => handleSelectHotelPlace(idx, place)}
                                                                                            >
                                                                                                <div className="font-bold text-slate-700 dark:text-slate-200 wrap-break-word [word-break:break-word] whitespace-normal leading-snug">{place.name}</div>
                                                                                                <div className="text-slate-400 text-[10px] wrap-break-word [word-break:break-word] whitespace-normal line-clamp-2 leading-snug">{place.display_name || place.address}</div>
                                                                                            </button>
                                                                                        ))}
                                                                                    </div>
                                                                                )}
                                                                                {/* 已選擇的地點 - 顯示商家名稱（不是經緯度）*/}
                                                                                {(item.address || (item.lat && item.lng)) && (
                                                                                    <div className="text-sm text-slate-700 bg-green-50 p-2.5 rounded-lg flex items-start gap-2 border border-green-200 min-w-0 overflow-hidden">
                                                                                        <MapPin className="w-4 h-4 mt-0.5 text-green-600 shrink-0" />
                                                                                        <span className="font-medium min-w-0 flex-1 wrap-break-word [word-break:break-word] whitespace-normal leading-snug">
                                                                                            {/* 優先顯示地址/名稱，沒有才顯示經緯度 */}
                                                                                            {item.address || item.name || `${item.lat?.toFixed(4)}, ${item.lng?.toFixed(4)}`}
                                                                                        </span>
                                                                                    </div>
                                                                                )}
                                                                                {/* 手動輸入經緯度 */}
                                                                                <div className="flex gap-2 items-center">
                                                                                    <span className="text-[10px] text-slate-400">📍 {t('info_manual_coords')}</span>
                                                                                    <Input
                                                                                        type="number"
                                                                                        step="any"
                                                                                        className="h-7 text-xs w-24 text-center font-mono"
                                                                                        placeholder={t('info_lat_ph')}
                                                                                        value={item.lat ?? ''}
                                                                                        onChange={e => updateHotel(idx, 'lat', e.target.value ? parseFloat(e.target.value) : null)}
                                                                                    />
                                                                                    <Input
                                                                                        type="number"
                                                                                        step="any"
                                                                                        className="h-7 text-xs w-24 text-center font-mono"
                                                                                        placeholder={t('info_lng_ph')}
                                                                                        value={item.lng ?? ''}
                                                                                        onChange={e => updateHotel(idx, 'lng', e.target.value ? parseFloat(e.target.value) : null)}
                                                                                    />
                                                                                </div>
                                                                            </div>
                                                                        ) : (
                                                                            <div className="flex items-center gap-2">
                                                                                {/* 非編輯模式：顯示商家名稱 */}
                                                                                {item.address || item.name ? (
                                                                                    <span className="text-sm text-slate-700 font-medium">{item.address || item.name}</span>
                                                                                ) : item.lat && item.lng ? (
                                                                                    <span className="text-sm text-slate-500">{item.lat.toFixed(4)}, {item.lng.toFixed(4)}</span>
                                                                                ) : (
                                                                                    <span className="text-sm text-slate-400 italic">{t('info_no_location')}</span>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </div>

                                                                    <div className="pt-2 border-t border-slate-200 mt-2 flex gap-2">
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="sm"
                                                                            className="flex-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 h-9 text-xs"
                                                                            onClick={() => { haptic.tap(); setCurrentHotelIdx(idx); setDetailOpen(true); }}
                                                                        >
                                                                            <Info className="w-3 h-3 mr-2" /> {t('details')}
                                                                        </Button>

                                                                        {/* 🆕 Website 按鈕 (Primary Link) */}
                                                                        {item.link_url && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    haptic.tap()
                                                                                    openExternalLink(item.link_url)
                                                                                }}
                                                                                className="flex items-center gap-1.5 px-3 h-9 text-xs bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-md transition-all active:scale-95 cursor-pointer"
                                                                            >
                                                                                <LinkIcon className="w-3.5 h-3.5" /> Site
                                                                            </button>
                                                                        )}

                                                                        {/* 🆕 導航開關按鈕 (尊重隱藏設定) */}
                                                                        {!item.hide_navigation && ((item.lat && item.lng) || item.address || item.name || item.link_url) ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    haptic.tap()
                                                                                    const navUrl = item.link_url?.startsWith('http')
                                                                                        ? item.link_url
                                                                                        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.link_url || item.address || item.name || '')}`
                                                                                    openExternalLink(navUrl)
                                                                                }}
                                                                                className="flex items-center gap-1.5 px-3 h-9 text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-md transition-all active:scale-95 cursor-pointer"
                                                                            >
                                                                                <Navigation2 className="w-3.5 h-3.5" /> Maps
                                                                            </button>
                                                                        ) : (
                                                                            <div className="flex items-center gap-1.5 px-3 h-9 text-xs bg-slate-100 text-slate-400 rounded-md opacity-60" title={t('info_no_location_title')}>
                                                                                <Navigation2 className="w-3.5 h-3.5" /> Maps
                                                                            </div>
                                                                        )}
                                                                    </div>

                                                                    {/* 🎯 情境直埋：住宿卡片未填名稱且非編輯模式時顯示（命中實測 cityId 或啟用備選平台時渲染，填完飯店名即消失） */}
                                                                    {!isEditing && !item.name?.trim() && (() => {
                                                                        const hasVerifiedCity = resolveTripComCityId(tripAffiliateContext.destination) !== undefined
                                                                        const hotelItems: ContextualAffiliateItem[] = []
                                                                        if (hasVerifiedCity) {
                                                                            hotelItems.push({
                                                                                id: "tripcom_hotel",
                                                                                emoji: "🌏",
                                                                                label: tripAffiliateContext.destination
                                                                                    ? (lang === "zh" ? `Trip.com 找${tripAffiliateContext.destination}飯店` : `Trip.com ${tripAffiliateContext.destination} Hotels`)
                                                                                    : (lang === "zh" ? "Trip.com 找飯店" : "Trip.com Hotels"),
                                                                                url: buildContextualPlatformUrl("tripcom", { ...tripAffiliateContext, serviceType: "hotel" }, "empty_hotel"),
                                                                                accent: "sky",
                                                                            })
                                                                        }
                                                                        const bookingUrl = buildContextualPlatformUrl("booking", tripAffiliateContext, "empty_hotel")
                                                                        if (bookingUrl) {
                                                                            hotelItems.push({
                                                                                id: "booking_hotel",
                                                                                emoji: "🛏️",
                                                                                label: "Booking.com",
                                                                                url: bookingUrl,
                                                                                accent: "emerald",
                                                                            })
                                                                        }
                                                                        const agodaUrl = buildContextualPlatformUrl("agoda", tripAffiliateContext, "empty_hotel")
                                                                        if (agodaUrl) {
                                                                            hotelItems.push({
                                                                                id: "agoda_hotel",
                                                                                emoji: "🏨",
                                                                                label: "Agoda",
                                                                                url: agodaUrl,
                                                                                accent: "orange",
                                                                            })
                                                                        }
                                                                        if (hotelItems.length === 0) return null
                                                                        return (
                                                                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                                                                                <ContextualAffiliatePillRow
                                                                                    placement="empty_hotel"
                                                                                    compact
                                                                                    hint={t("booking_ctx_empty_hotel_hint")}
                                                                                    items={hotelItems}
                                                                                />
                                                                            </div>
                                                                        )
                                                                    })()}
                                                                </div>
                                                            </CardContent>
                                                        </Card>
                                                    </motion.div>
                                                ))}
                                            </AnimatePresence>
                                        </motion.div>

                                        {/* 若所有住宿被清空 (hotels.length === 0) 且非編輯模式，同樣提供情境導購 */}
                                        {!isEditing && hotels.length === 0 && (() => {
                                            const hasVerifiedCity = resolveTripComCityId(tripAffiliateContext.destination) !== undefined
                                            const hotelItems: ContextualAffiliateItem[] = []
                                            if (hasVerifiedCity) {
                                                hotelItems.push({
                                                    id: "tripcom_hotel",
                                                    emoji: "🌏",
                                                    label: tripAffiliateContext.destination
                                                        ? (lang === "zh" ? `Trip.com 找${tripAffiliateContext.destination}飯店` : `Trip.com ${tripAffiliateContext.destination} Hotels`)
                                                        : (lang === "zh" ? "Trip.com 找飯店" : "Trip.com Hotels"),
                                                    url: buildContextualPlatformUrl("tripcom", { ...tripAffiliateContext, serviceType: "hotel" }, "empty_hotel"),
                                                    accent: "sky",
                                                })
                                            }
                                            const bookingUrl = buildContextualPlatformUrl("booking", tripAffiliateContext, "empty_hotel")
                                            if (bookingUrl) {
                                                hotelItems.push({ id: "booking_hotel", emoji: "🛏️", label: "Booking.com", url: bookingUrl, accent: "emerald" })
                                            }
                                            const agodaUrl = buildContextualPlatformUrl("agoda", tripAffiliateContext, "empty_hotel")
                                            if (agodaUrl) {
                                                hotelItems.push({ id: "agoda_hotel", emoji: "🏨", label: "Agoda", url: agodaUrl, accent: "orange" })
                                            }
                                            if (hotelItems.length === 0) return null
                                            return (
                                                <div className="p-3.5 rounded-2xl bg-white/80 dark:bg-[#1E2927]/70 border border-[#0B3026]/8 dark:border-white/10">
                                                    <ContextualAffiliatePillRow
                                                        placement="empty_hotel"
                                                        hint={t("booking_ctx_empty_hotel_hint")}
                                                        items={hotelItems}
                                                    />
                                                </div>
                                            )
                                        })()}
                                    </div>
                                </motion.section>
                            </TabsContent>

                            {/* 🛒 Booking Tab — Affiliate Monetization Hub */}
                            <TabsContent value="booking" className="mt-0 focus-visible:ring-0">
                                <motion.section
                                    initial={{ opacity: 0, scale: 0.98 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ duration: 0.3 }}
                                >
                                    <BookingTab
                                        key={activeTrip?.id || 'no-trip'}
                                        tripContext={tripAffiliateContext}
                                        lang={lang as 'en' | 'zh'}
                                    />
                                </motion.section>
                            </TabsContent>
                        </Tabs>
                    )}
                </div>

                <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
                    <DialogContent className="sm:max-w-md h-[90dvh] md:h-[85vh] flex flex-col p-0 gap-0 overflow-hidden rounded-t-[2.5rem] md:rounded-3xl border-0 shadow-2xl">
                        {currentHotelIdx !== null && hotels[currentHotelIdx] && (
                            <div className="relative h-full flex flex-col overflow-hidden">
                                {/* Premium Dialog Header */}
                                <div className="p-8 pb-4 bg-linear-to-b from-slate-50 to-white dark:from-slate-900 dark:to-slate-800 border-b border-slate-100 dark:border-slate-800 relative">
                                    <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 rounded-full blur-3xl -mr-16 -mt-16" />
                                    <DialogHeader>
                                        <div className="flex justify-between items-start">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2 mb-1">
                                                    <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center">
                                                        <Bed className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                                    </div>
                                                    <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">{t('accommodation')}</span>
                                                </div>
                                                <DialogTitle className="text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight">
                                                    {hotels[currentHotelIdx].name || t('untitled_hotel')}
                                                </DialogTitle>
                                                <p className="text-xs text-slate-400 font-medium flex items-center gap-1">
                                                    <MapPin className="w-3 h-3" /> {hotels[currentHotelIdx].address || "No address set"}
                                                </p>
                                                {hotels[currentHotelIdx].booking_id && (
                                                    <div className="mt-2 inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[9px] font-bold text-slate-500 uppercase">
                                                        #{hotels[currentHotelIdx].booking_id}
                                                    </div>
                                                )}
                                            </div>
                                            {!innerEditing && (
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="h-8 px-3 text-indigo-600 hover:bg-indigo-50 border border-indigo-100 rounded-full text-[10px] font-bold"
                                                    onClick={() => { haptic.tap(); setInnerEditing(true); }}
                                                >
                                                    <Edit3 className="w-3 h-3 mr-1" /> {t('edit')}
                                                </Button>
                                            )}
                                        </div>
                                        <DialogDescription className="sr-only">
                                            Hotel details view and management
                                        </DialogDescription>
                                    </DialogHeader>
                                </div>

                                <ScrollArea className="flex-1 bg-stone-50/50 dark:bg-slate-900/50">
                                    <div className="p-6 space-y-6 pb-24">
                                        {innerEditing && tempHotel ? (
                                            /* 📝 EDIT MODE */
                                            <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300">
                                                <div className="grid grid-cols-2 gap-3">
                                                    <div className="space-y-1.5">
                                                        <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">Check-In</Label>
                                                        <Input className="h-9 text-xs font-bold text-center" value={tempHotel.check_in} onChange={e => setTempHotel({ ...tempHotel, check_in: e.target.value })} />
                                                    </div>
                                                    <div className="space-y-1.5">
                                                        <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">Check-Out</Label>
                                                        <Input className="h-9 text-xs font-bold text-center" value={tempHotel.check_out} onChange={e => setTempHotel({ ...tempHotel, check_out: e.target.value })} />
                                                    </div>
                                                </div>

                                                <div className="space-y-1.5">
                                                    <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">Phone</Label>
                                                    <Input className="h-9 text-xs font-mono" value={tempHotel.phone} onChange={e => setTempHotel({ ...tempHotel, phone: e.target.value })} />
                                                </div>

                                                <div className="space-y-1.5">
                                                    <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">{t('booking_id')}</Label>
                                                    <Input className="h-9 text-xs font-mono" value={tempHotel.booking_id} onChange={e => setTempHotel({ ...tempHotel, booking_id: e.target.value })} />
                                                </div>


                                                <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-dashed border-slate-200">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-bold">Hide Navigation</Label>
                                                        <p className="text-[10px] text-slate-400">Remove Map button from main card</p>
                                                    </div>
                                                    <input
                                                        type="checkbox"
                                                        className="w-4 h-4 rounded border-slate-300"
                                                        checked={tempHotel.hide_navigation}
                                                        onChange={e => setTempHotel({ ...tempHotel, hide_navigation: e.target.checked })}
                                                    />
                                                </div>

                                                <div className="space-y-1.5">
                                                    <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">Memo</Label>
                                                    <Textarea className="min-h-30 text-sm leading-relaxed" value={tempHotel.memo} onChange={e => setTempHotel({ ...tempHotel, memo: e.target.value })} />
                                                </div>

                                                <div className="space-y-3">
                                                    <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">Reference Links</Label>
                                                    <div className="space-y-2">
                                                        {(tempHotel.links || []).map((link, i) => (
                                                            <div key={i} className="flex gap-2 p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200">
                                                                <Input className="h-7 text-[10px] w-1/3" placeholder="Title" value={link.title} onChange={e => {
                                                                    const newLinks = [...(tempHotel.links || [])]; newLinks[i].title = e.target.value; setTempHotel({ ...tempHotel, links: newLinks })
                                                                }} />
                                                                <Input className="h-7 text-[10px] flex-1" placeholder="URL" value={link.url} onChange={e => {
                                                                    const newLinks = [...(tempHotel.links || [])]; newLinks[i].url = e.target.value; setTempHotel({ ...tempHotel, links: newLinks })
                                                                }} />
                                                                <Button size="icon" variant="ghost" className="h-7 w-7 text-red-400" onClick={() => {
                                                                    setTempHotel({ ...tempHotel, links: (tempHotel.links || []).filter((_, idx) => idx !== i) })
                                                                }}><Trash2 className="w-3 h-3" /></Button>
                                                            </div>
                                                        ))}
                                                        <Button variant="outline" size="sm" className="w-full h-8 border-dashed text-[10px]" onClick={() => setTempHotel({ ...tempHotel, links: [...(tempHotel.links || []), { title: "", url: "" }] })}>
                                                            + Add Reference Link
                                                        </Button>
                                                    </div>
                                                </div>

                                                <div className="space-y-1.5 pt-2 border-t border-dashed border-slate-200">
                                                    <Label className="text-[10px] text-slate-400 uppercase font-bold ml-1">Booking Confirmation Photo</Label>
                                                    <ImageUpload
                                                        value={tempHotel.image_url}
                                                        onChange={(url) => setTempHotel({ ...tempHotel, image_url: url })}
                                                        onRemove={() => setTempHotel({ ...tempHotel, image_url: "" })}
                                                        folder="ryan_travel/hotels"
                                                    />
                                                </div>
                                            </div>
                                        ) : (
                                            /* ✨ IMMERSIVE VIEW MODE */
                                            <div className="space-y-6 animate-in fade-in duration-500">
                                                {/* Phone & Time Grid */}
                                                <div className="grid grid-cols-2 gap-4">
                                                    <div className="p-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 shadow-sm">
                                                        <span className="text-[10px] text-slate-400 uppercase font-black flex items-center gap-1.5 mb-2">
                                                            <Clock className="w-3 h-3" /> Schedule
                                                        </span>
                                                        <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                                            {hotels[currentHotelIdx].check_in} – {hotels[currentHotelIdx].check_out}
                                                        </div>
                                                    </div>
                                                    <div className="p-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 shadow-sm cursor-pointer active:scale-95 transition-transform"
                                                        onClick={() => { if (hotels[currentHotelIdx].phone) openExternalLink(`tel:${hotels[currentHotelIdx].phone}`) }}
                                                    >
                                                        <span className="text-[10px] text-slate-400 uppercase font-black flex items-center gap-1.5 mb-2">
                                                            <Phone className="w-3 h-3" /> Contact
                                                        </span>
                                                        <div className="text-sm font-bold text-indigo-600 dark:text-indigo-400 underline underline-offset-4">
                                                            {hotels[currentHotelIdx].phone || "Not set"}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Memo Section */}
                                                <div className="space-y-2">
                                                    <span className="text-[10px] text-slate-400 uppercase font-black flex items-center gap-1.5 ml-1">
                                                        <Wifi className="w-3 h-3" /> Memo & Instructions
                                                    </span>
                                                    <div className="p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 shadow-sm min-h-25 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                                        {hotels[currentHotelIdx].memo || "No special instructions..."}
                                                    </div>
                                                </div>

                                                {/* Confirmation Photo */}
                                                {hotels[currentHotelIdx].image_url && (
                                                    <div className="space-y-2">
                                                        <span className="text-[10px] text-slate-400 uppercase font-black flex items-center gap-1.5 ml-1">
                                                            <Info className="w-3 h-3" /> Confirmation Screenshot
                                                        </span>
                                                        <div className="rounded-2xl overflow-hidden border border-slate-100 dark:border-slate-800 shadow-md bg-slate-200 dark:bg-slate-700 aspect-video relative">
                                                            <Image
                                                                src={hotels[currentHotelIdx].image_url}
                                                                alt="Confirmation"
                                                                fill
                                                                unoptimized
                                                                className="object-cover"
                                                            />
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Secondary Links */}
                                                {(hotels[currentHotelIdx].links || []).length > 0 && (
                                                    <div className="space-y-2">
                                                        <span className="text-[10px] text-slate-400 uppercase font-black flex items-center gap-1.5 ml-1">
                                                            <LinkIcon className="w-3 h-3" /> Reference Resources
                                                        </span>
                                                        <div className="space-y-2">
                                                            {hotels[currentHotelIdx].links.map((link: { title: string; url: string }, i: number) => (
                                                                <button
                                                                    type="button"
                                                                    key={i}
                                                                    onClick={() => {
                                                                        haptic.tap()
                                                                        openExternalLink(link.url)
                                                                    }}
                                                                    className="w-full flex items-center justify-between p-3 bg-indigo-50/50 dark:bg-indigo-900/10 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl border border-indigo-100 dark:border-indigo-800 transition-colors text-left cursor-pointer"
                                                                >
                                                                    <div className="flex items-center gap-3">
                                                                        <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 flex items-center justify-center shadow-sm text-indigo-600 dark:text-indigo-400">
                                                                            <ExternalLink className="w-4 h-4" />
                                                                        </div>
                                                                        <span className="text-sm font-bold text-slate-700 dark:text-slate-200">{link.title || "Link"}</span>
                                                                    </div>
                                                                    <ChevronRight className="w-4 h-4 text-slate-300" />
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </ScrollArea>

                                <div className="absolute bottom-0 left-0 right-0 p-4 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 flex gap-3 z-20">
                                    {innerEditing ? (
                                        <>
                                            <Button variant="ghost" className="flex-1 h-11 rounded-xl" onClick={() => { haptic.tap(); preserveInnerDraftRef.current = null; setInnerEditing(false); if (currentHotelIdx !== null) setTempHotel(hotels[currentHotelIdx]); }}>Cancel</Button>
                                            <Button className="flex-1 h-11 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-lg" onClick={handleSaveInner}>Save Changes</Button>
                                        </>
                                    ) : (
                                        <>
                                            <Button variant="outline" className="flex-1 h-11 rounded-xl border-slate-200" onClick={() => setDetailOpen(false)}>Close</Button>
                                            {((hotels[currentHotelIdx].lat && hotels[currentHotelIdx].lng) || hotels[currentHotelIdx].address || hotels[currentHotelIdx].link_url) && (
                                                <Button className="flex-1 h-11 bg-slate-900 dark:bg-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-100 text-white rounded-xl shadow-lg"
                                                    onClick={() => {
                                                        const item = hotels[currentHotelIdx];
                                                        const url = item.link_url?.startsWith('http')
                                                            ? item.link_url
                                                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.link_url || item.address || item.name || '')}`;
                                                        openExternalLink(url);
                                                    }}
                                                >
                                                    <Navigation2 className="w-4 h-4 mr-2" /> Navigate Now
                                                </Button>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                    </DialogContent>
                </Dialog>
            </div >
        </div >
    )
}


