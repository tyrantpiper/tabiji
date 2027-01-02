import { describe, it, expect, vi } from 'vitest'
import worker from '../../cloudflare/holidays-static/worker.js'

const SAMPLE_JP_2026 = JSON.stringify({
    year: 2026,
    country: 'JP',
    subdiv: null,
    supported: true,
    source: 'python-holidays',
    holidays: [
        {
            date: '2026-05-03',
            local_name: '憲法記念日',
            name: 'Constitution Day',
            display_name_zh: '憲法記念日',
            display_name_en: 'Constitution Day',
            is_global: true,
        },
    ],
})

const SAMPLE_GB_SCT_2026 = JSON.stringify({
    year: 2026,
    country: 'GB',
    subdiv: 'SCT',
    supported: true,
    source: 'python-holidays',
    holidays: [
        {
            date: '2026-11-30',
            local_name: "Saint Andrew's Day",
            name: "Saint Andrew's Day",
            display_name_zh: '聖安德魯日',
            display_name_en: "Saint Andrew's Day",
            is_global: false,
        },
    ],
})

function makeAssetsEnv(files: Record<string, string>) {
    const fetchMock = vi.fn(async (req: Request) => {
        const url = new URL(req.url)
        const content = files[url.pathname]
        if (content !== undefined) {
            // Simulate CF ASSETS.fetch returning bare response without _headers applied
            return new Response(content, { status: 200 })
        }
        return new Response('Not Found', { status: 404 })
    })
    return { ASSETS: { fetch: fetchMock }, fetchMock }
}

describe('Cloudflare holidays-static Worker', () => {
    it('rejects non-GET/HEAD/OPTIONS methods with 405 and Allow header', async () => {
        const { ASSETS } = makeAssetsEnv({})
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
            const req = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json', { method })
            const res = await worker.fetch(req, { ASSETS })
            expect(res.status).toBe(405)
            expect(res.headers.get('Allow')).toBe('GET, HEAD, OPTIONS')
            expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
        }
    })

    it('handles OPTIONS dynamic CORS for allowed origins without Allow-Credentials', async () => {
        const { ASSETS } = makeAssetsEnv({})
        const allowedReq = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json', {
            method: 'OPTIONS',
            headers: { Origin: 'https://www.tabijiapp.com' },
        })
        const allowedRes = await worker.fetch(allowedReq, { ASSETS })
        expect(allowedRes.status).toBe(204)
        expect(allowedRes.headers.get('Access-Control-Allow-Origin')).toBe('https://www.tabijiapp.com')
        expect(allowedRes.headers.get('Vary')).toBe('Origin')
        expect(allowedRes.headers.get('Access-Control-Allow-Credentials')).toBeNull()

        const blockedReq = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json', {
            method: 'OPTIONS',
            headers: { Origin: 'https://evil.example' },
        })
        const blockedRes = await worker.fetch(blockedReq, { ASSETS })
        expect(blockedRes.status).toBe(204)
        expect(blockedRes.headers.get('Access-Control-Allow-Origin')).toBeNull()
        expect(blockedRes.headers.get('Access-Control-Allow-Credentials')).toBeNull()

        // Benign Next.js local dev origin stays allowed
        const local3000Req = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json', {
            method: 'OPTIONS',
            headers: { Origin: 'http://localhost:3000' },
        })
        const local3000Res = await worker.fetch(local3000Req, { ASSETS })
        expect(local3000Res.status).toBe(204)
        expect(local3000Res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3000')
        expect(local3000Res.headers.get('Access-Control-Allow-Credentials')).toBeNull()

        // Retired Vite origin http://localhost:5173 must be rejected on both OPTIONS and GET
        const viteOptionsReq = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json', {
            method: 'OPTIONS',
            headers: { Origin: 'http://localhost:5173' },
        })
        const viteOptionsRes = await worker.fetch(viteOptionsReq, { ASSETS })
        expect(viteOptionsRes.status).toBe(204)
        expect(viteOptionsRes.headers.get('Access-Control-Allow-Origin')).toBeNull()
        expect(viteOptionsRes.headers.get('Access-Control-Allow-Credentials')).toBeNull()

        const { ASSETS: jpAssets } = makeAssetsEnv({
            '/api/travel-data/holidays/2026/JP.json': SAMPLE_JP_2026,
        })
        const viteGetReq = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/jp', {
            headers: { Origin: 'http://localhost:5173' },
        })
        const viteGetRes = await worker.fetch(viteGetReq, { ASSETS: jpAssets })
        expect(viteGetRes.status).toBe(200)
        expect(viteGetRes.headers.get('Access-Control-Allow-Origin')).toBeNull()
        expect(viteGetRes.headers.get('Access-Control-Allow-Credentials')).toBeNull()
    })

    it('normalizes lowercase, extensionless, and ?subdiv= paths via ASSETS.fetch and sets explicit headers', async () => {
        const { ASSETS, fetchMock } = makeAssetsEnv({
            '/api/travel-data/holidays/2026/JP.json': SAMPLE_JP_2026,
            '/api/travel-data/holidays/2026/GB-SCT.json': SAMPLE_GB_SCT_2026,
        })

        // Lowercase + extensionless
        const req1 = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/jp', {
            headers: { Origin: 'https://tabijiapp.com' },
        })
        const res1 = await worker.fetch(req1, { ASSETS })
        expect(res1.status).toBe(200)
        expect(res1.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
        expect(res1.headers.get('Cache-Control')).toBe('public, max-age=2592000, s-maxage=2592000')
        expect(res1.headers.get('X-Content-Type-Options')).toBe('nosniff')
        expect(res1.headers.get('X-Holiday-Source')).toBe('cf-static-assets')
        expect(res1.headers.get('Access-Control-Allow-Origin')).toBe('https://tabijiapp.com')
        expect(res1.headers.get('Access-Control-Allow-Credentials')).toBeNull()
        const body1 = await res1.json()
        expect(body1.country).toBe('JP')
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect((fetchMock.mock.calls[0][0] as Request).url).toBe(
            'https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json'
        )

        // Query subdiv normalization: /2026/GB?subdiv=SCT -> /2026/GB-SCT.json
        const req2 = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/GB?subdiv=sct')
        const res2 = await worker.fetch(req2, { ASSETS })
        expect(res2.status).toBe(200)
        expect(res2.headers.get('X-Holiday-Source')).toBe('cf-static-assets')
        const body2 = await res2.json()
        expect(body2.subdiv).toBe('SCT')

        // HEAD returns null body with identical headers
        const headReq = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/jp.json', {
            method: 'HEAD',
        })
        const headRes = await worker.fetch(headReq, { ASSETS })
        expect(headRes.status).toBe(200)
        expect(headRes.headers.get('X-Holiday-Source')).toBe('cf-static-assets')
        expect(headRes.headers.get('Vary')).toBe('Origin')
        expect(await headRes.text()).toBe('')
    })

    it('returns 503 with Cache-Control: no-store on transient ASSETS 5xx or thrown error (never poisons cache with 200 supported=false)', async () => {
        const failing500Assets = {
            fetch: vi.fn(async () => new Response('Internal Error', { status: 500 })),
        }
        const res500 = await worker.fetch(
            new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/jp'),
            { ASSETS: failing500Assets }
        )
        expect(res500.status).toBe(503)
        expect(res500.headers.get('Cache-Control')).toBe('no-store')
        expect(res500.headers.get('Vary')).toBe('Origin')

        const throwingAssets = {
            fetch: vi.fn(async () => {
                throw new Error('Transient asset runtime failure')
            }),
        }
        const resThrow = await worker.fetch(
            new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/jp'),
            { ASSETS: throwingAssets }
        )
        expect(resThrow.status).toBe(503)
        expect(resThrow.headers.get('Cache-Control')).toBe('no-store')
    })

    it.each([
        '/api/travel-data/holidays/1999/JP.json',
        '/api/travel-data/holidays/2099/JP.json',
        '/api/travel-data/holidays/abc/JP.json',
        '/api/travel-data/holidays/2026/JPN.json',
        '/api/travel-data/holidays/2026/1A.json',
        '/api/travel-data/holidays/2026/JP.xml',
        '/api/travel-data/holidays/2026/..%2Fsecret',
        '/api/travel-data/holidays/2026/GB-SCT?subdiv=ENG',
        '/api/travel-data/holidays/2026/GB?subdiv=BAD!SUB',
        '/api/travel-data/holidays/2026/JP/extra',
        `/api/travel-data/holidays/2026/${'A'.repeat(120)}.json`,
    ])('rejects invalid path %s with 400', async (invalidPath) => {
        const { ASSETS } = makeAssetsEnv({})
        const req = new Request(`https://www.tabijiapp.com${invalidPath}`)
        const res = await worker.fetch(req, { ASSETS })
        expect(res.status).toBe(400)
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    })

    it('returns 200 supported=false with 1d cache for valid unsupported 2-letter code or subdiv', async () => {
        const { ASSETS } = makeAssetsEnv({})
        const resXX = await worker.fetch(
            new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/XX.json'),
            { ASSETS }
        )
        expect(resXX.status).toBe(200)
        expect(resXX.headers.get('Cache-Control')).toBe('public, max-age=86400, s-maxage=86400')
        expect(resXX.headers.get('X-Holiday-Source')).toBe('cf-worker-fallback')
        expect(await resXX.json()).toEqual({
            year: 2026,
            country: 'XX',
            subdiv: null,
            supported: false,
            source: 'python-holidays',
            holidays: [],
        })

        const resGbInvalid = await worker.fetch(
            new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/GB-INVALID.json'),
            { ASSETS }
        )
        expect(resGbInvalid.status).toBe(200)
        expect(await resGbInvalid.json()).toMatchObject({
            year: 2026,
            country: 'GB',
            subdiv: 'INVALID',
            supported: false,
            holidays: [],
        })
    })

    it('returns HTTP 499 when client aborts before or during ASSETS.fetch', async () => {
        const preAborted = new AbortController()
        preAborted.abort()
        const req1 = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/JP.json', {
            signal: preAborted.signal,
        })
        const res1 = await worker.fetch(req1, { ASSETS: { fetch: vi.fn() } })
        expect(res1.status).toBe(499)

        const abortingAssets = {
            fetch: vi.fn(async () => {
                const err = new Error('Aborted')
                err.name = 'AbortError'
                throw err
            }),
        }
        const req2 = new Request('https://www.tabijiapp.com/api/travel-data/holidays/2026/jp')
        const res2 = await worker.fetch(req2, { ASSETS: abortingAssets })
        expect(res2.status).toBe(499)
    })
})
