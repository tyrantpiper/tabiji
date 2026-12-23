// Pure TypeScript destination -> ISO-2 (or GB-SCT) country resolver.
// Mirrors backend/services/holiday_service.py with zero Tokyo default fallback.

import {
    AIRPORT_TO_DESTINATION_NAME,
    COUNTRY_OR_REGION_KEYS,
    DESTINATION_COUNTRY_MAP,
    matchesDestinationKey,
} from './affiliate-destinations'
import { extractFlightContext } from './affiliate-utils'

interface CountryBox {
    code: string
    minLat: number
    maxLat: number
    minLng: number
    maxLng: number
}

// Micro-territory & US non-contiguous boxes checked BEFORE city anchors and broader country boxes
// - MO checked first to prevent Macau -> HK/CN hijack
// - HK maxLat=22.515 covers HK Island/Kowloon/Airport/NT (incl. Sheung Shui 22.501) while excluding Shenzhen CBD (22.543)
// - Hawaii & Alaska included so US non-contiguous tourist states never return null
const MICRO_TERRITORY_BOXES: readonly CountryBox[] = [
    { code: 'MO', minLat: 22.10, maxLat: 22.22, minLng: 113.52, maxLng: 113.60 },
    { code: 'SG', minLat: 1.15, maxLat: 1.47, minLng: 103.60, maxLng: 104.05 },
    { code: 'HK', minLat: 22.15, maxLat: 22.515, minLng: 113.80, maxLng: 114.45 },
    { code: 'US', minLat: 18.80, maxLat: 22.30, minLng: -160.30, maxLng: -154.70 }, // Hawaii
    { code: 'US', minLat: 51.20, maxLat: 71.50, minLng: -170.00, maxLng: -130.00 }, // Alaska
]

interface CityAnchor {
    lat: number
    lng: number
    radiusKm: number
    code: string
}

// Haversine city anchors mirroring backend GLOBAL_CITY_ANCHORS + border tourist hubs.
// Prevents smaller neighboring BBoxes from hijacking major hubs (e.g. Fukuoka/Yufuin -> KR,
// Munich/Neuschwanstein -> AT, Vienna -> HU, Vancouver/Toronto/Montreal -> US, Istanbul -> GR,
// Nice -> IT, Strasbourg -> DE, Chamonix -> CH, Lille -> BE, Belfast/Derry -> IE, Shenzhen -> HK).
const CITY_ANCHORS: readonly CityAnchor[] = [
    // East Asia
    { lat: 33.5902, lng: 130.4017, radiusKm: 120, code: 'JP' }, // Fukuoka & Northern Kyushu
    { lat: 33.2655, lng: 131.3550, radiusKm: 90, code: 'JP' },  // Yufuin / Oita / Beppu
    { lat: 32.8031, lng: 130.7079, radiusKm: 100, code: 'JP' }, // Kumamoto / Nagasaki
    { lat: 34.3853, lng: 132.4553, radiusKm: 100, code: 'JP' }, // Hiroshima / Miyajima
    { lat: 35.1796, lng: 129.0756, radiusKm: 90, code: 'KR' },  // Busan
    { lat: 33.4996, lng: 126.5312, radiusKm: 60, code: 'KR' },  // Jeju
    { lat: 37.5665, lng: 126.9780, radiusKm: 120, code: 'KR' }, // Seoul
    { lat: 22.5431, lng: 114.0579, radiusKm: 25, code: 'CN' },  // Shenzhen CBD (outside HK micro-box)
    { lat: 23.1291, lng: 113.2644, radiusKm: 80, code: 'CN' },  // Guangzhou
    { lat: 1.4927, lng: 103.7414, radiusKm: 30, code: 'MY' },   // Johor Bahru (outside SG micro-box)
    // Western, Central & Southern Europe
    { lat: 48.1351, lng: 11.5820, radiusKm: 110, code: 'DE' },  // Munich & Bavaria (incl. Neuschwanstein)
    { lat: 47.5576, lng: 10.7498, radiusKm: 40, code: 'DE' },   // Neuschwanstein / Fussen
    { lat: 48.2082, lng: 16.3738, radiusKm: 70, code: 'AT' },   // Vienna (prevents HU BBox overlap)
    { lat: 47.8095, lng: 13.0550, radiusKm: 55, code: 'AT' },   // Salzburg
    { lat: 47.3769, lng: 8.5417, radiusKm: 60, code: 'CH' },    // Zurich
    { lat: 46.2044, lng: 6.1432, radiusKm: 30, code: 'CH' },    // Geneva
    { lat: 43.7102, lng: 7.2620, radiusKm: 45, code: 'FR' },    // Nice / French Riviera (prevents IT overlap)
    { lat: 48.5734, lng: 7.7521, radiusKm: 35, code: 'FR' },    // Strasbourg (prevents DE/CH overlap)
    { lat: 45.9237, lng: 6.8694, radiusKm: 25, code: 'FR' },    // Chamonix (prevents CH overlap)
    { lat: 50.6292, lng: 3.0573, radiusKm: 25, code: 'FR' },    // Lille (prevents BE overlap)
    { lat: 45.4642, lng: 9.1900, radiusKm: 60, code: 'IT' },    // Milan
    { lat: 45.4408, lng: 12.3155, radiusKm: 60, code: 'IT' },   // Venice
    { lat: 50.8503, lng: 4.3517, radiusKm: 45, code: 'BE' },    // Brussels
    { lat: 47.4979, lng: 19.0402, radiusKm: 80, code: 'HU' },   // Budapest
    // UK & Ireland
    { lat: 54.5973, lng: -5.9301, radiusKm: 55, code: 'GB-NIR' }, // Belfast, Northern Ireland
    { lat: 55.0500, lng: -7.0000, radiusKm: 45, code: 'GB-NIR' }, // Derry & Giant's Causeway, NI
    { lat: 53.3498, lng: -6.2603, radiusKm: 80, code: 'IE' },     // Dublin
    // North America (prevents US BBox from swallowing southern Canada)
    { lat: 49.2827, lng: -123.1207, radiusKm: 80, code: 'CA' }, // Vancouver / Victoria
    { lat: 43.6532, lng: -79.3832, radiusKm: 90, code: 'CA' },  // Toronto / Niagara ON
    { lat: 45.5017, lng: -73.5673, radiusKm: 80, code: 'CA' },  // Montreal
    { lat: 45.4215, lng: -75.6972, radiusKm: 70, code: 'CA' },  // Ottawa
    { lat: 46.8139, lng: -71.2080, radiusKm: 80, code: 'CA' },  // Quebec City
    { lat: 47.6062, lng: -122.3321, radiusKm: 90, code: 'US' }, // Seattle
    // Turkey & Greece (prevents GR BBox from swallowing Istanbul)
    { lat: 41.0082, lng: 28.9784, radiusKm: 120, code: 'TR' },  // Istanbul
    { lat: 37.9838, lng: 23.7275, radiusKm: 120, code: 'GR' },  // Athens
]

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const r = 6371
    const toRad = Math.PI / 180
    const p1 = lat1 * toRad
    const p2 = lat2 * toRad
    const dp = (lat2 - lat1) * toRad
    const dl = (lng2 - lng1) * toRad
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
    return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Country-level bounding boxes mirroring backend COUNTRY_BOUNDS (smallest matching area wins)
const COUNTRY_BBOXES: readonly CountryBox[] = [
    { code: 'JP', minLat: 20.4, maxLat: 45.5, minLng: 122.9, maxLng: 154.0 },
    { code: 'KR', minLat: 33.1, maxLat: 38.6, minLng: 124.6, maxLng: 132.0 },
    { code: 'TW', minLat: 21.8, maxLat: 25.3, minLng: 119.3, maxLng: 122.1 },
    { code: 'TH', minLat: 5.6, maxLat: 20.5, minLng: 97.3, maxLng: 105.6 },
    { code: 'VN', minLat: 8.2, maxLat: 23.4, minLng: 102.1, maxLng: 109.5 },
    { code: 'US', minLat: 24.5, maxLat: 49.4, minLng: -125.0, maxLng: -66.9 },
    { code: 'GB', minLat: 49.9, maxLat: 60.9, minLng: -8.6, maxLng: 1.8 },
    { code: 'FR', minLat: 41.3, maxLat: 51.1, minLng: -5.1, maxLng: 9.6 },
    { code: 'IT', minLat: 35.5, maxLat: 47.1, minLng: 6.6, maxLng: 18.5 },
    { code: 'DE', minLat: 47.3, maxLat: 55.1, minLng: 5.9, maxLng: 15.0 },
    { code: 'ES', minLat: 36.0, maxLat: 43.8, minLng: -9.3, maxLng: 3.3 },
    { code: 'CH', minLat: 45.8, maxLat: 47.8, minLng: 5.9, maxLng: 10.5 },
    { code: 'IS', minLat: 63.3, maxLat: 66.6, minLng: -24.5, maxLng: -13.5 },
    { code: 'AU', minLat: -43.7, maxLat: -10.0, minLng: 113.3, maxLng: 153.6 },
    { code: 'CA', minLat: 41.7, maxLat: 83.1, minLng: -141.0, maxLng: -52.6 },
    { code: 'MY', minLat: 0.8, maxLat: 7.4, minLng: 99.6, maxLng: 119.3 },
    { code: 'ID', minLat: -11.0, maxLat: 6.1, minLng: 95.0, maxLng: 141.0 },
    { code: 'PH', minLat: 4.6, maxLat: 21.3, minLng: 116.9, maxLng: 126.6 },
    { code: 'FI', minLat: 59.4, maxLat: 70.1, minLng: 19.4, maxLng: 31.6 },
    { code: 'SE', minLat: 55.3, maxLat: 69.1, minLng: 10.9, maxLng: 24.2 },
    { code: 'NO', minLat: 57.9, maxLat: 71.2, minLng: 4.5, maxLng: 31.1 },
    { code: 'DK', minLat: 54.5, maxLat: 57.8, minLng: 8.0, maxLng: 15.2 },
    { code: 'NL', minLat: 50.7, maxLat: 53.6, minLng: 3.3, maxLng: 7.3 },
    { code: 'BE', minLat: 49.4, maxLat: 51.6, minLng: 2.5, maxLng: 6.4 },
    { code: 'AT', minLat: 46.3, maxLat: 49.1, minLng: 9.5, maxLng: 17.2 },
    { code: 'CZ', minLat: 48.5, maxLat: 51.1, minLng: 12.0, maxLng: 18.9 },
    { code: 'PL', minLat: 49.0, maxLat: 54.9, minLng: 14.1, maxLng: 24.2 },
    { code: 'PT', minLat: 36.9, maxLat: 42.2, minLng: -9.6, maxLng: -6.1 },
    { code: 'GR', minLat: 34.8, maxLat: 41.8, minLng: 19.3, maxLng: 29.7 },
    { code: 'HU', minLat: 45.7, maxLat: 48.6, minLng: 16.1, maxLng: 22.9 },
    { code: 'HR', minLat: 42.3, maxLat: 46.6, minLng: 13.4, maxLng: 19.5 },
    { code: 'IE', minLat: 51.4, maxLat: 55.4, minLng: -10.5, maxLng: -5.9 },
    { code: 'NZ', minLat: -47.3, maxLat: -34.3, minLng: 166.4, maxLng: 178.6 },
    { code: 'TR', minLat: 35.8, maxLat: 42.1, minLng: 25.6, maxLng: 44.9 },
    { code: 'AE', minLat: 22.6, maxLat: 26.2, minLng: 51.5, maxLng: 56.4 },
    { code: 'PE', minLat: -18.4, maxLat: 0.0, minLng: -81.4, maxLng: -68.6 },
    { code: 'MX', minLat: 14.5, maxLat: 32.8, minLng: -118.4, maxLng: -86.7 },
    { code: 'BR', minLat: -33.8, maxLat: 5.3, minLng: -74.0, maxLng: -34.7 },
    { code: 'CN', minLat: 18.0, maxLat: 53.6, minLng: 73.5, maxLng: 135.0 },
    { code: 'LU', minLat: 49.4, maxLat: 50.2, minLng: 5.7, maxLng: 6.6 },
    { code: 'SK', minLat: 47.7, maxLat: 49.6, minLng: 16.8, maxLng: 22.6 },
    { code: 'SI', minLat: 45.4, maxLat: 46.9, minLng: 13.3, maxLng: 16.6 },
    { code: 'RO', minLat: 43.6, maxLat: 48.3, minLng: 20.2, maxLng: 29.7 },
    { code: 'BG', minLat: 41.2, maxLat: 44.2, minLng: 22.3, maxLng: 28.6 },
    { code: 'EG', minLat: 22.0, maxLat: 31.7, minLng: 24.7, maxLng: 36.9 },
    { code: 'MA', minLat: 27.6, maxLat: 36.0, minLng: -13.2, maxLng: -1.0 },
    { code: 'ZA', minLat: -34.9, maxLat: -22.1, minLng: 16.4, maxLng: 32.9 },
    { code: 'IN', minLat: 6.7, maxLat: 35.6, minLng: 68.1, maxLng: 97.4 },
    { code: 'KH', minLat: 10.4, maxLat: 14.7, minLng: 102.3, maxLng: 107.7 },
    { code: 'QA', minLat: 24.4, maxLat: 26.2, minLng: 50.7, maxLng: 51.7 },
    { code: 'MV', minLat: -0.7, maxLat: 7.1, minLng: 72.6, maxLng: 73.8 },
    { code: 'VA', minLat: 41.89, maxLat: 41.91, minLng: 12.44, maxLng: 12.46 },
    { code: 'MC', minLat: 43.7, maxLat: 43.8, minLng: 7.4, maxLng: 7.45 },
    { code: 'LI', minLat: 47.04, maxLat: 47.27, minLng: 9.47, maxLng: 9.64 },
    { code: 'AD', minLat: 42.42, maxLat: 42.66, minLng: 1.40, maxLng: 1.79 },
]

// Extra IATA codes supplementing AIRPORT_TO_DESTINATION_NAME (TW, Scotland, wider Europe/Global)
const EXTRA_IATA_COUNTRY_MAP: Record<string, string> = {
    TPE: 'TW', TSA: 'TW', KHH: 'TW', RMQ: 'TW',
    EDI: 'GB-SCT', GLA: 'GB-SCT', ABZ: 'GB-SCT', INV: 'GB-SCT',
    BFS: 'GB-NIR', BHD: 'GB-NIR',
    STN: 'GB', LTN: 'GB', MAN: 'GB', LON: 'GB', BHX: 'GB',
    UKB: 'JP', SPK: 'JP', HKD: 'JP', AKJ: 'JP', KMJ: 'JP', KOJ: 'JP', ISG: 'JP', SDJ: 'JP', HIJ: 'JP', OSA: 'JP',
    SEL: 'KR', TAE: 'KR',
    PQC: 'VN', PEN: 'MY', BKI: 'MY', CGK: 'ID', CEB: 'PH', REP: 'KH', PNH: 'KH',
    PVG: 'CN', SHA: 'CN', PEK: 'CN', PKX: 'CN', CAN: 'CN', SZX: 'CN', CTU: 'CN',
    PAR: 'FR', NCE: 'FR', LYS: 'FR',
    ROM: 'IT', CIA: 'IT', MIL: 'IT', LIN: 'IT', NAP: 'IT',
    GVA: 'CH', BER: 'DE', HAM: 'DE', AGP: 'ES',
    BRU: 'BE', BUD: 'HU', WAW: 'PL', KRK: 'PL', LIS: 'PT', OPO: 'PT', ATH: 'GR',
    HEL: 'FI', ARN: 'SE', OSL: 'NO', CPH: 'DK', KEF: 'IS', REK: 'IS', DUB: 'IE',
    NYC: 'US', LGA: 'US', SEA: 'US', LAS: 'US', ORD: 'US', HNL: 'US', BOS: 'US', MIA: 'US',
    YTO: 'CA', YUL: 'CA', CUN: 'MX', MEX: 'MX',
    BNE: 'AU', PER: 'AU', CHC: 'NZ', ZQN: 'NZ',
    AUH: 'AE', DOH: 'QA', IST: 'TR', CAI: 'EG',
}

const SCOTLAND_CJK_HINTS = ['蘇格蘭', '苏格兰', '愛丁堡', '爱丁堡', '格拉斯哥', '天空島', '高地蘇格蘭']
const SCOTLAND_ASCII_RE = /(?:^|[^A-Za-z])(?:scotland|edinburgh|glasgow|inverness|aberdeen|isle\s+of\s+skye)(?:$|[^A-Za-z])/i
const NICE_FRANCE_RE = /(?:^|[^A-Za-z])nice,?\s+france(?:$|[^A-Za-z])/i
const IATA_RE = /^[A-Z]{3}$/

// Extra CJK/ASCII aliases not present in affiliate-destinations.ts
const EXTRA_TEXT_COUNTRY_MAP: Record<string, string> = {
    '臺北': 'TW', '臺中': 'TW', '臺南': 'TW', '臺東': 'TW', '桃園': 'TW', '新北': 'TW', '日月潭': 'TW', '阿里山': 'TW',
    '沖縄': 'JP', '關西': 'JP', '関西': 'JP', '九州': 'JP', '博多': 'JP', '由布院': 'JP', '富良野': 'JP', '旭川': 'JP',
    '新宿': 'JP', 'shinjuku': 'JP', '澀谷': 'JP', '渋谷': 'JP', 'shibuya': 'JP',
    '淺草': 'JP', 'asakusa': 'JP', '銀座': 'JP', 'ginza': 'JP', '上野': 'JP', 'ueno': 'JP',
    '池袋': 'JP', 'ikebukuro': 'JP', '難波': 'JP', 'namba': 'JP', '梅田': 'JP', 'umeda': 'JP',
    '明洞': 'KR', 'myeongdong': 'KR', '弘大': 'KR', 'hongdae': 'KR',
    '九龍': 'HK', 'kowloon': 'HK', '尖沙咀': 'HK', '旺角': 'HK', '銅鑼灣': 'HK',
    '澳門威尼斯人': 'MO', '澳门威尼斯人': 'MO',
    '澳门': 'MO', '聖淘沙': 'SG', 'sentosa': 'SG',
    '蘇美島': 'TH', '吳哥窟': 'KH', 'angkor wat': 'KH', '杭州': 'CN', 'hangzhou': 'CN',
    '曼哈頓': 'US', 'manhattan': 'US', '奧蘭多': 'US', 'orlando': 'US', '邁阿密': 'US', 'miami': 'US',
    '班夫': 'CA', 'banff': 'CA',
    '北愛爾蘭': 'GB-NIR', '北爱尔兰': 'GB-NIR', 'northern ireland': 'GB-NIR',
    '貝爾法斯特': 'GB-NIR', 'belfast': 'GB-NIR',
    '利物浦': 'GB', 'liverpool': 'GB', '牛津': 'GB', 'oxford': 'GB', '劍橋': 'GB', 'cambridge': 'GB',
    '馬賽': 'FR', 'marseille': 'FR', '普羅旺斯': 'FR', 'provence': 'FR',
    '少女峰': 'CH', 'interlaken': 'CH', '漢堡': 'DE', 'hamburg': 'DE', '科隆': 'DE', 'cologne': 'DE',
    '鹿特丹': 'NL', 'rotterdam': 'NL', '哈修塔特': 'AT', 'hallstatt': 'AT',
    '卑爾根': 'NO', 'bergen': 'NO', '羅瓦涅米': 'FI', 'rovaniemi': 'FI',
    '基督城': 'NZ', 'christchurch': 'NZ', '卡帕多奇亞': 'TR', 'cappadocia': 'TR',
}

// Sorted city-first, longest-first text dictionary (deliberately excluding ambiguous bare ASCII "nice")
const SORTED_TEXT_ENTRIES: ReadonlyArray<[string, string]> = (() => {
    const merged: Record<string, string> = {
        ...DESTINATION_COUNTRY_MAP,
        ...EXTRA_TEXT_COUNTRY_MAP,
    }
    // Remove bare English "nice" so "Have a nice trip" never falsely resolves to FR
    delete merged['nice']
    return Object.entries(merged).sort((a, b) => {
        const aIsRegion = COUNTRY_OR_REGION_KEYS.has(a[0]) ? 1 : 0
        const bIsRegion = COUNTRY_OR_REGION_KEYS.has(b[0]) ? 1 : 0
        if (aIsRegion !== bIsRegion) return aIsRegion - bIsRegion
        return b[0].length - a[0].length
    })
})()

export function isScotlandCoord(lat: number, lng: number): boolean {
    return (lat >= 55.35 && lat <= 61.0 && lng >= -8.0 && lng <= -0.7) && !(lat < 55.77 && lng > -2.35)
}

function parseValidCoord(
    latVal?: number | string | null,
    lngVal?: number | string | null
): { lat: number; lng: number } | null {
    if (
        (typeof latVal !== 'number' && typeof latVal !== 'string') ||
        (typeof lngVal !== 'number' && typeof lngVal !== 'string')
    ) {
        return null
    }
    if (typeof latVal === 'string' && !latVal.trim()) return null
    if (typeof lngVal === 'string' && !lngVal.trim()) return null
    const lat = Number(latVal)
    const lng = Number(lngVal)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
    if (Math.abs(lat) < 1e-5 && Math.abs(lng) < 1e-5) return null
    return { lat, lng }
}

/**
 * Resolve ISO-2 country (or 'GB-SCT') from coordinates.
 * Checks micro-territory boxes (MO, SG, HK) first, then smallest-area country BBox,
 * then refines Scotland inside GB. Strictly returns null if outside known boxes or (0,0).
 */
export function resolveCountryFromCoords(
    latVal?: number | string | null,
    lngVal?: number | string | null
): string | null {
    const parsed = parseValidCoord(latVal, lngVal)
    if (!parsed) return null
    const { lat, lng } = parsed

    for (const box of MICRO_TERRITORY_BOXES) {
        if (lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng) {
            return box.code
        }
    }

    let bestAnchorCode: string | null = null
    let bestAnchorDist = Infinity
    for (const anchor of CITY_ANCHORS) {
        const dist = haversineKm(lat, lng, anchor.lat, anchor.lng)
        if (dist <= anchor.radiusKm && dist < bestAnchorDist) {
            bestAnchorDist = dist
            bestAnchorCode = anchor.code
        }
    }
    if (bestAnchorCode) {
        return bestAnchorCode
    }

    let bestCode: string | null = null
    let bestArea = Infinity
    for (const box of COUNTRY_BBOXES) {
        if (lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng) {
            const area = (box.maxLat - box.minLat) * (box.maxLng - box.minLng)
            if (area < bestArea) {
                bestArea = area
                bestCode = box.code
            }
        }
    }

    if (bestCode === 'GB' && isScotlandCoord(lat, lng)) {
        return 'GB-SCT'
    }
    return bestCode
}

/**
 * Word-boundary-safe text -> ISO-2 (or 'GB-SCT') resolver.
 * Never returns a default country for unknown text (strictly null).
 */
export function resolveCountryFromText(text?: string | null): string | null {
    if (!text || typeof text !== 'string') return null
    const raw = text.trim().slice(0, 512)
    if (!raw) return null
    const lower = raw.toLowerCase()

    // 1. Scotland hints first
    if (SCOTLAND_CJK_HINTS.some((hint) => raw.includes(hint)) || SCOTLAND_ASCII_RE.test(raw)) {
        return 'GB-SCT'
    }

    // 2. Explicit "Nice, France" safe matcher (since bare "nice" is excluded)
    if (NICE_FRANCE_RE.test(raw)) {
        return 'FR'
    }

    // 3. Curated cities first, then countries (word-bounded for ASCII)
    for (const [pattern, code] of SORTED_TEXT_ENTRIES) {
        if (matchesDestinationKey(lower, pattern.toLowerCase(), raw)) {
            return code
        }
    }

    return null
}

/**
 * IATA 3-letter airport code -> ISO-2 (or 'GB-SCT') resolver.
 */
export function resolveCountryFromIata(code?: string | null): string | null {
    if (!code || typeof code !== 'string') return null
    const upper = code.trim().toUpperCase()
    if (!IATA_RE.test(upper)) return null
    if (Object.prototype.hasOwnProperty.call(EXTRA_IATA_COUNTRY_MAP, upper)) {
        return EXTRA_IATA_COUNTRY_MAP[upper]
    }
    const fromAffiliate = AIRPORT_TO_DESTINATION_NAME[upper]
    return fromAffiliate ? fromAffiliate.countryCode : null
}

export interface CountryResolverTripInput {
    title?: string | null
    flight_info?: unknown
    daily_locations?: Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null }> | null
    days?: Array<{
        day?: number
        day_number?: number
        activities?: Array<{
            lat?: number | string | null
            lng?: number | string | null
            location_lat?: number | string | null
            location_lng?: number | string | null
        }>
    }> | null
}

function resolveDailyLocEntry(
    loc?: { name?: string; lat?: number | string | null; lng?: number | string | null } | null
): string | null {
    if (!loc || typeof loc !== 'object') return null
    const byCoord = resolveCountryFromCoords(loc.lat, loc.lng)
    if (byCoord) return byCoord
    return resolveCountryFromText(loc.name)
}

function resolveDayActivitiesCoord(
    activities?: Array<{
        lat?: number | string | null
        lng?: number | string | null
        location_lat?: number | string | null
        location_lng?: number | string | null
    }>
): string | null {
    if (!Array.isArray(activities)) return null
    for (const act of activities) {
        if (!act || typeof act !== 'object') continue
        const byCoord = resolveCountryFromCoords(
            act.lat ?? act.location_lat,
            act.lng ?? act.location_lng
        )
        if (byCoord) return byCoord
    }
    return null
}

/**
 * Resolve per-day ISO-2 (or 'GB-SCT') country map across `dayNumbers`.
 * Priority per day:
 *   1. daily_locations[d] (coords -> text)
 *   2. day d first valid non-zero activity coord
 *   3. trip title -> non-placeholder outbound arrival airport IATA
 *   4. sparse-trip safe inheritance from nearest resolved day
 *   5. strictly null when completely unknown (NEVER defaults to Tokyo)
 */
function extractEffectiveArrivalAirport(flightInfo: unknown): string | undefined {
    const fromAffiliate = extractFlightContext(flightInfo).arrivalAirport
    if (fromAffiliate) return fromAffiliate
    // Also honor LeanFlightLeg fields (`is_user_configured`, `flight_no`, `departure_at`)
    // that affiliate-utils.ts does not inspect when checking TPE -> NRT placeholders
    if (!flightInfo || typeof flightInfo !== 'object') return undefined
    const outbound = (flightInfo as Record<string, unknown>).outbound
    if (!Array.isArray(outbound) || outbound.length === 0) return undefined
    const firstLeg = outbound[0]
    if (!firstLeg || typeof firstLeg !== 'object') return undefined
    const leg = firstLeg as Record<string, unknown>
    const hasExtraUserSignal =
        leg.is_user_configured === true ||
        (typeof leg.flight_no === 'string' && leg.flight_no.trim().length > 0) ||
        (typeof leg.departure_at === 'string' && leg.departure_at.trim().length > 0)
    if (!hasExtraUserSignal) return undefined
    const arr = typeof leg.arr_airport === 'string' ? leg.arr_airport.trim().toUpperCase() : ''
    return arr || undefined
}

function selectEffectiveDailyLocs(
    dailyLocsOverride?: Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null }> | null,
    tripDailyLocs?: Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null }> | null
): Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null }> | undefined {
    if (dailyLocsOverride && typeof dailyLocsOverride === 'object' && Object.keys(dailyLocsOverride).length > 0) {
        return dailyLocsOverride
    }
    return tripDailyLocs ?? undefined
}

export function resolveTripDailyCountries(
    trip: CountryResolverTripInput | null | undefined,
    dayNumbers: readonly number[],
    dailyLocsOverride?: Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null }> | null
): Record<number, string | null> {
    const result: Record<number, string | null> = {}
    if (!trip || dayNumbers.length === 0) return result

    const dailyLocs = selectEffectiveDailyLocs(dailyLocsOverride, trip.daily_locations)
    const titleCountry = resolveCountryFromText(trip.title)
    const flightCountry = resolveCountryFromIata(extractEffectiveArrivalAirport(trip.flight_info))
    const tripFallback = titleCountry || flightCountry

    const activitiesByDay = new Map<number, NonNullable<CountryResolverTripInput['days']>[number]['activities']>()
    if (Array.isArray(trip.days)) {
        for (const d of trip.days) {
            if (!d || typeof d !== 'object') continue
            const dn = d.day ?? d.day_number
            if (typeof dn === 'number' && Number.isFinite(dn)) {
                activitiesByDay.set(dn, d.activities)
            }
        }
    }

    const resolvedDays: number[] = []
    for (const d of dayNumbers) {
        const locEntry = dailyLocs ? (dailyLocs[d] ?? dailyLocs[String(d)]) : undefined
        const code =
            resolveDailyLocEntry(locEntry) ||
            resolveDayActivitiesCoord(activitiesByDay.get(d)) ||
            tripFallback ||
            null
        result[d] = code
        if (code !== null) {
            resolvedDays.push(d)
        }
    }

    // Sparse-trip safe inheritance from nearest resolved day
    if (resolvedDays.length > 0 && resolvedDays.length < dayNumbers.length) {
        for (const d of dayNumbers) {
            if (result[d] === null) {
                let nearest = resolvedDays[0]
                let bestDist = Math.abs(nearest - d)
                for (const rd of resolvedDays) {
                    const dist = Math.abs(rd - d)
                    if (dist < bestDist) {
                        bestDist = dist
                        nearest = rd
                    }
                }
                result[d] = result[nearest]
            }
        }
    }

    return result
}

/**
 * Resolve a single primary country code for a trip (e.g. for CalendarRangeSheet).
 * Returns null if unknown (never defaults to Tokyo).
 */
export function resolveTripPrimaryCountry(
    trip: CountryResolverTripInput | null | undefined,
    dailyLocsOverride?: Record<string | number, { name?: string; lat?: number | string | null; lng?: number | string | null }> | null
): string | null {
    if (!trip) return null
    const locs = selectEffectiveDailyLocs(dailyLocsOverride, trip.daily_locations)
    if (locs && typeof locs === 'object') {
        const keys = Object.keys(locs).sort((a, b) => Number(a) - Number(b))
        for (const k of keys) {
            const c = resolveDailyLocEntry(locs[k])
            if (c) return c
        }
    }
    if (Array.isArray(trip.days)) {
        for (const d of trip.days) {
            const c = resolveDayActivitiesCoord(d?.activities)
            if (c) return c
        }
    }
    const byTitle = resolveCountryFromText(trip.title)
    if (byTitle) return byTitle
    return resolveCountryFromIata(extractEffectiveArrivalAirport(trip.flight_info))
}
