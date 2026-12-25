"use client"

import { Suspense } from "react"
import { usePathname } from "next/navigation"
import { isPartnerPathname } from "@/lib/partners/route-guard"
import { SplashScreen } from "@/components/ui/splash-screen"
import { SyncManager } from "@/components/sync-manager"
import { AppClientLayer } from "@/components/app-client-layer"
import { SpeculationRules } from "@/components/core/speculation-rules"
import { PWAInstallPrompt } from "@/components/pwa-install-prompt"

/**
 * Isolates main-app chrome components from `/pt` and `/pt/*` partner portals.
 * Keeps RootLayout identical on all non-partner routes while preventing unnecessary
 * splash overlays, sync polling, chat widgets, and install prompts on partner pages.
 */
export function AppChromeRouteGate() {
    const pathname = usePathname()

    if (isPartnerPathname(pathname)) {
        return null
    }

    return (
        <>
            <SplashScreen />
            <SyncManager />
            <AppClientLayer />
            <SpeculationRules />
            <Suspense fallback={null}>
                <PWAInstallPrompt />
            </Suspense>
        </>
    )
}
