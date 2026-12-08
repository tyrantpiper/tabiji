// 📍 frontend/components/views/info/SmartRecommendation.tsx
// Context-aware recommendation banner based on TripContext data
// Shows different messages depending on available trip data

'use client'

import { motion } from 'framer-motion'
import { Sparkles, Plane, Globe, ExternalLink } from 'lucide-react'
import { buildContextualPlatformUrl, type TripContext } from '@/lib/affiliate-config'
import { useFlightPrice } from '@/lib/hooks'
import { useOnlineStatus } from '@/lib/hooks/useOnlineStatus'
import { openExternalLink } from '@/lib/utils'

function dispatchPricePillClick(platformId: string) {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('affiliate-click', {
        detail: { platformId, placement: 'price_pill', timestamp: Date.now() },
      }))
    }
  } catch { /* non-blocking */ }
}

interface SmartRecommendationProps {
  tripContext: TripContext
  lang: 'en' | 'zh'
}

export function SmartRecommendation({ tripContext, lang }: SmartRecommendationProps) {
  const isOnline = useOnlineStatus()
  // Phase 2B: Hook into real-time prices (includes sanitized single-flight link)
  const flight = useFlightPrice(
    tripContext.departureAirport,
    tripContext.arrivalAirport,
    tripContext.checkinDate,
  )

  // Determine recommendation level based on available data
  const hasDestination = !!tripContext.destination
  const hasFlightInfo =
    !!tripContext.departureAirport &&
    !!tripContext.arrivalAirport &&
    tripContext.departureAirport !== tripContext.arrivalAirport
  const hasDates = !!tripContext.checkinDate

  // No data at all → generic
  if (!hasDestination && !hasFlightInfo && !hasDates) {
    return (
      <RecommendationBanner
        icon={<Globe className="w-4 h-4" />}
        title={lang === 'zh' ? '🌍 探索旅遊優惠' : '🌍 Explore Travel Deals'}
        subtitle={lang === 'zh'
          ? '瀏覽各大旅遊平台的最新優惠'
          : 'Browse the latest deals from top travel platforms'
        }
        accentClass="from-slate-500/10 to-slate-600/5 dark:from-slate-400/10 dark:to-slate-500/5"
      />
    )
  }

  const cheapestOffer = flight.prices?.[0]
  const offerDepDate = cheapestOffer?.departure_at ? cheapestOffer.departure_at.split('T')[0] : tripContext.checkinDate
  const offerRetDate = cheapestOffer?.return_at
    ? cheapestOffer.return_at.split('T')[0]
    : (cheapestOffer?.departure_at ? undefined : tripContext.checkoutDate)

  const aviasalesUrl = isOnline
    ? buildContextualPlatformUrl(
      'aviasales',
      {
        ...tripContext,
        checkinDate: offerDepDate,
        checkoutDate: offerRetDate,
        flightLink: flight.cheapestLink || undefined,
      },
      'price_pill'
    )
    : null
  const tripComFlightUrl = isOnline
    ? buildContextualPlatformUrl(
      'tripcom',
      { ...tripContext, serviceType: 'flight', checkinDate: offerDepDate, checkoutDate: offerRetDate },
      'price_pill'
    )
    : null
  const primaryFlightUrl = aviasalesUrl || tripComFlightUrl
  const primaryAffiliateId = aviasalesUrl ? 'aviasales_cheapest' : 'tripcom_flight'

  // Common price display block (clickable single-flight fare pill + Trip.com sibling button)
  const priceDisplay = flight.lowestPrice && !flight.isLoading ? (
    <div className="mt-3 space-y-2">
      <PricePill
        icon="✈️"
        label={lang === 'zh' ? '機票最低' : 'Flights from'}
        price={flight.lowestPrice}
        currency={flight.currency}
        sub={`${tripContext.departureAirport} → ${tripContext.arrivalAirport}`}
        ctaHint={lang === 'zh' ? '點擊查看此班次' : 'Tap to view this fare'}
        affiliateId={primaryAffiliateId}
        onClick={primaryFlightUrl ? () => {
          dispatchPricePillClick(primaryAffiliateId)
          openExternalLink(primaryFlightUrl, { allowOriginReferrer: true })
        } : undefined}
      />
      {aviasalesUrl && tripComFlightUrl && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-affiliate-placement="price_pill"
            data-affiliate-id="tripcom_flight"
            onClick={() => {
              dispatchPricePillClick('tripcom_flight')
              openExternalLink(tripComFlightUrl, { allowOriginReferrer: true })
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/80 hover:bg-white dark:bg-slate-800/80 dark:hover:bg-slate-800 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60 transition-colors cursor-pointer touch-manipulation"
          >
            <span>🌏 {lang === 'zh' ? 'Trip.com 比價' : 'Compare on Trip.com'}</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </button>
        </div>
      )}
    </div>
  ) : flight.isLoading && hasFlightInfo ? (
    <div className="mt-3 animate-pulse">
      <div className="h-[68px] rounded-xl bg-white/30 dark:bg-slate-800/30 border border-slate-200/30 dark:border-slate-700/30"></div>
    </div>
  ) : null

  // Has destination → personalized
  if (hasDestination) {
    const dest = tripContext.destination
    return (
      <RecommendationBanner
        icon={<Sparkles className="w-4 h-4" />}
        title={lang === 'zh'
          ? `🎯 為你的「${dest}」行程推薦`
          : `🎯 Picks for your "${dest}" trip`
        }
        subtitle={lang === 'zh'
          ? `根據行程${hasDates ? '日期' : ''}自動篩選最相關的優惠`
          : `Auto-filtered deals${hasDates ? ' for your travel dates' : ''}`
        }
        accentClass="from-amber-500/10 to-orange-500/5 dark:from-amber-400/10 dark:to-orange-400/5"
      >
        {priceDisplay}
      </RecommendationBanner>
    )
  }

  // Has flight info only → flight-focused
  return (
    <RecommendationBanner
      icon={<Plane className="w-4 h-4" />}
      title={lang === 'zh'
        ? `✈️ 找到航班資訊 (${tripContext.departureAirport} → ${tripContext.arrivalAirport})`
        : `✈️ Flight info found (${tripContext.departureAirport} → ${tripContext.arrivalAirport})`
      }
      subtitle={lang === 'zh'
        ? '為你推薦相關的機票比價與旅遊優惠'
        : 'Showing relevant flight deals and travel offers'
      }
      accentClass="from-sky-500/10 to-blue-500/5 dark:from-sky-400/10 dark:to-blue-400/5"
    >
      {priceDisplay}
    </RecommendationBanner>
  )
}

// --- Internal Banner Component ---
function RecommendationBanner({
  icon,
  title,
  subtitle,
  accentClass,
  children,
}: {
  icon: React.ReactNode
  title: string
  subtitle: string
  accentClass: string
  children?: React.ReactNode
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={`
        relative overflow-hidden rounded-2xl p-4 mb-4
        bg-gradient-to-br ${accentClass}
        border border-slate-200/50 dark:border-slate-700/50
      `}
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 text-slate-500 dark:text-slate-400">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {title}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {subtitle}
          </p>
          {children}
        </div>
      </div>
    </motion.div>
  )
}

function PricePill({
  icon,
  label,
  price,
  currency,
  sub,
  ctaHint,
  affiliateId,
  onClick,
}: {
  icon: string
  label: string
  price: number
  currency: string
  sub: string
  ctaHint?: string
  affiliateId?: string
  onClick?: () => void
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-2 w-full">
        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mb-0.5">
          {icon} {label}
        </div>
        {onClick && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 dark:text-sky-300 shrink-0">
            <span>{ctaHint}</span>
            <ExternalLink className="w-3 h-3" />
          </span>
        )}
      </div>
      <div className="text-base font-black text-slate-800 dark:text-slate-100 flex items-baseline gap-1">
        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{currency}</span>
        {price.toLocaleString()}
      </div>
      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">{sub}</div>
    </>
  )

  if (onClick) {
    return (
      <button
        type="button"
        data-affiliate-placement="price_pill"
        data-affiliate-id={affiliateId || 'aviasales_cheapest'}
        onClick={onClick}
        className="w-full text-left rounded-xl bg-white/75 hover:bg-white dark:bg-slate-800/70 dark:hover:bg-slate-800 p-2.5 border border-slate-200/70 dark:border-slate-700/70 hover:border-sky-400/70 dark:hover:border-sky-600/70 flex flex-col justify-center transition-colors cursor-pointer touch-manipulation shadow-2xs"
      >
        {content}
      </button>
    )
  }

  return (
    <div className="rounded-xl bg-white/60 dark:bg-slate-800/60 p-2.5 border border-slate-200/50 dark:border-slate-700/50 flex flex-col justify-center">
      {content}
    </div>
  )
}
