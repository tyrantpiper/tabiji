"use client"

import Link from "next/link"
import { usePartnerLanguage } from "@/lib/partners/PartnerLanguageContext"
import { partnerTranslations } from "@/lib/i18n/partner"

export default function PartnerNotFound() {
  const { language } = usePartnerLanguage()
  const t = partnerTranslations[language]

  return (
    <div className="min-h-screen bg-[#F6F5EE] text-[#1C1B18] flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-xs bg-[#FAF8F2] border border-[#1C1B18]/20 p-8 space-y-5">
        <div className="text-[11px] font-mono tracking-[0.18em] uppercase text-[#625E56]">
          404 · TABIJI
        </div>
        <h1 className="text-xl font-medium text-[#1C1B18]">
          {t.pt_not_found_title}
        </h1>
        <p className="text-xs text-[#625E56] leading-relaxed">
          {t.pt_not_found_desc}
        </p>
        <div className="pt-2">
          <Link
            href="/official"
            className="inline-flex min-h-11 w-full items-center justify-center px-5 py-2.5 rounded-xs bg-[#0B3026] hover:bg-[#0B3026]/90 text-[#F6F5EE] text-xs font-medium transition-colors"
          >
            {t.pt_not_found_back}
          </Link>
        </div>
      </div>
    </div>
  )
}
