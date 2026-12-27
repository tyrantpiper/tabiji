"use client"

import React, { useEffect, useState } from "react"
import {
  pickPartnerText,
  type PartnerConfig,
  type PartnerLanguage,
} from "@/lib/partners/types"
import { formatTaipeiCounterClock } from "@/lib/partners/time"
import { partnerTranslations } from "@/lib/i18n/partner"
import { X } from "lucide-react"

interface PartnerOfferSheetProps {
  isOpen: boolean
  onClose: () => void
  partner: PartnerConfig
  language: PartnerLanguage
}

export function PartnerOfferSheet({
  isOpen,
  onClose,
  partner,
  language,
}: PartnerOfferSheetProps) {
  // FP-048: Keep SSR and render bodies pure; initialize Asia/Taipei clock only inside useEffect
  const [liveClock, setLiveClock] = useState<string | null>(null)
  const t = partnerTranslations[language]

  useEffect(() => {
    if (!isOpen) {
      return
    }
    const tick = () => {
      setLiveClock(formatTaipeiCounterClock(new Date(), language))
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [isOpen, language])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const badge = pickPartnerText(language, {
    zh: partner.offer.badgeZh,
    en: partner.offer.badgeEn,
    ja: partner.offer.badgeJa,
    ko: partner.offer.badgeKo,
  })
  const headline = pickPartnerText(language, {
    zh: partner.offer.headlineZh,
    en: partner.offer.headlineEn,
    ja: partner.offer.headlineJa,
    ko: partner.offer.headlineKo,
  })
  const detail = pickPartnerText(language, {
    zh: partner.offer.detailZh,
    en: partner.offer.detailEn,
    ja: partner.offer.detailJa,
    ko: partner.offer.detailKo,
  })
  const offerHint = pickPartnerText(language, {
    zh: partner.offer.hintZh,
    en: partner.offer.hintEn,
    ja: partner.offer.hintJa,
    ko: partner.offer.hintKo,
  }).trim()
  const ruleLine =
    (language === "en"
      ? partner.offer.rulesEn[0]
      : language === "ja"
        ? partner.offer.rulesJa[0]
        : language === "ko"
          ? partner.offer.rulesKo[0]
          : partner.offer.rulesZh[0]) ?? ""

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={badge}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1C1B18]/55 p-4"
      onClick={onClose}
    >
      {/* TRAVELER'S Perforated Shop Pass — true transparent semicircular notches, zero shadow/blur */}
      <div
        className="relative w-full max-w-sm text-[#1C1B18]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top stub: brand mark + silent Asia/Taipei 1Hz clock */}
        <div className="px-5 py-4 rounded-t-xs bg-[#FAF8F2] border-t border-x border-[#1C1B18] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium tracking-[0.16em] uppercase text-[#0B3026]">
              {badge}
            </div>
            <div
              data-testid="offer-taipei-clock"
              className="mt-1 font-mono text-xs font-medium tracking-wide tabular-nums text-[#1C1B18]"
            >
              {liveClock ?? t.pt_offer_clock_sync}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-10 min-w-10 rounded-xs flex items-center justify-center text-[#1C1B18] hover:bg-[#EFECE2] transition-colors cursor-pointer shrink-0"
            aria-label={t.pt_offer_close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* True transparent semicircular ticket punch notches + dashed tear line */}
        <div
          data-testid="offer-perforation-seam"
          className="h-4 flex items-stretch"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 9 16"
            className="w-[9px] h-4 shrink-0 block"
            fill="none"
          >
            <path
              d="M 0.5 0 A 7.5 7.5 0 0 1 0.5 16 L 9 16 L 9 0 Z"
              fill="#FAF8F2"
            />
            <path
              d="M 0.5 0 A 7.5 7.5 0 0 1 0.5 16"
              stroke="#1C1B18"
              strokeWidth="1"
            />
          </svg>
          <div className="flex-1 bg-[#FAF8F2] flex items-center px-1.5 -mx-px">
            <div className="w-full border-t border-dashed border-[#1C1B18]/30" />
          </div>
          <svg
            viewBox="0 0 9 16"
            className="w-[9px] h-4 shrink-0 block"
            fill="none"
          >
            <path
              d="M 8.5 0 A 7.5 7.5 0 0 0 8.5 16 L 0 16 L 0 0 Z"
              fill="#FAF8F2"
            />
            <path
              d="M 8.5 0 A 7.5 7.5 0 0 0 8.5 16"
              stroke="#1C1B18"
              strokeWidth="1"
            />
          </svg>
        </div>

        {/* Main body + bottom stub */}
        <div className="rounded-b-xs bg-[#FAF8F2] border-b border-x border-[#1C1B18] overflow-hidden">
          <div className="px-6 py-7 space-y-4">
            {partner.offer.isPreviewNeutral && offerHint && (
              <span
                data-testid="offer-preview-hint"
                className="inline-block border border-[#0B3026] px-2 py-0.5 text-[11px] font-medium tracking-[0.04em] text-[#0B3026] rounded-none"
              >
                {offerHint}
              </span>
            )}

            <h3 className="text-lg font-medium leading-snug text-[#1C1B18]">
              {headline}
            </h3>

            <p className="text-xs leading-relaxed text-[#625E56]">{detail}</p>
          </div>

          <div className="px-5 py-4 border-t border-[#1C1B18]/14 bg-[#F6F5EE] space-y-3">
            {ruleLine && (
              <p className="text-[11px] leading-relaxed text-[#625E56]">
                {ruleLine}
              </p>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-11 py-2.5 rounded-xs border border-[#1C1B18] bg-[#FAF8F2] hover:bg-[#EFECE2] text-[#1C1B18] text-xs font-medium transition-colors cursor-pointer"
            >
              {t.pt_offer_close}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
