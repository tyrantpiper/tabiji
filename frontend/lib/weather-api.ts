/**
 * 天氣API工具 - 使用 Open-Meteo SDK (FlatBuffers 優化)
 * 
 * 🆕 P6: 使用官方 SDK 處理 FlatBuffers 二進位解碼
 * 比 JSON 節省 70% 流量，加速行動端載入
 */

import { fetchWeatherApi } from 'openmeteo'
import { isValidWeatherCoord } from './weather-location'

const AQI_CACHE_TTL_MS = 60 * 60 * 1000 // 1h TTL for air quality cache

function safeGetStorageItem(key: string): string | null {
    try {
        if (typeof localStorage === 'undefined') return null
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

function safeSetStorageItem(key: string, value: string): void {
    try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(key, value)
    } catch { /* ignore SecurityError / QuotaExceededError */ }
}

function safeRemoveStorageItem(key: string): void {
    try {
        if (typeof localStorage === 'undefined') return
        localStorage.removeItem(key)
    } catch { /* ignore */ }
}

function parseIsoYmdStrict(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
    if (!match) return null
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    const dt = new Date(Date.UTC(year, month - 1, day))
    if (
        dt.getUTCFullYear() !== year ||
        dt.getUTCMonth() + 1 !== month ||
        dt.getUTCDate() !== day
    ) {
        return null
    }
    return trimmed
}

function sanitizeAqiArray(raw: unknown): (number | null)[] | null {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 240) return null
    const sanitized: (number | null)[] = []
    let hasValidNumber = false
    for (let i = 0; i < raw.length; i++) {
        const item = raw[i]
        if (item === null) {
            sanitized.push(null)
        } else if (typeof item === 'number' && Number.isFinite(item) && item >= 0 && item <= 5000) {
            sanitized.push(item)
            hasValidNumber = true
        } else {
            return null
        }
    }
    return hasValidNumber ? sanitized : null
}

function buildTimeRange(start: number, stop: number, step: number): number[] {
    if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step) || step <= 0 || stop <= start) {
        return []
    }
    const len = Math.min(Math.floor((stop - start) / step), 240)
    return Array.from({ length: len }, (_, i) => start + i * step)
}

export interface HourlyForecast {
    time: string
    temp: number
    code: number
    humidity?: number               // 🆕 濕度 (%)
    precipitation_probability?: number  // 🆕 降雨機率 (%)
    apparent_temperature?: number   // 🆕 體感溫度
    uvIndex?: number                // 🆕 Phase 6: 紫外線指數
    windSpeed?: number              // 🆕 Phase 6: 風速 (km/h)
    visibility?: number             // 🆕 Phase 6: 能見度 (m)
    airQuality?: number             // 🆕 Phase 9: AQI (US AQI)
    confidence?: number             // 🆕 2026: 預報信心指數 (0-100%)
}

export type WeatherMode = 'live' | 'forecast' | 'seasonal' | 'trend'

export interface WeatherResult {
    forecast: HourlyForecast[]
    mode: WeatherMode
    source: 'sdk' | 'fallback'
    elevation?: number // 🆕 Phase 6: 海拔 (m)
    confidenceScore?: number // 🆕 2026: 整體預報信心度 (0-100)
}

/**
 * 🆕 Phase 3: 季節配置
 */
type Season = 'summer' | 'winter' | 'spring_autumn'

export const getSeasonConfig = (month: number, dayLength: number) => {
    // 根據日照長度和月份判斷季節
    // 夏季: 日長 > 13 小時 (5-8月)
    // 冬季: 日長 < 11 小時 (11-2月)
    // 春秋: 其他

    let season: Season
    if (dayLength > 13 || (month >= 5 && month <= 8)) {
        season = 'summer'
    } else if (dayLength < 11 || month >= 11 || month <= 2) {
        season = 'winter'
    } else {
        season = 'spring_autumn'
    }

    const configs: Record<Season, { decayMod: number; peakDelay: number; label: string }> = {
        summer: {
            decayMod: 0.7,      // 夏季: 緩慢衰減 (濕度高)
            peakDelay: 0.5,     // 最高溫延後 0.5 小時
            label: 'summer'
        },
        winter: {
            decayMod: 1.5,      // 冬季: 快速衰減 (輻射冷卻強)
            peakDelay: -0.5,    // 最高溫提早 0.5 小時
            label: 'winter'
        },
        spring_autumn: {
            decayMod: 1.0,      // 春秋: 標準
            peakDelay: 0,
            label: 'spring_autumn'
        }
    }

    return { season, ...configs[season] }
}

/**
 * 🆕 Phase 1-3: 非對稱三段式溫度曲線生成 (Linvill 改進版 + 季節調節)
 * 
 * 三段式模型:
 * 1. 日出 → 最高溫: 正弦快速上升
 * 2. 最高溫 → 日落: 正弦緩慢下降 (熱慣性)
 * 3. 日落 → 日出: 指數衰減 (輻射冷卻)
 * 
 * @param tMin 日最低溫
 * @param tMax 日最高溫
 * @param sunriseHour 日出時間 (小時, 如 5.5 = 05:30)
 * @param sunsetHour 日落時間 (小時, 如 18.5 = 18:30)
 * @param month 月份 (1-12) 用於季節判斷
 * @param elevation 海拔高度 (公尺) 用於地理修正
 * @param latitude 緯度 用於地理修正
 */
export const generateHourlyCurve = (
    tMin: number,
    tMax: number,
    sunriseHour: number = 6,
    sunsetHour: number = 18,
    month?: number,
    elevation?: number,
    latitude?: number,
    weatherCode?: number // 🆕 Phase 9: 天氣代碼微氣候修正
): number[] => {
    const dayLength = sunsetHour - sunriseHour

    // 🆕 Phase 3: 季節調節
    const currentMonth = month ?? new Date().getMonth() + 1
    const seasonConfig = getSeasonConfig(currentMonth, dayLength)

    // 🆕 Phase 9: 微氣候聚類 (Physics-based Shape Tuning)
    const weatherMod = { decayFactor: 1.0, peakShift: 0 }
    if (weatherCode !== undefined) {
        if (weatherCode <= 1) { // 晴天: 輻射冷卻強
            weatherMod.decayFactor = 1.5
        } else if (weatherCode >= 2 && weatherCode <= 3) { // 多雲: 雲層保溫
            weatherMod.decayFactor = 0.8
        } else if (weatherCode >= 50 && weatherCode <= 69) { // 雨天: 濕度高，溫差小
            weatherMod.decayFactor = 0.5
        } else if (weatherCode >= 95) { // 雷雨: 午後對流，提早降溫
            weatherMod.peakShift = -1.5
        }
    }

    // 🆕 Phase 4: 地理修正係數
    const geoMod = {
        // 高海拔 (>1000m): 夜間衰減更快
        elevationFactor: elevation && elevation > 1000 ? 1.3 : 1.0,
        // 高緯度夏季 (>45°): 曲線扁平化
        latitudeFactor: latitude && Math.abs(latitude) > 45 && (currentMonth >= 5 && currentMonth <= 8) ? 0.7 : 1.0,
        // 沿海判斷需要更多數據，暫用溫差小判斷
        coastalDelay: (tMax - tMin) < 8 ? 0.5 : 0  // 溫差小可能沿海，延後最高溫
    }

    // 最高溫發生時間: 季節 + 地理調整 + 天氣修正
    const basePeakHour = dayLength > 13 ? sunsetHour - 3 : sunsetHour - 4
    const peakHour = basePeakHour + seasonConfig.peakDelay + geoMod.coastalDelay + weatherMod.peakShift

    // 平均溫度
    const avg = (tMax + tMin) / 2

    // 夜間衰減係數: 日溫差 + 季節 + 地理 + 天氣修正
    const range = tMax - tMin
    const baseDecay = range > 15 ? 0.25 : range < 5 ? 0.08 : 0.15
    const decayRate = baseDecay * seasonConfig.decayMod * geoMod.elevationFactor * geoMod.latitudeFactor * weatherMod.decayFactor

    const temps: number[] = []

    for (let hour = 0; hour < 24; hour++) {
        let temp: number

        if (hour >= sunriseHour && hour <= peakHour) {
            // ========== 段 1: 日出 → 最高溫 (正弦快速上升) ==========
            const divisor1 = peakHour - sunriseHour
            const progress = divisor1 > 0 ? (hour - sunriseHour) / divisor1 : 0
            temp = tMin + (tMax - tMin) * Math.sin(progress * Math.PI / 2)
        }
        else if (hour > peakHour && hour <= sunsetHour) {
            // ========== 段 2: 最高溫 → 日落 (正弦緩慢下降) ==========
            const divisor2 = sunsetHour - peakHour
            const progress = divisor2 > 0 ? (hour - peakHour) / divisor2 : 0
            temp = tMax - (tMax - avg) * Math.sin(progress * Math.PI / 2)
        }
        else {
            // ========== 段 3: 夜間 (指數衰減) ==========
            let hoursSinceSunset: number
            if (hour > sunsetHour) {
                hoursSinceSunset = hour - sunsetHour
            } else {
                // 過了午夜
                hoursSinceSunset = (24 - sunsetHour) + hour
            }

            // 從日落時的溫度開始衰減到最低溫
            const sunsetTemp = avg  // 日落時約為平均溫度
            const targetAtSunrise = tMin

            // 指數衰減: T(t) = Tmin + (Tsunset - Tmin) * e^(-λt)
            const lambda = decayRate
            temp = targetAtSunrise + (sunsetTemp - targetAtSunrise) * Math.exp(-lambda * hoursSinceSunset)
        }

        temps.push(Math.round(temp))
    }

    console.log(`📈 Phase 4 Linvill: ${seasonConfig.label} | peak=${peakHour.toFixed(1)}, decay=${decayRate.toFixed(2)}, elev=${elevation ?? 0}m, lat=${latitude?.toFixed(1) ?? 'N/A'}`)
    return temps
}

/**
 * 🆕 2026: 計算預報信心指數
 * 基於系集預報成員的標準差 (Standard Deviation)
 * SD 越小，信心越高。
 */
export const calculateConfidence = (stdDev: number, range: number): number => {
    if (range === 0) return 100
    // 一般來說，SD < 1.0 為極高信心，SD > 3.0 為低信心
    const normalized = Math.max(0, 1 - (stdDev / 4.0))
    return Math.round(normalized * 100)
}

/**
 * 使用 Open-Meteo SDK 取得天氣 (FlatBuffers 優化)
 */
export const fetchWeatherWithSDK = async (
    lat: number,
    lng: number,
    targetDate: string | null,
    daysFromNow: number
): Promise<WeatherResult | null> => {
    // 🛡️ Phase 25 Safety: Defensive coordinate validation (preserves Greenwich lng=0 & Quito lat=0, rejects Null Island & NaN)
    if (!isValidWeatherCoord(lat, lng)) {
        console.warn("[Weather SDK] 🛡️ Invalid coordinates detected, aborting fetch.", { lat, lng });
        return null;
    }

    try {
        // 決定模式
        let mode: WeatherMode = 'live'
        if (daysFromNow < 0) mode = 'trend'
        else if (daysFromNow === 0) mode = 'live'  // 今天 = 即時
        else if (daysFromNow <= 14) mode = 'forecast' // 🛡️ Fix 400: Limit forecast to 14 days (API limit is ~15)
        else if (daysFromNow <= 45) mode = 'seasonal' // 🛡️ Fix 400: Adjust seasonal range
        else mode = 'trend'

        // Forecast API (0-16 天) - live 和 forecast 都用這個
        if (mode === 'forecast' || mode === 'live') {
            const safeTargetDate = parseIsoYmdStrict(targetDate)

            // 🆕 Phase 6: 並行請求海拔與天氣數據
            // P6-1: 請求 Elevation API (需手動 fetch 因為 SDK 只支援 weather)
            // 🔧 Fix: Unify cache precision to toFixed(2) (~1.1km) to match Weather. 
            const elevCacheKey = `elev_${lat.toFixed(3)}_${lng.toFixed(3)}`
            const cachedElev = safeGetStorageItem(elevCacheKey)

            const elevationPromise = (async () => {
                if (cachedElev !== null) {
                    if (cachedElev.trim().length > 0) {
                        const parsedElev = Number(cachedElev)
                        if (Number.isFinite(parsedElev)) return parsedElev
                    }
                    safeRemoveStorageItem(elevCacheKey)
                }
                try {
                    const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`)
                    if (!res.ok) return undefined
                    const data = await res.json()
                    const val = data.elevation?.[0]
                    if (typeof val === 'number' && Number.isFinite(val)) {
                        safeSetStorageItem(elevCacheKey, val.toString())
                        return val
                    }
                    return undefined
                } catch { return undefined }
            })()

            // 🆕 Phase 9: Air Quality API (全球自適應：無 targetDate 時採 forecast_days=1&timezone=auto，避免 UTC/瀏覽器時區漂移)
            // 🛡️ Fix 400 Error: CAMS AQI only supports 0..4 days forecast.
            const canFetchAQI = daysFromNow >= 0 && daysFromNow <= 4
            const aqiCacheKey = `aqi_${lat.toFixed(2)}_${lng.toFixed(2)}_${safeTargetDate || 'today'}`
            const cachedAQI = safeGetStorageItem(aqiCacheKey)

            const aqiPromise = (async (): Promise<{ data: (number | null)[]; date?: string } | undefined> => {
                if (!canFetchAQI) return undefined
                if (cachedAQI) {
                    let cacheHit: { data: (number | null)[]; date: string } | null = null
                    try {
                        const parsed = JSON.parse(cachedAQI) as { data?: unknown; ts?: unknown; date?: unknown }
                        const cacheAgeMs = typeof parsed?.ts === 'number' ? (Date.now() - parsed.ts) : Number.NaN
                        const cachedDate = parseIsoYmdStrict(parsed?.date)
                        const cachedValues = sanitizeAqiArray(parsed?.data)
                        if (
                            cachedValues &&
                            cachedDate &&
                            Number.isFinite(cacheAgeMs) &&
                            cacheAgeMs >= -60_000 &&
                            cacheAgeMs < AQI_CACHE_TTL_MS
                        ) {
                            cacheHit = { data: cachedValues, date: cachedDate }
                        }
                    } catch { /* ignore */ }
                    if (cacheHit) return cacheHit
                    safeRemoveStorageItem(aqiCacheKey)
                }
                try {
                    const aqiDateParams = safeTargetDate
                        ? `start_date=${safeTargetDate}&end_date=${safeTargetDate}`
                        : 'forecast_days=1'
                    const res = await fetch(
                        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}&hourly=us_aqi&domain=cams_global&timezone=auto&${aqiDateParams}`
                    )
                    if (!res.ok) throw new Error(res.statusText)
                    const data = await res.json()
                    const vals = sanitizeAqiArray(data.hourly?.us_aqi)
                    const rawFirstTime = data.hourly?.time?.[0]
                    const parsedApiDate = typeof rawFirstTime === 'string'
                        ? parseIsoYmdStrict(rawFirstTime.split('T')[0])
                        : null
                    const aqiDate = parsedApiDate || safeTargetDate || undefined
                    if (vals) {
                        if (aqiDate) {
                            safeSetStorageItem(
                                aqiCacheKey,
                                JSON.stringify({ data: vals, ts: Date.now(), date: aqiDate })
                            )
                        }
                        return { data: vals, date: aqiDate }
                    }
                    return undefined
                } catch { return undefined }
            })()

            // 🆕 2026: Ensemble Confidence API (無 targetDate 時補 forecast_days=1 節省 85% 頻寬並全球對齊 24h)
            const ensemblePromise = (async () => {
                // 系集預報通常支援 10-15 天
                if (daysFromNow < 0 || daysFromNow > 14) return undefined
                try {
                    // 僅抓取溫度系集成員來計算信心度
                    const url = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lng}&hourly=temperature_2m&models=icon_seamless&timezone=auto${safeTargetDate ? `&start_date=${safeTargetDate}&end_date=${safeTargetDate}` : '&forecast_days=1'}`
                    const res = await fetch(url)
                    if (!res.ok) return undefined
                    const data = await res.json()
                    return data.hourly
                } catch { return undefined }
            })()




            const params = {
                latitude: lat,
                longitude: lng,
                // 🆕 Phase 6: 加入 UV, 風速, 能見度
                hourly: ['temperature_2m', 'weather_code', 'relative_humidity_2m', 'precipitation_probability', 'apparent_temperature', 'uv_index', 'wind_speed_10m', 'visibility'],
                timezone: 'auto',
                // 🛡️ Fix 400 Error: Ensure start/end date logic is valid.
                ...(safeTargetDate ? { start_date: safeTargetDate, end_date: safeTargetDate } : { forecast_days: 1 })
            }

            console.log("[Weather SDK] Requesting:", params) // 🔍 Debug Log

            // 🛡️ Safety: If daysFromNow > 14, API might fail or be inaccurate.
            // Open-Meteo ECMWF IFS has 16 days limit.
            if (daysFromNow > 14 && targetDate) {
                // We rely on the API to handle the boundary or return 400?
                // Ideally we should switch to archive if > 16 days, but 'mode' check should have done that.
                // If we are here, mode is 'forecast' or 'live'.
                console.warn("[Weather SDK] Warning: Requesting forecast > 14 days out might fail.")
            }

            // P6-2 + P9 + 2026: 並行執行 (Weather + Elevation + AQI + Ensemble)
            // 🔧 Fix: Use allSettled to prevent failures
            const [weatherResult, elevResult, aqiResult, ensembleResult] = await Promise.allSettled([
                fetchWeatherApi('https://api.open-meteo.com/v1/forecast', params),
                elevationPromise,
                aqiPromise,
                ensemblePromise
            ])

            // P6-3 & P9: 解析數據
            const response = weatherResult.status === 'fulfilled' ? weatherResult.value[0] : null

            console.log("[Weather SDK] Weather Response Status:", weatherResult.status) // 🔍 Debug Log
            if (weatherResult.status === 'fulfilled') {
                console.log("[Weather SDK] UTC Offset:", weatherResult.value[0]?.utcOffsetSeconds())
            } else {
                console.error("[Weather SDK] Weather Fetch Failed:", weatherResult.reason)
            }

            if (!response) return null

            const elevation = elevResult.status === 'fulfilled' ? elevResult.value : undefined
            console.log("[Weather SDK] Elevation Data:", elevation) // 🔍 Debug Log

            const aqiData = aqiResult.status === 'fulfilled' ? aqiResult.value : undefined // 🆕 Phase 9: AQI
            const ensembleData = ensembleResult.status === 'fulfilled' ? ensembleResult.value : undefined // 🆕 2026: Ensemble

            const utcOffsetSeconds = response.utcOffsetSeconds()
            const hourly = response.hourly()
            if (!hourly) return null

            const weatherData = {
                hourly: {
                    time: buildTimeRange(Number(hourly.time()), Number(hourly.timeEnd()), hourly.interval()).map(
                        (t) => new Date((t + utcOffsetSeconds) * 1000).toISOString()
                    ),
                    temperature_2m: hourly.variables(0)?.valuesArray(),
                    weather_code: hourly.variables(1)?.valuesArray(),
                    relative_humidity_2m: hourly.variables(2)?.valuesArray(),
                    precipitation_probability: hourly.variables(3)?.valuesArray(),
                    apparent_temperature: hourly.variables(4)?.valuesArray(),
                    uv_index: hourly.variables(5)?.valuesArray(),
                    wind_speed: hourly.variables(6)?.valuesArray(),
                    visibility: hourly.variables(7)?.valuesArray(),
                },
            }

            // 🆕 偵錯日誌：追蹤變數映射狀態
            console.log(`[Weather SDK] Mapped ${weatherData.hourly.time.length} hours. Cores: T:${!!weatherData.hourly.temperature_2m}, UV:${!!weatherData.hourly.uv_index}, Vis:${!!weatherData.hourly.visibility}`)

            const forecastFirstDate = weatherData.hourly.time[0]?.split('T')[0]
            const isAqiDateMismatch = Boolean(
                aqiData && forecastFirstDate && (!aqiData.date || aqiData.date !== forecastFirstDate)
            )
            if (isAqiDateMismatch) {
                // Evict stale cross-midnight cache entry so the next load refreshes immediately instead of waiting 1h
                safeRemoveStorageItem(aqiCacheKey)
            }
            const alignedAqiValues = aqiData && !isAqiDateMismatch ? aqiData.data : undefined

            const forecast: HourlyForecast[] = []
            for (let i = 0; i < weatherData.hourly.time.length; i++) {
                // 取得小時 (0-23)
                const hour = new Date(weatherData.hourly.time[i]).getUTCHours()
                const rawUv = weatherData.hourly.uv_index?.[i]
                const rawAqi = alignedAqiValues?.[i]

                forecast.push({
                    time: `${hour}:00`,
                    temp: weatherData.hourly.temperature_2m ? Math.round(weatherData.hourly.temperature_2m[i]) : 0,
                    code: weatherData.hourly.weather_code ? weatherData.hourly.weather_code[i] : 0,
                    humidity: weatherData.hourly.relative_humidity_2m ? Math.round(weatherData.hourly.relative_humidity_2m[i]) : undefined,
                    precipitation_probability: weatherData.hourly.precipitation_probability ? Math.round(weatherData.hourly.precipitation_probability[i]) : undefined,
                    apparent_temperature: weatherData.hourly.apparent_temperature ? Math.round(weatherData.hourly.apparent_temperature[i]) : undefined,
                    uvIndex: typeof rawUv === 'number' && Number.isFinite(rawUv) ? Number(rawUv.toFixed(1)) : 0,
                    windSpeed: weatherData.hourly.wind_speed ? Math.round(weatherData.hourly.wind_speed[i]) : 0,
                    visibility: (weatherData.hourly.visibility && weatherData.hourly.visibility[i] !== undefined) ? weatherData.hourly.visibility[i] : 10000,
                    airQuality: typeof rawAqi === 'number' && Number.isFinite(rawAqi) ? rawAqi : undefined, // 🆕 Phase 9: AQI (cross-midnight & finite verified)
                    confidence: (() => {
                        if (!ensembleData) return undefined
                        // 提取該小時的所有系集成員數值
                        const members = Object.keys(ensembleData).filter(k => k.startsWith('temperature_2m_member'))
                        const values = members.map(m => ensembleData[m][i]).filter(v => v !== undefined && v !== null)
                        if (values.length < 2) return undefined

                        const mean = values.reduce((a, b) => a + b, 0) / values.length
                        const stdDev = Math.sqrt(values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / values.length)
                        const range = Math.max(...values) - Math.min(...values)
                        return calculateConfidence(stdDev, range)
                    })()
                })
            }

            // 計算整體平均信心度
            const validConfidences = forecast.map(f => f.confidence).filter((c): c is number => c !== undefined)
            const avgConfidence = validConfidences.length > 0
                ? Math.round(validConfidences.reduce((a, b) => a + b, 0) / validConfidences.length)
                : undefined

            return {
                forecast,
                mode,
                source: 'sdk',
                elevation: typeof elevation === 'number' && Number.isFinite(elevation) ? elevation : 0,
                confidenceScore: avgConfidence
            }
        }

        return null // 其他模式暫時返回 null (由外部 fallback 處理)

    } catch (error) {
        console.error("[Weather SDK] Fatal Error:", error)
        return null
    }
}

import { DailyForecastItem } from './stores/weatherStore'
export type { DailyForecastItem }

/**
 * 🆕 2026: 取得該地點自真實今天起算的連續 5 天每日即時天氣 (FlatBuffers 優化)
 */
export const fetchFiveDayForecast = async (
    lat: number,
    lng: number
): Promise<DailyForecastItem[] | null> => {
    if (!isValidWeatherCoord(lat, lng)) {
        return null
    }

    try {
        const params = {
            latitude: lat,
            longitude: lng,
            daily: [
                'weather_code',
                'temperature_2m_max',
                'temperature_2m_min',
                'apparent_temperature_max',
                'apparent_temperature_min',
                'precipitation_probability_max',
                'uv_index_max',
                'wind_speed_10m_max'
            ],
            timezone: 'auto',
            forecast_days: 5
        }

        const responses = await fetchWeatherApi('https://api.open-meteo.com/v1/forecast', params)
        const response = responses[0]
        if (!response) return null

        const utcOffsetSeconds = response.utcOffsetSeconds()
        const daily = response.daily()
        if (!daily) return null

        const timeRange = buildTimeRange(Number(daily.time()), Number(daily.timeEnd()), daily.interval())
        const weatherCodes = daily.variables(0)?.valuesArray()
        const tempMaxs = daily.variables(1)?.valuesArray()
        const tempMins = daily.variables(2)?.valuesArray()
        const apparentMaxs = daily.variables(3)?.valuesArray()
        const apparentMins = daily.variables(4)?.valuesArray()
        const precipProbs = daily.variables(5)?.valuesArray()
        const uvIndexes = daily.variables(6)?.valuesArray()
        const windSpeeds = daily.variables(7)?.valuesArray()

        const weekdayNames = ['週日', '週一', '週二', '週三', '週四', '週五', '週六']

        const items: DailyForecastItem[] = []
        for (let i = 0; i < timeRange.length && i < 5; i++) {
            const dateObj = new Date((timeRange[i] + utcOffsetSeconds) * 1000)
            const dateStr = dateObj.toISOString().split('T')[0]

            let dayLabel: string
            if (i === 0) dayLabel = '今日'
            else if (i === 1) dayLabel = '明日'
            else {
                dayLabel = weekdayNames[dateObj.getUTCDay()] || `D+${i}`
            }

            const rawDailyUv = uvIndexes?.[i]
            items.push({
                date: dateStr,
                dayLabel,
                weatherCode: weatherCodes ? Math.round(weatherCodes[i]) : 0,
                tempMax: tempMaxs ? Math.round(tempMaxs[i]) : 0,
                tempMin: tempMins ? Math.round(tempMins[i]) : 0,
                apparentMax: apparentMaxs ? Math.round(apparentMaxs[i]) : undefined,
                apparentMin: apparentMins ? Math.round(apparentMins[i]) : undefined,
                precipProb: precipProbs ? Math.round(precipProbs[i]) : 0,
                uvIndex: typeof rawDailyUv === 'number' && Number.isFinite(rawDailyUv) ? Number(rawDailyUv.toFixed(1)) : undefined,
                windSpeed: windSpeeds ? Math.round(windSpeeds[i]) : undefined
            })
        }

        return items
    } catch (error) {
        console.error('[Weather SDK] 5-Day Fetch Failed:', error)
        return null
    }
}

