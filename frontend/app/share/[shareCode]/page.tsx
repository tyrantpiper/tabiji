import type { Metadata } from "next"
import { Suspense } from "react"
import { cacheLife, cacheTag } from "next/cache"
import { notFound } from "next/navigation"
import type { Trip } from "@/lib/itinerary-types"
import PublicTripView from "./PublicTripView"

interface PageProps {
    params: Promise<{ shareCode: string }>
}

const PUBLIC_ID_REGEX = /^pub_[a-z0-9]{8}$/

type CachedPublicTripResult =
    | { status: "ok"; trip: Trip }
    | { status: "not_found" }

function getServerApiHost(): string {
    const raw =
        process.env.INTERNAL_BACKEND_URL ||
        process.env.NEXT_PUBLIC_API_URL ||
        "http://127.0.0.1:8008"
    return raw.replace(/\/+$/, "")
}

async function fetchCachedPublicTrip(publicId: string): Promise<CachedPublicTripResult> {
    "use cache"
    cacheLife({ stale: 60, revalidate: 60, expire: 3600 })
    cacheTag("share-trip", `share-trip:${publicId}`)

    const res = await fetch(`${getServerApiHost()}/api/trips/share/${publicId}`, {
        signal: AbortSignal.timeout(8000),
    })

    if (res.status === 404) {
        cacheLife({ stale: 10, revalidate: 10, expire: 30 })
        return { status: "not_found" }
    }

    if (!res.ok) {
        throw new Error(`Share trip upstream ${res.status}`)
    }

    const data: unknown = await res.json()
    if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        typeof (data as { title?: unknown }).title !== "string" ||
        !Array.isArray((data as { days?: unknown }).days)
    ) {
        throw new Error("Share trip upstream returned invalid payload")
    }

    return { status: "ok", trip: data as Trip }
}

// Dynamic metadata for SEO
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { shareCode: publicId } = await params
    if (!PUBLIC_ID_REGEX.test(publicId)) {
        return {
            title: "行程不存在 | Tabiji 旅路",
            robots: { index: false, follow: false },
        }
    }

    try {
        const result = await fetchCachedPublicTrip(publicId)
        if (result.status === "not_found") {
            return {
                title: "行程不存在 | Tabiji 旅路",
                robots: { index: false, follow: false },
            }
        }
        const { trip } = result
        const safeTitle = trip.title.trim() || "行程分享"
        return {
            title: `${safeTitle} | Tabiji 旅路`,
            description: `探索 ${safeTitle} 的完整行程規劃`,
            openGraph: {
                title: safeTitle,
                description: `探索 ${safeTitle} 的完整行程規劃`,
                images: trip.cover_image ? [trip.cover_image] : [],
            },
        }
    } catch {
        return {
            title: "Tabiji 旅路",
            robots: { index: false, follow: false },
        }
    }
}

function ShareLoadingShell() {
    return (
        <div className="min-h-screen bg-linear-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800">
            <div className="max-w-4xl mx-auto px-4 py-6 space-y-4 animate-pulse">
                <div className="h-48 rounded-xl bg-slate-200/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
                <div className="h-7 w-2/3 rounded-lg bg-slate-200/80 dark:bg-slate-800" />
                <div className="h-28 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700" />
                <div className="h-28 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700" />
            </div>
        </div>
    )
}

async function SharePageContent({ params }: PageProps) {
    const { shareCode: publicId } = await params
    if (!PUBLIC_ID_REGEX.test(publicId)) {
        notFound()
    }

    const result = await fetchCachedPublicTrip(publicId)
    if (result.status === "not_found") {
        notFound()
    }

    return <PublicTripView trip={result.trip} />
}

export default function SharePage({ params }: PageProps) {
    return (
        <Suspense fallback={<ShareLoadingShell />}>
            <SharePageContent params={params} />
        </Suspense>
    )
}
