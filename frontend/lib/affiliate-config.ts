// 📍 frontend/lib/affiliate-config.ts
// Pure TypeScript Affiliate Marketing Platform Configuration + Deep Link Factory
// Zero Next.js / React dependency (SDK-extractable)

import {
  COUNTRY_DISPLAY_NAMES,
  isEuropeanDestination,
  resolveAiraloSlug,
  resolveRadicalStorageSlug,
  resolveTripComCityId,
  resolveTripFlightCityCode,
  resolveWelcomePickupsSlug,
  resolveYesimSlug,
} from './affiliate-destinations'

export { TRIP_VERIFIED_CITY_IDS as TRIP_COM_CITY_ID_MAP, resolveTripComCityId } from './affiliate-destinations'

export type AffiliateCategory = 'all' | 'hotel' | 'flight' | 'activity' | 'transport' | 'esim' | 'insurance' | 'utility'

export type AffiliatePlacement =
  | 'chk_esim'
  | 'chk_transit'
  | 'card_ticket'
  | 'empty_flight'
  | 'empty_hotel'
  | 'price_pill'
  | 'research_cta'
  | 'share_footer'
  | 'booking_tab'
  | 'mcp_tool'

export interface AffiliatePlatform {
  id: string
  name: string
  emoji: string           // Replaces logo images — zero external dependency
  color: string           // Brand accent color (Tailwind text class)
  bgColor: string         // Brand background color (Tailwind bg class)
  borderColor: string     // Brand left-border color (Tailwind border class)
  category: AffiliateCategory
  description: { en: string; zh: string }
  badge?: { en: string; zh: string }  // Promotional badge
  buildUrl: (ctx: TripContext) => string
  enabled: boolean        // Auto-hidden when Affiliate ID is empty or platform disabled
}

export interface TripActivityItem {
  name: string
  category?: 'ticket' | 'tour' | 'pass' | 'spot'
  source: 'itinerary' | 'preset'
  city?: string
}

export interface TripContext {
  tripId?: string
  destination?: string
  country?: string
  countryCode?: string
  checkinDate?: string    // YYYY-MM-DD
  checkoutDate?: string   // YYYY-MM-DD
  departureCity?: string
  departureAirport?: string
  arrivalCity?: string
  arrivalAirport?: string
  travelers?: number
  tripTitle?: string
  lang?: 'zh' | 'en'
  customActivityQuery?: string
  serviceType?: 'hotel' | 'train' | 'flight' | 'activity' | 'esim' | 'transfer'
  transferRoute?: { origin: string; destination: string }
  itineraryActivities?: TripActivityItem[]
  placement?: AffiliatePlacement
  flightLink?: string
}

const BANNED_TP_MARKERS = new Set(['602410'])
const TRS_REGEX = /^\d{1,12}$/
const SAFE_AVIASALES_LINK_REGEX = /^\/search\/[A-Za-z0-9._~/%?&+=-]{1,1024}$/

export function normalizeTpMarker(raw?: string): string {
  const cleaned = (raw || '').trim()
  if (!cleaned || BANNED_TP_MARKERS.has(cleaned)) return ''
  return cleaned
}

export function normalizeTpTrs(raw?: string): string {
  const cleaned = (raw || '').trim()
  return TRS_REGEX.test(cleaned) ? cleaned : ''
}

export function sanitizePlacementSubId(placement?: string): string {
  return (placement || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
}

/**
 * 🛡️ 智慧複合查詢消毒器 (防止「羅馬 羅馬競技場」重複疊詞)
 */
export function sanitizeActivityQuery(destination?: string, activityName?: string): string {
  if (!activityName || !activityName.trim()) return destination?.trim() || ''
  if (!destination || !destination.trim()) return activityName.trim()

  const cleanDest = destination.trim()
  const cleanAct = activityName.trim()

  // 若活動名稱本身已包含目的地字串或相反，直接回傳活動名，避免重複疊詞
  if (cleanAct.toLowerCase().includes(cleanDest.toLowerCase()) || cleanDest.toLowerCase().includes(cleanAct.toLowerCase())) {
    return cleanAct
  }
  return `${cleanDest} ${cleanAct}`
}

// --- Affiliate IDs (Public tracking codes — literal NEXT_PUBLIC_ reads for Next.js bundling) ---
function getAffiliateIds() {
  return {
    travelpayouts:  normalizeTpMarker(process.env.NEXT_PUBLIC_TP_MARKER),
    trs:            normalizeTpTrs(process.env.NEXT_PUBLIC_TP_TRS),
    klook:          (process.env.NEXT_PUBLIC_KLOOK_AID || '').trim(),
    kkday:          (process.env.NEXT_PUBLIC_KKDAY_AID || '').trim(),
    airalo:         (process.env.NEXT_PUBLIC_AIRALO_REF || '').trim(),
    // --- Direct OTA Partners ---
    tripAllianceId: (process.env.NEXT_PUBLIC_TRIP_ALLIANCEID || '').trim(),
    tripSid:        (process.env.NEXT_PUBLIC_TRIP_SID || '').trim(),
    agoda:          (process.env.NEXT_PUBLIC_AGODA_CID || '').trim(),
    booking:        (process.env.NEXT_PUBLIC_BOOKING_AID || '').trim(),
    cjPid:          (process.env.NEXT_PUBLIC_CJ_PID || '').trim(),
    twelveGoEnabled: process.env.NEXT_PUBLIC_TP_12GO_ENABLED === 'true',
  }
}

// --- Helper: Timezone-immune calendar date formatting & stay normalization ---

/**
 * Parses YYYY-MM-DD / YYYY/M/D (and ISO prefixes) using strict UTC calendar verification.
 * Completely immune to UTC+8 / UTC-5 day-shift drift.
 */
export function formatDate(dateStr?: string): string {
  if (!dateStr) return ''
  const trimmed = dateStr.trim()
  const match = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, month - 1, day))
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return ''
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function addDaysUTC(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d + days))
  return `${String(utc.getUTCFullYear()).padStart(4, '0')}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`
}

function diffDaysUTC(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number)
  const [ey, em, ed] = endIso.split('-').map(Number)
  const startMs = Date.UTC(sy, sm - 1, sd)
  const endMs = Date.UTC(ey, em - 1, ed)
  return Math.round((endMs - startMs) / 86_400_000)
}

/**
 * Normalizes check-in / check-out (or departure / return) dates safely across timezones.
 * - hotel mode: if checkin exists and checkout is missing or <= checkin, sets checkout = checkin + 1 day.
 * - flight mode: if checkout is missing or <= checkin, leaves checkout empty (one-way, avoids Aviasales crash).
 * - Optional referenceDate (YYYY-MM-DD): when supplied, shifts strictly past checkin dates to referenceDate + 1 day
 *   while preserving original stay length.
 */
export function normalizeStayDates(
  checkin?: string,
  checkout?: string,
  mode: 'hotel' | 'flight' = 'hotel',
  referenceDate?: string
): { checkin: string; checkout: string } {
  let cleanIn = formatDate(checkin)
  let cleanOut = formatDate(checkout)

  if (!cleanIn) {
    return { checkin: '', checkout: '' }
  }

  const ref = formatDate(referenceDate)
  if (ref && cleanIn < ref) {
    const nights = cleanOut && cleanOut > cleanIn ? diffDaysUTC(cleanIn, cleanOut) : 0
    cleanIn = addDaysUTC(ref, 1)
    if (nights > 0) {
      cleanOut = addDaysUTC(cleanIn, nights)
    } else {
      cleanOut = ''
    }
  }

  if (mode === 'hotel') {
    if (!cleanOut || cleanOut <= cleanIn) {
      cleanOut = addDaysUTC(cleanIn, 1)
    }
  } else {
    if (cleanOut && cleanOut <= cleanIn) {
      cleanOut = ''
    }
  }

  return { checkin: cleanIn, checkout: cleanOut }
}

// --- Helper: Build URLs for proxy servers ---

/**
 * Builds standard tp.media redirect URL with dot-syntax `marker.{sub_id}` + `&sub_id=` dual compatibility,
 * strict optional `trs` digit validation, and empty/banned marker fail-open guard.
 */
export function buildTpMediaUrl(
  marker: string,
  programId: number,
  targetUrl: string,
  options?: { subId?: string; campaignId?: number; trs?: string }
): string {
  const cleanMarker = normalizeTpMarker(marker)
  if (!cleanMarker) return targetUrl
  const cleanSub = sanitizePlacementSubId(options?.subId)
  const fullMarker = cleanSub ? `${cleanMarker}.${cleanSub}` : cleanMarker
  const encodedUrl = encodeURIComponent(targetUrl)

  let url = `https://tp.media/r?marker=${encodeURIComponent(fullMarker)}&p=${programId}&u=${encodedUrl}`
  const validTrs = normalizeTpTrs(options?.trs !== undefined ? options.trs : getAffiliateIds().trs)
  if (validTrs) {
    url += `&trs=${validTrs}`
  }
  if (options?.campaignId) {
    url += `&campaign_id=${options.campaignId}`
  }
  if (cleanSub) {
    url += `&sub_id=${encodeURIComponent(cleanSub)}`
  }
  return url
}

/**
 * Builds legacy cXXX redirect URL for verified legacy programs (Kiwi/AirHelp/Tiqets/Kiwitaxi).
 * Fails open to clean targetUrl when marker is empty or banned (never emits empty shmarker=).
 */
export function buildLegacyTpUrl(
  marker: string,
  serverId: string,
  promoId: number,
  targetUrl?: string,
  subId?: string
): string {
  const cleanMarker = normalizeTpMarker(marker)
  if (!cleanMarker) return targetUrl || ''
  const cleanSub = sanitizePlacementSubId(subId)
  const fullMarker = cleanSub ? `${cleanMarker}.${cleanSub}` : cleanMarker
  const base = `https://${serverId}.travelpayouts.com/click?shmarker=${encodeURIComponent(fullMarker)}&promo_id=${promoId}&source_type=customlink&type=click`
  if (targetUrl) {
    return `${base}&custom_url=${encodeURIComponent(targetUrl)}`
  }
  return base
}

function toSafeAviasalesLink(rawLink?: string): string | undefined {
  if (!rawLink) return undefined
  const trimmed = rawLink.trim()
  if (!trimmed || !SAFE_AVIASALES_LINK_REGEX.test(trimmed)) {
    return undefined
  }

  // Bounded iterative percent-decoding to catch %2e%2e traversal and %0d%0a control-char bypasses
  let decoded = trimmed
  for (let i = 0; i < 5; i++) {
    let next: string
    try {
      next = decodeURIComponent(decoded)
    } catch {
      return undefined
    }
    if (next === decoded) break
    decoded = next
    if (i === 4) {
      try {
        if (decodeURIComponent(decoded) !== decoded) return undefined
      } catch {
        return undefined
      }
    }
  }

  for (const candidate of [trimmed, decoded]) {
    if (
      /[\u0000-\u001f\u007f-\u009f\ufffd]/.test(candidate) ||
      candidate.includes('://') ||
      candidate.includes('//') ||
      candidate.includes('\\') ||
      candidate.includes('..')
    ) {
      return undefined
    }
  }

  try {
    const parsed = new URL(trimmed, 'https://www.aviasales.com')
    if (parsed.origin !== 'https://www.aviasales.com' || !parsed.pathname.startsWith('/search/')) {
      return undefined
    }
  } catch {
    return undefined
  }

  return trimmed
}

function formatDateDDMM(isoDate: string): string {
  const parts = isoDate.split('-')
  if (parts.length !== 3) return ''
  return `${parts[2].padStart(2, '0')}${parts[1].padStart(2, '0')}`
}

// --- Platform Registry ---
export const AFFILIATE_PLATFORMS: AffiliatePlatform[] = [

  // ============================================================
  // ===== HOTELS & ALL-IN-ONE (Trip.com) =====
  // ============================================================
  {
    id: 'tripcom',
    name: 'Trip.com',
    emoji: '🌏',
    color: 'text-sky-700 dark:text-sky-400',
    bgColor: 'bg-sky-50 dark:bg-sky-950/30',
    borderColor: 'border-sky-600',
    category: 'hotel',
    description: {
      en: 'Hotels, flights, trains & tickets with best price guarantee',
      zh: '飯店、機票、火車與門票，最低價保證',
    },
    badge: { en: 'Best Price', zh: '最低價保證' },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const isEn = ctx.lang === 'en'
      const tripHost = isEn ? 'https://www.trip.com' : 'https://tw.trip.com'
      const locale = isEn ? 'en-US' : 'zh-TW'
      const curr = 'TWD'
      const travelers = Math.max(1, ctx.travelers || 1)
      let target: string

      if (ctx.serviceType === 'train') {
        const isEurope = isEuropeanDestination(ctx.destination, ctx.countryCode)
        const trainPath = isEurope ? '/trains/europe/' : '/trains/'
        target = `${tripHost}${trainPath}?locale=${locale}&curr=${curr}`
      } else if (ctx.serviceType === 'flight') {
        const dcity = resolveTripFlightCityCode(ctx.departureAirport || 'TPE')
        const acity = resolveTripFlightCityCode(ctx.arrivalAirport)
        const stay = normalizeStayDates(ctx.checkinDate, ctx.checkoutDate, 'flight')
        if (dcity && acity && dcity !== acity) {
          const params = new URLSearchParams()
          params.set('dcity', dcity)
          params.set('acity', acity)
          if (stay.checkin) params.set('ddate', stay.checkin)
          if (stay.checkout) {
            params.set('rdate', stay.checkout)
            params.set('triptype', 'rt')
          } else {
            params.set('triptype', 'ow')
          }
          params.set('class', 'y')
          params.set('quantity', String(travelers))
          params.set('locale', locale)
          params.set('curr', curr)
          target = `${tripHost}/flights/showfarefirst?${params.toString()}`
        } else {
          target = `${tripHost}/flights/?locale=${locale}&curr=${curr}`
        }
      } else if (ctx.serviceType === 'activity') {
        const keyword = sanitizeActivityQuery(ctx.destination, ctx.customActivityQuery)
        const params = new URLSearchParams()
        if (keyword) params.set('keyword', keyword)
        params.set('locale', locale)
        params.set('curr', curr)
        target = `${tripHost}/things-to-do/list?${params.toString()}`
      } else if (ctx.serviceType === 'esim') {
        const countryEntry = ctx.countryCode ? COUNTRY_DISPLAY_NAMES[ctx.countryCode.toUpperCase()] : undefined
        const countryLabel = countryEntry ? (isEn ? countryEntry.en : countryEntry.zh) : (ctx.destination || '')
        const keyword = countryLabel ? `${countryLabel} eSIM` : 'eSIM'
        const params = new URLSearchParams()
        params.set('keyword', keyword)
        params.set('locale', locale)
        params.set('curr', curr)
        target = `${tripHost}/things-to-do/list?${params.toString()}`
      } else {
        const cityId = resolveTripComCityId(ctx.destination)
        const base = cityId !== undefined ? `${tripHost}/hotels/list` : `${tripHost}/hotels/`
        const params = new URLSearchParams()
        if (cityId !== undefined) params.set('city', String(cityId))
        const stay = normalizeStayDates(ctx.checkinDate, ctx.checkoutDate, 'hotel')
        if (stay.checkin) params.set('checkin', stay.checkin)
        if (stay.checkout) params.set('checkout', stay.checkout)
        if (ctx.travelers && ctx.travelers > 0) params.set('adult', String(ctx.travelers))
        params.set('locale', locale)
        params.set('curr', curr)
        target = `${base}?${params.toString()}`
      }

      // Direct Track: Trip.com Alliance ID + Site ID + official trip_sub1 placement attribution
      if (ids.tripAllianceId && ids.tripSid) {
        const url = new URL(target)
        url.searchParams.set('Allianceid', ids.tripAllianceId)
        url.searchParams.set('SID', ids.tripSid)
        const cleanSub = sanitizePlacementSubId(ctx.placement)
        if (cleanSub) {
          url.searchParams.set('trip_sub1', cleanSub)
        }
        return url.toString()
      }
      // Safety Net (Q4): c121.travelpayouts.com returns HTTP 400; fail open to clean Trip.com URL
      return target
    },
    enabled: true,
  },
  {
    id: 'agoda',
    name: 'Agoda',
    emoji: '🏨',
    color: 'text-orange-700 dark:text-orange-400',
    bgColor: 'bg-orange-50 dark:bg-orange-950/30',
    borderColor: 'border-orange-600',
    category: 'hotel',
    description: {
      en: 'Great deals on hotels, homes & apartments worldwide',
      zh: '全球飯店、公寓、民宿超值優惠',
    },
    badge: { en: 'Great Deals', zh: '超值優惠' },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const stay = normalizeStayDates(ctx.checkinDate, ctx.checkoutDate, 'hotel')
      const base = 'https://www.agoda.com/'
      const params = new URLSearchParams()
      if (stay.checkin) params.set('checkIn', stay.checkin)
      if (stay.checkout) params.set('checkOut', stay.checkout)
      if (ctx.travelers && ctx.travelers > 0) params.set('adults', String(ctx.travelers))
      const target = params.toString() ? `${base}?${params.toString()}` : base

      // Direct Track: Agoda Partner Center CID
      if (ids.agoda) {
        const url = new URL(target)
        url.searchParams.set('cid', ids.agoda)
        url.searchParams.set('pcs', '1')
        return url.toString()
      }
      // Safety Net: c104.travelpayouts.com returns HTTP 400; fail open to clean Agoda URL
      return target
    },
    // Hidden until direct Agoda CID is obtained
    get enabled() { return !!getAffiliateIds().agoda },
  },
  {
    id: 'booking',
    name: 'Booking.com',
    emoji: '🛏️',
    color: 'text-blue-700 dark:text-blue-400',
    bgColor: 'bg-blue-50 dark:bg-blue-950/30',
    borderColor: 'border-blue-700',
    category: 'hotel',
    description: {
      en: '28M+ listings — world\'s largest accommodation platform',
      zh: '全球最大住宿平台，超過 2800 萬筆房源',
    },
    badge: { en: '28M+ Listings', zh: '2800萬+房源' },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const stay = normalizeStayDates(ctx.checkinDate, ctx.checkoutDate, 'hotel')
      const base = 'https://www.booking.com/searchresults.html'
      const params = new URLSearchParams()
      if (ctx.destination) params.set('ss', ctx.destination)
      if (stay.checkin) params.set('checkin', stay.checkin)
      if (stay.checkout) params.set('checkout', stay.checkout)
      if (ctx.travelers && ctx.travelers > 0) params.set('group_adults', String(ctx.travelers))
      const target = params.toString() ? `${base}?${params.toString()}` : base

      // Direct Track: Booking.com AID + placement label
      if (ids.booking) {
        const url = new URL(target)
        url.searchParams.set('aid', ids.booking)
        const cleanSub = sanitizePlacementSubId(ctx.placement)
        url.searchParams.set('label', `tabidachi_${cleanSub || ctx.destination || 'general'}`)
        return url.toString()
      }
      // Safety Net: c84.travelpayouts.com returns HTTP 400; fail open to clean Booking URL
      return target
    },
    // Hidden until direct Booking.com AID is obtained
    get enabled() { return !!getAffiliateIds().booking },
  },
  {
    id: 'tripadvisor',
    name: 'TripAdvisor',
    emoji: '🦉',
    color: 'text-green-700 dark:text-green-400',
    bgColor: 'bg-green-50 dark:bg-green-950/30',
    borderColor: 'border-green-600',
    category: 'hotel',
    description: {
      en: 'Read reviews & compare prices from 10B+ traveler opinions',
      zh: '超過 100 億則旅客評論，比價找最划算住宿',
    },
    badge: { en: '10B+ Reviews', zh: '百億評論' },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const targetUrl = ctx.destination
        ? `https://www.tripadvisor.com/Search?q=${encodeURIComponent(ctx.destination)}`
        : 'https://www.tripadvisor.com/'

      // CJ Deep Link: PID/type/dlg/targetURL (DO NOT encodeURIComponent the target!)
      if (ids.cjPid) {
        return `https://www.anrdoezrs.net/links/${ids.cjPid}/type/dlg/${targetUrl}`
      }
      return targetUrl
    },
    get enabled() { return !!getAffiliateIds().cjPid },
  },

  // ============================================================
  // ===== FLIGHTS =====
  // ============================================================
  {
    id: 'aviasales',
    name: 'Aviasales',
    emoji: '✈️',
    color: 'text-sky-600 dark:text-sky-400',
    bgColor: 'bg-sky-50 dark:bg-sky-950/30',
    borderColor: 'border-sky-500',
    category: 'flight',
    description: {
      en: 'Compare flight prices across 700+ airlines instantly',
      zh: '即時比較 700+ 家航空公司機票價格',
    },
    badge: { en: 'Recommended', zh: '推薦' },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const marker = ids.travelpayouts
      const dep = ctx.departureAirport?.trim().toUpperCase()
      const arr = ctx.arrivalAirport?.trim().toUpperCase()
      const travelers = Math.max(1, ctx.travelers || 1)
      const safeFlightLink = toSafeAviasalesLink(ctx.flightLink)

      // 1. Single-flight precision link returned by Travelpayouts Data API (URL-parsed to prevent double '?')
      if (safeFlightLink) {
        const directUrl = new URL(safeFlightLink, 'https://www.aviasales.com')
        directUrl.searchParams.set('locale', 'en')
        directUrl.searchParams.set('currency', 'TWD')
        if (marker) {
          directUrl.searchParams.set('marker', marker)
        } else {
          // Never allow an upstream/injected banned marker (e.g. 602410) to survive when marker is unset
          directUrl.searchParams.delete('marker')
        }
        return buildTpMediaUrl(marker, 4114, directUrl.toString(), { subId: ctx.placement })
      }

      // 2. Construct route URL with timezone-safe flight dates (drops inverted return date to prevent crash)
      const stay = normalizeStayDates(ctx.checkinDate, ctx.checkoutDate, 'flight')
      const depDateDDMM = stay.checkin ? formatDateDDMM(stay.checkin) : ''
      const retDateDDMM = stay.checkout ? formatDateDDMM(stay.checkout) : ''

      if (dep && arr && dep !== arr) {
        const route = `${dep}${depDateDDMM}${arr}${retDateDDMM}${travelers}`
        const targetUrl = new URL(`/search/${route}`, 'https://www.aviasales.com')
        targetUrl.searchParams.set('locale', 'en')
        targetUrl.searchParams.set('currency', 'TWD')
        if (marker) {
          targetUrl.searchParams.set('marker', marker)
        }
        return buildTpMediaUrl(marker, 4114, targetUrl.toString(), { subId: ctx.placement })
      }

      const fallbackTarget = new URL('/', 'https://www.aviasales.com')
      fallbackTarget.searchParams.set('locale', 'en')
      fallbackTarget.searchParams.set('currency', 'TWD')
      if (marker) {
        fallbackTarget.searchParams.set('marker', marker)
      }
      return buildTpMediaUrl(marker, 4114, fallbackTarget.toString(), { subId: ctx.placement })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'kiwi',
    name: 'Kiwi.com',
    emoji: '🥝',
    color: 'text-teal-600 dark:text-teal-400',
    bgColor: 'bg-teal-50 dark:bg-teal-950/30',
    borderColor: 'border-teal-500',
    category: 'flight',
    description: {
      en: 'Flexible flight search with virtual interlining',
      zh: '彈性機票搜尋，支援虛擬轉機組合',
    },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const base = 'https://www.kiwi.com/deep'
      const params = new URLSearchParams()
      const stay = normalizeStayDates(ctx.checkinDate, ctx.checkoutDate, 'flight')
      const dep = ctx.departureAirport?.trim().toUpperCase()
      const arr = ctx.arrivalAirport?.trim().toUpperCase()
      if (dep && arr && dep !== arr) {
        params.set('from', dep)
        params.set('to', arr)
      } else if (dep && !arr) {
        params.set('from', dep)
      } else if (arr && !dep) {
        params.set('to', arr)
      }
      if (stay.checkin) params.set('departure', stay.checkin)
      if (stay.checkout) params.set('return', stay.checkout)
      const target = params.toString() ? `${base}?${params.toString()}` : base
      return buildLegacyTpUrl(ids.travelpayouts, 'c111', 3791, target, ctx.placement)
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'airhelp',
    name: 'AirHelp',
    emoji: '🛫',
    color: 'text-blue-600 dark:text-blue-400',
    bgColor: 'bg-blue-50 dark:bg-blue-950/30',
    borderColor: 'border-blue-500',
    category: 'flight',
    description: {
      en: 'Claim up to €600 for delayed or cancelled flights',
      zh: '航班延誤或取消？最高可索賠 €600',
    },
    badge: { en: 'Hot', zh: '熱門' },
    buildUrl: (ctx) => {
      return buildLegacyTpUrl(getAffiliateIds().travelpayouts, 'c120', 3665, 'https://www.airhelp.com/', ctx.placement)
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },

  // ============================================================
  // ===== ACTIVITIES (Klook + KKday + Tiqets + WeGoTrip) =====
  // ============================================================
  {
    id: 'klook',
    name: 'Klook',
    emoji: '🎫',
    color: 'text-orange-600 dark:text-orange-400',
    bgColor: 'bg-orange-50 dark:bg-orange-950/30',
    borderColor: 'border-orange-500',
    category: 'activity',
    description: {
      en: 'Book tours, attractions & experiences worldwide',
      zh: '全球景點門票、一日遊、體驗活動預訂',
    },
    badge: { en: 'Asia #1', zh: '亞太第一' },
    buildUrl: (ctx) => {
      const query = sanitizeActivityQuery(ctx.destination, ctx.customActivityQuery)
      const langPath = ctx.lang === 'en' ? 'en-US' : 'zh-TW'
      const queryStr = query ? `?query=${encodeURIComponent(query)}` : ''
      const target = `https://www.klook.com/${langPath}/search/result/${queryStr}`
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 4110, target, {
        subId: ctx.placement,
        campaignId: 137,
      })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'kkday',
    name: 'KKday',
    emoji: '🎪',
    color: 'text-emerald-600 dark:text-emerald-400',
    bgColor: 'bg-emerald-50 dark:bg-emerald-950/30',
    borderColor: 'border-emerald-500',
    category: 'activity',
    description: {
      en: 'Local tours & unique experiences curated by locals',
      zh: '在地人精選行程與獨特旅遊體驗',
    },
    badge: { en: 'Local Tours', zh: '精選行程' },
    buildUrl: (ctx) => {
      const keyword = sanitizeActivityQuery(ctx.destination, ctx.customActivityQuery)
      const langPath = ctx.lang === 'en' ? 'en' : 'zh-tw'
      const queryStr = keyword ? `?keyword=${encodeURIComponent(keyword)}` : ''
      const target = `https://www.kkday.com/${langPath}/product/productlist${queryStr}`
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 9074, target, { subId: ctx.placement })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'tiqets',
    name: 'Tiqets',
    emoji: '🎭',
    color: 'text-blue-700 dark:text-blue-400',
    bgColor: 'bg-blue-50 dark:bg-blue-950/30',
    borderColor: 'border-blue-600',
    category: 'activity',
    description: {
      en: 'Skip-the-line tickets to museums & attractions',
      zh: '博物館與景點免排隊快速入場券',
    },
    buildUrl: (ctx) => {
      const query = sanitizeActivityQuery(ctx.destination, ctx.customActivityQuery)
      const base = 'https://www.tiqets.com/en/search'
      const target = query ? `${base}?q=${encodeURIComponent(query)}` : base
      return buildLegacyTpUrl(getAffiliateIds().travelpayouts, 'c89', 2074, target, ctx.placement)
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'wegotrip',
    name: 'WeGoTrip',
    emoji: '🎧',
    color: 'text-rose-600 dark:text-rose-400',
    bgColor: 'bg-rose-50 dark:bg-rose-950/30',
    borderColor: 'border-rose-500',
    category: 'activity',
    description: {
      en: 'Audio guides & self-guided tours with tickets included',
      zh: '含門票的語音導覽與自助深度行程',
    },
    buildUrl: (ctx) => {
      const query = sanitizeActivityQuery(ctx.destination, ctx.customActivityQuery)
      const base = 'https://wegotrip.com'
      const target = query ? `${base}/search/?q=${encodeURIComponent(query)}` : base
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 4487, target, { subId: ctx.placement })
    },
    // Disabled: wegotrip.com/search/?q= confirmed HTTP 404 across locales; registry preserved for contract
    enabled: false,
  },

  // ============================================================
  // ===== TRANSPORT (Kiwitaxi + Welcome Pickups + 12Go) =====
  // ============================================================
  {
    id: 'kiwitaxi',
    name: 'Kiwitaxi',
    emoji: '🚕',
    color: 'text-yellow-600 dark:text-yellow-400',
    bgColor: 'bg-yellow-50 dark:bg-yellow-950/30',
    borderColor: 'border-yellow-500',
    category: 'transport',
    description: {
      en: 'Pre-book airport & city transfers worldwide',
      zh: '全球機場接送與城市包車預約',
    },
    buildUrl: (ctx) => {
      const base = 'https://kiwitaxi.com/en/search'
      let target = base
      if (ctx.transferRoute?.origin && ctx.transferRoute?.destination) {
        target = `${base}?from=${encodeURIComponent(ctx.transferRoute.origin)}&to=${encodeURIComponent(ctx.transferRoute.destination)}`
      } else if (ctx.arrivalAirport) {
        target = `${base}?text=${encodeURIComponent(ctx.arrivalAirport)}`
      } else if (ctx.destination) {
        target = `${base}?text=${encodeURIComponent(ctx.destination)}`
      }
      return buildLegacyTpUrl(getAffiliateIds().travelpayouts, 'c1', 647, target, ctx.placement)
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'welcome-pickups',
    name: 'Welcome Pickups',
    emoji: '🤝',
    color: 'text-green-600 dark:text-green-400',
    bgColor: 'bg-green-50 dark:bg-green-950/30',
    borderColor: 'border-green-500',
    category: 'transport',
    description: {
      en: 'Local driver meets you at the airport with a sign',
      zh: '當地專車到機場舉牌迎接，安心接駁',
    },
    buildUrl: (ctx) => {
      const base = 'https://www.welcomepickups.com/'
      const citySlug = resolveWelcomePickupsSlug(ctx.destination)
      const target = citySlug ? `${base}${citySlug}/` : base
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 8919, target, { subId: ctx.placement })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: '12go',
    name: '12Go Asia',
    emoji: '🚆',
    color: 'text-amber-600 dark:text-amber-400',
    bgColor: 'bg-amber-50 dark:bg-amber-950/30',
    borderColor: 'border-amber-500',
    category: 'transport',
    description: {
      en: 'Trains, buses, ferries & transfers across Asia',
      zh: '亞洲火車、巴士、渡輪、接駁車票券',
    },
    buildUrl: (ctx) => {
      // Safety Net (Q2): Never route to tp.media p=1024 (404) or unsubscribed c44/1764 (HTTP 400).
      // Enforce ASCII slug guard so CJK destinations/parenthesized routes never 404.
      let target = 'https://12go.asia'
      const toAsciiSlug = (raw?: string): string => {
        if (!raw) return ''
        const slug = raw.trim().toLowerCase().replace(/\s+/g, '-')
        return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : ''
      }
      const originSlug = toAsciiSlug(ctx.transferRoute?.origin)
      const destSlug = toAsciiSlug(ctx.transferRoute?.destination)
      const singleDestSlug = toAsciiSlug(ctx.destination)
      if (originSlug && destSlug) {
        target = `${target}/en/travel/${encodeURIComponent(originSlug)}/${encodeURIComponent(destSlug)}`
      } else if (singleDestSlug) {
        target = `${target}/en/travel/${encodeURIComponent(singleDestSlug)}`
      }
      const marker = getAffiliateIds().travelpayouts
      if (marker) {
        const separator = target.includes('?') ? '&' : '?'
        return `${target}${separator}marker=${encodeURIComponent(marker)}`
      }
      return target
    },
    // Q2: Disabled by default via feature flag until 12Go program approval is confirmed
    get enabled() {
      const ids = getAffiliateIds()
      return ids.twelveGoEnabled && !!ids.travelpayouts
    },
  },

  // ============================================================
  // ===== eSIM =====
  // ============================================================
  {
    id: 'airalo',
    name: 'Airalo',
    emoji: '📶',
    color: 'text-violet-600 dark:text-violet-400',
    bgColor: 'bg-violet-50 dark:bg-violet-950/30',
    borderColor: 'border-violet-500',
    category: 'esim',
    description: {
      en: 'eSIM for 200+ countries — instant mobile data',
      zh: 'eSIM 網卡，覆蓋 200+ 國家，即買即用',
    },
    badge: { en: 'Must Have', zh: '旅行必備' },
    buildUrl: (ctx) => {
      const ids = getAffiliateIds()
      const base = 'https://www.airalo.com'
      // 25/25 live-verified /{country-slug}-esim paths (eliminates 18-country 404 & 7-country locale hijack)
      const slug = resolveAiraloSlug(ctx.countryCode)
      const target = slug ? `${base}/${slug}` : base

      if (ids.airalo) {
        return `${target}?ref=${encodeURIComponent(ids.airalo)}`
      }
      return buildTpMediaUrl(ids.travelpayouts, 8310, target, {
        subId: ctx.placement,
        campaignId: 541,
      })
    },
    get enabled() {
      const ids = getAffiliateIds()
      return !!ids.airalo || !!ids.travelpayouts
    },
  },
  {
    id: 'yesim',
    name: 'Yesim',
    emoji: '🌍',
    color: 'text-lime-600 dark:text-lime-400',
    bgColor: 'bg-lime-50 dark:bg-lime-950/30',
    borderColor: 'border-lime-500',
    category: 'esim',
    description: {
      en: 'Global eSIM with built-in VPN — 150+ countries',
      zh: '全球 eSIM 內建 VPN，覆蓋 150+ 國家',
    },
    badge: { en: 'Built-in VPN', zh: '內建 VPN' },
    buildUrl: (ctx) => {
      const slug = resolveYesimSlug(ctx.countryCode)
      const target = slug ? `https://yesim.app/country/${slug}/` : 'https://yesim.app/'
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 5998, target, { subId: ctx.placement })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'saily',
    name: 'Saily',
    emoji: '🛰️',
    color: 'text-indigo-600 dark:text-indigo-400',
    bgColor: 'bg-indigo-50 dark:bg-indigo-950/30',
    borderColor: 'border-indigo-500',
    category: 'esim',
    description: {
      en: 'eSIM by NordVPN — fast, private & secure data abroad',
      zh: 'NordVPN 推出的 eSIM — 出國上網又快又安全',
    },
    buildUrl: (ctx) => {
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 8979, 'https://saily.com/', { subId: ctx.placement })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },

  // ============================================================
  // ===== INSURANCE =====
  // ============================================================
  {
    id: 'ekta',
    name: 'EKTA',
    emoji: '🛡️',
    color: 'text-cyan-600 dark:text-cyan-400',
    bgColor: 'bg-cyan-50 dark:bg-cyan-950/30',
    borderColor: 'border-cyan-500',
    category: 'insurance',
    description: {
      en: 'Travel insurance with instant digital policy — worldwide coverage',
      zh: '即時數位保單的旅遊保險，全球理賠',
    },
    badge: { en: 'Global', zh: '全球理賠' },
    buildUrl: () => {
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 4552, 'https://www.visitorscoverage.com/')
    },
    // Disabled: EKTA p=4552 unsubscribed / under maintenance
    enabled: false,
  },

  // ============================================================
  // ===== UTILITY (Radical Storage + NordVPN) =====
  // ============================================================
  {
    id: 'radical-storage',
    name: 'Radical Storage',
    emoji: '🧳',
    color: 'text-pink-600 dark:text-pink-400',
    bgColor: 'bg-pink-50 dark:bg-pink-950/30',
    borderColor: 'border-pink-500',
    category: 'utility',
    description: {
      en: 'Luggage storage near stations & attractions — €5/day',
      zh: '車站或景點旁的行李寄放，每件每天 €5',
    },
    buildUrl: (ctx) => {
      const base = 'https://radicalstorage.com'
      const slug = resolveRadicalStorageSlug(ctx.destination)
      const target = slug ? `${base}/luggage-storage/${slug}` : base
      return buildTpMediaUrl(getAffiliateIds().travelpayouts, 5867, target, { subId: ctx.placement })
    },
    get enabled() { return !!getAffiliateIds().travelpayouts },
  },
  {
    id: 'nordvpn',
    name: 'NordVPN',
    emoji: '🔒',
    color: 'text-blue-800 dark:text-blue-300',
    bgColor: 'bg-blue-50 dark:bg-blue-950/30',
    borderColor: 'border-blue-700',
    category: 'utility',
    description: {
      en: 'Protect your data on public Wi-Fi while traveling',
      zh: '出國時保護你在公共 Wi-Fi 上的資料安全',
    },
    buildUrl: () => {
      const marker = getAffiliateIds().travelpayouts
      return marker ? `https://nordvpn.com/?marker=${encodeURIComponent(marker)}` : 'https://nordvpn.com/'
    },
    // Disabled: bare ?marker= has no server-side Travelpayouts attribution
    enabled: false,
  },
]

// --- Utility Functions ---

/** Get all platforms with a valid (non-empty) Affiliate ID */
export function getEnabledPlatforms(): AffiliatePlatform[] {
  return AFFILIATE_PLATFORMS.filter(p => p.enabled)
}

/** Get enabled platforms filtered by category */
export function getPlatformsByCategory(cat: AffiliateCategory): AffiliatePlatform[] {
  if (cat === 'all') return getEnabledPlatforms()
  return getEnabledPlatforms().filter(p => p.category === cat)
}

/** Get all unique categories that have at least one enabled platform */
export function getAvailableCategories(): AffiliateCategory[] {
  const cats = new Set(getEnabledPlatforms().map(p => p.category))
  return ['all', ...Array.from(cats)] as AffiliateCategory[]
}

/**
 * Build a placement-attributed contextual affiliate URL for a specific enabled platform.
 * Returns null if the platform is disabled or not found.
 */
export function buildContextualPlatformUrl(
  platformId: string,
  ctx: TripContext,
  placement: AffiliatePlacement
): string | null {
  const platform = AFFILIATE_PLATFORMS.find(p => p.id === platformId)
  if (!platform || !platform.enabled) return null
  const url = platform.buildUrl({ ...ctx, placement })
  return url ? url : null
}
