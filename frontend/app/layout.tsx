import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner"
import { LanguageProvider } from "@/lib/LanguageContext"
import { ThemeProvider } from "@/lib/ThemeContext"
import { TripProvider } from "@/lib/trip-context"
import { HtmlLangSync } from "@/components/ui/html-lang-sync"
import { AppChromeRouteGate } from "@/components/core/AppChromeRouteGate"
import { ServiceWorkerRegister } from "@/components/service-worker-register"
import { PwaHardSkeleton } from "@/components/core/pwa-hard-skeleton"

import { IdbSwrProvider } from "@/lib/idb-swr-provider"

const inter = Inter({ subsets: ["latin"] });

export const viewport: Viewport = {
  themeColor: "#fafaf9",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover", // 🆕 Enables env(safe-area-inset-*) for notch/home-bar devices
  interactiveWidget: "resizes-content", // 🆕 Improves PWA keyboard handling
}

export const metadata: Metadata = {
  metadataBase: new URL("https://www.tabijiapp.com"),
  title: "Tabiji | Generative AI Travel Companion",
  description: "Next-generation travel orchestrator powered by Generative AI. Features real-time multi-user collaboration, offline-first maps, and intelligent itinerary synthesis.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Tabiji",
  },
  icons: {
    icon: "/favicon.ico?v=3",
    shortcut: "/favicon.ico?v=3",
    apple: "/icon.png?v=3",
  },
  keywords: ["Generative AI", "Travel AI", "PWA", "Offline Maps", "Itinerary Planner", "AI Agent", "Innovation", "Travel Tech"],
  authors: [{ name: "Ryan Su" }],
  openGraph: {
    title: "Tabiji - 旅路",
    description: "Plan your trips with AI-powered itinerary generation, offline maps, and real-time collaboration.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant" translate="no" suppressHydrationWarning>
      <head>
        <meta name="google" content="notranslate" />
        <meta name="agd-partner-manual-verification" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        {/* 🚀 開場動畫黑線立繪與紙飛機原生高優先級預載入 (Preload)，杜絕首幀卡頓等待 */}
        <link rel="preload" href="/images/tabiji-art-mask.png" as="image" type="image/png" fetchPriority="high" />
        <link rel="preload" href="/images/tabiji-paper-plane.png" as="image" type="image/png" fetchPriority="high" />
        {/* 🗺️ 地圖向量瓦片源預連線（嚴格置於首幀高優 Preload 之後，且帶 anonymous 確保複用 MapLibre CORS Socket、零 Cookie 外洩） */}
        <link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://tiles.openfreemap.org" />
        {/* 🚀 Zero-FOUC Font Scale Pre-Hydration Sync */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var s = localStorage.getItem('app_font_scale');
                  if (s === '100' || s === '110' || s === '120' || s === '130') {
                    document.documentElement.style.fontSize = s + '%';
                    document.documentElement.setAttribute('data-font-scale', s);
                  }
                } catch (e) {}
              })();
            `
          }}
        />
      </head>
      <body className={inter.className} suppressHydrationWarning>
        <PwaHardSkeleton />
        {/* 🚀 Global PWA Install Event Trap (Pre-Hydration) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.promptEvent = null;
              window.addEventListener('beforeinstallprompt', (e) => {
                e.preventDefault();
                window.promptEvent = e;
              });
            `
          }}
        />
        <ThemeProvider>
          <LanguageProvider>
            <HtmlLangSync />
            <IdbSwrProvider>
              <TripProvider>
                <Suspense fallback={null}>
                  <AppChromeRouteGate />
                </Suspense>
                <Suspense fallback={null}>
                  {children}
                </Suspense>
                <ServiceWorkerRegister />
              </TripProvider>
            </IdbSwrProvider>
          </LanguageProvider>
        </ThemeProvider>
        <Toaster position="bottom-center" richColors />
      </body>
    </html>
  );
}
