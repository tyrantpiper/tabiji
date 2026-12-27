import type { Metadata } from "next"
import { Suspense } from "react"
import { cacheLife } from "next/cache"
import { notFound } from "next/navigation"
import {
  buildDirectCloudinaryOgUrl,
  getAllPartnerSlugs,
  getPartnerBySlug,
  isPartnerIndexable,
} from "@/lib/partners/registry"
import type {
  PartnerConfig,
  PublicPartnerTripPayload,
  RouteGeoJsonPayload,
} from "@/lib/partners/types"
import { PartnerVenueView } from "@/components/partners/PartnerVenueView"

interface PageProps {
  params: Promise<{ slug: string }>
}

const PUBLIC_ID_REGEX = /^pub_[a-z0-9]{8}$/

function getServerApiHost(): string {
  const raw =
    process.env.INTERNAL_BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8008"
  return raw.replace(/\/+$/, "")
}

async function fetchLinkedPublicTrip(
  publicId: string
): Promise<PublicPartnerTripPayload | null> {
  "use cache"
  cacheLife({ revalidate: 60 })

  if (!PUBLIC_ID_REGEX.test(publicId)) {
    return null
  }

  try {
    const res = await fetch(
      `${getServerApiHost()}/api/trips/share/${publicId}`,
      {
        signal: AbortSignal.timeout(2500),
      }
    )
    if (!res.ok) return null
    return (await res.json()) as PublicPartnerTripPayload
  } catch {
    return null
  }
}

async function fetchInitialWalkingRoute(
  originLat: number,
  originLng: number,
  originName: string,
  destLat: number,
  destLng: number,
  destName: string
): Promise<RouteGeoJsonPayload | null> {
  "use cache"
  cacheLife({ revalidate: 3600 })

  try {
    const res = await fetch(`${getServerApiHost()}/api/route`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stops: [
          { lat: originLat, lng: originLng, name: originName },
          { lat: destLat, lng: destLng, name: destName },
        ],
        mode: "walk",
        optimize: false,
      }),
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return null
    const data = (await res.json()) as RouteGeoJsonPayload
    return data?.route ? data : null
  } catch {
    return null
  }
}

function buildPartnerJsonLd(partner: PartnerConfig): string {
  const payload = {
    "@context": "https://schema.org",
    "@type": "CafeOrCoffeeShop",
    name: partner.nameZh,
    alternateName: [partner.nameEn, partner.nameJa, partner.nameKo],
    description: `${partner.taglineZh} ${partner.taglineEn}`,
    url: `https://www.tabijiapp.com/pt/${partner.slug}`,
    sameAs: [partner.instagramUrl],
    address: {
      "@type": "PostalAddress",
      streetAddress: partner.addressZh,
      addressLocality: "Kaohsiung",
      addressRegion: "Sanmin District",
      addressCountry: "TW",
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: partner.coordinates.lat,
      longitude: partner.coordinates.lng,
    },
    hasMap: partner.googleMapsUrl,
  }
  return JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
}

export function generateStaticParams() {
  return getAllPartnerSlugs().map((slug) => ({ slug }))
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params
  const partner = getPartnerBySlug(slug)

  if (!partner) {
    return {
      title: "Page Not Found | Tabiji",
      robots: { index: false, follow: false },
    }
  }

  const title = `${partner.nameZh} ${partner.nameEn} · Kaohsiung Late-Night Specialty Coffee | Tabiji`
  const description = `${partner.taglineZh} ${partner.taglineEn}`
  const customOgImageUrl = partner.ogImageUrl
    ? buildDirectCloudinaryOgUrl(partner.ogImageUrl)
    : null
  const isIndexable = isPartnerIndexable(partner)

  return {
    title,
    description,
    icons: {
      icon: [
        {
          url: `/pt/${partner.slug}/icon`,
          type: "image/png",
          sizes: "64x64",
        },
      ],
      apple: [
        {
          url: `/pt/${partner.slug}/icon`,
          type: "image/png",
          sizes: "64x64",
        },
      ],
    },
    alternates: {
      canonical: `/pt/${partner.slug}`,
    },
    robots: isIndexable
      ? { index: true, follow: true }
      : { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: `/pt/${partner.slug}`,
      siteName: "Tabiji",
      ...(customOgImageUrl
        ? {
            images: [
              {
                url: customOgImageUrl,
                width: 1200,
                height: 630,
                alt: `${partner.nameZh} ${partner.nameEn}`,
              },
            ],
          }
        : {}),
      locale: "zh_TW",
      alternateLocale: ["en_US", "ja_JP", "ko_KR"],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(customOgImageUrl ? { images: [customOgImageUrl] } : {}),
    },
  }
}

function PartnerLoadingShell() {
  return (
    <div className="min-h-screen bg-[#F6F5EE] text-[#625E56] flex items-center justify-center p-6">
      <div className="w-full max-w-2xl space-y-5 animate-pulse">
        <div className="h-32 rounded-xs bg-[#EFECE2] border border-[#1C1B18]/14" />
        <div className="h-72 rounded-xs bg-[#EFECE2] border border-[#1C1B18]/14" />
      </div>
    </div>
  )
}

async function PartnerPageContent({ params }: PageProps) {
  const { slug } = await params
  const partner = getPartnerBySlug(slug)

  if (!partner) {
    notFound()
  }

  const [linkedTrip, initialRouteGeoJson] = await Promise.all([
    partner.linkedTripPublicId
      ? fetchLinkedPublicTrip(partner.linkedTripPublicId)
      : Promise.resolve(null),
    fetchInitialWalkingRoute(
      partner.routeOrigin.lat,
      partner.routeOrigin.lng,
      partner.routeOrigin.nameZh,
      partner.coordinates.lat,
      partner.coordinates.lng,
      partner.nameZh
    ),
  ])

  const jsonLd = buildPartnerJsonLd(partner)

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />
      <PartnerVenueView
        partner={partner}
        linkedTrip={linkedTrip}
        initialRouteGeoJson={initialRouteGeoJson}
      />
    </>
  )
}

export default function PartnerSlugPage({ params }: PageProps) {
  return (
    <Suspense fallback={<PartnerLoadingShell />}>
      <PartnerPageContent params={params} />
    </Suspense>
  )
}
