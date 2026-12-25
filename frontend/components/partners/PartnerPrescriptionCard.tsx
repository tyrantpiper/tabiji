"use client"

import React, { useEffect, useState } from "react"
import {
  pickPartnerText,
  type PartnerConfig,
  type PartnerLanguage,
  type PartnerPrescriptionMood,
} from "@/lib/partners/types"
import { formatTaipeiCardDate } from "@/lib/partners/time"
import { partnerTranslations } from "@/lib/i18n/partner"
import { FumuLogo, drawFumuLogoOnCanvas } from "./FumuLogo"
import { Download, Image as ImageIcon, X } from "lucide-react"

interface PartnerPrescriptionCardProps {
  isOpen: boolean
  onClose: () => void
  partner: PartnerConfig
  language: PartnerLanguage
  onSaveCard?: (moodId: string) => void
}

function getMoodLabel(
  mood: PartnerPrescriptionMood,
  language: PartnerLanguage
): string {
  return pickPartnerText(language, {
    zh: mood.labelZh,
    en: mood.labelEn,
    ja: mood.labelJa,
    ko: mood.labelKo,
  })
}

function getMoodRecommendation(
  mood: PartnerPrescriptionMood,
  language: PartnerLanguage
): string {
  return pickPartnerText(language, {
    zh: mood.recommendationZh,
    en: mood.recommendationEn,
    ja: mood.recommendationJa,
    ko: mood.recommendationKo,
  })
}

function getMoodNote(
  mood: PartnerPrescriptionMood,
  language: PartnerLanguage
): string {
  return pickPartnerText(language, {
    zh: mood.noteZh,
    en: mood.noteEn,
    ja: mood.noteJa,
    ko: mood.noteKo,
  })
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/.test(
    text
  )
  if (!hasCjk && text.includes(" ")) {
    const words = text.split(/\s+/)
    const lines: string[] = []
    let current = ""
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
        lines.push(current)
        current = word
      } else {
        current = candidate
      }
    }
    if (current) lines.push(current)
    return lines
  }

  const lines: string[] = []
  let current = ""
  for (const char of text) {
    const candidate = current + char
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current)
      current = char
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines
}

const CANVAS_SANS_FONT =
  '-apple-system, BlinkMacSystemFont, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'
const CANVAS_MONO_FONT =
  '"SF Mono", Menlo, Consolas, "Liberation Mono", monospace'

/**
 * On-demand flat-paper 2D Canvas renderer (< 180 KB PNG).
 * Uses solid #F4EFE4 paper + crisp #0B3026 geometric Lane 205 line art + single #B4532A dot/seal.
 * Defensively guards optional Canvas methods for headless/jsdom compatibility.
 */
function renderFlatPaperCardPng(
  partner: PartnerConfig,
  mood: PartnerPrescriptionMood,
  language: PartnerLanguage,
  dateLabel: string
): string | null {
  if (typeof document === "undefined") return null
  const canvas = document.createElement("canvas")
  const width = 720
  const height = 960
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext("2d")
  if (!ctx) return null

  // Flat washi paper fill (zero gradients -> compresses cleanly under 180 KB)
  ctx.fillStyle = "#F4EFE4"
  ctx.fillRect(0, 0, width, height)

  // Outer 1px forest green apothecary/bean-card frame + fine inset frame
  ctx.strokeStyle = "#0B3026"
  ctx.lineWidth = 2
  ctx.strokeRect(36, 36, width - 72, height - 72)

  ctx.strokeStyle = "rgba(11, 48, 38, 0.28)"
  ctx.lineWidth = 1
  ctx.strokeRect(46, 46, width - 92, height - 92)

  // Header row (pixel-aligned left + right margins at 72px / width - 72px)
  ctx.textAlign = "left"
  ctx.fillStyle = "#0B3026"
  ctx.font = `500 18px ${CANVAS_SANS_FONT}`
  ctx.fillText("TABIJI × FUMU", 72, 92)

  ctx.fillStyle = "#625E56"
  ctx.font = `500 16px ${CANVAS_MONO_FONT}`
  ctx.fillText(mood.rxCode, 72, 122)

  ctx.textAlign = "right"
  ctx.fillText(dateLabel, width - 72, 92)
  ctx.textAlign = "left"

  // Top hairline divider
  ctx.strokeStyle = "rgba(28, 27, 24, 0.16)"
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(72, 146)
  ctx.lineTo(width - 72, 146)
  ctx.stroke()

  // Middle geometric Lane 205 architectural street grid
  const gx = 72
  const gy = 176
  const gw = width - 144
  const gh = 270

  ctx.fillStyle = "#EFECE2"
  ctx.fillRect(gx, gy, gw, gh)
  ctx.strokeStyle = "rgba(11, 48, 38, 0.22)"
  ctx.strokeRect(gx, gy, gw, gh)

  // Architectural block fills
  ctx.fillStyle = "rgba(11, 48, 38, 0.06)"
  ctx.fillRect(gx + 148, gy + 74, 130, 58)
  ctx.fillRect(gx + 298, gy + 74, 170, 58)
  ctx.fillRect(gx + 148, gy + 178, 175, 62)
  ctx.fillRect(gx + 344, gy + 178, 140, 62)

  // Main street lines: Jiuru 2nd Rd (horizontal) & Fuxing 1st Rd (vertical)
  ctx.strokeStyle = "#0B3026"
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(gx + 20, gy + 44)
  ctx.lineTo(gx + gw - 20, gy + 44)
  ctx.moveTo(gx + 20, gy + 58)
  ctx.lineTo(gx + gw - 20, gy + 58)
  ctx.moveTo(gx + 114, gy + 16)
  ctx.lineTo(gx + 114, gy + gh - 16)
  ctx.moveTo(gx + 130, gy + 16)
  ctx.lineTo(gx + 130, gy + gh - 16)
  ctx.stroke()

  // Lane 205 alley centerline (dashed)
  ctx.strokeStyle = "#0B3026"
  ctx.lineWidth = 2
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash([6, 5])
  }
  ctx.beginPath()
  ctx.moveTo(gx + 122, gy + 52)
  ctx.lineTo(gx + 122, gy + 156)
  ctx.lineTo(gx + 430, gy + 156)
  ctx.stroke()
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash([])
  }

  // Terracotta venue dot (#B4532A) at No. 18
  if (typeof ctx.arc === "function") {
    ctx.fillStyle = "#B4532A"
    ctx.beginPath()
    ctx.arc(gx + 430, gy + 156, 8, 0, Math.PI * 2)
    if (typeof ctx.fill === "function") {
      ctx.fill()
    }
  } else {
    ctx.fillStyle = "#B4532A"
    ctx.fillRect(gx + 423, gy + 149, 14, 14)
  }

  // Minimal map labels
  ctx.fillStyle = "#625E56"
  ctx.font = `500 13px ${CANVAS_SANS_FONT}`
  ctx.fillText("九如二路  JIURU 2ND RD.", gx + 150, gy + 34)
  ctx.fillText("復興一路", gx + 34, gy + 146)
  ctx.fillText("205 巷  40 m", gx + 164, gy + 146)
  ctx.fillStyle = "#1C1B18"
  ctx.font = `600 14px ${CANVAS_SANS_FONT}`
  ctx.fillText("No. 18 · FUMU", gx + 448, gy + 161)

  // Printed 3-line prescription / bean-card text block
  const venueName = pickPartnerText(language, {
    zh: partner.nameZh,
    en: partner.nameEn,
    ja: partner.nameJa,
    ko: partner.nameKo,
  })
  const recText = getMoodRecommendation(mood, language)
  const noteText = getMoodNote(mood, language)

  ctx.fillStyle = "#625E56"
  ctx.font = `500 18px ${CANVAS_SANS_FONT}`
  ctx.fillText(venueName, 72, 502)

  ctx.fillStyle = "#1C1B18"
  ctx.font = `600 32px ${CANVAS_SANS_FONT}`
  const recLines = wrapCanvasText(ctx, recText, width - 144)
  let y = 554
  for (const line of recLines) {
    ctx.fillText(line, 72, y)
    y += 44
  }

  y += 14
  ctx.fillStyle = "#625E56"
  ctx.font = `400 22px ${CANVAS_SANS_FONT}`
  const noteLines = wrapCanvasText(ctx, noteText, width - 144)
  for (const line of noteLines) {
    ctx.fillText(line, 72, y)
    y += 34
  }

  // Footer hairline
  ctx.strokeStyle = "rgba(28, 27, 24, 0.16)"
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(72, height - 186)
  ctx.lineTo(width - 72, height - 186)
  ctx.stroke()

  // Address + watermark URL
  ctx.fillStyle = "#1C1B18"
  ctx.font = `400 18px ${CANVAS_SANS_FONT}`
  ctx.fillText(partner.addressZh, 72, height - 134)

  ctx.fillStyle = "#625E56"
  ctx.font = `400 15px ${CANVAS_MONO_FONT}`
  ctx.fillText(partner.prescription.watermarkUrl, 72, height - 98)

  // Partner official emblem (Fumu sunset-over-waves) or fallback vermilion circular seal
  if (partner.slug === "fumu") {
    drawFumuLogoOnCanvas(ctx, width - 170, height - 172, 100)
  } else {
    const sealCx = width - 116
    const sealCy = height - 120
    ctx.strokeStyle = "#B4532A"
    ctx.lineWidth = 1.8
    if (typeof ctx.arc === "function") {
      ctx.beginPath()
      ctx.arc(sealCx, sealCy, 32, 0, Math.PI * 2)
      ctx.stroke()
    } else {
      ctx.strokeRect(sealCx - 30, sealCy - 30, 60, 60)
    }
    ctx.fillStyle = "#B4532A"
    ctx.font = `500 18px ${CANVAS_SANS_FONT}`
    ctx.textAlign = "center"
    const sealChars = Array.from(partner.prescription.sealTextZh)
    if (sealChars.length >= 2) {
      ctx.fillText(sealChars[0], sealCx, sealCy - 5)
      ctx.fillText(sealChars[1], sealCx, sealCy + 19)
    } else {
      ctx.fillText(partner.prescription.sealTextZh, sealCx, sealCy + 6)
    }
    ctx.textAlign = "left"
  }

  return canvas.toDataURL("image/png")
}

function Lane205LineArtSvg() {
  return (
    <svg
      viewBox="0 0 360 148"
      className="w-full h-auto block bg-[#EFECE2] border border-[#0B3026]/20"
      role="img"
      aria-label="Lane 205 street map diagram"
    >
      {/* Subtle architectural blocks */}
      <rect x="86" y="40" width="76" height="28" fill="#0B3026" fillOpacity="0.06" />
      <rect x="174" y="40" width="110" height="28" fill="#0B3026" fillOpacity="0.06" />
      <rect x="86" y="102" width="98" height="32" fill="#0B3026" fillOpacity="0.06" />
      <rect x="196" y="102" width="88" height="32" fill="#0B3026" fillOpacity="0.06" />

      {/* Main roads: Jiuru 2nd Rd (horizontal) + Fuxing 1st Rd (vertical) */}
      <line x1="12" y1="24" x2="348" y2="24" stroke="#0B3026" strokeWidth="1" />
      <line x1="12" y1="32" x2="348" y2="32" stroke="#0B3026" strokeWidth="1" />
      <line x1="66" y1="10" x2="66" y2="138" stroke="#0B3026" strokeWidth="1" />
      <line x1="76" y1="10" x2="76" y2="138" stroke="#0B3026" strokeWidth="1" />

      {/* Lane 205 dashed walking trace */}
      <polyline
        points="71,28 71,88 244,88"
        fill="none"
        stroke="#0B3026"
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />

      {/* Terracotta venue dot (#B4532A) */}
      <circle cx="244" cy="88" r="4.5" fill="#B4532A" />

      {/* Typography */}
      <text x="88" y="18" fill="#625E56" fontSize="8.5" fontFamily={CANVAS_SANS_FONT}>
        九如二路  JIURU 2ND RD.
      </text>
      <text x="16" y="86" fill="#625E56" fontSize="8.5" fontFamily={CANVAS_SANS_FONT}>
        復興一路
      </text>
      <text x="88" y="81" fill="#0B3026" fontSize="8.5" fontFamily={CANVAS_MONO_FONT}>
        LN. 205 · 40 m
      </text>
      <text x="255" y="91" fill="#1C1B18" fontSize="9.5" fontWeight="600" fontFamily={CANVAS_SANS_FONT}>
        No. 18 · FUMU
      </text>
    </svg>
  )
}

export function PartnerPrescriptionCard({
  isOpen,
  onClose,
  partner,
  language,
  onSaveCard,
}: PartnerPrescriptionCardProps) {
  const moods = partner.prescription.moods
  const [selectedMoodId, setSelectedMoodId] = useState<string>(
    moods[0]?.id ?? "focus"
  )
  // FP-048: Date initialized strictly inside useEffect
  const [dateLabel, setDateLabel] = useState<string>("—")
  // On-demand PNG state keyed by mood+language so switching mood/lang instantly shows SVG again
  const [exportedPng, setExportedPng] = useState<{
    key: string
    url: string
  } | null>(null)

  const t = partnerTranslations[language]
  const activeMood = moods.find((m) => m.id === selectedMoodId) ?? moods[0]

  useEffect(() => {
    if (!isOpen) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- FP-048: compute Asia/Taipei date after mount
    setDateLabel(formatTaipeiCardDate(new Date()))
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen || !activeMood) return null

  const cardTitle = pickPartnerText(language, {
    zh: partner.prescription.titleZh,
    en: partner.prescription.titleEn,
    ja: partner.prescription.titleJa,
    ko: partner.prescription.titleKo,
  })
  const venueName = pickPartnerText(language, {
    zh: partner.nameZh,
    en: partner.nameEn,
    ja: partner.nameJa,
    ko: partner.nameKo,
  })
  const exportKey = `${activeMood.id}:${language}:${dateLabel}`
  const activePngUrl = exportedPng?.key === exportKey ? exportedPng.url : null
  const downloadFilename = `tabiji-${partner.slug}-${activeMood.id}.png`

  const generateOnDemandPng = (): string | null => {
    const url = renderFlatPaperCardPng(partner, activeMood, language, dateLabel)
    if (url) {
      setExportedPng({ key: exportKey, url })
    }
    return url
  }

  const handleDownloadPng = () => {
    const url = activePngUrl ?? generateOnDemandPng()
    onSaveCard?.(activeMood.id)
    if (!url || typeof document === "undefined") return
    const link = document.createElement("a")
    link.href = url
    link.download = downloadFilename
    link.rel = "noopener"
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const handleGenerateLongPressImage = () => {
    generateOnDemandPng()
    onSaveCard?.(activeMood.id)
  }

  const sealChars = Array.from(partner.prescription.sealTextZh)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={cardTitle}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1C1B18]/55 p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xs bg-[#F6F5EE] text-[#1C1B18] border border-[#1C1B18] overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-5 py-3.5 border-b border-[#1C1B18]/14 flex items-center justify-between">
          <div className="text-xs font-medium text-[#0B3026]">
            {cardTitle}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 min-w-10 rounded-xs flex items-center justify-center text-[#1C1B18] hover:bg-[#EFECE2] cursor-pointer"
            aria-label={t.pt_rx_close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* 3 restrained mood tabs */}
          <div
            className="grid grid-cols-3 gap-2"
            role="group"
            aria-label={t.pt_rx_select_mood}
          >
            {moods.map((mood) => {
              const selected = mood.id === activeMood.id
              return (
                <button
                  key={mood.id}
                  type="button"
                  onClick={() => setSelectedMoodId(mood.id)}
                  aria-pressed={selected}
                  className={`min-h-10 px-2.5 py-2 rounded-xs text-xs font-medium border transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#0B3026] text-[#F6F5EE] border-[#0B3026]"
                      : "bg-[#F6F5EE] text-[#1C1B18] border-[#1C1B18]/20 hover:bg-[#EFECE2]"
                  }`}
                >
                  {getMoodLabel(mood, language)}
                </button>
              )
            })}
          </div>

          {/* 0ms Pure HTML/SVG Paper Card OR On-Demand Generated PNG for Long-Press */}
          {activePngUrl ? (
            <div className="space-y-2">
              <div className="border border-[#1C1B18]/14 bg-[#EFECE2] p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- On-demand local 2D Canvas PNG; omit select-none so globals.css does not force -webkit-touch-callout:none on iOS Safari */}
                <img
                  src={activePngUrl}
                  alt={cardTitle}
                  style={{
                    WebkitTouchCallout: "default",
                    userSelect: "auto",
                    WebkitUserSelect: "auto",
                  }}
                  className="w-full max-w-[300px] h-auto max-h-[420px] object-contain mx-auto block"
                />
              </div>
              <p className="text-[11px] text-[#625E56]">
                {t.pt_rx_long_press_hint}
              </p>
            </div>
          ) : (
            <div
              data-testid="rx-paper-svg-preview"
              className="bg-[#F4EFE4] border border-[#0B3026] p-1.5"
            >
              <div className="border border-[#0B3026]/25 p-4 space-y-4">
                <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#1C1B18]/14">
                  <span className="text-[10px] font-medium tracking-[0.16em] uppercase text-[#0B3026]">
                    TABIJI × FUMU
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[#625E56]">
                    {dateLabel}
                  </span>
                </div>

                {/* 205 Lane minimalist geometric line drawing */}
                <Lane205LineArtSvg />

                {/* Minimal 3-line printed prescription / coffee bean card */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[10px] tracking-[0.14em] tabular-nums text-[#625E56]">
                      {activeMood.rxCode}
                    </span>
                    <span className="text-[11px] font-medium text-[#625E56]">
                      {venueName}
                    </span>
                  </div>
                  <div className="text-base font-medium text-[#1C1B18]">
                    {getMoodRecommendation(activeMood, language)}
                  </div>
                  <p className="text-xs text-[#625E56] leading-relaxed">
                    {getMoodNote(activeMood, language)}
                  </p>
                </div>

                {/* Bottom row with official partner emblem (or fallback seal) */}
                <div className="pt-3 border-t border-[#1C1B18]/14 flex items-end justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[11px] font-medium text-[#1C1B18] leading-snug">
                      {partner.addressZh}
                    </div>
                    <div className="font-mono text-[10px] text-[#625E56]">
                      {partner.prescription.watermarkUrl}
                    </div>
                  </div>
                  {partner.slug === "fumu" ? (
                    <FumuLogo
                      className="w-12 h-12 shrink-0"
                      decorative={false}
                      label={venueName}
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="w-9 h-9 rounded-full border border-[#B4532A] text-[#B4532A] flex flex-col items-center justify-center text-[10px] font-medium leading-[1.05] shrink-0 select-none"
                    >
                      {sealChars.length >= 2 ? (
                        <>
                          <span>{sealChars[0]}</span>
                          <span>{sealChars[1]}</span>
                        </>
                      ) : (
                        <span>{partner.prescription.sealTextZh}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* On-demand export controls */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="flex-1 min-h-11 px-4 py-2.5 rounded-xs bg-[#0B3026] hover:bg-[#0B3026]/90 text-[#F6F5EE] text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{t.pt_rx_save_png}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 px-4 py-2.5 rounded-xs border border-[#1C1B18]/25 bg-[#F6F5EE] hover:bg-[#EFECE2] text-[#1C1B18] text-xs font-medium cursor-pointer"
              >
                {t.pt_rx_close}
              </button>
            </div>

            {!activePngUrl && (
              <button
                type="button"
                onClick={handleGenerateLongPressImage}
                className="w-full min-h-10 px-3 py-2 rounded-xs border border-[#1C1B18]/20 bg-[#EFECE2]/60 hover:bg-[#EFECE2] text-[#1C1B18] text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#625E56]" />
                <span>{t.pt_rx_long_press_btn}</span>
              </button>
            )}

            {activePngUrl && (
              <a
                href={activePngUrl}
                download={downloadFilename}
                onClick={() => onSaveCard?.(activeMood.id)}
                className="sr-only"
              >
                {downloadFilename}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
