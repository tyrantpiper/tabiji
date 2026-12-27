import React from "react"
import fs from "node:fs"
import path from "node:path"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"

const { mockCacheLife, mockCacheTag, mockNotFound, mockRouterRefresh } = vi.hoisted(() => ({
    mockCacheLife: vi.fn(),
    mockCacheTag: vi.fn(),
    mockNotFound: vi.fn(() => {
        throw new Error("NEXT_NOT_FOUND")
    }),
    mockRouterRefresh: vi.fn(),
}))

vi.mock("next/cache", () => ({
    cacheLife: mockCacheLife,
    cacheTag: mockCacheTag,
}))

vi.mock("next/navigation", () => ({
    notFound: mockNotFound,
    useRouter: () => ({
        refresh: mockRouterRefresh,
        push: vi.fn(),
        replace: vi.fn(),
    }),
}))

vi.mock("@/app/share/[shareCode]/PublicTripView", () => ({
    default: ({ trip }: { trip: { title: string } }) => (
        <div data-testid="public-trip-view">{trip.title}</div>
    ),
}))

import SharePage, { generateMetadata } from "@/app/share/[shareCode]/page"
import ShareError from "@/app/share/[shareCode]/error"

const SHARE_PAGE_PATH = path.resolve(__dirname, "..", "app", "share", "[shareCode]", "page.tsx")
const SHARE_ERROR_PATH = path.resolve(__dirname, "..", "app", "share", "[shareCode]", "error.tsx")

describe("Wave 4.1 D1 Sentinel: Share Page 'use cache', Regex Guard, No Negative Cache & Error Boundary", () => {
    const originalFetch = global.fetch

    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterEach(() => {
        global.fetch = originalFetch
    })

    it("enforces static cache, server-host isolation, timeout, and Suspense invariants in page.tsx", () => {
        const src = fs.readFileSync(SHARE_PAGE_PATH, "utf-8")
        expect(src).not.toContain("@/lib/api")
        expect(src).not.toContain("force-cache")
        expect(src).toContain('"use cache"')
        expect(src).toContain("cacheLife({ stale: 60, revalidate: 60, expire: 3600 })")
        expect(src).toContain("cacheLife({ stale: 10, revalidate: 10, expire: 30 })")
        expect(src).toContain('cacheTag("share-trip", `share-trip:${publicId}`)')
        expect(src).toContain("AbortSignal.timeout(8000)")
        expect(src).toContain("<Suspense")
        expect(src).toContain("/^pub_[a-z0-9]{8}$/")

        const errSrc = fs.readFileSync(SHARE_ERROR_PATH, "utf-8")
        expect(errSrc).toContain('"use client"')
        expect(errSrc).toContain("router.refresh()")
        expect(errSrc).toContain("useTransition")
    })

    it("short-circuits invalid shareCode before calling fetch or cache (0 backend requests)", async () => {
        const fetchSpy = vi.fn()
        global.fetch = fetchSpy as unknown as typeof fetch

        for (const badCode of ["../etc/passwd", "PUB_12345678", "pub_short", "pub_123456789", "invalid"]) {
            const meta = await generateMetadata({ params: Promise.resolve({ shareCode: badCode }) })
            expect(meta).toEqual({
                title: "行程不存在 | Tabiji 旅路",
                robots: { index: false, follow: false },
            })

            const el = SharePage({ params: Promise.resolve({ shareCode: badCode }) })
            const contentEl = el.props.children as React.ReactElement<{ params: Promise<{ shareCode: string }> }>
            const ContentFn = contentEl.type as (props: { params: Promise<{ shareCode: string }> }) => Promise<React.ReactElement>
            await expect(ContentFn(contentEl.props)).rejects.toThrow("NEXT_NOT_FOUND")
        }

        expect(fetchSpy).not.toHaveBeenCalled()
        expect(mockCacheLife).not.toHaveBeenCalled()
        expect(mockCacheTag).not.toHaveBeenCalled()
    })

    it("applies short 404 cacheLife({stale:10,revalidate:10,expire:30}) and triggers notFound() only on 404", async () => {
        const fetchSpy = vi.fn().mockResolvedValue(new Response("Not Found", { status: 404 }))
        global.fetch = fetchSpy as unknown as typeof fetch

        const meta = await generateMetadata({ params: Promise.resolve({ shareCode: "pub_deadbeef" }) })
        expect(meta).toEqual({
            title: "行程不存在 | Tabiji 旅路",
            robots: { index: false, follow: false },
        })
        expect(mockCacheLife).toHaveBeenCalledWith({ stale: 60, revalidate: 60, expire: 3600 })
        expect(mockCacheLife).toHaveBeenCalledWith({ stale: 10, revalidate: 10, expire: 30 })
        expect(mockCacheTag).toHaveBeenCalledWith("share-trip", "share-trip:pub_deadbeef")

        const el = SharePage({ params: Promise.resolve({ shareCode: "pub_deadbeef" }) })
        const contentEl = el.props.children as React.ReactElement<{ params: Promise<{ shareCode: string }> }>
        const ContentFn = contentEl.type as (props: { params: Promise<{ shareCode: string }> }) => Promise<React.ReactElement>
        await expect(ContentFn(contentEl.props)).rejects.toThrow("NEXT_NOT_FOUND")
        expect(mockNotFound).toHaveBeenCalledTimes(1)
    })

    it("throws on non-200/404 upstream errors (429/500/503) and malformed JSON without negative-caching or falsely claiming non-existent", async () => {
        for (const status of [429, 408, 500, 502, 503, 504]) {
            global.fetch = vi.fn().mockResolvedValue(new Response("Upstream error", { status })) as unknown as typeof fetch

            const meta = await generateMetadata({ params: Promise.resolve({ shareCode: "pub_abcd1234" }) })
            expect(meta).toEqual({
                title: "Tabiji 旅路",
                robots: { index: false, follow: false },
            })

            const el = SharePage({ params: Promise.resolve({ shareCode: "pub_abcd1234" }) })
            const contentEl = el.props.children as React.ReactElement<{ params: Promise<{ shareCode: string }> }>
            const ContentFn = contentEl.type as (props: { params: Promise<{ shareCode: string }> }) => Promise<React.ReactElement>
            await expect(ContentFn(contentEl.props)).rejects.toThrow(`Share trip upstream ${status}`)
        }
        expect(mockNotFound).not.toHaveBeenCalled()

        // Malformed payload without days array MUST throw (never cache dirty data)
        global.fetch = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ title: "Broken Trip", days: null }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        ) as unknown as typeof fetch

        const el = SharePage({ params: Promise.resolve({ shareCode: "pub_abcd1234" }) })
        const contentEl = el.props.children as React.ReactElement<{ params: Promise<{ shareCode: string }> }>
        const ContentFn = contentEl.type as (props: { params: Promise<{ shareCode: string }> }) => Promise<React.ReactElement>
        await expect(ContentFn(contentEl.props)).rejects.toThrow("invalid payload")

        // Malformed payload missing string title MUST also throw (never cache "undefined | Tabiji 旅路")
        global.fetch = vi.fn().mockImplementation(async () =>
            new Response(JSON.stringify({ days: [] }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        ) as unknown as typeof fetch

        const metaMissingTitle = await generateMetadata({ params: Promise.resolve({ shareCode: "pub_abcd1234" }) })
        expect(metaMissingTitle).toEqual({
            title: "Tabiji 旅路",
            robots: { index: false, follow: false },
        })
        const el2 = SharePage({ params: Promise.resolve({ shareCode: "pub_abcd1234" }) })
        const contentEl2 = el2.props.children as React.ReactElement<{ params: Promise<{ shareCode: string }> }>
        const ContentFn2 = contentEl2.type as (props: { params: Promise<{ shareCode: string }> }) => Promise<React.ReactElement>
        await expect(ContentFn2(contentEl2.props)).rejects.toThrow("invalid payload")
        expect(mockNotFound).not.toHaveBeenCalled()
    })

    it("returns SEO metadata and renders PublicTripView for a valid public trip payload", async () => {
        const validTrip = {
            id: "trip-1",
            title: "京都五日秋旅",
            cover_image: "https://res.cloudinary.com/demo/image/upload/kyoto.webp",
            days: [{ day: 1, activities: [] }],
        }
        global.fetch = vi.fn().mockImplementation(async () =>
            new Response(JSON.stringify(validTrip), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        ) as unknown as typeof fetch

        const meta = await generateMetadata({ params: Promise.resolve({ shareCode: "pub_a1b2c3d4" }) })
        expect(meta.title).toBe("京都五日秋旅 | Tabiji 旅路")
        expect(meta.openGraph?.title).toBe("京都五日秋旅")
        expect(mockCacheTag).toHaveBeenCalledWith("share-trip", "share-trip:pub_a1b2c3d4")

        const el = SharePage({ params: Promise.resolve({ shareCode: "pub_a1b2c3d4" }) })
        const contentEl = el.props.children as React.ReactElement<{ params: Promise<{ shareCode: string }> }>
        const ContentFn = contentEl.type as (props: { params: Promise<{ shareCode: string }> }) => Promise<React.ReactElement>
        const rendered = await ContentFn(contentEl.props)
        render(rendered)
        expect(screen.getByTestId("public-trip-view").textContent).toBe("京都五日秋旅")
    })

    it("ShareError triggers router.refresh() + reset() on retry and provides a home link", () => {
        const resetSpy = vi.fn()
        render(<ShareError error={new Error("upstream 503")} reset={resetSpy} />)

        const retryBtn = screen.getByRole("button", { name: /重新整理/i })
        fireEvent.click(retryBtn)

        expect(mockRouterRefresh).toHaveBeenCalledTimes(1)
        expect(resetSpy).toHaveBeenCalledTimes(1)

        const homeLink = screen.getByRole("link", { name: /返回首頁/i })
        expect(homeLink.getAttribute("href")).toBe("/")
    })
})
