import type { PartnerConfig } from "./types"
import { getOptimizedImageUrl } from "@/lib/utils"

export const DEFAULT_PARTNER_OG_IMAGE =
  "https://www.tabijiapp.com/images/tabiji-art-mask.png"

const SLUG_REGEX = /^[a-z0-9-]{1,32}$/
const PUBLIC_ID_REGEX = /^pub_[a-z0-9]{8}$/
const STATIC_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/
const DEFAULT_PARTNER_LAST_MODIFIED = "2026-12-25"
const CONTROL_OR_BACKSLASH_REGEX = /[\u0000-\u001f\u007f-\u009f\\]/
const CLOUDINARY_UPLOAD_PATH_REGEX =
  /^\/([a-z0-9_-]{1,64})\/image\/upload\/(?:[a-zA-Z0-9_,.:-]+\/)?(v\d+\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp|avif))$/i

/**
 * Validate external href strictly for native <a target="_blank" rel="noopener noreferrer">.
 * Blocks javascript:, data:, vbscript:, protocol-relative //, control characters, backslashes, and userinfo.
 */
export function toSafeExternalHref(url?: string | null): string | null {
  if (!url || typeof url !== "string") return null
  const trimmed = url.trim()
  if (!trimmed || CONTROL_OR_BACKSLASH_REGEX.test(trimmed)) return null
  if (!/^https?:\/\/[^/\\]/i.test(trimmed)) return null

  const authority = trimmed.replace(/^https?:\/\//i, "").split(/[/?#]/)[0]
  if (!authority || authority.includes("@")) return null

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

/**
 * Build a direct Cloudinary JPEG OG image URL (1200x630) without touching cloudinary-proxy
 * (which rejects third-party social crawlers and returns AVIF/WebP).
 * Falls back safely to the static Tabiji PNG card if invalid or absent.
 */
export function buildDirectCloudinaryOgUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") {
    return DEFAULT_PARTNER_OG_IMAGE
  }
  const trimmed = rawUrl.trim()
  if (!trimmed || CONTROL_OR_BACKSLASH_REGEX.test(trimmed)) {
    return DEFAULT_PARTNER_OG_IMAGE
  }
  const authority = trimmed.replace(/^https?:\/\//i, "").split(/[/?#]/)[0]
  if (!authority || authority.includes("@")) {
    return DEFAULT_PARTNER_OG_IMAGE
  }

  try {
    const parsed = new URL(trimmed)
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname.toLowerCase() !== "res.cloudinary.com" ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      parsed.search ||
      parsed.hash ||
      parsed.pathname.includes("..")
    ) {
      return DEFAULT_PARTNER_OG_IMAGE
    }

    const match = parsed.pathname.match(CLOUDINARY_UPLOAD_PATH_REGEX)
    if (!match || !match[1] || !match[2]) {
      return DEFAULT_PARTNER_OG_IMAGE
    }

    const cloud = match[1]
    const cleanPath = match[2]
    if (cleanPath.toLowerCase().endsWith(".svg")) {
      return DEFAULT_PARTNER_OG_IMAGE
    }

    return `https://res.cloudinary.com/${cloud}/image/upload/w_1200,h_630,c_fill,g_auto,f_jpg,q_auto/${cleanPath}`
  } catch {
    return DEFAULT_PARTNER_OG_IMAGE
  }
}

function getSafeEnvLinkedPublicId(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_PARTNER_FUMU_PUBLIC_ID?.trim()
  if (!raw || !PUBLIC_ID_REGEX.test(raw)) return undefined
  return raw
}

/**
 * Validate partner image URLs strictly as HTTPS-only before passing through
 * getOptimizedImageUrl, preventing http: URLs from tripping CSP `img-src https:`.
 */
export function toSafePartnerImageUrl(
  raw?: string | null,
  width: 320 | 640 | 768 | 1024 | 1280 = 640
): string | null {
  const safeHref = toSafeExternalHref(raw)
  if (!safeHref || !safeHref.startsWith("https://")) {
    return null
  }
  const optimized = getOptimizedImageUrl(safeHref, width)
  if (!optimized || !optimized.startsWith("https://")) {
    return null
  }
  return optimized
}

function getSafeEnvCloudinaryAsset(raw?: string): string | undefined {
  const safe = toSafeExternalHref(raw)
  return safe && safe.startsWith("https://") ? safe : undefined
}

export const PARTNER_PAGES: Record<string, PartnerConfig> = {
  fumu: {
    slug: "fumu",
    kind: "venue",
    status: "active",
    indexable: true,
    lastModified: "2026-12-25",
    nameZh: "浮暮咖啡",
    nameEn: "Fumu Coffee",
    nameJa: "浮暮コーヒー",
    nameKo: "푸무 커피",
    taglineZh: "三民區 205 巷老宅深夜咖啡。手沖、拿鐵、安靜座位。",
    taglineEn: "Late-night pour-over and quiet seats in a Sanmin alleyway house.",
    taglineJa: "三民区の路地裏にある古民家・深夜コーヒー。ハンドドリップと静かな席。",
    taglineKo: "싼민구 골목 옛집의 심야 커피. 핸드드립과 조용한 좌석.",
    addressZh: "高雄市三民區復興一路 205 巷 18 號",
    addressEn: "No. 18, Ln. 205, Fuxing 1st Rd., Sanmin Dist., Kaohsiung",
    addressJa: "高雄市三民区復興一路205巷18号",
    addressKo: "가오슝시 싼민구 푸싱1로 205골목 18호",
    taxiLandmarkZh: "九如二路轉復興一路，205 巷內",
    alleyNoticeZh: "住宅靜巷老宅，夜間進出請放輕腳步與音量。",
    alleyNoticeEn: "Quiet residential lane — keep voices low outside.",
    alleyNoticeJa: "静かな住宅路地です。夜間は外でのお声をお控えください。",
    alleyNoticeKo: "조용한 주택 골목입니다. 밤에는 외부에서 소리를 낮춰주세요.",
    coordinates: {
      lat: 22.6378855,
      lng: 120.3081576,
    },
    googleMapsUrl:
      "https://www.google.com/maps/dir/?api=1&destination=22.6378855,120.3081576&travelmode=walking",
    instagramHandle: "@fumu_coffee",
    instagramUrl: "https://www.instagram.com/fumu_coffee/",
    heroImageUrl: getSafeEnvCloudinaryAsset(
      process.env.NEXT_PUBLIC_PARTNER_FUMU_HERO_URL
    ),
    ogImageUrl: getSafeEnvCloudinaryAsset(
      process.env.NEXT_PUBLIC_PARTNER_FUMU_OG_URL
    ),
    businessHours: {
      verifiedSchedule: false,
      openHour: 14,
      openMinute: 0,
      closeHour: 1,
      closeMinute: 30,
      closedWeekdays: [],
      displayHoursZh: "依 @fumu_coffee 當週公告",
      displayHoursEn: "Check @fumu_coffee for weekly hours",
      displayHoursJa: "今週の営業は @fumu_coffee を確認",
      displayHoursKo: "주간 영업시간은 @fumu_coffee 확인",
      noteZh: "出發前請確認 @fumu_coffee 限動公告。",
      noteEn: "Check @fumu_coffee stories before visiting.",
      noteJa: "ご来店前に @fumu_coffee のストーリーズをご確認ください。",
      noteKo: "방문 전 @fumu_coffee 스토리를 확인하세요.",
    },
    transitAnchors: [
      {
        id: "minzu-station",
        nameZh: "台鐵民族站",
        nameEn: "TRA Minzu Station",
        nameJa: "台鉄 民族駅",
        nameKo: "대만철도 민쭈역",
        distanceMeters: 787,
        walkMinutes: 10.5,
        lat: 22.6392,
        lng: 120.3149,
      },
      {
        id: "kaohsiung-r11",
        nameZh: "高雄車站 R11",
        nameEn: "Kaohsiung Station (R11)",
        nameJa: "高雄駅 (MRT R11)",
        nameKo: "가오슝역 (R11)",
        distanceMeters: 812,
        walkMinutes: 10.9,
        lat: 22.6396,
        lng: 120.3021,
      },
      {
        id: "rehe-street",
        nameZh: "熱河一街",
        nameEn: "Rehe 1st St.",
        nameJa: "熱河一街",
        nameKo: "러허 1가",
        distanceMeters: 788,
        walkMinutes: 11,
        lat: 22.6427,
        lng: 120.3052,
      },
      {
        id: "kmu-campus",
        nameZh: "高醫大校園",
        nameEn: "KMU Campus",
        nameJa: "高雄医学大学",
        nameKo: "가오슝의학대학",
        distanceMeters: 1094,
        walkMinutes: 15,
        lat: 22.6462,
        lng: 120.3106,
      },
    ],
    alleySteps: [
      {
        stepNumber: 1,
        titleZh: "復興一路過九如二路，左轉 205 巷",
        titleEn: "Past Jiuru 2nd on Fuxing 1st Rd., left into Ln. 205",
        titleJa: "復興一路を南下、九如二路を越え205巷へ左折",
        titleKo: "푸싱1로 남쪽, 주루2로 지나 205골목 좌회전",
        descZh: "過九如二路後留意左側巷口門牌。",
        descEn: "Look for the Lane 205 sign on the left.",
        descJa: "左手の205巷の表札が目印です。",
        descKo: "왼쪽 205골목 표지판을 확인하세요.",
        imageUrl: getSafeEnvCloudinaryAsset(
          process.env.NEXT_PUBLIC_PARTNER_FUMU_STEP1_URL
        ),
        lat: 22.6378,
        lng: 120.3078,
        zoom: 17.5,
      },
      {
        stepNumber: 2,
        titleZh: "沿靜巷直走 40 公尺",
        titleEn: "Walk 40 m into the lane",
        titleJa: "静かな路地を40mほど直進",
        titleKo: "조용한 골목으로 40m 직진",
        descZh: "住宅區靜巷，夜間請輕聲慢行。",
        descEn: "Quiet residential lane — walk softly at night.",
        descJa: "住宅街の路地のため、お静かに。",
        descKo: "주택 골목이므로 조용히 걸어주세요.",
        imageUrl: getSafeEnvCloudinaryAsset(
          process.env.NEXT_PUBLIC_PARTNER_FUMU_STEP2_URL
        ),
        lat: 22.63784,
        lng: 120.30798,
        zoom: 18,
      },
      {
        stepNumber: 3,
        titleZh: "木框老宅 18 號即抵達",
        titleEn: "Wooden doorway, No. 18",
        titleJa: "木枠の古民家・18号に到着",
        titleKo: "나무 문틀의 18호 도착",
        descZh: "看到門口木框即為浮暮咖啡。",
        descEn: "Wooden frame entrance on your right.",
        descJa: "木の扉が浮暮コーヒーの入口です。",
        descKo: "나무 문틀이 푸무 커피 입구입니다.",
        imageUrl: getSafeEnvCloudinaryAsset(
          process.env.NEXT_PUBLIC_PARTNER_FUMU_STEP3_URL
        ),
        lat: 22.6378855,
        lng: 120.3081576,
        zoom: 18.2,
      },
    ],
    menuHighlights: [
      {
        id: "pour-over",
        nameZh: "深夜單品手沖",
        nameEn: "Single-Origin Pour-Over",
        nameJa: "ハンドドリップ",
        nameKo: "싱글 오리진 핸드드립",
        orderLabelZh: "深夜單品手沖",
        supportsTemp: true,
        noteZh: "依當週豆單沖煮",
        noteEn: "Rotating beans",
        noteJa: "週替わりの豆で抽出",
        noteKo: "주간 원두로 추출",
      },
      {
        id: "milk-coffee",
        nameZh: "溫潤拿鐵",
        nameEn: "Café Latte",
        nameJa: "カフェラテ",
        nameKo: "카페 라떼",
        orderLabelZh: "溫潤拿鐵",
        supportsTemp: true,
        noteZh: "義式濃縮與鮮奶",
        noteEn: "Espresso with milk",
        noteJa: "エスプレッソとミルク",
        noteKo: "에스프레소와 우유",
      },
      {
        id: "dessert",
        nameZh: "手作深夜甜點",
        nameEn: "House Dessert",
        nameJa: "自家製デザート",
        nameKo: "수제 디저트",
        orderLabelZh: "手作深夜甜點",
        supportsTemp: false,
        noteZh: "每日現場限量",
        noteEn: "Daily limited",
        noteJa: "日替わり・数量限定",
        noteKo: "매일 한정 수량",
      },
    ],
    offer: {
      isPreviewNeutral: true,
      badgeZh: "TABIJI × FUMU",
      badgeEn: "TABIJI × FUMU",
      badgeJa: "TABIJI × FUMU",
      badgeKo: "TABIJI × FUMU",
      headlineZh: "Tabiji × 浮暮聯名禮遇即將登場",
      headlineEn: "Tabiji × Fumu perks coming soon",
      headlineJa: "Tabiji × 浮暮の特典は近日公開",
      headlineKo: "Tabiji × 푸무 제휴 혜택 곧 공개",
      detailZh: "出示本紙票予吧台人員。正式內容與時段以 @fumu_coffee 公告為準。",
      detailEn: "Show this pass at the bar. Final details follow @fumu_coffee.",
      detailJa: "カウンターでご提示ください。詳細は @fumu_coffee にてご案内します。",
      detailKo: "카운터에서 이 패스를 보여주세요. 세부 내용은 @fumu_coffee 공지 기준입니다.",
      hintZh: "籌備預覽 · 非預付禮券",
      hintEn: "Preview · Non-voucher guide",
      hintJa: "プレビュー・無料ガイド",
      hintKo: "미리보기 · 무료 가이드",
      rulesZh: ["免費空間導覽，實際供應依現場與 IG 公告為準。"],
      rulesEn: ["Free spatial guide. Menu and hours follow @fumu_coffee."],
      rulesJa: ["無料の案内ページです。提供内容は店頭と IG に準じます。"],
      rulesKo: ["무료 공간 가이드입니다. 메뉴와 영업은 현장 및 IG 공지 기준입니다."],
    },
    prescription: {
      titleZh: "205 巷紀念卡",
      titleEn: "Lane 205 Keepsake",
      titleJa: "205巷 記念カード",
      titleKo: "205골목 기념 카드",
      subtitleZh: "浮暮咖啡 · 高雄三民區",
      subtitleEn: "Fumu Coffee · Sanmin, Kaohsiung",
      subtitleJa: "浮暮コーヒー · 高雄・三民区",
      subtitleKo: "푸무 커피 · 가오슝 싼민구",
      sealTextZh: "浮暮",
      watermarkUrl: "tabijiapp.com/pt/fumu",
      moods: [
        {
          id: "focus",
          labelZh: "專注",
          labelEn: "Focus",
          labelJa: "集中",
          labelKo: "집중",
          rxCode: "NO. 01 · FOCUS",
          recommendationZh: "熱單品手沖 · 淺中焙",
          recommendationEn: "Hot Single-Origin Pour-Over",
          recommendationJa: "ホット・ハンドドリップ",
          recommendationKo: "핫 싱글 오리진 핸드드립",
          noteZh: "安靜寫完今晚這一頁。",
          noteEn: "One quiet page at a time.",
          noteJa: "今夜の一ページを静かに。",
          noteKo: "오늘 밤 한 페이지를 조용히.",
        },
        {
          id: "unwind",
          labelZh: "放空",
          labelEn: "Unwind",
          labelJa: "ひと息",
          labelKo: "휴식",
          rxCode: "NO. 02 · UNWIND",
          recommendationZh: "溫潤拿鐵 · 手作甜點",
          recommendationEn: "Café Latte & House Dessert",
          recommendationJa: "カフェラテと自家製デザート",
          recommendationKo: "카페 라떼와 수제 디저트",
          noteZh: "把白天的聲音留在 205 巷口外。",
          noteEn: "Leave the daytime noise at the lane entrance.",
          noteJa: "昼のにぎわいは路地の外に置いて。",
          noteKo: "낮의 소음은 골목 밖에 두고.",
        },
        {
          id: "walk",
          labelZh: "散步",
          labelEn: "Walk",
          labelJa: "夜散歩",
          labelKo: "밤산책",
          rxCode: "NO. 03 · WALK",
          recommendationZh: "冰手沖 · 205 巷夜步",
          recommendationEn: "Iced Pour-Over · Lane 205 Walk",
          recommendationJa: "アイスドリップ・205巷の夜散歩",
          recommendationKo: "아이스 드립 · 205골목 밤산책",
          noteZh: "復興一路轉進來四十公尺，燈還亮著。",
          noteEn: "Forty meters off Fuxing Road, the light is still on.",
          noteJa: "復興一路から40メートル、明かりが灯る。",
          noteKo: "푸싱로에서 40미터, 불빛이 켜져 있다.",
        },
      ],
    },
    linkedTripPublicId: getSafeEnvLinkedPublicId(),
    claimTitleZh: "浮暮咖啡・高醫深夜散步地圖",
    claimTitleEn: "Fumu Coffee · Kaohsiung Night Walk",
    claimTitleJa: "浮暮コーヒー・高雄深夜散歩マップ",
    claimTitleKo: "푸무 커피 · 가오슝 심야 산책 지도",
    routeOrigin: {
      nameZh: "高雄車站 R11",
      nameEn: "Kaohsiung Station (R11)",
      nameJa: "高雄駅 (R11)",
      nameKo: "가오슝역 (R11)",
      lat: 22.6396,
      lng: 120.3021,
    },
  },
}

export function getPartnerBySlug(slug: string): PartnerConfig | null {
  if (typeof slug !== "string") return null
  const normalized = slug.trim()
  if (!SLUG_REGEX.test(normalized)) return null
  if (!Object.prototype.hasOwnProperty.call(PARTNER_PAGES, normalized)) {
    return null
  }
  return PARTNER_PAGES[normalized]
}

function isValidStaticYmd(value: unknown): value is string {
  if (typeof value !== "string" || !STATIC_YMD_REGEX.test(value)) {
    return false
  }
  const [yearStr, monthStr, dayStr] = value.split("-")
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1) {
    return false
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const daysInMonth = [
    31,
    isLeap ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ]
  return day <= daysInMonth[month - 1]
}

export function isPartnerIndexable(
  partner: PartnerConfig | null | undefined
): boolean {
  return Boolean(
    partner &&
      partner.status === "active" &&
      partner.indexable === true
  )
}

export function getIndexablePartners(
  registry: Record<string, PartnerConfig> = PARTNER_PAGES
): PartnerConfig[] {
  const results: PartnerConfig[] = []
  for (const key of Object.keys(registry)) {
    if (!Object.prototype.hasOwnProperty.call(registry, key)) continue
    if (key in Object.prototype) continue
    const partner = registry[key]
    if (!partner || typeof partner !== "object") continue
    if (partner.slug !== key || !SLUG_REGEX.test(partner.slug)) continue
    if (!isPartnerIndexable(partner)) continue
    const safeLastModified = isValidStaticYmd(partner.lastModified)
      ? partner.lastModified
      : DEFAULT_PARTNER_LAST_MODIFIED
    results.push(
      safeLastModified === partner.lastModified
        ? partner
        : { ...partner, lastModified: safeLastModified }
    )
  }
  return results
}

export function isPartnerClaimable(
  partner: PartnerConfig | null | undefined
): boolean {
  return Boolean(partner && partner.status !== "ended")
}

export function getAllPartnerSlugs(): string[] {
  return Object.keys(PARTNER_PAGES)
}
