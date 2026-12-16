/**
 * Security & Reliability Sentinel Verification Suite: Frontend & Cloudflare Workers (Waves 1-2)
 * ============================================================================================
 * Verifies:
 * 1. Wave 1 (REL-1): edge-shield wrangler.jsonc enable_request_signal + all 4 fetch() signal
 *    forwarding + all 5 catch blocks returning 499 on AbortError (zero fake 503/502/duplicate fetch).
 * 2. Wave 1 (REL-1): consumeTripStream reader.cancel() in finally + TripDialogs AbortController
 *    cancels on close/unmount and NEVER falls back to sync generateTrip on AbortError (Mantis Block G).
 * 3. Wave 1 (REL-2): search-proxy DDG+RSS first -> Tavily (Bearer header) -> Firecrawl (/v2/search
 *    data.data.web), shared <=3800ms budget, 402/429 cooldown skip, zero leaked timers.
 * 4. Wave 2 (PERF-1): useTripDetail fires 1 fetch across cold start + AppShell 3500ms preheat.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor, act, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { SWRConfig } from 'swr'
import { toast } from 'sonner'
import { LanguageProvider } from '@/lib/LanguageContext'
import { aiApi, consumeTripStream } from '@/lib/api'
import { useTripDetail, __resetTripDetailMutateMapForTesting } from '@/lib/hooks'
import { CreateTripModal } from '@/components/itinerary/TripDialogs'

const repoRoot = path.resolve(__dirname, '..', '..')

async function loadEdgeShield() {
    const workerMod = await import('../../cloudflare/edge-shield/worker.js')
    return workerMod.default
}

describe('Wave 1 (REL-1): Cloudflare Edge-Shield Request Signal & 5x Abort Guards', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    it('enables enable_request_signal compatibility flag in wrangler.jsonc', () => {
        const raw = fs.readFileSync(
            path.join(repoRoot, 'cloudflare', 'edge-shield', 'wrangler.jsonc'),
            'utf-8'
        )
        const cfg = JSON.parse(raw)
        expect(Array.isArray(cfg.compatibility_flags)).toBe(true)
        expect(cfg.compatibility_flags).toContain('enable_request_signal')
    })

    it('passes request.signal to all 4 upstream fetch() routes and returns 499 across all 5 catch blocks on AbortError', async () => {
        const edgeShield = await loadEdgeShield()
        const ctx = { waitUntil: vi.fn() }
        const fakeCaches = {
            default: {
                match: vi.fn(async () => undefined),
                put: vi.fn(async () => undefined),
            },
        }
        vi.stubGlobal('caches', fakeCaches)

        // 1. Catch #1: POI_SERVICE forwards signal and returns 499 on abort (NOT fake 503)
        const acPoi = new AbortController()
        let poiReceivedSignal: AbortSignal | null | undefined = null
        const poiEnv = {
            POI_SERVICE: {
                fetch: vi.fn(async (serviceReq: Request) => {
                    poiReceivedSignal = serviceReq.signal
                    acPoi.abort()
                    throw new DOMException('Aborted', 'AbortError')
                }),
            },
        }
        const poiRes = await edgeShield.fetch(
            new Request('https://www.tabijiapp.com/api/poi/all', { signal: acPoi.signal }),
            poiEnv,
            ctx
        )
        expect(poiReceivedSignal).toBeDefined()
        expect(poiRes.status).toBe(499)

        // 2-5. Upstream routes: Geocode, Media-Proxy, Route, General SSE Proxy
        const routes: Array<{ label: string; url: string; method: string; body?: string }> = [
            {
                label: 'geocode',
                url: 'https://www.tabijiapp.com/api/geocode/search',
                method: 'POST',
                body: JSON.stringify({ query: 'Tokyo Tower' }),
            },
            {
                label: 'media-proxy',
                url: 'https://www.tabijiapp.com/api/poi/media-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fa.jpg',
                method: 'GET',
            },
            {
                label: 'route',
                url: 'https://www.tabijiapp.com/api/route',
                method: 'POST',
                body: JSON.stringify({
                    mode: 'walk',
                    stops: [
                        { lat: 25.033, lng: 121.565 },
                        { lat: 25.04, lng: 121.57 },
                    ],
                }),
            },
            {
                label: 'chat-stream',
                url: 'https://www.tabijiapp.com/api/chat/stream',
                method: 'POST',
                body: JSON.stringify({ message: 'hi' }),
            },
        ]

        for (const r of routes) {
            const ac = new AbortController()
            let fetchCalls = 0
            let receivedSignal: AbortSignal | null | undefined = null

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
                fetchCalls += 1
                receivedSignal = init?.signal
                ac.abort()
                throw new DOMException('Client disconnected', 'AbortError')
            })

            const req = new Request(r.url, {
                method: r.method,
                headers: r.body ? { 'Content-Type': 'application/json' } : undefined,
                body: r.body,
                signal: ac.signal,
            })
            const resp = await edgeShield.fetch(req, {}, ctx)
            expect(receivedSignal, `${r.label} missing signal forwarding`).toBeDefined()
            expect(fetchCalls, `${r.label} fell through and issued duplicate upstream fetch`).toBe(1)
            expect(resp.status, `${r.label} must return 499 on abort, got ${resp.status}`).toBe(499)
        }

        // 6. R3 regression: mid-body cloneResp.json() abort in geocode/route & post-fetch abort in POI_SERVICE MUST return 499
        for (const bodyRoute of [
            {
                url: 'https://www.tabijiapp.com/api/geocode/search',
                body: JSON.stringify({ query: 'Tokyo' }),
            },
            {
                url: 'https://www.tabijiapp.com/api/route',
                body: JSON.stringify({
                    mode: 'walk',
                    stops: [
                        { lat: 25.033, lng: 121.565 },
                        { lat: 25.04, lng: 121.57 },
                    ],
                }),
            },
        ]) {
            const acBody = new AbortController()
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
                ok: true,
                status: 200,
                headers: new Headers({ 'Content-Type': 'application/json' }),
                body: null,
                clone: () => ({
                    json: async () => {
                        acBody.abort()
                        throw new DOMException('Aborted body read', 'AbortError')
                    },
                }),
            } as unknown as Response)
            const bodyAbortResp = await edgeShield.fetch(
                new Request(bodyRoute.url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: bodyRoute.body,
                    signal: acBody.signal,
                }),
                {},
                ctx
            )
            expect(bodyAbortResp.status).toBe(499)
        }

        const acPoi500 = new AbortController()
        const poi500Res = await edgeShield.fetch(
            new Request('https://www.tabijiapp.com/api/poi/all', { signal: acPoi500.signal }),
            {
                POI_SERVICE: {
                    fetch: vi.fn(async () => {
                        acPoi500.abort()
                        return new Response('cancelled', { status: 500 })
                    }),
                },
            },
            ctx
        )
        expect(poi500Res.status).toBe(499)
    })
})

describe('Wave 1 (REL-2): Cloudflare Search-Proxy Bearer/v2/Budget/Cooldown', () => {
    const parseRequestUrl = (input: RequestInfo | URL): URL => {
        if (input instanceof URL) return input
        if (typeof input === 'string') return new URL(input)
        return new URL(input.url)
    }
    const isHttpsHost = (parsed: URL, host: string): boolean =>
        parsed.protocol === 'https:' && parsed.hostname === host

    beforeEach(() => {
        vi.restoreAllMocks()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('runs DDG+RSS first, falls back to Tavily (Authorization Bearer) -> Firecrawl (/v2/search data.data.web), enforces <=3800ms budget & 429 cooldown with 0 leaked timers', async () => {
        const mod = await import('../../cloudflare/search-proxy/worker.js')
        expect(typeof mod.__resetProviderCooldownsForTesting).toBe('function')
        mod.__resetProviderCooldownsForTesting()

        const seenCalls: Array<{
            url: string
            protocol: string
            hostname: string
            auth: string | null
            body: string | null
        }> = []

        // Scenario 1: DDG returns 202 + RSS returns empty -> Tavily called with Authorization: Bearer (NO api_key in body)
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const parsed = parseRequestUrl(input)
            const hdrs = new Headers(init?.headers)
            seenCalls.push({
                url: parsed.href,
                protocol: parsed.protocol,
                hostname: parsed.hostname,
                auth: hdrs.get('Authorization'),
                body: typeof init?.body === 'string' ? init.body : null,
            })
            if (isHttpsHost(parsed, 'lite.duckduckgo.com')) {
                return new Response('CAPTCHA', { status: 202 })
            }
            if (isHttpsHost(parsed, 'news.google.com')) {
                return new Response('<rss><channel></channel></rss>', { status: 200 })
            }
            if (isHttpsHost(parsed, 'api.tavily.com') && parsed.pathname === '/search') {
                return new Response(
                    JSON.stringify({
                        results: [
                            { title: 'Bad Scheme', content: 'reject me', url: 'httpjavascript:alert(1)' },
                            { title: 'Taipei Cafe 2026', content: 'Best new coffee', url: 'https://example.tw/cafe' },
                        ],
                    }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 404 })
        })

        const res1 = await mod.default.fetch(
            new Request('https://search-proxy.local/search?q=Taipei%20Cafe%202026&limit=3', {
                headers: { 'x-tabidachi-key': 'sec' },
            }),
            { PROXY_SECRET: 'sec', TAVILY_API_KEY: 'tvly-test-key', FIRECRAWL_API_KEY: 'fc-test-key' },
            {}
        )
        const json1 = await res1.json()
        expect(json1.source).toBe('tavily')
        expect(json1.results).toHaveLength(1)

        // Order proof: DDG ran BEFORE Tavily
        const ddgIdx = seenCalls.findIndex((c) => c.protocol === 'https:' && c.hostname === 'lite.duckduckgo.com')
        const tavIdx = seenCalls.findIndex((c) => c.protocol === 'https:' && c.hostname === 'api.tavily.com')
        expect(ddgIdx).toBeGreaterThanOrEqual(0)
        expect(tavIdx).toBeGreaterThan(ddgIdx)
        expect(seenCalls[tavIdx].auth).toBe('Bearer tvly-test-key')
        expect(seenCalls[tavIdx].body).not.toContain('api_key')

        // Scenario 2: Tavily returns 429 -> cooldown recorded -> falls back to Firecrawl /v2/search reading data.data.web
        let tavilyCount = 0
        const firecrawlUrls: string[] = []
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const parsed = parseRequestUrl(input)
            if (isHttpsHost(parsed, 'lite.duckduckgo.com')) return new Response('', { status: 202 })
            if (isHttpsHost(parsed, 'news.google.com')) return new Response('<rss><channel></channel></rss>', { status: 200 })
            if (isHttpsHost(parsed, 'api.tavily.com')) {
                tavilyCount += 1
                return new Response('rate limited', { status: 429 })
            }
            if (isHttpsHost(parsed, 'api.firecrawl.dev')) {
                firecrawlUrls.push(parsed.href)
                return new Response(
                    JSON.stringify({
                        success: true,
                        data: {
                            web: [
                                { title: 'Firecrawl V2 Result', description: 'V2 snippet', url: 'https://example.tw/fc' },
                            ],
                        },
                    }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 404 })
        })

        const res2 = await mod.default.fetch(
            new Request('https://search-proxy.local/search?q=Taipei%20Cafe%202026&limit=3', {
                headers: { 'x-tabidachi-key': 'sec' },
            }),
            { PROXY_SECRET: 'sec', TAVILY_API_KEY: 'tvly-test-key', FIRECRAWL_API_KEY: 'fc-test-key' },
            {}
        )
        const json2 = await res2.json()
        expect(json2.source).toBe('firecrawl')
        expect(json2.results[0].url).toBe('https://example.tw/fc')
        expect(firecrawlUrls[0]).toBe('https://api.firecrawl.dev/v2/search')
        expect(tavilyCount).toBe(1)

        // Scenario 3: Immediate next request MUST skip Tavily because of 429 cooldown
        const res3 = await mod.default.fetch(
            new Request('https://search-proxy.local/search?q=Taipei%20Cafe%202026&limit=3', {
                headers: { 'x-tabidachi-key': 'sec' },
            }),
            { PROXY_SECRET: 'sec', TAVILY_API_KEY: 'tvly-test-key', FIRECRAWL_API_KEY: 'fc-test-key' },
            {}
        )
        const json3 = await res3.json()
        expect(json3.source).toBe('firecrawl')
        expect(tavilyCount).toBe(1) // Still 1! Skipped via cooldown!

        mod.__resetProviderCooldownsForTesting()
    })

    it('enforces shared <=3800ms budget without timer leaks when DDG+RSS and Tavily are slow', async () => {
        const mod = await import('../../cloudflare/search-proxy/worker.js')
        mod.__resetProviderCooldownsForTesting()

        const makeBarrier = () => {
            let resolve!: () => void
            const promise = new Promise<void>((r) => {
                resolve = r
            })
            return { promise, resolve }
        }

        vi.useFakeTimers()
        const ddgStart = makeBarrier()
        const rssStart = makeBarrier()
        const tavilyStart = makeBarrier()
        let firecrawlCalled = false

        vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
            const parsed = parseRequestUrl(input)
            if (isHttpsHost(parsed, 'lite.duckduckgo.com')) ddgStart.resolve()
            if (isHttpsHost(parsed, 'news.google.com')) rssStart.resolve()
            if (isHttpsHost(parsed, 'api.tavily.com')) tavilyStart.resolve()
            if (isHttpsHost(parsed, 'api.firecrawl.dev')) firecrawlCalled = true
            return new Promise<Response>((_, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    reject(new DOMException('Aborted', 'AbortError'))
                })
            })
        })

        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const start = Date.now()
        const p = mod.default.fetch(
            new Request('https://search-proxy.local/search?q=Taipei%202026&limit=3', {
                headers: { 'x-tabidachi-key': 'sec' },
            }),
            { PROXY_SECRET: 'sec', TAVILY_API_KEY: 'tvly-slow', FIRECRAWL_API_KEY: 'fc-slow' },
            {}
        )
        await Promise.all([ddgStart.promise, rssStart.promise])
        // DDG times out at 1600ms, RSS times out at 1800ms
        await vi.advanceTimersByTimeAsync(1850)
        await tavilyStart.promise
        // Tavily times out at 1500ms (total 3350ms), leaving ~450ms for Firecrawl (aborted cleanly <=3800ms)
        await vi.advanceTimersByTimeAsync(2100)
        const res = await p
        const elapsed = Date.now() - start
        const body = await res.json()

        expect(body.source).toBe('none')
        expect(elapsed).toBeLessThanOrEqual(4000)
        expect(vi.getTimerCount()).toBe(0)
        expect(firecrawlCalled).toBe(true)
        // Telemetry parity: DDG timeout MUST report ddgStatus=timeout (NOT ddgStatus=error)
        const warnText = warnSpy.mock.calls.map((c) => String(c[0])).join('\n')
        expect(warnText).toContain('ddgStatus=timeout')
        mod.__resetProviderCooldownsForTesting()
    })

    it('keeps timeout armed across slow response body reads (resp.text/resp.json) with 0 leaked timers', async () => {
        const mod = await import('../../cloudflare/search-proxy/worker.js')
        mod.__resetProviderCooldownsForTesting()

        let resolveBodyReadStart!: () => void
        const bodyReadStarted = new Promise<void>((r) => {
            resolveBodyReadStart = r
        })

        vi.useFakeTimers()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const parsed = parseRequestUrl(input)
            if (isHttpsHost(parsed, 'lite.duckduckgo.com')) {
                // Headers arrive immediately (200 OK), but resp.text() hangs until signal aborts!
                return {
                    status: 200,
                    ok: true,
                    text: () => {
                        resolveBodyReadStart()
                        return new Promise<string>((_, reject) => {
                            if (init?.signal?.aborted) {
                                reject(init.signal.reason || new DOMException('Timed out', 'TimeoutError'))
                                return
                            }
                            init?.signal?.addEventListener('abort', () => {
                                reject(init.signal?.reason || new DOMException('Timed out', 'TimeoutError'))
                            })
                        })
                    },
                } as unknown as Response
            }
            if (isHttpsHost(parsed, 'news.google.com')) {
                return new Response('<rss><channel></channel></rss>', { status: 200 })
            }
            if (isHttpsHost(parsed, 'api.tavily.com')) {
                return new Response(
                    JSON.stringify({
                        results: [{ title: 'Tavily Rescue', content: 'Body stall recovered', url: 'https://example.tw/ok' }],
                    }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 404 })
        })

        const p = mod.default.fetch(
            new Request('https://search-proxy.local/search?q=Taipei%202026&limit=3', {
                headers: { 'x-tabidachi-key': 'sec' },
            }),
            { PROXY_SECRET: 'sec', TAVILY_API_KEY: 'tvly-body-stall' },
            {}
        )
        await bodyReadStarted
        await vi.advanceTimersByTimeAsync(1700)
        const res = await p
        const json = await res.json()
        expect(json.source).toBe('tavily')
        expect(json.results[0].url).toBe('https://example.tw/ok')
        expect(vi.getTimerCount()).toBe(0)
        mod.__resetProviderCooldownsForTesting()
    })

    it('reports ddgStatus=timeout when HTTP 200 headers arrive but body read stalls until timeout', async () => {
        const mod = await import('../../cloudflare/search-proxy/worker.js')
        mod.__resetProviderCooldownsForTesting()

        let resolveBodyReadStart!: () => void
        const bodyReadStarted = new Promise<void>((r) => {
            resolveBodyReadStart = r
        })

        vi.useFakeTimers()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const parsed = parseRequestUrl(input)
            if (isHttpsHost(parsed, 'lite.duckduckgo.com')) {
                return {
                    status: 200,
                    ok: true,
                    text: () => {
                        resolveBodyReadStart()
                        return new Promise<string>((_, reject) => {
                            if (init?.signal?.aborted) {
                                reject(init.signal.reason || new DOMException('Timed out', 'TimeoutError'))
                                return
                            }
                            init?.signal?.addEventListener('abort', () => {
                                reject(init.signal?.reason || new DOMException('Timed out', 'TimeoutError'))
                            })
                        })
                    },
                } as unknown as Response
            }
            if (isHttpsHost(parsed, 'news.google.com')) {
                return new Response('<rss><channel></channel></rss>', { status: 200 })
            }
            return new Response('{}', { status: 404 })
        })

        const p = mod.default.fetch(
            new Request('https://search-proxy.local/search?q=Taipei%202026&limit=3', {
                headers: { 'x-tabidachi-key': 'sec' },
            }),
            { PROXY_SECRET: 'sec' },
            {}
        )
        await bodyReadStarted
        await vi.advanceTimersByTimeAsync(2600)
        const res = await p
        const json = await res.json()
        expect(json.source).toBe('none')
        expect(vi.getTimerCount()).toBe(0)
        const warnText = warnSpy.mock.calls.map((c) => String(c[0])).join('\n')
        expect(warnText).toContain('ddgStatus=timeout')
        mod.__resetProviderCooldownsForTesting()
    })
})

describe('Wave 1 (REL-1): consumeTripStream reader.cancel() in finally', () => {
    it('cancels ReadableStreamDefaultReader when stream errors mid-read', async () => {
        const cancelSpy = vi.fn(async () => undefined)
        const readSpy = vi
            .fn()
            .mockResolvedValueOnce({
                done: false,
                value: new TextEncoder().encode('event: error\ndata: {"detail":"boom","status_code":503}\n\n'),
            })
            .mockResolvedValue({ done: true, value: undefined })

        const fakeResp = {
            body: {
                getReader: () => ({
                    read: readSpy,
                    cancel: cancelSpy,
                }),
            },
        } as unknown as Response

        await expect(consumeTripStream(fakeResp)).rejects.toThrow('boom')
        expect(cancelSpy).toHaveBeenCalledTimes(1)
    })
})

describe('Wave 2 (PERF-1): useTripDetail cold-start single-fetch dedupe', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('triggers only 1 GET /api/trips/{id} across initial mount and +3500ms preheat mount', async () => {
        __resetTripDetailMutateMapForTesting()

        vi.useFakeTimers({ shouldAdvanceTime: true })
        let fetchCount = 0
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            if (String(input).includes('/api/trips/11111111-1111-4111-8111-111111111111')) {
                fetchCount += 1
                return new Response(
                    JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', title: 'Taipei', days: [] }),
                    { status: 200 }
                )
            }
            return new Response('{}', { status: 200 })
        }) as unknown as typeof fetch

        const Sub = () => {
            useTripDetail('11111111-1111-4111-8111-111111111111', 'aaaa1111-2222-4333-8444-555555555555')
            return null
        }

        const Harness = ({ preheat }: { preheat: boolean }) => (
            <SWRConfig value={{ provider: () => new Map() }}>
                <Sub />
                <Sub />
                {preheat ? (
                    <>
                        <Sub />
                        <Sub />
                    </>
                ) : null}
            </SWRConfig>
        )

        const { rerender } = render(<Harness preheat={false} />)
        await waitFor(() => {
            expect(fetchCount).toBe(1)
        })

        // Simulate AppShell stealth preheat at +3500ms (inside 8000ms dedupingInterval)
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3500)
        })
        rerender(<Harness preheat={true} />)
        await act(async () => {
            await vi.advanceTimersByTimeAsync(200)
        })

        expect(fetchCount).toBe(1)
    })
})

describe('Wave 1 (REL-1): TripDialogs AbortController & Mantis Block G Behavioral Proof', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    it('aborts generateTripStream when dialog closes and NEVER falls back to sync generateTrip (Mantis Block G), while preserving sync fallback on real 503', async () => {
        let capturedSignal: AbortSignal | undefined
        const streamSpy = vi.spyOn(aiApi, 'generateTripStream').mockImplementation(async (params) => {
            capturedSignal = params.signal
            return await new Promise((_, reject) => {
                params.signal?.addEventListener('abort', () => {
                    reject(new DOMException('The user aborted a request.', 'AbortError'))
                })
            })
        })
        const syncSpy = vi.spyOn(aiApi, 'generateTrip').mockResolvedValue({
            title: 'Fallback Taipei Trip',
            items: [{ day: 1, place: 'Taipei 101' }],
        })
        const toastErrSpy = vi.spyOn(toast, 'error').mockImplementation(() => '' as unknown as string | number)

        // 1. Mantis Block G Negative Control: closing modal aborts signal, NEVER triggers sync generateTrip, zero error toast
        const { rerender, unmount } = render(
            <LanguageProvider>
                <CreateTripModal
                    isOpen={true}
                    onOpenChange={vi.fn()}
                    userId="aaaa1111-2222-4333-8444-555555555555"
                    onSuccess={vi.fn()}
                    initialPrompt="3 Day Taipei Coffee Tour"
                    hideTrigger={true}
                />
            </LanguageProvider>
        )

        const generateBtn = await screen.findByRole('button', { name: /開始 AI 規劃|Start AI Planning/i })
        fireEvent.click(generateBtn)

        await waitFor(() => {
            expect(streamSpy).toHaveBeenCalledTimes(1)
        })
        expect(capturedSignal).toBeDefined()
        expect(capturedSignal?.aborted).toBe(false)

        // Close modal mid-stream -> must abort signal and suppress sync fallback
        rerender(
            <LanguageProvider>
                <CreateTripModal
                    isOpen={false}
                    onOpenChange={vi.fn()}
                    userId="aaaa1111-2222-4333-8444-555555555555"
                    onSuccess={vi.fn()}
                    initialPrompt="3 Day Taipei Coffee Tour"
                    hideTrigger={true}
                />
            </LanguageProvider>
        )

        await waitFor(() => {
            expect(capturedSignal?.aborted).toBe(true)
        })
        await act(async () => {
            await Promise.resolve()
            await Promise.resolve()
        })
        expect(syncSpy).not.toHaveBeenCalled()
        expect(toastErrSpy).not.toHaveBeenCalled()
        unmount()

        // 2. Benign Control: genuine non-abort 503 stream failure DOES fall back to sync aiApi.generateTrip (with signal forwarded!)
        streamSpy.mockRejectedValueOnce(Object.assign(new Error('Upstream 503'), { status: 503 }))
        let syncSignal: AbortSignal | undefined
        syncSpy.mockImplementationOnce(async (params) => {
            syncSignal = params.signal
            return { title: 'Recovered Taipei Trip', items: [{ day: 1, place: 'Dadaocheng' }] }
        })

        const view2 = render(
            <LanguageProvider>
                <CreateTripModal
                    isOpen={true}
                    onOpenChange={vi.fn()}
                    userId="aaaa1111-2222-4333-8444-555555555555"
                    onSuccess={vi.fn()}
                    initialPrompt="3 Day Taipei Coffee Tour"
                    hideTrigger={true}
                />
            </LanguageProvider>
        )
        const generateBtn2 = await screen.findByRole('button', { name: /開始 AI 規劃|Start AI Planning/i })
        fireEvent.click(generateBtn2)

        await waitFor(() => {
            expect(syncSpy).toHaveBeenCalledTimes(1)
        })
        expect(syncSignal).toBeDefined()
        view2.unmount()
    })
})

