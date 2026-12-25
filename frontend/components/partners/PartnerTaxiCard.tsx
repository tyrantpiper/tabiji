"use client"

import React, { useEffect, useRef, useState } from "react"
import type { PartnerConfig, PartnerLanguage } from "@/lib/partners/types"
import { copyTextSafely } from "@/lib/partners/clipboard"
import { partnerTranslations } from "@/lib/i18n/partner"
import { Check, Copy, X } from "lucide-react"

interface PartnerTaxiCardProps {
  isOpen: boolean
  onClose: () => void
  partner: PartnerConfig
  language: PartnerLanguage
}

export function PartnerTaxiCard({
  isOpen,
  onClose,
  partner,
  language,
}: PartnerTaxiCardProps) {
  const [copied, setCopied] = useState(false)
  const copiedTimerRef = useRef<number | null>(null)
  const t = partnerTranslations[language]

  useEffect(() => {
    if (!isOpen) {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
        copiedTimerRef.current = null
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset copy feedback when dialog closes
      setCopied(false)
      return
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
        copiedTimerRef.current = null
      }
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleCopyAddress = async () => {
    const ok = await copyTextSafely(partner.addressZh)
    if (!ok) return
    setCopied(true)
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current)
    }
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null
      setCopied(false)
    }, 2000)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.pt_taxi_title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1C1B18]/65 p-3 sm:p-5"
      onClick={onClose}
    >
      {/* Pure white high-contrast driver card */}
      <div
        className="w-full max-w-md rounded-xs bg-white text-[#1C1B18] border border-[#1C1B18] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#1C1B18]/14 flex items-center justify-between">
          <span className="text-xs font-medium tracking-wide text-[#625E56]">
            {t.pt_taxi_title}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 min-w-10 rounded-xs flex items-center justify-center text-[#1C1B18] hover:bg-[#EFECE2] cursor-pointer"
            aria-label={t.pt_taxi_close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-8 space-y-5">
          <div className="text-xs font-medium text-[#0B3026]">
            請帶我到這個地址 · Taxi
          </div>

          <div
            data-testid="taxi-address-zh"
            className="text-3xl sm:text-4xl font-semibold leading-snug tracking-tight text-[#1C1B18]"
          >
            {partner.addressZh}
          </div>

          <div className="pt-3 border-t border-[#1C1B18]/14 space-y-1.5">
            <div className="text-base font-medium text-[#0B3026]">
              {partner.nameZh} · {partner.taxiLandmarkZh}
            </div>
            <div className="text-xs text-[#625E56]">{partner.addressEn}</div>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-[#1C1B18]/14 bg-[#F6F5EE] flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyAddress}
            className="flex-1 min-h-11 px-4 py-2.5 rounded-xs bg-[#0B3026] hover:bg-[#0B3026]/90 text-[#F6F5EE] text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 shrink-0" />
                <span>{t.pt_taxi_copied}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{t.pt_taxi_copy}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-2.5 rounded-xs border border-[#1C1B18]/25 bg-white hover:bg-[#EFECE2] text-[#1C1B18] text-xs font-medium cursor-pointer"
          >
            {t.pt_taxi_close}
          </button>
        </div>
      </div>
    </div>
  )
}
