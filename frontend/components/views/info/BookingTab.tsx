// 📍 frontend/components/views/info/BookingTab.tsx
// Main container for the Booking/Affiliate tab
// Composes: SmartRecommendation + CategoryPills + AffiliateCard[]

'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { TripContext, AffiliateCategory } from '@/lib/affiliate-config'
import { getEnabledPlatforms } from '@/lib/affiliate-config'
import { isAsianTrip } from '@/lib/activity-mapping'
import { useLanguage } from '@/lib/LanguageContext'
import { CategoryPills } from './CategoryPills'
import { AffiliateCard } from './AffiliateCard'
import { SmartRecommendation } from './SmartRecommendation'

interface BookingTabProps {
  tripContext: TripContext
  lang?: 'zh' | 'en'
}

// Category display config
const CATEGORY_META: Record<AffiliateCategory, { emoji: string; en: string; zh: string }> = {
  all:       { emoji: '🔥', en: 'All',        zh: '全部' },
  hotel:     { emoji: '🏨', en: 'Hotels',     zh: '住宿' },
  flight:    { emoji: '✈️', en: 'Flights',    zh: '機票' },
  activity:  { emoji: '🎫', en: 'Activities', zh: '體驗活動' },
  transport: { emoji: '🚆', en: 'Transport',  zh: '交通票券' },
  esim:      { emoji: '📶', en: 'eSIM',       zh: 'eSIM 網卡' },
  insurance: { emoji: '🛡️', en: 'Insurance',  zh: '旅遊保險' },
  utility:   { emoji: '🧰', en: 'Utilities',  zh: '實用工具' },
}

export function BookingTab({ tripContext, lang = 'zh' }: BookingTabProps) {
  const { t } = useLanguage()
  const [activeCategory, setActiveCategory] = useState<AffiliateCategory>('all')

  const bookingContext: TripContext = {
    ...tripContext,
    placement: 'booking_tab',
  }

  // 🛡️ 先執行地理過濾，再衍生分類膠囊，確保絕不出現空白分類分頁
  const eligiblePlatforms = getEnabledPlatforms().filter(p => {
    if (p.id === '12go') {
      return isAsianTrip(bookingContext)
    }
    return true
  })

  const availableCategories: AffiliateCategory[] = [
    'all',
    ...Array.from(new Set(eligiblePlatforms.map(p => p.category))),
  ]

  const effectiveCategory: AffiliateCategory = availableCategories.includes(activeCategory)
    ? activeCategory
    : 'all'

  const filteredPlatforms = effectiveCategory === 'all'
    ? eligiblePlatforms
    : eligiblePlatforms.filter(p => p.category === effectiveCategory)

  // Build category pills data from geo-filtered available categories
  const categoryPills = availableCategories.map(cat => ({
    value: cat,
    label: CATEGORY_META[cat]?.[lang] || cat,
    emoji: CATEGORY_META[cat]?.emoji || '📦',
  }))

  // Empty state: No affiliate IDs configured
  if (eligiblePlatforms.length === 0) {
    return (
      <div className="px-4 py-12 text-center">
        <div className="text-5xl mb-4">🛒</div>
        <h3 className="text-lg font-semibold text-slate-700 dark:text-slate-300 mb-2">
          {lang === 'zh' ? '即將推出' : 'Coming Soon'}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
          {lang === 'zh'
            ? '旅遊優惠訂購功能正在準備中，敬請期待！'
            : 'Travel booking deals are being prepared. Stay tuned!'
          }
        </p>
      </div>
    )
  }

  return (
    <div className="px-4 py-4 space-y-3">
      {/* Smart Recommendation Banner */}
      <SmartRecommendation tripContext={bookingContext} lang={lang} />

      {/* Category Filter Pills */}
      {availableCategories.length > 2 && (
        <CategoryPills
          categories={categoryPills}
          activeCategory={effectiveCategory}
          onCategoryChange={setActiveCategory}
        />
      )}

      {/* Platform Cards */}
      <AnimatePresence mode="wait">
        <motion.div
          key={effectiveCategory}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="space-y-3"
        >
          {filteredPlatforms.map((platform, idx) => (
            <AffiliateCard
              key={`${platform.id}-${bookingContext.tripId || ''}-${bookingContext.destination || ''}-${bookingContext.arrivalAirport || ''}-${bookingContext.departureAirport || ''}`}
              platform={platform}
              tripContext={bookingContext}
              lang={lang}
              index={idx}
            />
          ))}
        </motion.div>
      </AnimatePresence>

      {/* FTC / Partner Affiliate Disclosure Notice */}
      <p
        data-testid="booking-disclosure"
        className="pt-2 pb-4 text-center text-[11px] leading-relaxed text-slate-400 dark:text-slate-500"
      >
        {t('booking_disclosure')}
      </p>
    </div>
  )
}
