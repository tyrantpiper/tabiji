import type { Metadata, Viewport } from "next"
import { PartnerLanguageProvider } from "@/lib/partners/PartnerLanguageContext"

export const metadata: Metadata = {
  metadataBase: new URL("https://www.tabijiapp.com"),
}

export const viewport: Viewport = {
  themeColor: "#F6F5EE",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export default function PartnerSlugLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <PartnerLanguageProvider>
      <div className="min-h-screen w-full overflow-x-clip bg-[#F6F5EE] text-[#1C1B18] antialiased selection:bg-[#0B3026] selection:text-[#F6F5EE]">
        {children}
      </div>
    </PartnerLanguageProvider>
  )
}
