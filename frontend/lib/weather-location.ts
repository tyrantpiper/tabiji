import { CITY_COORDS } from "@/lib/location-resolver"
import { formatLocalYmd } from "@/lib/trip-days"

export interface WeatherLocationEntry {
    lat: number
    lng: number
    name: string
    timezone: string
}

export interface WeatherLocationResult {
    name: string
    lat: number
    lng: number
    timezone: string
    timezoneResolved: boolean
    isDefaultFallback: boolean
}

export interface WeatherLocationInput {
    day?: number
    dailyLocs?: Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null } | undefined> | null
    days?: ReadonlyArray<{
        day?: number
        day_number?: number
        activities?: ReadonlyArray<{ place?: string; place_name?: string; lat?: number | string | null; lng?: number | string | null }>
        items?: ReadonlyArray<{ place?: string; place_name?: string; lat?: number | string | null; lng?: number | string | null }>
    }> | null
    items?: ReadonlyArray<{
        day_number?: number
        day?: number
        place?: string
        place_name?: string
        lat?: number | string | null
        lng?: number | string | null
        location_lat?: number | string | null
        location_lng?: number | string | null
    }> | null
    tripTitle?: string | null
    customLocationFallback?: string
    currentLocationFallback?: string
    formatEstimatedLocation?: (place: string) => string
}

const EXTRA_WEATHER_CITY_COORDS: Record<string, WeatherLocationEntry> = {
    // 台灣與日本補全
    "臺灣": { lat: 25.0330, lng: 121.5654, name: "台灣", timezone: "Asia/Taipei" },
    "台灣": { lat: 25.0330, lng: 121.5654, name: "台灣", timezone: "Asia/Taipei" },
    "Taiwan": { lat: 25.0330, lng: 121.5654, name: "Taiwan", timezone: "Asia/Taipei" },
    "日本": { lat: 35.6895, lng: 139.6917, name: "日本", timezone: "Asia/Tokyo" },
    "Japan": { lat: 35.6895, lng: 139.6917, name: "Japan", timezone: "Asia/Tokyo" },
    "韓國": { lat: 37.5665, lng: 126.9780, name: "韓國", timezone: "Asia/Seoul" },
    "Korea": { lat: 37.5665, lng: 126.9780, name: "Korea", timezone: "Asia/Seoul" },
    "濟州": { lat: 33.4996, lng: 126.5312, name: "濟州", timezone: "Asia/Seoul" },
    "Jeju": { lat: 33.4996, lng: 126.5312, name: "Jeju", timezone: "Asia/Seoul" },
    "澳門": { lat: 22.1987, lng: 113.5439, name: "澳門", timezone: "Asia/Macau" },
    "Macau": { lat: 22.1987, lng: 113.5439, name: "Macau", timezone: "Asia/Macau" },
    "Macao": { lat: 22.1987, lng: 113.5439, name: "Macao", timezone: "Asia/Macau" },
    "上海": { lat: 31.2304, lng: 121.4737, name: "上海", timezone: "Asia/Shanghai" },
    "Shanghai": { lat: 31.2304, lng: 121.4737, name: "Shanghai", timezone: "Asia/Shanghai" },
    "北京": { lat: 39.9042, lng: 116.4074, name: "北京", timezone: "Asia/Shanghai" },
    "Beijing": { lat: 39.9042, lng: 116.4074, name: "Beijing", timezone: "Asia/Shanghai" },
    "深圳": { lat: 22.5431, lng: 114.0579, name: "深圳", timezone: "Asia/Shanghai" },
    "Shenzhen": { lat: 22.5431, lng: 114.0579, name: "Shenzhen", timezone: "Asia/Shanghai" },

    // 東南亞與南亞/中東/非洲
    "泰國": { lat: 13.7563, lng: 100.5018, name: "泰國", timezone: "Asia/Bangkok" },
    "Thailand": { lat: 13.7563, lng: 100.5018, name: "Thailand", timezone: "Asia/Bangkok" },
    "越南": { lat: 21.0285, lng: 105.8542, name: "越南", timezone: "Asia/Ho_Chi_Minh" },
    "Vietnam": { lat: 21.0285, lng: 105.8542, name: "Vietnam", timezone: "Asia/Ho_Chi_Minh" },
    "河內": { lat: 21.0285, lng: 105.8542, name: "河內", timezone: "Asia/Ho_Chi_Minh" },
    "Hanoi": { lat: 21.0285, lng: 105.8542, name: "Hanoi", timezone: "Asia/Ho_Chi_Minh" },
    "胡志明": { lat: 10.8231, lng: 106.6297, name: "胡志明", timezone: "Asia/Ho_Chi_Minh" },
    "Ho Chi Minh": { lat: 10.8231, lng: 106.6297, name: "Ho Chi Minh", timezone: "Asia/Ho_Chi_Minh" },
    "馬來西亞": { lat: 3.1390, lng: 101.6869, name: "馬來西亞", timezone: "Asia/Kuala_Lumpur" },
    "Malaysia": { lat: 3.1390, lng: 101.6869, name: "Malaysia", timezone: "Asia/Kuala_Lumpur" },
    "吉隆坡": { lat: 3.1390, lng: 101.6869, name: "吉隆坡", timezone: "Asia/Kuala_Lumpur" },
    "Kuala Lumpur": { lat: 3.1390, lng: 101.6869, name: "Kuala Lumpur", timezone: "Asia/Kuala_Lumpur" },
    "菲律賓": { lat: 14.5995, lng: 120.9842, name: "菲律賓", timezone: "Asia/Manila" },
    "Philippines": { lat: 14.5995, lng: 120.9842, name: "Philippines", timezone: "Asia/Manila" },
    "馬尼拉": { lat: 14.5995, lng: 120.9842, name: "馬尼拉", timezone: "Asia/Manila" },
    "Manila": { lat: 14.5995, lng: 120.9842, name: "Manila", timezone: "Asia/Manila" },
    "印尼": { lat: -6.2088, lng: 106.8456, name: "印尼", timezone: "Asia/Jakarta" },
    "Indonesia": { lat: -6.2088, lng: 106.8456, name: "Indonesia", timezone: "Asia/Jakarta" },
    "普吉島": { lat: 7.8804, lng: 98.3923, name: "普吉島", timezone: "Asia/Bangkok" },
    "Phuket": { lat: 7.8804, lng: 98.3923, name: "Phuket", timezone: "Asia/Bangkok" },
    "巴里島": { lat: -8.4095, lng: 115.1889, name: "巴里島", timezone: "Asia/Makassar" },
    "印度": { lat: 28.6139, lng: 77.2090, name: "印度", timezone: "Asia/Kolkata" },
    "India": { lat: 28.6139, lng: 77.2090, name: "India", timezone: "Asia/Kolkata" },
    "新德里": { lat: 28.6139, lng: 77.2090, name: "新德里", timezone: "Asia/Kolkata" },
    "New Delhi": { lat: 28.6139, lng: 77.2090, name: "New Delhi", timezone: "Asia/Kolkata" },
    "孟買": { lat: 19.0760, lng: 72.8777, name: "孟買", timezone: "Asia/Kolkata" },
    "Mumbai": { lat: 19.0760, lng: 72.8777, name: "Mumbai", timezone: "Asia/Kolkata" },
    "瑞士": { lat: 46.8182, lng: 8.2275, name: "瑞士", timezone: "Europe/Zurich" },
    "Switzerland": { lat: 46.8182, lng: 8.2275, name: "Switzerland", timezone: "Europe/Zurich" },
    "杜拜": { lat: 25.2048, lng: 55.2708, name: "杜拜", timezone: "Asia/Dubai" },
    "Dubai": { lat: 25.2048, lng: 55.2708, name: "Dubai", timezone: "Asia/Dubai" },
    "埃及": { lat: 30.0444, lng: 31.2357, name: "埃及", timezone: "Africa/Cairo" },
    "Egypt": { lat: 30.0444, lng: 31.2357, name: "Egypt", timezone: "Africa/Cairo" },
    "開羅": { lat: 30.0444, lng: 31.2357, name: "開羅", timezone: "Africa/Cairo" },
    "Cairo": { lat: 30.0444, lng: 31.2357, name: "Cairo", timezone: "Africa/Cairo" },

    // 歐洲
    "英國": { lat: 51.5074, lng: -0.1278, name: "英國", timezone: "Europe/London" },
    "United Kingdom": { lat: 51.5074, lng: -0.1278, name: "United Kingdom", timezone: "Europe/London" },
    "Britain": { lat: 51.5074, lng: -0.1278, name: "Britain", timezone: "Europe/London" },
    "愛丁堡": { lat: 55.9533, lng: -3.1883, name: "愛丁堡", timezone: "Europe/London" },
    "Edinburgh": { lat: 55.9533, lng: -3.1883, name: "Edinburgh", timezone: "Europe/London" },
    "格林威治": { lat: 51.4769, lng: 0.0, name: "格林威治", timezone: "Europe/London" },
    "Greenwich": { lat: 51.4769, lng: 0.0, name: "Greenwich", timezone: "Europe/London" },
    "愛爾蘭": { lat: 53.3498, lng: -6.2603, name: "愛爾蘭", timezone: "Europe/Dublin" },
    "Ireland": { lat: 53.3498, lng: -6.2603, name: "Ireland", timezone: "Europe/Dublin" },
    "都柏林": { lat: 53.3498, lng: -6.2603, name: "都柏林", timezone: "Europe/Dublin" },
    "Dublin": { lat: 53.3498, lng: -6.2603, name: "Dublin", timezone: "Europe/Dublin" },
    "冰島": { lat: 64.1466, lng: -21.9426, name: "冰島", timezone: "Atlantic/Reykjavik" },
    "Iceland": { lat: 64.1466, lng: -21.9426, name: "Iceland", timezone: "Atlantic/Reykjavik" },
    "雷克雅維克": { lat: 64.1466, lng: -21.9426, name: "雷克雅維克", timezone: "Atlantic/Reykjavik" },
    "Reykjavik": { lat: 64.1466, lng: -21.9426, name: "Reykjavik", timezone: "Atlantic/Reykjavik" },
    "法國": { lat: 48.8566, lng: 2.3522, name: "法國", timezone: "Europe/Paris" },
    "France": { lat: 48.8566, lng: 2.3522, name: "France", timezone: "Europe/Paris" },
    "德國": { lat: 52.5200, lng: 13.4050, name: "德國", timezone: "Europe/Berlin" },
    "Germany": { lat: 52.5200, lng: 13.4050, name: "Germany", timezone: "Europe/Berlin" },
    "柏林": { lat: 52.5200, lng: 13.4050, name: "柏林", timezone: "Europe/Berlin" },
    "Berlin": { lat: 52.5200, lng: 13.4050, name: "Berlin", timezone: "Europe/Berlin" },
    "慕尼黑": { lat: 48.1351, lng: 11.5820, name: "慕尼黑", timezone: "Europe/Berlin" },
    "Munich": { lat: 48.1351, lng: 11.5820, name: "Munich", timezone: "Europe/Berlin" },
    "義大利": { lat: 41.9028, lng: 12.4964, name: "義大利", timezone: "Europe/Rome" },
    "Italy": { lat: 41.9028, lng: 12.4964, name: "Italy", timezone: "Europe/Rome" },
    "羅馬": { lat: 41.9028, lng: 12.4964, name: "羅馬", timezone: "Europe/Rome" },
    "Rome": { lat: 41.9028, lng: 12.4964, name: "Rome", timezone: "Europe/Rome" },
    "米蘭": { lat: 45.4642, lng: 9.1900, name: "米蘭", timezone: "Europe/Rome" },
    "Milan": { lat: 45.4642, lng: 9.1900, name: "Milan", timezone: "Europe/Rome" },
    "西班牙": { lat: 40.4168, lng: -3.7038, name: "西班牙", timezone: "Europe/Madrid" },
    "Spain": { lat: 40.4168, lng: -3.7038, name: "Spain", timezone: "Europe/Madrid" },
    "馬德里": { lat: 40.4168, lng: -3.7038, name: "馬德里", timezone: "Europe/Madrid" },
    "Madrid": { lat: 40.4168, lng: -3.7038, name: "Madrid", timezone: "Europe/Madrid" },
    "巴塞隆納": { lat: 41.3874, lng: 2.1686, name: "巴塞隆納", timezone: "Europe/Madrid" },
    "Barcelona": { lat: 41.3874, lng: 2.1686, name: "Barcelona", timezone: "Europe/Madrid" },
    "葡萄牙": { lat: 38.7223, lng: -9.1393, name: "葡萄牙", timezone: "Europe/Lisbon" },
    "Portugal": { lat: 38.7223, lng: -9.1393, name: "Portugal", timezone: "Europe/Lisbon" },
    "里斯本": { lat: 38.7223, lng: -9.1393, name: "里斯本", timezone: "Europe/Lisbon" },
    "Lisbon": { lat: 38.7223, lng: -9.1393, name: "Lisbon", timezone: "Europe/Lisbon" },
    "荷蘭": { lat: 52.3676, lng: 4.9041, name: "荷蘭", timezone: "Europe/Amsterdam" },
    "Netherlands": { lat: 52.3676, lng: 4.9041, name: "Netherlands", timezone: "Europe/Amsterdam" },
    "阿姆斯特丹": { lat: 52.3676, lng: 4.9041, name: "阿姆斯特丹", timezone: "Europe/Amsterdam" },
    "Amsterdam": { lat: 52.3676, lng: 4.9041, name: "Amsterdam", timezone: "Europe/Amsterdam" },
    "蘇黎世": { lat: 47.3769, lng: 8.5417, name: "蘇黎世", timezone: "Europe/Zurich" },
    "Zurich": { lat: 47.3769, lng: 8.5417, name: "Zurich", timezone: "Europe/Zurich" },
    "捷克": { lat: 50.0755, lng: 14.4378, name: "捷克", timezone: "Europe/Prague" },
    "Czech": { lat: 50.0755, lng: 14.4378, name: "Czech", timezone: "Europe/Prague" },
    "布拉格": { lat: 50.0755, lng: 14.4378, name: "布拉格", timezone: "Europe/Prague" },
    "Prague": { lat: 50.0755, lng: 14.4378, name: "Prague", timezone: "Europe/Prague" },
    "奧地利": { lat: 48.2082, lng: 16.3738, name: "奧地利", timezone: "Europe/Vienna" },
    "Austria": { lat: 48.2082, lng: 16.3738, name: "Austria", timezone: "Europe/Vienna" },
    "維也納": { lat: 48.2082, lng: 16.3738, name: "維也納", timezone: "Europe/Vienna" },
    "Vienna": { lat: 48.2082, lng: 16.3738, name: "Vienna", timezone: "Europe/Vienna" },
    "匈牙利": { lat: 47.4979, lng: 19.0402, name: "匈牙利", timezone: "Europe/Budapest" },
    "Hungary": { lat: 47.4979, lng: 19.0402, name: "Hungary", timezone: "Europe/Budapest" },
    "布達佩斯": { lat: 47.4979, lng: 19.0402, name: "布達佩斯", timezone: "Europe/Budapest" },
    "Budapest": { lat: 47.4979, lng: 19.0402, name: "Budapest", timezone: "Europe/Budapest" },
    "希臘": { lat: 37.9838, lng: 23.7275, name: "希臘", timezone: "Europe/Athens" },
    "Greece": { lat: 37.9838, lng: 23.7275, name: "Greece", timezone: "Europe/Athens" },
    "雅典": { lat: 37.9838, lng: 23.7275, name: "雅典", timezone: "Europe/Athens" },
    "Athens": { lat: 37.9838, lng: 23.7275, name: "Athens", timezone: "Europe/Athens" },
    "挪威": { lat: 59.9139, lng: 10.7522, name: "挪威", timezone: "Europe/Oslo" },
    "Norway": { lat: 59.9139, lng: 10.7522, name: "Norway", timezone: "Europe/Oslo" },
    "奧斯陸": { lat: 59.9139, lng: 10.7522, name: "奧斯陸", timezone: "Europe/Oslo" },
    "Oslo": { lat: 59.9139, lng: 10.7522, name: "Oslo", timezone: "Europe/Oslo" },
    "瑞典": { lat: 59.3293, lng: 18.0686, name: "瑞典", timezone: "Europe/Stockholm" },
    "Sweden": { lat: 59.3293, lng: 18.0686, name: "Sweden", timezone: "Europe/Stockholm" },
    "斯德哥爾摩": { lat: 59.3293, lng: 18.0686, name: "斯德哥爾摩", timezone: "Europe/Stockholm" },
    "Stockholm": { lat: 59.3293, lng: 18.0686, name: "Stockholm", timezone: "Europe/Stockholm" },
    "丹麥": { lat: 55.6761, lng: 12.5683, name: "丹麥", timezone: "Europe/Copenhagen" },
    "Denmark": { lat: 55.6761, lng: 12.5683, name: "Denmark", timezone: "Europe/Copenhagen" },
    "哥本哈根": { lat: 55.6761, lng: 12.5683, name: "哥本哈根", timezone: "Europe/Copenhagen" },
    "Copenhagen": { lat: 55.6761, lng: 12.5683, name: "Copenhagen", timezone: "Europe/Copenhagen" },
    "芬蘭": { lat: 60.1699, lng: 24.9384, name: "芬蘭", timezone: "Europe/Helsinki" },
    "Finland": { lat: 60.1699, lng: 24.9384, name: "Finland", timezone: "Europe/Helsinki" },
    "赫爾辛基": { lat: 60.1699, lng: 24.9384, name: "赫爾辛基", timezone: "Europe/Helsinki" },
    "Helsinki": { lat: 60.1699, lng: 24.9384, name: "Helsinki", timezone: "Europe/Helsinki" },
    "伊斯坦堡": { lat: 41.0082, lng: 28.9784, name: "伊斯坦堡", timezone: "Europe/Istanbul" },
    "Istanbul": { lat: 41.0082, lng: 28.9784, name: "Istanbul", timezone: "Europe/Istanbul" },

    // 美洲與大洋洲
    "美國": { lat: 40.7128, lng: -74.0060, name: "美國", timezone: "America/New_York" },
    "USA": { lat: 40.7128, lng: -74.0060, name: "USA", timezone: "America/New_York" },
    "United States": { lat: 40.7128, lng: -74.0060, name: "United States", timezone: "America/New_York" },
    "加拿大": { lat: 43.6532, lng: -79.3832, name: "加拿大", timezone: "America/Toronto" },
    "Canada": { lat: 43.6532, lng: -79.3832, name: "Canada", timezone: "America/Toronto" },
    "洛杉磯": { lat: 34.0522, lng: -118.2437, name: "洛杉磯", timezone: "America/Los_Angeles" },
    "Los Angeles": { lat: 34.0522, lng: -118.2437, name: "Los Angeles", timezone: "America/Los_Angeles" },
    "舊金山": { lat: 37.7749, lng: -122.4194, name: "舊金山", timezone: "America/Los_Angeles" },
    "San Francisco": { lat: 37.7749, lng: -122.4194, name: "San Francisco", timezone: "America/Los_Angeles" },
    "西雅圖": { lat: 47.6062, lng: -122.3321, name: "西雅圖", timezone: "America/Los_Angeles" },
    "Seattle": { lat: 47.6062, lng: -122.3321, name: "Seattle", timezone: "America/Los_Angeles" },
    "拉斯維加斯": { lat: 36.1699, lng: -115.1398, name: "拉斯維加斯", timezone: "America/Los_Angeles" },
    "Las Vegas": { lat: 36.1699, lng: -115.1398, name: "Las Vegas", timezone: "America/Los_Angeles" },
    "芝加哥": { lat: 41.8781, lng: -87.6298, name: "芝加哥", timezone: "America/Chicago" },
    "Chicago": { lat: 41.8781, lng: -87.6298, name: "Chicago", timezone: "America/Chicago" },
    "波士頓": { lat: 42.3601, lng: -71.0589, name: "波士頓", timezone: "America/New_York" },
    "Boston": { lat: 42.3601, lng: -71.0589, name: "Boston", timezone: "America/New_York" },
    "夏威夷": { lat: 21.3069, lng: -157.8583, name: "夏威夷", timezone: "Pacific/Honolulu" },
    "Hawaii": { lat: 21.3069, lng: -157.8583, name: "Hawaii", timezone: "Pacific/Honolulu" },
    "溫哥華": { lat: 49.2827, lng: -123.1207, name: "溫哥華", timezone: "America/Vancouver" },
    "Vancouver": { lat: 49.2827, lng: -123.1207, name: "Vancouver", timezone: "America/Vancouver" },
    "多倫多": { lat: 43.6532, lng: -79.3832, name: "多倫多", timezone: "America/Toronto" },
    "Toronto": { lat: 43.6532, lng: -79.3832, name: "Toronto", timezone: "America/Toronto" },
    "蒙特婁": { lat: 45.5017, lng: -73.5673, name: "蒙特婁", timezone: "America/Toronto" },
    "Montreal": { lat: 45.5017, lng: -73.5673, name: "Montreal", timezone: "America/Toronto" },
    "基多": { lat: 0.0, lng: -78.4678, name: "基多", timezone: "America/Guayaquil" },
    "Quito": { lat: 0.0, lng: -78.4678, name: "Quito", timezone: "America/Guayaquil" },
    "澳洲": { lat: -33.8688, lng: 151.2093, name: "澳洲", timezone: "Australia/Sydney" },
    "Australia": { lat: -33.8688, lng: 151.2093, name: "Australia", timezone: "Australia/Sydney" },
    "雪梨": { lat: -33.8688, lng: 151.2093, name: "雪梨", timezone: "Australia/Sydney" },
    "Sydney": { lat: -33.8688, lng: 151.2093, name: "Sydney", timezone: "Australia/Sydney" },
    "墨爾本": { lat: -37.8136, lng: 144.9631, name: "墨爾本", timezone: "Australia/Melbourne" },
    "Melbourne": { lat: -37.8136, lng: 144.9631, name: "Melbourne", timezone: "Australia/Melbourne" },
    "布里斯本": { lat: -27.4698, lng: 153.0251, name: "布里斯本", timezone: "Australia/Brisbane" },
    "Brisbane": { lat: -27.4698, lng: 153.0251, name: "Brisbane", timezone: "Australia/Brisbane" },
    "伯斯": { lat: -31.9505, lng: 115.8605, name: "伯斯", timezone: "Australia/Perth" },
    "Perth": { lat: -31.9505, lng: 115.8605, name: "Perth", timezone: "Australia/Perth" },
    "紐西蘭": { lat: -36.8485, lng: 174.7633, name: "紐西蘭", timezone: "Pacific/Auckland" },
    "New Zealand": { lat: -36.8485, lng: 174.7633, name: "New Zealand", timezone: "Pacific/Auckland" },
    "奧克蘭": { lat: -36.8485, lng: 174.7633, name: "奧克蘭", timezone: "Pacific/Auckland" },
    "Auckland": { lat: -36.8485, lng: 174.7633, name: "Auckland", timezone: "Pacific/Auckland" },
}

const MERGED_WEATHER_CITIES: Record<string, WeatherLocationEntry> = {
    ...CITY_COORDS,
    ...EXTRA_WEATHER_CITY_COORDS,
}

interface CompiledCityMatcher {
    key: string
    keyLower: string
    entry: WeatherLocationEntry
    asciiRegex: RegExp | null
}

function isPureAscii(str: string): boolean {
    for (let i = 0; i < str.length; i++) {
        if (str.charCodeAt(i) >= 128) return false
    }
    return true
}

function escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

const SORTED_CITY_MATCHERS: CompiledCityMatcher[] = Object.entries(MERGED_WEATHER_CITIES)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([key, entry]) => ({
        key,
        keyLower: key.toLowerCase(),
        entry,
        asciiRegex: isPureAscii(key)
            ? new RegExp(`(?:^|[^A-Za-z])${escapeRegExp(key)}(?:$|[^A-Za-z])`, "i")
            : null,
    }))

function matchCityFromText(text?: string | null): WeatherLocationEntry | null {
    if (!text || typeof text !== "string") return null
    const raw = text.trim().replace(/臺/g, "台")
    if (!raw) return null
    const low = raw.toLowerCase()
    for (const item of SORTED_CITY_MATCHERS) {
        if (item.asciiRegex) {
            if (item.asciiRegex.test(raw)) return item.entry
        } else if (low.includes(item.keyLower)) {
            return item.entry
        }
    }
    return null
}

/**
 * Parse and validate weather coordinates.
 * Rejects NaN, Infinity, non-numeric values, out-of-range coordinates, and Null Island (0, 0).
 * Preserves Greenwich (lng = 0) and Quito / Equator (lat = 0).
 */
export function parseWeatherCoord(latVal: unknown, lngVal: unknown): { lat: number; lng: number } | null {
    if (
        (typeof latVal !== "number" && typeof latVal !== "string") ||
        (typeof lngVal !== "number" && typeof lngVal !== "string")
    ) {
        return null
    }
    if (typeof latVal === "string" && !latVal.trim()) return null
    if (typeof lngVal === "string" && !lngVal.trim()) return null

    const lat = Number(latVal)
    const lng = Number(lngVal)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
    if (Math.abs(lat) < 1e-5 && Math.abs(lng) < 1e-5) return null
    return { lat, lng }
}

export function isValidWeatherCoord(lat: unknown, lng: unknown): boolean {
    return parseWeatherCoord(lat, lng) !== null
}

/**
 * Format a Date into `YYYY-MM-DD` in the target IANA timezone.
 * Falls back safely to browser local date (`formatLocalYmd`) when timezone is omitted or unsupported.
 */
export function formatDateInTimeZone(date: Date, timeZone?: string | null): string {
    if (!timeZone || typeof timeZone !== "string" || !timeZone.trim()) {
        return formatLocalYmd(date)
    }
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: timeZone.trim(),
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).formatToParts(date)
        const year = parts.find((p) => p.type === "year")?.value
        const month = parts.find((p) => p.type === "month")?.value
        const day = parts.find((p) => p.type === "day")?.value
        if (year && month && day) {
            return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
        }
    } catch {
        // Fallback below
    }
    return formatLocalYmd(date)
}

const WMO_LABELS_ZH: Record<number, string> = {
    0: "晴朗", 1: "大致晴朗", 2: "局部多雲", 3: "陰天",
    45: "有霧", 48: "濃霧",
    51: "毛毛雨", 53: "小雨", 55: "陣毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨",
    66: "凍雨", 67: "強凍雨",
    71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
    80: "短暫陣雨", 81: "陣雨", 82: "強陣雨",
    85: "短暫陣雪", 86: "強陣雪",
    95: "雷雨", 96: "雷雨伴冰雹", 99: "強雷雨伴冰雹",
}

const WMO_LABELS_EN: Record<number, string> = {
    0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Rime fog",
    51: "Light drizzle", 53: "Moderate drizzle", 55: "Dense drizzle",
    61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
    66: "Light freezing rain", 67: "Heavy freezing rain",
    71: "Slight snow", 73: "Moderate snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Slight rain showers", 81: "Moderate rain showers", 82: "Heavy rain showers",
    85: "Slight snow showers", 86: "Heavy snow showers",
    95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Severe thunderstorm",
}

export function describeWmoWeatherCode(code: number | undefined, isZh: boolean): string {
    const safeCode = typeof code === "number" && Number.isFinite(code) ? Math.round(code) : 2
    const map = isZh ? WMO_LABELS_ZH : WMO_LABELS_EN
    return map[safeCode] ?? (isZh ? "局部多雲" : "Partly cloudy")
}

/**
 * Unified 4-tier weather location & timezone resolver shared by ItineraryView and ChatWidget.
 * Priority:
 * 1. Manually set `dailyLocs[day]` (preserves its resolved timezone against Priority 3 title overwrite)
 * 2. Focused day valid activity/item coords -> other days' valid activity/item coords
 * 3. Trip title case-insensitive + ASCII word-boundary city match
 * 4. Tokyo fallback (`isDefaultFallback: true` so ChatWidget avoids leaking fake Tokyo weather)
 */
export function resolveWeatherLocation(input: WeatherLocationInput): WeatherLocationResult {
    const dayNum = typeof input.day === "number" && input.day > 0 ? input.day : 1
    const titleMatch = matchCityFromText(input.tripTitle)

    // Priority 1: dailyLocs[day]
    const rawDailyLoc = input.dailyLocs
        ? (input.dailyLocs[dayNum] ?? input.dailyLocs[String(dayNum)])
        : undefined
    if (rawDailyLoc) {
        const coord = parseWeatherCoord(rawDailyLoc.lat, rawDailyLoc.lng)
        if (coord) {
            const locName = rawDailyLoc.name?.trim() || input.customLocationFallback || "Custom Location"
            const locMatch = matchCityFromText(rawDailyLoc.name)
            const tz = locMatch?.timezone ?? titleMatch?.timezone ?? "Asia/Tokyo"
            const tzResolved = Boolean(locMatch?.timezone || titleMatch?.timezone)
            return {
                name: locName,
                lat: coord.lat,
                lng: coord.lng,
                timezone: tz,
                timezoneResolved: tzResolved,
                isDefaultFallback: false,
            }
        }
    }

    // Priority 2a: focused day activities/items
    if (Array.isArray(input.days) && input.days.length > 0) {
        const currentDayObj = input.days.find((d) => (d.day ?? d.day_number) === dayNum)
        const currentActs = currentDayObj?.activities ?? currentDayObj?.items ?? []
        for (const act of currentActs) {
            const coord = parseWeatherCoord(act.lat, act.lng)
            if (coord) {
                const placeName = (act.place || act.place_name || "").trim()
                const placeMatch = matchCityFromText(placeName)
                const tz = placeMatch?.timezone ?? titleMatch?.timezone ?? "Asia/Tokyo"
                return {
                    name: placeName || input.currentLocationFallback || "Current Location",
                    lat: coord.lat,
                    lng: coord.lng,
                    timezone: tz,
                    timezoneResolved: Boolean(placeMatch?.timezone || titleMatch?.timezone),
                    isDefaultFallback: false,
                }
            }
        }

        // Priority 2b: other days' activities/items
        for (const d of input.days) {
            const acts = d.activities ?? d.items ?? []
            for (const act of acts) {
                const coord = parseWeatherCoord(act.lat, act.lng)
                if (coord) {
                    const placeName = (act.place || act.place_name || "").trim()
                    const placeMatch = matchCityFromText(placeName)
                    const tz = placeMatch?.timezone ?? titleMatch?.timezone ?? "Asia/Tokyo"
                    const formattedName = input.formatEstimatedLocation
                        ? input.formatEstimatedLocation(placeName)
                        : (placeName || input.currentLocationFallback || "Estimated Location")
                    return {
                        name: formattedName,
                        lat: coord.lat,
                        lng: coord.lng,
                        timezone: tz,
                        timezoneResolved: Boolean(placeMatch?.timezone || titleMatch?.timezone),
                        isDefaultFallback: false,
                    }
                }
            }
        }
    }

    // Priority 2c: flat items array (used by ChatWidget when days[] is absent)
    if (Array.isArray(input.items) && input.items.length > 0) {
        const focusedItems = input.items.filter((it) => (it.day_number ?? it.day ?? 1) === dayNum)
        for (const it of focusedItems) {
            const coord = parseWeatherCoord(it.lat ?? it.location_lat, it.lng ?? it.location_lng)
            if (coord) {
                const placeName = (it.place_name || it.place || "").trim()
                const placeMatch = matchCityFromText(placeName)
                const tz = placeMatch?.timezone ?? titleMatch?.timezone ?? "Asia/Tokyo"
                return {
                    name: placeName || input.currentLocationFallback || "Current Location",
                    lat: coord.lat,
                    lng: coord.lng,
                    timezone: tz,
                    timezoneResolved: Boolean(placeMatch?.timezone || titleMatch?.timezone),
                    isDefaultFallback: false,
                }
            }
        }
        for (const it of input.items) {
            const coord = parseWeatherCoord(it.lat ?? it.location_lat, it.lng ?? it.location_lng)
            if (coord) {
                const placeName = (it.place_name || it.place || "").trim()
                const placeMatch = matchCityFromText(placeName)
                const tz = placeMatch?.timezone ?? titleMatch?.timezone ?? "Asia/Tokyo"
                return {
                    name: placeName || input.currentLocationFallback || "Estimated Location",
                    lat: coord.lat,
                    lng: coord.lng,
                    timezone: tz,
                    timezoneResolved: Boolean(placeMatch?.timezone || titleMatch?.timezone),
                    isDefaultFallback: false,
                }
            }
        }
    }

    // Priority 3: Trip title city match (case-insensitive + ASCII word boundary)
    if (titleMatch) {
        return {
            name: titleMatch.name,
            lat: titleMatch.lat,
            lng: titleMatch.lng,
            timezone: titleMatch.timezone,
            timezoneResolved: true,
            isDefaultFallback: false,
        }
    }

    // Priority 4: Default Tokyo fallback
    return {
        name: input.tripTitle?.trim() || "東京",
        lat: 35.6895,
        lng: 139.6917,
        timezone: "Asia/Tokyo",
        timezoneResolved: false,
        isDefaultFallback: true,
    }
}
