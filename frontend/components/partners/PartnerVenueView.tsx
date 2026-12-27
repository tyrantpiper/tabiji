"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePartnerLanguage } from "@/lib/partners/PartnerLanguageContext"
import { savePendingPartnerClaim } from "@/lib/partners/claim-handoff"
import { copyTextSafely } from "@/lib/partners/clipboard"
import {
  isPartnerClaimable,
  toSafeExternalHref,
  toSafePartnerImageUrl,
} from "@/lib/partners/registry"
import { trackPartnerEvent } from "@/lib/partners/telemetry"
import { formatTaipeiShortTime } from "@/lib/partners/time"
import {
  pickPartnerText,
  type PartnerConfig,
  type PartnerLanguage,
  type PartnerMenuItem,
  type PublicPartnerTripPayload,
  type RouteGeoJsonPayload,
} from "@/lib/partners/types"
import { partnerTranslations } from "@/lib/i18n/partner"
import {
  PartnerSpatialMap,
  type PartnerMapFocusTarget,
} from "./PartnerSpatialMap"
import { PartnerOfferSheet } from "./PartnerOfferSheet"
import { PartnerPrescriptionCard } from "./PartnerPrescriptionCard"
import { PartnerTaxiCard } from "./PartnerTaxiCard"
import { PartnerOrderCard } from "./PartnerOrderCard"
import { FumuLogo } from "./FumuLogo"
import {
  ArrowUpRight,
  Car,
  Check,
  ChevronRight,
  Instagram,
  Navigation,
  Share2,
} from "lucide-react"

function detectInAppBrowser(userAgent: string): boolean {
  return /Instagram|Threads|Barcelona|FBAN|FBAV|Line\//i.test(userAgent)
}

const LANGUAGE_OPTIONS: ReadonlyArray<{
  code: PartnerLanguage
  label: string
}> = [
  { code: "zh", label: "繁" },
  { code: "en", label: "EN" },
  { code: "ja", label: "日" },
  { code: "ko", label: "한" },
]

interface PartnerVenueViewProps {
  partner: PartnerConfig
  linkedTrip?: PublicPartnerTripPayload | null
  initialRouteGeoJson?: RouteGeoJsonPayload | null
}

export function PartnerVenueView({
  partner,
  linkedTrip,
  initialRouteGeoJson,
}: PartnerVenueViewProps) {
  const { language, isLanguageResolved, setLanguage } = usePartnerLanguage()
  const t = partnerTranslations[language]

  // FP-048: Keep SSR and render bodies pure; compute Asia/Taipei clock strictly inside useEffect
  const [taipeiTime, setTaipeiTime] = useState<string | null>(null)
  const [isIab, setIsIab] = useState(false)
  const [activeStepNumber, setActiveStepNumber] = useState<number | null>(null)
  const [activeAnchorId, setActiveAnchorId] = useState<string | null>(null)
  const [focusedTarget, setFocusedTarget] =
    useState<PartnerMapFocusTarget | null>(null)
  const [offerOpen, setOfferOpen] = useState(false)
  const [rxOpen, setRxOpen] = useState(false)
  const [taxiOpen, setTaxiOpen] = useState(false)
  const [activeOrderItem, setActiveOrderItem] =
    useState<PartnerMenuItem | null>(null)
  const [failedImageUrls, setFailedImageUrls] = useState<string[]>([])
  const [shareFeedback, setShareFeedback] = useState(false)
  const mapSectionRef = useRef<HTMLElement | null>(null)
  const shareTimerRef = useRef<number | null>(null)
  const focusSeqRef = useRef(0)
  const pageViewSentRef = useRef(false)

  // Bug #2 fix: wait until ?lang= / sessionStorage / navigator.languages finishes resolving
  useEffect(() => {
    if (!isLanguageResolved || pageViewSentRef.current) return
    pageViewSentRef.current = true
    trackPartnerEvent(partner.slug, "page_view", language)
  }, [isLanguageResolved, partner.slug, language])

  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.userAgent) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Client-only IAB detection
      setIsIab(detectInAppBrowser(navigator.userAgent))
    }

    const updateClock = () => {
      setTaipeiTime(formatTaipeiShortTime(new Date()))
    }
    updateClock()
    const timer = window.setInterval(updateClock, 60_000)
    return () => {
      window.clearInterval(timer)
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current)
        shareTimerRef.current = null
      }
    }
  }, [])

  const focusMapTo = useCallback((lat: number, lng: number, zoom?: number) => {
    focusSeqRef.current += 1
    setFocusedTarget({
      lat,
      lng,
      zoom,
      seq: focusSeqRef.current,
    })
  }, [])

  const focusMapAnchorWithVenue = useCallback(
    (anchorLat: number, anchorLng: number) => {
      focusSeqRef.current += 1
      const sw: [number, number] = [
        Math.min(anchorLng, partner.coordinates.lng),
        Math.min(anchorLat, partner.coordinates.lat),
      ]
      const ne: [number, number] = [
        Math.max(anchorLng, partner.coordinates.lng),
        Math.max(anchorLat, partner.coordinates.lat),
      ]
      setFocusedTarget({
        lat: anchorLat,
        lng: anchorLng,
        bounds: [sw, ne],
        seq: focusSeqRef.current,
      })
    },
    [partner.coordinates.lat, partner.coordinates.lng]
  )

  const scrollMapIntoViewIfNeeded = useCallback(() => {
    const el = mapSectionRef.current
    if (!el || typeof window === "undefined") return
    const rect = el.getBoundingClientRect()
    const viewportHeight = window.innerHeight || 844
    const isCoveredAbove = rect.top < 64
    const isBelowFold = rect.top > viewportHeight - 180
    if ((isCoveredAbove || isBelowFold) && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }, [])

  const handleSelectStep = useCallback(
    (stepNumber: number) => {
      setActiveStepNumber(stepNumber)
      setActiveAnchorId(null)
      const step = partner.alleySteps.find((s) => s.stepNumber === stepNumber)
      if (step) {
        focusMapTo(step.lat, step.lng, step.zoom ?? 17.8)
        scrollMapIntoViewIfNeeded()
        trackPartnerEvent(
          partner.slug,
          "alley_step",
          language,
          `step_${stepNumber}`
        )
      }
    },
    [
      focusMapTo,
      language,
      partner.alleySteps,
      partner.slug,
      scrollMapIntoViewIfNeeded,
    ]
  )

  const handleSelectAnchor = useCallback(
    (anchorId: string, lat: number, lng: number) => {
      setActiveAnchorId(anchorId)
      setActiveStepNumber(null)
      focusMapAnchorWithVenue(lat, lng)
      scrollMapIntoViewIfNeeded()
      trackPartnerEvent(partner.slug, "map_interact", language, anchorId)
    },
    [
      focusMapAnchorWithVenue,
      language,
      partner.slug,
      scrollMapIntoViewIfNeeded,
    ]
  )

  const handleClaimClick = useCallback(() => {
    savePendingPartnerClaim(partner.slug, language)
    trackPartnerEvent(partner.slug, "claim_click", language, "scheme_b_cta")
  }, [language, partner.slug])

  const handleOpenTaxi = useCallback(() => {
    trackPartnerEvent(partner.slug, "taxi_open", language, "hero_address")
    setTaxiOpen(true)
  }, [language, partner.slug])

  const handleOpenOrder = useCallback(
    (item: PartnerMenuItem) => {
      trackPartnerEvent(partner.slug, "order_open", language, item.id)
      setActiveOrderItem(item)
    },
    [language, partner.slug]
  )

  const handleImageError = useCallback((safeUrl: string) => {
    setFailedImageUrls((prev) =>
      prev.includes(safeUrl) ? prev : [...prev, safeUrl]
    )
  }, [])

  const handleShare = useCallback(async () => {
    trackPartnerEvent(partner.slug, "share_click", language, "dock_share")
    const shareUrl = `https://www.tabijiapp.com/pt/${partner.slug}${
      language === "zh" ? "" : `?lang=${language}`
    }`
    const title = pickPartnerText(language, {
      zh: partner.nameZh,
      en: partner.nameEn,
      ja: partner.nameJa,
      ko: partner.nameKo,
    })
    const tagline = pickPartnerText(language, {
      zh: partner.taglineZh,
      en: partner.taglineEn,
      ja: partner.taglineJa,
      ko: partner.taglineKo,
    })

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      const shared = await navigator
        .share({
          title,
          text: tagline,
          url: shareUrl,
        })
        .then(() => true)
        .catch(() => false)
      if (shared) return
    }

    const ok = await copyTextSafely(shareUrl)
    if (!ok) return
    setShareFeedback(true)
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current)
    }
    shareTimerRef.current = window.setTimeout(() => {
      shareTimerRef.current = null
      setShareFeedback(false)
    }, 2200)
  }, [
    language,
    partner.nameEn,
    partner.nameJa,
    partner.nameKo,
    partner.nameZh,
    partner.slug,
    partner.taglineEn,
    partner.taglineJa,
    partner.taglineKo,
    partner.taglineZh,
  ])

  const safeGoogleMapsHref = toSafeExternalHref(partner.googleMapsUrl)
  const safeIgHref = toSafeExternalHref(partner.instagramUrl)
  const safeHeroImageUrl = toSafePartnerImageUrl(partner.heroImageUrl, 1024)
  const showHeroImage = Boolean(
    safeHeroImageUrl && !failedImageUrls.includes(safeHeroImageUrl)
  )
  const claimable = isPartnerClaimable(partner)
  const claimHref =
    language === "zh"
      ? `/?claim_partner=${encodeURIComponent(partner.slug)}`
      : `/?claim_partner=${encodeURIComponent(partner.slug)}&lang=en&partner_lang=${language}`

  const venueName = pickPartnerText(language, {
    zh: partner.nameZh,
    en: partner.nameEn,
    ja: partner.nameJa,
    ko: partner.nameKo,
  })
  const venueSecondaryName =
    language === "zh" ? partner.nameEn : partner.nameZh
  const venueTagline = pickPartnerText(language, {
    zh: partner.taglineZh,
    en: partner.taglineEn,
    ja: partner.taglineJa,
    ko: partner.taglineKo,
  })
  const venueAddress = pickPartnerText(language, {
    zh: partner.addressZh,
    en: partner.addressEn,
    ja: partner.addressJa,
    ko: partner.addressKo,
  })
  const alleyNotice = pickPartnerText(language, {
    zh: partner.alleyNoticeZh,
    en: partner.alleyNoticeEn,
    ja: partner.alleyNoticeJa,
    ko: partner.alleyNoticeKo,
  })

  return (
    <div className="min-h-screen bg-[#F6F5EE] text-[#1C1B18] pb-28">
      {/* Lifecycle & IAB Micro Banners */}
      {partner.status === "draft_demo" && (
        <div className="bg-[#EFECE2] border-b border-[#1C1B18]/14 px-4 py-2 text-center text-xs font-medium text-[#1C1B18]">
          {t.pt_draft_banner}
        </div>
      )}
      {partner.status === "ended" && (
        <div className="bg-[#EFECE2] border-b border-[#1C1B18]/14 px-4 py-2 text-center text-xs font-medium text-[#625E56]">
          {t.pt_ended_banner}
        </div>
      )}
      {isIab && (
        <div className="bg-[#EFECE2] border-b border-[#1C1B18]/14 px-4 py-2 text-center text-[11px] text-[#625E56]">
          {t.pt_iab_banner}
        </div>
      )}

      {/* Solid Paper Sticky Header (opaque surface; works with overflow-x-clip layout) */}
      <header className="sticky top-0 z-30 bg-[#F6F5EE] border-b border-[#1C1B18]/14">
        <div className="max-w-2xl mx-auto px-5 py-2.5 flex items-center justify-between gap-3">
          {partner.slug === "fumu" ? (
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" })
                }
              }}
              className="flex items-center gap-2 shrink-0 cursor-pointer text-left"
              aria-label={venueName}
            >
              <FumuLogo className="h-8 w-8 shrink-0" decorative={true} />
              <span className="text-sm font-medium tracking-tight text-[#1C1B18]">
                {venueName}
              </span>
            </button>
          ) : (
            <Link
              href="/official"
              className="flex items-center gap-1.5 shrink-0"
              aria-label="Tabiji"
            >
              <div
                className="h-6 w-6 bg-[#0B3026] shrink-0"
                style={{
                  maskImage: "url(/images/tabiji-person-outline.png?v=3)",
                  WebkitMaskImage: "url(/images/tabiji-person-outline.png?v=3)",
                  maskSize: "contain",
                  WebkitMaskSize: "contain",
                  maskRepeat: "no-repeat",
                  WebkitMaskRepeat: "no-repeat",
                  maskPosition: "center",
                  WebkitMaskPosition: "center",
                }}
                aria-hidden="true"
              />
              <div
                className="h-6 w-20 bg-[#0B3026] shrink-0"
                style={{
                  maskImage: "url(/images/tabiji-cursive-logo.png)",
                  WebkitMaskImage: "url(/images/tabiji-cursive-logo.png)",
                  maskSize: "contain",
                  WebkitMaskSize: "contain",
                  maskRepeat: "no-repeat",
                  WebkitMaskRepeat: "no-repeat",
                  maskPosition: "left center",
                  WebkitMaskPosition: "left center",
                }}
                aria-hidden="true"
              />
            </Link>
          )}

          <div
            className="inline-flex items-center border border-[#1C1B18]/15 rounded-xs bg-[#EFECE2] p-0.5 shrink-0"
            role="group"
            aria-label="Language"
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = language === opt.code
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setLanguage(opt.code)}
                  aria-pressed={active}
                  className={`min-h-8 min-w-8 px-2 rounded-xs text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-[#0B3026] text-[#F6F5EE]"
                      : "text-[#625E56] hover:text-[#1C1B18]"
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-5 pt-8 space-y-10">
        {/* Layer 1: Washi Editorial Hero + 3-Row Hairline Info Table */}
        <section className="space-y-6">
          {showHeroImage && safeHeroImageUrl && (
            <div className="border border-[#1C1B18]/15 bg-[#EFECE2] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element -- Uses toSafePartnerImageUrl edge proxy */}
              <img
                src={safeHeroImageUrl}
                alt={venueName}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => handleImageError(safeHeroImageUrl)}
                className="w-full h-52 sm:h-64 object-cover block"
              />
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-[32px] sm:text-4xl font-medium tracking-tight text-[#1C1B18] leading-tight">
                {venueName}
              </h1>
              <span className="text-sm font-normal text-[#625E56]">
                {venueSecondaryName}
              </span>
            </div>

            <p className="text-sm text-[#625E56] leading-relaxed">
              {venueTagline}
            </p>
          </div>

          {/* 3-Row 1px Hairline Essential Fact Table */}
          <dl className="border-y border-[#1C1B18]/14 divide-y divide-[#1C1B18]/14 text-xs">
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-4 min-w-0">
                <dt className="w-11 shrink-0 text-[#625E56] font-normal">
                  {t.pt_info_address_label}
                </dt>
                <dd className="text-[#1C1B18] font-medium leading-relaxed">
                  {venueAddress}
                </dd>
              </div>
              <button
                type="button"
                onClick={handleOpenTaxi}
                className="shrink-0 min-h-9 px-2.5 py-1 rounded-xs border border-[#1C1B18]/25 bg-[#FAF8F2] hover:bg-[#EFECE2] text-[#1C1B18] text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Car className="w-3.5 h-3.5 text-[#0B3026] shrink-0" />
                <span>{t.pt_taxi_button}</span>
              </button>
            </div>

            <div className="py-3 flex items-baseline gap-4">
              <dt className="w-11 shrink-0 text-[#625E56] font-normal">
                {t.pt_info_hours_label}
              </dt>
              <dd className="text-[#1C1B18] flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {taipeiTime && (
                  <span className="font-mono tabular-nums text-[#0B3026] font-medium shrink-0">
                    {t.pt_taipei_time_prefix.replace("{time}", taipeiTime)}
                  </span>
                )}
                {safeIgHref ? (
                  <a
                    href={safeIgHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackPartnerEvent(
                        partner.slug,
                        "ig_click",
                        language,
                        "hours_ig"
                      )
                    }
                    className="text-[#625E56] hover:text-[#0B3026] underline underline-offset-4 decoration-[#1C1B18]/25"
                  >
                    {t.pt_hours_check_ig.replace(
                      "{handle}",
                      partner.instagramHandle
                    )}
                  </a>
                ) : (
                  <span className="text-[#625E56]">
                    {t.pt_hours_check_ig.replace(
                      "{handle}",
                      partner.instagramHandle
                    )}
                  </span>
                )}
              </dd>
            </div>

            <div className="py-3 flex items-baseline gap-4">
              <dt className="w-11 shrink-0 text-[#625E56] font-normal">
                {t.pt_info_space_label}
              </dt>
              <dd className="text-[#625E56] leading-relaxed">{alleyNotice}</dd>
            </div>
          </dl>
        </section>

        {/* Layer 2: Light Vector Map + 3-Step Lane 205 Hairline List */}
        <section ref={mapSectionRef} className="space-y-5 scroll-mt-20">
          <PartnerSpatialMap
            partner={partner}
            language={language}
            initialRouteGeoJson={initialRouteGeoJson}
            focusedTarget={focusedTarget}
            activeStepNumber={activeStepNumber}
            onSelectStep={handleSelectStep}
            onInteract={(target) =>
              trackPartnerEvent(partner.slug, "map_interact", language, target)
            }
          />

          <div className="space-y-2.5">
            <h2 className="text-xs font-medium text-[#625E56]">
              {t.pt_alley_section_title}
            </h2>

            <div className="border-y border-[#1C1B18]/14 divide-y divide-[#1C1B18]/14">
              {partner.alleySteps.map((step) => {
                const isSelected = activeStepNumber === step.stepNumber
                const stepTitle = pickPartnerText(language, {
                  zh: step.titleZh,
                  en: step.titleEn,
                  ja: step.titleJa,
                  ko: step.titleKo,
                })
                const safeStepImageUrl = toSafePartnerImageUrl(
                  step.imageUrl,
                  640
                )
                const showStepImage = Boolean(
                  safeStepImageUrl &&
                    !failedImageUrls.includes(safeStepImageUrl)
                )
                return (
                  <button
                    key={step.stepNumber}
                    type="button"
                    onClick={() => handleSelectStep(step.stepNumber)}
                    className={`w-full py-3.5 px-2 text-left block transition-colors cursor-pointer ${
                      isSelected ? "bg-[#EFECE2]/80" : "hover:bg-[#EFECE2]/45"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="flex items-baseline gap-3.5 min-w-0">
                        <span
                          className={`font-mono text-xs tabular-nums shrink-0 ${
                            isSelected
                              ? "text-[#0B3026] font-semibold"
                              : "text-[#625E56]"
                          }`}
                        >
                          {String(step.stepNumber).padStart(2, "0")}
                        </span>
                        <span className="text-sm font-medium text-[#1C1B18] leading-snug">
                          {stepTitle}
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#625E56] shrink-0" />
                    </span>
                    {showStepImage && safeStepImageUrl && (
                      <span className="mt-2.5 pl-7 block">
                        <span className="block aspect-[16/10] w-full overflow-hidden border border-[#1C1B18]/14 bg-[#EFECE2]">
                          {/* eslint-disable-next-line @next/next/no-img-element -- Uses toSafePartnerImageUrl edge proxy */}
                          <img
                            src={safeStepImageUrl}
                            alt={stepTitle}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() => handleImageError(safeStepImageUrl)}
                            className="w-full h-full object-cover block"
                          />
                        </span>
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Layer 3: Walking Distances (1px Hairline List; Click fits Anchor + Venue) */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-medium text-[#625E56]">
            {t.pt_transit_section_title}
          </h2>

          <div className="border-y border-[#1C1B18]/14 divide-y divide-[#1C1B18]/14">
            {partner.transitAnchors.map((anchor) => {
              const isSelected = activeAnchorId === anchor.id
              const anchorName = pickPartnerText(language, {
                zh: anchor.nameZh,
                en: anchor.nameEn,
                ja: anchor.nameJa,
                ko: anchor.nameKo,
              })
              return (
                <button
                  key={anchor.id}
                  type="button"
                  onClick={() =>
                    handleSelectAnchor(anchor.id, anchor.lat, anchor.lng)
                  }
                  className={`w-full py-3 px-2 text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected ? "bg-[#EFECE2]/80" : "hover:bg-[#EFECE2]/50"
                  }`}
                >
                  <span className="text-sm font-medium text-[#1C1B18]">
                    {anchorName}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[#625E56] shrink-0">
                    {t.pt_transit_walk_metric
                      .replace("{min}", String(anchor.walkMinutes))
                      .replace("{meters}", String(anchor.distanceMeters))}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Layer 4: Menu Hairline List (Tap any item -> Barista Point-to-Order Card) */}
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xs font-medium text-[#625E56]">
              {t.pt_menu_section_title}
            </h2>
            <span className="text-[11px] text-[#625E56]">
              {t.pt_menu_tap_hint}
            </span>
          </div>

          <div className="border-y border-[#1C1B18]/14 divide-y divide-[#1C1B18]/14">
            {partner.menuHighlights.map((item) => {
              const itemName = pickPartnerText(language, {
                zh: item.nameZh,
                en: item.nameEn,
                ja: item.nameJa,
                ko: item.nameKo,
              })
              const itemNote =
                item.noteZh && item.noteEn && item.noteJa && item.noteKo
                  ? pickPartnerText(language, {
                      zh: item.noteZh,
                      en: item.noteEn,
                      ja: item.noteJa,
                      ko: item.noteKo,
                    })
                  : ""
              const priceLabel = item.priceLabel?.trim() || ""
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenOrder(item)}
                  className="w-full py-3.5 px-2 text-left hover:bg-[#EFECE2]/50 transition-colors cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-medium text-[#1C1B18]">
                      {itemName}
                    </div>
                    {itemNote && (
                      <div className="text-xs text-[#625E56]">{itemNote}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {priceLabel && (
                      <span className="font-mono text-xs tabular-nums text-[#625E56] shrink-0">
                        {priceLabel}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-[#625E56] shrink-0" />
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* Layer 5: Unified Paper Actions (Save to Tabiji + Shop Pass & Lane 205 Card) */}
        <section className="space-y-3">
          {claimable ? (
            <div className="space-y-1.5">
              <a
                href={claimHref}
                onClick={handleClaimClick}
                className="w-full min-h-12 px-5 py-3.5 rounded-xs bg-[#0B3026] hover:bg-[#0B3026]/90 text-[#F6F5EE] text-sm font-medium flex items-center justify-between gap-2 transition-colors"
              >
                <span>{t.pt_claim_cta_button}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </a>
              <p className="text-xs text-[#625E56] px-0.5">
                {t.pt_claim_cta_sub}
              </p>
            </div>
          ) : (
            <div className="border border-[#1C1B18]/15 bg-[#EFECE2] px-4 py-3 text-xs text-[#625E56]">
              {t.pt_claim_ended_note}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                trackPartnerEvent(partner.slug, "offer_open", language, "card")
                setOfferOpen(true)
              }}
              className="min-h-11 px-4 py-2.5 rounded-xs border border-[#1C1B18]/25 bg-[#FAF8F2] hover:bg-[#EFECE2] text-[#1C1B18] text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span>{t.pt_offer_entry_title}</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#625E56] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                trackPartnerEvent(partner.slug, "rx_open", language, "card")
                setRxOpen(true)
              }}
              className="min-h-11 px-4 py-2.5 rounded-xs border border-[#1C1B18]/25 bg-[#FAF8F2] hover:bg-[#EFECE2] text-[#1C1B18] text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span>{t.pt_rx_entry_title}</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#625E56] shrink-0" />
            </button>
          </div>

          {linkedTrip && linkedTrip.days && linkedTrip.days.length > 0 && (
            <div className="pt-4 space-y-2">
              <div className="text-xs font-medium text-[#625E56]">
                {t.pt_linked_trip_title} · {linkedTrip.title}
              </div>
              <div className="border-y border-[#1C1B18]/14 divide-y divide-[#1C1B18]/14">
                {linkedTrip.days[0]?.activities?.slice(0, 5).map((act, idx) => (
                  <div
                    key={act.id ?? `linked-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-medium text-[#1C1B18]">
                      {act.place_name}
                    </span>
                    {act.time_slot && (
                      <span className="font-mono text-[11px] tabular-nums text-[#625E56] shrink-0">
                        {act.time_slot}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Minimal Footer */}
        <footer className="pt-5 pb-6 border-t border-[#1C1B18]/14 flex items-center justify-between gap-3 text-xs text-[#625E56]">
          <span>{t.pt_footer_powered}</span>
          <Link
            href="/official"
            className="text-[#0B3026] hover:underline underline-offset-4"
          >
            {t.pt_footer_learn_more}
          </Link>
        </footer>
      </main>

      {/* Solid Paper Fixed Bottom Action Bar */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-[#F6F5EE] border-t border-[#1C1B18]/14 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-2xl mx-auto px-5 py-2.5 flex items-center gap-2">
          {safeGoogleMapsHref && (
            <a
              href={safeGoogleMapsHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                trackPartnerEvent(partner.slug, "nav_click", language, "gmaps")
              }
              className="flex-1 min-h-11 px-4 py-2 rounded-xs bg-[#0B3026] hover:bg-[#0B3026]/90 text-[#F6F5EE] text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5 shrink-0" />
              <span>{t.pt_action_navigate}</span>
            </a>
          )}

          {safeIgHref && (
            <a
              href={safeIgHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                trackPartnerEvent(partner.slug, "ig_click", language, "ig")
              }
              className="min-h-11 px-3.5 py-2 rounded-xs border border-[#1C1B18]/20 bg-[#F6F5EE] hover:bg-[#EFECE2] text-[#1C1B18] text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Instagram className="w-3.5 h-3.5 shrink-0" />
              <span>{t.pt_action_instagram}</span>
            </a>
          )}

          <button
            type="button"
            onClick={handleShare}
            className="min-h-11 px-3.5 py-2 rounded-xs border border-[#1C1B18]/20 bg-[#F6F5EE] hover:bg-[#EFECE2] text-[#1C1B18] text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {shareFeedback ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#0B3026] shrink-0" />
                <span>{t.pt_share_copied}</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>{t.pt_action_share}</span>
              </>
            )}
          </button>
        </div>
      </div>

      <PartnerOfferSheet
        isOpen={offerOpen}
        onClose={() => setOfferOpen(false)}
        partner={partner}
        language={language}
      />

      <PartnerPrescriptionCard
        isOpen={rxOpen}
        onClose={() => setRxOpen(false)}
        partner={partner}
        language={language}
        onSaveCard={(moodId) =>
          trackPartnerEvent(partner.slug, "rx_save", language, moodId)
        }
      />

      <PartnerTaxiCard
        isOpen={taxiOpen}
        onClose={() => setTaxiOpen(false)}
        partner={partner}
        language={language}
      />

      <PartnerOrderCard
        key={activeOrderItem?.id ?? "closed"}
        item={activeOrderItem}
        onClose={() => setActiveOrderItem(null)}
        language={language}
      />
    </div>
  )
}
