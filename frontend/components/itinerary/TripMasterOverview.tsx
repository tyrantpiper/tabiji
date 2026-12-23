"use client"

import React, { useState, useEffect, useMemo } from "react"
import { motion } from "framer-motion"
import { 
    Calendar, 
    MapPin, 
    Sparkles, 
    Clock, 
    ArrowRight, 
    Coins, 
    Plus, 
    Utensils, 
    Hotel, 
    Train, 
    ShoppingBag, 
    Camera
} from "lucide-react"
import { Trip, Activity, DailyLocation } from "@/lib/itinerary-types"
import { useLanguage } from "@/lib/LanguageContext"
import { resolveDayLocation, type ResolvedLocation } from "@/lib/location-resolver"
import { DailyWeatherStrip } from "@/components/itinerary/DailyWeatherStrip"
import { MultiDayMasterMap } from "@/components/itinerary/MultiDayMasterMap"
import { useWeatherStore, fetchFiveDayForecastWithDedup } from "@/lib/stores/weatherStore"
import { PublicHoliday, getHolidayDisplayName } from "@/lib/stores/holidayStore"
import type { POIBasicData } from "@/components/POIDetailDrawer"

interface TripMasterOverviewProps {
    currentTrip?: Trip
    dayNumbers: number[]
    getDateInfo: (dayNum: number) => { date: string; week: string }
    dailyLocs: Record<number, DailyLocation>
    holidaysByDay?: Record<number, PublicHoliday>
    onSelectDay: (day: number) => void
    onAddActivityToDay: (day: number) => void
    onAddPOI?: (poi: POIBasicData, time: string, notes?: string, targetDay?: number) => void
}

/**
 * 🗺️ Helper: Get category icon with appropriate coloring
 */
function getCategoryIcon(category?: string) {
    switch (category?.toLowerCase()) {
        case "food":
        case "restaurant":
            return <Utensils className="w-3.5 h-3.5 text-amber-500" />
        case "hotel":
        case "accommodation":
            return <Hotel className="w-3.5 h-3.5 text-indigo-500" />
        case "transport":
        case "flight":
        case "transit":
            return <Train className="w-3.5 h-3.5 text-blue-500" />
        case "shopping":
            return <ShoppingBag className="w-3.5 h-3.5 text-rose-500" />
        case "sightseeing":
        case "attraction":
        default:
            return <Camera className="w-3.5 h-3.5 text-emerald-500" />
    }
}

export function TripMasterOverview({
    currentTrip,
    dayNumbers,
    getDateInfo,
    dailyLocs,
    holidaysByDay,
    onSelectDay,
    onAddActivityToDay,
    onAddPOI,
}: TripMasterOverviewProps) {
    const { t, lang } = useLanguage()

    // 📊 Metrics Calculation
    const metrics = useMemo(() => {
        if (!currentTrip?.days || !Array.isArray(currentTrip.days)) {
            return {
                totalSpots: 0,
                totalCost: 0,
                cities: [] as string[],
                currency: currentTrip?.currency || "TWD",
                highlightSpotsCount: 0
            }
        }

        let spotCount = 0
        let totalCost = 0
        let highlightCount = 0
        const citySet = new Set<string>()

        // Collect cities from dailyLocs
        Object.values(dailyLocs || {}).forEach((loc) => {
            if (loc?.name) citySet.add(loc.name.split(",")[0].trim())
        })

        // Collect from activities
        currentTrip.days.forEach((d) => {
            if (d.activities) {
                d.activities.forEach((act) => {
                    spotCount += 1
                    if (act.cost || act.cost_amount) {
                        totalCost += Number(act.cost ?? act.cost_amount ?? 0)
                    }
                    if (act.is_highlight) {
                        highlightCount += 1
                    }
                })
            }
        })

        const inferredCurrency = currentTrip?.currency || 
            currentTrip.days.flatMap(d => d.activities || []).find(a => a.currency)?.currency || 
            "TWD"

        return {
            totalSpots: spotCount,
            totalCost,
            cities: Array.from(citySet),
            currency: inferredCurrency,
            highlightSpotsCount: highlightCount
        }
    }, [currentTrip, dailyLocs])

    // Group activities by day for fast lookup
    const activitiesByDay = useMemo(() => {
        const map: Record<number, Activity[]> = {}
        if (currentTrip?.days) {
            currentTrip.days.forEach((d) => {
                map[Number(d.day)] = d.activities || []
            })
        }
        return map
    }, [currentTrip])

    // 📍 1. Resolve locations for all days using 4-tier fallback engine
    const dayLocations = useMemo(() => {
        const map: Record<number, ResolvedLocation> = {}
        dayNumbers.forEach((d) => {
            map[d] = resolveDayLocation(d, dailyLocs, activitiesByDay[d] || [], currentTrip?.title || "")
        })
        return map
    }, [dayNumbers, dailyLocs, activitiesByDay, currentTrip?.title])

    // 🌤️ 2. Unique location clusters for deduplicated weather queries (~1.1km)
    const uniqueClusters = useMemo(() => {
        const clusters = new Map<string, { lat: number; lng: number }>()
        Object.values(dayLocations).forEach((loc) => {
            const key = `${loc.lat.toFixed(2)}_${loc.lng.toFixed(2)}`
            if (!clusters.has(key)) {
                clusters.set(key, { lat: loc.lat, lng: loc.lng })
            }
        })
        return clusters
    }, [dayLocations])

    // 📦 3. 響應式天氣狀態機綁定 (Reactive Store Subscription)
    const fiveDayCache = useWeatherStore((s) => s.fiveDayCache)
    const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({})

    // 本地時區安全鍵 (避免 UTC 跨日時區漂移)
    const todayStr = useMemo(() => new Date().toLocaleDateString('en-CA'), [])

    // 座標指紋 (防禦父層 SWR reference 抖動引發的無效 Cleanup)
    const clusterFingerprint = useMemo(() => {
        return Array.from(uniqueClusters.keys()).sort().join("|")
    }, [uniqueClusters])

    // 觸發層：僅在座標指紋或本地日期實質改變時發起，徹底解除 isMounted 誤殺
    useEffect(() => {
        uniqueClusters.forEach(({ lat, lng }, clusterKey) => {
            const cacheKey = `${clusterKey}_5d_${todayStr}`
            // 優先檢查全域狀態機快取
            if (useWeatherStore.getState().fiveDayCache?.[cacheKey]?.data) {
                return
            }

            setLoadingMap((prev) => ({ ...prev, [clusterKey]: true }))
            fetchFiveDayForecastWithDedup(lat, lng, todayStr)
                .finally(() => {
                    setLoadingMap((prev) => ({ ...prev, [clusterKey]: false }))
                })
        })
    }, [clusterFingerprint, uniqueClusters, todayStr])

    return (
        <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
            {/* 🌟 1. Master Trip Pulse Metrics Card */}
            <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="bg-linear-to-br from-slate-900 via-slate-800 to-indigo-950 text-white rounded-2xl p-5 sm:p-6 shadow-xl border border-slate-700/50 relative overflow-hidden"
            >
                {/* Background Ambient Glow */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl z-0 pointer-events-none" />
                <div className="absolute bottom-0 left-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-2xl z-0 pointer-events-none" />

                <div className="relative z-10 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <span className="p-2 bg-white/10 rounded-xl backdrop-blur-md">
                                <Sparkles className="w-5 h-5 text-amber-300" />
                            </span>
                            <div>
                                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white flex items-center gap-2">
                                    {currentTrip?.title || t('ov_trip_pulse')}
                                </h2>
                                <p className="text-xs text-slate-300 flex items-center gap-1.5 mt-0.5">
                                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                    {currentTrip?.start_date || "—"} ~ {currentTrip?.end_date || "—"}
                                </p>
                            </div>
                        </div>

                        {metrics.cities.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {metrics.cities.map((city, idx) => (
                                    <span 
                                        key={idx}
                                        className="text-[11px] font-medium bg-white/15 px-2.5 py-1 rounded-full backdrop-blur-md flex items-center gap-1 text-slate-200 border border-white/10"
                                    >
                                        <MapPin className="w-3 h-3 text-slate-300 dark:text-slate-400" />
                                        {city}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Stat Badges Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10">
                        <div className="bg-white/5 rounded-xl p-3 border border-white/5">
                            <p className="text-[11px] text-slate-400 font-medium">{t('ov_total_days')}</p>
                            <p className="text-lg sm:text-xl font-bold text-white mt-0.5">{dayNumbers.length} <span className="text-xs font-normal text-slate-300">Days</span></p>
                        </div>
                        <div className="bg-white/5 rounded-xl p-3 border border-white/5">
                            <p className="text-[11px] text-slate-400 font-medium">{t('ov_total_spots')}</p>
                            <p className="text-lg sm:text-xl font-bold text-emerald-300 mt-0.5">{metrics.totalSpots} <span className="text-xs font-normal text-slate-300">Spots</span></p>
                        </div>
                        <div className="bg-white/5 rounded-xl p-3 border border-white/5">
                            <p className="text-[11px] text-slate-400 font-medium">{t('ov_total_budget')}</p>
                            <p className="text-lg sm:text-xl font-bold text-amber-300 mt-0.5">
                                {metrics.totalCost > 0 ? (
                                    <>
                                        {metrics.totalCost.toLocaleString()}{" "}
                                        <span className="text-xs font-normal text-slate-300">{metrics.currency}</span>
                                    </>
                                ) : "—"}
                            </p>
                        </div>
                        <div className="bg-white/5 rounded-xl p-3 border border-white/5">
                            <p className="text-[11px] text-slate-400 font-medium">{t('ov_cities_visited')}</p>
                            <p className="text-lg sm:text-xl font-bold text-sky-300 mt-0.5">
                                {metrics.cities.length > 0 ? metrics.cities.length : 1} <span className="text-xs font-normal text-slate-300">Cities</span>
                            </p>
                        </div>
                    </div>
                </div>
            </motion.div>

            {/* 🗺️ 全行程多天軌跡地圖疊加 (Full-Trip Multi-Day Route Mesh) */}
            <MultiDayMasterMap 
                trip={currentTrip} 
                onSelectDay={onSelectDay} 
                onAddPOI={onAddPOI}
                onScrollToDay={(d) => {
                    const card = document.getElementById(`overview-day-card-${d}`)
                    if (card) {
                        card.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                }}
            />

            {/* 🗓️ 2. Day-by-Day Master Timeline Cards */}
            <div className="space-y-4">
                {dayNumbers.map((d, index) => {
                    const { date, week } = getDateInfo(d)
                    const activities = activitiesByDay[d] || []
                    const resolvedLoc = dayLocations[d]
                    const dailyLocation = dailyLocs[d]?.name || resolvedLoc?.name
                    const clusterKey = resolvedLoc ? `${resolvedLoc.lat.toFixed(2)}_${resolvedLoc.lng.toFixed(2)}` : ""
                    const cacheKey = clusterKey ? `${clusterKey}_5d_${todayStr}` : ""
                    const forecastItems = cacheKey ? fiveDayCache?.[cacheKey]?.data : undefined
                    const isWeatherLoading = clusterKey ? loadingMap[clusterKey] : false
                    const hasActivities = activities.length > 0
                    const dayTotalCost = activities.reduce((sum, item) => sum + Number(item.cost ?? item.cost_amount ?? 0), 0)
                    const dayHoliday = holidaysByDay?.[d]
                    const dayHolidayName = dayHoliday ? getHolidayDisplayName(dayHoliday, lang) : undefined

                    return (
                        <motion.div
                            key={d}
                            id={`overview-day-card-${d}`}
                            initial={{ opacity: 0, y: 15 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.25, delay: index * 0.04 }}
                            className="bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-sm hover:shadow-md border border-slate-200/80 dark:border-slate-700 transition-all group"
                        >
                            {/* Day Header Row */}
                            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700/60 pb-3 mb-3 gap-2">
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <div className="w-12 h-12 shrink-0 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-xl flex flex-col items-center justify-center font-bold shadow-sm">
                                        <span className="text-[10px] opacity-75 leading-tight">{week}</span>
                                        <span className="text-sm font-extrabold leading-tight">D{d}</span>
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                Day {d} · {date}
                                            </h3>
                                            {dailyLocation && (
                                                <span className="text-[11px] font-medium text-[#1E2927] dark:text-[#E5EBEA] bg-black/5 dark:bg-white/10 px-2 py-0.5 rounded-full border border-black/10 dark:border-white/10 flex items-center gap-1 shrink-0">
                                                    <MapPin className="w-3 h-3 text-[#1E2927] dark:text-[#E5EBEA]" />
                                                    {dailyLocation.split(",")[0].trim()}
                                                </span>
                                            )}
                                            {dayHolidayName && (
                                                <span
                                                    title={dayHolidayName}
                                                    className="inline-flex items-center gap-1 max-w-[180px] text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded-full border border-rose-200/80 dark:border-rose-800/60"
                                                >
                                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                                                    <span className="truncate">{dayHolidayName}</span>
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                                            {activities.length} {t('ov_total_spots')}
                                            {dayTotalCost > 0 && ` · ${t('ov_daily_estimated_cost')}: ${dayTotalCost.toLocaleString()} ${metrics.currency || "TWD"}`}
                                        </p>
                                    </div>
                                </div>

                                {/* Jump to Day Button - Compact Details with Arrow */}
                                <button
                                    onClick={() => onSelectDay(d)}
                                    className="shrink-0 px-2.5 py-1 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 flex items-center gap-1 transition-all group-hover:bg-slate-900 group-hover:text-white dark:group-hover:bg-slate-100 dark:group-hover:text-slate-900 active:scale-95 cursor-pointer whitespace-nowrap shadow-2xs"
                                    aria-label={`Jump to Day ${d}`}
                                >
                                    <span>{t('ov_view_day')}</span>
                                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                                </button>
                            </div>

                            {/* 🌤️ 5-Day Live Microclimate Strip */}
                            <div className="my-2.5 -mx-0.5" onClick={(e) => e.stopPropagation()}>
                                <DailyWeatherStrip
                                    dayNumber={d}
                                    locationName={dailyLocation?.split(",")[0]?.trim()}
                                    forecastItems={forecastItems}
                                    isLoading={isWeatherLoading}
                                    targetDate={date}
                                    onRetry={() => {
                                        if (resolvedLoc) {
                                            setLoadingMap((prev) => ({ ...prev, [clusterKey]: true }))
                                            fetchFiveDayForecastWithDedup(resolvedLoc.lat, resolvedLoc.lng, todayStr)
                                                .finally(() => {
                                                    setLoadingMap((prev) => ({ ...prev, [clusterKey]: false }))
                                                })
                                        }
                                    }}
                                />
                            </div>

                            {/* Activities Timeline Stream */}
                            {hasActivities ? (
                                <div 
                                    onClick={() => onSelectDay(d)}
                                    className="space-y-2 cursor-pointer rounded-xl p-1.5 -mx-1.5 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition-colors"
                                >
                                    {activities.map((act, actIdx) => (
                                        <div 
                                            key={act.id || actIdx}
                                            className="flex items-center justify-between text-xs py-1.5 px-2 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 w-11 shrink-0 flex items-center gap-1">
                                                    <Clock className="w-3 h-3 opacity-60" />
                                                    {act.time || act.time_slot || "—"}
                                                </span>
                                                <span className="shrink-0 p-1 bg-white dark:bg-slate-800 rounded-md shadow-2xs">
                                                    {getCategoryIcon(act.category)}
                                                </span>
                                                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                                    {act.place || act.place_name || "Untitled Spot"}
                                                </span>
                                                {act.is_highlight && (
                                                    <span className="text-[10px] bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 px-1.5 py-0.2 rounded font-semibold shrink-0">
                                                        ⭐
                                                    </span>
                                                )}
                                            </div>

                                            {/* Cost or Tag Pill */}
                                            <div className="flex items-center gap-2 shrink-0">
                                                {(act.cost || act.cost_amount) ? (
                                                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-0.5">
                                                        <Coins className="w-3 h-3 text-amber-500" />
                                                        {Number(act.cost ?? act.cost_amount).toLocaleString()}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                /* 🌱 Empty Day State */
                                <div className="py-4 px-3 rounded-xl bg-slate-50 dark:bg-slate-900/30 border border-dashed border-slate-200 dark:border-slate-700 text-center">
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-2.5">
                                        {t('ov_empty_day_prompt')}
                                    </p>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            onAddActivityToDay(d)
                                        }}
                                        className="min-h-9 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>{t('add_activity')}</span>
                                    </button>
                                </div>
                            )}
                        </motion.div>
                    )
                })}
            </div>
        </div>
    )
}
