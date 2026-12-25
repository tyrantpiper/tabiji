"use client"

import { Suspense, useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { useLanguage } from "@/lib/LanguageContext"
import { isPartnerPathname } from "@/lib/partners/route-guard"

function PartnerPathObserver({ onChange }: { onChange: (isPartner: boolean) => void }) {
    const pathname = usePathname()

    useEffect(() => {
        const effectivePathname =
            pathname || (typeof window !== "undefined" ? window.location?.pathname : "")
        onChange(isPartnerPathname(effectivePathname))
    }, [pathname, onChange])

    return null
}

/**
 * 同步 HTML lang 屬性與使用者語言設定
 * 確保螢幕閱讀器、SEO 爬蟲讀到正確的語言標記
 * 
 * 放在 LanguageProvider 內部，確保能讀到 context
 * layout.tsx 的 <html> 已有 suppressHydrationWarning，不會觸發 hydration 錯誤
 * /pt 與 /pt/* 路由交由 PartnerLanguageContext 獨立管理
 */
export function HtmlLangSync() {
    const { lang } = useLanguage()
    const [isPartnerRoute, setIsPartnerRoute] = useState<boolean>(() =>
        typeof window !== "undefined" ? isPartnerPathname(window.location?.pathname) : false
    )

    useEffect(() => {
        const effectivePathname = typeof window !== "undefined" ? window.location?.pathname : ""
        if (isPartnerRoute || isPartnerPathname(effectivePathname)) {
            return
        }
        document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en'
    }, [lang, isPartnerRoute])

    return (
        <Suspense fallback={null}>
            <PartnerPathObserver onChange={setIsPartnerRoute} />
        </Suspense>
    )
}
