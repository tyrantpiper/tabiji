"use client"

import { useState, useEffect, useRef, useId, memo } from "react"
import {
    MapPin, Utensils, Train, ShoppingBag, Bed, Camera, Copy,
    StickyNote, MoreHorizontal, Edit, Trash2, ExternalLink, Lightbulb, X, Info, Plus,
    GripVertical, ChevronDown
} from "lucide-react"
import { cn, formatCurrency, openExternalLink, getOptimizedImageUrl } from "@/lib/utils"
import {
    Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import Image from "next/image"
import { ZoomableImage } from "@/components/ui/zoomable-image"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { RichTextarea } from "@/components/ui/rich-textarea"
import { RichDisplay } from "@/components/ui/rich-display"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
    Table, TableBody, TableCell, TableRow,
} from "@/components/ui/table"

import { Activity, SubItem } from "@/lib/itinerary-types"
import { searchNearbyImage, uploadMapillaryToCloudinary } from "@/lib/mapillary"
import { toast } from "sonner"
import { useLanguage } from "@/lib/LanguageContext"
import { SyncStatusBadge } from "@/components/ui/SyncStatusBadge"
import { useSyncStatusStore } from "@/lib/stores/syncStatusStore"
import { isMapNavigationUrl } from "@/lib/location-utils"
import { buildContextualPlatformUrl, type TripContext } from "@/lib/affiliate-config"
import { isTicketableActivity } from "@/lib/affiliate-utils"
import { ContextualAffiliatePillRow } from "@/components/affiliate/ContextualAffiliatePill"
import { useOnlineStatus } from "@/lib/hooks/useOnlineStatus"

interface TimelineCardProps {
    activity: Activity
    isLast?: boolean
    index: number
    onEdit: (item: Activity) => void
    onDelete: (id: string) => void
    onUpdateActivity: (id: string, updates: Partial<Activity>) => Promise<boolean> // 整合更新
    onOpenDetail?: (item: Activity) => void
    dragHandleProps?: React.HTMLAttributes<HTMLElement>
    tripContext?: TripContext
}

export const TimelineCard = memo(function TimelineCard({
    activity,
    index,
    onEdit,
    onDelete,
    onUpdateActivity,
    onOpenDetail,
    dragHandleProps,
    tripContext
}: TimelineCardProps) {
    const { t } = useLanguage()
    const [showDetail, setShowDetail] = useState(false)
    const [showPhotoPreview, setShowPhotoPreview] = useState(false)  // 🆕 圖片預覽狀態
    const [failedImageUrls, setFailedImageUrls] = useState<string[]>([]) // 🆕 單圖失敗清單 (支援容錯降級至下一張)
    const [menuOpen, setMenuOpen] = useState(false) // 📱 三點選單手勢消歧義受控狀態
    const isTouchInteraction = useRef(false)
    const startCoords = useRef<{ x: number; y: number } | null>(null)
    const isScrolling = useRef(false)

    // 📱 iOS 原生級 Touch-Slop 手勢消歧義防衛 (防止手機端滑動列表時誤開三點選單)
    const handleMenuPointerDown = (e: React.PointerEvent) => {
        e.stopPropagation()
        if (e.pointerType === 'touch') {
            isTouchInteraction.current = true
            isScrolling.current = false
            startCoords.current = { x: e.clientX, y: e.clientY }
            e.preventDefault() // 阻止 Radix 在 touch pointerdown 的第 0 毫秒立即開啟選單
        } else {
            isTouchInteraction.current = false
        }
    }

    const handleMenuPointerMove = (e: React.PointerEvent) => {
        if (!isTouchInteraction.current || !startCoords.current) return
        const deltaX = Math.abs(e.clientX - startCoords.current.x)
        const deltaY = Math.abs(e.clientY - startCoords.current.y)
        if (deltaX > 8 || deltaY > 8) {
            isScrolling.current = true // 超過 8px 判定為 iOS 原生滾動手勢
        }
    }

    const handleMenuPointerUp = () => {
        if (!isTouchInteraction.current) return
        startCoords.current = null
    }

    const handleMenuClick = (e: React.MouseEvent) => {
        e.stopPropagation() // 🛡️ 無條件切斷冒泡：絕不穿透至背後卡片的地圖跳轉
        if (isTouchInteraction.current) {
            if (isScrolling.current) {
                e.preventDefault()
                isScrolling.current = false
                isTouchInteraction.current = false
                return // 滑動中：100% 阻斷選單開啟
            }
            // 精準輕點 (Tap)：安全切換開關
            setMenuOpen((prev) => !prev)
            isTouchInteraction.current = false
            return
        }
        // 桌面端滑鼠/鍵盤點擊：交由 Radix 原生閉環處理
    }

    const firstImageUrl =
        activity?.image_urls?.[0] ||
        activity?.image_url ||
        activity?.preview_metadata?.mapillary_thumb ||
        activity?.preview_metadata?.map_image ||
        activity?.preview_metadata?.og_image;
    const [lastImageUrl, setLastImageUrl] = useState(firstImageUrl)

    if (firstImageUrl !== lastImageUrl) {
        setFailedImageUrls([])
        setLastImageUrl(firstImageUrl)
    }

    // ⚡ E4: 取得景點離線樂觀同步狀態
    const syncMeta = useSyncStatusStore(state => 
        activity?.id ? (state.mutations[activity.id] || Object.values(state.mutations).find(m => m.entityId === activity.id || m.tempId === activity.id)) : undefined
    )

    if (!activity) return null;

    // 判斷是否為 Header 卡片
    const isHeader = activity.category === 'header' || (activity.time || activity.time_slot || "00:00") === '00:00'

    // 🔧 FIX: 導航按鈕邏輯 - sub_items 和導航應並存，不互斥
    const hideMapBtn =
        activity.hide_navigation ||
        ["家中", "家裡", "機上", "飛機上", "等待登機", "home", "on plane", "boarding"].some(k => (activity.place || "").toLowerCase().includes(k)) ||
        (activity.category === 'transport' && !isMapNavigationUrl(activity.link_url) && !activity.lat) ||
        isHeader;

    const openGoogleMap = (e: React.MouseEvent) => {
        e.stopPropagation()
        if (isMapNavigationUrl(activity.link_url)) {
            openExternalLink(activity.link_url!)
            return
        }
        const latNum = typeof activity.lat === 'string' ? parseFloat(activity.lat) : activity.lat
        const lngNum = typeof activity.lng === 'string' ? parseFloat(activity.lng) : activity.lng
        const hasValidNavCoords =
            typeof latNum === 'number' &&
            typeof lngNum === 'number' &&
            Number.isFinite(latNum) &&
            Number.isFinite(lngNum) &&
            Math.abs(latNum) <= 90 &&
            Math.abs(lngNum) <= 180 &&
            !(latNum === 0 && lngNum === 0)
        const query = hasValidNavCoords
            ? `${latNum},${lngNum}`
            : (activity.place || activity.place_name || "")
        const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
        openExternalLink(url)
    }

    const getIcon = () => {
        if (isHeader) return <Lightbulb className="w-3.5 h-3.5" />
        const cat = activity.category ? activity.category.toLowerCase().trim() : "sightseeing"
        const title = (activity.place || "").toLowerCase()
        if (cat === "food" || title.includes("餐廳") || title.includes("restaurant") || title.includes("cafe")) return <Utensils className="w-3.5 h-3.5" />
        if (cat === "transport" || title.includes("車站") || title.includes("機場") || title.includes("station") || title.includes("airport")) return <Train className="w-3.5 h-3.5" />
        if (cat === "shopping" || title.includes("百貨") || title.includes("超市") || title.includes("department") || title.includes("market") || title.includes("mall")) return <ShoppingBag className="w-3.5 h-3.5" />
        if (cat === "hotel" || title.includes("飯店") || title.includes("民宿") || title.includes("hotel") || title.includes("hostel")) return <Bed className="w-3.5 h-3.5" />
        return <Camera className="w-3.5 h-3.5" />
    }

    const renderContent = () => {
        // 🆕 支援多圖片：優先使用 image_urls，fallback 到 image_url
        const uploadedImages = activity.image_urls?.length
            ? activity.image_urls
            : (activity.image_url ? [activity.image_url] : [])

        const previewCandidates = [
            activity.preview_metadata?.mapillary_thumb,
            activity.preview_metadata?.map_image,
            activity.preview_metadata?.og_image,
        ].filter((u): u is string => Boolean(u))

        const previewImage = previewCandidates.find((u) => !failedImageUrls.includes(u))

        // 合併陣列：上傳圖片優先，最後補上系統預覽圖
        const images = [...uploadedImages]
        if (previewImage && !images.includes(previewImage)) {
            images.push(previewImage)
        }

        const availableImages = images.filter((url) => !failedImageUrls.includes(url))
        const displayImageUrl = availableImages[0]
        const hasImage = Boolean(displayImageUrl)

        return (
            <div className="w-full">
                {/* 1. 頂部列：左側 [ ⠿ ① 09:00 ] 膠囊 + 分類標籤，右側三點選單 */}
                <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        {/* 時序膠囊 */}
                        {isHeader ? (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700 text-xs font-bold shadow-2xs shrink-0 select-none">
                                <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                                <span>INFO</span>
                            </div>
                        ) : (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 shadow-2xs select-none shrink-0">
                                {/* 拖曳把手 */}
                                {dragHandleProps && (
                                    <button
                                        type="button"
                                        {...dragHandleProps}
                                        data-drag-handle="true"
                                        aria-label={t('tc_drag_sort') || "Drag to sort"}
                                        onPointerDown={(e) => {
                                            e.stopPropagation()
                                            dragHandleProps.onPointerDown?.(e)
                                        }}
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            dragHandleProps.onClick?.(e)
                                        }}
                                        className="p-0.5 -ml-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing touch-none transition-colors border-0 bg-transparent flex items-center justify-center"
                                    >
                                        <GripVertical className="w-3.5 h-3.5" />
                                    </button>
                                )}
                                {/* 序號徽章 */}
                                <span className="w-4.5 h-4.5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[10px] font-bold flex items-center justify-center shrink-0">
                                    {index}
                                </span>
                                {/* 時間 */}
                                <span className={cn(
                                    "text-xs tracking-tight",
                                    (!activity.time || activity.time === "未定" || activity.time_slot === "未定" || activity.time === "Unscheduled")
                                        ? "text-amber-600 dark:text-amber-400 font-semibold text-[11px]"
                                        : "font-mono font-bold text-slate-700 dark:text-slate-200"
                                )}>
                                    {(!activity.time || activity.time === "未定" || activity.time_slot === "未定" || activity.time === "Unscheduled")
                                        ? (t('poi_time_unset') || "未定")
                                        : (activity.time || activity.time_slot)}
                                </span>
                            </div>
                        )}

                        {/* 分類標籤 */}
                        {!isHeader && (
                            <span className={cn(
                                "text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border flex items-center gap-1 font-medium truncate shrink-0",
                                activity.category === 'transport'
                                    ? "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600"
                                    : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                            )}>
                                {getIcon()} <span className="truncate max-w-24 sm:max-w-none">{activity.category || "sightseeing"}</span>
                            </span>
                        )}

                        {/* 私密標籤 */}
                        {activity.is_private && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200/60 dark:border-amber-700/60 flex items-center gap-1 font-medium shrink-0">
                                🔒 <span className="hidden sm:inline">{t('private') || "Private"}</span>
                            </span>
                        )}
                    </div>

                    {/* 右側：iOS 玻璃圓盤三點選單 */}
                    <div className="shrink-0" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    onPointerDown={handleMenuPointerDown}
                                    onPointerMove={handleMenuPointerMove}
                                    onPointerUp={handleMenuPointerUp}
                                    onClick={handleMenuClick}
                                    className="h-7 w-7 rounded-full transition-all touch-manipulation flex items-center justify-center p-0 shadow-xs active:scale-90 bg-slate-100/90 hover:bg-slate-200/90 dark:bg-slate-800/90 dark:hover:bg-slate-700/90 text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white backdrop-blur-md border border-slate-200/80 dark:border-slate-700/80"
                                >
                                    <MoreHorizontal className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-35" onClick={(e) => e.stopPropagation()}>
                                <DropdownMenuItem onClick={() => onEdit(activity)} className="py-2.5 text-xs">
                                    <Edit className="w-3.5 h-3.5 mr-2" /> {t('tc_edit_all')}
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-red-600 py-2.5 text-xs" onClick={() => onDelete(activity.id || '')}>
                                    <Trash2 className="w-3.5 h-3.5 mr-2" /> {t('delete')}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>

                {/* 2. 主內容區：左側資訊，右側縮圖 (無 mr-8!) */}
                <div className="flex items-start justify-between gap-3">
                    {/* 左側資訊區 */}
                    <div className="flex-1 min-w-0 pr-1">
                        <div className="flex items-start gap-2 mb-1 min-w-0">
                            <h3 className={cn("min-w-0 flex-1 font-bold text-slate-900 dark:text-white leading-snug wrap-break-word [word-break:break-word] whitespace-normal", isHeader ? "text-xl" : "text-base")}>
                                <span>{activity.place || (isHeader ? "Notice" : "Unknown Place")}</span>
                            </h3>
                            {syncMeta && <SyncStatusBadge status={syncMeta.status} errorMessage={syncMeta.errorMessage} />}
                        </div>

                        {/* 活動 Tags (置於標題下方，防止小螢幕頂部擠壓) */}
                        {activity.tags && activity.tags.length > 0 && (
                            <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                                {activity.tags.slice(0, 3).map((tag: string) => (
                                    <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/60 font-medium">
                                        #{tag}
                                    </span>
                                ))}
                            </div>
                        )}

                        <p className={cn(
                            "text-slate-600 dark:text-slate-300 leading-relaxed font-light whitespace-pre-wrap wrap-break-word [word-break:break-word]",
                            isHeader ? "text-sm mb-3" : "text-xs mb-2.5 line-clamp-2"
                        )}>
                            {activity.desc || t('tc_add_memo_hint')}
                        </p>

                        {/* 附屬表格 (若有 - 依原邏輯展示，Header 與一般行程均完整渲染) */}
                        {activity.sub_items && activity.sub_items.length > 0 && (
                            <div
                                className="mb-2.5 overflow-x-auto rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 touch-pan-x"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                            >
                                <Table className="w-full table-fixed min-w-56">
                                    <TableBody>
                                        {activity.sub_items.map((item: SubItem, i: number) => (
                                            <TableRow key={i} className="border-b border-slate-100 dark:border-slate-700 last:border-0">
                                                <TableCell className="py-1.5 px-2.5 align-top w-[calc(100%-36px)]">
                                                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">{item.name}</div>
                                                    {item.desc && <div className="text-[9px] text-slate-500 dark:text-slate-400 truncate">{item.desc}</div>}
                                                </TableCell>
                                                {item.link ? (
                                                    <TableCell className="py-1 px-1.5 text-right align-middle w-9 shrink-0">
                                                        <button
                                                            type="button"
                                                            className="p-1 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                                                            onPointerDown={(e) => e.stopPropagation()}
                                                            onClick={(e) => { e.stopPropagation(); openExternalLink(item.link); }}
                                                        >
                                                            <ExternalLink className="w-2.5 h-2.5" />
                                                        </button>
                                                    </TableCell>
                                                ) : <TableCell className="w-0 p-0" />}
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}

                        {/* 按鈕區 */}
                        <div className="flex items-center gap-2" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                            {!hideMapBtn && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-[11px] bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-lg"
                                    onClick={openGoogleMap}
                                >
                                    <MapPin className="w-3 h-3 mr-1 text-emerald-600" /> {t('tc_navigate')}
                                </Button>
                            )}

                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                                onClick={(e) => {
                                    e.stopPropagation()
                                    if (onOpenDetail) {
                                        onOpenDetail(activity)
                                    } else {
                                        setShowDetail(true)
                                    }
                                }}
                            >
                                <StickyNote className="w-3 h-3 mr-1 text-amber-500" /> {t('tc_local_memo')}
                            </Button>
                        </div>
                    </div>

                    {/* 右側 80px 圓角縮圖 (無 mr-8!) */}
                    {!isHeader && hasImage && (
                        <div
                            className="w-20 h-20 rounded-xl overflow-hidden relative border border-slate-200/80 dark:border-slate-700/80 shrink-0 self-start shadow-2xs group-hover:scale-102 transition-transform bg-slate-100 dark:bg-slate-800 cursor-pointer"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                                e.stopPropagation()
                                setShowPhotoPreview(true)
                            }}
                        >
                            <Image
                                src={getOptimizedImageUrl(displayImageUrl, 320)}
                                alt={activity.place || "Thumbnail"}
                                fill
                                className="object-cover"
                                unoptimized
                                onError={() => {
                                    if (displayImageUrl) {
                                        setFailedImageUrls((prev) => (prev.includes(displayImageUrl) ? prev : [...prev, displayImageUrl]))
                                    }
                                }}
                            />
                            {availableImages.length > 1 && (
                                <div className="absolute bottom-1 right-1 bg-black/65 backdrop-blur-xs text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full ring-1 ring-white/20">
                                    +{availableImages.length - 1}
                                </div>
                            )}
                            {displayImageUrl === activity.preview_metadata?.mapillary_thumb && (
                                <div className="absolute top-1 left-1 bg-emerald-600/90 text-white text-[8px] font-bold px-1 py-0.2 rounded">
                                    360°
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        )
    }

    // 🗺️ 檢查座標是否有效以決定可點擊狀態
    const hasValidCoords = Boolean(
        activity.lat && activity.lng &&
        !isNaN(typeof activity.lat === 'string' ? parseFloat(activity.lat) : activity.lat) &&
        !isNaN(typeof activity.lng === 'string' ? parseFloat(activity.lng) : activity.lng)
    )

    // 🗺️ 卡片本體點擊聚焦地圖處理 (防禦性排除按鈕、選單、輸入、表格、拖曳手把、彈窗等互動區)
    const handleCardClick = (e: React.MouseEvent) => {
        const target = e.target as HTMLElement
        if (target.closest('button, [role="menuitem"], input, a, table, [data-drag-handle], [role="dialog"], [data-slot="dialog-content"]')) return

        const rawLat = activity.lat
        const rawLng = activity.lng
        const lat = typeof rawLat === 'string' ? parseFloat(rawLat) : (typeof rawLat === 'number' ? rawLat : null)
        const lng = typeof rawLng === 'string' ? parseFloat(rawLng) : (typeof rawLng === 'number' ? rawLng : null)

        if (lat !== null && lng !== null && !isNaN(lat) && !isNaN(lng)) {
            window.dispatchEvent(new CustomEvent('tabidachi-focus-map-activity', {
                detail: {
                    id: activity.id,
                    lat,
                    lng,
                    place: activity.place
                }
            }))
        }
    }

    return (
        <>
            <div
                onClick={handleCardClick}
                className={cn(
                    "timeline-card w-full relative p-4 sm:p-5 rounded-2xl transition-all duration-200 shadow-xs active:scale-[0.995] group mb-3.5",
                    hasValidCoords ? "cursor-pointer" : "cursor-default",
                    isHeader ? "bg-amber-50/30 dark:bg-amber-900/20 border-2 border-amber-200/70 dark:border-amber-700/70" :
                        (activity.is_highlight
                            ? "bg-amber-50/15 dark:bg-amber-950/20 border-2 border-amber-400 dark:border-amber-500 shadow-[0_0_16px_rgba(251,191,36,0.22)] dark:shadow-[0_0_20px_rgba(245,158,11,0.18)]"
                            : "bg-white dark:bg-slate-800/90 border-2 border-slate-200/90 dark:border-slate-700/85 hover:border-slate-300 dark:hover:border-slate-600"
                        )
                )}
            >
                {renderContent()}
            </div>

            <DetailDialog
                open={showDetail}
                onOpenChange={setShowDetail}
                activity={activity}
                onUpdateActivity={onUpdateActivity}
                tripContext={tripContext}
            />

            {/* 🆕 全螢幕圖片預覽 (支援多圖片) */}
            <Dialog open={showPhotoPreview} onOpenChange={setShowPhotoPreview}>
                <DialogContent
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="max-w-[95vw] max-h-[90vh] p-0 bg-black/95 border-0 flex items-center justify-center"
                >
                    <DialogHeader className="sr-only">
                        <DialogTitle>{t('tc_photo_preview')}</DialogTitle>
                        <DialogDescription>
                            {t('tc_photo_preview_desc')}
                        </DialogDescription>
                    </DialogHeader>
                    <PhotoGalleryPreview
                        activity={activity}
                        onClose={() => setShowPhotoPreview(false)}
                    />
                </DialogContent>
            </Dialog>
        </>
    )
})

// --- 升級版彈窗 (可編輯備忘錄) ---
interface DetailDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    activity: Activity
    onUpdateActivity: (id: string, updates: Partial<Activity>) => Promise<boolean>
    tripContext?: TripContext
}

function DetailDialog({ open, onOpenChange, activity, onUpdateActivity, tripContext }: DetailDialogProps) {
    const { t, lang } = useLanguage()
    const zh = lang === 'zh'
    // Use activity.id + open as key to reset state when activity changes
    const [isEditing, setIsEditing] = useState(false)
    const [note, setNote] = useState(activity.memo || "")
    const [mediaLink, setMediaLink] = useState(activity.website_link || "")
    const [reservationCode, setReservationCode] = useState(activity.reservation_code || "")
    const [cost, setCost] = useState(activity.cost !== undefined && activity.cost !== null ? String(activity.cost) : "")
    // 👇 新增：連結列表狀態
    const [links, setLinks] = useState<SubItem[]>(activity.sub_items || [])
    const [saving, setSaving] = useState(false)
    const [fetchingMapillary, setFetchingMapillary] = useState(false) // 🆕 抓取街景中
    const [showCompareTickets, setShowCompareTickets] = useState(false) // 🆕 已填預約碼時展開極小比價／加購列
    const comparePanelId = useId()
    const isOnline = useOnlineStatus()
    const trimmedReservationCode = reservationCode.trim()
    const hasReservation = Boolean(trimmedReservationCode)
    const wasOpenRef = useRef(false)
    const lastSyncedPropsRef = useRef<{
        id: Activity["id"]
        memo: Activity["memo"]
        sub_items: Activity["sub_items"]
        website_link: Activity["website_link"]
        reservation_code: Activity["reservation_code"]
        cost: Activity["cost"]
    } | null>(null)

    // 🔧 FIX: Sync props cleanly on open or real upstream prop changes without snapping back after Save,
    //    and always clear abandoned edit state when the dialog closes.
    useEffect(() => {
        if (!open) {
            wasOpenRef.current = false
            setIsEditing(false)
            return
        }
        if (isEditing) return

        const prev = lastSyncedPropsRef.current
        const isFreshOpen = !wasOpenRef.current
        const propsChanged =
            !prev ||
            prev.id !== activity.id ||
            prev.memo !== activity.memo ||
            prev.sub_items !== activity.sub_items ||
            prev.website_link !== activity.website_link ||
            prev.reservation_code !== activity.reservation_code ||
            prev.cost !== activity.cost

        wasOpenRef.current = true
        if (!isFreshOpen && !propsChanged) return

        lastSyncedPropsRef.current = {
            id: activity.id,
            memo: activity.memo,
            sub_items: activity.sub_items,
            website_link: activity.website_link,
            reservation_code: activity.reservation_code,
            cost: activity.cost,
        }
        setNote(activity.memo || "")
        setMediaLink(activity.website_link || "")
        setLinks(activity.sub_items || [])
        setReservationCode(activity.reservation_code || "")
        setCost(activity.cost !== undefined && activity.cost !== null ? String(activity.cost) : "")
    }, [open, activity.id, activity.memo, activity.sub_items, activity.website_link, activity.reservation_code, activity.cost, isEditing])

    // 🛡️ 獨立生命週期重設：僅在開關彈窗、切換景點、進出編輯態或預約碼有無狀態切換時收合比價列，避免 SWR 背景重驗誤收合
    useEffect(() => {
        setShowCompareTickets(false)
    }, [open, activity.id, isEditing, hasReservation])

    const handleDialogOpenChange = (nextOpen: boolean) => {
        if (!nextOpen) {
            setIsEditing(false)
            setShowCompareTickets(false)
        }
        onOpenChange(nextOpen)
    }

    const handleCancelEdit = () => {
        lastSyncedPropsRef.current = {
            id: activity.id,
            memo: activity.memo,
            sub_items: activity.sub_items,
            website_link: activity.website_link,
            reservation_code: activity.reservation_code,
            cost: activity.cost,
        }
        setNote(activity.memo || "")
        setMediaLink(activity.website_link || "")
        setLinks(activity.sub_items || [])
        setReservationCode(activity.reservation_code || "")
        setCost(activity.cost !== undefined && activity.cost !== null ? String(activity.cost) : "")
        setIsEditing(false)
    }

    const handleSave = async () => {
        if (saving) return // 防止重複點擊
        setSaving(true)
        try {
            // 🆕 優化：在儲存前過濾完全空白的連結
            const filteredLinks = links.filter(l => l.name?.trim() || l.link?.trim())

            // 🛡️ 數值安全過濾：防止 NaN 與無效非數字輸入污染後端
            const rawCost = cost.trim() === '' ? undefined : Number(cost)
            const safeCost = (rawCost !== undefined && Number.isFinite(rawCost) && rawCost >= 0) ? rawCost : undefined
            const nextReservationCode = reservationCode.trim()

            // 🆕 關鍵修復：整合為單一 API 呼叫，徹底解決並發 500 錯誤與 UI 不同步
            const success = await onUpdateActivity(activity.id || '', {
                memo: note,
                website_link: mediaLink,
                sub_items: filteredLinks,
                reservation_code: nextReservationCode,
                cost: safeCost
            })

            if (success) {
                lastSyncedPropsRef.current = {
                    id: activity.id,
                    memo: activity.memo,
                    sub_items: activity.sub_items,
                    website_link: activity.website_link,
                    reservation_code: activity.reservation_code,
                    cost: activity.cost,
                }
                setReservationCode(nextReservationCode)
                setLinks(filteredLinks)
                setCost(safeCost !== undefined ? String(safeCost) : "")
                toast.success(t('tc_saved'))
                setIsEditing(false)
            }
        } finally {
            setSaving(false)
        }
    }

    // 連結操作
    const addLink = () => setLinks([...links, { name: "", desc: "", link: "" }])
    const removeLink = (idx: number) => setLinks(links.filter((_, i) => i !== idx))
    const updateLink = (idx: number, field: keyof SubItem, val: string) => {
        setLinks(prev => prev.map((link, i) =>
            i === idx ? { ...link, [field]: val } : link
        ))
    }

    const handleFetchMapillary = async () => {
        if (!activity.lat || !activity.lng) return;
        setFetchingMapillary(true);
        try {
            const image = await searchNearbyImage(activity.lat, activity.lng);
            if (image) {
                // 上傳至 Cloudinary 獲取永久 URL
                const permanentUrl = await uploadMapillaryToCloudinary(image.thumb_1024_url, image.id);
                
                const success = await onUpdateActivity(activity.id!, {
                    preview_metadata: {
                        ...activity.preview_metadata,
                        mapillary_thumb: permanentUrl || image.thumb_1024_url,
                        mapillary_image_id: image.id,
                        mapillary_is_pano: image.is_pano
                    }
                });
                if (success) {
                    toast.success(t('mapillary_fetch_success') || 'Street view image fetched');
                }
            } else {
                toast.error(t('mapillary_no_coverage') || 'No street imagery available');
            }
        } catch {
            toast.error('Failed to fetch street view');
        } finally {
            setFetchingMapillary(false);
        }
    }

    return (
        <Dialog open={open} onOpenChange={handleDialogOpenChange}>
            <DialogContent
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className={cn(
                    "p-0 gap-0 overflow-hidden bg-stone-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl duration-300",
                    "inset-x-0 bottom-0 top-auto translate-x-0 translate-y-0 w-full max-w-full rounded-t-[24px] rounded-b-none max-h-[85dvh] pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
                    "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:max-w-lg md:sm:max-w-xl sm:rounded-2xl sm:max-h-[80vh] sm:pb-0"
                )}
            >
                {/* 📱 iOS 原生 Grabber 膠囊抓手 (僅手機端顯示) */}
                <div className="w-full flex justify-center pt-3 pb-1 sm:hidden shrink-0 select-none">
                    <div className="w-10 h-1 bg-slate-300 dark:bg-slate-600 rounded-full" />
                </div>
                <div className="px-6 py-4 sm:p-6 bg-white dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 shrink-0 pr-12 min-w-0">
                    <DialogHeader>
                        <DialogTitle className="text-xl sm:text-2xl font-serif font-bold text-slate-900 dark:text-white wrap-break-word [word-break:break-word] whitespace-normal leading-snug text-left">
                            {activity.place || "Details"}
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            {t('tc_detail_desc')}
                        </DialogDescription>
                    </DialogHeader>
                </div>
                <ScrollArea className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain">
                    <div className="p-6 pb-12 sm:pb-6 space-y-6 min-w-0">

                        {/* 1. 攻略/簡介 (唯讀) */}
                        <div className="space-y-2">
                            <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                <Info className="w-3.5 h-3.5 text-slate-400" /> {zh ? "景點簡介與攻略" : "Info & Guide"}
                            </h4>
                            <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-800 p-4 rounded-xl border border-slate-100 dark:border-slate-700 shadow-2xs whitespace-pre-wrap wrap-break-word [word-break:break-word]">
                                {activity.desc || t('tc_no_desc')}
                            </div>
                        </div>

                        {/* 2. 預約代碼與預估花費 (就地展示與即時編輯) */}
                        <div className="space-y-2">
                            <div className="flex justify-between items-center">
                                <h4 className="text-xs font-bold text-indigo-500 dark:text-indigo-400 uppercase tracking-widest flex items-center gap-2">
                                    <span>🎫</span> {zh ? "預約代碼與預估花費" : "Reservation & Cost"}
                                </h4>
                                {!isEditing && (
                                    <button
                                        type="button"
                                        onClick={() => setIsEditing(true)}
                                        className="text-xs text-blue-500 hover:underline flex items-center gap-1 font-medium"
                                    >
                                        <Edit className="w-3 h-3" /> {t('edit')}
                                    </button>
                                )}
                            </div>

                            {isEditing ? (
                                <div className="grid grid-cols-2 gap-3 p-3.5 bg-white dark:bg-slate-800 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 shadow-2xs">
                                    <div className="space-y-1">
                                        <Label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            {t('tc_reservation_code')}
                                        </Label>
                                        <Input
                                            value={reservationCode}
                                            onChange={(e) => setReservationCode(e.target.value)}
                                            placeholder={zh ? "訂位代號 / PNR" : "PNR / Code"}
                                            className="h-9 text-xs font-mono bg-slate-50 dark:bg-slate-900"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            {t('tc_estimated_cost')}
                                        </Label>
                                        <Input
                                            type="number"
                                            value={cost}
                                            onChange={(e) => setCost(e.target.value)}
                                            placeholder={zh ? "金額" : "Amount"}
                                            className="h-9 text-xs font-mono bg-slate-50 dark:bg-slate-900"
                                        />
                                    </div>
                                </div>
                            ) : (
                                (trimmedReservationCode || (cost && cost !== "0")) ? (
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="p-3 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-700 shadow-2xs flex items-center justify-between">
                                            <div className="min-w-0 pr-2">
                                                <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-0.5">
                                                    {t('tc_reservation_code')}
                                                </div>
                                                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 font-mono truncate">
                                                    {trimmedReservationCode || (zh ? "無代碼" : "None")}
                                                </div>
                                            </div>
                                            {trimmedReservationCode && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (navigator?.clipboard?.writeText) {
                                                            navigator.clipboard.writeText(trimmedReservationCode)
                                                                .then(() => toast.success(zh ? "預約代碼已複製 ✓" : "Code copied ✓"))
                                                                .catch(() => toast.info(trimmedReservationCode))
                                                        } else {
                                                            toast.info(trimmedReservationCode)
                                                        }
                                                    }}
                                                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 transition-colors shrink-0"
                                                    title={zh ? "複製預約代碼" : "Copy code"}
                                                >
                                                    <Copy className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>

                                        <div className="p-3 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-700 shadow-2xs">
                                            <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-0.5">
                                                {t('tc_estimated_cost')}
                                            </div>
                                            <div className="text-xs font-bold text-slate-800 dark:text-slate-100 font-mono">
                                                {cost ? `¥${formatCurrency(Number(cost))}` : (zh ? "未設定" : "None")}
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setIsEditing(true)}
                                        className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-700 bg-white/50 dark:bg-slate-800/40 text-slate-400 hover:text-indigo-600 text-xs flex items-center justify-center gap-1.5 transition-colors"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>{zh ? "新增預約代碼或預估花費" : "Add reservation code or cost"}</span>
                                    </button>
                                )
                            )}

                            {/* 🎯 情境直埋：未填預約代碼時顯示完整門票列；已填預約碼時收斂為極小「比價／加購」入口供旅伴各自訂票 */}
                            {!isEditing && isTicketableActivity(activity) && (() => {
                                const spotName = (activity.place || activity.place_name || "").trim()
                                const ticketCtx: TripContext = {
                                    ...(tripContext || {}),
                                    customActivityQuery: spotName,
                                    lang: lang as "zh" | "en",
                                }
                                const ticketItems = [
                                    {
                                        id: "klook",
                                        emoji: "🎫",
                                        label: "Klook",
                                        url: buildContextualPlatformUrl("klook", ticketCtx, "card_ticket"),
                                        accent: "orange" as const,
                                    },
                                    {
                                        id: "kkday",
                                        emoji: "🎪",
                                        label: "KKday",
                                        url: buildContextualPlatformUrl("kkday", ticketCtx, "card_ticket"),
                                        accent: "emerald" as const,
                                    },
                                    {
                                        id: "tripcom_activity",
                                        emoji: "🌏",
                                        label: "Trip.com",
                                        url: buildContextualPlatformUrl("tripcom", { ...ticketCtx, serviceType: "activity" }, "card_ticket"),
                                        accent: "sky" as const,
                                    },
                                ]
                                if (!hasReservation) {
                                    return (
                                        <ContextualAffiliatePillRow
                                            placement="card_ticket"
                                            compact
                                            hint={t("booking_ctx_ticket_hint")}
                                            items={ticketItems}
                                        />
                                    )
                                }
                                const hasActiveTicketUrl = ticketItems.some((item) => Boolean(item.url && item.url.trim()))
                                if (!isOnline || !hasActiveTicketUrl) {
                                    return null
                                }
                                const rawCompareLabel = t("booking_ctx_ticket_compare_add")
                                const compareAddLabel =
                                    rawCompareLabel && rawCompareLabel !== "booking_ctx_ticket_compare_add"
                                        ? rawCompareLabel
                                        : (zh ? "比價／加購" : "Compare / Add-on")
                                return (
                                    <div className="space-y-1.5 pt-0.5">
                                        <div className="flex items-center justify-end">
                                            <button
                                                type="button"
                                                data-testid="card-ticket-compare-toggle"
                                                aria-expanded={showCompareTickets}
                                                aria-controls={showCompareTickets ? comparePanelId : undefined}
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    setShowCompareTickets((prev) => !prev)
                                                }}
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 bg-slate-100/80 hover:bg-indigo-50/80 dark:bg-slate-800/80 dark:hover:bg-indigo-950/50 border border-slate-200/80 dark:border-slate-700/75 transition-colors touch-manipulation cursor-pointer"
                                            >
                                                <span aria-hidden="true">🎫</span>
                                                <span>{compareAddLabel}</span>
                                                <ChevronDown
                                                    className={cn(
                                                        "w-2.5 h-2.5 transition-transform duration-150",
                                                        showCompareTickets && "rotate-180"
                                                    )}
                                                    aria-hidden="true"
                                                />
                                            </button>
                                        </div>
                                        {showCompareTickets && (
                                            <div id={comparePanelId}>
                                                <ContextualAffiliatePillRow
                                                    placement="card_ticket"
                                                    compact
                                                    hint={t("booking_ctx_ticket_hint")}
                                                    items={ticketItems}
                                                />
                                            </div>
                                        )}
                                    </div>
                                )
                            })()}
                        </div>

                        {/* 3. Memo & Links (私密備忘與外部連結) */}
                        <div className="space-y-2">
                            <div className="flex justify-between items-center">
                                <h4 className="text-xs font-bold text-amber-500 dark:text-amber-400 uppercase tracking-widest flex items-center gap-2">
                                    <StickyNote className="w-3.5 h-3.5" /> {zh ? "私密備忘與連結" : "Memo & Links"}
                                </h4>
                                {!isEditing && (
                                    <button onClick={() => setIsEditing(true)} className="text-xs text-blue-500 hover:underline flex items-center gap-1 font-medium">
                                        <Edit className="w-3 h-3" /> {t('edit')}
                                    </button>
                                )}
                            </div>

                            {isEditing ? (
                                <div className="space-y-4 bg-white dark:bg-slate-800 p-3 rounded-xl border border-amber-200 dark:border-amber-700 shadow-2xs">
                                    {/* Memo 編輯 - 使用 RichTextarea */}
                                    <RichTextarea
                                        value={note}
                                        onChange={setNote}
                                        placeholder={t('tc_memo_placeholder')}
                                        className="bg-yellow-50/30"
                                        minHeight="80px"
                                    />

                                    {/* 連結編輯 */}
                                    <div className="space-y-2">
                                        <Label className="text-[10px] text-slate-400 uppercase font-semibold">{t('tc_links_label')}</Label>
                                        {links.map((link, i) => (
                                            <div key={i} className="space-y-1 p-2 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-700 relative">
                                                <button onClick={() => removeLink(i)} className="absolute top-1 right-1 text-slate-300 hover:text-red-500"><X className="w-3 h-3" /></button>
                                                <Input className="h-7 text-xs" placeholder={t('tc_link_name_ph')} value={link.name || ""} onChange={e => updateLink(i, 'name', e.target.value)} />
                                                <Input className="h-7 text-xs" placeholder={t('tc_link_desc_ph')} value={link.desc || ""} onChange={e => updateLink(i, 'desc', e.target.value)} />
                                                <Input className="h-7 text-xs font-mono text-blue-600" placeholder="https://..." value={link.link || ""} onChange={e => updateLink(i, 'link', e.target.value)} />
                                            </div>
                                        ))}
                                        <Button size="sm" variant="outline" onClick={addLink} className="w-full h-7 text-xs">{t('tc_add_link')}</Button>
                                    </div>

                                    <div className="flex gap-2 justify-end pt-2 border-t border-slate-100 dark:border-slate-700">
                                        <Button size="sm" variant="ghost" onClick={handleCancelEdit} disabled={saving}>{t('cancel')}</Button>
                                        <Button size="sm" onClick={handleSave} disabled={saving} className="bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-xs">
                                            {saving ? t('saving') : t('tc_save_changes')}
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                // 唯讀顯示模式
                                <div className="space-y-3">
                                    {/* Memo 顯示 - 使用 RichDisplay */}
                                    <div
                                        className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed bg-yellow-50/50 dark:bg-amber-900/20 p-4 rounded-xl border border-dashed border-amber-200 dark:border-amber-700 cursor-text hover:bg-yellow-50 dark:hover:bg-amber-900/30 transition-colors"
                                        onClick={() => setIsEditing(true)}
                                    >
                                        {note ? <RichDisplay text={note} /> : <span className="text-slate-400 italic flex items-center gap-2"><Plus className="w-3 h-3" /> {t('tc_add_memo')}</span>}
                                    </div>

                                    {/* Links 顯示 (如果有) - 🛡️ 自適應語意化清單：徹底擺脫 Table 佈局約束，文字多行自適應折行，按鈕永不被擠出 */}
                                    {links.length > 0 && (
                                        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-2xs bg-white dark:bg-slate-800 divide-y divide-slate-100 dark:divide-slate-700/60">
                                            {links.map((item: SubItem, i: number) => (
                                                <div key={i} className="p-3 flex items-start justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition-colors">
                                                    <div className="flex-1 min-w-0 space-y-1">
                                                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100 wrap-break-word [word-break:break-word] leading-snug">
                                                            {item.name}
                                                        </div>
                                                        {item.desc && (
                                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 wrap-break-word [word-break:break-word] leading-relaxed whitespace-pre-wrap">
                                                                {item.desc}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {item.link && (
                                                        <button
                                                            type="button"
                                                            className="shrink-0 p-1.5 mt-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors"
                                                            onClick={(e) => { e.stopPropagation(); openExternalLink(item.link); }}
                                                            title={zh ? "開啟外部連結" : "Open link"}
                                                        >
                                                            <ExternalLink className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* 4. 街景預覽 (移至最底部) */}
                        {activity.lat && activity.lng && (
                            <div className="p-3.5 bg-emerald-50/50 dark:bg-emerald-900/10 rounded-xl border border-emerald-100 dark:border-emerald-800 space-y-2.5">
                                <div className="flex items-center gap-1.5">
                                    <Camera className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-bold tracking-wider">
                                        {t('mapillary_streetview') || 'Street View'}
                                    </span>
                                    {activity.preview_metadata?.mapillary_is_pano && (
                                        <span className="text-[9px] bg-emerald-200/60 dark:bg-emerald-800/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded-full font-bold">360°</span>
                                    )}
                                </div>
                                {/* Row 1: [Copy] [Coordinates] */}
                                <div className="flex gap-1.5 items-center">
                                    <button
                                        type="button"
                                        className="h-8 w-8 shrink-0 flex items-center justify-center rounded-md border border-emerald-200 dark:border-emerald-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 transition-colors"
                                        onClick={() => {
                                            const lat = typeof activity.lat === 'string' ? parseFloat(activity.lat) : activity.lat
                                            const lng = typeof activity.lng === 'string' ? parseFloat(activity.lng) : activity.lng
                                            navigator.clipboard.writeText(`${lat}, ${lng}`)
                                            toast.success(zh ? '座標已複製 ✓' : 'Coordinates copied ✓')
                                        }}
                                        title={zh ? "複製座標" : "Copy coordinates"}
                                    >
                                        <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    </button>
                                    <div className="h-8 text-xs flex-1 flex items-center px-3 bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 rounded-md text-slate-600 dark:text-slate-300 font-mono">
                                        {(typeof activity.lat === 'string' ? parseFloat(activity.lat) : activity.lat)?.toFixed(5)}, {(typeof activity.lng === 'string' ? parseFloat(activity.lng) : activity.lng)?.toFixed(5)}
                                    </div>
                                </div>
                                {/* Row 2: [Fetch Street View Button] — 滿版 */}
                                <Button
                                    size="sm"
                                    className="w-full h-9 text-xs bg-emerald-500 hover:bg-emerald-600 text-white border-0 gap-1.5 font-bold shadow-xs"
                                    onClick={handleFetchMapillary}
                                    disabled={fetchingMapillary}
                                >
                                    <Camera className="w-3.5 h-3.5" />
                                    {fetchingMapillary ? '...' : (t('fetch_streetview') || 'Fetch Street View')}
                                </Button>
                                {activity.preview_metadata?.mapillary_thumb && (
                                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 text-center font-medium">✓ Street view image loaded</p>
                                )}
                            </div>
                        )}
                    </div>
                </ScrollArea>

            </DialogContent>
        </Dialog>
    )
}

// --- 🆕 多圖片藝廊預覽元件 ---
interface PhotoGalleryPreviewProps {
    activity: Activity
    onClose: () => void
}

function PhotoGalleryPreview({ activity, onClose }: PhotoGalleryPreviewProps) {
    // 🆕 Image Hunter: 結合上傳的圖片與自動抓取的街景/預覽圖，讓它們共存
    const uploadedImages = activity.image_urls?.length
        ? activity.image_urls
        : (activity.image_url ? [activity.image_url] : [])

    const previewCandidates = [
        activity.preview_metadata?.mapillary_thumb,
        activity.preview_metadata?.map_image,
        activity.preview_metadata?.og_image,
    ].filter((u): u is string => Boolean(u))

    const [failedUrls, setFailedUrls] = useState<string[]>([])
    const previewImage = previewCandidates.find((u) => !failedUrls.includes(u))

    // 合併陣列：上傳圖片優先，最後補上系統預覽圖 (如果還不在清單中的話)
    const images = [...uploadedImages]
    if (previewImage && !images.includes(previewImage)) {
        images.push(previewImage)
    }

    const visibleImages = images.filter((url) => !failedUrls.includes(url))
    const [currentIndex, setCurrentIndex] = useState(0)

    if (images.length === 0) return null
    if (visibleImages.length === 0) {
        return (
            <div className="relative w-full h-[50vh] flex flex-col items-center justify-center gap-3 text-slate-300">
                <Camera className="w-10 h-10 opacity-40" />
                <p className="text-sm opacity-75">Image unavailable</p>
                <Button variant="secondary" size="sm" onClick={onClose}>
                    Close
                </Button>
            </div>
        )
    }

    const safeIndex = Math.min(currentIndex, visibleImages.length - 1)
    const activeImage = visibleImages[safeIndex]

    return (
        <div className="relative w-full h-[80vh] flex flex-col justify-center">
            <ZoomableImage
                src={getOptimizedImageUrl(activeImage, 1024)}
                alt={activity.place || "Preview"}
                onClose={onClose}
                onError={() => {
                    if (activeImage) {
                        setFailedUrls((prev) => (prev.includes(activeImage) ? prev : [...prev, activeImage]))
                    }
                }}
            />

            {/* 🆕 圖片導航指示器 (Dots) */}
            {visibleImages.length > 1 && (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 flex gap-1.5 z-50">
                    {visibleImages.map((_, i) => (
                        <button
                            key={i}
                            onClick={(e) => { e.stopPropagation(); setCurrentIndex(i); }}
                            className={cn(
                                "w-2 h-2 rounded-full transition-all duration-300",
                                i === safeIndex
                                    ? "bg-white scale-125 shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                                    : "bg-white/30 hover:bg-white/50"
                            )}
                        />
                    ))}
                </div>
            )}

            {/* 🆕 左右切換按鈕 (中心側邊) */}
            {visibleImages.length > 1 && (
                <>
                    <button
                        onClick={(e) => { e.stopPropagation(); setCurrentIndex((prev) => (prev - 1 + visibleImages.length) % visibleImages.length); }}
                        className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center bg-black/40 hover:bg-black/60 text-white rounded-full backdrop-blur-sm transition-all z-50"
                    >
                        <span className="text-xl">←</span>
                    </button>
                    <button
                        onClick={(e) => { e.stopPropagation(); setCurrentIndex((prev) => (prev + 1) % visibleImages.length); }}
                        className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center bg-black/40 hover:bg-black/60 text-white rounded-full backdrop-blur-sm transition-all z-50"
                    >
                        <span className="text-xl">→</span>
                    </button>
                </>
            )}

            {/* 🆕 頁碼顯示 */}
            {visibleImages.length > 1 && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/50 text-white text-xs px-3 py-1.5 rounded-full backdrop-blur-sm z-50">
                    {safeIndex + 1} / {visibleImages.length}
                </div>
            )}
        </div>
    )
}
