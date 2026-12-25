"use client"

import React, { useEffect, useState } from "react"
import {
  pickPartnerText,
  type PartnerLanguage,
  type PartnerMenuItem,
} from "@/lib/partners/types"
import { partnerTranslations } from "@/lib/i18n/partner"
import { X } from "lucide-react"

interface PartnerOrderCardProps {
  item: PartnerMenuItem | null
  onClose: () => void
  language: PartnerLanguage
}

export function PartnerOrderCard({
  item,
  onClose,
  language,
}: PartnerOrderCardProps) {
  const [temp, setTemp] = useState<"hot" | "iced">("iced")
  const [dining, setDining] = useState<"here" | "togo">("here")
  const t = partnerTranslations[language]

  useEffect(() => {
    if (!item) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [item, onClose])

  if (!item) return null

  const localizedItemName = pickPartnerText(language, {
    zh: item.nameZh,
    en: item.nameEn,
    ja: item.nameJa,
    ko: item.nameKo,
  })

  const tempZh = temp === "hot" ? "熱" : "冰"
  const diningZh = dining === "here" ? "內用" : "外帶"
  const baristaSummaryZh = item.supportsTemp
    ? `${tempZh} · ${diningZh}｜${item.orderLabelZh}`
    : `${diningZh}｜${item.orderLabelZh}`

  const tempLocalized = temp === "hot" ? t.pt_order_temp_hot : t.pt_order_temp_iced
  const diningLocalized =
    dining === "here" ? t.pt_order_dining_here : t.pt_order_dining_togo
  const visitorSummary = item.supportsTemp
    ? `${tempLocalized} · ${diningLocalized} — ${localizedItemName}`
    : `${diningLocalized} — ${localizedItemName}`

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.pt_order_title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1C1B18]/60 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xs bg-[#FAF8F2] text-[#1C1B18] border border-[#1C1B18] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#1C1B18]/14 flex items-center justify-between">
          <span className="text-xs font-medium tracking-wide text-[#0B3026]">
            {t.pt_order_title}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 min-w-10 rounded-xs flex items-center justify-center text-[#1C1B18] hover:bg-[#EFECE2] cursor-pointer"
            aria-label={t.pt_order_close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* High-contrast white card facing the barista */}
          <div className="bg-white border border-[#1C1B18] rounded-xs p-5 space-y-2.5">
            <div className="text-[11px] font-medium text-[#625E56]">
              {t.pt_order_for_barista}
            </div>
            <div
              data-testid="order-barista-summary"
              className="text-2xl sm:text-3xl font-semibold leading-snug text-[#1C1B18]"
            >
              {baristaSummaryZh}
            </div>
            {language !== "zh" && (
              <div className="text-xs text-[#625E56] pt-1 border-t border-[#1C1B18]/12">
                {visitorSummary}
              </div>
            )}
          </div>

          {/* 1-tap Temperature & Dining toggles — 2-tier layout prevents orphan character wrapping on 390px */}
          <div className="space-y-2.5">
            {item.supportsTemp && (
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Temperature">
                <button
                  type="button"
                  onClick={() => setTemp("hot")}
                  aria-pressed={temp === "hot"}
                  className={`min-h-12 px-3 py-2 rounded-xs border text-xs font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                    temp === "hot"
                      ? "bg-[#0B3026] text-[#F6F5EE] border-[#0B3026]"
                      : "bg-white text-[#1C1B18] border-[#1C1B18]/25 hover:bg-[#EFECE2]"
                  }`}
                >
                  <span>熱 · Hot</span>
                  {(language === "ja" || language === "ko") && (
                    <span className="text-[11px] opacity-80">
                      {t.pt_order_temp_hot}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTemp("iced")}
                  aria-pressed={temp === "iced"}
                  className={`min-h-12 px-3 py-2 rounded-xs border text-xs font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                    temp === "iced"
                      ? "bg-[#0B3026] text-[#F6F5EE] border-[#0B3026]"
                      : "bg-white text-[#1C1B18] border-[#1C1B18]/25 hover:bg-[#EFECE2]"
                  }`}
                >
                  <span>冰 · Iced</span>
                  {(language === "ja" || language === "ko") && (
                    <span className="text-[11px] opacity-80">
                      {t.pt_order_temp_iced}
                    </span>
                  )}
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Dining">
              <button
                type="button"
                onClick={() => setDining("here")}
                aria-pressed={dining === "here"}
                className={`min-h-12 px-3 py-2 rounded-xs border text-xs font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  dining === "here"
                    ? "bg-[#0B3026] text-[#F6F5EE] border-[#0B3026]"
                    : "bg-white text-[#1C1B18] border-[#1C1B18]/25 hover:bg-[#EFECE2]"
                }`}
              >
                <span>內用 · Here</span>
                {(language === "ja" || language === "ko") && (
                  <span className="text-[11px] opacity-80">
                    {t.pt_order_dining_here}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDining("togo")}
                aria-pressed={dining === "togo"}
                className={`min-h-12 px-3 py-2 rounded-xs border text-xs font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  dining === "togo"
                    ? "bg-[#0B3026] text-[#F6F5EE] border-[#0B3026]"
                    : "bg-white text-[#1C1B18] border-[#1C1B18]/25 hover:bg-[#EFECE2]"
                }`}
              >
                <span>外帶 · To Go</span>
                {(language === "ja" || language === "ko") && (
                  <span className="text-[11px] opacity-80">
                    {t.pt_order_dining_togo}
                  </span>
                )}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-11 py-2.5 rounded-xs border border-[#1C1B18] bg-white hover:bg-[#EFECE2] text-[#1C1B18] text-xs font-medium transition-colors cursor-pointer"
          >
            {t.pt_order_close}
          </button>
        </div>
      </div>
    </div>
  )
}
