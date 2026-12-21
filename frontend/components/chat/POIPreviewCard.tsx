"use client"

import { useState, useEffect } from "react"
import { MapPin, Clock, Star, Check, X, Map, Loader2, ExternalLink, BookOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn, openExternalLink } from "@/lib/utils"
import { toast } from "sonner"
import { useTripContext } from "@/lib/trip-context"
import { itemsApi, poiApi } from "@/lib/api"
import { broadcastTripEvent } from "@/lib/hooks/useTripRealtime"
import { debugLog } from "@/lib/debug"
import { useLanguage } from "@/lib/LanguageContext"
import { getSecureApiKey } from "@/lib/security"
import { useSWRConfig } from "swr"
import { SingleDateCalendarPopover, ClockTimePickerPopover } from "./DateTimePickers"
import { MAX_TRIP_DAYS, clampTripDay, resolveTripTotalDays } from "@/lib/trip-days"
import {
    getReferenceLinkLabel,
    isMapNavigationUrl,
    isSafeHttpUrl,
    splitNavigationAndMemoLinks,
} from "@/lib/location-utils"

// 三源整合資料結構
export interface EnrichedPOI {
    display_name?: {
        primary: string
        secondary: string
    }
    cultural_desc?: string
    travel_tips?: string
    official_url?: string
    wikivoyage_url?: string
    summary?: string
    must_try?: string[]
    rating?: number
    image_url?: string
    status?: string
}

// Function call args 結構
export interface POIData {
    place_name: string
    category?: string
    desc?: string
    lat?: number
    lng?: number
    rating?: number
    duration?: string  // 預估停留時間
    day_number?: number
    time_slot?: string
    link_url?: string  // 地圖導航連結（Google Maps 等）
    website_link?: string  // 官方網站、IG 或參考連結
    sub_items?: { name: string; desc?: string; link?: string }[]  // 子項目（推薦菜品、必看展品等）
}

export interface POIPreviewCardProps {
    poiData: POIData
    totalDays?: number
    tripStartDate?: string | null
    onAdded?: () => void
    onDismiss?: () => void
}

/**
 * 🏗️ POI 預覽卡片 (機票樣式)
 * 
 * 當 AI 回應包含 function_call: add_itinerary_item 時渲染
 * 提供「加入行程」、「精美日曆與時鐘互動選擇」以及「在地圖上預覽」功能
 */
export default function POIPreviewCard({
    poiData,
    totalDays,
    tripStartDate,
    onAdded,
    onDismiss
}: POIPreviewCardProps) {
    const { activeTripId, activeTrip, mutate, userId } = useTripContext()
    const { mutate: globalMutate } = useSWRConfig()
    const { lang, isReady = true } = useLanguage()
    const zh = lang === 'zh'
    const [isAdding, setIsAdding] = useState(false)
    const [isAdded, setIsAdded] = useState(false)
    const [enriched, setEnriched] = useState<EnrichedPOI | null>(null)
    const [isLoadingEnrich, setIsLoadingEnrich] = useState(false)

    // 互動式天數與時間狀態 (不於 useState 初始化夾止，於渲染與送出動態依行程總天數推導)
    const [selectedDay, setSelectedDay] = useState(poiData.day_number || 1)
    const [selectedTime, setSelectedTime] = useState(poiData.time_slot || "12:00")

    const effectiveTotalDays =
        typeof totalDays === "number" && Number.isFinite(totalDays) && totalDays >= 1
            ? Math.min(MAX_TRIP_DAYS, Math.floor(totalDays))
            : resolveTripTotalDays(activeTrip)
    const effectiveStartDate = tripStartDate !== undefined ? tripStartDate : activeTrip?.start_date
    const clampedSelectedDay = clampTripDay(selectedDay, effectiveTotalDays)

    // 🛡️ 防空虛島：檢查是否具有非 (0,0) 的有效經緯度坐標
    const hasValidCoords = Boolean(
        typeof poiData.lat === "number" &&
        typeof poiData.lng === "number" &&
        Number.isFinite(poiData.lat) &&
        Number.isFinite(poiData.lng) &&
        Math.abs(poiData.lat) <= 90 &&
        Math.abs(poiData.lng) <= 180 &&
        !(poiData.lat === 0 && poiData.lng === 0)
    )

    // 🆕 v3.7: 自動獲取三源整合資料
    useEffect(() => {
        if (!isReady) return
        let cancelled = false

        const fetchEnrichedData = async () => {
            if (!poiData.place_name) return

            if (!hasValidCoords) {
                debugLog("跳過三源豐富化：無有效座標", poiData.place_name)
                return
            }

            setEnriched(null)
            setIsLoadingEnrich(true)
            try {
                // 🛡️ v5: Standardized Enrichment with Auth
                const data = await poiApi.enrich({
                    name: poiData.place_name,
                    type: poiData.category || "sightseeing",
                    lat: poiData.lat || 0,
                    lng: poiData.lng || 0,
                    api_key: getSecureApiKey(),
                    locale: lang
                }, userId || undefined)
                if (!cancelled && data && (data.cultural_desc || data.name || data.summary)) {
                    setEnriched(data as EnrichedPOI)
                }
            } catch (error) {
                if (!cancelled) {
                    debugLog("三源資料獲取失敗 (不影響主流程):", error)
                }
            } finally {
                if (!cancelled) {
                    setIsLoadingEnrich(false)
                }
            }
        }

        fetchEnrichedData()
        return () => {
            cancelled = true
        }
    }, [isReady, poiData.place_name, poiData.category, poiData.lat, poiData.lng, userId, hasValidCoords, lang])

    // 分類顏色映射
    const categoryColors: Record<string, string> = {
        food: "bg-orange-100 text-orange-700 border-orange-200",
        restaurant: "bg-orange-100 text-orange-700 border-orange-200",
        sightseeing: "bg-blue-100 text-blue-700 border-blue-200",
        shopping: "bg-pink-100 text-pink-700 border-pink-200",
        transport: "bg-slate-100 text-slate-700 border-slate-200",
        hotel: "bg-purple-100 text-purple-700 border-purple-200",
    }

    const categoryLabels: Record<string, string> = {
        food: zh ? "🍜 美食" : "🍜 Food",
        restaurant: zh ? "🍜 餐廳" : "🍜 Restaurant",
        sightseeing: zh ? "🏯 景點" : "🏯 Sightseeing",
        shopping: zh ? "🛍️ 購物" : "🛍️ Shopping",
        transport: zh ? "🚃 交通" : "🚃 Transport",
        hotel: zh ? "🏨 住宿" : "🏨 Hotel",
    }

    const colorClass = categoryColors[poiData.category || "sightseeing"] || categoryColors.sightseeing
    const categoryLabel = categoryLabels[poiData.category || "sightseeing"] || (zh ? "📍 地點" : "📍 Place")

    /**
     * 加入行程 (Optimistic UI)
     */
    const handleAddToItinerary = async () => {
        if (!activeTripId) {
            toast.error(zh ? "請先選擇一個行程" : "Please select a trip first")
            return
        }

        if (isAdding || isAdded) return

        // 🆕 Optimistic UI - 立即顯示成功狀態
        setIsAdding(true)

        try {
            const { link_url, website_link, sub_items } = splitNavigationAndMemoLinks(
                poiData.link_url,
                poiData.website_link || enriched?.official_url,
                poiData.sub_items,
                zh
            )
            // 🛡️ v5: Standardized Item Creation with Auth
            await itemsApi.create({
                trip_id: activeTripId,
                day: clampTripDay(selectedDay, effectiveTotalDays),
                time: selectedTime,
                place: poiData.place_name,
                category: poiData.category || "sightseeing",
                desc: poiData.desc || "",
                lat: poiData.lat,
                lng: poiData.lng,
                preserve_coords: hasValidCoords,
                link_url,
                website_link,
                sub_items: sub_items.length > 0 ? sub_items : undefined,
                user_id: userId || undefined
            })

            // 成功
            setIsAdded(true)
            void broadcastTripEvent(activeTripId, "item:mutate", { action: "create" })
            toast.success(zh ? `✅ 已加入：${poiData.place_name}` : `✅ Added: ${poiData.place_name}`)

            // 刷新行程列表
            mutate()

            // 🟢 [BUGFIX]: 顯式刷新行程詳情快取，即時更新時間軸與地圖標記，消除快取空洞
            if (userId && activeTripId && activeTripId !== "undefined" && activeTripId !== "null") {
                globalMutate([`/api/trips/${activeTripId}`, userId])
            }

            onAdded?.()

        } catch (error) {
            console.error("Add to itinerary failed:", error)
            toast.error(zh ? "加入失敗，請稍後再試" : "Failed to add, please try again")
            setIsAdding(false)
        }
    }

    /**
     * 在地圖上預覽 (優先觸發內部 MapLibre 視圖平滑運鏡)
     */
    const handlePreviewOnMap = () => {
        const hasValidCoords = typeof poiData.lat === 'number' && typeof poiData.lng === 'number' &&
            Number.isFinite(poiData.lat) && Number.isFinite(poiData.lng) &&
            Math.abs(poiData.lat) <= 90 && Math.abs(poiData.lng) <= 180 &&
            !(poiData.lat === 0 && poiData.lng === 0)

        if (hasValidCoords && typeof window !== "undefined") {
            // 🟢 內部 MapLibre 平滑運鏡事件，不再彈出外跳視窗打斷沉浸體驗
            window.dispatchEvent(new CustomEvent("tabidachi:map-flyto", {
                detail: {
                    lng: poiData.lng,
                    lat: poiData.lat,
                    zoom: 16,
                    place_name: poiData.place_name
                }
            }))
            toast.info(zh ? `📍 已聚焦：${poiData.place_name}` : `📍 Focused: ${poiData.place_name}`)
        } else if (poiData.place_name) {
            // 兜底降級：僅在無精確座標時允許安全外部搜尋
            const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(poiData.place_name)}`
            openExternalLink(url)
        }
    }

    return (
        <div className={cn(
            "relative overflow-hidden rounded-xl border-2 shadow-xs my-2 transition-all",
            isAdded
                ? "border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/30"
                : "border-tabiji-forest/15 dark:border-white/10 bg-white dark:bg-[#182320]"
        )}>
            {/* 🎫 票券頂部裝飾：日式紙膠帶自然漸層 */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-linear-to-r from-tabiji-forest via-emerald-700 to-tabiji-amber" />

            {/* Header */}
            <div className="p-3 pb-2">
                <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                            <span className={cn(
                                "text-[10px] px-2 py-0.5 rounded-full border font-medium",
                                colorClass
                            )}>
                                {categoryLabel}
                            </span>
                            {Boolean(poiData.rating && poiData.rating > 0) && (
                                <span className="text-[10px] text-amber-600 flex items-center gap-0.5">
                                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                    {poiData.rating!.toFixed(1)}
                                </span>
                            )}
                        </div>
                        <h4 className="font-bold text-slate-900 text-sm leading-tight truncate">
                            {poiData.place_name}
                        </h4>
                    </div>

                    {/* 關閉按鈕 */}
                    {onDismiss && !isAdded && (
                        <button
                            onClick={onDismiss}
                            className="p-1 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}

                    {/* 已加入勾勾 */}
                    {isAdded && (
                        <div className="p-1 bg-green-100 rounded-full">
                            <Check className="w-4 h-4 text-green-600" />
                        </div>
                    )}
                </div>
            </div>

            {/* 🗺️ In-Card MiniMap 內嵌微型地圖小窗 */}
            {hasValidCoords && poiData.lat && poiData.lng && (
                <div
                    onClick={handlePreviewOnMap}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter') handlePreviewOnMap() }}
                    className="relative mx-3 mb-2.5 h-28 rounded-lg overflow-hidden border border-tabiji-forest/15 dark:border-white/10 group cursor-pointer shadow-inner bg-slate-100 dark:bg-slate-900 select-none transition-transform active:scale-[0.99]"
                    title={zh ? "點擊使主地圖平滑運鏡至此地點" : "Click to fly to this location on the master map"}
                >
                    {/* 背景街道瓦片底圖 */}
                    <div
                        className="absolute inset-0 bg-cover bg-center transition-transform duration-700 ease-out group-hover:scale-110"
                        style={{
                            backgroundImage: `url(https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${(() => {
                                const zoom = 15
                                const n = Math.pow(2, zoom)
                                const x = Math.floor(((poiData.lng! + 180) / 360) * n)
                                const latRad = (poiData.lat! * Math.PI) / 180
                                const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
                                return `${zoom}/${y}/${x}`
                            })()})`,
                            backgroundColor: '#e2e8f0'
                        }}
                    />
                    {/* 微妙漸層遮罩 */}
                    <div className="absolute inset-0 bg-linear-to-t from-black/40 via-transparent to-black/10 group-hover:from-black/50 transition-colors" />

                    {/* 中心微縮標記與呼吸光圈 */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="relative flex items-center justify-center">
                            <span className="absolute w-8 h-8 rounded-full bg-red-500/35 animate-ping" />
                            <span className="relative z-10 p-1.5 rounded-full bg-red-600 text-white shadow-lg ring-2 ring-white">
                                <MapPin className="w-3.5 h-3.5" />
                            </span>
                        </div>
                    </div>

                    {/* 底部浮動膠囊標籤 */}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-xs text-white/95 font-medium flex items-center gap-1 shadow-xs border border-white/10">
                            🛰️ {poiData.lat.toFixed(4)}, {poiData.lng.toFixed(4)}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold opacity-0 group-hover:opacity-100 transition-opacity shadow-xs flex items-center gap-1">
                            {zh ? "全景運鏡 ↗" : "FlyTo ↗"}
                        </span>
                    </div>
                </div>
            )}

            {/* Body */}
            {/* 🆕 v3.7: 三源整合顯示 */}
            <div className="px-3 pb-2 space-y-1">
                {/* 副標題 (日文/英文名) */}
                {enriched?.display_name?.secondary && (
                    <p className="text-[10px] text-slate-400">
                        {enriched.display_name.secondary}
                    </p>
                )}

                {/* 描述：AI 描述優先，三源資料為 fallback */}
                <p className="text-xs text-slate-600 line-clamp-2">
                    {poiData.desc || enriched?.cultural_desc || ""}
                </p>

                {/* 旅遊指南摘要 */}
                {enriched?.travel_tips && (
                    <p className="text-[10px] text-blue-600 line-clamp-1 flex items-center gap-1">
                        <BookOpen className="w-3 h-3" />
                        {enriched.travel_tips.slice(0, 50)}...
                    </p>
                )}

                {/* 官網／參考連結（嚴格過濾非 http(s) 協定，避免 XSS） */}
                {(() => {
                    const referenceUrl =
                        poiData.website_link ||
                        (poiData.link_url && !isMapNavigationUrl(poiData.link_url) ? poiData.link_url : undefined) ||
                        enriched?.official_url
                    if (!referenceUrl || !isSafeHttpUrl(referenceUrl)) return null
                    return (
                        <a
                            href={referenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-tabiji-forest dark:text-emerald-400 hover:underline inline-flex items-center gap-1 font-medium bg-tabiji-forest/5 dark:bg-white/5 px-1.5 py-0.5 rounded w-fit"
                        >
                            <ExternalLink className="w-3 h-3" />
                            {getReferenceLinkLabel(referenceUrl, zh)}
                        </a>
                    )
                })()}

                {/* 🆕 景點子項目/必看推薦 (sub_items) */}
                {poiData.sub_items && poiData.sub_items.length > 0 && (
                    <div className="mt-1.5 p-1.5 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-800/80 space-y-1">
                        <span className="text-[9px] font-bold text-slate-400 block tracking-wider uppercase">
                            {poiData.category === "food" || poiData.category === "restaurant" ? (zh ? "🍽️ 推薦品項" : "🍽️ Recommended") : (zh ? "✨ 必看/特色" : "✨ Highlights")}
                        </span>
                        <div className="space-y-1">
                            {poiData.sub_items.map((sub, idx) => (
                                <div key={idx} className="text-[10px] leading-normal flex items-start justify-between gap-2">
                                    <div className="flex-1">
                                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                                            • {sub.name}
                                        </span>
                                        {sub.desc && (
                                            <span className="text-slate-500 ml-1">
                                                ({sub.desc})
                                            </span>
                                        )}
                                    </div>
                                    {sub.link && (
                                        <a
                                            href={sub.link}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-500 hover:underline shrink-0"
                                        >
                                            {zh ? '詳情' : 'Link'}
                                        </a>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Loading 指示器 */}
                {isLoadingEnrich && (
                    <p className="text-[10px] text-slate-400 flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        {zh ? '載入更多資訊...' : 'Loading more info...'}
                    </p>
                )}
            </div>

            {/* Meta & 互動式日曆與時鐘選擇器 */}
            <div className="px-3 pb-2 flex flex-wrap items-center gap-1.5">
                <SingleDateCalendarPopover
                    dayNumber={clampedSelectedDay}
                    totalDays={effectiveTotalDays}
                    tripStartDate={effectiveStartDate}
                    onChangeDay={(newDay) => setSelectedDay(newDay)}
                />
                <ClockTimePickerPopover
                    time={selectedTime}
                    onChangeTime={(newTime) => setSelectedTime(newTime)}
                />
                {poiData.duration && (
                    <span className="flex items-center gap-0.5 text-[10px] text-slate-400">
                        <Clock className="w-2.5 h-2.5" />
                        {poiData.duration}
                    </span>
                )}
                {poiData.lat && poiData.lng && (
                    <span className="flex items-center gap-0.5 text-[10px] text-slate-400">
                        <MapPin className="w-2.5 h-2.5" />
                        {zh ? '座標就緒' : 'Coords'}
                    </span>
                )}
            </div>

            {/* 🎫 虛線分隔 (票券效果) */}
            <div className="relative px-3">
                <div className="border-t border-dashed border-slate-200" />
                {/* 左側圓形缺口 */}
                <div className="absolute -left-3 top-1/2 -translate-y-1/2 w-6 h-6 bg-slate-50 rounded-full border-r border-slate-200" />
                {/* 右側圓形缺口 */}
                <div className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 bg-slate-50 rounded-full border-l border-slate-200" />
            </div>

            {/* Footer - 按鈕 */}
            <div className="p-3 pt-2 flex gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 h-8 text-xs"
                    onClick={handlePreviewOnMap}
                >
                    <Map className="w-3 h-3 mr-1" />
                    {zh ? '在地圖上預覽' : 'Preview on Map'}
                </Button>

                <Button
                    size="sm"
                    className={cn(
                        "flex-1 h-8 text-xs transition-all",
                        isAdded
                            ? "bg-green-500 hover:bg-green-500 cursor-default"
                            : "bg-blue-600 hover:bg-blue-700"
                    )}
                    onClick={handleAddToItinerary}
                    disabled={isAdding || isAdded || !activeTripId}
                >
                    {isAdding ? (
                        <>
                            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                            {zh ? '加入中...' : 'Adding...'}
                        </>
                    ) : isAdded ? (
                        <>
                            <Check className="w-3 h-3 mr-1" />
                            {zh ? '已加入' : 'Added'}
                        </>
                    ) : (
                        zh ? "✅ 加入行程" : "✅ Add to Trip"
                    )}
                </Button>
            </div>
        </div>
    )
}

const ZH_NUM_DIGIT: Record<string, number> = {
    一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}

function parseChineseSmallInt(raw: string): number | null {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (trimmed === "十") return 10
    if (trimmed.length === 1 && ZH_NUM_DIGIT[trimmed] !== undefined) {
        return ZH_NUM_DIGIT[trimmed]
    }
    const tenIdx = trimmed.indexOf("十")
    if (tenIdx !== -1) {
        const tensPart = trimmed.slice(0, tenIdx)
        const onesPart = trimmed.slice(tenIdx + 1)
        const tens = tensPart ? ZH_NUM_DIGIT[tensPart] : 1
        const ones = onesPart ? ZH_NUM_DIGIT[onesPart] : 0
        if (tens !== undefined && ones !== undefined) {
            return tens * 10 + ones
        }
    }
    return null
}

function parseDayNumber(raw: unknown, fallback = 1): number {
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 1) {
        return Math.floor(raw)
    }
    if (typeof raw === "string") {
        const trimmed = raw.trim()
        const m = trimmed.match(/(\d+)/)
        if (m) {
            const parsed = parseInt(m[1], 10)
            if (Number.isFinite(parsed) && parsed >= 1) return parsed
        }
        const zhMatch = trimmed.match(/第?\s*([一二兩三四五六七八九十]{1,3})\s*天?/)
        if (zhMatch) {
            const zhVal = parseChineseSmallInt(zhMatch[1])
            if (zhVal !== null && zhVal >= 1) return zhVal
        }
    }
    return fallback >= 1 ? Math.floor(fallback) : 1
}

function resolveRawDayArg(args: Record<string, unknown>): unknown {
    for (const key of ["day_number", "dayNumber", "day"] as const) {
        const v = args[key]
        if (typeof v === "number" && Number.isFinite(v) && v >= 1) return v
        if (typeof v === "string" && v.trim()) return v
    }
    return undefined
}

function parseFiniteNumber(raw: unknown): number | undefined {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? raw : undefined
    }
    if (typeof raw === "string") {
        const trimmed = raw.trim()
        if (!trimmed) return undefined
        const num = Number(trimmed)
        return Number.isFinite(num) ? num : undefined
    }
    return undefined
}

function normalizePoiDedupKey(placeName: string, dayNumber?: number): string {
    return `${placeName.trim().toLowerCase().replace(/\s+/g, " ")}::${dayNumber || 1}`
}

/**
 * 輔助解析單一 POI 參數字典（支援 place_name/name/place/title 別名、"Day 2" 數字提取與有限數值解析）
 */
export function parseRawPoiArgs(args: Record<string, unknown>, fallbackDay = 1): POIData {
    const rawName = args.place_name ?? args.name ?? args.place ?? args.title ?? ""
    const rawDay = resolveRawDayArg(args)
    return {
        place_name: typeof rawName === "string" || typeof rawName === "number" ? String(rawName).trim() : "",
        category: String(args.category || "sightseeing"),
        desc: String(args.desc || args.description || ""),
        lat: parseFiniteNumber(args.lat),
        lng: parseFiniteNumber(args.lng),
        rating: parseFiniteNumber(args.rating),
        duration: String(args.duration || ""),
        day_number: parseDayNumber(rawDay, fallbackDay),
        time_slot: String(args.time_slot || args.timeSlot || "12:00"),
        link_url: args.link_url ? String(args.link_url) : undefined,
        website_link: args.website_link ? String(args.website_link) : undefined,
        sub_items: Array.isArray(args.sub_items) ? (args.sub_items as unknown[]).map((item) => {
            const sub = item as { name?: unknown; desc?: unknown; link?: unknown } | null | undefined
            return {
                name: sub?.name ? String(sub.name) : "",
                desc: sub?.desc ? String(sub.desc) : undefined,
                link: sub?.link ? String(sub.link) : undefined,
            }
        }).filter(item => item.name) : undefined
    }
}

/**
 * 🛡️ 三態歸一化解析器（相容單物件、頂層+items[] 合併、字串化 items 陣列、頂層 day 繼承、Parallel Tool Calls 與 (normName, day) 去重）
 */
export function extractItineraryFunctionCalls(rawParts: unknown[]): POIData[] {
    if (!rawParts || !Array.isArray(rawParts)) return []
    const results: POIData[] = []
    const seenIndex = new globalThis.Map<string, number>()

    const pushOrMerge = (candidate: POIData) => {
        const cleanName = candidate.place_name?.trim()
        if (!cleanName) return
        const normalized: POIData = { ...candidate, place_name: cleanName }
        const key = normalizePoiDedupKey(cleanName, normalized.day_number)
        const existingIdx = seenIndex.get(key)
        if (existingIdx === undefined) {
            seenIndex.set(key, results.length)
            results.push(normalized)
        } else {
            const prev = results[existingIdx]
            results[existingIdx] = {
                ...prev,
                desc: prev.desc || normalized.desc,
                lat: prev.lat ?? normalized.lat,
                lng: prev.lng ?? normalized.lng,
                rating: prev.rating ?? normalized.rating,
                duration: prev.duration || normalized.duration,
                link_url: prev.link_url || normalized.link_url,
                website_link: prev.website_link || normalized.website_link,
                sub_items: (prev.sub_items && prev.sub_items.length > 0) ? prev.sub_items : normalized.sub_items,
            }
        }
    }

    for (const part of rawParts) {
        if (!part || typeof part !== 'object') continue
        const partObj = part as {
            functionCall?: { name: string; args?: Record<string, unknown> }
            function_call?: { name: string; args?: Record<string, unknown> }
        }
        const fc = partObj.functionCall || partObj.function_call
        if (fc && fc.name === "add_itinerary_item") {
            const args = (fc.args && typeof fc.args === "object") ? fc.args : {}
            const topDay = parseDayNumber(resolveRawDayArg(args), 1)

            // 同時檢查頂層欄位（防止模型同時輸出頂層 place_name 與 items[] 時被 else 吃單）
            if (args.place_name || args.name || args.place || args.title) {
                const parsedTop = parseRawPoiArgs(args, topDay)
                if (parsedTop.place_name) pushOrMerge(parsedTop)
            }

            // 支援陣列與 JSON 字串化陣列，並繼承頂層 day
            let rawItems: unknown = args.items
            if (typeof rawItems === "string") {
                const trimmedItems = rawItems.trim()
                if (trimmedItems.startsWith("[")) {
                    try {
                        const parsed = JSON.parse(trimmedItems)
                        if (Array.isArray(parsed)) rawItems = parsed
                    } catch {
                        rawItems = undefined
                    }
                }
            }
            if (Array.isArray(rawItems) && rawItems.length > 0) {
                for (const item of rawItems) {
                    if (item && typeof item === 'object') {
                        const parsed = parseRawPoiArgs(item as Record<string, unknown>, topDay)
                        if (parsed.place_name) pushOrMerge(parsed)
                    } else if (typeof item === 'string' && item.trim()) {
                        pushOrMerge({
                            place_name: item.trim(),
                            category: 'attraction',
                            day_number: topDay,
                        })
                    }
                }
            }
        }
    }
    return results
}

/**
 * 向後相容單一提取函式
 */
export function extractFunctionCall(rawParts: unknown[]): POIData | null {
    const calls = extractItineraryFunctionCalls(rawParts)
    return calls.length > 0 ? calls[0] : null
}
