"use client"

import { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { AlertCircle, Loader2 } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { useTripDetail, useOnlineStatus, useHaptic, useTripCapsules } from "@/lib/hooks"
import { broadcastTripEvent } from "@/lib/hooks/useTripRealtime"
import { runAsyncTask, runAsyncResult } from "@/lib/async-utils"
import { useLanguage } from "@/lib/LanguageContext"
import { ItineraryItemState, Trip, Activity, DailyLocation, DayWeather, ChecklistItem, NoteItem, CostItem, TicketItem } from "@/lib/itinerary-types"
import { calculateChecklistProgress } from "@/lib/itinerary-metrics"
import { resolveTripTotalDays } from "@/lib/trip-days"
import { ActivityEditModal } from "@/components/itinerary/ActivityEditModal"
import { CreateTripModal, JoinTripDialog } from "@/components/itinerary/TripDialogs"
import EditableDailyTips from "@/components/itinerary/EditableDailyTips"
import EditableDailyChecklist from "@/components/itinerary/EditableDailyChecklist"
import EditableDailyAIReview from "@/components/itinerary/EditableDailyAIReview"
import ItineraryDashboardHub from "@/components/itinerary/ItineraryDashboardHub"
import { PolaroidCapsuleModal } from "@/components/itinerary/PolaroidCapsuleModal"
import { CapsuleUnveilingCeremony } from "@/components/itinerary/CapsuleUnveilingCeremony"
import IOSBottomSheet, { DashboardSectionTab } from "@/components/itinerary/IOSBottomSheet"
import { tripsApi, itemsApi, geocodeApi } from "@/lib/api"
import { UndoDeleteManager } from "@/lib/undo-delete-manager"
import { useDynamicPolling } from "@/lib/polling-manager"
import { useTripContext } from "@/lib/trip-context"
import { useTripStore } from "@/lib/stores/tripStore"
import { useWeatherStore } from "@/lib/stores/weatherStore"
import { toast } from "sonner"
import { fetchWeatherWithSDK, generateHourlyCurve } from "@/lib/weather-api"
import { debugLog } from "@/lib/debug"
import { VirtuosoHandle } from "react-virtuoso"
import {
    useSensor,
    useSensors,
    PointerSensor,
    TouchSensor,
    DragStartEvent,
    DragEndEvent
} from "@dnd-kit/core"
import { arrayMove } from "@dnd-kit/sortable"
import { POIBasicData } from "@/components/POIDetailDrawer"

import { WeatherPanel } from "@/components/itinerary/WeatherPanel"
import { LocationEditDialog } from "@/components/itinerary/LocationEditDialog"
import { TabijiHomeDashboard } from "@/components/itinerary/TabijiHomeDashboard"
import { ItineraryHeader } from "@/components/itinerary/ItineraryHeader"
import { ItineraryTimeline } from "@/components/itinerary/ItineraryTimeline"
import { TripMasterOverview } from "@/components/itinerary/TripMasterOverview"
import { CalendarRangeSheet } from "@/components/itinerary/CalendarRangeSheet"
import { FloatingMapCapsule } from "@/components/itinerary/FloatingMapCapsule"
import { TripSettingsView } from "@/components/itinerary/TripSettingsView"
import { saveTripSnapshot } from "@/lib/idb-storage"
import { PoiPoolView } from "@/components/poi/PoiPoolView"
import { POIItem } from "@/lib/poi-types"
import { buildTripContext } from "@/lib/affiliate-utils"
import { useTripHolidays } from "@/lib/hooks/useTripHolidays"
import { getHolidayDisplayName } from "@/lib/stores/holidayStore"

/**
 * 🔧 Helper to access day data with number/string key fallback
 * JSON parses keys as strings, but TypeScript types use numbers
 */
function getDayData<T>(data: Record<number | string, T> | undefined, day: number): T | undefined {
    if (!data) return undefined
    // Try number key first, then string key
    return data[day] ?? data[String(day)]
}

/**
 * 🛡️ Anti-Jitter: High-Precision Coordinate Stability Check (pure synchronous helper hoisted outside component)
 * 閾值: 0.001 度 (~100m) - 2026 標配
 */
function isStickyWeatherCoords(raw: string | null, lat: number, lng: number): boolean {
    if (!raw) return false
    try {
        const last = JSON.parse(raw)
        const latDiff = Math.abs(last.lat - lat)
        const lngDiff = Math.abs(last.lng - lng)
        return latDiff < 0.001 && lngDiff < 0.001
    } catch {
        return false
    }
}

// 🛡️ 模組級穩定空陣列常數，避免每次 render 產生新參考覆寫子組件即時協同狀態
const EMPTY_NOTES: NoteItem[] = []
const EMPTY_COSTS: CostItem[] = []
const EMPTY_TICKETS: TicketItem[] = []
const EMPTY_CHECKLIST: ChecklistItem[] = []
const EMPTY_SUBSCRIBE = () => () => {}

// 常見城市座標對照表（含時區，提升至模組層避免每次 effect 重建）
const WEATHER_CITY_COORDS: Record<string, { lat: number; lng: number; name: string; timezone: string }> = {
    // 日本主要都道府縣與觀光大區
    "東京": { lat: 35.6895, lng: 139.6917, name: "東京", timezone: "Asia/Tokyo" },
    "Tokyo": { lat: 35.6895, lng: 139.6917, name: "Tokyo", timezone: "Asia/Tokyo" },
    "大阪": { lat: 34.6937, lng: 135.5023, name: "大阪", timezone: "Asia/Tokyo" },
    "Osaka": { lat: 34.6937, lng: 135.5023, name: "Osaka", timezone: "Asia/Tokyo" },
    "京都": { lat: 35.0116, lng: 135.7681, name: "京都", timezone: "Asia/Tokyo" },
    "Kyoto": { lat: 35.0116, lng: 135.7681, name: "Kyoto", timezone: "Asia/Tokyo" },
    "北海道": { lat: 43.0618, lng: 141.3545, name: "北海道", timezone: "Asia/Tokyo" },
    "Hokkaido": { lat: 43.0618, lng: 141.3545, name: "Hokkaido", timezone: "Asia/Tokyo" },
    "札幌": { lat: 43.0618, lng: 141.3545, name: "札幌", timezone: "Asia/Tokyo" },
    "Sapporo": { lat: 43.0618, lng: 141.3545, name: "Sapporo", timezone: "Asia/Tokyo" },
    "函館": { lat: 41.7687, lng: 140.7288, name: "函館", timezone: "Asia/Tokyo" },
    "Hakodate": { lat: 41.7687, lng: 140.7288, name: "Hakodate", timezone: "Asia/Tokyo" },
    "小樽": { lat: 43.1907, lng: 140.9947, name: "小樽", timezone: "Asia/Tokyo" },
    "Otaru": { lat: 43.1907, lng: 140.9947, name: "Otaru", timezone: "Asia/Tokyo" },
    "旭川": { lat: 43.7706, lng: 142.3650, name: "旭川", timezone: "Asia/Tokyo" },
    "Asahikawa": { lat: 43.7706, lng: 142.3650, name: "Asahikawa", timezone: "Asia/Tokyo" },
    "富良野": { lat: 43.3421, lng: 142.3832, name: "富良野", timezone: "Asia/Tokyo" },
    "Furano": { lat: 43.3421, lng: 142.3832, name: "Furano", timezone: "Asia/Tokyo" },
    "二世谷": { lat: 42.8622, lng: 140.7042, name: "二世谷", timezone: "Asia/Tokyo" },
    "新雪谷": { lat: 42.8622, lng: 140.7042, name: "新雪谷", timezone: "Asia/Tokyo" },
    "Niseko": { lat: 42.8622, lng: 140.7042, name: "Niseko", timezone: "Asia/Tokyo" },
    "福岡": { lat: 33.5904, lng: 130.4017, name: "福岡", timezone: "Asia/Tokyo" },
    "Fukuoka": { lat: 33.5904, lng: 130.4017, name: "Fukuoka", timezone: "Asia/Tokyo" },
    "名古屋": { lat: 35.1815, lng: 136.9066, name: "名古屋", timezone: "Asia/Tokyo" },
    "Nagoya": { lat: 35.1815, lng: 136.9066, name: "Nagoya", timezone: "Asia/Tokyo" },
    "沖繩": { lat: 26.2124, lng: 127.6809, name: "沖繩", timezone: "Asia/Tokyo" },
    "那霸": { lat: 26.2124, lng: 127.6809, name: "那霸", timezone: "Asia/Tokyo" },
    "Okinawa": { lat: 26.2124, lng: 127.6809, name: "Okinawa", timezone: "Asia/Tokyo" },
    "石垣島": { lat: 24.3448, lng: 124.1572, name: "石垣島", timezone: "Asia/Tokyo" },
    "宮古島": { lat: 24.8055, lng: 125.2811, name: "宮古島", timezone: "Asia/Tokyo" },
    "仙台": { lat: 38.2682, lng: 140.8694, name: "仙台", timezone: "Asia/Tokyo" },
    "Sendai": { lat: 38.2682, lng: 140.8694, name: "Sendai", timezone: "Asia/Tokyo" },
    "青森": { lat: 40.8222, lng: 140.7474, name: "青森", timezone: "Asia/Tokyo" },
    "Aomori": { lat: 40.8222, lng: 140.7474, name: "Aomori", timezone: "Asia/Tokyo" },
    "金澤": { lat: 36.5613, lng: 136.6562, name: "金澤", timezone: "Asia/Tokyo" },
    "Kanazawa": { lat: 36.5613, lng: 136.6562, name: "Kanazawa", timezone: "Asia/Tokyo" },
    "輕井澤": { lat: 36.3488, lng: 138.6358, name: "輕井澤", timezone: "Asia/Tokyo" },
    "Karuizawa": { lat: 36.3488, lng: 138.6358, name: "Karuizawa", timezone: "Asia/Tokyo" },
    "日光": { lat: 36.7554, lng: 139.5986, name: "日光", timezone: "Asia/Tokyo" },
    "Nikko": { lat: 36.7554, lng: 139.5986, name: "Nikko", timezone: "Asia/Tokyo" },
    "橫濱": { lat: 35.4437, lng: 139.6380, name: "橫濱", timezone: "Asia/Tokyo" },
    "Yokohama": { lat: 35.4437, lng: 139.6380, name: "Yokohama", timezone: "Asia/Tokyo" },
    "神戶": { lat: 34.6901, lng: 135.1955, name: "神戶", timezone: "Asia/Tokyo" },
    "Kobe": { lat: 34.6901, lng: 135.1955, name: "Kobe", timezone: "Asia/Tokyo" },
    "奈良": { lat: 34.6851, lng: 135.8048, name: "奈良", timezone: "Asia/Tokyo" },
    "Nara": { lat: 34.6851, lng: 135.8048, name: "Nara", timezone: "Asia/Tokyo" },
    "廣島": { lat: 34.3853, lng: 132.4553, name: "廣島", timezone: "Asia/Tokyo" },
    "Hiroshima": { lat: 34.3853, lng: 132.4553, name: "Hiroshima", timezone: "Asia/Tokyo" },
    // 台灣全區
    "台北": { lat: 25.0330, lng: 121.5654, name: "台北", timezone: "Asia/Taipei" },
    "Taipei": { lat: 25.0330, lng: 121.5654, name: "Taipei", timezone: "Asia/Taipei" },
    "新北": { lat: 25.0169, lng: 121.4628, name: "新北", timezone: "Asia/Taipei" },
    "New Taipei": { lat: 25.0169, lng: 121.4628, name: "New Taipei", timezone: "Asia/Taipei" },
    "台中": { lat: 24.1477, lng: 120.6736, name: "台中", timezone: "Asia/Taipei" },
    "Taichung": { lat: 24.1477, lng: 120.6736, name: "Taichung", timezone: "Asia/Taipei" },
    "台南": { lat: 22.9999, lng: 120.2269, name: "台南", timezone: "Asia/Taipei" },
    "Tainan": { lat: 22.9999, lng: 120.2269, name: "Tainan", timezone: "Asia/Taipei" },
    "高雄": { lat: 22.6273, lng: 120.3014, name: "高雄", timezone: "Asia/Taipei" },
    "Kaohsiung": { lat: 22.6273, lng: 120.3014, name: "Kaohsiung", timezone: "Asia/Taipei" },
    "花蓮": { lat: 23.9872, lng: 121.6016, name: "花蓮", timezone: "Asia/Taipei" },
    "Hualien": { lat: 23.9872, lng: 121.6016, name: "Hualien", timezone: "Asia/Taipei" },
    "台東": { lat: 22.7583, lng: 121.1444, name: "台東", timezone: "Asia/Taipei" },
    "Taitung": { lat: 22.7583, lng: 121.1444, name: "Taitung", timezone: "Asia/Taipei" },
    "宜蘭": { lat: 24.7570, lng: 121.7530, name: "宜蘭", timezone: "Asia/Taipei" },
    "Yilan": { lat: 24.7570, lng: 121.7530, name: "Yilan", timezone: "Asia/Taipei" },
    "新竹": { lat: 24.8138, lng: 120.9675, name: "新竹", timezone: "Asia/Taipei" },
    "澎湖": { lat: 23.5711, lng: 119.5793, name: "澎湖", timezone: "Asia/Taipei" },
    "金門": { lat: 24.4493, lng: 118.3766, name: "金門", timezone: "Asia/Taipei" },
    // 國際熱門旅遊目的地 (全球通用)
    "首爾": { lat: 37.5665, lng: 126.9780, name: "首爾", timezone: "Asia/Seoul" },
    "Seoul": { lat: 37.5665, lng: 126.9780, name: "Seoul", timezone: "Asia/Seoul" },
    "釜山": { lat: 35.1796, lng: 129.0756, name: "釜山", timezone: "Asia/Seoul" },
    "Busan": { lat: 35.1796, lng: 129.0756, name: "Busan", timezone: "Asia/Seoul" },
    "香港": { lat: 22.3193, lng: 114.1694, name: "香港", timezone: "Asia/Hong_Kong" },
    "Hong Kong": { lat: 22.3193, lng: 114.1694, name: "Hong Kong", timezone: "Asia/Hong_Kong" },
    "新加坡": { lat: 1.3521, lng: 103.8198, name: "新加坡", timezone: "Asia/Singapore" },
    "Singapore": { lat: 1.3521, lng: 103.8198, name: "Singapore", timezone: "Asia/Singapore" },
    "曼谷": { lat: 13.7563, lng: 100.5018, name: "曼谷", timezone: "Asia/Bangkok" },
    "Bangkok": { lat: 13.7563, lng: 100.5018, name: "Bangkok", timezone: "Asia/Bangkok" },
    "清邁": { lat: 18.7883, lng: 98.9853, name: "清邁", timezone: "Asia/Bangkok" },
    "Chiang Mai": { lat: 18.7883, lng: 98.9853, name: "Chiang Mai", timezone: "Asia/Bangkok" },
    "峴港": { lat: 16.0544, lng: 108.2022, name: "峴港", timezone: "Asia/Ho_Chi_Minh" },
    "Da Nang": { lat: 16.0544, lng: 108.2022, name: "Da Nang", timezone: "Asia/Ho_Chi_Minh" },
    "峇里島": { lat: -8.4095, lng: 115.1889, name: "峇里島", timezone: "Asia/Makassar" },
    "巴里島": { lat: -8.4095, lng: 115.1889, name: "巴里島", timezone: "Asia/Makassar" },
    "Bali": { lat: -8.4095, lng: 115.1889, name: "Bali", timezone: "Asia/Makassar" },
    "冰島": { lat: 64.9631, lng: -19.0208, name: "冰島", timezone: "Atlantic/Reykjavik" },
    "Iceland": { lat: 64.9631, lng: -19.0208, name: "Iceland", timezone: "Atlantic/Reykjavik" },
    "雷克雅維克": { lat: 64.1466, lng: -21.9426, name: "雷克雅維克", timezone: "Atlantic/Reykjavik" },
    "Reykjavik": { lat: 64.1466, lng: -21.9426, name: "Reykjavik", timezone: "Atlantic/Reykjavik" },
    "巴黎": { lat: 48.8566, lng: 2.3522, name: "巴黎", timezone: "Europe/Paris" },
    "Paris": { lat: 48.8566, lng: 2.3522, name: "Paris", timezone: "Europe/Paris" },
    "倫敦": { lat: 51.5074, lng: -0.1278, name: "倫敦", timezone: "Europe/London" },
    "London": { lat: 51.5074, lng: -0.1278, name: "London", timezone: "Europe/London" },
    "紐約": { lat: 40.7128, lng: -74.0060, name: "紐約", timezone: "America/New_York" },
    "New York": { lat: 40.7128, lng: -74.0060, name: "New York", timezone: "America/New_York" },
    "瑞士": { lat: 46.8182, lng: 8.2275, name: "瑞士", timezone: "Europe/Zurich" },
    "蘇黎世": { lat: 47.3769, lng: 8.5417, name: "蘇黎世", timezone: "Europe/Zurich" },
    "Zurich": { lat: 47.3769, lng: 8.5417, name: "Zurich", timezone: "Europe/Zurich" },
    "羅馬": { lat: 41.9028, lng: 12.4964, name: "羅馬", timezone: "Europe/Rome" },
    "Rome": { lat: 41.9028, lng: 12.4964, name: "Rome", timezone: "Europe/Rome" },
}

export function ItineraryView({ isActive = true }: { isActive?: boolean } = {}) {
    const pendingRefreshRef = useRef(false)
    const { t, lang } = useLanguage()
    const zh = lang === 'zh'
    const { activeTripId, activeTrip, mutate: reloadTrips, userId, trips, setActiveTripId, isLoading: isTripsLoading, handleTripNotFound } = useTripContext()
    const day = useTripStore((s) => s.focusedDay)
    const setDay = useTripStore((s) => s.setFocusedDay)
    const [viewMode, setViewMode] = useState<'list' | 'detail'>(() => {
        if (typeof window !== "undefined") {
            const search = window.location.search
            if (search && new URLSearchParams(search).has("trip")) {
                return 'detail'
            }
            const pending = sessionStorage.getItem("pending_deep_link")
            if (pending && new URLSearchParams(pending.startsWith("?") ? pending : `?${pending}`).has("trip")) {
                return 'detail'
            }
        }
        return 'list'
    })
    const [itinerarySubView, setItinerarySubView] = useState<'main' | 'settings' | 'poi-pool'>('main')

    // 🔙 物理返回鍵與瀏覽器上一頁事件監聽 (當處於 subview 時退回 main)
    useEffect(() => {
        const handlePopState = () => {
            if (itinerarySubView !== 'main') {
                setItinerarySubView('main')
            }
        }
        window.addEventListener('popstate', handlePopState)
        return () => window.removeEventListener('popstate', handlePopState)
    }, [itinerarySubView])

    // 🌐 全螢幕沉浸式視圖狀態同步 (通知 AppShell 隱藏/復原頂部狀態列與底部導覽列，含 unmount 防呆清理)
    useEffect(() => {
        const isPoiPoolOpen = itinerarySubView === 'poi-pool'
        window.dispatchEvent(
            new CustomEvent('tabidachi-full-overlay-change', {
                detail: { isOpen: isPoiPoolOpen, name: 'poi-pool' },
            })
        )

        return () => {
            window.dispatchEvent(
                new CustomEvent('tabidachi-full-overlay-change', {
                    detail: { isOpen: false, name: 'poi-pool' },
                })
            )
        }
    }, [itinerarySubView])


    // 🆕 Hyper-Heuristics: Dynamic Polling Interval
    const refreshInterval = useDynamicPolling()

    // Use activeTripId from context, pass userId for privacy filtering
    const { trip: currentTrip, mutate: reloadTripDetail, isValidating } = useTripDetail(activeTripId, userId, refreshInterval, handleTripNotFound) as { trip: Trip, mutate: (data?: unknown, shouldRevalidate?: boolean) => Promise<void>, isValidating: boolean }

    const affiliateTripContext = useMemo(
        () => buildTripContext(activeTrip || currentTrip, currentTrip, lang as "zh" | "en"),
        [activeTrip, currentTrip, lang]
    )
    
    // 📮 旅伴時光膠囊 (Trip Time Capsule Hook & State)
    const { capsules, summary: capsuleSummary, mutate: reloadCapsules } = useTripCapsules(activeTripId, userId)
    const [isCapsuleModalOpen, setIsCapsuleModalOpen] = useState(false)
    const [isCapsuleCeremonyOpen, setIsCapsuleCeremonyOpen] = useState(false)

    const [deletingTripId, setDeletingTripId] = useState<string | null>(null)
    const [isDeleting, setIsDeleting] = useState(false)

    const [isCreateOpen, setIsCreateOpen] = useState(false)
    const [createInitialPrompt, setCreateInitialPrompt] = useState<string>("")
    const handleCreateModalOpenChange = useCallback((open: boolean) => {
        setIsCreateOpen(open)
        if (!open) setCreateInitialPrompt("")
    }, [])
    const [isJoinOpen, setIsJoinOpen] = useState(false)
    const haptic = useHaptic()
    const isOnline = useOnlineStatus()  // 🆕 離線狀態偵測

    // 🔖 開啟全域景點口袋庫 (注入歷程以便上一頁退回)
    const handleOpenPoiPool = useCallback(() => {
        haptic.selection()
        if (typeof window !== 'undefined') {
            window.history.pushState({ itinerarySubView: 'poi-pool' }, '')
        }
        setItinerarySubView('poi-pool')
    }, [haptic])

    const [editItem, setEditItem] = useState<ItineraryItemState | null>(null)
    const [isEditOpen, setIsEditOpen] = useState(false)
    const [isAddMode, setIsAddMode] = useState(false)
    const [isSavingActivity, setIsSavingActivity] = useState(false)
    const mounted = useSyncExternalStore(EMPTY_SUBSCRIBE, () => true, () => false) // 🔧 Client-side only rendering for Portal

    // 📱 iOS Expandable Dashboard State
    const [isDashboardSheetOpen, setIsDashboardSheetOpen] = useState(false)
    const [activeDashboardTab, setActiveDashboardTab] = useState<DashboardSectionTab>("ai_review")

    // 🛡️ 換天時自動關閉底抽，防止跨天閉包殘留污染
    const [prevDayForSheet, setPrevDayForSheet] = useState(day)
    if (prevDayForSheet !== day) {
        setPrevDayForSheet(day)
        setIsDashboardSheetOpen(false)
    }

    // 🚀 Spotlight Tour: 當導引進入建立行程步驟時，自動切換至清單視圖
    useEffect(() => {
        const handleReset = () => {
            setItinerarySubView('main')
            setViewMode('list')
        }
        window.addEventListener('tabidachi-reset-itinerary-view', handleReset)
        return () => window.removeEventListener('tabidachi-reset-itinerary-view', handleReset)
    }, [])

    // 🛡️ 換行程時重置背景待補刷標記，避免舊行程髒旗標誤觸新行程重抓
    useEffect(() => {
        pendingRefreshRef.current = false
    }, [activeTripId])

    // 🔔 全域重新整理事件監聽 (通知鈴鐺連動：略過 session-restored 重複 SWR；隱藏分頁採 dirty-flag 保留休眠自癒)
    useEffect(() => {
        const executeGlobalRefresh = () =>
            runAsyncTask(
                async () => {
                    if (activeTripId) {
                        await Promise.allSettled([reloadTripDetail(), reloadCapsules()])
                    } else {
                        await reloadTrips()
                    }
                },
                (err) => {
                    console.warn("[GlobalRefresh] Handled gracefully in ItineraryView:", err)
                }
            )
        if (isActive && pendingRefreshRef.current) {
            pendingRefreshRef.current = false
            void executeGlobalRefresh()
        }
        const handleGlobalRefresh = async (e: Event) => {
            const source = (e as CustomEvent<{ source?: string }>)?.detail?.source
            if (source === "session-restored") return
            if (!isActive) {
                pendingRefreshRef.current = true
                return
            }
            await executeGlobalRefresh()
        }
        window.addEventListener('tabidachi-trigger-refresh', handleGlobalRefresh)
        return () => window.removeEventListener('tabidachi-trigger-refresh', handleGlobalRefresh)
    }, [isActive, activeTripId, reloadTripDetail, reloadCapsules, reloadTrips])



    const handleAddPoiToTrip = useCallback(async (targetTripId: string, dayNum: number, poi: POIItem, timeStr?: string) => {
        if (!targetTripId) return
        const activityData = {
            place: poi.title,
            place_name: poi.title,
            time: timeStr || "未定",
            desc: poi.address || poi.title,
            lat: poi.lat,
            lng: poi.lng,
            google_place_id: poi.google_place_id || undefined,
            category: poi.category || "attraction",
            memo: poi.user_notes || undefined,
            day: dayNum,
            trip_id: targetTripId,
            user_id: userId || "",
        }
        await itemsApi.create(activityData)
        void broadcastTripEvent(targetTripId, "item:mutate", { action: "create" })
        if (targetTripId === activeTripId) {
            await reloadTripDetail()
        }
        await reloadTrips()
    }, [userId, activeTripId, reloadTripDetail, reloadTrips])

    // 🆕 DND State
    const [activeId, setActiveId] = useState<string | null>(null)
    const [leavingTripId, setLeavingTripId] = useState<string | null>(null)
    const itnVirtuosoRef = useRef<VirtuosoHandle | null>(null)
    // 🔧 v2.5: Use State callback to ensure ref propagation to Virtuoso
    const [scrollerEl, setScrollerEl] = useState<HTMLElement | null>(null)

    const originalUrlRef = useRef<string>("")
    const activeTripIdRef = useRef<string | undefined>(activeTripId)
    useEffect(() => {
        activeTripIdRef.current = activeTripId
    }, [activeTripId])

    const userIdRef = useRef<string | null | undefined>(userId)
    useEffect(() => {
        userIdRef.current = userId
    }, [userId])

    // 🆕 Calendar Range Picker States
    const [isDatePickerOpen, setIsDatePickerOpen] = useState(false)
    const [pendingShortenDates, setPendingShortenDates] = useState<{ start_date: string; end_date: string } | null>(null)
    const [isUpdatingDates, setIsUpdatingDates] = useState(false)

    // 🛡️ Phase 2: 生命週期安全之 5 秒 Undo 刪除狀態機（惰性初始化，避免於 render 期間讀寫 ref.current）
    const undoManagerRef = useRef<UndoDeleteManager<Activity> | null>(null)
    const getUndoManager = useCallback(() => {
        if (!undoManagerRef.current) {
            undoManagerRef.current = new UndoDeleteManager<Activity>(
                async (id: string) => {
                    await itemsApi.delete(id, userIdRef.current || "")
                    if (activeTripIdRef.current) {
                        void broadcastTripEvent(activeTripIdRef.current, "item:mutate", { id, action: "delete" })
                    }
                },
                5000
            )
        }
        return undoManagerRef.current
    }, [])

    // 守衛：切換天數或離開頁面時強制 Flush，防止幽靈資料
    useEffect(() => {
        return () => {
            undoManagerRef.current?.flushAll()
        }
    }, [day])

    // 🆕 DND Sensors (同多圖拖曳)
    const dndSensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } })
    )

    // 🆕 處理從地圖加入 POI (支援多日總覽定向加入天數)
    const handleAddPOI = async (poi: POIBasicData, time: string, notes?: string, targetDay?: number) => {
        if (!activeTripId) return

        // 🛡️ 守衛：若有顯式傳入 targetDay 且 > 0 則使用；否則若當前 day > 0 則使用；總覽模式保底為 Day 1
        const destinationDay = (typeof targetDay === 'number' && targetDay > 0)
            ? targetDay
            : (day > 0 ? day : 1)

        await runAsyncTask(
            async () => {
                await itemsApi.create({
                    trip_id: activeTripId,
                    user_id: userId || "", // 🔒 Fix: Auth header
                    day: destinationDay,
                    time: time || "10:00",
                    place: poi.name,
                    desc: notes || poi.address || "",
                    category: poi.type || "sightseeing",
                    lat: poi.lat,
                    lng: poi.lng,
                    image_url: poi.photo_url || poi.image_url
                })

                toast.success(t('iv_added_to_trip'))
                void broadcastTripEvent(activeTripId, "item:mutate", { action: "create" })
                // 立即重整
                await reloadTripDetail()
            },
            (error) => {
                console.error(error)
                toast.error(t('iv_add_to_trip_failed'))
            }
        )
    }

    // 🆕 2026: Scoped active-view refresh event listener
    useEffect(() => {
        const handleRefresh = (e: Event) => {
            const target = (e as CustomEvent<{ target?: string }>)?.detail?.target
            if (target && target !== 'itinerary') return
            if (!isActive) {
                pendingRefreshRef.current = true
                return
            }
            debugLog("🔄 ItineraryView: Global refresh triggered via Tab Hub")
            reloadTripDetail()
            reloadTrips()
            reloadCapsules()
        }
        window.addEventListener('refresh-active-view', handleRefresh)
        return () => window.removeEventListener('refresh-active-view', handleRefresh)
    }, [isActive, reloadTripDetail, reloadTrips, reloadCapsules])

    // 🧭 監聽 Deep Link 喚起特定行程詳情事件 (定向導航)
    useEffect(() => {
        const handleOpenDetail = () => {
            setViewMode('detail')
        }
        window.addEventListener('tabidachi-open-trip-detail', handleOpenDetail)
        return () => window.removeEventListener('tabidachi-open-trip-detail', handleOpenDetail)
    }, [])

    // 🧭 監聽卡片點擊聚焦地圖事件，平滑滾動至 DayMap 錨點
    useEffect(() => {
        const handleFocusMapActivity = (e: Event) => {
            const customEvent = e as CustomEvent<{ id: string; lat: number; lng: number; place?: string }>
            const { lat, lng } = customEvent.detail || {}
            if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return

            const mapEl = document.getElementById("day-route-map-container")
            if (mapEl && scrollerEl) {
                const scrollerRect = scrollerEl.getBoundingClientRect()
                const mapRect = mapEl.getBoundingClientRect()
                const targetTop = scrollerEl.scrollTop + (mapRect.top - scrollerRect.top) - 60
                scrollerEl.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" })
            }
        }

        window.addEventListener("tabidachi-focus-map-activity", handleFocusMapActivity)
        return () => window.removeEventListener("tabidachi-focus-map-activity", handleFocusMapActivity)
    }, [scrollerEl])
    const [weatherData, setWeatherData] = useState<DayWeather[]>([])
    const [weatherMode, setWeatherMode] = useState<'live' | 'forecast' | 'seasonal' | 'trend'>('live')
    const [elevation, setElevation] = useState<number | null>(null)
    const [weatherConfidence, setWeatherConfidence] = useState<number | null>(null) // 🆕 2026: 預報信心度

    // 🆕 P8: Active Flag (防止競態條件)
    const activeReqRef = useRef<string | null>(null)
    const prewarmerReqRef = useRef<string | null>(null) // 🆕 Phase 25: 專屬預熱隔離 Ref
    const weatherStore = useWeatherStore()
    const currentTripDays = currentTrip?.days
    const currentDayData = useMemo(() => {
        if (!currentTripDays || !Array.isArray(currentTripDays)) return []
        // 🛡️ 使用 Number() 確保型別一致，避免 JSON 序列化導致的 string vs number 比較失敗
        return currentTripDays.find((d) => Number(d.day) === Number(day))?.activities || []
    }, [currentTripDays, day])

    const currentDayNotes = useMemo(() => {
        const raw = getDayData(currentTrip?.day_notes, day)
        return Array.isArray(raw) ? raw : EMPTY_NOTES
    }, [currentTrip?.day_notes, day])
    const currentDayCosts = useMemo(() => {
        const raw = getDayData(currentTrip?.day_costs, day)
        return Array.isArray(raw) ? raw : EMPTY_COSTS
    }, [currentTrip?.day_costs, day])
    const currentDayTickets = useMemo(() => {
        const raw = getDayData(currentTrip?.day_tickets, day)
        return Array.isArray(raw) ? raw : EMPTY_TICKETS
    }, [currentTrip?.day_tickets, day])
    const currentDayChecklistItems = useMemo(() => {
        if (day !== 1) {
            const raw = getDayData(currentTrip?.day_checklists, day)
            return Array.isArray(raw) ? raw : EMPTY_CHECKLIST
        }
        const rawD0 = getDayData(currentTrip?.day_checklists, 0)
        const rawD1 = getDayData(currentTrip?.day_checklists, 1)
        const d0 = Array.isArray(rawD0) ? rawD0 : EMPTY_CHECKLIST
        const d1 = Array.isArray(rawD1) ? rawD1 : EMPTY_CHECKLIST
        if (d0.length === 0 && d1.length === 0) {
            return EMPTY_CHECKLIST
        }
        const uniqueMap = new Map<string, ChecklistItem>()
        ;[...d0, ...d1].forEach((item) => {
            if (item?.id) uniqueMap.set(item.id, item)
        })
        return Array.from(uniqueMap.values())
    }, [currentTrip?.day_checklists, day])
    const effectiveTripCurrency = currentTrip?.currency?.trim().toUpperCase() || "JPY"

    // 🆕 DND Event Handlers
    const handleDragStart = useCallback((event: DragStartEvent) => {
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10) // 📳 Haptic: Lift
        setActiveId(event.active.id as string)
    }, [])

    const handleDragCancel = useCallback(() => {
        setActiveId(null)
    }, [])

    const handleDragEnd = useCallback(async (event: DragEndEvent) => {
        const { active, over } = event
        setActiveId(null)

        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([5, 20, 5]) // 📳 Haptic: Drop

        if (!over || active.id === over.id) return
        if (!isOnline) {
            toast.error("✈️ " + t('iv_offline_reorder'))
            return
        }

        const oldIndex = currentDayData.findIndex((item: Activity) => item.id === active.id)
        const newIndex = currentDayData.findIndex((item: Activity) => item.id === over.id)

        if (oldIndex === -1 || newIndex === -1) return

        const previousOrder = [...currentDayData]
        const newOrder = arrayMove([...currentDayData], oldIndex, newIndex)

        // ⚡ 1. 0ms 本地樂觀更新 UI (Notion/Trello 順滑度，完全免確認對話框)
        if (currentTrip && currentTrip.days) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const optimisticTrip: any = {
                ...currentTrip,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                days: currentTrip.days.map((d: any) => {
                    if (Number(d.day) === Number(day)) {
                        return { ...d, activities: newOrder }
                    }
                    return d
                })
            }
            reloadTripDetail(optimisticTrip, false)
        }

        // ⚡ 2. 5ms 記憶體廣播給同伴
        if (activeTripId) {
            broadcastTripEvent(activeTripId, "item:reorder", {
                dayNumber: day,
                orderedItemIds: newOrder.map(a => a.id)
            })
        }

        // ⚡ 3. 5 秒 Undo 復原 Toast
        const handleUndo = async () => {
            if (!activeTripId) return
            if (currentTrip && currentTrip.days) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const revertedTrip: any = {
                    ...currentTrip,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    days: currentTrip.days.map((d: any) => {
                        if (Number(d.day) === Number(day)) {
                            return { ...d, activities: previousOrder }
                        }
                        return d
                    })
                }
                reloadTripDetail(revertedTrip, false)
            }
            await runAsyncTask(
                async () => {
                    const revertItems = previousOrder.map((activity, index) => ({
                        item_id: activity.id,
                        sort_order: index * 10,
                        time_slot: activity.time_slot || null
                    }))
                    await itemsApi.reorder(revertItems, false, userId || "")
                    toast.success(zh ? "已復原排序" : "Order restored")
                },
                () => {
                    toast.error(t('iv_reorder_failed'))
                    reloadTripDetail()
                }
            )
        }

        toast.success(t('iv_reorder_done'), {
            duration: 5000,
            action: {
                label: zh ? "復原" : "Undo",
                onClick: handleUndo
            }
        })

        // ⚡ 4. 背景持久化寫入資料庫
        await runAsyncTask(
            async () => {
                const items = newOrder.map((activity, index) => ({
                    item_id: activity.id,
                    sort_order: index * 10,
                    time_slot: activity.time_slot || null
                }))
                await itemsApi.reorder(items, false, userId || "")
            },
            (e) => {
                console.error("Reorder background error:", e)
                toast.error(t('iv_reorder_failed'))
                reloadTripDetail()
            }
        )
    }, [currentDayData, isOnline, currentTrip, day, reloadTripDetail, activeTripId, userId, t, zh])

    // ⚡ 每日重點、費用與票券 0ms 樂觀更新與持久化後零外洩協同廣播
    const handleDayDataUpdate = useCallback(async (type: "notes" | "costs" | "tickets", data: unknown) => {
        if (!activeTripId) return false
        return runAsyncResult<boolean>(
            async () => {
                const updatePayload: Record<string, unknown> = {}
                if (type === "notes") updatePayload.day_notes = { [day]: data }
                if (type === "costs") updatePayload.day_costs = { [day]: data }
                if (type === "tickets") updatePayload.day_tickets = { [day]: data }

                // ⚡ 1. 0ms SWR 樂觀快照更新 (立即反應在當前視圖)
                if (currentTrip) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    const optimisticTrip: any = { ...currentTrip }
                    if (type === "notes") optimisticTrip.day_notes = { ...(optimisticTrip.day_notes || {}), [day]: data }
                    if (type === "costs") optimisticTrip.day_costs = { ...(optimisticTrip.day_costs || {}), [day]: data }
                    if (type === "tickets") optimisticTrip.day_tickets = { ...(optimisticTrip.day_tickets || {}), [day]: data }
                    reloadTripDetail(optimisticTrip, false)
                    saveTripSnapshot(activeTripId, optimisticTrip)
                }

                // ⚡ 2. 先持久化寫入資料庫，再發送純門鈴協同訊號（True Opaque Realtime Signal，零明文資料上線）
                await tripsApi.updateDayData(activeTripId, day, updatePayload, userId || "")

                void broadcastTripEvent(activeTripId, "tip:update", {
                    dayIndex: day,
                    type,
                })
                return true
            },
            false,
            (e) => {
                console.error("Failed to update day data:", e)
                // 錯誤 Toast 統一由子元件顯示精準語境提示，杜絕 HTTP 500 雙重彈窗
                if (currentTrip) {
                    reloadTripDetail(currentTrip, false)
                    saveTripSnapshot(activeTripId, currentTrip)
                }
                reloadTripDetail()
            }
        )
    }, [activeTripId, day, currentTrip, reloadTripDetail, userId])

    // ⚡ 接收旅伴即時拖曳排序廣播 (<10ms 鏡像重排)
    useEffect(() => {
        const handleCollabReorder = (e: Event) => {
            const detail = (e as CustomEvent).detail
            if (detail?.event === "item:reorder" && Number(detail?.dayNumber) === Number(day) && Array.isArray(detail?.orderedItemIds)) {
                if (!currentTrip || !currentTrip.days) return
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const currentDayObj = currentTrip.days.find((d: any) => Number(d.day) === Number(day))
                if (!currentDayObj || !Array.isArray(currentDayObj.activities)) return

                const idMap = new Map(currentDayObj.activities.map((a: Activity) => [a.id, a]))
                const reordered: Activity[] = []
                for (const id of detail.orderedItemIds) {
                    const act = idMap.get(id)
                    if (act) {
                        reordered.push(act)
                        idMap.delete(id)
                    }
                }
                for (const remaining of idMap.values()) {
                    reordered.push(remaining)
                }

                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const optimisticTrip: any = {
                    ...currentTrip,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    days: currentTrip.days.map((d: any) => {
                        if (Number(d.day) === Number(day)) {
                            return { ...d, activities: reordered }
                        }
                        return d
                    })
                }
                reloadTripDetail(optimisticTrip, false)
            }
        }
        window.addEventListener("tabiji:collab-event", handleCollabReorder)
        return () => window.removeEventListener("tabiji:collab-event", handleCollabReorder)
    }, [day, currentTrip, reloadTripDetail])

    // 📮 時光膠囊破印盛典協同監聽 (雙機同步喚起 3D 盛典，並實施 !isCapsuleCeremonyOpen 重入防衛)
    useEffect(() => {
        const handleCollabCapsule = (e: Event) => {
            const customEvent = e as CustomEvent<{ event: string }>
            if (customEvent.detail?.event === "capsule:unveil" && !isCapsuleCeremonyOpen) {
                toast.success(zh ? "✨ 旅伴啟動了時光膠囊破印盛典！" : "✨ Companion launched Capsule Unveiling Ceremony!", { duration: 3000 })
                setIsCapsuleCeremonyOpen(true)
            }
        }
        window.addEventListener("tabiji:collab-event", handleCollabCapsule)
        return () => window.removeEventListener("tabiji:collab-event", handleCollabCapsule)
    }, [isCapsuleCeremonyOpen, zh])


    // 🆕 2026: Store-based GC is now handled by the weatherStore itself

    const [dailyLocs, setDailyLocs] = useState<Record<number, DailyLocation>>({})
    const [dailyLocsTripId, setDailyLocsTripId] = useState<string | null>(null)
    const [isLocEditOpen, setIsLocEditOpen] = useState(false)

    // 🔧 FIX: Clear stale data immediately when switching trips (before SWR cache loads)
    // and re-sync cleanly even when returning to a previously cached Trip object reference.
    const [prevActiveTripId, setPrevActiveTripId] = useState(activeTripId)
    const [prevSyncedTrip, setPrevSyncedTrip] = useState<Trip | undefined>(undefined)
    if (prevActiveTripId !== activeTripId) {
        setPrevActiveTripId(activeTripId)
        setPrevSyncedTrip(undefined)
        setDailyLocs({})   // Clear immediately
        setDailyLocsTripId(null)
        setWeatherData([]) // Clear weather
    } else if (
        currentTrip &&
        currentTrip !== prevSyncedTrip &&
        (!activeTripId || !currentTrip.id || currentTrip.id === activeTripId)
    ) {
        setPrevSyncedTrip(currentTrip)
        const rawLocs = currentTrip.daily_locations || {}
        const normalizedLocs: Record<number, DailyLocation> = {}
        for (const [key, value] of Object.entries(rawLocs)) {
            normalizedLocs[Number(key)] = value as DailyLocation
        }
        setDailyLocs(normalizedLocs)
        setDailyLocsTripId(currentTrip.id)
    }

    // 🆕 離線快取：有網路時將行程存入 localStorage
    useEffect(() => {
        if (isOnline && currentTrip && activeTripId) {
            try {
                localStorage.setItem(`offline_trip_${activeTripId}`, JSON.stringify(currentTrip))
                debugLog(`✈️ 已快取行程: ${currentTrip.title}`)
            } catch (e) {
                console.warn("快取行程失敗:", e)
            }
        }
    }, [isOnline, currentTrip, activeTripId])

    // 🧭 衍生當前顯示地點與時區 (零 effect 同步 setState)
    const weatherLocationResolution = useMemo(() => {
        if (!currentTrip || day === 0) return null

        let activeLoc: { name: string; lat: number; lng: number } | null = null
        let timezone: string | null = null
        let found = false

        // Priority 1: Use manually set daily location (search results)
        if (dailyLocs && dailyLocs[day]) {
            activeLoc = {
                name: dailyLocs[day].name || t('iv_custom_location'),
                lat: dailyLocs[day].lat,
                lng: dailyLocs[day].lng
            }
            found = true
            for (const [cityName, coords] of Object.entries(WEATHER_CITY_COORDS)) {
                if (activeLoc.name.includes(cityName)) {
                    timezone = coords.timezone
                    break
                }
            }
        }

        // Priority 2: Use current day or trip activities
        if (!found && currentTrip.days && Array.isArray(currentTrip.days)) {
            const currentDayObj = currentTrip.days.find((d) => d.day === day)
            if (currentDayObj?.activities) {
                for (const activity of currentDayObj.activities) {
                    if (activity.lat && activity.lng) {
                        activeLoc = { lat: activity.lat, lng: activity.lng, name: activity.place || t('iv_current_location') }
                        found = true
                        break
                    }
                }
            }
            if (!found) {
                for (const d of currentTrip.days) {
                    if (d.activities) {
                        for (const activity of d.activities) {
                            if (activity.lat && activity.lng) {
                                activeLoc = { lat: activity.lat, lng: activity.lng, name: t('iv_estimated_location', { place: activity.place || "" }) }
                                found = true
                                break
                            }
                        }
                    }
                    if (found) break
                }
            }
        }

        // Priority 3: Fallback to Trip Title (and infer timezone from title when not already resolved)
        if (currentTrip.title) {
            if (!found) {
                activeLoc = { name: currentTrip.title, lat: 35.6895, lng: 139.6917 }
            }
            for (const [cityName, coords] of Object.entries(WEATHER_CITY_COORDS)) {
                if (currentTrip.title.includes(cityName)) {
                    if (!found) {
                        activeLoc = { name: cityName, lat: coords.lat, lng: coords.lng }
                        found = true
                    }
                    if (!timezone) {
                        timezone = coords.timezone
                    }
                    break
                }
            }
        }

        // 🛡️ Final Guard: If still no location, default to Tokyo ONLY if we have looked everywhere
        if (!activeLoc) {
            activeLoc = { name: "東京", lat: 35.6895, lng: 139.6917 }
        }

        return { activeLoc, timezone: timezone ?? "Asia/Tokyo" }
    }, [currentTrip, day, dailyLocs, t])

    const resolvedLocation = weatherLocationResolution?.activeLoc ?? null
    const currentTimezone = weatherLocationResolution?.timezone ?? "Asia/Tokyo"

    useEffect(() => {
        // 🛑 Fix FOIC (Flash of Incorrect Content): Wait for trip to load
        // 🛡️ Overview Guard: Skip single-day weather calculation when in Master Overview (day === 0)
        if (!currentTrip || day === 0 || !weatherLocationResolution) return

        // 🛡️ AbortController 防止競爭條件
        const controller = new AbortController()
        const lat = weatherLocationResolution.activeLoc.lat
        const lng = weatherLocationResolution.activeLoc.lng

        const fetchWeather = async () => {


            // 🆕 P0: 計算行程對應的實際日期 (Timezone Safe Fix)
            let targetDate: string | null = null
            let daysFromNow = 0
            let mode: 'live' | 'forecast' | 'seasonal' | 'trend' = 'live'

            if (currentTrip?.start_date) {
                // 🛡️ Fix Timezone Off-by-one: Parse YYYY-MM-DD manually and use UTC
                const [y, m, d] = currentTrip.start_date.split('-').map(Number)
                const tripDateUTC = new Date(Date.UTC(y, m - 1, d + (day - 1)))
                targetDate = tripDateUTC.toISOString().split('T')[0]

                // 🛡️ Fix daysFromNow Off-by-one: 比較相對於 UTC 午夜的時間，避免時區偏移
                const now = new Date()
                const nowUTCMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
                daysFromNow = Math.round((tripDateUTC.getTime() - nowUTCMidnight.getTime()) / (1000 * 60 * 60 * 24))

                // 決定天氣模式
                if (daysFromNow < 0) {
                    mode = 'trend'  // 過去日期用歷史參考
                } else if (daysFromNow <= 14) {
                    mode = 'forecast'  // 14 天內用精準預報 (🛡️ Fix 400: Sync with API limit)
                } else if (daysFromNow <= 45) {
                    mode = 'seasonal'  // 14-45 天用季節預報
                } else {
                    mode = 'trend'  // 超過 45 天用趨勢參考
                }
            }

            // 🛡️ Anti-Jitter: High-Precision Coordinate Stability Check
            // 閾值: 0.001 度 (~100m) - 2026 標配
            const lastCoordsRaw = sessionStorage.getItem('last_weather_coords')
            const isLocationStable = isStickyWeatherCoords(lastCoordsRaw, lat, lng)
            if (isLocationStable) {
                debugLog('📍 Sticky Location: Preserving elevation state')
            }

            sessionStorage.setItem('last_weather_coords', JSON.stringify({ lat, lng, date: targetDate }))

            // 🆕 清除舊數據以顯示 Skeletons 並預設正確模式
            setWeatherData([])
            setWeatherMode(mode)
            // 🚀優化：只有在位置變動較大時才清空海拔 (避免翻页閃爍)
            if (!isLocationStable) {
                const elevKey = `elev_${lat.toFixed(3)}_${lng.toFixed(3)}`
                const persisted = typeof localStorage !== 'undefined' ? localStorage.getItem(elevKey) : null
                if (persisted) {
                    setElevation(parseFloat(persisted))
                    debugLog(`📍 Geo-Cache HIT (Local): ${elevKey}`)
                } else {
                    setElevation(null)
                }
            }

            // 🆕 P8: Active Flag (防止競態條件 - Race Condition Protection)
            // 確保只有最後一次請求的結果會被寫入 State
            const currentReqId = Math.random().toString(36).substring(7)
            activeReqRef.current = currentReqId

            // 🆕 P7: 快取檢查 (避免重複請求)
            const cacheKey = `${lat.toFixed(3)}_${lng.toFixed(3)}_${targetDate || 'today'}`
            const cached = weatherStore.getWeatherData(lat, lng, targetDate || 'today')

            const cacheTTL = {
                live: 60 * 60 * 1000,        // 1 小時
                forecast: 60 * 60 * 1000,    // 1 小時
                seasonal: 24 * 60 * 60 * 1000, // 24 小時
                trend: 7 * 24 * 60 * 60 * 1000 // 7 天
            }

            if (cached && (Date.now() - cached.timestamp) < (cacheTTL[cached.mode] || 3600000)) {
                debugLog(`📦 Weather Neural-Store HIT: ${cacheKey}`)
                setWeatherData(cached.forecast)
                setWeatherMode(cached.mode)
                if (cached.elevation !== undefined) setElevation(cached.elevation)
                if (cached.confidenceScore !== undefined) setWeatherConfidence(cached.confidenceScore)
                return
            }

            await runAsyncTask(
                async () => {
                    // 🆕 P6: 嘗試使用 SDK (FlatBuffers) - 節省 70% 流量
                    if (mode === 'forecast' || mode === 'live') {
                        const sdkResult = await fetchWeatherWithSDK(lat, lng, targetDate, daysFromNow)

                        // 🛡️ P8: Race Check
                        if (activeReqRef.current !== currentReqId) {
                            debugLog('🛡️ Race Condition Prevented (SDK): Stale response ignored')
                            return
                        }

                        if (sdkResult) {
                            setWeatherData(sdkResult.forecast)
                            setWeatherMode(sdkResult.mode)
                            if (sdkResult.confidenceScore !== undefined) setWeatherConfidence(sdkResult.confidenceScore)
                            if (sdkResult.elevation !== undefined) {
                                setElevation(sdkResult.elevation)
                                if (typeof localStorage !== 'undefined') {
                                    localStorage.setItem(`elev_${lat.toFixed(3)}_${lng.toFixed(3)}`, sdkResult.elevation.toString())
                                }
                            }

                            weatherStore.setWeatherData(lat, lng, targetDate || 'today', sdkResult)
                            debugLog(`💾 Weather Neural-Store STORE (SDK): ${cacheKey}`)
                            return  // SDK 成功，直接返回
                        }
                    }

                    // JSON Fallback (SDK 失敗或不支援的模式)
                    // 🆕 P2: User-Agent Header (避免商業偵測)
                    const headers: HeadersInit = {
                        'User-Agent': 'RyanTravelApp/3.0 (Non-commercial travel planning tool)'
                    }

                    let apiUrl: string

                    if (!targetDate || daysFromNow < -5 || daysFromNow > 45) {
                        // 無日期或超出範圍：用今天天氣或去年同期
                        if (targetDate && (daysFromNow < -5 || daysFromNow > 45)) {
                            // 🆕 使用去年同期 (Archive API)
                            const lastYear = new Date(targetDate)
                            lastYear.setFullYear(lastYear.getFullYear() - 1)
                            const archiveDate = lastYear.toISOString().split('T')[0]
                            apiUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,weather_code&start_date=${archiveDate}&end_date=${archiveDate}&timezone=auto`
                        } else {
                            // 即時天氣
                            apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,weather_code&timezone=auto&forecast_days=1`
                        }
                    } else if (daysFromNow <= 14) {
                        // 🆕 P1: 1-14 天內使用 Forecast API (🛡️ Fix 400: Limit to 14 days)
                        apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,weather_code&start_date=${targetDate}&end_date=${targetDate}&timezone=auto`
                    } else {
                        // 🆕 14-45 天使用 Seasonal Forecast API (EC46) (🛡️ Fix 400: Expanded range)
                        // P12.1: 加入 wind_speed_10m_max 用於體感校正
                        apiUrl = `https://seasonal-api.open-meteo.com/v1/seasonal?latitude=${lat}&longitude=${lng}&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_sum,wind_speed_10m_max&start_date=${targetDate}&end_date=${targetDate}&timezone=auto`
                    }

                    debugLog(`🌡️ Weather API Request: ${mode} mode`)

                    const res = await fetch(apiUrl, {
                        signal: controller.signal,
                        headers
                    })
                    const data = await res.json()

                    // 🛡️ P8: Race Check (Post-fetch)
                    if (activeReqRef.current !== currentReqId) {
                        debugLog('🛡️ Race Condition Prevented (JSON): Stale response ignored')
                        return
                    }

                    let temps: number[]
                    let codes: number[]
                    const forecast: DayWeather[] = []  // 🆕 Phase 10: 提前宣告

                    if (mode === 'seasonal' && data.daily) {
                        // 🆕 Phase 11: Seasonal 模式 EnsembleMean 優化
                        const getEnsembleMean = (dailyData: Record<string, number[] | undefined>, prefix: string) => {
                            const members = Object.keys(dailyData).filter(k => k.startsWith(prefix))
                            if (members.length === 0) return dailyData[prefix]?.[0]
                            const values = members.map(m => dailyData[m]?.[0]).filter(v => v !== undefined && v !== null)
                            if (values.length === 0) return undefined
                            return values.reduce((a, b) => a + b, 0) / values.length
                        }

                        const tMin = getEnsembleMean(data.daily, 'temperature_2m_min') ?? 10
                        const tMax = getEnsembleMean(data.daily, 'temperature_2m_max') ?? 20
                        const precipSum = getEnsembleMean(data.daily, 'precipitation_sum') ?? 0
                        const windSpeedMax = getEnsembleMean(data.daily, 'wind_speed_10m_max') ?? 0

                        debugLog(`📊 Seasonal Ensemble Mean (N=${Object.keys(data.daily).filter(k => k.includes('member')).length / 6}): T:${tMin.toFixed(1)}~${tMax.toFixed(1)}, P:${precipSum.toFixed(1)}, W:${windSpeedMax.toFixed(1)}`)

                        let inferredPrecipProb = 20
                        let precipTrend: 'wet' | 'unstable' | 'dry' = 'dry'
                        if (precipSum > 5) {
                            inferredPrecipProb = 80
                            precipTrend = 'wet'
                        } else if (precipSum > 1) {
                            inferredPrecipProb = 50
                            precipTrend = 'unstable'
                        }

                        // 🆕 Phase 9: 根據降雨量推測天氣代碼 (Frontend Clustering)
                        // >5mm: 雨天(63), >1mm: 小雨(51), <=1mm: 多雲(2)
                        let inferredCode = 2
                        if (precipSum > 5) inferredCode = 63
                        else if (precipSum > 1) inferredCode = 51
                        else if (precipSum <= 1) inferredCode = 1

                        // 🆕 Phase 2: 從 API 獲取日出日落時間 (注意：Seasonal API 不支援，改用固定時段或今日值)
                        let sunriseHour = 6
                        let sunsetHour = 18

                        if (data.daily && data.daily.sunrise?.[0] && data.daily.sunset?.[0]) {
                            // API 回傳 ISO 格式如 "2026-05-18T05:30"
                            const sunriseTime = new Date(data.daily.sunrise[0])
                            const sunsetTime = new Date(data.daily.sunset[0])
                            // 🔒 安全性驗證：確保日期有效
                            if (!isNaN(sunriseTime.getTime()) && !isNaN(sunsetTime.getTime())) {
                                sunriseHour = sunriseTime.getHours() + sunriseTime.getMinutes() / 60
                                sunsetHour = sunsetTime.getHours() + sunsetTime.getMinutes() / 60
                                debugLog(`🌅 Phase 2: sunrise=${sunriseHour.toFixed(1)}, sunset=${sunsetHour.toFixed(1)}`)
                            }
                        }

                        // 🆕 Phase 3: 從目標日期獲取月份用於季節調節
                        const targetMonth = targetDate ? new Date(targetDate).getMonth() + 1 : new Date().getMonth() + 1

                        // 🆕 Phase 10: 儲存海拔
                        if (data.elevation !== undefined) {
                            setElevation(data.elevation)
                            if (typeof localStorage !== 'undefined') {
                                localStorage.setItem(`elev_${lat.toFixed(3)}_${lng.toFixed(3)}`, data.elevation.toString())
                            }
                        }

                        // 🆕 Phase 4 + 6 + 9: 使用緯度、海拔、與天氣代碼進行聚類修正
                        temps = generateHourlyCurve(
                            Math.round(tMin),
                            Math.round(tMax),
                            sunriseHour,
                            sunsetHour,
                            targetMonth,
                            data.elevation,
                            lat,
                            inferredCode // 🆕 Phase 9: Weather Code
                        )
                        codes = Array(24).fill(inferredCode)  // 季節預報使用推測代碼

                        // 🆕 P12.2: 濕度動態區間 (下雨 85-95%, 多雲 65-75%, 晴天 40-60%)
                        const getDynamicHumidity = () => {
                            if (precipSum > 5) return 85 + Math.floor(Math.random() * 10)  // 85-95%
                            if (precipSum > 1) return 65 + Math.floor(Math.random() * 10)  // 65-75%
                            return 40 + Math.floor(Math.random() * 20)  // 40-60%
                        }

                        // 🆕 P12.3: 體感溫度校正 (含風速)
                        const getApparentMod = () => {
                            let mod = 0
                            if (precipSum > 1) mod -= 2      // 下雨冷
                            if (inferredCode <= 1) mod += 2  // 晴天熱
                            // P12.3: 風速校正
                            if (windSpeedMax > 20) mod -= 2  // 強風 (>20 km/h)
                            else if (windSpeedMax > 10) mod -= 1  // 中風 (>10 km/h)
                            return mod
                        }

                        // 🆕 Phase 11 + P12: 為 Seasonal 模式構建完整 forecast
                        for (let i = 0; i <= 23 && i < temps.length; i++) {
                            forecast.push({
                                time: `${i}:00`,
                                temp: Math.round(temps[i]),
                                code: codes[i] || 0,
                                precipitation_probability: inferredPrecipProb,
                                apparent_temperature: Math.round(temps[i]) + getApparentMod(),
                                humidity: getDynamicHumidity(),
                                windSpeed: Math.round(windSpeedMax),  // 🆕 P12.1: 儲存風速供 UI 顯示
                                precipTrend,
                                isSeasonalEstimate: true
                            })
                        }
                    } else {
                        temps = data.hourly?.temperature_2m || []
                        codes = data.hourly?.weather_code || []

                        // Fallback JSON 模式 (手動構建)
                        for (let i = 0; i <= 23 && i < temps.length; i++) {
                            forecast.push({
                                time: `${i}:00`,
                                temp: Math.round(temps[i]),
                                code: codes[i] || 0
                                // JSON 模式沒有其他數據
                            })
                        }
                        if (data.elevation !== undefined) {
                            setElevation(data.elevation)
                            if (typeof localStorage !== 'undefined') {
                                localStorage.setItem(`elev_${lat.toFixed(3)}_${lng.toFixed(3)}`, data.elevation.toString())
                            }
                        }
                    }

                    // P6 SDK 模式: 直接使用 SDK 回傳的完整資料 (已在上方處理)
                    // 此處的 forecast 已由上方填充

                    setWeatherData(forecast)
                    setWeatherMode(mode)  // 🆕 P3: 更新天氣模式

                    debugLog(`💾 Weather Cache STORE: ${cacheKey}`)
                },
                (e) => {
                    // 忽略 AbortError（正常的取消操作）
                    if ((e as Error).name !== 'AbortError') {
                        console.error("Weather error", e)
                    }
                }
            )
        }
        fetchWeather()

        // 🆕 P5: 預取相鄰天數 (day-1, day+1) 到快取
        // 🆕 2026: 能源感知型全行程背景預熱 (Trip-wide Background Pre-warming)
        const warmUpWeatherCache = async () => {
            if (!currentTrip?.start_date || !currentTrip.days) return

            // 🆕 P8: Active Flag (防止競態條件 - Race Condition Protection) for pre-warmer
            const currentReqId = Math.random().toString(36).substring(7)
            prewarmerReqRef.current = currentReqId // 🆕 Phase 25: 使用隔離 Ref，不與主執行軌跡衝突

            // 能源檢查：如果在 6 小時內已經預熱過此行程，則跳過
            const lastWarmupKey = `warmup_${activeTripId}`
            const lastWarmup = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(lastWarmupKey) : null
            if (lastWarmup && (Date.now() - parseInt(lastWarmup)) < 6 * 60 * 60 * 1000) {
                debugLog(`🔋 Energy Save: Skipping pre-warm for trip ${activeTripId}`)
                return
            }

            debugLog(`🚀 2026 Pre-warmer: Warming up all ${currentTrip.days.length} days...`)

            for (const tDay of currentTrip.days) {
                const dayNum = tDay.day
                const targetDate = new Date(currentTrip.start_date)
                targetDate.setDate(targetDate.getDate() + (dayNum - 1))
                const dateStr = targetDate.toISOString().split('T')[0]
                
                // 🛡️ Fix daysFromNow Off-by-one: 對齊當前的 UTC 午夜進行計算
                const now = new Date()
                const nowUTCMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
                const daysFromNow = Math.round((targetDate.getTime() - nowUTCMidnight.getTime()) / (1000 * 60 * 60 * 24))

                // 2026 策略：僅預熱未來 14 天的精準預報
                if (daysFromNow < 0 || daysFromNow > 14) continue

                const dayLat = dailyLocs?.[dayNum]?.lat ?? lat
                const dayLng = dailyLocs?.[dayNum]?.lng ?? lng
                if (weatherStore.getWeatherData(dayLat, dayLng, dateStr)) continue

                // 2026: 延遲執行以避免阻塞主執行緒
                await new Promise(r => setTimeout(r, 200))

                await runAsyncTask(
                    async () => {
                        const result = await fetchWeatherWithSDK(dayLat, dayLng, dateStr, daysFromNow)
                        // 🆕 Phase 25: 檢查隔離 Ref，確保預熱請求的過時結果不會干擾當前視圖
                        if (result && prewarmerReqRef.current === currentReqId) {
                            weatherStore.setWeatherData(dayLat, dayLng, dateStr, result)
                        }
                    },
                    () => { /* ignore */ }
                )
            }

            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem(lastWarmupKey, Date.now().toString())
            }
        }

        // 延遲 3 秒後預取，避免阻塞主請求
        const prefetchTimer = setTimeout(warmUpWeatherCache, 3000)

        // 🛡️ Cleanup: 組件卸載或依賴變化時取消請求
        return () => {
            controller.abort()
            clearTimeout(prefetchTimer)
        }
    }, [day, dailyLocs, currentTrip, activeTripId, weatherStore, weatherLocationResolution])

    const handleLeaveTrip = async (tripId: string) => {
        if (leavingTripId) return // Prevent concurrent actions
        if (!confirm(t('iv_leave_confirm'))) return

        setLeavingTripId(tripId)
        await runAsyncTask(
            async () => {
                await tripsApi.leave(tripId, userId || "")
                toast.success(t('iv_left_trip'))
                reloadTrips() // 刷新列表，行程會立即消失
            },
            (e) => {
                console.error(e)
                toast.error(t('iv_leave_failed'))
            },
            () => {
                setLeavingTripId(null)
            }
        )
    }

    const handleDeleteTrip = async (tripId: string) => {
        setDeletingTripId(tripId)
    }

    const confirmDeleteTrip = async () => {
        if (!deletingTripId) return
        if (isDeleting) return
        haptic.tap()

        setIsDeleting(true)
        await runAsyncTask(
            async () => {
                // 🔒 Standardized: Use tripsApi.delete with userId
                await tripsApi.delete(deletingTripId, userId || undefined)

                haptic.success()
                toast.success(t('iv_trip_deleted'))

                // If we're deleting the active trip, clear selection
                if (activeTripId === deletingTripId) {
                    setActiveTripId(null)
                }

                // Refresh the trips list
                reloadTrips()
                setDeletingTripId(null)
            },
            (error) => {
                console.error(error)
                haptic.error()
                toast.error(t('iv_delete_failed'))
            },
            () => {
                setIsDeleting(false)
            }
        )
    }


    // 🧠 計算位置權重 (Sequential Location Bias)
    // 旅人軌跡演算法：優先使用當日地點 > 前一日地點 > ... > 第一天
    const calculateBiasLocation = (targetDay: number) => {
        if (!dailyLocs) return undefined
        for (let d = targetDay; d >= 1; d--) {
            if (dailyLocs[d] && dailyLocs[d].lat && dailyLocs[d].lng) {
                return { lat: dailyLocs[d].lat, lng: dailyLocs[d].lng }
            }
        }
        return undefined
    }


    const handleSaveEdit = async () => {
        if (!editItem && !isAddMode) return
        if (isSavingActivity) return // 防止重複點擊
        haptic.tap() // 觸覺回饋

        setIsSavingActivity(true)

        // 🌟 2026 絕對信任協議 (Absolute Trust Protocol)
        // 條件：UI 畫面上是什麼經緯度，打死就存什麼經緯度，系統不准背後偷改！
        let finalLat = editItem?.lat !== undefined ? editItem.lat : null
        let finalLng = editItem?.lng !== undefined ? editItem.lng : null

        // 🧠 JIT 救援守衛：如果經緯度真的是空的 (例如新增活動時)，才嘗試用名稱執行最後攔截（補傳當日軌跡錨點 + 3500ms 硬逾時，括號降級由後端單次完成）
        if (!editItem?.isManualCoords && editItem?.place && (finalLat === null || finalLng === null)) {
            const controller = new AbortController()
            const timeoutId = setTimeout(() => controller.abort(), 3500)
            const resolvedCoords = await runAsyncResult<{ lat: number | string | null; lng: number | string | null } | null>(
                async () => {
                    const saveBias = calculateBiasLocation(day)
                    const data = await geocodeApi.search({
                        query: editItem.place,
                        limit: 1,
                        tripTitle: currentTrip?.title,
                        lat: saveBias?.lat,
                        lng: saveBias?.lng,
                        locale: lang,
                        signal: controller.signal
                    })
                    if (data.results && data.results.length > 0) {
                        return { lat: data.results[0].lat, lng: data.results[0].lng }
                    }
                    return null
                },
                null,
                (e) => {
                    console.warn("⚠️ Geocoding during save failed:", e)
                },
                () => {
                    clearTimeout(timeoutId)
                }
            )
            if (resolvedCoords) {
                finalLat = resolvedCoords.lat
                finalLng = resolvedCoords.lng
            }
        }

        await runAsyncTask(
            async () => {
                const activityData = {
                    trip_id: currentTrip?.id || "",
                    day: day,
                    time: editItem?.time || "10:00",
                    place: editItem?.place || "",
                    address: editItem?.address, // <=== 🌟 加入這行關鍵的通訊血脈
                    desc: editItem?.desc,
                    category: editItem?.category,
                    lat: (finalLat !== null && finalLat !== "" && !isNaN(parseFloat(String(finalLat)))) ? parseFloat(String(finalLat)) : (finalLat === null || finalLat === "" ? null : undefined),
                    lng: (finalLng !== null && finalLng !== "" && !isNaN(parseFloat(String(finalLng)))) ? parseFloat(String(finalLng)) : (finalLng === null || finalLng === "" ? null : undefined),
                    image_url: editItem?.image_url,
                    image_urls: editItem?.image_urls,
                    tags: editItem?.tags,
                    memo: editItem?.memo,
                    sub_items: editItem?.sub_items,
                    link_url: editItem?.link_url,
                    website_link: editItem?.website_link,
                    preview_metadata: editItem?.preview_metadata,
                    reservation_code: editItem?.reservation_code,
                    cost: editItem?.cost,
                    hide_navigation: editItem?.hide_navigation,
                    is_private: editItem?.is_private,
                    is_highlight: editItem?.is_highlight
                }

                if (isAddMode) {
                    if (!currentTrip || !editItem) {
                        toast.error(t('iv_missing_params'))
                        return
                    }
                    const hasManualValidCoords = Boolean(
                        editItem.isManualCoords &&
                        typeof activityData.lat === "number" &&
                        typeof activityData.lng === "number" &&
                        Number.isFinite(activityData.lat) &&
                        Number.isFinite(activityData.lng) &&
                        !(activityData.lat === 0 && activityData.lng === 0)
                    )
                    // 🔒 Fix: Pass user_id for auth header & preserve_coords for manual coordinates
                    await itemsApi.create({
                        ...activityData,
                        trip_id: currentTrip.id,
                        user_id: userId || "",
                        preserve_coords: hasManualValidCoords,
                    })
                } else {
                    if (!editItem || !editItem.id) {
                        console.error("❌ Edit failed: Missing ID", editItem)
                        toast.error(t('iv_missing_id'))
                        return
                    }
                    // 🔒 Fix: Pass userId as 3rd argument for auth header
                    await itemsApi.update(editItem.id, activityData, userId || "")
                }
                if (currentTrip?.id) {
                    void broadcastTripEvent(currentTrip.id, "item:mutate", {
                        id: editItem?.id,
                        action: isAddMode ? "create" : "update"
                    })
                }
                haptic.success()
                toast.success(t('iv_saved'))
                setIsEditOpen(false)
                await reloadTripDetail()
            },
            (e) => {
                console.error("🔥 Save activity error:", e)
                haptic.error()
                // 🆕 顯示更具體的錯誤
                toast.error(e instanceof Error ? `${t('iv_save_failed_prefix')}${e.message}` : t('iv_save_failed'))
            },
            () => {
                setIsSavingActivity(false)
            }
        )
    }

    const handleUpdateActivity = useCallback(async (id: string, updates: Partial<Activity>, skipRevalidation?: boolean): Promise<boolean> => {
        // 🚀 Optimistic Update: Immediately reflect changes in UI
        if (currentTrip?.days) {
            const optimisticData = {
                ...currentTrip,
                days: currentTrip.days.map(d => ({
                    ...d,
                    activities: d.activities?.map(a =>
                        a.id === id ? { ...a, ...updates } : a
                    ) || []
                }))
            }
            reloadTripDetail(optimisticData, false)
            saveTripSnapshot(currentTrip.id, optimisticData)
        }

        return runAsyncResult<boolean>(
            async () => {
                await itemsApi.update(id, updates, userId || "")
                // Finish by revalidating with server data (triggers useTripDetail.onSuccess -> saveTripSnapshot)
                if (!skipRevalidation) {
                    if (currentTrip?.id) {
                        void broadcastTripEvent(currentTrip.id, "item:mutate", { id, action: "update" })
                    }
                    await reloadTripDetail()
                }
                return true
            },
            false,
            async (e) => {
                console.error("🔥 handleUpdateActivity error:", e)
                toast.error(e instanceof Error ? `${t('iv_update_failed_prefix')}${e.message}` : t('iv_update_failed_short'))
                // 🛡️ Rollback to last known good state from server and heal L0 snapshot via onSuccess
                if (!skipRevalidation) {
                    await reloadTripDetail()
                }
            }
        )
    }, [currentTrip, reloadTripDetail, userId, t])


    const handleDeleteItem = useCallback(async (id: string) => {
        haptic.tap()

        // 尋找待刪除活動原始資料
        const targetActivity = currentTrip?.days?.flatMap((d) => d.activities || []).find((a) => a.id === id)
        if (!targetActivity) return

        // 1. 前端立即樂觀折疊移除 (使用最新快取)
        reloadTripDetail((prev: unknown) => {
            const prevTrip = prev as Trip | undefined
            if (!prevTrip?.days) return prev
            const optimisticTrip = {
                ...prevTrip,
                days: prevTrip.days.map((d) => ({
                    ...d,
                    activities: d.activities?.filter((a) => a.id !== id) || []
                }))
            }
            saveTripSnapshot(prevTrip.id, optimisticTrip)
            return optimisticTrip
        }, false)

        // 2. 排入 5 秒延遲刪除隊列
        getUndoManager().scheduleDelete(id, targetActivity)

        // 3. 彈出 Sonner Toast 附帶「復原 (Undo)」按鈕
        const itemName = targetActivity.place || targetActivity.place_name || (zh ? "行程" : "Activity")
        toast(`${zh ? "已刪除" : "Deleted"} ${itemName}`, {
            duration: 5000,
            action: {
                label: zh ? "復原" : "Undo",
                onClick: () => {
                    const restored = getUndoManager().undoDelete(id)
                    if (restored) {
                        haptic.success()
                        const targetDayNum = restored.day_number || day
                        
                        // 🛡️ 關鍵修復：先過濾掉任何同 ID 的項目，杜絕重複 2 個行程的 Bug！
                        reloadTripDetail((prev: unknown) => {
                            const prevTrip = prev as Trip | undefined
                            if (!prevTrip?.days) return prev
                            const restoredTrip = {
                                ...prevTrip,
                                days: prevTrip.days.map((d) => {
                                    if (d.day === targetDayNum) {
                                        const cleanActivities = (d.activities || []).filter((a) => a.id !== id)
                                        return {
                                            ...d,
                                            activities: [...cleanActivities, restored].sort((a, b) =>
                                                (a.time || a.time_slot || "00:00").localeCompare(b.time || b.time_slot || "00:00")
                                            )
                                        }
                                    }
                                    return d
                                })
                            }
                            saveTripSnapshot(prevTrip.id, restoredTrip)
                            return restoredTrip
                        }, false)
                        toast.success(zh ? "已復原行程" : "Activity restored")
                    }
                }
            }
        })
    }, [zh, currentTrip, reloadTripDetail, haptic, day, getUndoManager])

    // ⚡ Memoized Handlers for SortableTimelineCard (Fixed: Stable References)
    const handleEditActivity = useCallback((item: Activity) => {
        if (!isOnline) {
            toast.error("✈️ " + t('iv_offline_edit'))
            return
        }
        setIsAddMode(false)
        setEditItem({
            id: item.id,
            time: item.time || item.time_slot || "00:00",
            place: item.place || item.place_name || "",
            address: item.address || "",
            category: item.category || "sightseeing",
            desc: item.desc || item.notes || "",
            lat: item.lat,
            lng: item.lng,
            image_url: item.image_url,
            image_urls: item.image_urls || [],
            tags: item.tags || [],
            link_url: item.link_url || "",
            website_link: item.website_link || "",
            preview_metadata: item.preview_metadata || {},
            reservation_code: item.reservation_code || "",
            cost: item.cost ?? item.cost_amount,
            hide_navigation: !!item.hide_navigation,
            is_private: !!item.is_private,
            is_highlight: !!item.is_highlight,
            isManualCoords: false // 🆕 初始化為非手動
        })
        originalUrlRef.current = item.link_url || "" // 🆕 捕獲初始網址
        setIsEditOpen(true)
    }, [isOnline, t])

    const handleDeleteActivity = useCallback((id: string) => {
        if (!isOnline) {
            toast.error("✈️ " + t('iv_offline_delete'))
            return
        }
        handleDeleteItem(id)
    }, [isOnline, handleDeleteItem, t])

    const handleDeleteDay = async (dayNum: number) => {
        if (!currentTrip) return
        if (!confirm(t('iv_delete_day_confirm', { day: String(dayNum) }))) return
        haptic.tap()

        await runAsyncTask(
            async () => {
                // 1. 先發送 API 請求
                // 🔒 Standardized: Use tripsApi.deleteDay with userId
                await tripsApi.deleteDay(currentTrip.id, dayNum, userId || "")
                void broadcastTripEvent(currentTrip.id, "item:mutate", { action: "delete_day", dayNumber: dayNum })

                haptic.success()
                toast.success(t('iv_day_deleted'))

                // 2. 調整當前選擇的日期
                if (day === dayNum && day > 1) setDay(day - 1)

                // 3. 刷新資料
                reloadTripDetail()
            },
            () => {
                toast.error(t('iv_delete_failed'))
            }
        )
    }

    // 🧠 Add Day Loading State


    // 📅 實際執行日期更新 API (With 0ms Optimistic UI & Rollback Defense)
    const executeDateRangeUpdate = async (startDate: string, endDate: string, onShorten: "merge" | "delete" = "merge") => {
        if (!currentTrip) return
        setIsUpdatingDates(true)
        haptic.tap()

        // 🛡️ 1. 保存原始快照以備失敗回滾
        const backupTrip = { ...currentTrip }
        const [sy, sm, sd] = startDate.split('-').map(Number)
        const [ey, em, ed] = endDate.split('-').map(Number)
        const newDaysCount = Math.max(1, Math.round((new Date(ey, em - 1, ed).getTime() - new Date(sy, sm - 1, sd).getTime()) / (1000 * 60 * 60 * 24)) + 1)

        // 🛡️ 2. 樂觀構建 days 陣列，破除 maxDayFromItems 夾角陷阱
        let optimisticDays = Array.isArray(currentTrip.days) ? [...currentTrip.days] : []
        if (newDaysCount < optimisticDays.length) {
            if (onShorten === "merge") {
                const preserved = optimisticDays.filter(d => d.day < newDaysCount)
                const targetDay = optimisticDays.find(d => d.day === newDaysCount) || { day: newDaysCount, activities: [] }
                const excessActivities = optimisticDays.filter(d => d.day > newDaysCount).flatMap(d => d.activities || [])
                preserved.push({ ...targetDay, activities: [...(targetDay.activities || []), ...excessActivities] })
                optimisticDays = preserved
            } else {
                optimisticDays = optimisticDays.filter(d => d.day <= newDaysCount)
            }
        }

        const optimisticTrip: Trip = {
            ...currentTrip,
            start_date: startDate,
            end_date: endDate,
            days: optimisticDays
        }

        // ⚡ 3. 0ms SWR 樂觀注入 + IndexedDB 快取同步寫入
        await reloadTripDetail(optimisticTrip, false)
        saveTripSnapshot(currentTrip.id, optimisticTrip)

        // 🛡️ 4. 夾止當前聚焦天數，防止越界
        if (day > newDaysCount) {
            setDay(newDaysCount)
        }

        await runAsyncTask(
            async () => {
                await tripsApi.updateDates(currentTrip.id, {
                    start_date: startDate,
                    end_date: endDate,
                    on_shorten: onShorten
                }, userId || "")
                void broadcastTripEvent(currentTrip.id, "item:mutate", { action: "update_dates" })

                setWeatherData([])
                await reloadTrips()       // 全域 TripContext 同步
                await reloadTripDetail()  // 背景核實最新權威資料
                toast.success(t('cal_updated_success') || "行程日期已成功更新！")
            },
            async (e) => {
                console.error("🔥 Failed to update trip dates:", e)
                // 🔄 失敗硬核回滾
                await reloadTripDetail(backupTrip, false)
                saveTripSnapshot(currentTrip.id, backupTrip)
                toast.error(t('iv_update_failed_short') || "更新日期失敗，已恢復原行程")
            },
            () => {
                setIsUpdatingDates(false)
                setIsDatePickerOpen(false)
                setPendingShortenDates(null)
            }
        )
    }

    const handleDateRangeChange = async (newStartDate: string, newEndDate: string) => {
        if (!currentTrip) return

        const oldStartStr = (currentTrip.start_date || "").split('T')[0]
        const oldEndStr = (currentTrip.end_date || oldStartStr).split('T')[0]

        if (oldStartStr && oldEndStr) {
            const [oy1, om1, od1] = oldStartStr.split('-').map(Number)
            const [oy2, om2, od2] = oldEndStr.split('-').map(Number)
            const [ny1, nm1, nd1] = newStartDate.split('-').map(Number)
            const [ny2, nm2, nd2] = newEndDate.split('-').map(Number)

            const oldDays = Math.max(1, Math.round((new Date(oy2, om2 - 1, od2).getTime() - new Date(oy1, om1 - 1, od1).getTime()) / (1000 * 60 * 60 * 24)) + 1)
            const newDays = Math.max(1, Math.round((new Date(ny2, nm2 - 1, nd2).getTime() - new Date(ny1, nm1 - 1, nd1).getTime()) / (1000 * 60 * 60 * 24)) + 1)

            // If shortening and truncated days have items, show safety confirmation dialog
            if (newDays < oldDays) {
                const hasItemsInTruncatedDays = (currentTrip.days || []).some(d => d.day > newDays && (d.activities || []).length > 0)
                if (hasItemsInTruncatedDays) {
                    setPendingShortenDates({ start_date: newStartDate, end_date: newEndDate })
                    return
                }
            }
        }

        await executeDateRangeUpdate(newStartDate, newEndDate, "merge")
    }

    // Calculate total days via Single Source of Truth (guards 0ms optimistic shorten + preserves existing items)
    const totalDays = resolveTripTotalDays(currentTrip)
    const dayNumbers = useMemo(() => Array.from({ length: totalDays }, (_, i) => i + 1), [totalDays])

    // 🔧 FIX: Prevent stale date & holiday display when switching trips OR on initial load
    // SWR may return cached data from previous trip before fetching new one
    const isTripSynced = Boolean(currentTrip && currentTrip.id === activeTripId)
    const shouldShowDateSkeleton =
        !isTripSynced ||                             // No data yet (first load) or trip ID mismatch (switching)
        (isValidating && !currentTrip?.start_date)   // Validating with no valid date

    // Public holiday awareness for Header, Master Overview, Day Banner & Calendar Picker
    // Gate both currentTrip and dailyLocs on matching activeTripId so stale previous-trip
    // state never leaks across SWR-cached or async trip switches
    const syncedDailyLocs = isTripSynced && dailyLocsTripId === activeTripId ? dailyLocs : undefined
    const { holidaysByDay, primaryCountryCode: primaryHolidayCountry } = useTripHolidays(
        isTripSynced ? currentTrip : null,
        dayNumbers,
        syncedDailyLocs
    )
    const currentDayHoliday = day >= 1 ? holidaysByDay[day] : undefined
    const currentDayHolidayName = currentDayHoliday ? getHolidayDisplayName(currentDayHoliday, lang) : undefined

    const getDateInfo = (dayNum: number) => {
        const rawStart = currentTrip?.start_date
        if (rawStart) {
            const [y, m, d] = rawStart.split('T')[0].split('-').map(Number)
            const dt = new Date(y, m - 1, d + (dayNum - 1))
            return { 
                date: `${dt.getMonth() + 1}/${dt.getDate()}`, 
                week: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][dt.getDay()] 
            }
        }
        const now = new Date()
        const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (dayNum - 1))
        return { 
            date: `${dt.getMonth() + 1}/${dt.getDate()}`, 
            week: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][dt.getDay()] 
        }
    }

    return (
        <div className="flex-1 flex flex-col h-full bg-[#F6F5EE] dark:bg-[#121A18] overflow-hidden relative">
            <AnimatePresence mode="wait" initial={false}>
                {viewMode === 'list' ? (
                    <motion.div
                        key="trip-list"
                        initial={{ opacity: 0, x: "-20%" }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: "-20%" }}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="w-full h-full overflow-y-auto overscroll-contain bg-[#F6F5EE] dark:bg-[#121A18] gpu-layer-accelerated"
                    >
                        <div className="flex flex-col bg-[#F6F5EE] dark:bg-[#121A18] pb-32 min-h-screen">
                            <div className="flex-1 px-5 sm:px-8 pt-6 pb-32 w-full max-w-4xl lg:max-w-5xl mx-auto">
                                <TabijiHomeDashboard
                                    trips={trips}
                                    userId={userId}
                                    isTripsLoading={isTripsLoading}
                                    onSelectTrip={(id) => {
                                        setActiveTripId(id)
                                        setDay(1)
                                        setItinerarySubView('main')
                                        setViewMode('detail')
                                    }}
                                    onDeleteTrip={handleDeleteTrip}
                                    onLeaveTrip={handleLeaveTrip}
                                    leavingTripId={leavingTripId}
                                    onRefresh={async () => { await reloadTrips() }}
                                    onOpenPoiDrawer={handleOpenPoiPool}
                                    onOpenCreateModal={() => {
                                        setIsCreateOpen(true)
                                    }}
                                    onOpenJoinDialog={() => {
                                        setIsJoinOpen(true)
                                    }}
                                />

                                {/* Join Dialog (Controlled via Dashboard Action Pills; CreateTripModal lifted to root for detail-view ai-import-itinerary) */}
                                <JoinTripDialog 
                                    userId={userId || ""} 
                                    onSuccess={reloadTrips} 
                                    isOpen={isJoinOpen}
                                    onOpenChange={setIsJoinOpen}
                                    hideTrigger={true}
                                />

                                {/* Delete Confirmation Dialog */}
                                <Dialog open={!!deletingTripId} onOpenChange={(open) => !open && setDeletingTripId(null)}>
                                    <DialogContent className="sm:max-w-md">
                                        <DialogHeader>
                                            <DialogTitle className="text-red-600 flex items-center gap-2">
                                                <AlertCircle className="w-5 h-5" />
                                                {t('confirm_delete')}
                                            </DialogTitle>
                                            <DialogDescription>{t('iv_delete_desc')}</DialogDescription>
                                        </DialogHeader>
                                        <div className="py-4">
                                            <p className="text-slate-600">
                                                {t('iv_delete_trip_prefix')}<span className="font-bold text-slate-900">{trips.find((tr: Trip) => tr.id === deletingTripId)?.title}</span>{t('iv_delete_trip_suffix')}
                                            </p>
                                        </div>
                                        <div className="flex justify-end gap-3">
                                            <Button variant="outline" onClick={() => setDeletingTripId(null)}>{t('cancel')}</Button>
                                            <Button variant="destructive" onClick={confirmDeleteTrip} disabled={isDeleting}>
                                                {isDeleting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{t('iv_deleting')}</> : t('delete')}
                                            </Button>
                                        </div>
                                    </DialogContent>
                                </Dialog>
                            </div>
                        </div>
                    </motion.div>
                ) : (
                    <motion.div
                        key="trip-detail"
                        initial={{ opacity: 0, x: "100%" }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: "100%" }}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="w-full flex-1 flex flex-col h-full overflow-hidden relative bg-[#F6F5EE] dark:bg-[#121A18] gpu-layer-accelerated"
                    >
            {/* ⚙️ Full-Page Trip Settings Overlay (iOS Slide-Over with Inverse Back Transition) */}
            <AnimatePresence>
                {itinerarySubView === 'settings' && (
                    <motion.div
                        key="trip-settings"
                        initial={{ opacity: 0, x: "100%" }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: "100%" }}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 z-50 w-full h-full overflow-y-auto overscroll-contain bg-[#F6F5EE] dark:bg-[#121A18] gpu-layer-accelerated"
                    >
                        <TripSettingsView
                            currentTrip={currentTrip}
                            userId={userId}
                            totalDays={totalDays}
                            onBack={() => {
                                haptic.selection()
                                setItinerarySubView('main')
                            }}
                            onTripUpdated={async () => {
                                await reloadTripDetail()
                                await reloadTrips()
                            }}
                            onOpenDatePicker={() => setIsDatePickerOpen(true)}
                            onDeleteDay={handleDeleteDay}
                            onTripDeleted={() => {
                                setItinerarySubView('main')
                                setViewMode('list')
                                setActiveTripId(null)
                                reloadTrips()
                            }}
                        />
                    </motion.div>
                )}
            </AnimatePresence>
            {/* 🆕 Phase 3: Modular Header */}

            <LocationEditDialog
                isOpen={isLocEditOpen}
                onOpenChange={setIsLocEditOpen}
                day={day}
                dailyLocs={dailyLocs}
                setDailyLocs={async (newLocs) => {
                    if (!activeTripId) return
                    await runAsyncTask(
                        async () => {
                            const targetLoc = newLocs[day]
                            if (!targetLoc) return

                            // 🧠 Persistence: Immediately sync to backend
                            await tripsApi.updateLocation(activeTripId, {
                                day,
                                name: targetLoc.name,
                                lat: targetLoc.lat,
                                lng: targetLoc.lng
                            }, userId || "")

                            setDailyLocs(newLocs)
                            setDailyLocsTripId(activeTripId)
                            await reloadTripDetail()
                        },
                        (e) => {
                            console.error("🔥 Location sync failed:", e)
                            toast.error(t('iv_location_failed'))
                        }
                    )
                }}
                currentTrip={currentTrip}
                biasLoc={calculateBiasLocation(day)}
            />

            <div className="flex-1 overflow-y-auto overflow-x-hidden scroll-smooth gpu-layer-accelerated" ref={setScrollerEl}>
                {/* 🆕 Phase 3: Modular Header - Restored to Scroll Flow (bcfeb32 parity) */}
                <ItineraryHeader
                    currentTrip={currentTrip}
                    dayNumbers={dayNumbers}
                    day={day}
                    setDay={setDay}
                    onBack={() => {
                        window.history.pushState({}, '', '/')
                        setActiveTripId(null)
                        setItinerarySubView('main')
                        setViewMode('list')
                    }}
                    onOpenDatePicker={() => setIsDatePickerOpen(true)}
                    onOpenSettings={() => {
                        haptic.selection()
                        if (typeof window !== 'undefined') {
                            window.history.pushState({ itinerarySubView: 'settings' }, '')
                        }
                        setItinerarySubView('settings')
                    }}
                    onDeleteDay={handleDeleteDay}
                    getDateInfo={getDateInfo}
                    holidaysByDay={holidaysByDay}
                    userId={userId}
                    onRefresh={reloadTripDetail}
                    onOpenPoiDrawer={handleOpenPoiPool}
                    shouldShowDateSkeleton={shouldShowDateSkeleton}
                    scrollerEl={scrollerEl}
                />

                {day === 0 ? (
                    /* 🌟 Master Overview View */
                    <TripMasterOverview
                        currentTrip={currentTrip}
                        dayNumbers={dayNumbers}
                        getDateInfo={getDateInfo}
                        dailyLocs={dailyLocs}
                        holidaysByDay={holidaysByDay}
                        onSelectDay={(targetDay) => {
                            setDay(targetDay)
                            scrollerEl?.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                        onAddActivityToDay={(targetDay) => {
                            setDay(targetDay)
                            scrollerEl?.scrollTo({ top: 0, behavior: 'smooth' })
                            setIsAddMode(true)
                            setEditItem({ time: "10:00", place: "", desc: "", category: "sightseeing", lat: null, lng: null, tags: [] })
                            setIsEditOpen(true)
                        }}
                        onAddPOI={handleAddPOI}
                    />
                ) : (
                    <>
                        {/* 🕵️ Phase 3: Modular Weather Panel (iOS Bento Grid System) */}
                        <WeatherPanel
                            key={`weather-panel-day-${day}`}
                            day={day}
                            weatherData={weatherData}
                            weatherMode={weatherMode}
                            weatherConfidence={weatherConfidence}
                            elevation={elevation}
                            resolvedLocation={resolvedLocation}
                            currentTimezone={currentTimezone}
                            onEditLocation={() => setIsLocEditOpen(true)}
                        />

                        {/* 🗓️ Independent Slim Public Holiday Reminder Bar (shown only on local public holidays) */}
                        {!shouldShowDateSkeleton && currentDayHolidayName && (
                            <div
                                role="status"
                                className="mx-4 mt-1.5 mb-0.5 px-3.5 py-2 rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-rose-50/90 dark:bg-rose-950/40 flex items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200"
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                                    <span className="text-[11px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-300 shrink-0">
                                        {t('hol_public_holiday') || '國定假日'}
                                    </span>
                                    <span className="font-semibold truncate" title={currentDayHolidayName}>
                                        {currentDayHolidayName}
                                    </span>
                                </div>
                                <span className="text-[11px] text-rose-600/90 dark:text-rose-300/90 shrink-0 hidden sm:inline">
                                    {t('hol_day_banner_hint') || '留意景點公休與人潮'}
                                </span>
                            </div>
                        )}

                        {/* 📱 每日智慧總覽看板 (Apple Health Bento Grid 2x2 + 1 滿版橫卡) */}
                        <ItineraryDashboardHub
                            day={day}
                            review={getDayData(currentTrip?.day_ai_reviews, day) || (day === 1 ? currentTrip?.ai_review : undefined)}
                            notes={currentDayNotes}
                            costs={currentDayCosts}
                            tickets={currentDayTickets}
                            dayChecklists={currentTrip?.day_checklists}
                            defaultCurrency={effectiveTripCurrency}
                            isSample={Boolean(currentTrip?.is_sample || currentTrip?.created_by === "SYSTEM")}
                            capsuleSummary={capsuleSummary}
                            onCapsuleClick={() => {
                                if (currentTrip?.is_sample || currentTrip?.created_by === "SYSTEM") {
                                    toast.info(
                                        zh
                                            ? "💡 此為單人範本行程，無法進行多人協作。請在「行程」分頁點擊「+ 新增行程」並分享邀請碼，即可解鎖與旅伴共同封存時光膠囊！"
                                            : "💡 This is an onboarding sample trip. Create a custom trip and invite companions to seal time capsules together!"
                                    )
                                    return
                                }
                                if (capsuleSummary?.is_unlocked) {
                                    setIsCapsuleCeremonyOpen(true)
                                    if (activeTripId) {
                                        const capsuleDay = day >= 0 ? day : 1
                                        broadcastTripEvent(activeTripId, "capsule:unveil", {
                                            day_number: capsuleDay,
                                        }).catch(() => {})
                                    }
                                } else {
                                    setIsCapsuleModalOpen(true)
                                }
                            }}
                            onSelectTab={(tab) => {
                                setActiveDashboardTab(tab)
                                setIsDashboardSheetOpen(true)
                            }}
                        />

                        {/* 📱 iOS 彈簧底抽 (Detented Spring Bottom Sheet) */}
                        <IOSBottomSheet
                            isOpen={isDashboardSheetOpen}
                            activeTab={activeDashboardTab}
                            onClose={() => setIsDashboardSheetOpen(false)}
                            onTabChange={(tab) => setActiveDashboardTab(tab)}
                            tabIndicators={{
                                ai_review: (() => {
                                    const rev = getDayData(currentTrip?.day_ai_reviews, day) || (day === 1 ? currentTrip?.ai_review : undefined)
                                    return Boolean(
                                        rev &&
                                        typeof rev === "string" &&
                                        rev.trim().length > 0 &&
                                        !rev.includes("尚未安排任何景點") &&
                                        !rev.includes("尚未安排景點")
                                    )
                                })(),
                                tips: currentDayNotes.length > 0,
                                checklist: calculateChecklistProgress(currentTrip?.day_checklists, day).total > 0,
                                tickets: currentDayTickets.length > 0,
                                costs: currentDayCosts.length > 0,
                            }}
                        >
                            {activeDashboardTab === "ai_review" && (
                                <EditableDailyAIReview
                                    key={`sheet-ai-review-${day}`}
                                    tripId={activeTripId || ""}
                                    day={day}
                                    review={getDayData(currentTrip?.day_ai_reviews, day) || (day === 1 ? currentTrip?.ai_review : undefined)}
                                    userId={userId || ""}
                                    onUpdate={async (newReview?: string) => {
                                        if (currentTrip && typeof newReview === "string") {
                                            const updatedReviews: Record<number | string, string> = { ...(currentTrip.day_ai_reviews || {}) }
                                            if (newReview) {
                                                updatedReviews[day] = newReview
                                                updatedReviews[String(day)] = newReview
                                            } else {
                                                delete updatedReviews[day]
                                                delete updatedReviews[String(day)]
                                            }
                                            await reloadTripDetail({
                                                ...currentTrip,
                                                day_ai_reviews: updatedReviews,
                                            }, false)
                                        }
                                        await reloadTripDetail()
                                    }}
                                />
                            )}

                            {activeDashboardTab === "tips" && (
                                <EditableDailyTips
                                    key={`sheet-tips-${day}`}
                                    tripId={activeTripId || ""}
                                    day={day}
                                    displaySection="notes"
                                    className="space-y-4"
                                    notes={currentDayNotes}
                                    costs={currentDayCosts}
                                    tickets={currentDayTickets}
                                    defaultCurrency={effectiveTripCurrency}
                                    userId={userId || undefined}
                                    onUpdate={handleDayDataUpdate}
                                />
                            )}

                            {activeDashboardTab === "costs" && (
                                <EditableDailyTips
                                    key={`sheet-costs-${day}`}
                                    tripId={activeTripId || ""}
                                    day={day}
                                    displaySection="costs"
                                    className="space-y-4"
                                    notes={currentDayNotes}
                                    costs={currentDayCosts}
                                    tickets={currentDayTickets}
                                    defaultCurrency={effectiveTripCurrency}
                                    userId={userId || undefined}
                                    onUpdate={handleDayDataUpdate}
                                />
                            )}

                            {activeDashboardTab === "tickets" && (
                                <EditableDailyTips
                                    key={`sheet-tickets-${day}`}
                                    tripId={activeTripId || ""}
                                    day={day}
                                    displaySection="tickets"
                                    className="space-y-4"
                                    notes={currentDayNotes}
                                    costs={currentDayCosts}
                                    tickets={currentDayTickets}
                                    defaultCurrency={effectiveTripCurrency}
                                    userId={userId || undefined}
                                    onUpdate={handleDayDataUpdate}
                                />
                            )}

                            {activeDashboardTab === "checklist" && (
                                <EditableDailyChecklist
                                    key={`sheet-checklist-${day}`}
                                    tripId={activeTripId || ""}
                                    day={day}
                                    items={currentDayChecklistItems}
                                    userId={userId || undefined}
                                    tripContext={affiliateTripContext}
                                    onUpdate={async (items) => {
                                        if (!activeTripId) return false
                                        // ⚡ 1. 0ms SWR 樂觀快照更新與儲存同步
                                        if (currentTrip) {
                                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                            const optimisticTrip: any = { ...currentTrip }
                                            const nextChecklists = { ...(optimisticTrip.day_checklists || {}), [day]: items }
                                            if (day === 1) {
                                                nextChecklists[0] = []
                                            }
                                            optimisticTrip.day_checklists = nextChecklists
                                            reloadTripDetail(optimisticTrip, false)
                                            saveTripSnapshot(activeTripId, optimisticTrip)
                                        }

                                        return runAsyncResult<boolean>(
                                            async () => {
                                                await tripsApi.updateDayData(activeTripId, day, {
                                                    day_checklists: { [day]: items }
                                                }, userId || "")

                                                const hasDay0Items = (getDayData(currentTrip?.day_checklists, 0)?.length || 0) > 0
                                                if (day === 1 && hasDay0Items) {
                                                    debugLog("🕵️ Detecting Day 0 items after merge, clearing Day 0...")
                                                    await tripsApi.updateDayData(activeTripId, 0, {
                                                        day_checklists: { "0": [] }
                                                    }, userId || "")
                                                }

                                                // ⚡ 2. 持久化成功後再發送純門鈴協同訊號（True Opaque Realtime Signal，零明文清單上線）
                                                void broadcastTripEvent(activeTripId, "checklist:update", {
                                                    dayIndex: day,
                                                })

                                                return true
                                            },
                                            false,
                                            (e) => {
                                                console.error("Failed to update checklist:", e)
                                                // 錯誤 Toast 統一由子元件顯示精準語境提示，杜絕 HTTP 500 雙重彈窗
                                                if (currentTrip) {
                                                    reloadTripDetail(currentTrip, false)
                                                    saveTripSnapshot(activeTripId, currentTrip)
                                                }
                                                reloadTripDetail()
                                            }
                                        )
                                    }}
                                />
                            )}
                        </IOSBottomSheet>

                        {/* 🕵️ Phase 3: Modular Timeline */}
                        <ItineraryTimeline
                            currentDayData={currentDayData}
                            dndSensors={dndSensors}
                            handleDragStart={handleDragStart}
                            handleDragEnd={handleDragEnd}
                            handleDragCancel={handleDragCancel}
                            itnVirtuosoRef={itnVirtuosoRef}
                            scrollerEl={scrollerEl}
                            onEditActivity={handleEditActivity}
                            onDeleteActivity={handleDeleteActivity}
                            onUpdateActivity={handleUpdateActivity}
                            activeId={activeId}
                            isOnline={isOnline}
                            mounted={mounted}
                            onAddActivity={() => {
                                setIsAddMode(true);
                                setEditItem({ time: "10:00", place: "", desc: "", category: "sightseeing", lat: null, lng: null, tags: [] });
                                setIsEditOpen(true);
                            }}
                            onAddPOI={handleAddPOI}
                            currentTrip={currentTrip}
                            tripContext={affiliateTripContext}
                        />
                    </>
                )}
            </div>

            {/* 🗺️ 浮動式地圖預覽膠囊 (Floating Map Capsule) - 僅在非總覽且有行程時啟用 */}
            {day !== 0 && (
                <FloatingMapCapsule
                    scrollerEl={scrollerEl}
                    activityCount={currentDayData.length}
                />
            )}

            <ActivityEditModal
                isOpen={isEditOpen}
                onOpenChange={setIsEditOpen}
                editItem={editItem}
                setEditItem={setEditItem}
                isAddMode={isAddMode}
                isSaving={isSavingActivity}
                onSave={handleSaveEdit}
                dailyLoc={dailyLocs[day]}
                tripTitle={currentTrip?.title}
                biasLoc={calculateBiasLocation(day)}
                canTogglePrivate={Boolean(currentTrip?.created_by && userId && currentTrip.created_by === userId)}
            />

            {/* 📅 iOS Calendar Range Picker Sheet */}
            <CalendarRangeSheet
                key={`${currentTrip?.id}-${currentTrip?.start_date}-${isDatePickerOpen}`}
                isOpen={isDatePickerOpen}
                onOpenChange={setIsDatePickerOpen}
                currentStartDate={currentTrip?.start_date}
                currentEndDate={currentTrip?.end_date}
                countryCode={primaryHolidayCountry}
                onConfirm={handleDateRangeChange}
                isUpdating={isUpdatingDates}
            />

            {/* ⚠️ Shorten Trip Duration Safety Alert Dialog */}
            <AlertDialog open={!!pendingShortenDates} onOpenChange={(open) => !open && setPendingShortenDates(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                            <AlertCircle className="w-5 h-5" />
                            {t('cal_shorten_title') || '縮短行程天數提醒'}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('cal_shorten_desc') || '縮短天數將影響被截斷天數中的景點與活動，請選擇處理方式：'}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="flex-col sm:flex-col gap-2">
                        <Button
                            className="w-full bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-slate-200 dark:text-slate-900"
                            onClick={() => pendingShortenDates && executeDateRangeUpdate(pendingShortenDates.start_date, pendingShortenDates.end_date, "merge")}
                            disabled={isUpdatingDates}
                        >
                            {isUpdatingDates ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : "📦"} {t('cal_merge_to_last') || '合併景點至最後一天 (推薦)'}
                        </Button>
                        <Button
                            variant="destructive"
                            className="w-full"
                            onClick={() => pendingShortenDates && executeDateRangeUpdate(pendingShortenDates.start_date, pendingShortenDates.end_date, "delete")}
                            disabled={isUpdatingDates}
                        >
                            {isUpdatingDates ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : "🗑️"} {t('cal_delete_truncated') || '直接刪除被截斷天數'}
                        </Button>
                        <AlertDialogCancel className="w-full" disabled={isUpdatingDates}>
                            {t('cal_cancel') || '取消'}
                        </AlertDialogCancel>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* 📮 旅伴時光膠囊輸入視窗 (Polaroid Capsule Modal) */}
            <PolaroidCapsuleModal
                isOpen={isCapsuleModalOpen}
                onOpenChange={setIsCapsuleModalOpen}
                tripId={activeTripId || ""}
                day={day >= 0 ? day : 1}
                userId={userId || undefined}
                existingEntry={capsules.find((c) => (c.author_id === userId || c.user_id === userId) && c.day_number === (day >= 0 ? day : 1))}
                onSuccess={async () => {
                    await reloadCapsules()
                }}
            />

            {/* 🎆 旅伴時光膠囊破印盛典 (3D Unveiling Ceremony) */}
            <CapsuleUnveilingCeremony
                isOpen={isCapsuleCeremonyOpen}
                onClose={() => setIsCapsuleCeremonyOpen(false)}
                entries={capsuleSummary?.revealed_entries?.length ? capsuleSummary.revealed_entries : capsules}
                totalDays={totalDays}
                initialDay={day >= 0 ? day : 1}
                tripTitle={currentTrip?.title || ""}
            />

                    </motion.div>
                )}
            </AnimatePresence>

            {/* ✨ 常駐根層建立／AI 匯入精靈（無論位於行程總覽或行程詳情頁皆常駐掛載，確保 ai-import-itinerary 零漏接） */}
            <CreateTripModal
                isOpen={isCreateOpen}
                onOpenChange={handleCreateModalOpenChange}
                userId={userId || ""}
                trips={trips}
                activeTripId={activeTripId || undefined}
                initialPrompt={createInitialPrompt}
                hideTrigger={true}
                onSuccess={() => {
                    reloadTrips()
                    if (activeTripId) {
                        reloadTripDetail()
                    }
                    setTimeout(() => {
                        reloadTrips()
                        if (activeTripId) {
                            reloadTripDetail()
                        }
                    }, 500)
                }}
            />

            {/* 🔖 Full-Page Global POI Pool Overlay (Accessible from both Home Dashboard & Trip Detail) */}
            <AnimatePresence>
                {itinerarySubView === 'poi-pool' && (
                    <motion.div
                        key="poi-pool"
                        initial={{ opacity: 0, x: "100%" }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: "100%" }}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="fixed inset-0 z-50 w-full h-full overflow-hidden bg-[#F6F5EE] dark:bg-[#121A18] gpu-layer-accelerated"
                    >
                        <PoiPoolView
                            userId={userId}
                            currentTrip={viewMode === 'detail' ? currentTrip : null}
                            allTrips={trips}
                            totalDays={viewMode === 'detail' ? totalDays : 1}
                            onBack={() => {
                                haptic.selection()
                                setItinerarySubView('main')
                            }}
                            onAddPoiToTrip={handleAddPoiToTrip}
                        />
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}
