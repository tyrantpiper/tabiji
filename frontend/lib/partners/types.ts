export type PartnerLanguage = "zh" | "en" | "ja" | "ko"

export type LocalizedText = Record<PartnerLanguage, string>

export function pickPartnerText(
  lang: PartnerLanguage,
  text: LocalizedText
): string {
  return text[lang] || text.en || text.zh
}

export type PartnerStatus = "active" | "draft_demo" | "ended"

export type PartnerKind = "venue" | "route"

export interface PartnerCoordinates {
  lat: number
  lng: number
}

export interface PartnerTransitAnchor {
  id: string
  nameZh: string
  nameEn: string
  nameJa: string
  nameKo: string
  distanceMeters: number
  walkMinutes: number
  lat: number
  lng: number
  badgeZh?: string
  badgeEn?: string
  badgeJa?: string
  badgeKo?: string
}

export interface PartnerAlleyStep {
  stepNumber: number
  titleZh: string
  titleEn: string
  titleJa: string
  titleKo: string
  descZh: string
  descEn: string
  descJa: string
  descKo: string
  imageUrl?: string
  lat: number
  lng: number
  zoom?: number
}

export interface PartnerMenuItem {
  id: string
  nameZh: string
  nameEn: string
  nameJa: string
  nameKo: string
  orderLabelZh: string
  supportsTemp: boolean
  noteZh?: string
  noteEn?: string
  noteJa?: string
  noteKo?: string
  priceLabel?: string
  tagZh?: string
  tagEn?: string
  tagJa?: string
  tagKo?: string
}

export interface PartnerBusinessHoursRule {
  verifiedSchedule: boolean
  openHour: number
  openMinute: number
  closeHour: number
  closeMinute: number
  /** 0 = Sunday .. 6 = Saturday */
  closedWeekdays: number[]
  displayHoursZh: string
  displayHoursEn: string
  displayHoursJa: string
  displayHoursKo: string
  noteZh: string
  noteEn: string
  noteJa: string
  noteKo: string
}

export interface PartnerOfferConfig {
  isPreviewNeutral: boolean
  badgeZh: string
  badgeEn: string
  badgeJa: string
  badgeKo: string
  headlineZh: string
  headlineEn: string
  headlineJa: string
  headlineKo: string
  detailZh: string
  detailEn: string
  detailJa: string
  detailKo: string
  hintZh: string
  hintEn: string
  hintJa: string
  hintKo: string
  rulesZh: string[]
  rulesEn: string[]
  rulesJa: string[]
  rulesKo: string[]
}

export interface PartnerPrescriptionMood {
  id: "focus" | "unwind" | "walk"
  labelZh: string
  labelEn: string
  labelJa: string
  labelKo: string
  rxCode: string
  recommendationZh: string
  recommendationEn: string
  recommendationJa: string
  recommendationKo: string
  noteZh: string
  noteEn: string
  noteJa: string
  noteKo: string
}

export interface PartnerPrescriptionConfig {
  titleZh: string
  titleEn: string
  titleJa: string
  titleKo: string
  subtitleZh: string
  subtitleEn: string
  subtitleJa: string
  subtitleKo: string
  sealTextZh: string
  watermarkUrl: string
  moods: PartnerPrescriptionMood[]
}

export interface PartnerConfig {
  slug: string
  kind: PartnerKind
  status: PartnerStatus
  indexable: boolean
  lastModified: string
  nameZh: string
  nameEn: string
  nameJa: string
  nameKo: string
  taglineZh: string
  taglineEn: string
  taglineJa: string
  taglineKo: string
  addressZh: string
  addressEn: string
  addressJa: string
  addressKo: string
  taxiLandmarkZh: string
  alleyNoticeZh: string
  alleyNoticeEn: string
  alleyNoticeJa: string
  alleyNoticeKo: string
  coordinates: PartnerCoordinates
  googleMapsUrl: string
  instagramHandle: string
  instagramUrl: string
  heroImageUrl?: string
  ogImageUrl?: string
  businessHours: PartnerBusinessHoursRule
  transitAnchors: PartnerTransitAnchor[]
  alleySteps: PartnerAlleyStep[]
  menuHighlights: PartnerMenuItem[]
  offer: PartnerOfferConfig
  prescription: PartnerPrescriptionConfig
  linkedTripPublicId?: string
  claimTitleZh: string
  claimTitleEn: string
  claimTitleJa: string
  claimTitleKo: string
  routeOrigin: {
    nameZh: string
    nameEn: string
    nameJa: string
    nameKo: string
    lat: number
    lng: number
  }
}

export interface PublicPartnerTripActivity {
  id?: string
  time_slot?: string
  place_name?: string
  category?: string
  notes?: string
  address?: string
  location_lat?: number
  location_lng?: number
  link_url?: string
  website_link?: string
}

export interface PublicPartnerTripDay {
  day: number
  date?: string
  activities: PublicPartnerTripActivity[]
}

export interface PublicPartnerTripPayload {
  title: string
  start_date?: string
  end_date?: string
  cover_image?: string | null
  days: PublicPartnerTripDay[]
}

export interface RouteGeoJsonPayload {
  source?: string
  distance?: string
  duration?: string
  route?: GeoJSON.Feature
}
