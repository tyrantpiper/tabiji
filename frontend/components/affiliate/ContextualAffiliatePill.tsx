"use client"

import { ExternalLink } from "lucide-react"
import type { AffiliatePlacement } from "@/lib/affiliate-config"
import { useOnlineStatus } from "@/lib/hooks/useOnlineStatus"
import { cn, openExternalLink } from "@/lib/utils"

export interface ContextualAffiliateItem {
  id: string
  label: string
  emoji?: string
  url: string | null
  accent?: "sky" | "orange" | "emerald" | "violet" | "amber"
}

export interface ContextualAffiliatePillRowProps {
  placement: AffiliatePlacement
  hint?: string
  items: ContextualAffiliateItem[]
  className?: string
  compact?: boolean
  showDisclosure?: boolean
  disclosureText?: string
}

const ACCENT_STYLES: Record<NonNullable<ContextualAffiliateItem["accent"]>, string> = {
  sky: "bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200/80 dark:bg-sky-950/40 dark:hover:bg-sky-900/50 dark:text-sky-200 dark:border-sky-800/60",
  orange: "bg-orange-50 hover:bg-orange-100 text-orange-800 border-orange-200/80 dark:bg-orange-950/40 dark:hover:bg-orange-900/50 dark:text-orange-200 dark:border-orange-800/60",
  emerald: "bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-800/60",
  violet: "bg-violet-50 hover:bg-violet-100 text-violet-800 border-violet-200/80 dark:bg-violet-950/40 dark:hover:bg-violet-900/50 dark:text-violet-200 dark:border-violet-800/60",
  amber: "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 dark:text-amber-200 dark:border-amber-800/60",
}

function dispatchContextualAffiliateEvent(placement: AffiliatePlacement, itemId: string) {
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("affiliate-click", {
          detail: {
            platformId: itemId,
            placement,
            timestamp: Date.now(),
          },
        })
      )
    }
  } catch {
    // Non-blocking telemetry
  }
}

export function ContextualAffiliatePillRow({
  placement,
  hint,
  items,
  className,
  compact = false,
  showDisclosure = false,
  disclosureText,
}: ContextualAffiliatePillRowProps) {
  // SSR-safe online status hook (defaults true during SSR, syncs post-hydration)
  const isOnline = useOnlineStatus()
  const activeItems = items.filter((item): item is ContextualAffiliateItem & { url: string } =>
    Boolean(item.url && item.url.trim())
  )

  if (!isOnline || activeItems.length === 0) {
    return null
  }

  return (
    <div
      data-affiliate-row={placement}
      className={cn(
        "flex flex-col gap-1.5 min-w-0 max-w-full",
        compact ? "pt-1" : "pt-2",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        {hint && (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5 leading-snug">
            {hint}
          </span>
        )}
        {activeItems.map((item) => {
          const style = ACCENT_STYLES[item.accent || "sky"]
          return (
            <button
              key={`${placement}-${item.id}`}
              type="button"
              data-affiliate-placement={placement}
              data-affiliate-id={item.id}
              onClick={(e) => {
                e.stopPropagation()
                dispatchContextualAffiliateEvent(placement, item.id)
                openExternalLink(item.url, { allowOriginReferrer: true })
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border font-semibold transition-colors touch-manipulation cursor-pointer max-w-full min-w-0",
                compact ? "min-h-7 px-2.5 py-0.5 text-[11px]" : "min-h-8 px-3 py-1 text-xs",
                style
              )}
            >
              {item.emoji && <span className="shrink-0" aria-hidden="true">{item.emoji}</span>}
              <span className="truncate">{item.label}</span>
              <ExternalLink className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
            </button>
          )
        })}
      </div>
      {showDisclosure && disclosureText && (
        <p
          data-testid={`affiliate-disclosure-${placement}`}
          className="text-[10px] leading-relaxed text-slate-400 dark:text-slate-500"
        >
          {disclosureText}
        </p>
      )}
    </div>
  )
}
