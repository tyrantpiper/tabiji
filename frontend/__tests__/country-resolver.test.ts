import { describe, it, expect } from 'vitest'
import {
    isScotlandCoord,
    resolveCountryFromCoords,
    resolveCountryFromIata,
    resolveCountryFromText,
    resolveTripDailyCountries,
    resolveTripPrimaryCountry,
} from '@/lib/country-resolver'
import { getLeanItinerary } from '@/lib/getLeanItinerary'

describe('country-resolver (AC-Resolver-3 & Stage 1 Safety-Net Fixes)', () => {
    it('resolves micro-territory boxes (MO, SG, HK) accurately before larger boxes and excludes Shenzhen/JB', () => {
        expect(resolveCountryFromCoords(22.1987, 113.5439)).toBe('MO')
        expect(resolveCountryFromCoords(22.3193, 114.1694)).toBe('HK')
        expect(resolveCountryFromCoords(22.5010, 114.1280)).toBe('HK') // Sheung Shui HK
        expect(resolveCountryFromCoords(22.5431, 114.0579)).toBe('CN') // Shenzhen CBD
        expect(resolveCountryFromCoords(1.3521, 103.8198)).toBe('SG')
        expect(resolveCountryFromCoords(1.4927, 103.7414)).toBe('MY') // Johor Bahru
        expect(resolveCountryFromCoords('22.1987', '113.5439')).toBe('MO')
    })

    it('resolves major overlapping border hubs accurately (Fukuoka, Munich, Vienna, Vancouver, Toronto, Istanbul, Nice, Hawaii)', () => {
        // Kyushu Japan must NEVER be hijacked to KR
        expect(resolveCountryFromCoords(33.5902, 130.4017)).toBe('JP') // Fukuoka
        expect(resolveCountryFromCoords(33.2655, 131.3550)).toBe('JP') // Yufuin
        // Bavaria Germany must NEVER be hijacked to AT
        expect(resolveCountryFromCoords(48.1351, 11.5820)).toBe('DE') // Munich
        expect(resolveCountryFromCoords(47.5576, 10.7498)).toBe('DE') // Neuschwanstein
        // Vienna Austria must NEVER be hijacked to HU
        expect(resolveCountryFromCoords(48.2082, 16.3738)).toBe('AT') // Vienna
        // French border hubs must NEVER be hijacked to IT/DE/CH/BE
        expect(resolveCountryFromCoords(43.7102, 7.2620)).toBe('FR') // Nice
        expect(resolveCountryFromCoords(48.5734, 7.7521)).toBe('FR') // Strasbourg
        expect(resolveCountryFromCoords(45.9237, 6.8694)).toBe('FR') // Chamonix
        expect(resolveCountryFromCoords(50.6292, 3.0573)).toBe('FR') // Lille
        // Canadian hubs must NEVER be hijacked to US; US Hawaii & Alaska must resolve to US
        expect(resolveCountryFromCoords(49.2827, -123.1207)).toBe('CA') // Vancouver
        expect(resolveCountryFromCoords(43.6532, -79.3832)).toBe('CA') // Toronto
        expect(resolveCountryFromCoords(45.5017, -73.5673)).toBe('CA') // Montreal
        expect(resolveCountryFromCoords(21.3069, -157.8583)).toBe('US') // Honolulu, Hawaii
        expect(resolveCountryFromCoords(61.2181, -149.9003)).toBe('US') // Anchorage, Alaska
        // Istanbul Turkey must NEVER be hijacked to GR
        expect(resolveCountryFromCoords(41.0082, 28.9784)).toBe('TR')

        // Real Fukuoka trip with Fukuoka activity coords must resolve to JP (not KR!)
        const fukuokaTrip = {
            title: '2026 福岡自由行',
            days: [{ day: 1, activities: [{ lat: 33.5902, lng: 130.4017 }] }],
        }
        expect(resolveTripDailyCountries(fukuokaTrip, [1])).toEqual({ 1: 'JP' })
    })

    it('refines Scotland inside GB while excluding Newcastle, Berwick, Derry, and Giant Causeway', () => {
        expect(resolveCountryFromCoords(55.9533, -3.1883)).toBe('GB-SCT') // Edinburgh
        expect(resolveCountryFromCoords(55.8642, -4.2518)).toBe('GB-SCT') // Glasgow
        expect(resolveCountryFromCoords(51.5074, -0.1278)).toBe('GB') // London
        expect(resolveCountryFromCoords(54.9783, -1.6178)).toBe('GB') // Newcastle
        expect(resolveCountryFromCoords(55.70, -2.00)).toBe('GB') // Northumberland/Berwick
        expect(isScotlandCoord(54.9966, -7.3086)).toBe(false) // Derry
        expect(isScotlandCoord(55.2408, -6.5116)).toBe(false) // Giant's Causeway
        expect(resolveCountryFromCoords(54.5973, -5.9301)).toBe('GB-NIR') // Belfast
        expect(resolveCountryFromCoords(54.9966, -7.3086)).toBe('GB-NIR') // Derry
        expect(resolveCountryFromCoords(55.2408, -6.5116)).toBe('GB-NIR') // Giant's Causeway
        expect(resolveCountryFromCoords(53.3498, -6.2603)).toBe('IE') // Dublin
    })

    it('rejects zero, invalid, boolean, or ocean coords with strictly null (never Tokyo)', () => {
        expect(resolveCountryFromCoords(0, 0)).toBeNull()
        expect(resolveCountryFromCoords(null, null)).toBeNull()
        expect(resolveCountryFromCoords(NaN, 139.69)).toBeNull()
        expect(resolveCountryFromCoords(true as unknown as number, 103.8198)).toBeNull()
        expect(resolveCountryFromCoords(1.3521, false as unknown as number)).toBeNull()
        expect(resolveCountryFromCoords([22.1987] as unknown as number, 113.5439)).toBeNull()
        expect(resolveCountryFromCoords(-30, -150)).toBeNull() // South Pacific Ocean
    })

    it('prevents text misclassification (Central Park, Venice, Have a nice trip, Europe 101, us)', () => {
        expect(resolveCountryFromText('Central Park New York')).toBe('US')
        expect(resolveCountryFromText('Venice Italy')).toBe('IT')
        expect(resolveCountryFromText('Have a nice trip')).toBeNull()
        expect(resolveCountryFromText('Europe 101')).toBeNull()
        expect(resolveCountryFromText('Come with us 2026')).toBeNull()
        expect(resolveCountryFromText('US Road Trip')).toBe('US')
        expect(resolveCountryFromText('Edinburgh 5-day trip')).toBe('GB-SCT')
        expect(resolveCountryFromText('愛丁堡蘇格蘭旅遊')).toBe('GB-SCT')
        expect(resolveCountryFromText('London 5-day trip')).toBe('GB')
        expect(resolveCountryFromText('尼斯南法假期')).toBe('FR')
        expect(resolveCountryFromText('Nice, France Vacation')).toBe('FR')
        expect(resolveCountryFromText('澳門威尼斯人')).toBe('MO')
        expect(resolveCountryFromText('Belfast Northern Ireland')).toBe('GB-NIR')
        expect(resolveCountryFromText('神秘小島之旅')).toBeNull()
    })

    it('maps Taiwan (TPE/TSA/KHH/RMQ) and Scotland (EDI) IATA codes accurately', () => {
        expect(resolveCountryFromIata('TPE')).toBe('TW')
        expect(resolveCountryFromIata('TSA')).toBe('TW')
        expect(resolveCountryFromIata('KHH')).toBe('TW')
        expect(resolveCountryFromIata('RMQ')).toBe('TW')
        expect(resolveCountryFromIata('EDI')).toBe('GB-SCT')
        expect(resolveCountryFromIata('LHR')).toBe('GB')
        expect(resolveCountryFromIata('NRT')).toBe('JP')
        expect(resolveCountryFromIata('ZZZ')).toBeNull()
    })

    it('filters untouched DEFAULT_FLIGHTS (TPE->NRT) on unknown trip and returns strictly null', () => {
        const unknownTrip = {
            title: '神秘小島之旅',
            flight_info: {
                outbound: [
                    { dep_airport: 'TPE', arr_airport: 'NRT', airline: '', code: '', dep_time: '' },
                ],
            },
            days: [{ day: 1, activities: [] }],
        }
        expect(resolveTripPrimaryCountry(unknownTrip)).toBeNull()
        expect(resolveTripDailyCountries(unknownTrip, [1, 2])).toEqual({ 1: null, 2: null })
    })

    it('preserves user-configured TPE->NRT flight and handles multi-country + sparse fallback', () => {
        const configuredTokyo = {
            title: '神秘小島之旅',
            flight_info: {
                outbound: [
                    { dep_airport: 'TPE', arr_airport: 'NRT', dep_time: '08:30' },
                ],
            },
        }
        expect(resolveTripPrimaryCountry(configuredTokyo)).toBe('JP')

        // Also honors LeanFlightLeg `is_user_configured: true` / `flight_no`
        expect(resolveTripPrimaryCountry({
            title: '神秘小島之旅',
            flight_info: {
                outbound: [{ dep_airport: 'TPE', arr_airport: 'NRT', is_user_configured: true }],
            },
        })).toBe('JP')

        // Multi-country trip with sparse Day 2 inheriting nearest resolved day
        const multiTrip = {
            title: '跨國之旅',
            daily_locations: {
                1: { name: 'Edinburgh', lat: 55.9533, lng: -3.1883 },
                4: { name: 'Tokyo', lat: 35.6895, lng: 139.6917 },
            },
            days: [],
        }
        expect(resolveTripDailyCountries(multiTrip, [1, 2, 3, 4])).toEqual({
            1: 'GB-SCT',
            2: 'GB-SCT',
            3: 'JP',
            4: 'JP',
        })

        // Empty dailyLocsOverride ({}) must fall back to trip.daily_locations (never shadow it to null)
        expect(resolveTripDailyCountries(multiTrip, [1, 4], {})).toEqual({
            1: 'GB-SCT',
            4: 'JP',
        })
        expect(resolveTripPrimaryCountry(multiTrip, {})).toBe('GB-SCT')

        // Oversized text (>512 chars) is bounded without pathological scanning
        expect(resolveCountryFromText(`${'x'.repeat(2000)} Tokyo`)).toBeNull()
        expect(resolveCountryFromText(`Tokyo ${'x'.repeat(2000)}`)).toBe('JP')
    })
})

describe('getLeanItinerary Slice 2 contract additions', () => {
    it('extracts daily_locations, LeanDay.first_coord (incl. numeric string location_lat/lng), and filters DEFAULT_FLIGHTS', () => {
        const leanPlaceholder = getLeanItinerary(
            {
                title: '神秘小島之旅',
                start_date: '2026-05-03',
                end_date: '2026-05-05',
                flight_info: {
                    outbound: [{ dep_airport: 'TPE', arr_airport: 'NRT', airline: '', code: '' }],
                },
            },
            []
        )
        expect(leanPlaceholder).not.toBeNull()
        expect(leanPlaceholder?.flight_info).toBeUndefined()

        // Real TPE -> NRT flight with only dep_time filled must survive with is_user_configured: true
        const leanRealFlight = getLeanItinerary(
            {
                title: '神秘旅途',
                start_date: '2026-05-03',
                end_date: '2026-05-05',
                daily_locations: {
                    1: { name: 'Tokyo', lat: 35.6895, lng: 139.6917 },
                },
                flight_info: {
                    outbound: [{ dep_airport: 'TPE', arr_airport: 'NRT', code: 'JX800', dep_time: '08:30' }],
                },
            },
            [
                {
                    day_number: 1,
                    time_slot: '10:00',
                    place_name: '淺草寺',
                    location_lat: '35.7148',
                    location_lng: '139.7967',
                },
            ]
        )
        expect(leanRealFlight?.daily_locations?.[1]).toEqual({ name: 'Tokyo', lat: 35.6895, lng: 139.6917 })
        expect(leanRealFlight?.days[0].first_coord).toEqual({ lat: 35.7148, lng: 139.7967 })
        expect(leanRealFlight?.flight_info?.outbound?.[0]).toMatchObject({
            dep_airport: 'TPE',
            arr_airport: 'NRT',
            flight_no: 'JX800',
            is_user_configured: true,
        })
    })

    it('rejects boolean and non-number/non-string coords in daily_locations and item first_coord', () => {
        const lean = getLeanItinerary(
            {
                title: 'Coord Type Safety Trip',
                start_date: '2026-05-03',
                end_date: '2026-05-04',
                daily_locations: {
                    1: { name: 'BoolLoc', lat: true as unknown as number, lng: 139.6917 },
                    2: { lat: false as unknown as number, lng: true as unknown as number },
                    3: { lat: [35.6895] as unknown as number, lng: 139.6917 },
                    4: { name: 'ValidTokyo', lat: '35.6895', lng: 139.6917 },
                },
            },
            [
                {
                    day_number: 1,
                    time_slot: '09:00',
                    place_name: 'Bool Activity',
                    lat: true as unknown as number,
                    lng: 139.7967,
                },
                {
                    day_number: 1,
                    time_slot: '10:00',
                    place_name: 'Array Activity',
                    location_lat: [35.7148] as unknown as number,
                    location_lng: 139.7967,
                },
                {
                    day_number: 2,
                    time_slot: '11:00',
                    place_name: 'Valid Activity',
                    location_lat: '35.7148',
                    location_lng: '139.7967',
                },
            ]
        )
        // Day 1 daily_location retains valid name but drops boolean coord; Day 2/3 dropped entirely
        expect(lean?.daily_locations?.[1]).toEqual({ name: 'BoolLoc' })
        expect(lean?.daily_locations?.[2]).toBeUndefined()
        expect(lean?.daily_locations?.[3]).toBeUndefined()
        expect(lean?.daily_locations?.[4]).toEqual({ name: 'ValidTokyo', lat: 35.6895, lng: 139.6917 })

        // Day 1 activities had boolean/array coords -> first_coord must be undefined
        expect(lean?.days[0].first_coord).toBeUndefined()
        // Day 2 valid string coords -> preserved
        expect(lean?.days[1].first_coord).toEqual({ lat: 35.7148, lng: 139.7967 })
    })
})
