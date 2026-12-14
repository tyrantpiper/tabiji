"use client"

import React, { useState, useMemo } from "react"
import { Calendar as CalendarIcon, Clock, ChevronLeft, ChevronRight, Check } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { useHaptic } from "@/lib/hooks"
import { useLanguage } from "@/lib/LanguageContext"
import {
    MAX_TRIP_DAYS,
    addDaysLocal,
    clampTripDay,
    diffDaysLocal,
    formatLocalYmd,
    parseLocalYmd,
} from "@/lib/trip-days"

interface SingleDateCalendarPopoverProps {
    dayNumber: number
    totalDays?: number
    tripStartDate?: string | null
    onChangeDay: (dayNumber: number, dateStr?: string) => void
    triggerClassName?: string
}

export function SingleDateCalendarPopover({
    dayNumber,
    totalDays = 1,
    tripStartDate,
    onChangeDay,
    triggerClassName,
}: SingleDateCalendarPopoverProps) {
    const [open, setOpen] = useState(false)
    const { lang } = useLanguage()
    const zh = lang === "zh"
    const haptic = useHaptic()

    const safeTotalDays = Math.min(
        MAX_TRIP_DAYS,
        Math.max(1, Number.isFinite(totalDays) ? Math.floor(totalDays) : 1)
    )
    const safeDayNumber = clampTripDay(dayNumber, safeTotalDays)
    const parsedStartDate = useMemo(() => parseLocalYmd(tripStartDate), [tripStartDate])

    // 依據 tripStartDate 與夾止後的 safeDayNumber 計算目前對應的日期
    const computedDateStr = useMemo(() => {
        if (!parsedStartDate) return null
        const d = addDaysLocal(parsedStartDate, safeDayNumber - 1)
        const mm = String(d.getMonth() + 1).padStart(2, "0")
        const dd = String(d.getDate()).padStart(2, "0")
        return `${mm}/${dd}`
    }, [parsedStartDate, safeDayNumber])

    // 當前日曆瀏覽月份
    const [viewDate, setViewDate] = useState(() => {
        const base = parseLocalYmd(tripStartDate)
        if (base) {
            const selected = addDaysLocal(base, safeDayNumber - 1)
            return new Date(selected.getFullYear(), selected.getMonth(), 1)
        }
        return new Date()
    })

    const handleOpenChange = (nextOpen: boolean) => {
        if (nextOpen && parsedStartDate) {
            const selected = addDaysLocal(parsedStartDate, safeDayNumber - 1)
            setViewDate(new Date(selected.getFullYear(), selected.getMonth(), 1))
        }
        setOpen(nextOpen)
    }

    const year = viewDate.getFullYear()
    const month = viewDate.getMonth() // 0-indexed

    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const firstDayOfWeek = new Date(year, month, 1).getDay() // 0 = Sun

    // 鎖定月曆切月範圍於原行程起迄月份，防止使用者切入全禁用的無關年份/月份
    const tripEndDate = useMemo(
        () => (parsedStartDate ? addDaysLocal(parsedStartDate, safeTotalDays - 1) : null),
        [parsedStartDate, safeTotalDays]
    )
    const currentMonthKey = year * 12 + month
    const minMonthKey = parsedStartDate
        ? parsedStartDate.getFullYear() * 12 + parsedStartDate.getMonth()
        : currentMonthKey
    const maxMonthKey = tripEndDate
        ? tripEndDate.getFullYear() * 12 + tripEndDate.getMonth()
        : currentMonthKey
    const canGoPrevMonth = currentMonthKey > minMonthKey
    const canGoNextMonth = currentMonthKey < maxMonthKey

    const weekLabels = zh ? ["日", "一", "二", "三", "四", "五", "六"] : ["S", "M", "T", "W", "T", "F", "S"]
    const monthTitle = zh
        ? `${year}年 ${month + 1}月`
        : new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" }).format(new Date(year, month, 1))

    const handleSelectDayPill = (dNum: number) => {
        haptic.tap()
        const clamped = clampTripDay(dNum, safeTotalDays)
        const ymd = parsedStartDate ? formatLocalYmd(addDaysLocal(parsedStartDate, clamped - 1)) : undefined
        onChangeDay(clamped, ymd)
        setOpen(false)
    }

    const handleSelectCalendarDay = (dayOfMonth: number) => {
        if (!parsedStartDate) return
        const selectedDate = new Date(year, month, dayOfMonth)
        const targetDayNum = diffDaysLocal(parsedStartDate, selectedDate) + 1
        if (targetDayNum < 1 || targetDayNum > safeTotalDays) {
            return
        }
        haptic.tap()
        onChangeDay(targetDayNum, formatLocalYmd(selectedDate))
        setOpen(false)
    }

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className={cn(
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors border",
                        "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200",
                        "dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700",
                        triggerClassName
                    )}
                >
                    <CalendarIcon className="w-3 h-3 text-emerald-500" />
                    <span>Day {safeDayNumber}</span>
                    {computedDateStr && <span className="opacity-70 text-[10px]">({computedDateStr})</span>}
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                sideOffset={6}
                className="w-72 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-180"
            >
                {/* 標頭 */}
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 mb-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <CalendarIcon className="w-3.5 h-3.5 text-emerald-500" />
                        {zh ? "選擇行程天數 / 日期" : "Select Day / Date"}
                    </span>
                    <span className="text-[10px] text-slate-400">Day {safeDayNumber}</span>
                </div>

                {/* 快捷天數膠囊列 */}
                <div className={parsedStartDate ? "mb-3" : ""}>
                    <span className="text-[10px] font-semibold text-slate-400 block mb-1.5">
                        {zh ? "天數快捷切換" : "Quick Day Switch"}
                    </span>
                    <div className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar">
                        {Array.from({ length: safeTotalDays }, (_, i) => i + 1).map((d) => (
                            <button
                                key={d}
                                type="button"
                                onClick={() => handleSelectDayPill(d)}
                                className={cn(
                                    "shrink-0 px-2.5 py-1 text-xs rounded-lg font-medium transition-all",
                                    d === safeDayNumber
                                        ? "bg-emerald-500 text-white shadow-xs font-bold"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                                )}
                            >
                                Day {d}
                            </button>
                        ))}
                    </div>
                </div>

                {/* 僅在具合法行程起始日時渲染微型日曆，且嚴格鎖定於原行程區間 */}
                {parsedStartDate && (
                    <>
                        {/* 微型日曆切換標頭 */}
                        <div className="flex items-center justify-between mb-1.5 px-1">
                            <button
                                type="button"
                                aria-label={zh ? "上個月" : "Previous month"}
                                disabled={!canGoPrevMonth}
                                onClick={() => {
                                    if (canGoPrevMonth) setViewDate(new Date(year, month - 1, 1))
                                }}
                                className={cn(
                                    "p-1 rounded-full transition-colors",
                                    canGoPrevMonth
                                        ? "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                        : "text-slate-300 dark:text-slate-700 opacity-40 cursor-not-allowed"
                                )}
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                {monthTitle}
                            </span>
                            <button
                                type="button"
                                aria-label={zh ? "下個月" : "Next month"}
                                disabled={!canGoNextMonth}
                                onClick={() => {
                                    if (canGoNextMonth) setViewDate(new Date(year, month + 1, 1))
                                }}
                                className={cn(
                                    "p-1 rounded-full transition-colors",
                                    canGoNextMonth
                                        ? "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                        : "text-slate-300 dark:text-slate-700 opacity-40 cursor-not-allowed"
                                )}
                            >
                                <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>

                        {/* 星期標頭 */}
                        <div className="grid grid-cols-7 text-center text-[10px] font-bold text-slate-400 mb-1">
                            {weekLabels.map((w, idx) => (
                                <div key={idx} className={idx === 0 || idx === 6 ? "text-rose-400" : ""}>
                                    {w}
                                </div>
                            ))}
                        </div>

                        {/* 月曆格子 */}
                        <div className="grid grid-cols-7 gap-1 text-center">
                            {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
                                <div key={`pad-${idx}`} className="h-6" />
                            ))}
                            {Array.from({ length: daysInMonth }, (_, idx) => idx + 1).map((d) => {
                                const cellDate = new Date(year, month, d)
                                const cellDayNum = diffDaysLocal(parsedStartDate, cellDate) + 1
                                const isInRange = cellDayNum >= 1 && cellDayNum <= safeTotalDays
                                const isSelected = isInRange && cellDayNum === safeDayNumber

                                return (
                                    <button
                                        key={d}
                                        type="button"
                                        disabled={!isInRange}
                                        aria-disabled={!isInRange}
                                        onClick={() => handleSelectCalendarDay(d)}
                                        className={cn(
                                            "h-6 w-full text-xs rounded-md flex items-center justify-center font-medium transition-colors",
                                            isSelected
                                                ? "bg-emerald-500 text-white font-bold shadow-xs"
                                                : isInRange
                                                    ? "bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 font-semibold"
                                                    : "text-slate-300 dark:text-slate-600 opacity-45 cursor-not-allowed"
                                        )}
                                    >
                                        {d}
                                    </button>
                                )
                            })}
                        </div>
                    </>
                )}
            </PopoverContent>
        </Popover>
    )
}


interface ClockTimePickerPopoverProps {
    time: string
    onChangeTime: (time: string) => void
    triggerClassName?: string
}

export function ClockTimePickerPopover({
    time,
    onChangeTime,
    triggerClassName,
}: ClockTimePickerPopoverProps) {
    const [open, setOpen] = useState(false)
    const { lang } = useLanguage()
    const zh = lang === "zh"
    const haptic = useHaptic()

    // 常用時段預設膠囊
    const timePresets = [
        { label: zh ? "🌅 09:00 上午" : "🌅 09:00 Morning", value: "09:00" },
        { label: zh ? "☀️ 12:00 午餐" : "☀️ 12:00 Lunch", value: "12:00" },
        { label: zh ? "☕ 14:30 下午" : "☕ 14:30 Afternoon", value: "14:30" },
        { label: zh ? "🌙 18:30 晚餐" : "🌙 18:30 Dinner", value: "18:30" },
        { label: zh ? "🌃 21:00 宵夜" : "🌃 21:00 Night", value: "21:00" },
    ]

    const handleSelectPreset = (val: string) => {
        haptic.tap()
        onChangeTime(val)
        setOpen(false)
    }

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className={cn(
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors border",
                        "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200",
                        "dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700",
                        triggerClassName
                    )}
                >
                    <Clock className="w-3 h-3 text-amber-500" />
                    <span>{time || "12:00"}</span>
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                sideOffset={6}
                className="w-64 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-180"
            >
                {/* 標頭 */}
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 mb-2.5">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-500" />
                        {zh ? "選擇抵達時間" : "Select Arrival Time"}
                    </span>
                    <span className="text-xs font-mono font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-md">
                        {time || "12:00"}
                    </span>
                </div>

                {/* 常用時段膠囊 */}
                <div className="space-y-1 mb-3">
                    <span className="text-[10px] font-semibold text-slate-400 block mb-1">
                        {zh ? "快捷時段" : "Quick Presets"}
                    </span>
                    <div className="grid grid-cols-1 gap-1">
                        {timePresets.map((preset) => (
                            <button
                                key={preset.value}
                                type="button"
                                onClick={() => handleSelectPreset(preset.value)}
                                className={cn(
                                    "flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors",
                                    time === preset.value
                                        ? "bg-amber-500 text-white font-bold"
                                        : "bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                                )}
                            >
                                <span>{preset.label}</span>
                                {time === preset.value && <Check className="w-3.5 h-3.5" />}
                            </button>
                        ))}
                    </div>
                </div>

                {/* 自訂精確時間輸入 */}
                <div>
                    <span className="text-[10px] font-semibold text-slate-400 block mb-1">
                        {zh ? "自訂時間 (時:分)" : "Custom Time"}
                    </span>
                    <input
                        type="time"
                        value={time || "12:00"}
                        onChange={(e) => {
                            haptic.tap()
                            onChangeTime(e.target.value)
                        }}
                        className="w-full h-8 px-2 text-xs text-center font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-1 focus:ring-amber-500"
                    />
                </div>
            </PopoverContent>
        </Popover>
    )
}
