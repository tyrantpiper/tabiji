/**
 * Wave 2 Track C & Track D — Auth Cooldown, Scoped Refresh & Frontend Hygiene Sentinel (Mantis Block G)
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import React from 'react'

function createMockJwt(payload: Record<string, unknown>): string {
    const b64 = (obj: unknown) =>
        Buffer.from(JSON.stringify(obj))
            .toString('base64')
            .replace(/=/g, '')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
    return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.sig`
}

describe('Wave 2 Track C-1: Token-Bound 200-Only Vault Sync Cooldown & Visibility Guard', () => {
    let mockStorage: Record<string, string>
    let originalFetch: typeof globalThis.fetch
    let originalVisDesc: PropertyDescriptor | undefined

    beforeEach(async () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-12-03T12:00:00Z'))
        originalFetch = globalThis.fetch
        originalVisDesc = Object.getOwnPropertyDescriptor(document, 'visibilityState')
        mockStorage = {}
        vi.stubGlobal('localStorage', {
            getItem: vi.fn((k: string) => mockStorage[k] ?? null),
            setItem: vi.fn((k: string, v: string) => { mockStorage[k] = String(v) }),
            removeItem: vi.fn((k: string) => { delete mockStorage[k] }),
            clear: vi.fn(() => { mockStorage = {} }),
        })
        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
        const auth = await import('@/lib/auth-session')
        auth.__resetExchangeFailedForTesting()
    })

    afterEach(async () => {
        vi.useRealTimers()
        globalThis.fetch = originalFetch
        if (originalVisDesc) {
            Object.defineProperty(document, 'visibilityState', originalVisDesc)
        } else {
            Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
        }
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('blocks credential sync when document.visibilityState is hidden (screen-lock)', async () => {
        const auth = await import('@/lib/auth-session')
        const futureExp = Math.floor(Date.now() / 1000) + 86400
        mockStorage['user_uuid'] = '11111111-1111-4111-8111-111111111111'
        mockStorage['user_nickname'] = 'Ryan'
        mockStorage['tabiji_session_token'] = createMockJwt({ sub: mockStorage['user_uuid'], exp: futureExp })

        const fetchSpy = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ recovery_key: 'tbj_rec_12345678_0123456789abcdef0123456789abcdef' }), { status: 200 }),
        )
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
        const cleanup = auth.initSessionLifecycleListener()
        try {
            document.dispatchEvent(new Event('visibilitychange'))
            await Promise.resolve()
            expect(fetchSpy).not.toHaveBeenCalled()

            // Transition to visible -> triggers exactly once
            Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
            document.dispatchEvent(new Event('visibilitychange'))
            await Promise.resolve()
            await Promise.resolve()
            expect(fetchSpy).toHaveBeenCalledTimes(1)
        } finally {
            cleanup()
        }
    })

    it('enforces 5-min token-bound cooldown ONLY after HTTP 200, deduplicates in-flight, allows force:true and token change', async () => {
        const auth = await import('@/lib/auth-session')
        const futureExp = Math.floor(Date.now() / 1000) + 86400
        const tokenA = createMockJwt({ sub: 'user-a', exp: futureExp })
        const tokenB = createMockJwt({ sub: 'user-b', exp: futureExp })
        const recKeyA = 'tbj_rec_aaaaaaaa_0123456789abcdef0123456789abcdef'
        const recKeyB = 'tbj_rec_bbbbbbbb_0123456789abcdef0123456789abcdef'

        mockStorage['tabiji_session_token'] = tokenA

        // 1. Non-200 (500) must NOT lock cooldown
        const fetchSpy = vi.fn()
            .mockResolvedValueOnce(new Response('err', { status: 500 }))
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: recKeyA }), { status: 200 }))
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: recKeyA }), { status: 200 }))
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: recKeyB }), { status: 200 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        const failedRes = await auth.fetchLatestRecoveryKey()
        expect(failedRes).toBeNull()
        expect(fetchSpy).toHaveBeenCalledTimes(1)

        // 2. Concurrent same-token calls deduplicate via singleflight, then 200 sets 5-min cooldown
        const [r1, r2] = await Promise.all([
            auth.fetchLatestRecoveryKey(),
            auth.fetchLatestRecoveryKey(),
        ])
        expect(r1).toBe(recKeyA)
        expect(r2).toBe(recKeyA)
        expect(fetchSpy).toHaveBeenCalledTimes(2)

        // 3. Within 5 min for same token -> returns cached without network fetch
        vi.advanceTimersByTime(60_000)
        const cached = await auth.fetchLatestRecoveryKey()
        expect(cached).toBe(recKeyA)
        expect(fetchSpy).toHaveBeenCalledTimes(2)

        // 4. force: true bypasses 5-min cooldown immediately (for CREDENTIAL_ROTATED)
        const forced = await auth.fetchLatestRecoveryKey({ force: true })
        expect(forced).toBe(recKeyA)
        expect(fetchSpy).toHaveBeenCalledTimes(3)

        // 5. Token change immediately invalidates cooldown
        mockStorage['tabiji_session_token'] = tokenB
        const switched = await auth.fetchLatestRecoveryKey()
        expect(switched).toBe(recKeyB)
        expect(fetchSpy).toHaveBeenCalledTimes(4)
    })

    it('resets vault sync cooldown on resetAndStartFreshSession and exports __resetVaultSyncStateForTesting', async () => {
        const auth = await import('@/lib/auth-session')
        expect(typeof auth.__resetVaultSyncStateForTesting).toBe('function')

        const futureExp = Math.floor(Date.now() / 1000) + 86400
        const tokenA = createMockJwt({ sub: 'user-a', exp: futureExp })
        mockStorage['tabiji_session_token'] = tokenA

        const fetchSpy = vi.fn().mockImplementation(async (url: string | URL | Request) => {
            if (String(url).includes('/api/auth/session')) {
                return new Response(JSON.stringify({ access_token: tokenA, user_id: 'user-a', recovery_key: 'tbj_rec_11111111_0123456789abcdef0123456789abcdef' }), { status: 200 })
            }
            return new Response(JSON.stringify({ recovery_key: 'tbj_rec_11111111_0123456789abcdef0123456789abcdef' }), { status: 200 })
        })
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        await auth.fetchLatestRecoveryKey()
        expect(fetchSpy).toHaveBeenCalledTimes(1)

        // Reset session clears vault sync cooldown even if next call uses a token
        await auth.resetAndStartFreshSession()
        await auth.fetchLatestRecoveryKey()
        // 1 initial credential + 1 /api/auth/session + 1 post-reset credential = 3
        expect(fetchSpy).toHaveBeenCalledTimes(3)
    })

    it('drops stale in-flight credential responses after logout (null token) or newer { force: true } sync', async () => {
        const auth = await import('@/lib/auth-session')
        const futureExp = Math.floor(Date.now() / 1000) + 86400
        const tokenA = createMockJwt({ sub: 'user-race', exp: futureExp })
        const oldKey = 'tbj_rec_11111111_0123456789abcdef0123456789abcdef'
        const rotatedKey = 'tbj_rec_22222222_fedcba9876543210fedcba9876543210'

        mockStorage['tabiji_session_token'] = tokenA

        let resolveSlowNormal!: (res: Response) => void
        let resolveFastForced!: (res: Response) => void
        const fetchSpy = vi.fn()
            .mockImplementationOnce(() => new Promise<Response>((r) => { resolveSlowNormal = r }))
            .mockImplementationOnce(() => new Promise<Response>((r) => { resolveFastForced = r }))
            .mockImplementationOnce(() => new Promise<Response>((r) => { resolveSlowNormal = r }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        // 1. Normal sync starts, then CREDENTIAL_ROTATED triggers forced sync that finishes first
        const pNormal = auth.fetchLatestRecoveryKey()
        const pForced = auth.fetchLatestRecoveryKey({ force: true })

        resolveFastForced(new Response(JSON.stringify({ recovery_key: rotatedKey }), { status: 200 }))
        expect(await pForced).toBe(rotatedKey)
        expect(mockStorage['user_recovery_key']).toBe(rotatedKey)

        // Late-arriving stale normal response must NOT overwrite rotatedKey
        resolveSlowNormal(new Response(JSON.stringify({ recovery_key: oldKey }), { status: 200 }))
        expect(await pNormal).toBeNull()
        expect(mockStorage['user_recovery_key']).toBe(rotatedKey)

        // 2. Logout clears tokens mid-flight -> late 200 response must NOT resurrect user_recovery_key
        auth.__resetVaultSyncStateForTesting()
        const pLogoutRace = auth.fetchLatestRecoveryKey()
        delete mockStorage['tabiji_session_token']
        delete mockStorage['tabiji_pop_token']
        delete mockStorage['user_recovery_key']
        resolveSlowNormal(new Response(JSON.stringify({ recovery_key: oldKey }), { status: 200 }))
        expect(await pLogoutRace).toBeNull()
        expect(mockStorage['user_recovery_key']).toBeUndefined()
    })

    it('never leaks raw user_uuid on cooldown if user_recovery_key is wiped, and enforces 5-min cooldown on legacy HTTP 200 { recovery_key: null }', async () => {
        const auth = await import('@/lib/auth-session')
        const futureExp = Math.floor(Date.now() / 1000) + 86400
        const tokenModern = createMockJwt({ sub: 'user-modern', exp: futureExp })
        const tokenLegacy = createMockJwt({ sub: 'user-legacy', exp: futureExp })
        const recKey = 'tbj_rec_cccccccc_0123456789abcdef0123456789abcdef'

        mockStorage['user_uuid'] = '99999999-9999-4999-8999-999999999999'
        mockStorage['tabiji_session_token'] = tokenModern

        const fetchSpy = vi.fn()
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: recKey }), { status: 200 }))
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: recKey }), { status: 200 }))
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: null }), { status: 200 }))
            .mockImplementationOnce(async () => new Response(JSON.stringify({ recovery_key: null }), { status: 200 }))
        globalThis.fetch = fetchSpy as unknown as typeof fetch

        // 1. Sync modern account -> wipe user_recovery_key externally -> must NOT return raw user_uuid; must self-heal from vault
        expect(await auth.fetchLatestRecoveryKey()).toBe(recKey)
        delete mockStorage['user_recovery_key']
        const healed = await auth.fetchLatestRecoveryKey()
        expect(healed).toBe(recKey)
        expect(healed).not.toBe(mockStorage['user_uuid'])
        expect(fetchSpy).toHaveBeenCalledTimes(2)

        // 2. Legacy account HTTP 200 { recovery_key: null } -> enters 5-min cooldown (zero spam), still allows { force: true }
        mockStorage['tabiji_session_token'] = tokenLegacy
        delete mockStorage['user_recovery_key']
        expect(await auth.fetchLatestRecoveryKey()).toBeNull()
        expect(fetchSpy).toHaveBeenCalledTimes(3)

        vi.advanceTimersByTime(30_000)
        expect(await auth.fetchLatestRecoveryKey()).toBeNull()
        expect(fetchSpy).toHaveBeenCalledTimes(3)

        expect(await auth.fetchLatestRecoveryKey({ force: true })).toBeNull()
        expect(fetchSpy).toHaveBeenCalledTimes(4)
    })

    it('app-client-layer passes { force: true } on CREDENTIAL_ROTATED broadcast', () => {
        const src = fs.readFileSync(
            path.resolve(__dirname, '../components/app-client-layer.tsx'),
            'utf-8',
        )
        expect(src).toContain('fetchLatestRecoveryKey({ force: true })')
    })
})

describe('Wave 2 Track C-2: Scoped Refresh, session-restored Skip & Hidden-Tab Dirty-Flag', () => {
    it('AppShell passes isActive to all 4 views and scopes refresh-active-view target', () => {
        const appShellSrc = fs.readFileSync(
            path.resolve(__dirname, '../components/views/app-shell.tsx'),
            'utf-8',
        )
        expect(appShellSrc).toContain('<ItineraryView isActive={activeView === "itinerary"}')
        expect(appShellSrc).toContain('<InfoView isActive={activeView === "info"}')
        expect(appShellSrc).toContain('<ToolsView isActive={activeView === "tools"}')
        expect(appShellSrc).toContain('<ProfileView isActive={activeView === "profile"}')
        expect(appShellSrc).toContain("new CustomEvent('refresh-active-view', { detail: { target: activeView } })")

        const mapillarySrc = fs.readFileSync(
            path.resolve(__dirname, '../hooks/useMapillaryAutoFill.ts'),
            'utf-8',
        )
        expect(mapillarySrc).toContain("new CustomEvent('refresh-active-view', { detail: { target: 'itinerary' } })")
    })

    it('all 4 views default isActive=true, skip session-restored duplicate SWR, and maintain dirty-flag on hidden tabs', () => {
        const views = [
            { file: '../components/views/itinerary-view.tsx', name: 'ItineraryView', hasTrip: true },
            { file: '../components/views/info-view.tsx', name: 'InfoView', hasTrip: true },
            { file: '../components/views/tools-view.tsx', name: 'ToolsView', hasTrip: true },
            { file: '../components/views/profile-view.tsx', name: 'ProfileView', hasTrip: false },
        ]
        for (const v of views) {
            const src = fs.readFileSync(path.resolve(__dirname, v.file), 'utf-8')
            expect(src, `${v.name} should accept isActive = true`).toContain('isActive = true')
            expect(src, `${v.name} should track pendingRefreshRef`).toContain('pendingRefreshRef')
            if (v.hasTrip) {
                expect(src, `${v.name} should skip session-restored duplicate refresh`).toContain('session-restored')
            }
        }
    })

    it('hidden tab dirty-flag behavior: marks dirty while inactive, skips network, flushes once on return, clears on trip switch', () => {
        // Pure React hook contract test mirroring the 4-view dirty-flag state machine
        const refreshFn = vi.fn()

        function ScopedViewHarness({ isActive, activeTripId }: { isActive: boolean; activeTripId: string }) {
            const pendingRefreshRef = React.useRef(false)

            React.useEffect(() => {
                pendingRefreshRef.current = false
            }, [activeTripId])

            React.useEffect(() => {
                if (isActive && pendingRefreshRef.current) {
                    pendingRefreshRef.current = false
                    refreshFn()
                }
            }, [isActive])

            React.useEffect(() => {
                const onTrigger = (e: Event) => {
                    const source = (e as CustomEvent<{ source?: string }>)?.detail?.source
                    if (source === 'session-restored') return
                    if (!isActive) {
                        pendingRefreshRef.current = true
                        return
                    }
                    refreshFn()
                }
                window.addEventListener('tabidachi-trigger-refresh', onTrigger)
                return () => window.removeEventListener('tabidachi-trigger-refresh', onTrigger)
            }, [isActive])

            return null
        }

        const { rerender } = render(React.createElement(ScopedViewHarness, { isActive: false, activeTripId: 'trip-1' }))

        // 1. session-restored is ignored completely
        act(() => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'session-restored' } }))
        })
        expect(refreshFn).toHaveBeenCalledTimes(0)
        rerender(React.createElement(ScopedViewHarness, { isActive: true, activeTripId: 'trip-1' }))
        expect(refreshFn).toHaveBeenCalledTimes(0)

        // 2. notification-bell while hidden sets dirty flag without immediate fetch; switching back flushes ONCE
        rerender(React.createElement(ScopedViewHarness, { isActive: false, activeTripId: 'trip-1' }))
        act(() => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'notification-bell' } }))
        })
        expect(refreshFn).toHaveBeenCalledTimes(0)
        rerender(React.createElement(ScopedViewHarness, { isActive: true, activeTripId: 'trip-1' }))
        expect(refreshFn).toHaveBeenCalledTimes(1)

        // 3. Trip switch clears pending dirty flag
        rerender(React.createElement(ScopedViewHarness, { isActive: false, activeTripId: 'trip-1' }))
        act(() => {
            window.dispatchEvent(new CustomEvent('tabidachi-trigger-refresh', { detail: { source: 'notification-bell' } }))
        })
        rerender(React.createElement(ScopedViewHarness, { isActive: false, activeTripId: 'trip-2' }))
        rerender(React.createElement(ScopedViewHarness, { isActive: true, activeTripId: 'trip-2' }))
        expect(refreshFn).toHaveBeenCalledTimes(1)
    })
})

describe('Wave 2 Track D: SEO Robots/Sitemap (cacheComponents safe), Apple Icon & Dependency Pins', () => {
    it('robots.ts and sitemap.ts exist, sitemap avoids new Date(), and apple-touch-icon.png exists', async () => {
        const robotsPath = path.resolve(__dirname, '../app/robots.ts')
        const sitemapPath = path.resolve(__dirname, '../app/sitemap.ts')
        const appleIconPath = path.resolve(__dirname, '../public/apple-touch-icon.png')
        const icon192Path = path.resolve(__dirname, '../public/icon-192.png')

        expect(fs.existsSync(robotsPath)).toBe(true)
        expect(fs.existsSync(sitemapPath)).toBe(true)
        expect(fs.existsSync(appleIconPath)).toBe(true)
        expect(fs.statSync(appleIconPath).size).toBe(fs.statSync(icon192Path).size)

        const sitemapSrc = fs.readFileSync(sitemapPath, 'utf-8')
        expect(sitemapSrc).not.toContain('new Date(')
        expect(sitemapSrc).not.toContain('Date.now(')

        const robotsMod = await import('@/app/robots')
        const sitemapMod = await import('@/app/sitemap')
        const robotsRes = robotsMod.default()
        const sitemapRes = sitemapMod.default()
        expect(robotsRes.sitemap).toBe('https://www.tabijiapp.com/sitemap.xml')
        expect(sitemapRes.some((e) => e.url === 'https://www.tabijiapp.com/')).toBe(true)
        expect(sitemapRes.some((e) => e.url === 'https://www.tabijiapp.com/official')).toBe(true)
    })

    it('package-lock.json locks Wave C maplibre-gl@6.23.1, enforces stable semver floors for tailwind/next/ws/minimatch@11 (>=11.0.33) and clears all security floors (incl. semver@6/7 & parse5@8) without breaking eslint/tailwind', async () => {
        const STABLE_SEMVER_RE = /^\d+\.\d+\.\d+$/
        const semverGte = (actual: string | undefined, min: string): boolean => {
            if (!actual || !STABLE_SEMVER_RE.test(actual) || !STABLE_SEMVER_RE.test(min)) return false
            const a = actual.split('.').map(Number)
            const m = min.split('.').map(Number)
            for (let i = 0; i < 3; i++) {
                if (a[i] !== m[i]) return a[i] > m[i]
            }
            return true
        }
        // Reject prereleases, build metadata, missing values, and lower floors strictly
        expect(semverGte('4.3.6-alpha.1', '4.3.5')).toBe(false)
        expect(semverGte('11.0.33-rc.1', '11.0.33')).toBe(false)
        expect(semverGte('8.23.2+build.1', '8.23.2')).toBe(false)
        expect(semverGte('8.23.1', '8.23.2')).toBe(false)
        expect(semverGte(undefined, '8.23.2')).toBe(false)

        // Self-verify whole-tree ws scanner & Tailwind major/parity guards on synthetic regressions
        const WS_TREE_RE = /(?:^|\/)node_modules\/ws$/
        const checkWsTree = (map: Record<string, { version?: string }>) =>
            Object.entries(map)
                .filter(([k]) => WS_TREE_RE.test(k))
                .every(([, meta]) => semverGte(meta.version, '8.23.2'))
        expect(checkWsTree({})).toBe(true)
        expect(checkWsTree({ 'node_modules/ws': { version: '8.23.4' }, 'node_modules/ws-extra': { version: '1.0.0' } })).toBe(true)
        expect(checkWsTree({ 'node_modules/foo/node_modules/ws': { version: '8.23.1' } })).toBe(false)
        expect(checkWsTree({ 'node_modules/foo/node_modules/ws': { version: '8.23.2-alpha.1' } })).toBe(false)

        const checkTailwindPair = (tw: string | undefined, twPostcss: string | undefined) =>
            Boolean(
                tw &&
                    twPostcss &&
                    /^4\.\d+\.\d+$/.test(tw) &&
                    /^4\.\d+\.\d+$/.test(twPostcss) &&
                    semverGte(tw, '4.3.5') &&
                    semverGte(twPostcss, '4.3.5') &&
                    tw === twPostcss,
            )
        expect(checkTailwindPair('4.3.6', '4.3.6')).toBe(true)
        expect(checkTailwindPair('5.0.0', '5.0.0')).toBe(false)
        expect(checkTailwindPair('4.3.6', '4.3.5')).toBe(false)
        expect(checkTailwindPair('4.3.6-rc.1', '4.3.6-rc.1')).toBe(false)

        const lock = JSON.parse(
            fs.readFileSync(path.resolve(__dirname, '../package-lock.json'), 'utf-8'),
        ) as { packages?: Record<string, { version?: string }> }
        const pkgs = lock.packages || {}

        // Core Wave C upgrades & preserved pins
        expect(semverGte(pkgs['node_modules/cross-spawn']?.version, '7.1.0')).toBe(true)
        expect(pkgs['node_modules/maplibre-gl']?.version).toBe('6.23.1')
        expect(pkgs['node_modules/react-map-gl']?.version).toBe('8.1.3')
        expect(pkgs['node_modules/@vis.gl/react-maplibre']?.version).toBe('8.1.3')

        const twMergeVer = pkgs['node_modules/tailwind-merge']?.version
        expect(twMergeVer).toMatch(/^3\.\d+\.\d+$/)
        expect(semverGte(twMergeVer, '3.7.3')).toBe(true)

        expect(semverGte(pkgs['node_modules/next']?.version, '16.5.1')).toBe(true)
        expect(semverGte(pkgs['node_modules/eslint-config-next']?.version, '16.5.1')).toBe(true)

        const twVer = pkgs['node_modules/tailwindcss']?.version
        const twPostcssVer = pkgs['node_modules/@tailwindcss/postcss']?.version
        expect(twVer).toMatch(/^4\.\d+\.\d+$/)
        expect(twPostcssVer).toMatch(/^4\.\d+\.\d+$/)
        expect(semverGte(twVer, '4.3.5')).toBe(true)
        expect(semverGte(twPostcssVer, '4.3.5')).toBe(true)
        expect(twVer).toBe(twPostcssVer)

        // Preserved eslint-plugin-react-hooks@7.0.1 override and eslint@9 minimatch@3.1.5
        const reactHooksVer =
            pkgs['node_modules/eslint-config-next/node_modules/eslint-plugin-react-hooks']?.version ||
            pkgs['node_modules/eslint-plugin-react-hooks']?.version
        expect(reactHooksVer).toBe('7.0.1')
        expect(pkgs['node_modules/minimatch']?.version).toBe('3.1.5')

        // 12 transitive security advisories cleared (whole-tree ws scan prevents nested vulnerable ws)
        const wsEntries = Object.entries(pkgs).filter(([k]) => WS_TREE_RE.test(k))
        for (const [pkgPath, meta] of wsEntries) {
            expect(semverGte(meta.version, '8.23.2'), `${pkgPath} was ${meta.version}`).toBe(true)
        }
        expect(semverGte(pkgs['node_modules/js-yaml']?.version, '4.3.3')).toBe(true)
        expect(semverGte(pkgs['node_modules/flatted']?.version, '3.5.0')).toBe(true)
        expect(semverGte(pkgs['node_modules/brace-expansion']?.version, '1.1.22')).toBe(true)
        expect(semverGte(pkgs['node_modules/glob']?.version, '14.0.9')).toBe(true)
        expect(semverGte(pkgs['node_modules/path-scurry']?.version, '3.0.2')).toBe(true)

        const minimatch11Entries = Object.entries(pkgs).filter(
            ([k, v]) => k.endsWith('node_modules/minimatch') && (v.version || '').startsWith('11.'),
        )
        expect(minimatch11Entries.length).toBeGreaterThan(0)
        for (const [pkgPath, meta] of minimatch11Entries) {
            expect(semverGte(meta.version, '11.0.33'), `${pkgPath} was ${meta.version}`).toBe(true)
        }

        // Wave B1 dev advisory closures: dual-scoped semver@6 (>=6.3.2) & semver@7 (>=7.8.6), parse5@8 (>=8.1.1), orphan dotenv removed
        const semver6Entries = Object.entries(pkgs).filter(
            ([k, v]) => k.endsWith('node_modules/semver') && (v.version || '').startsWith('6.'),
        )
        expect(semver6Entries.length).toBeGreaterThan(0)
        for (const [pkgPath, meta] of semver6Entries) {
            expect(semverGte(meta.version, '6.3.2'), `${pkgPath} was ${meta.version}`).toBe(true)
        }

        const semver7Entries = Object.entries(pkgs).filter(
            ([k, v]) => k.endsWith('node_modules/semver') && (v.version || '').startsWith('7.'),
        )
        expect(semver7Entries.length).toBeGreaterThan(0)
        for (const [pkgPath, meta] of semver7Entries) {
            expect(semverGte(meta.version, '7.8.6'), `${pkgPath} was ${meta.version}`).toBe(true)
        }

        const parse5Entries = Object.entries(pkgs).filter(([k]) => k.endsWith('node_modules/parse5'))
        expect(parse5Entries.length).toBeGreaterThan(0)
        for (const [pkgPath, meta] of parse5Entries) {
            expect(semverGte(meta.version, '8.1.1'), `${pkgPath} was ${meta.version}`).toBe(true)
        }

        const frontendPkg = JSON.parse(
            fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'),
        ) as {
            dependencies?: Record<string, string>
            devDependencies?: Record<string, string>
            overrides?: Record<string, string>
        }
        expect(frontendPkg.dependencies?.dotenv).toBeUndefined()
        expect(frontendPkg.devDependencies?.dotenv).toBeUndefined()
        expect(pkgs['node_modules/dotenv']).toBeUndefined()

        // Exact manifest pin & disjoint version-scoped overrides (forbid unscoped semver/parse5 overrides)
        expect(frontendPkg.dependencies?.['maplibre-gl']).toBe('6.23.1')
        expect(frontendPkg.overrides?.['semver@^6.0.0']).toBe('^6.3.2')
        expect(frontendPkg.overrides?.['semver@^7.0.0']).toBe('^7.8.6')
        expect(frontendPkg.overrides?.['parse5@^8.0.0']).toBe('^8.1.1')
        expect(frontendPkg.overrides?.['eslint-plugin-react-hooks']).toBe('7.0.1')
        expect(frontendPkg.overrides?.semver).toBeUndefined()
        expect(frontendPkg.overrides?.parse5).toBeUndefined()

        // Wave A1 Dependabot safety-net: /frontend ignore uses update-types WITHOUT any versions: key (preserves Security Updates)
        const dependabotSrc = fs.readFileSync(
            path.resolve(__dirname, '../../.github/dependabot.yml'),
            'utf-8',
        )
        const dependabotNoComments = dependabotSrc.replace(/#[^\r\n]*/g, '')
        // Block versions: regardless of block key, YAML sequence item (- versions:), or flow mapping ({ versions: })
        expect(dependabotNoComments).not.toMatch(/(?:^|[\s,{[-])["']?versions["']?\s*:/m)

        const frontendStart = dependabotNoComments.indexOf('directory: "/frontend"')
        const backendStart = dependabotNoComments.indexOf('directory: "/backend"')
        expect(frontendStart).toBeGreaterThan(-1)
        expect(backendStart).toBeGreaterThan(frontendStart)
        const frontendBlock = dependabotNoComments.slice(frontendStart, backendStart)
        expect(frontendBlock).toMatch(
            /ignore:\s*[\r\n]+\s*-\s*dependency-name:\s*"\*"\s*[\r\n]+\s*update-types:\s*[\r\n]+\s*-\s*"version-update:semver-major"/,
        )
        expect(frontendBlock).toMatch(
            /-\s*dependency-name:\s*"lucide-react"\s*[\r\n]+\s*update-types:\s*[\r\n]+\s*-\s*"version-update:semver-minor"/,
        )
        expect(frontendBlock).toMatch(
            /exclude-patterns:\s*[\r\n]+\s*-\s*"maplibre-gl"\s*[\r\n]+\s*-\s*"react-map-gl"/,
        )

        // Physical versioned MapLibre worker URL (no ?v= query) wired across all 5 map components
        const { MAPLIBRE_WORKER_URL, MAPLIBRE_WORKER_VERSION } = await import('@/lib/maplibre-worker')
        expect(MAPLIBRE_WORKER_VERSION).toBe('6.23.1')
        expect(MAPLIBRE_WORKER_URL).toBe('/maplibre/maplibre-gl-worker-6.23.1.mjs')
        expect(MAPLIBRE_WORKER_URL).not.toContain('?')

        const mapFiles = [
            '../components/day-map.tsx',
            '../components/FullscreenMapModal.tsx',
            '../components/itinerary/MultiDayMasterMap.tsx',
            '../components/poi/PoiPoolMap.tsx',
            '../components/partners/PartnerSpatialMap.tsx',
        ]
        for (const rel of mapFiles) {
            const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf-8')
            expect(src, `${rel} must use configureMapLibreWorker`).toContain('configureMapLibreWorker')
            expect(src, `${rel} must not hardcode legacy unversioned worker`).not.toContain('/maplibre/maplibre-gl-worker.mjs')
        }

        // Mobile touch long-press guard: reset isMoveDetectedRef on onTouchStart (no duplicate 500ms touch timer)
        for (const rel of [
            '../components/day-map.tsx',
            '../components/FullscreenMapModal.tsx',
            '../components/itinerary/MultiDayMasterMap.tsx',
        ]) {
            const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf-8')
            expect(src, `${rel} must wire onTouchStart`).toContain('onTouchStart={handleTouchStart}')
            expect(src, `${rel} must reset isMoveDetectedRef in handleTouchStart`).toContain('isMoveDetectedRef.current = false')
        }
    })
})
