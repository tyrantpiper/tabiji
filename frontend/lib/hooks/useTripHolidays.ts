"use client"

import { useEffect, useMemo } from 'react'
import { DailyLocation, Trip } from '@/lib/itinerary-types'
import { addDaysLocal, formatLocalYmd, parseLocalYmd } from '@/lib/trip-days'
import { resolveTripDailyCountries, resolveTripPrimaryCountry } from '@/lib/country-resolver'
import {
    MAX_HOLIDAY_YEAR,
    MIN_HOLIDAY_YEAR,
    PublicHoliday,
    buildHolidayCacheKey,
    ensureHolidays,
    useHolidayStore,
} from '@/lib/stores/holidayStore'

export interface UseTripHolidaysResult {
    holidaysByDay: Record<number, PublicHoliday>
    holidaysByDate: Record<string, PublicHoliday>
    primaryCountryCode: string | null
}

/**
 * Resolve and prefetch public holidays for every day in the active trip.
 * - Reuses `trip-days.ts` SSOT for timezone-safe local date expansion (handles cross-year & multi-country trips)
 * - Strictly avoids `resolveDayLocation()` Tokyo default fallback
 * - React Compiler pure (zero try/finally inside hook)
 */
export function useTripHolidays(
    trip?: Trip | null,
    dayNumbers?: readonly number[],
    dailyLocs?: Record<number, DailyLocation>
): UseTripHolidaysResult {
    const cache = useHolidayStore((s) => s.cache)

    const effectiveDays = useMemo(() => {
        if (dayNumbers && dayNumbers.length > 0) return dayNumbers
        return [] as number[]
    }, [dayNumbers])

    const dailyCountries = useMemo(() => {
        return resolveTripDailyCountries(trip, effectiveDays, dailyLocs)
    }, [trip, effectiveDays, dailyLocs])

    const primaryCountryCode = useMemo(() => {
        return resolveTripPrimaryCountry(trip, dailyLocs)
    }, [trip, dailyLocs])

    const dayDates = useMemo(() => {
        const map: Record<number, string> = {}
        const startDate = parseLocalYmd(trip?.start_date)
        if (!startDate) return map
        for (const d of effectiveDays) {
            if (d >= 1) {
                map[d] = formatLocalYmd(addDaysLocal(startDate, d - 1))
            }
        }
        return map
    }, [trip?.start_date, effectiveDays])

    // Collect unique (year, countrySpec) pairs within supported [2020, 2035]
    const requiredPairs = useMemo(() => {
        const seen = new Set<string>()
        const pairs: Array<{ year: number; countrySpec: string; key: string }> = []
        for (const d of effectiveDays) {
            const ymd = dayDates[d]
            const countrySpec = dailyCountries[d]
            if (!ymd || !countrySpec) continue
            const year = Number(ymd.slice(0, 4))
            if (!Number.isInteger(year) || year < MIN_HOLIDAY_YEAR || year > MAX_HOLIDAY_YEAR) {
                continue
            }
            const key = buildHolidayCacheKey(year, countrySpec)
            if (!seen.has(key)) {
                seen.add(key)
                pairs.push({ year, countrySpec, key })
            }
        }
        pairs.sort((a, b) => a.key.localeCompare(b.key))
        return pairs
    }, [effectiveDays, dayDates, dailyCountries])

    const pairsFingerprint = useMemo(
        () => requiredPairs.map((p) => p.key).join('|'),
        [requiredPairs]
    )

    useEffect(() => {
        if (!pairsFingerprint) return
        for (const token of pairsFingerprint.split('|')) {
            const sepIdx = token.indexOf('_')
            if (sepIdx <= 0) continue
            const year = Number(token.slice(0, sepIdx))
            const countrySpec = token.slice(sepIdx + 1)
            void ensureHolidays(year, countrySpec)
        }
    }, [pairsFingerprint])

    const derived = useMemo(() => {
        const holidaysByDay: Record<number, PublicHoliday> = {}
        const holidaysByDate: Record<string, PublicHoliday> = {}

        for (const d of effectiveDays) {
            const ymd = dayDates[d]
            const countrySpec = dailyCountries[d]
            if (!ymd || !countrySpec) continue
            const year = Number(ymd.slice(0, 4))
            const key = buildHolidayCacheKey(year, countrySpec)
            const entry = cache[key]
            if (!entry || entry.holidays.length === 0) continue
            const matched = entry.holidays.find((h) => h.date === ymd)
            if (matched) {
                holidaysByDay[d] = matched
                holidaysByDate[ymd] = matched
            }
        }

        return { holidaysByDay, holidaysByDate }
    }, [effectiveDays, dayDates, dailyCountries, cache])

    return {
        holidaysByDay: derived.holidaysByDay,
        holidaysByDate: derived.holidaysByDate,
        primaryCountryCode,
    }
}
