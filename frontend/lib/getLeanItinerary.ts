"use client"

import {
    TripDaysSource,
    addDaysLocal,
    formatLocalYmd,
    parseLocalYmd,
    resolveTripTotalDays,
} from "@/lib/trip-days"

/**
 * getLeanItinerary - 資料瘦身函數
 * 
 * 只提取 AI 需要的行程欄位，減少 Token 消耗
 * 排除：id, image_url, created_at, ui_flags 等
 */

export interface LeanItineraryItem {
    time: string
    place: string
    category?: string
    notes?: string       // This is the "Guide/Info" (desc)
    memo?: string        // 🆕 2026: User's private notes
    sub_items?: { name: string; desc?: string }[] // 🆕 2026: Sub-items
    is_highlight?: boolean
}

export interface LeanDay {
    day_number: number
    date: string
    items: LeanItineraryItem[]
    first_coord?: { lat: number; lng: number }
}

export interface LeanDailyLocation {
    name?: string
    lat?: number
    lng?: number
}

export interface LeanFlightLeg {
    dep_airport?: string
    arr_airport?: string
    dep_date?: string
    departure_at?: string
    airline?: string
    flight_no?: string
    is_user_configured?: boolean
}

type RawFlightLegInput = LeanFlightLeg & {
    code?: string
    arr_date?: string
    dep_time?: string
    arr_time?: string
    pnr?: string
    seat?: string
    terminal?: string
    pnrs?: unknown
    seats?: unknown
    terminals?: unknown
}

export interface LeanFlightInfo {
    outbound?: LeanFlightLeg[]
    inbound?: LeanFlightLeg[]
}

export interface LeanItinerary {
    title: string
    start_date: string | null
    end_date: string | null
    total_days: number
    days: LeanDay[]
    daily_locations?: Record<string | number, LeanDailyLocation>
    flight_info?: LeanFlightInfo
    // AI context additions
    day_notes?: Record<number, { icon?: string; title: string; content: string }[]>
    day_costs?: Record<number, { item: string; amount: string; note?: string }[]>
    day_checklists?: Record<number, { text: string; checked: boolean }[]> // 🆕 2026
    day_tickets?: Record<number, { name: string; price: string; note?: string }[]> // 🆕 2026
    weather_context?: string // 🆕 2026 Weather Neural context
    focused_day?: number // 🆕 2026 Focus
}

function parseValidCoord(
    latVal?: number | string | null,
    lngVal?: number | string | null
): { lat: number; lng: number } | undefined {
    if (
        (typeof latVal !== 'number' && typeof latVal !== 'string') ||
        (typeof lngVal !== 'number' && typeof lngVal !== 'string')
    ) {
        return undefined
    }
    if (typeof latVal === 'string' && !latVal.trim()) return undefined
    if (typeof lngVal === 'string' && !lngVal.trim()) return undefined
    const lat = Number(latVal)
    const lng = Number(lngVal)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined
    if (Math.abs(lat) < 1e-5 && Math.abs(lng) < 1e-5) return undefined
    return { lat, lng }
}

function isNonEmptyStr(val: unknown): boolean {
    return typeof val === 'string' && val.trim().length > 0
}

function isNonEmptyArr(val: unknown): boolean {
    return Array.isArray(val) && val.some((entry) => {
        if (typeof entry === 'string') return entry.trim().length > 0
        if (entry && typeof entry === 'object') {
            return Object.values(entry as Record<string, unknown>).some(isNonEmptyStr)
        }
        return false
    })
}

export function isDefaultPlaceholderFlight(leg: RawFlightLegInput): boolean {
    if (leg.is_user_configured === true) return false
    const dep = typeof leg.dep_airport === 'string' ? leg.dep_airport.trim().toUpperCase() : ''
    const arr = typeof leg.arr_airport === 'string' ? leg.arr_airport.trim().toUpperCase() : ''
    if (dep !== 'TPE' || arr !== 'NRT') return false

    const userFields = [
        leg.airline,
        leg.code,
        leg.flight_no,
        leg.dep_date,
        leg.departure_at,
        leg.arr_date,
        leg.dep_time,
        leg.arr_time,
        leg.pnr,
        leg.seat,
        leg.terminal,
    ]
    if (userFields.some(isNonEmptyStr)) return false
    if (isNonEmptyArr(leg.pnrs) || isNonEmptyArr(leg.seats) || isNonEmptyArr(leg.terminals)) {
        return false
    }
    return true
}

function extractLeanDailyLocations(
    raw: unknown
): Record<string | number, LeanDailyLocation> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const result: Record<string | number, LeanDailyLocation> = {}
    let count = 0
    for (const [k, val] of Object.entries(raw as Record<string, unknown>)) {
        if (!val || typeof val !== 'object') continue
        const rec = val as Record<string, unknown>
        const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : undefined
        const coord = parseValidCoord(
            (rec.lat ?? rec.location_lat) as number | string | null | undefined,
            (rec.lng ?? rec.location_lng) as number | string | null | undefined
        )
        if (!name && !coord) continue
        result[k] = {
            ...(name ? { name } : {}),
            ...(coord ? { lat: coord.lat, lng: coord.lng } : {}),
        }
        count += 1
    }
    return count > 0 ? result : undefined
}

/**
 * 將完整行程資料轉換為精簡版本
 * @param fullTrip - 來自 TripContext 的完整行程物件
 * @param items - 行程項目列表
 * @param dayNotes - 每日注意事項
 * @param dayCosts - 每日預估花費
 * @returns 精簡版行程或 null
 */
export function getLeanItinerary(
    fullTrip: ({
        title?: string
        start_date?: string | null
        end_date?: string | null
        flight_info?: { outbound?: RawFlightLegInput[]; inbound?: RawFlightLegInput[] } | null
    } & TripDaysSource) | null,
    items: Array<{
        day_number?: number
        time_slot?: string
        place_name?: string
        category?: string
        desc?: string        // Guide information
        memo?: string        // User private notes
        sub_items?: Array<{ name: string; desc?: string }>
        is_highlight?: boolean
        lat?: number | string | null
        lng?: number | string | null
        location_lat?: number | string | null
        location_lng?: number | string | null
    }>,
    dayNotes?: Record<number, { icon?: string; title: string; content: string }[]>,
    dayCosts?: Record<number, { item: string; amount: string; note?: string }[]>,
    dayChecklists?: Record<number, { text: string; checked: boolean }[]>,
    dayTickets?: Record<number, { name: string; price: string; note?: string }[]>,
    focusedDay?: number
): LeanItinerary | null {
    if (!fullTrip) return null

    const extractLeanFlightInfo = (
        raw?: { outbound?: RawFlightLegInput[]; inbound?: RawFlightLegInput[] } | null
    ): LeanFlightInfo | undefined => {
        if (!raw || typeof raw !== 'object') return undefined
        const mapLegs = (legs?: RawFlightLegInput[]): LeanFlightLeg[] | undefined => {
            if (!Array.isArray(legs) || legs.length === 0) return undefined
            const cleaned = legs
                .filter((leg) => leg && (leg.dep_airport || leg.arr_airport || leg.dep_date || leg.departure_at))
                .filter((leg) => !isDefaultPlaceholderFlight(leg))
                .map((leg) => ({
                    dep_airport: leg.dep_airport,
                    arr_airport: leg.arr_airport,
                    dep_date: leg.dep_date || leg.departure_at,
                    airline: leg.airline,
                    flight_no: leg.flight_no || leg.code,
                    is_user_configured: true,
                }))
            return cleaned.length > 0 ? cleaned : undefined
        }
        const outbound = mapLegs(raw.outbound)
        const inbound = mapLegs(raw.inbound)
        if (!outbound && !inbound) return undefined
        return { ...(outbound ? { outbound } : {}), ...(inbound ? { inbound } : {}) }
    }

    const leanFlightInfo = extractLeanFlightInfo(fullTrip.flight_info)
    const leanDailyLocations = extractLeanDailyLocations(fullTrip.daily_locations)
    const hasTitleOrFlight = Boolean(fullTrip.title?.trim() || leanFlightInfo || leanDailyLocations)
    if ((!items || items.length === 0) && !hasTitleOrFlight) return null

    // 按天數分組並保留每日首筆有效非零座標
    const dayMap = new Map<number, LeanItineraryItem[]>()
    const dayFirstCoordMap = new Map<number, { lat: number; lng: number }>()

    for (const item of items || []) {
        const dayNum = item.day_number || 1
        if (!dayMap.has(dayNum)) {
            dayMap.set(dayNum, [])
        }
        if (!dayFirstCoordMap.has(dayNum)) {
            const coord = parseValidCoord(
                item.lat ?? item.location_lat,
                item.lng ?? item.location_lng
            )
            if (coord) {
                dayFirstCoordMap.set(dayNum, coord)
            }
        }
        dayMap.get(dayNum)!.push({
            time: item.time_slot || "?",
            place: item.place_name || "Unknown",
            category: item.category,
            notes: item.desc,
            memo: item.memo,
            sub_items: item.sub_items,
            is_highlight: item.is_highlight
        })
    }

    // 轉換為 days 陣列
    const days: LeanDay[] = []
    const startDate = parseLocalYmd(fullTrip.start_date)

    const sortedDays = Array.from(dayMap.keys()).sort((a, b) => a - b)
    for (const dayNum of sortedDays) {
        let dateStr = ""
        if (startDate) {
            dateStr = formatLocalYmd(addDaysLocal(startDate, dayNum - 1))
        }

        // 按時間排序
        const dayItems = dayMap.get(dayNum) || []
        dayItems.sort((a, b) => a.time.localeCompare(b.time))

        const firstCoord = dayFirstCoordMap.get(dayNum)
        days.push({
            day_number: dayNum,
            date: dateStr,
            items: dayItems,
            ...(firstCoord ? { first_coord: firstCoord } : {}),
        })
    }

    const totalDays = resolveTripTotalDays({ ...fullTrip, items })

    return {
        title: fullTrip.title || "My Trip",
        start_date: fullTrip.start_date || null,
        end_date: fullTrip.end_date || null,
        total_days: totalDays,
        days,
        ...(leanDailyLocations ? { daily_locations: leanDailyLocations } : {}),
        ...(leanFlightInfo ? { flight_info: leanFlightInfo } : {}),
        day_notes: dayNotes,
        day_costs: dayCosts,
        day_checklists: dayChecklists,
        day_tickets: dayTickets,
        focused_day: focusedDay,
        weather_context: undefined // Will be filled by ChatWidget from global store
    }
}

/**
 * 🔒 2026 Privacy Shield
 * 修剪備忘錄中的私密資訊 (標記為 [PRIVATE] 的行)
 */
function applyPrivacyShield(memo?: string): string | undefined {
    if (!memo) return undefined
    return memo
        .split('\n')
        .filter(line => !line.includes('[PRIVATE]'))
        .join('\n')
        .trim()
}

/**
 * 將 LeanItinerary 轉為人類可讀的 Markdown 格式
 * @param lean - 精簡版行程
 * @param focusedDay - 用戶正在查看的天數 (會標記 👉)
 */
export function formatLeanItineraryForAI(
    lean: LeanItinerary,
    focusedDay?: number
): string {
    const effectiveDay = focusedDay ?? lean.focused_day
    const lines: string[] = [
        `📅 行程: ${lean.title}`,
        `日期: ${lean.start_date || "?"} ~ ${lean.end_date || "?"}`,
        `總天數: ${lean.total_days} 天`,
        ""
    ]

    for (const day of lean.days) {
        const prefix = day.day_number === effectiveDay ? "👉 " : ""
        lines.push(`${prefix}**Day ${day.day_number}** (${day.date || "?"})`)

        for (const item of day.items) {
            const isFocused = day.day_number === effectiveDay
            const categoryIcon = getCategoryIcon(item.category)
            const highlight = item.is_highlight ? "⭐ " : ""
            lines.push(`  ${item.time} ${categoryIcon} ${highlight}${item.place}`)

            // 🧠 2026 Adaptive Resolution: Only expand details for the focused day
            if (isFocused) {
                // Render Guide/Info (if any)
                if (item.notes) {
                    lines.push(`    [Guide] ${item.notes.replace(/\n/g, ' ')}`)
                }

                // Render User Memo (with Privacy Shield)
                const safeMemo = applyPrivacyShield(item.memo)
                if (safeMemo) {
                    lines.push(`    [User Note] ${safeMemo.replace(/\n/g, ' ')}`)
                }

                // Render Sub-items
                if (item.sub_items && item.sub_items.length > 0) {
                    for (const sub of item.sub_items) {
                        lines.push(`    - ${sub.name}${sub.desc ? `: ${sub.desc}` : ''}`)
                    }
                }
            }
        }
        lines.push("")
    }

    // Add day_notes if available for focused day
    if (lean.day_notes && effectiveDay && lean.day_notes[effectiveDay]) {
        lines.push("⚠️ **重點提醒:**")
        for (const note of lean.day_notes[effectiveDay]) {
            lines.push(`  ${note.icon || '•'} **${note.title}**: ${note.content}`)
        }
        lines.push("")
    }

    // Add day_costs if available for focused day
    if (lean.day_costs && effectiveDay && lean.day_costs[effectiveDay]) {
        lines.push("💰 **預估花費:**")
        for (const cost of lean.day_costs[effectiveDay]) {
            lines.push(`  - ${cost.item}: ${cost.amount}${cost.note ? ` (${cost.note})` : ''}`)
        }
        lines.push("")
    }

    // 🆕 2026 Checklist Integration
    if (lean.day_checklists && effectiveDay && lean.day_checklists[effectiveDay]) {
        const tasks = lean.day_checklists[effectiveDay]
        if (tasks.length > 0) {
            lines.push("✅ **當日清單:**")
            for (const task of tasks) {
                lines.push(`  [${task.checked ? 'x' : ' '}] ${task.text}`)
            }
            lines.push("")
        }
    }

    // 🆕 2026 Ticket/Reservation context
    if (lean.day_tickets && effectiveDay && lean.day_tickets[effectiveDay]) {
        const tickets = lean.day_tickets[effectiveDay]
        if (tickets.length > 0) {
            lines.push("🎟️ **門票/預約資訊:**")
            for (const ticket of tickets) {
                lines.push(`  - ${ticket.name}: ${ticket.price} (${ticket.note || '無備註'})`)
            }
            lines.push("")
        }
    }

    // 🆕 Add weather context if available
    if (lean.weather_context) {
        lines.push("🌡️ **實時天氣脈絡:**")
        lines.push(lean.weather_context)
        lines.push("")
    }

    return lines.join("\n")
}

function getCategoryIcon(category?: string): string {
    const icons: Record<string, string> = {
        transport: "🚃",
        food: "🍽️",
        hotel: "🏨",
        shopping: "🛍️",
        sightseeing: "📸"
    }
    return icons[category || ""] || "📍"
}
