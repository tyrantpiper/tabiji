// 📍 frontend/lib/affiliate-utils.ts
// Trip Context Builder & Contextual Placement Intent Matchers
// Data sources:
//   - activeTrip (trip-context.tsx) → title, start_date, end_date, members
//   - activeTripData (useTripDetail hook) → flight_info, hotel_info, daily_locations, days, day_tickets

import type { TripContext } from './affiliate-config'
import {
  AIRPORT_TO_DESTINATION_NAME,
  COUNTRY_OR_REGION_KEYS,
  DESTINATION_COUNTRY_MAP,
  formatMatchedDestination,
  matchesDestinationKey,
  resolveDestinationFromCoords,
} from './affiliate-destinations'
import { resolveAirportFromDestination } from './airport-mapping'
import { resolveRecommendedActivities } from './activity-mapping'

const SORTED_COUNTRY_ENTRIES = Object.entries(DESTINATION_COUNTRY_MAP).sort((a, b) => {
  const aIsRegion = COUNTRY_OR_REGION_KEYS.has(a[0]) ? 1 : 0
  const bIsRegion = COUNTRY_OR_REGION_KEYS.has(b[0]) ? 1 : 0
  if (aIsRegion !== bIsRegion) return aIsRegion - bIsRegion
  return b[0].length - a[0].length
})
const SORTED_KNOWN_NAMES = SORTED_COUNTRY_ENTRIES.map(([k]) => k)

const STANDALONE_NOISE_TOKENS = new Set([
  '家族', '親子', '獨旅', '蜜月', '跨年', '賞櫻', '賞楓', '畢業', '自駕', '跟團',
  '情侶', '閨蜜', '姊妹', '春季', '夏季', '秋季', '冬季', '夢幻', '深度', '經典',
  '之行', '之旅', '自由行', '旅遊', '旅行', '行程', '攻略', '遊', '探索', '小旅行',
  'trip', 'travel', 'adventure', 'vacation', 'holiday', 'family', 'tour',
  'itinerary', 'guide', 'explorer', 'day', 'days', 'night', 'nights',
])

const CJK_PREFIX_NOISE_RE = /^(?:家族|親子|獨旅|蜜月|跨年|賞櫻|賞楓|畢業|自駕|跟團|情侶|閨蜜|姊妹|春季|夏季|秋季|冬季|夢幻|深度|經典)/
const CJK_SUFFIX_NOISE_RE = /(?:\d+\s*(?:日|天)(?:\d+\s*夜)?(?:遊|之旅|自由行|行程|旅行)?|(?:自由行|小旅行|夢幻之旅|深度之旅|經典之旅|之旅|之行|旅遊|旅行|行程|攻略))$/

const EXCLUDED_ACTIVITY_CATEGORIES = new Set(['food', 'hotel', 'shopping', 'header'])
const TICKETABLE_ACTIVITY_CATEGORIES = new Set(['sightseeing', 'activity', 'transport', 'attraction', 'ticket', 'tour'])

const CHECKLIST_ESIM_RE = /\b(?:e-?sim|sim\s*card|wifi|wi-fi|roaming|pocket\s*wifi)\b|網卡|上網卡|網路卡|漫遊|分享器/i
const CHECKLIST_TRANSIT_RE = /\b(?:jr\s*pass|suica|pasmo|icoca|arex|haruka|skyliner|nex|narita\s*express|airport\s*express|airport\s*transfer|shuttle|rail\s*pass|metro\s*pass|subway\s*pass|eurostar|trenitalia|shinkansen)\b|周遊券|周遊卡|機場快線|機場特快|機場接送|接駁車|交通卡|交通券|乘車券|新幹線|地鐵券|西瓜卡|鐵路通票/i
const TICKETABLE_SPOT_NAME_RE = /博物館|美術館|樂園|影城|水族館|展望台|晴空塔|東京鐵塔|鐵塔|纜車|遊船|動物園|植物園|門票|快速通關|體驗|和服|貢多拉|競技場|大教堂|城堡|宮殿|總督宮|museum|gallery|theme\s*park|tower|castle|palace|aquarium|observatory|disney|universal|usj|teamlab|shibuya\s*sky|skytree|colosseum|vatican|duomo|louvre|eiffel|gondola/i

/**
 * Resolve a destination string to an ISO 3166-1 alpha-2 country code.
 * Uses strict word-bounded matching for ASCII keys so "ukraine" never matches "uk" and "t" never matches "tokyo".
 */
export function extractCountryCode(destination?: string): string | undefined {
  if (!destination) return undefined
  const key = destination.toLowerCase().trim()
  if (key.length < 2) return undefined

  if (Object.prototype.hasOwnProperty.call(DESTINATION_COUNTRY_MAP, key)) {
    return DESTINATION_COUNTRY_MAP[key]
  }

  for (const [pattern, code] of SORTED_COUNTRY_ENTRIES) {
    if (/^[a-z\s]+$/.test(pattern)) {
      if (matchesDestinationKey(key, pattern, destination)) return code
    } else if (key.startsWith(pattern) || (key.length >= 2 && pattern.startsWith(key)) || key.includes(pattern)) {
      return code
    }
  }

  return undefined
}

/**
 * Strictly match a known city or country from the curated dictionary (zero heuristic guessing).
 * Matches cities before countries/regions so "義大利羅馬5日遊" -> "羅馬" and "Thailand Bangkok" -> "Bangkok".
 * Requires uppercase "US" inside sentences so English pronoun "us" never triggers United States.
 */
export function extractKnownDestination(text?: string): string | undefined {
  if (!text) return undefined
  const lower = text.toLowerCase()
  for (const knownName of SORTED_KNOWN_NAMES) {
    if (knownName.length >= 2 && matchesDestinationKey(lower, knownName.toLowerCase(), text)) {
      return formatMatchedDestination(knownName)
    }
  }
  return undefined
}

/**
 * Strip standalone noise tokens and affix noise ONLY when the remaining core has length >= 2,
 * preserving real place names such as "蜜月灣" and "遊樂園".
 */
function stripNoiseToken(rawToken: string): string {
  let token = rawToken.trim()
  if (!token) return ''

  // Remove standalone year/duration tokens (e.g. "2026", "2026年", "5日遊", "10天4夜", "3day")
  token = token
    .replace(/^20\d{2}年?$/i, '')
    .replace(/^\d{4}$/i, '')
    .replace(/^\d+\s*(?:日|天|夜|days?|nights?)(?:遊|之旅|自由行|行程)?$/gi, '')
    .trim()
  if (!token) return ''

  if (STANDALONE_NOISE_TOKENS.has(token.toLowerCase())) {
    return ''
  }

  // Strip CJK duration/suffix only when core >= 2 chars
  const suffixStripped = token.replace(CJK_SUFFIX_NOISE_RE, '').trim()
  if (suffixStripped.length >= 2) {
    token = suffixStripped
  }

  // Strip trailing single "遊" only if preceded by digit or length >= 3 AND not part of "遊樂園"
  if (/\d+日遊$|\d+天遊$/.test(token)) {
    const core = token.replace(/\d+[日天]遊$/, '').trim()
    if (core.length >= 2) token = core
  }

  // Strip CJK prefix noise (e.g. "家族河口湖" -> "河口湖") ONLY if remaining core >= 2 chars (protects "蜜月灣"!)
  const prefixMatch = token.match(CJK_PREFIX_NOISE_RE)
  if (prefixMatch) {
    const rest = token.slice(prefixMatch[0].length).trim()
    if (rest.length >= 2) {
      token = rest
    }
  }

  if (STANDALONE_NOISE_TOKENS.has(token.toLowerCase())) {
    return ''
  }
  return token
}

/**
 * Extract destination from trip title:
 *   1. Known city/country dictionary match (word-bounded ASCII, longest-first)
 *   2. Token-level noise stripping (preserves "蜜月灣", "遊樂園"; strips "家族", "5日遊", "2026")
 */
export function extractDestination(tripTitle?: string): string | undefined {
  if (!tripTitle) return undefined

  const known = extractKnownDestination(tripTitle)
  if (known) return known

  // Tokenize on whitespace & punctuation; also detach inline duration/year fragments
  const preCleaned = tripTitle
    .replace(/20\d{2}年?/g, ' ')
    .replace(/\b\d+\s*(?:days?|nights?)\b/gi, ' ')
    .replace(/\d+\s*(?:日|天)(?:\s*\d+\s*夜)?(?:遊)?/g, ' ')
    .replace(/[&＆、·・,，。!！?？()（）【】「」✨✈️🗺️]+/g, ' ')
    .trim()

  if (!preCleaned) return undefined

  const tokens = preCleaned.split(/\s+/).filter(Boolean)
  for (const raw of tokens) {
    const cleaned = stripNoiseToken(raw)
    if (cleaned) return cleaned
  }

  return undefined
}

function isNonEmptyString(val: unknown): boolean {
  return typeof val === 'string' && val.trim().length > 0
}

function isNonEmptyArray(val: unknown): boolean {
  return Array.isArray(val) && val.some((entry) => {
    if (typeof entry === 'string') return entry.trim().length > 0
    if (entry && typeof entry === 'object') {
      return Object.values(entry as Record<string, unknown>).some(isNonEmptyString)
    }
    return false
  })
}

function isDefaultPlaceholderFlight(leg: Record<string, unknown>): boolean {
  const dep = typeof leg.dep_airport === 'string' ? leg.dep_airport.trim().toUpperCase() : ''
  const arr = typeof leg.arr_airport === 'string' ? leg.arr_airport.trim().toUpperCase() : ''
  if (dep !== 'TPE' || arr !== 'NRT') return false

  const userFields = [
    leg.airline,
    leg.code,
    leg.dep_date,
    leg.arr_date,
    leg.dep_time,
    leg.arr_time,
    leg.pnr,
    leg.seat,
    leg.terminal,
  ]
  if (userFields.some(isNonEmptyString)) return false
  if (isNonEmptyArray(leg.pnrs) || isNonEmptyArray(leg.seats) || isNonEmptyArray(leg.terminals)) {
    return false
  }
  return true
}

/**
 * Extract flight context from flight_info structure.
 * Ignores the untouched DEFAULT_FLIGHTS placeholder (TPE -> NRT with all user fields empty)
 * while preserving user-configured or custom-airport legs (e.g. KHH -> KIX).
 */
export function extractFlightContext(flightInfo: unknown): {
  departureAirport?: string
  arrivalAirport?: string
} {
  if (!flightInfo || typeof flightInfo !== 'object') return {}

  const info = flightInfo as Record<string, unknown>
  const outbound = info.outbound

  if (!Array.isArray(outbound) || outbound.length === 0) return {}

  const firstLeg = outbound[0] as Record<string, unknown> | undefined
  if (!firstLeg || typeof firstLeg !== 'object') return {}

  if (isDefaultPlaceholderFlight(firstLeg)) {
    return {}
  }

  const dep = typeof firstLeg.dep_airport === 'string' ? firstLeg.dep_airport.trim().toUpperCase() : undefined
  const arr = typeof firstLeg.arr_airport === 'string' ? firstLeg.arr_airport.trim().toUpperCase() : undefined
  return {
    departureAirport: dep || undefined,
    arrivalAirport: arr || undefined,
  }
}

/**
 * Match pre-trip checklist text to high-intent contextual affiliate category.
 */
export function matchChecklistAffiliateIntent(text?: string): 'esim' | 'transit' | null {
  if (!text || !text.trim()) return null
  if (CHECKLIST_ESIM_RE.test(text)) return 'esim'
  if (CHECKLIST_TRANSIT_RE.test(text)) return 'transit'
  return null
}

/**
 * Determine whether an itinerary activity is suitable for contextual ticket CTA
 * (excludes headers, restaurants, hotels, shopping; includes sightseeing/activity/transport or ticketable landmarks).
 */
export function isTicketableActivity(activity?: {
  category?: string
  place?: string
  place_name?: string
  time?: string
  time_slot?: string
} | null): boolean {
  if (!activity) return false
  const name = (activity.place || activity.place_name || '').trim()
  if (!name) return false
  const timeVal = (activity.time || activity.time_slot || '').trim()
  const cat = (activity.category || '').trim().toLowerCase()
  if (cat === 'header' || timeVal === '00:00') return false
  if (cat && EXCLUDED_ACTIVITY_CATEGORIES.has(cat)) return false
  if (cat && TICKETABLE_ACTIVITY_CATEGORIES.has(cat)) return true
  return TICKETABLE_SPOT_NAME_RE.test(name)
}

function extractDestinationFromDailyLocations(
  dailyLocations: unknown
): string | undefined {
  if (!dailyLocations || typeof dailyLocations !== 'object') return undefined
  for (const loc of Object.values(dailyLocations as Record<string, unknown>)) {
    if (!loc || typeof loc !== 'object') continue
    const rec = loc as Record<string, unknown>
    for (const field of [rec.name, rec.city, rec.region, rec.country]) {
      if (typeof field === 'string' && field.trim()) {
        const known = extractKnownDestination(field)
        if (known) return known
      }
    }
  }
  return undefined
}

/**
 * Build a complete TripContext from existing app state using 4-layer destination inference:
 *   Layer 1: Known dictionary match from trip title
 *   Layer 2: daily_locations city/region match
 *   Layer 3: Effective (non-placeholder) outbound flight arrival airport
 *   Layer 4: Activity coordinates bounding-box inference
 *   Layer 5: Heuristic title cleanup fallback
 */
export function buildTripContext(
  activeTrip: {
    id?: string
    title?: string
    start_date?: string
    end_date?: string
    members?: unknown[]
  } | null | undefined,
  activeTripData: {
    flight_info?: unknown
    hotel_info?: unknown
    daily_locations?: Record<string | number, { name?: string; city?: string; region?: string; country?: string }>
    days?: Array<{
      activities?: Array<{
        place_name?: string
        place?: string
        category?: string
        time?: string
        time_slot?: string
        lat?: number | null
        lng?: number | null
      }>
    }>
    day_tickets?: Record<number, Array<{ name?: string }>>
  } | null | undefined,
  lang: 'zh' | 'en' = 'zh'
): TripContext {
  const flightCtx = extractFlightContext(activeTripData?.flight_info)

  // 4-Layer + heuristic destination resolution
  let destination = extractKnownDestination(activeTrip?.title)
  let inferredCountryCode = extractCountryCode(destination)

  if (!destination) {
    destination = extractDestinationFromDailyLocations(activeTripData?.daily_locations)
    inferredCountryCode = extractCountryCode(destination)
  }

  if (!destination && flightCtx.arrivalAirport) {
    const fromAirport = AIRPORT_TO_DESTINATION_NAME[flightCtx.arrivalAirport.toUpperCase()]
    if (fromAirport) {
      destination = lang === 'en' ? fromAirport.en : fromAirport.zh
      inferredCountryCode = fromAirport.countryCode
    }
  }

  if (!destination && Array.isArray(activeTripData?.days)) {
    for (const d of activeTripData.days) {
      if (!Array.isArray(d.activities)) continue
      for (const act of d.activities) {
        const coordMatch = resolveDestinationFromCoords(act.lat, act.lng, lang)
        if (coordMatch) {
          destination = coordMatch.destination
          inferredCountryCode = coordMatch.countryCode
          break
        }
      }
      if (destination) break
    }
  }

  if (!destination) {
    destination = extractDestination(activeTrip?.title)
    inferredCountryCode = extractCountryCode(destination)
  }

  const inferredArrival = flightCtx.arrivalAirport || resolveAirportFromDestination(destination)
  const inferredDeparture = flightCtx.departureAirport || (inferredArrival ? 'TPE' : undefined)

  // Activity sampling: exclude food/hotel/shopping/header while preserving legacy items without category
  const itinerarySpots: string[] = []
  if (activeTripData?.days && Array.isArray(activeTripData.days)) {
    for (const d of activeTripData.days) {
      if (Array.isArray(d.activities)) {
        for (const act of d.activities) {
          const cat = (act.category || '').trim().toLowerCase()
          const timeVal = (act.time || act.time_slot || '').trim()
          if (cat && EXCLUDED_ACTIVITY_CATEGORIES.has(cat)) continue
          if (timeVal === '00:00') continue
          const spotName = act.place || act.place_name
          if (spotName && typeof spotName === 'string' && spotName.trim()) {
            itinerarySpots.push(spotName.trim())
          }
        }
      }
    }
  }

  if (activeTripData?.day_tickets && typeof activeTripData.day_tickets === 'object') {
    for (const ticketList of Object.values(activeTripData.day_tickets)) {
      if (Array.isArray(ticketList)) {
        for (const t of ticketList) {
          if (t?.name && typeof t.name === 'string' && t.name.trim()) {
            itinerarySpots.push(t.name.trim())
          }
        }
      }
    }
  }

  const activities = resolveRecommendedActivities(destination, itinerarySpots, lang)
  const memberCount = Array.isArray(activeTrip?.members) ? activeTrip.members.length : 0

  return {
    tripId: activeTrip?.id,
    destination,
    tripTitle: activeTrip?.title,
    checkinDate: activeTrip?.start_date || undefined,
    checkoutDate: activeTrip?.end_date || undefined,
    travelers: memberCount > 0 ? memberCount : undefined,
    departureAirport: inferredDeparture,
    arrivalAirport: inferredArrival,
    countryCode: inferredCountryCode || extractCountryCode(destination),
    lang,
    itineraryActivities: activities,
  }
}
