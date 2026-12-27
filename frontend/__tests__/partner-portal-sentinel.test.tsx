/**
 * @vitest-environment jsdom
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

const {
  getMockPathname,
  setMockPathname,
  getMockSearchParams,
  setMockSearchParams,
  mockRedirect,
  mockPush,
  mockReplace,
  useTripsMock,
  toastSpies,
  getCapturedMapProps,
  resetCapturedMapProps,
  recordMapProps,
  mockMapFitBounds,
  mockMapFlyTo,
} = vi.hoisted(() => {
  let currentPathname: string | null = '/'
  let currentSearchParams = new URLSearchParams('')
  let latestMapProps: Record<string, unknown> = {}

  return {
    getMockPathname: () => currentPathname,
    setMockPathname: (p: string | null) => {
      currentPathname = p
    },
    getMockSearchParams: () => currentSearchParams,
    setMockSearchParams: (s: string) => {
      currentSearchParams = new URLSearchParams(s)
    },
    mockRedirect: vi.fn(),
    mockPush: vi.fn(),
    mockReplace: vi.fn(),
    useTripsMock: vi.fn((uid?: string | null) => {
      void uid
      return {
        trips: [] as Array<{ id: string; title?: string }>,
        isLoading: false,
        isError: false,
        mutate: vi.fn().mockResolvedValue(undefined),
      }
    }),
    toastSpies: {
      success: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
      error: vi.fn(),
      loading: vi.fn(() => 'toast-id'),
      dismiss: vi.fn(),
    },
    getCapturedMapProps: () => latestMapProps,
    resetCapturedMapProps: () => {
      latestMapProps = {}
    },
    recordMapProps: (props: Record<string, unknown>) => {
      latestMapProps = props
    },
    mockMapFitBounds: vi.fn(),
    mockMapFlyTo: vi.fn(),
  }
})

vi.mock('next/navigation', () => ({
  usePathname: () => getMockPathname(),
  useSearchParams: () => getMockSearchParams(),
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  redirect: (url: string) => mockRedirect(url),
}))

vi.mock('sonner', () => ({
  toast: toastSpies,
}))

vi.mock('@/lib/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/hooks')>()
  return {
    ...actual,
    useTrips: (uid: string | null) => useTripsMock(uid),
  }
})

vi.mock('@/components/ui/splash-screen', () => ({
  SplashScreen: () => <div data-testid="chrome-splash-screen" />,
}))

vi.mock('@/components/sync-manager', () => ({
  SyncManager: () => <div data-testid="chrome-sync-manager" />,
}))

vi.mock('@/components/app-client-layer', () => ({
  AppClientLayer: () => <div data-testid="chrome-app-client-layer" />,
}))

vi.mock('@/components/core/speculation-rules', () => ({
  SpeculationRules: () => <div data-testid="chrome-speculation-rules" />,
}))

vi.mock('@/components/pwa-install-prompt', () => ({
  PWAInstallPrompt: () => <div data-testid="chrome-pwa-install-prompt" />,
}))

vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  default: { setWorkerUrl: vi.fn() },
}))

vi.mock('react-map-gl/maplibre', () => {
  const MockMap = React.forwardRef(function MockMap(
    props: Record<string, unknown> & { children?: React.ReactNode },
    ref: React.ForwardedRef<unknown>
  ) {
    React.useEffect(() => {
      recordMapProps(props)
    })
    React.useImperativeHandle(ref, () => ({
      flyTo: mockMapFlyTo,
      fitBounds: mockMapFitBounds,
      getMap: () => null,
    }))
    return (
      <div data-testid="mock-partner-map" data-style={String(props.mapStyle || '')}>
        {props.children}
      </div>
    )
  })

  return {
    default: MockMap,
    Marker: ({
      children,
      onClick,
    }: {
      children?: React.ReactNode
      onClick?: (e: { originalEvent: { stopPropagation: () => void } }) => void
    }) => (
      <div
        data-testid="mock-map-marker"
        onClick={() =>
          onClick?.({ originalEvent: { stopPropagation: () => {} } })
        }
      >
        {children}
      </div>
    ),
    Source: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="mock-map-source">{children}</div>
    ),
    Layer: () => null,
    AttributionControl: () => null,
  }
})

import { AppChromeRouteGate } from '@/components/core/AppChromeRouteGate'
import { isPartnerPathname } from '@/lib/partners/route-guard'
import { LanguageProvider } from '@/lib/LanguageContext'
import { HtmlLangSync } from '@/components/ui/html-lang-sync'
import {
  PartnerLanguageProvider,
  PARTNER_PORTAL_LANG_KEY,
  usePartnerLanguage,
} from '@/lib/partners/PartnerLanguageContext'
import { ThemeProvider, useTheme } from '@/lib/ThemeContext'
import { PwaHardSkeleton } from '@/components/core/pwa-hard-skeleton'
import { TripProvider } from '@/lib/trip-context'
import { useTripStore } from '@/lib/stores/tripStore'
import { partnerTripsApi, sampleTripApi } from '@/lib/api'
import {
  getPartnerClaimDisplayMeta,
  isValidPartnerSlug,
  readPendingPartnerClaim,
  PARTNER_CLAIM_STORAGE_KEY,
} from '@/lib/partners/claim-handoff'
import {
  buildDirectCloudinaryOgUrl,
  DEFAULT_PARTNER_OG_IMAGE,
  getIndexablePartners,
  getPartnerBySlug,
  isPartnerIndexable,
  PARTNER_PAGES,
  toSafeExternalHref,
  toSafePartnerImageUrl,
} from '@/lib/partners/registry'
import {
  __resetPartnerTelemetryForTesting,
  getPartnerSessionId,
  PARTNER_TELEMETRY_SID_KEY,
  trackPartnerEvent,
} from '@/lib/partners/telemetry'
import sitemap from '@/app/sitemap'
import { LandingPage } from '@/components/views/landing-page'
import PartnerRootPage from '@/app/pt/page'
import { PartnerVenueView } from '@/components/partners/PartnerVenueView'
import { PartnerOfferSheet } from '@/components/partners/PartnerOfferSheet'
import { PartnerPrescriptionCard } from '@/components/partners/PartnerPrescriptionCard'
import { PartnerSpatialMap } from '@/components/partners/PartnerSpatialMap'
import { PartnerTaxiCard } from '@/components/partners/PartnerTaxiCard'
import { PartnerOrderCard } from '@/components/partners/PartnerOrderCard'
import PartnerNotFound from '@/app/pt/[slug]/not-found'
import { partnerTranslations } from '@/lib/i18n/partner'
import { MAP_STYLES } from '@/lib/constants'

const FRONTEND_DIR = path.resolve(__dirname, '..')
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..')
const VALID_USER_UUID = '00000000-0000-4000-8000-000000000006'

const require = createRequire(import.meta.url)
const babel = require('@babel/core') as {
  transformSync: (code: string, opts: Record<string, unknown>) => { code?: string | null } | null
}
const reactCompilerPlugin = require('babel-plugin-react-compiler')

function compileWithReactCompiler(relPath: string) {
  const fullPath = path.join(FRONTEND_DIR, relPath)
  const source = fs.readFileSync(fullPath, 'utf8')
  const errors: Array<{ kind: string; reason?: string; line?: number }> = []
  const result = babel.transformSync(source, {
    filename: fullPath,
    parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [
      [
        reactCompilerPlugin,
        {
          logger: {
            logEvent(_filename: string | null, event: { kind: string; detail?: { reason?: string; loc?: { start?: { line?: number } } } }) {
              if (
                event.kind === 'CompileError' ||
                event.kind === 'CompileDiagnostic' ||
                event.kind === 'PipelineError'
              ) {
                errors.push({
                  kind: event.kind,
                  reason: event.detail?.reason,
                  line: event.detail?.loc?.start?.line,
                })
              }
            },
          },
        },
      ],
    ],
    babelrc: false,
    configFile: false,
  })
  return { transformed: Boolean(result?.code), errors }
}

function loadWorkerModuleWithoutTextDecoder(
  relPath: string,
  mockFetchImpl: typeof globalThis.fetch
): {
  fetch: (req: Request, env: Record<string, unknown>, ctx: unknown) => Promise<Response>
  source: string
} {
  const fullPath = path.join(REPO_ROOT, relPath)
  const raw = fs.readFileSync(fullPath, 'utf8')
  const transformed = raw.replace(/export default\s*\{/, 'module.exports = {')
  const mod: {
    exports: { fetch?: (req: Request, env: Record<string, unknown>, ctx: unknown) => Promise<Response> }
  } = { exports: {} }

  const sandbox = {
    module: mod,
    exports: mod.exports,
    Request,
    Response,
    Headers,
    URL,
    crypto,
    TextEncoder,
    Uint8Array,
    atob,
    btoa,
    console,
    fetch: (...args: Parameters<typeof globalThis.fetch>) => mockFetchImpl(...args),
  }

  vm.runInNewContext(transformed, sandbox, { filename: fullPath })
  if (!mod.exports.fetch) {
    throw new Error(`Worker ${relPath} did not export default.fetch`)
  }
  return {
    fetch: mod.exports.fetch,
    source: raw,
  }
}

describe('🛡️ Tabiji Partner Portal (/pt/[slug]), Scheme B & Edge Shield Sentinel', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.clearAllMocks()
    __resetPartnerTelemetryForTesting()
    setMockPathname('/')
    setMockSearchParams('')
    resetCapturedMapProps()
    localStorage.clear()
    sessionStorage.clear()
    document.documentElement.lang = 'zh-Hant'
    document.documentElement.classList.remove('dark')
    document.cookie = 'app_language=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
    window.history.replaceState(null, '', '/')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    Object.defineProperty(navigator, 'languages', {
      configurable: true,
      value: ['zh-TW', 'zh'],
    })
    Object.defineProperty(navigator, 'language', {
      configurable: true,
      value: 'zh-TW',
    })
    useTripStore.setState({ activeTripId: null, activeTripTitle: null, userId: null })
    useTripsMock.mockImplementation(() => ({
      trips: [],
      isLoading: false,
      isError: false,
      mutate: vi.fn().mockResolvedValue(undefined),
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    globalThis.fetch = originalFetch
  })

  // =========================================================================
  // 1. 12-Point Main App Isolation & 6 Frozen Files
  // =========================================================================
  describe('1. 12-Point Main App Isolation & 6 Frozen Files', () => {
    it('suppresses all 5 main-app chrome components on /pt routes and renders them on /', () => {
      for (const ptPath of ['/pt', '/pt/fumu', '/pt/fumu?lang=en']) {
        setMockPathname(ptPath.split('?')[0])
        const { unmount } = render(<AppChromeRouteGate />)
        expect(screen.queryByTestId('chrome-splash-screen')).toBeNull()
        expect(screen.queryByTestId('chrome-sync-manager')).toBeNull()
        expect(screen.queryByTestId('chrome-app-client-layer')).toBeNull()
        expect(screen.queryByTestId('chrome-speculation-rules')).toBeNull()
        expect(screen.queryByTestId('chrome-pwa-install-prompt')).toBeNull()
        unmount()
      }

      setMockPathname('/')
      render(<AppChromeRouteGate />)
      expect(screen.getByTestId('chrome-splash-screen')).toBeInTheDocument()
      expect(screen.getByTestId('chrome-sync-manager')).toBeInTheDocument()
      expect(screen.getByTestId('chrome-app-client-layer')).toBeInTheDocument()
      expect(screen.getByTestId('chrome-speculation-rules')).toBeInTheDocument()
      expect(screen.getByTestId('chrome-pwa-install-prompt')).toBeInTheDocument()
    })

    it('isPartnerPathname matches exact /pt and /pt/* without prefix collisions', () => {
      expect(isPartnerPathname('/pt')).toBe(true)
      expect(isPartnerPathname('/pt/fumu')).toBe(true)
      expect(isPartnerPathname('/pt/fumu?lang=en#step1')).toBe(true)
      expect(isPartnerPathname('/pts')).toBe(false)
      expect(isPartnerPathname('/official')).toBe(false)
      expect(isPartnerPathname('/')).toBe(false)
      expect(isPartnerPathname(null)).toBe(false)
      expect(isPartnerPathname(undefined)).toBe(false)
    })

    it('LanguageContext, HtmlLangSync & PartnerLanguageContext isolate /pt/fumu?lang=en from main app language', () => {
      localStorage.setItem('app_language', 'zh')
      document.documentElement.lang = 'zh-Hant'
      setMockPathname('/pt/fumu')
      setMockSearchParams('lang=en')
      window.history.replaceState(null, '', '/pt/fumu?lang=en')
      const replaceStateSpy = vi.spyOn(window.history, 'replaceState')

      const { unmount } = render(
        <LanguageProvider>
          <HtmlLangSync />
        </LanguageProvider>
      )

      expect(localStorage.getItem('app_language')).toBe('zh')
      expect(window.location.search).toBe('?lang=en')
      expect(replaceStateSpy).not.toHaveBeenCalled()
      expect(document.documentElement.lang).toBe('zh-Hant')
      unmount()

      const LangProbe = () => {
        const { language } = usePartnerLanguage()
        return <span data-testid="partner-lang-probe">{language}</span>
      }

      render(
        <PartnerLanguageProvider>
          <LangProbe />
        </PartnerLanguageProvider>
      )

      expect(screen.getByTestId('partner-lang-probe')).toHaveTextContent('en')
      expect(sessionStorage.getItem(PARTNER_PORTAL_LANG_KEY)).toBe('en')
      expect(localStorage.getItem('app_language')).toBe('zh')
      expect(document.documentElement.lang).toBe('en')
    })

    it('ThemeContext & PwaHardSkeleton survive storage SecurityError and /pt exits before sessionStorage', () => {
      const secErr = new DOMException('Storage disabled', 'SecurityError')
      const localGetSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw secErr
      })
      const localSetSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw secErr
      })

      const ThemeProbe = () => {
        const { toggleDark, setFontScale } = useTheme()
        return (
          <button
            type="button"
            onClick={() => {
              toggleDark()
              setFontScale(110)
            }}
          >
            toggle
          </button>
        )
      }

      expect(() => {
        const { getByText } = render(
          <ThemeProvider>
            <ThemeProbe />
          </ThemeProvider>
        )
        fireEvent.click(getByText('toggle'))
      }).not.toThrow()

      localGetSpy.mockRestore()
      localSetSpy.mockRestore()

      const { container } = render(<PwaHardSkeleton />)
      const inlineScript = container.querySelector('script')?.textContent || ''
      expect(inlineScript).toContain("p === '/pt'")

      const bodyClasses = new Set<string>()
      const sessionGetSpy = vi.fn(() => {
        throw secErr
      })

      const sandbox = {
        window: {
          location: { pathname: '/pt/fumu' },
          navigator: { standalone: true },
          matchMedia: () => ({ matches: true }),
          addEventListener: vi.fn(),
        },
        document: {
          readyState: 'complete',
          body: {
            classList: {
              add: (cls: string) => bodyClasses.add(cls),
            },
          },
        },
        sessionStorage: {
          getItem: sessionGetSpy,
        },
      }
      ;(sandbox.window as unknown as Record<string, unknown>).window = sandbox.window

      vm.runInNewContext(inlineScript, sandbox)
      expect(bodyClasses.has('hydrated')).toBe(true)
      expect(sessionGetSpy).not.toHaveBeenCalled()

      // Even on '/' with throwing sessionStorage, it must recover and hide skeleton without throwing
      const rootBodyClasses = new Set<string>()
      const rootSandbox = {
        window: {
          location: { pathname: '/' },
          navigator: { standalone: true },
          matchMedia: () => ({ matches: true }),
          addEventListener: vi.fn(),
        },
        document: {
          readyState: 'complete',
          body: {
            classList: {
              add: (cls: string) => rootBodyClasses.add(cls),
            },
          },
        },
        sessionStorage: {
          getItem: sessionGetSpy,
        },
      }
      ;(rootSandbox.window as unknown as Record<string, unknown>).window = rootSandbox.window

      expect(() => vm.runInNewContext(inlineScript, rootSandbox)).not.toThrow()
      expect(sessionGetSpy).toHaveBeenCalled()
      expect(rootBodyClasses.has('hydrated')).toBe(true)
    })

    it('TripProvider on /pt/fumu passes null to useTrips with 0 /api/trips and 0 sampleTripApi.seed calls', () => {
      localStorage.setItem('user_uuid', VALID_USER_UUID)
      setMockPathname('/pt/fumu')
      window.history.replaceState(null, '', '/pt/fumu')

      const seedSpy = vi.spyOn(sampleTripApi, 'seed').mockResolvedValue({
        status: 'skipped',
        trip_id: 'unused',
      })
      const fetchSpy = vi.fn()
      globalThis.fetch = fetchSpy as unknown as typeof fetch

      render(
        <TripProvider>
          <div data-testid="pt-child" />
        </TripProvider>
      )

      expect(useTripsMock).toHaveBeenCalled()
      for (const call of useTripsMock.mock.calls) {
        expect(call[0]).toBeNull()
      }
      expect(seedSpy).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('layout.tsx retains <ServiceWorkerRegister />, all 6 core files remain intact & partner-isolated, and frontend/public has zero partner assets', () => {
      const layoutSource = fs.readFileSync(path.join(FRONTEND_DIR, 'app', 'layout.tsx'), 'utf8')
      expect(layoutSource).toContain('<ServiceWorkerRegister />')
      expect(layoutSource).toContain('<AppChromeRouteGate />')

      const frozenFiles = [
        'frontend/app/page.tsx',
        'frontend/public/manifest.json',
        'frontend/components/pwa-install-prompt.tsx',
        'frontend/components/app-client-layer.tsx',
        'frontend/app/share/[shareCode]/PublicTripView.tsx',
        'frontend/app/sw.ts',
      ]

      const partnerIsolationRouteAndModuleRe =
        /\/(?:(?:\((?:\?:)?)?api\\?\/(?:\)\?)?)?(?:\((?:\?:)?(?:[a-z0-9_\\/-]+\|)*)?(?:pt(?:\/|['"`?$#\\()[\]|]|$)|partners?(?:\/|-[a-z0-9]|['"`?$#\\()[\]|]|$))|[?&](?:partners?|pt)=|\??\.(?:get|getAll|has|set|append|delete)(?:\?\.)?\(\s*['"`](?:partners?|pt)['"`]|['"`](?:\.{1,2}\/|[@~]\/)[^'"`\n]*(?:partner|fumu|claim[-_]?handoff)|fumu|components\/partners?|lib\/partners?|lib\/i18n\/partner|claim[-_]?handoff|claim[-_]partners?|\b(?:x|data)-(?:partners?|pt(?!-br\b))\b|tabiji:(?:[a-z0-9-]*partners?|(?:[a-z0-9-]*-)?pt(?!-br\b))\b|partners?[-_](?:claim|lang|slug|portal|analytics|id|key|token|session|venue|auth|handoff|state|config|meta|route|walk|list|api)|partnerTranslations/i
      const partnerIsolationSymbolRe =
        /\b(?:_*Partners?[A-Z_]\w*|_*partners?[A-Z]\w*|_*usePartner\w*|_*isPartner\w*|[A-Za-z_][a-zA-Z0-9_]*Partner\w*|(?=[A-Z0-9_]+\b)(?:[A-Z0-9_]*PARTNERS?_[A-Z0-9_]*|[A-Z0-9_]*_PARTNERS?)|(?=[a-z0-9_]+\b)(?:[a-z0-9_]*partners?_[a-z0-9_]*|[a-z0-9_]*_partners?))\b|<\/?Partners?(?:\s|\/|>|\.)|\.[Pp]artners?\b|\b[Pp]artners?(?:(?:\r?\n[ \t]*)?\.[A-Za-z_$]\w*|\s*\?\.\s*(?:[A-Za-z_$]\w*|\[\s*['"`0-9A-Za-z_$])|\[\s*['"`0-9A-Za-z_$])/

      for (const rel of frozenFiles) {
        const fullPath = path.join(REPO_ROOT, rel)
        expect(fs.existsSync(fullPath)).toBe(true)
        const content = fs.readFileSync(fullPath, 'utf8')
        expect(content, `${rel} must remain isolated from partner routes/brand/modules`).not.toMatch(
          partnerIsolationRouteAndModuleRe
        )
        expect(content, `${rel} must not reference partner symbols or constants`).not.toMatch(
          partnerIsolationSymbolRe
        )
      }

      // Guardrail self-check: independently verify each regex without cross-regex masking, plus zero false positives on prose/locales
      const routeAndModuleBypassSamples = [
        "import { foo } from './partners/foo'",
        "import { foo } from '../partners/bar'",
        "import { foo } from '@/hooks/partner-state'",
        "import { foo } from '~/hooks/partner-hooks'",
        "import { foo } from './claim-handoff'",
        "await fetch('/api/partners/venues')",
        "await fetch('/partners')",
        "await fetch('/api/partner-venues')",
        "await fetch('/api/partners-v2')",
        'if (/^\\/pt\\b/.test(url.pathname)) return',
        'if (/^\\/pt$/.test(url.pathname)) return',
        'if (/^\\/pt(?=$|\\/)/.test(url.pathname)) return',
        'if (/^\\/pt[/?#]/.test(url.pathname)) return',
        'if (/^\\/(pt|partners)(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(?:pt|partners)(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(share|pt)(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(?:share|pt)(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(share|partners)(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(?:api\\/)?pt(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(?:api\\/)?partners(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(api\\/)?(share|partners)(\\/|$)/.test(url.pathname)) return',
        'matcher: /^https:\\/\\/www\\.tabijiapp\\.com\\/(share|pt)\\/.*/',
        'if (/^\\/pt|\\/other/.test(url.pathname)) return',
        'if (/^\\/api\\/partners\\b/.test(url.pathname)) return',
        'if (/^\\/api\\/partners[/?#]/.test(url.pathname)) return',
        'if (/^\\/api\\/pt[/?#]/.test(url.pathname)) return',
        "const slug = searchParams.get('claim_partner')",
        "const lang = searchParams.get('partner_lang')",
        "const id = headers.get('x-partner-id')",
        "const id = headers.get('x-partners-id')",
        "const attr = 'data-partner-badge'",
        "const attr = 'data-partners-list'",
        "const id = searchParams.get('partner-id')",
        "const id = searchParams.get('partners-id')",
        "localStorage.getItem('tabiji:partner-session')",
        "localStorage.getItem('tabiji:partners-session')",
        "const layerId = 'partner-walk-route'",
        'const handoff = readClaimHandoff()',
        'const pendingHandoff: ClaimHandoff | null = null',
        "window.addEventListener('tabiji:pending-partner-claim', handler)",
        'const logo = <FumuLogo />',
        'const envId = process.env.NEXT_PUBLIC_PARTNER_FUMU_PUBLIC_ID',
        "await fetch('/api/trips?partner=tokyo')",
        "await fetch('/share/abc?lang=en&partner=tokyo')",
        "await fetch('/api/trips?partners=all')",
        "await fetch('/api/trips?pt=tokyo')",
        "const slug = searchParams.get('partner')",
        "const hasPt = searchParams.has('pt')",
        "const id = headers.get('x-partner')",
        "const ids = headers.get('x-partners')",
        'const el = <div data-partner={slug} />',
        "localStorage.getItem('tabiji:partner')",
        "window.addEventListener('tabiji:partner-updated', handler)",
        "const slug = searchParams?.get('partner')",
        "const slug = searchParams.get?.('partner')",
        "const slug = params.get('partner')",
        "const pt = new URLSearchParams(s).get('pt')",
        "localStorage.getItem('tabiji:pt')",
        "window.addEventListener('tabiji:pt-claim', handler)",
        'const el = <div data-pt={slug} />',
        "const id = headers.get('x-pt')",
      ]
      for (const sample of routeAndModuleBypassSamples) {
        expect(
          partnerIsolationRouteAndModuleRe.test(sample),
          `Route/module regex must independently catch bypass sample: ${sample}`
        ).toBe(true)
      }

      const symbolBypassSamples = [
        'const el = <PartnerBanner />',
        'const el = <Partner />',
        'const el = <Partners />',
        'const el = <PartnersList />',
        'const el = <Partner.Header />',
        'const el = <Partners.List />',
        'const el = </Partner>',
        'const api = partnersApi',
        'const session = usePartnerSession()',
        'const visible = isPartnerRoute(pathname)',
        'const slug = partnerSlug',
        'const slug = _partnerSlug',
        'const cur = _partner',
        'const list = _partners',
        'const raw = _PARTNER',
        'const all = _PARTNERS',
        'const url = Partner_URL',
        'const venue = getPartner()',
        'const venue = _getPartner()',
        'const res = api.partners.claim()',
        'const slug = partner.slug',
        'await claimPartner(slug)',
        'const pending: PendingPartnerClaim | null = null',
        'const key = PARTNER_PORTAL_LANG_KEY',
        'const url = PARTNERS_API_URL',
        'const meta = CLAIMABLE_PARTNER_META[slug]',
        'const og = DEFAULT_PARTNER_OG_IMAGE',
        'const cur = ACTIVE_PARTNER',
        'const list = ACTIVE_PARTNERS',
        "const q = 'claim_partner'",
        "const l = 'partner_lang'",
        "const k = 'partners_list'",
        'const slug = partner?.slug',
        'const items = partners?.map((p) => p.id)',
        'const first = partners?.[0]',
        "const slug = partner['slug']",
        "const slug = partner[ 'slug' ]",
        'const first = partners?.[ 0 ]',
        'const slug = partner?.   slug',
      ]
      for (const sample of symbolBypassSamples) {
        expect(
          partnerIsolationSymbolRe.test(sample),
          `Symbol regex must independently catch bypass sample: ${sample}`
        ).toBe(true)
      }

      const safeSamples = [
        'travel partner note',
        'Add your travel partner to share expenses',
        'Add your travel partner. Next sentence',
        'Partner with Tabiji',
        'BECOME A PARTNER',
        'Co-Partner Program',
        'partner-friendly layout',
        "const locale = '/pt-br/guide'",
        "const path = '/pts/list'",
        'if (/^\\/(share|pt-br)(\\/|$)/.test(url.pathname)) return',
        'if (/^\\/(share|pts)(\\/|$)/.test(url.pathname)) return',
        'const x = flag | pt',
        'const y = fn(pt)',
        'matcher: /^https:\\/\\/tiles\\.openfreemap\\.org\\/(styles|fonts|sprites)\\/.*/',
        'Add your travel partner [optional]',
        "const key = 'tabiji:prompt'",
        "const key = 'tabiji:pt-br'",
        "const el = <div data-pt-br='1' />",
      ]
      for (const sample of safeSamples) {
        expect(partnerIsolationRouteAndModuleRe.test(sample), `Route/module false positive: ${sample}`).toBe(false)
        expect(partnerIsolationSymbolRe.test(sample), `Symbol false positive: ${sample}`).toBe(false)
      }

      // ReDoS regression guard: lookahead-guarded symbol branches and grouped route alternation must run in linear time
      const measureMinMs = (fn: () => void, runs = 3) => {
        let minMs = Number.POSITIVE_INFINITY
        for (let i = 0; i < runs; i += 1) {
          const t0 = performance.now()
          fn()
          minMs = Math.min(minMs, performance.now() - t0)
        }
        return minMs
      }
      for (const adversarialSymbol of [
        'PARTNER_'.repeat(1000) + 'x',
        'partner_'.repeat(1000) + 'X',
      ]) {
        expect(
          measureMinMs(() => {
            expect(partnerIsolationSymbolRe.test(adversarialSymbol)).toBe(false)
          })
        ).toBeLessThan(250)
      }
      for (const adversarialRoute of [
        '/(' + 'a|'.repeat(1000) + 'x',
        '/(api/)?(' + 'a|'.repeat(1000) + 'x',
      ]) {
        expect(
          measureMinMs(() => {
            expect(partnerIsolationRouteAndModuleRe.test(adversarialRoute)).toBe(false)
          })
        ).toBeLessThan(250)
      }

      const publicFiles: string[] = []
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            walk(full)
          } else {
            publicFiles.push(path.relative(path.join(FRONTEND_DIR, 'public'), full).replace(/\\/g, '/'))
          }
        }
      }
      walk(path.join(FRONTEND_DIR, 'public'))

      for (const rel of publicFiles) {
        if (rel === 'AgodaPartnerVerification.html') continue
        expect(rel).not.toMatch(/fumu|partner|pt\//i)
        expect(rel).not.toMatch(/\.geojson$/i)
        expect(rel).not.toMatch(/\.(woff2?|ttf|otf|eot)$/i)
      }
    })
  })

  // =========================================================================
  // 2. Scheme B Claim Handoff
  // =========================================================================
  describe('2. Scheme B Claim Handoff (claim-handoff, LandingPage, TripProvider)', () => {
    it('isValidPartnerSlug & getPartnerBySlug block prototype keys/traversal and accept fumu', () => {
      for (const bad of ['constructor', 'toString', '__proto__', 'unknown', '', '../', '../etc', 'fumu/1']) {
        expect(isValidPartnerSlug(bad)).toBe(false)
        expect(getPartnerBySlug(bad)).toBeNull()
      }

      expect(isValidPartnerSlug('fumu')).toBe(true)
      expect(getPartnerBySlug('fumu')?.slug).toBe('fumu')
    })

    it('getPartnerClaimDisplayMeta returns natural offline-map copy with zero quota jargon (zh & en)', () => {
      const zhMeta = getPartnerClaimDisplayMeta('fumu', 'zh')
      const enMeta = getPartnerClaimDisplayMeta('fumu', 'en')
      expect(zhMeta).not.toBeNull()
      expect(enMeta).not.toBeNull()

      expect(zhMeta!.bannerText).toBe(
        '即將為你免費收錄《浮暮咖啡・高醫深夜散步地圖》，輸入暱稱即可開啟離線地圖'
      )
      expect(enMeta!.bannerText).toBe(
        'Ready to save "Fumu Coffee · Kaohsiung Night Walk" for free. Enter a nickname to open the offline map.'
      )

      for (const text of [zhMeta!.bannerText, enMeta!.bannerText, zhMeta!.badgeText, enMeta!.badgeText]) {
        expect(text).not.toContain('不佔行程上限')
        expect(text).not.toContain('3-trip limit')
      }
      expect(getPartnerClaimDisplayMeta('unknown', 'zh')).toBeNull()
    })

    it('readPendingPartnerClaim rejects expired, future-dated, and malformed JSON while retaining valid claims', () => {
      const now = 1_766_660_000_000
      vi.spyOn(Date, 'now').mockReturnValue(now)

      // Expired (> 10 min)
      sessionStorage.setItem(
        PARTNER_CLAIM_STORAGE_KEY,
        JSON.stringify({ slug: 'fumu', createdAt: now - 10 * 60_000 - 1 })
      )
      expect(readPendingPartnerClaim()).toBeNull()
      expect(sessionStorage.getItem(PARTNER_CLAIM_STORAGE_KEY)).toBeNull()

      // Future-dated (> Date.now() + 60_000)
      sessionStorage.setItem(
        PARTNER_CLAIM_STORAGE_KEY,
        JSON.stringify({ slug: 'fumu', createdAt: now + 61_000 })
      )
      expect(readPendingPartnerClaim()).toBeNull()
      expect(sessionStorage.getItem(PARTNER_CLAIM_STORAGE_KEY)).toBeNull()

      // Malformed JSON
      sessionStorage.setItem(PARTNER_CLAIM_STORAGE_KEY, '{bad-json')
      expect(readPendingPartnerClaim()).toBeNull()
      expect(sessionStorage.getItem(PARTNER_CLAIM_STORAGE_KEY)).toBeNull()

      // Valid claim
      sessionStorage.setItem(
        PARTNER_CLAIM_STORAGE_KEY,
        JSON.stringify({ slug: 'fumu', createdAt: now - 5_000 })
      )
      expect(readPendingPartnerClaim()).toEqual({ slug: 'fumu', createdAt: now - 5_000 })
    })

    it('LandingPage handles ?claim_partner=fumu safely, preserves other query params, and rejects invalid slugs', () => {
      window.history.replaceState(null, '', '/?claim_partner=fumu&trip=123')
      const { unmount } = render(
        <LanguageProvider>
          <LandingPage />
        </LanguageProvider>
      )

      expect(screen.getByTestId('partner-claim-welcome-banner')).toBeInTheDocument()
      expect(readPendingPartnerClaim()?.slug).toBe('fumu')
      expect(window.location.search).toBe('?trip=123')
      expect(sessionStorage.getItem('pending_deep_link')).toContain('trip=123')
      unmount()

      for (const invalidSlug of ['constructor', 'unknown']) {
        sessionStorage.clear()
        window.history.replaceState(null, '', `/?claim_partner=${invalidSlug}&trip=456`)
        const { unmount: unmountBad } = render(
          <LanguageProvider>
            <LandingPage />
          </LanguageProvider>
        )
        expect(screen.queryByTestId('partner-claim-welcome-banner')).toBeNull()
        expect(sessionStorage.getItem(PARTNER_CLAIM_STORAGE_KEY)).toBeNull()
        expect(window.location.search).toBe('?trip=456')
        unmountBad()
      }
    })

    it('TripProvider auto-claims once for online UUID users, switches activeTripId, skips tbj_rec_/offline, and keeps pending claim on 500', async () => {
      const mutateSpy = vi.fn().mockResolvedValue(undefined)
      useTripsMock.mockImplementation(() => ({
        trips: [{ id: 'trip-partner-123', title: '浮暮咖啡・高醫深夜散步地圖' }],
        isLoading: false,
        isError: false,
        mutate: mutateSpy,
      }))

      // 1. Offline guard: does not call API and preserves pending claim
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
      localStorage.setItem('user_uuid', VALID_USER_UUID)
      useTripStore.setState({ userId: VALID_USER_UUID })
      sessionStorage.setItem(
        PARTNER_CLAIM_STORAGE_KEY,
        JSON.stringify({ slug: 'fumu', createdAt: Date.now() })
      )

      const claimSpy = vi.spyOn(partnerTripsApi, 'claim').mockResolvedValue({
        status: 'claimed',
        trip_id: 'trip-partner-123',
        partner_slug: 'fumu',
        title: '浮暮咖啡・高醫深夜散步地圖',
      })

      const { unmount: unmountOffline } = render(
        <TripProvider>
          <div />
        </TripProvider>
      )
      expect(claimSpy).not.toHaveBeenCalled()
      expect(readPendingPartnerClaim()?.slug).toBe('fumu')
      unmountOffline()

      // 2. tbj_rec_* guard: does not call API and preserves pending claim
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
      const recUserId = 'tbj_rec_deadbeef_0123456789abcdef0123456789abcdef'
      localStorage.setItem('user_uuid', recUserId)
      useTripStore.setState({ userId: recUserId })
      const { unmount: unmountRec } = render(
        <TripProvider>
          <div />
        </TripProvider>
      )
      expect(claimSpy).not.toHaveBeenCalled()
      expect(readPendingPartnerClaim()?.slug).toBe('fumu')
      unmountRec()

      // 3. Transient 500 error: calls claim once, retains pending claim in sessionStorage for retry
      localStorage.setItem('user_uuid', VALID_USER_UUID)
      useTripStore.setState({ userId: VALID_USER_UUID })
      claimSpy.mockRejectedValueOnce(Object.assign(new Error('Upstream 500'), { status: 500 }))

      const { unmount: unmountErr } = render(
        <TripProvider>
          <div />
        </TripProvider>
      )
      await waitFor(() => {
        expect(claimSpy).toHaveBeenCalledTimes(1)
        expect(toastSpies.error).toHaveBeenCalled()
      })
      expect(readPendingPartnerClaim()?.slug).toBe('fumu')
      unmountErr()

      // 4. Online valid UUID success: claims once, switches activeTripId, clears sessionStorage after success
      claimSpy.mockClear()
      claimSpy.mockResolvedValueOnce({
        status: 'claimed',
        trip_id: 'trip-partner-123',
        partner_slug: 'fumu',
        title: '浮暮咖啡・高醫深夜散步地圖',
      })

      render(
        <TripProvider>
          <div />
        </TripProvider>
      )

      await waitFor(() => {
        expect(claimSpy).toHaveBeenCalledTimes(1)
        expect(claimSpy).toHaveBeenCalledWith('fumu')
        expect(useTripStore.getState().activeTripId).toBe('trip-partner-123')
      })
      expect(localStorage.getItem('active_trip_id')).toBe('trip-partner-123')
      expect(sessionStorage.getItem(PARTNER_CLAIM_STORAGE_KEY)).toBeNull()
      expect(mutateSpy).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // 3. Partner Portal Engine
  // =========================================================================
  describe('3. Partner Portal Engine (/pt, /pt/[slug], Registry, Offer, Rx, SpatialMap, i18n)', () => {
    it('/pt root redirects to /official', () => {
      PartnerRootPage()
      expect(mockRedirect).toHaveBeenCalledWith('/official')
    })

    it('fumu registry config validates active status, verified address, measured transit anchors, and zero 後驛 mention', () => {
      const fumu = getPartnerBySlug('fumu')
      expect(fumu).not.toBeNull()
      expect(fumu!.status).toBe('active')
      expect(fumu!.indexable).toBe(true)
      expect(fumu!.addressZh).toContain('復興一路 205 巷 18 號')
      expect(fumu!.googleMapsUrl).toContain('travelmode=walking')
      expect(fumu!.businessHours.verifiedSchedule).toBe(false)

      const anchors = fumu!.transitAnchors
      expect(anchors.some((a) => a.nameZh.includes('民族站') && a.walkMinutes === 10.5)).toBe(true)
      expect(anchors.some((a) => a.nameZh.includes('高雄車站 R11') && a.walkMinutes === 10.9)).toBe(true)
      expect(anchors.some((a) => a.nameZh.includes('熱河一街') && a.walkMinutes === 11)).toBe(true)
      expect(anchors.some((a) => a.nameZh.includes('高醫大') && a.walkMinutes === 15)).toBe(true)

      expect(JSON.stringify(fumu)).not.toContain('後驛')
      expect(JSON.stringify(partnerTranslations)).not.toContain('後驛')
    })

    it('toSafeExternalHref & buildDirectCloudinaryOgUrl block injection vectors and pass benign URLs', () => {
      for (const badHref of [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'https://evil.com\\path',
        'https://example.com/\x00test',
        'https://user:pass@evil.com',
        'https://@evil.com',
        '//evil.com/path',
        '',
      ]) {
        expect(toSafeExternalHref(badHref)).toBeNull()
      }

      expect(toSafeExternalHref('https://www.instagram.com/fumu_coffee/')).toBe(
        'https://www.instagram.com/fumu_coffee/'
      )

      expect(
        buildDirectCloudinaryOgUrl('https://res.cloudinary.com/demo/image/upload/v1234567/fumu.jpg')
      ).toBe('https://res.cloudinary.com/demo/image/upload/w_1200,h_630,c_fill,g_auto,f_jpg,q_auto/v1234567/fumu.jpg')

      for (const badOg of [
        'https://www.tabijiapp.com/api/cloudinary-proxy?url=foo',
        'https://res.cloudinary.com/demo/image/upload/v1/icon.svg',
        'https://evil.com/demo/image/upload/v1/a.jpg',
        'https://res.cloudinary.com/demo/image/upload/v1/a.jpg?foo=1',
        'https://user@res.cloudinary.com/demo/image/upload/v1/a.jpg',
        'http://res.cloudinary.com/demo/image/upload/v1/a.jpg',
        null,
      ]) {
        const res = buildDirectCloudinaryOgUrl(badOg)
        expect(res).toBe(DEFAULT_PARTNER_OG_IMAGE)
        expect(res).not.toContain('cloudinary-proxy')
        expect(res).not.toContain('.svg')
      }
    })

    it('PartnerVenueView renders active, draft_demo, and ended lifecycle states cleanly without throwing', () => {
      const fumu = getPartnerBySlug('fumu')!

      const { unmount: u1 } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={{ ...fumu, status: 'active' }} />
        </PartnerLanguageProvider>
      )
      expect(screen.getByRole('link', { name: /存進 Tabiji 離線地圖/ })).toHaveAttribute(
        'href',
        '/?claim_partner=fumu'
      )
      u1()

      const { unmount: u2 } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={{ ...fumu, status: 'draft_demo' }} />
        </PartnerLanguageProvider>
      )
      expect(screen.getByText(partnerTranslations.zh.pt_draft_banner)).toBeInTheDocument()
      u2()

      render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={{ ...fumu, status: 'ended' }} />
        </PartnerLanguageProvider>
      )
      expect(screen.getByText(partnerTranslations.zh.pt_ended_banner)).toBeInTheDocument()
      expect(screen.getByText(partnerTranslations.zh.pt_claim_ended_note)).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /存進 Tabiji 離線地圖/ })).toBeNull()
    })

    it('enforces Tabiji Washi anti-AI-slop hard budgets, overflow-x-clip sticky fix, and zero banned phrases', () => {
      const fumu = getPartnerBySlug('fumu')!

      // 1. Sticky header layout regression guard (overflow-x-clip, never overflow-x-hidden)
      const ptLayoutSrc = fs.readFileSync(
        path.join(FRONTEND_DIR, 'app', 'pt', '[slug]', 'layout.tsx'),
        'utf8'
      )
      expect(ptLayoutSrc).toContain('overflow-x-clip')
      expect(ptLayoutSrc).not.toContain('overflow-x-hidden')
      expect(ptLayoutSrc).toContain('#F6F5EE')

      // 2. Zero animate-ping, zero backdrop-blur, zero shadow-2xl, zero font-extrabold across partner UI
      const partnerUiFiles = [
        ...fs.readdirSync(path.join(FRONTEND_DIR, 'components', 'partners')).map((f) => `components/partners/${f}`),
        'app/pt/[slug]/layout.tsx',
        'app/pt/[slug]/page.tsx',
        'app/pt/[slug]/not-found.tsx',
      ]
      for (const rel of partnerUiFiles) {
        const src = fs.readFileSync(path.join(FRONTEND_DIR, rel), 'utf8')
        expect(src, `${rel} must not use animate-ping`).not.toContain('animate-ping')
        expect(src, `${rel} must not use backdrop-blur`).not.toContain('backdrop-blur')
        expect(src, `${rel} must not use shadow-2xl`).not.toContain('shadow-2xl')
        expect(src, `${rel} must not use font-extrabold`).not.toContain('font-extrabold')
      }

      // 3. Zero banned AI-slop terms across registry, translations, and components
      const bannedPhrases = [
        '靜謐微光',
        '暖燈與手沖香氣',
        '另一種節奏',
        'FOSSGIS',
        'OSRM',
        '高對比暖白介面',
        '即時秒數防偽時鐘',
        'NT$0 無償合作',
        '不佔免費 3 行程額度',
        '大五藥學系旅人手札',
        '急性圖書館疲勞',
        '白日社交過載',
        '高醫校徽',
        '官方授權',
        '後驛',
      ]
      const copyFiles = [
        'lib/partners/registry.ts',
        'lib/i18n/partner.ts',
        ...fs.readdirSync(path.join(FRONTEND_DIR, 'components', 'partners')).map((f) => `components/partners/${f}`),
      ]
      for (const rel of copyFiles) {
        const src = fs.readFileSync(path.join(FRONTEND_DIR, rel), 'utf8')
        for (const phrase of bannedPhrases) {
          expect(src, `${rel} must not contain banned phrase "${phrase}"`).not.toContain(phrase)
        }
      }

      // 4. DOM word-count & rounded-full hard budgets (zh <= 320 CJK chars, en <= 180 words, rounded-full <= 4)
      const { container: zhContainer, unmount: unmountZh } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={fumu} />
        </PartnerLanguageProvider>
      )
      const zhText = zhContainer.textContent || ''
      const zhCjkCount = (zhText.match(/[\u4e00-\u9fff]/g) || []).length
      expect(zhCjkCount).toBeLessThanOrEqual(320)
      expect(zhContainer.querySelectorAll('.rounded-full').length).toBeLessThanOrEqual(4)
      expect(zhText).not.toContain('營業中')
      unmountZh()

      window.history.replaceState(null, '', '/pt/fumu?lang=en')
      const { container: enContainer, unmount: unmountEn } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={fumu} />
        </PartnerLanguageProvider>
      )
      const enText = enContainer.textContent || ''
      const enWords = enText.trim().split(/\s+/).filter(Boolean)
      expect(enWords.length).toBeLessThanOrEqual(180)
      unmountEn()
    })

    it('resolves 4 languages by priority (?lang= > sessionStorage > navigator.languages) and waits for isLanguageResolved before firing page_view', async () => {
      const fumu = getPartnerBySlug('fumu')!

      // 1. navigator.languages auto-detection: ja-JP -> ja, ko-KR -> ko, fr-FR -> en
      for (const [langs, expected] of [
        [['ja-JP', 'ja'], 'ja'],
        [['ko-KR', 'ko'], 'ko'],
        [['fr-FR', 'en-US'], 'en'],
        [['zh-TW', 'zh'], 'zh'],
      ] as const) {
        sessionStorage.clear()
        window.history.replaceState(null, '', '/pt/fumu')
        Object.defineProperty(navigator, 'languages', { configurable: true, value: langs })
        const Probe = () => {
          const { language } = usePartnerLanguage()
          return <span data-testid="auto-lang">{language}</span>
        }
        const { unmount } = render(
          <PartnerLanguageProvider>
            <Probe />
          </PartnerLanguageProvider>
        )
        expect(screen.getByTestId('auto-lang')).toHaveTextContent(expected)
        unmount()
      }

      // 2. ?lang=ja overrides navigator.languages and page_view fires ONCE with lang: "ja" (no zh race)
      sessionStorage.clear()
      Object.defineProperty(navigator, 'languages', { configurable: true, value: ['zh-TW'] })
      window.history.replaceState(null, '', '/pt/fumu?lang=ja')

      const telemetryModule = await import('@/lib/partners/telemetry')
      const trackSpy = vi.spyOn(telemetryModule, 'trackPartnerEvent')

      render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={fumu} />
        </PartnerLanguageProvider>
      )

      await waitFor(() => {
        const pageViews = trackSpy.mock.calls.filter((c) => c[1] === 'page_view')
        expect(pageViews).toHaveLength(1)
        expect(pageViews[0][2]).toBe('ja')
      })
      expect(document.documentElement.lang).toBe('ja')
      expect(screen.getByRole('link', { name: /Tabiji に保存/ })).toHaveAttribute(
        'href',
        '/?claim_partner=fumu&lang=en&partner_lang=ja'
      )
    })

    it('supports Scheme B cross-language handoff (?claim_partner=fumu&lang=en&partner_lang=ja) from LandingPage to TripProvider', async () => {
      sessionStorage.clear()
      window.history.replaceState(null, '', '/?claim_partner=fumu&lang=en&partner_lang=ja')

      const { unmount } = render(
        <LanguageProvider>
          <LandingPage />
        </LanguageProvider>
      )
      expect(screen.getByTestId('partner-claim-welcome-banner')).toBeInTheDocument()
      expect(readPendingPartnerClaim()?.lang).toBe('ja')
      expect(window.location.search).not.toContain('claim_partner')
      expect(window.location.search).not.toContain('partner_lang')
      unmount()

      localStorage.setItem('user_uuid', VALID_USER_UUID)
      useTripStore.setState({ userId: VALID_USER_UUID })
      const claimSpy = vi.spyOn(partnerTripsApi, 'claim').mockResolvedValueOnce({
        status: 'claimed',
        trip_id: 'trip-ja-001',
        partner_slug: 'fumu',
        title: '浮暮コーヒー・高雄深夜散歩マップ',
      })

      render(
        <TripProvider>
          <div />
        </TripProvider>
      )

      await waitFor(() => {
        expect(claimSpy).toHaveBeenCalledWith('fumu', 'ja')
        // Foreign visitor Scheme B handoff must show English toast even before localStorage.app_language is set
        expect(toastSpies.success).toHaveBeenCalledWith(
          expect.stringContaining('Saved "浮暮コーヒー・高雄深夜散歩マップ" to your trips!')
        )
      })
    })

    it('opens PartnerTaxiCard & PartnerOrderCard cleanly and supports clipboard copy & Hot/Iced/Here/ToGo toggles', async () => {
      const fumu = getPartnerBySlug('fumu')!
      const writeTextSpy = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: writeTextSpy },
      })

      window.history.replaceState(null, '', '/pt/fumu?lang=en')
      render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={fumu} />
        </PartnerLanguageProvider>
      )

      // 1. Taxi Card interaction
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.en.pt_taxi_button }))
      expect(screen.getByTestId('taxi-address-zh')).toHaveTextContent(fumu.addressZh)
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.en.pt_taxi_copy }))
      await waitFor(() => {
        expect(writeTextSpy).toHaveBeenCalledWith(fumu.addressZh)
      })
      fireEvent.click(screen.getAllByRole('button', { name: partnerTranslations.en.pt_taxi_close })[0])

      // 2. Barista Point-to-Order Card interaction (drink with temp toggle + fresh state on item switch)
      fireEvent.click(screen.getByRole('button', { name: /Single-Origin Pour-Over/ }))
      expect(screen.getByTestId('order-barista-summary')).toHaveTextContent('冰 · 內用｜深夜單品手沖')
      fireEvent.click(screen.getByRole('button', { name: /熱 · Hot/ }))
      fireEvent.click(screen.getByRole('button', { name: /外帶 · To Go/ }))
      expect(screen.getByTestId('order-barista-summary')).toHaveTextContent('熱 · 外帶｜深夜單品手沖')
      fireEvent.click(screen.getAllByRole('button', { name: partnerTranslations.en.pt_order_close })[0])

      // Opening another menu item starts fresh instead of leaking Hot/To Go from previous item
      fireEvent.click(screen.getByRole('button', { name: /Café Latte/ }))
      expect(screen.getByTestId('order-barista-summary')).toHaveTextContent('冰 · 內用｜溫潤拿鐵')
      fireEvent.click(screen.getAllByRole('button', { name: partnerTranslations.en.pt_order_close })[0])

      // Rejected clipboard write in IAB must NOT display false "Copied" feedback
      const rejectClipboardSpy = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: rejectClipboardSpy },
      })
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.en.pt_taxi_button }))
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.en.pt_taxi_copy }))
      await waitFor(() => {
        expect(rejectClipboardSpy).toHaveBeenCalledWith(fumu.addressZh)
      })
      expect(screen.queryByText(partnerTranslations.en.pt_taxi_copied)).toBeNull()
      fireEvent.click(screen.getAllByRole('button', { name: partnerTranslations.en.pt_taxi_close })[0])

      // Legacy WebView without navigator.clipboard falls back safely to document.execCommand('copy')
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      })
      const execCmdSpy = vi.fn().mockReturnValue(true)
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: execCmdSpy,
      })
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.en.pt_taxi_button }))
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.en.pt_taxi_copy }))
      await waitFor(() => {
        expect(execCmdSpy).toHaveBeenCalledWith('copy')
        expect(screen.getByText(partnerTranslations.en.pt_taxi_copied)).toBeInTheDocument()
      })
      fireEvent.click(screen.getAllByRole('button', { name: partnerTranslations.en.pt_taxi_close })[0])

      // Standalone dessert order card hides Hot/Iced buttons and shows Japanese 2-tier dining labels cleanly
      render(
        <PartnerOrderCard
          item={fumu.menuHighlights[2]}
          onClose={vi.fn()}
          language="ja"
        />
      )
      expect(screen.queryByRole('button', { name: /熱 · Hot/ })).toBeNull()
      expect(screen.getByRole('button', { name: /內用 · Here.*店内/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /外帶 · To Go.*持ち帰り/ })).toBeInTheDocument()
      expect(screen.getByTestId('order-barista-summary')).toHaveTextContent('內用｜手作深夜甜點')

      // Standalone PartnerTaxiCard closes cleanly
      const onCloseTaxi = vi.fn()
      render(
        <PartnerTaxiCard
          isOpen={true}
          onClose={onCloseTaxi}
          partner={fumu}
          language="ko"
        />
      )
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onCloseTaxi).toHaveBeenCalled()
    })

    it('PartnerNotFound renders localized 4-language washi 404 copy cleanly', () => {
      for (const lang of ['zh', 'en', 'ja', 'ko'] as const) {
        sessionStorage.clear()
        window.history.replaceState(null, '', `/pt/missing?lang=${lang}`)
        const { unmount } = render(
          <PartnerLanguageProvider>
            <PartnerNotFound />
          </PartnerLanguageProvider>
        )
        expect(screen.getByText(partnerTranslations[lang].pt_not_found_title)).toBeInTheDocument()
        expect(screen.getByRole('link', { name: partnerTranslations[lang].pt_not_found_back })).toHaveAttribute(
          'href',
          '/official'
        )
        unmount()
      }
    })

    it('PartnerOfferSheet displays perforated paper pass, Asia/Taipei 1Hz clock, and passes React Compiler/render-purity checks', () => {
      vi.useFakeTimers()
      // 2026-12-25T14:15:30Z === 2026/12/25 22:15:30 in Asia/Taipei regardless of host TZ
      vi.setSystemTime(new Date('2026-12-25T14:15:30Z'))

      const fumu = getPartnerBySlug('fumu')!
      render(
        <PartnerOfferSheet
          isOpen={true}
          onClose={vi.fn()}
          partner={fumu}
          language="zh"
        />
      )

      expect(screen.getByText(/Tabiji × 浮暮聯名禮遇即將登場/)).toBeInTheDocument()
      const dialog = screen.getByRole('dialog')
      expect(dialog.innerHTML).toContain('bg-[#FAF8F2]')
      // True transparent SVG perforation notches (zero opaque gray fake-circle hacks or rounded-full pills)
      expect(screen.getByTestId('offer-perforation-seam')).toBeInTheDocument()
      expect(dialog.innerHTML).not.toContain('#7E7D78')
      expect(dialog.querySelectorAll('.rounded-full')).toHaveLength(0)
      expect(screen.getByTestId('offer-taipei-clock')).toHaveTextContent('2026/12/25 22:15:30')

      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(screen.getByTestId('offer-taipei-clock')).toHaveTextContent('2026/12/25 22:15:31')
      vi.useRealTimers()

      // Static & React Compiler invariants across ALL partner modules + AppChromeRouteGate
      const noTryFinallyFiles = [
        ...fs.readdirSync(path.join(FRONTEND_DIR, 'components', 'partners')).map((f) => `components/partners/${f}`),
        ...fs.readdirSync(path.join(FRONTEND_DIR, 'lib', 'partners')).map((f) => `lib/partners/${f}`),
        'components/core/AppChromeRouteGate.tsx',
      ]

      for (const rel of noTryFinallyFiles) {
        const src = fs.readFileSync(path.join(FRONTEND_DIR, rel), 'utf8')
        expect(src, `${rel} must not use try/finally (AD-315)`).not.toMatch(/\bfinally\s*\{/)
      }

      for (const componentRel of [
        'components/partners/PartnerOfferSheet.tsx',
        'components/partners/PartnerPrescriptionCard.tsx',
        'components/partners/PartnerVenueView.tsx',
        'components/partners/PartnerSpatialMap.tsx',
        'components/partners/PartnerTaxiCard.tsx',
        'components/partners/PartnerOrderCard.tsx',
        'components/partners/FumuLogo.tsx',
        'app/pt/[slug]/not-found.tsx',
        'components/core/AppChromeRouteGate.tsx',
      ]) {
        const compiled = compileWithReactCompiler(componentRel)
        expect(compiled.transformed).toBe(true)
        expect(compiled.errors).toEqual([])
      }

      // Render-body purity: Date.now() / new Date() must not appear in render bodies (only inside useEffect)
      for (const rel of [
        'components/partners/PartnerOfferSheet.tsx',
        'components/partners/PartnerVenueView.tsx',
        'components/partners/PartnerPrescriptionCard.tsx',
      ]) {
        const src = fs.readFileSync(path.join(FRONTEND_DIR, rel), 'utf8')
        expect(src).not.toContain('Date.now(')
        const lines = src.split(/\r?\n/)
        const newDateLines = lines.filter((l) => l.includes('new Date('))
        expect(newDateLines.length).toBeGreaterThanOrEqual(1)
        const effectBlocks = src.match(/useEffect\s*\([\s\S]*?\}\s*,\s*\[/g) || []
        const allInEffects = newDateLines.every((line) =>
          effectBlocks.some((block) => block.includes(line.trim()))
        )
        expect(allInEffects).toBe(true)
      }
    })

    it('PartnerPrescriptionCard renders 0ms SVG preview, switches moods, omits banned prose/crest, and exports PNG on demand with minimal Canvas mock', () => {
      const fumu = getPartnerBySlug('fumu')!
      const rxSrc = fs.readFileSync(
        path.join(FRONTEND_DIR, 'components', 'partners', 'PartnerPrescriptionCard.tsx'),
        'utf8'
      )
      expect(rxSrc).not.toContain('高醫校徽')
      expect(rxSrc).not.toContain('官方授權')

      const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')

      // 1. Default jsdom (0ms HTML/SVG preview; getContext('2d') NOT called on open!)
      const { unmount } = render(
        <PartnerPrescriptionCard
          isOpen={true}
          onClose={vi.fn()}
          partner={fumu}
          language="zh"
        />
      )
      expect(screen.getByTestId('rx-paper-svg-preview')).toBeInTheDocument()
      expect(getContextSpy).not.toHaveBeenCalled()
      expect(document.body.textContent).not.toContain('高醫校徽')
      expect(document.body.textContent).not.toContain('官方授權')

      const secondMoodBtn = screen.getByRole('button', { name: fumu.prescription.moods[1].labelZh })
      fireEvent.click(secondMoodBtn)
      expect(secondMoodBtn).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText(fumu.prescription.moods[1].rxCode)).toBeInTheDocument()
      unmount()

      // 2. Minimal mocked 2D canvas context (deliberately omits arc & setLineDash to prove defensive guards)
      const mockCtx = {
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        fillText: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
      }
      getContextSpy.mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D)
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
        'data:image/png;base64,MOCK_FLAT_PAPER_PNG'
      )

      const onSaveCard = vi.fn()
      render(
        <PartnerPrescriptionCard
          isOpen={true}
          onClose={vi.fn()}
          partner={fumu}
          language="zh"
          onSaveCard={onSaveCard}
        />
      )

      // Still 0ms SVG before user requests PNG
      expect(getContextSpy).not.toHaveBeenCalled()

      // Clicking "產生長按儲存圖" renders flat-paper PNG on demand
      fireEvent.click(screen.getByRole('button', { name: partnerTranslations.zh.pt_rx_long_press_btn }))
      expect(getContextSpy).toHaveBeenCalledTimes(1)
      expect(onSaveCard).toHaveBeenCalledWith('focus')

      const img = screen.getByAltText(fumu.prescription.titleZh) as HTMLImageElement
      expect(img.src).toBe('data:image/png;base64,MOCK_FLAT_PAPER_PNG')
      // Regression guard: globals.css forces `.select-none { -webkit-touch-callout: none !important; }`
      // which blocks iOS Safari long-press Save-to-Photos — the exported PNG <img> MUST NOT use select-none.
      expect(img.classList.contains('select-none')).toBe(false)
    })

    it('PartnerSpatialMap uses MAP_STYLES.VECTOR, fits anchor + venue bounds on click, excludes usePoiPool/user_uuid, and fetches fallback route with credentials: omit', async () => {
      const fumu = getPartnerBySlug('fumu')!
      const mapSrc = fs.readFileSync(
        path.join(FRONTEND_DIR, 'components', 'partners', 'PartnerSpatialMap.tsx'),
        'utf8'
      )
      expect(mapSrc).not.toContain('usePoiPool')
      expect(mapSrc).not.toContain('user_uuid')

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            route: {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: [[120.3021, 22.6396], [120.3081576, 22.6378855]] },
              properties: {},
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      globalThis.fetch = fetchMock as unknown as typeof fetch

      render(<PartnerSpatialMap partner={fumu} language="zh" />)

      await waitFor(() => {
        expect(getCapturedMapProps().mapStyle).toBe(MAP_STYLES.VECTOR)
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/route',
          expect.objectContaining({
            method: 'POST',
            credentials: 'omit',
          })
        )
      })

      // Clicking a transit anchor frames BOTH anchor and venue via fitBounds
      fireEvent.click(screen.getByRole('button', { name: fumu.transitAnchors[0].nameZh }))
      expect(mockMapFitBounds).toHaveBeenCalledTimes(1)
      const [boundsArg] = mockMapFitBounds.mock.calls[0]
      expect(boundsArg[0][0]).toBeLessThanOrEqual(fumu.coordinates.lng)
      expect(boundsArg[1][0]).toBeGreaterThanOrEqual(fumu.coordinates.lng)
    })

    it('PartnerVenueView scrolls off-screen map into view and clears activeStepNumber when clicking a Walking Distances anchor', () => {
      const fumu = getPartnerBySlug('fumu')!
      const scrollSpy = vi.fn()
      HTMLElement.prototype.scrollIntoView = scrollSpy

      const { container } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={fumu} />
        </PartnerLanguageProvider>
      )

      // No step should be falsely highlighted on initial overview load
      const step1Btn = screen.getByRole('button', { name: new RegExp(fumu.alleySteps[0].titleZh) })
      expect(step1Btn.className).not.toContain('bg-[#EFECE2]/80')

      // Simulate scrolling down past the map (map top is above sticky header at -240px)
      const mapSection = container.querySelector('section.scroll-mt-20') as HTMLElement
      expect(mapSection).not.toBeNull()
      vi.spyOn(mapSection, 'getBoundingClientRect').mockReturnValue({
        top: -240,
        bottom: 60,
        left: 0,
        right: 390,
        width: 390,
        height: 300,
        x: 0,
        y: -240,
        toJSON: () => ({}),
      })

      // Select step 1 first, then click transit anchor -> step 1 highlight clears AND map scrolls into view
      fireEvent.click(step1Btn)
      expect(step1Btn.className).toContain('bg-[#EFECE2]/80')

      scrollSpy.mockClear()
      fireEvent.click(screen.getByRole('button', { name: /台鐵民族站.*10\.5 min/ }))
      expect(step1Btn.className).not.toContain('bg-[#EFECE2]/80')
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    })

    it('PartnerVenueView renders https step/hero images safely, blocks http/javascript, hides onError cleanly, renders 0 placeholder when absent, and displays priceLabel conditionally', () => {
      const fumu = getPartnerBySlug('fumu')!

      // 1. toSafePartnerImageUrl enforces HTTPS-only and transforms Cloudinary URLs
      expect(
        toSafePartnerImageUrl('https://res.cloudinary.com/demo/image/upload/v123/step1.jpg', 640)
      ).toMatch(/^https:\/\//)
      expect(
        toSafePartnerImageUrl('https://res.cloudinary.com/demo/image/upload/v123/step1.jpg', 640)
      ).toContain('/w_640/v123/step1.jpg')
      for (const badImg of [
        'http://res.cloudinary.com/demo/image/upload/v123/step1.jpg',
        'HTTP://example.com/step1.jpg',
        'javascript:alert(1)',
        'data:image/png;base64,AAAA',
        'https://user:pass@res.cloudinary.com/demo/image/upload/v1/a.jpg',
        '',
        null,
        undefined,
      ]) {
        expect(toSafePartnerImageUrl(badImg, 640)).toBeNull()
      }

      // 2. Default fumu without imageUrl or priceLabel renders zero <img>, zero aspect-[16/10] placeholder
      const { container: emptyContainer, unmount: unmountEmpty } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={fumu} />
        </PartnerLanguageProvider>
      )
      expect(emptyContainer.querySelectorAll('img')).toHaveLength(0)
      expect(emptyContainer.innerHTML).not.toContain('aspect-[16/10]')
      unmountEmpty()

      // 3. Configured https step photo, blocked http/javascript step photos, and conditional priceLabel
      const partnerWithMedia = {
        ...fumu,
        heroImageUrl: 'http://insecure.example.com/hero.jpg',
        alleySteps: [
          {
            ...fumu.alleySteps[0],
            imageUrl: 'https://res.cloudinary.com/demo/image/upload/v100/lane205-step1.jpg',
          },
          {
            ...fumu.alleySteps[1],
            imageUrl: 'http://res.cloudinary.com/demo/image/upload/v100/lane205-step2.jpg',
          },
          {
            ...fumu.alleySteps[2],
            imageUrl: 'javascript:alert(1)',
          },
        ],
        menuHighlights: [
          { ...fumu.menuHighlights[0], priceLabel: ' NT$160 ' },
          { ...fumu.menuHighlights[1], priceLabel: '   ' },
          { ...fumu.menuHighlights[2], priceLabel: undefined },
        ],
      }

      const { container, rerender } = render(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={partnerWithMedia} />
        </PartnerLanguageProvider>
      )

      // Only the single HTTPS alley step photo is rendered (http hero/step2 & javascript step3 are blocked)
      const imgs = container.querySelectorAll('img')
      expect(imgs).toHaveLength(1)
      const stepImg = imgs[0] as HTMLImageElement
      expect(stepImg.getAttribute('src')).toMatch(/^https:\/\//)
      expect(stepImg.getAttribute('src')).toContain('/w_640/v100/lane205-step1.jpg')
      expect(stepImg.getAttribute('loading')).toBe('lazy')
      expect(stepImg.getAttribute('decoding')).toBe('async')
      expect(stepImg.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(stepImg.classList.contains('select-none')).toBe(false)
      expect(stepImg.closest('.aspect-\\[16\\/10\\]')).not.toBeNull()
      expect(container.innerHTML).not.toContain('shadow-2xl')

      // Menu priceLabel: trimmed value rendered with tabular-nums, whitespace/undefined omitted
      const priceEl = screen.getByText('NT$160')
      expect(priceEl.className).toContain('font-mono')
      expect(priceEl.className).toContain('tabular-nums')
      expect(priceEl.className).toContain('text-[#625E56]')

      // onError silently hides the failed image without leaving a broken placeholder box
      fireEvent.error(stepImg)
      expect(container.querySelectorAll('img')).toHaveLength(0)
      expect(container.innerHTML).not.toContain('aspect-[16/10]')

      // Switching to another partner with a different HTTPS hero + step URL renders cleanly (no stale failure key)
      const otherPartner = {
        ...fumu,
        slug: 'other-cafe',
        heroImageUrl: 'https://res.cloudinary.com/demo/image/upload/v200/other-hero.jpg',
        alleySteps: [
          {
            ...fumu.alleySteps[0],
            imageUrl: 'https://res.cloudinary.com/demo/image/upload/v200/other-step1.jpg',
          },
          ...fumu.alleySteps.slice(1),
        ],
      }
      rerender(
        <PartnerLanguageProvider>
          <PartnerVenueView partner={otherPartner} />
        </PartnerLanguageProvider>
      )
      const nextImgs = container.querySelectorAll('img')
      expect(nextImgs).toHaveLength(2)
      expect(nextImgs[0].getAttribute('src')).toContain('/w_1024/v200/other-hero.jpg')
      expect(nextImgs[1].getAttribute('src')).toContain('/w_640/v200/other-step1.jpg')

      // Hero image onError also hides cleanly without affecting the step image
      fireEvent.error(nextImgs[0])
      const remainingImgs = container.querySelectorAll('img')
      expect(remainingImgs).toHaveLength(1)
      expect(remainingImgs[0].getAttribute('src')).toContain('/w_640/v200/other-step1.jpg')
    })

    it('PartnerOfferSheet renders 4-language offerHint without hardcoded PREVIEW or uppercase/tracking-[0.18em], and hides when empty or non-preview', () => {
      const fumu = getPartnerBySlug('fumu')!
      const expectedByLang = [
        ['zh', fumu.offer.hintZh],
        ['en', fumu.offer.hintEn],
        ['ja', fumu.offer.hintJa],
        ['ko', fumu.offer.hintKo],
      ] as const

      for (const [lang, expectedHint] of expectedByLang) {
        const { unmount } = render(
          <PartnerOfferSheet
            isOpen={true}
            onClose={vi.fn()}
            partner={fumu}
            language={lang}
          />
        )
        const hintEl = screen.getByTestId('offer-preview-hint')
        expect(hintEl).toHaveTextContent(expectedHint)
        expect(hintEl.textContent).not.toBe('PREVIEW')
        expect(hintEl.className).not.toContain('uppercase')
        expect(hintEl.className).not.toContain('tracking-[0.18em]')
        expect(hintEl.className).toContain('tracking-[0.04em]')
        expect(hintEl.className).toContain('text-[11px]')
        expect(screen.queryByText('PREVIEW')).toBeNull()
        unmount()
      }

      // Empty hint does not render an empty pill/box
      const { unmount: unmountEmptyHint } = render(
        <PartnerOfferSheet
          isOpen={true}
          onClose={vi.fn()}
          partner={{
            ...fumu,
            offer: {
              ...fumu.offer,
              isPreviewNeutral: true,
              hintZh: '   ',
              hintEn: '',
              hintJa: '',
              hintKo: '',
            },
          }}
          language="zh"
        />
      )
      expect(screen.queryByTestId('offer-preview-hint')).toBeNull()
      unmountEmptyHint()

      // Non-preview offer hides hint badge
      render(
        <PartnerOfferSheet
          isOpen={true}
          onClose={vi.fn()}
          partner={{
            ...fumu,
            offer: { ...fumu.offer, isPreviewNeutral: false },
          }}
          language="zh"
        />
      )
      expect(screen.queryByTestId('offer-preview-hint')).toBeNull()
    })

    it('registry isPartnerIndexable/getIndexablePartners & sitemap.ts share single source of truth without Date calls', () => {
      const fumu = getPartnerBySlug('fumu')!
      expect(isPartnerIndexable(fumu)).toBe(true)
      expect(isPartnerIndexable({ ...fumu, status: 'draft_demo' })).toBe(false)
      expect(isPartnerIndexable({ ...fumu, status: 'ended' })).toBe(false)
      expect(isPartnerIndexable({ ...fumu, indexable: false })).toBe(false)
      expect(isPartnerIndexable(null)).toBe(false)

      // Custom registry validation: filters draft/ended/noindex/mismatched slug/prototype key/invalid slug & falls back bad dates
      const inheritedProto = { inherited: { ...fumu, slug: 'inherited' } }
      const testRegistry = Object.assign(Object.create(inheritedProto), {
        fumu: { ...fumu, lastModified: '2026-12-26' },
        draft: { ...fumu, slug: 'draft', status: 'draft_demo' as const },
        ended: { ...fumu, slug: 'ended', status: 'ended' as const },
        hidden: { ...fumu, slug: 'hidden', indexable: false },
        mismatch: { ...fumu, slug: 'wrong-slug' },
        constructor: { ...fumu, slug: 'constructor' },
        'BAD_SLUG': { ...fumu, slug: 'BAD_SLUG' },
        'bad-date': { ...fumu, slug: 'bad-date', lastModified: '2026-02-30' },
      }) as Record<string, typeof fumu>

      const filtered = getIndexablePartners(testRegistry)
      expect(filtered.map((p) => p.slug)).toEqual(['fumu', 'bad-date'])
      expect(filtered[0].lastModified).toBe('2026-12-26')
      expect(filtered[1].lastModified).toBe('2026-12-25')

      // sitemap.ts static purity + dynamic linkage to PARTNER_PAGES
      const sitemapSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app', 'sitemap.ts'), 'utf8')
      expect(sitemapSrc).not.toContain('new Date(')
      expect(sitemapSrc).not.toContain('Date.now')
      expect(sitemapSrc).toContain('getIndexablePartners')

      const pageSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app', 'pt', '[slug]', 'page.tsx'), 'utf8')
      expect(pageSrc).toContain('isPartnerIndexable(partner)')

      const initialEntries = sitemap()
      expect(initialEntries.some((e) => e.url === 'https://www.tabijiapp.com/pt/fumu')).toBe(true)

      const originalStatus = PARTNER_PAGES.fumu.status
      let filteredEntries: ReturnType<typeof sitemap> = []
      try {
        PARTNER_PAGES.fumu.status = 'draft_demo'
        filteredEntries = sitemap()
      } finally {
        PARTNER_PAGES.fumu.status = originalStatus
      }
      expect(filteredEntries.some((e) => e.url === 'https://www.tabijiapp.com/pt/fumu')).toBe(false)
    })

    it('telemetry.ts attaches stable 16-hex sid per session, recovers from dirty storage & IAB storage errors, falls back when crypto throws, and resets via __resetPartnerTelemetryForTesting', () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      const originalLocation = window.location
      try {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: { ...originalLocation, hostname: 'www.tabijiapp.com' },
        })

        // 1. Same page shares one 16-char lowercase hex sid across events
        trackPartnerEvent('fumu', 'page_view', 'zh')
        trackPartnerEvent('fumu', 'nav_click', 'zh', 'gmaps')
        expect(fetchMock).toHaveBeenCalledTimes(2)
        const body1 = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)) as { sid: string }
        const body2 = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body)) as { sid: string }
        expect(body1.sid).toMatch(/^[a-f0-9]{16}$/)
        expect(body2.sid).toBe(body1.sid)
        expect(sessionStorage.getItem(PARTNER_TELEMETRY_SID_KEY)).toBe(body1.sid)

        // 2. Dirty/tampered sessionStorage sid is rejected and regenerated cleanly
        sessionStorage.setItem(PARTNER_TELEMETRY_SID_KEY, 'DIRTY_NOT_HEX!')
        const regeneratedSid = getPartnerSessionId()
        expect(regeneratedSid).toMatch(/^[a-f0-9]{16}$/)
        expect(regeneratedSid).not.toBe('DIRTY_NOT_HEX!')
        expect(sessionStorage.getItem(PARTNER_TELEMETRY_SID_KEY)).toBe(regeneratedSid)

        // 3. __resetPartnerTelemetryForTesting resets module memory fallback & crypto fallback produces valid 16-hex sid
        __resetPartnerTelemetryForTesting()
        sessionStorage.clear()
        const getRandomValuesSpy = vi
          .spyOn(globalThis.crypto, 'getRandomValues')
          .mockImplementationOnce(() => {
            throw new Error('Entropy unavailable')
          })
        const fallbackSid = getPartnerSessionId()
        getRandomValuesSpy.mockRestore()
        expect(fallbackSid).toMatch(/^[a-f0-9]{16}$/)

        // 4. IAB / Safari Private Mode where sessionStorage throws SecurityError falls back to in-memory sid consistently
        __resetPartnerTelemetryForTesting()
        const secErr = new DOMException('Storage disabled', 'SecurityError')
        const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw secErr
        })
        const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw secErr
        })
        fetchMock.mockClear()
        expect(() => {
          trackPartnerEvent('fumu', 'page_view', 'en')
          trackPartnerEvent('fumu', 'offer_open', 'en', 'card')
        }).not.toThrow()
        expect(fetchMock).toHaveBeenCalledTimes(2)
        const iabBody1 = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)) as { sid: string }
        const iabBody2 = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body)) as { sid: string }
        expect(iabBody1.sid).toMatch(/^[a-f0-9]{16}$/)
        expect(iabBody2.sid).toBe(iabBody1.sid)
        getSpy.mockRestore()
        setSpy.mockRestore()

        // 5. Non-production host skips network beacon cleanly
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: { ...originalLocation, hostname: 'localhost' },
        })
        fetchMock.mockClear()
        trackPartnerEvent('fumu', 'page_view', 'zh')
        expect(fetchMock).not.toHaveBeenCalled()
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: originalLocation,
        })
      }
    })

    it('partnerTranslations has 1:1 symmetric non-empty keys across all 4 languages (zh, en, ja, ko)', () => {
      const locales = ['en', 'zh', 'ja', 'ko'] as const
      const baseKeys = Object.keys(partnerTranslations.en).sort()
      expect(baseKeys.length).toBeGreaterThan(25)

      for (const locale of locales) {
        const dict = partnerTranslations[locale]
        expect(Object.keys(dict).sort()).toEqual(baseKeys)
        for (const k of baseKeys) {
          const val = dict[k as keyof typeof dict]
          expect(typeof val).toBe('string')
          expect(val.trim().length).toBeGreaterThan(0)
        }
      }
    })
  })

  // =========================================================================
  // 4. Cloudflare edge-shield worker.js VM Sandbox (NO TextDecoder, NO named export)
  // =========================================================================
  describe('4. Cloudflare edge-shield worker.js VM Sandbox (NO TextDecoder, NO named export)', () => {
    it('passes static hygiene (zero named exports, zero TextDecoder, wrangler analytics binding)', () => {
      const workerSource = fs.readFileSync(
        path.join(REPO_ROOT, 'cloudflare', 'edge-shield', 'worker.js'),
        'utf8'
      )
      expect(workerSource).not.toContain('TextDecoder')
      expect(workerSource).not.toMatch(/\bexport\s+(?:const|let|var|function|async\s+function|class|\{)/)
      expect(workerSource).toMatch(/export\s+default\s*\{/)

      const wranglerRaw = fs.readFileSync(
        path.join(REPO_ROOT, 'cloudflare', 'edge-shield', 'wrangler.jsonc'),
        'utf8'
      )
      const wranglerJson = JSON.parse(wranglerRaw) as {
        analytics_engine_datasets?: Array<{ binding: string; dataset: string }>
      }
      expect(wranglerJson.analytics_engine_datasets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            binding: 'PARTNER_ANALYTICS',
            dataset: 'tabiji_partner_events',
          }),
        ])
      )
    })

    it('handles POST /api/pt/event in TextDecoder-free node:vm sandbox with 4 languages, taxi_open/order_open, strict Origin, 1024B limit, 499 abort & 0 PII', async () => {
      const upstreamFetchSpy = vi.fn()
      const { fetch: workerFetch } = loadWorkerModuleWithoutTextDecoder(
        'cloudflare/edge-shield/worker.js',
        upstreamFetchSpy as unknown as typeof fetch
      )

      const writeDataPointSpy = vi.fn()
      const env = {
        PARTNER_ANALYTICS: {
          writeDataPoint: writeDataPointSpy,
        },
      }

      // 1. Valid formatted JSON (with \n indentation) + production Origin -> 204 & 5 blobs (backward-compatible empty sid), 0 PII, 0 upstream fetch
      const formattedJson = JSON.stringify(
        { slug: 'fumu', event: 'page_view', lang: 'zh', target: 'hero' },
        null,
        2
      )
      const okRes = await workerFetch(
        new Request('https://www.tabijiapp.com/api/pt/event', {
          method: 'POST',
          headers: {
            Origin: 'https://www.tabijiapp.com',
            'Content-Type': 'application/json',
            'User-Agent': 'Secret-PII-UA',
            'CF-Connecting-IP': '203.0.113.99',
          },
          body: formattedJson,
        }),
        env,
        {}
      )
      expect(okRes.status).toBe(204)
      expect(upstreamFetchSpy).not.toHaveBeenCalled()
      expect(writeDataPointSpy).toHaveBeenCalledTimes(1)
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'page_view', 'zh', 'hero', ''],
        doubles: [1],
        indexes: ['fumu'],
      })

      // 1b. Four-language & new foreign-guest events (ja + taxi_open, ko + order_open) + optional sid (valid min/16/max / null / empty) -> 204
      for (const payload of [
        { slug: 'fumu', event: 'taxi_open', lang: 'ja', target: 'hero_address' },
        { slug: 'fumu', event: 'order_open', lang: 'ko', target: 'pour-over' },
        { slug: 'fumu', event: 'nav_click', lang: 'en', target: 'gmaps', sid: 'a1b2c3d4e5f60718' },
        { slug: 'fumu', event: 'alley_step', lang: 'zh', target: 'step_1', sid: '01234567' },
        { slug: 'fumu', event: 'map_interact', lang: 'en', target: 'pin', sid: '0123456789abcdef0123456789abcdef' },
        { slug: 'fumu', event: 'share_click', lang: 'zh', target: 'dock_share', sid: null },
        { slug: 'fumu', event: 'ig_click', lang: 'zh', target: 'ig', sid: '' },
      ]) {
        const res = await workerFetch(
          new Request('https://www.tabijiapp.com/api/pt/event', {
            method: 'POST',
            headers: { Origin: 'https://www.tabijiapp.com', 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
          env,
          {}
        )
        expect(res.status).toBe(204)
      }
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'taxi_open', 'ja', 'hero_address', ''],
        doubles: [1],
        indexes: ['fumu'],
      })
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'order_open', 'ko', 'pour-over', ''],
        doubles: [1],
        indexes: ['fumu'],
      })
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'nav_click', 'en', 'gmaps', 'a1b2c3d4e5f60718'],
        doubles: [1],
        indexes: ['fumu'],
      })
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'alley_step', 'zh', 'step_1', '01234567'],
        doubles: [1],
        indexes: ['fumu'],
      })
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'map_interact', 'en', 'pin', '0123456789abcdef0123456789abcdef'],
        doubles: [1],
        indexes: ['fumu'],
      })
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'share_click', 'zh', 'dock_share', ''],
        doubles: [1],
        indexes: ['fumu'],
      })
      expect(writeDataPointSpy).toHaveBeenCalledWith({
        blobs: ['fumu', 'ig_click', 'zh', 'ig', ''],
        doubles: [1],
        indexes: ['fumu'],
      })

      // 2a. Payload > 1024B via Content-Length -> 413
      const clOverRes = await workerFetch(
        new Request('https://www.tabijiapp.com/api/pt/event', {
          method: 'POST',
          headers: {
            Origin: 'https://www.tabijiapp.com',
            'Content-Length': '1025',
          },
          body: 'x'.repeat(1025),
        }),
        env,
        {}
      )
      expect(clOverRes.status).toBe(413)

      // 2b. Chunked stream > 1024B without Content-Length -> 413 & reader.cancel() invoked
      const cancelSpy = vi.fn().mockResolvedValue(undefined)
      let readCount = 0
      const chunkedReq = {
        url: 'https://www.tabijiapp.com/api/pt/event',
        method: 'POST',
        headers: new Headers({ Origin: 'https://www.tabijiapp.com' }),
        signal: new AbortController().signal,
        body: {
          getReader: () => ({
            read: async () => {
              readCount += 1
              if (readCount <= 2) {
                return { done: false, value: new Uint8Array(600).fill(0x61) }
              }
              return { done: true, value: undefined }
            },
            cancel: cancelSpy,
          }),
        },
      } as unknown as Request

      const streamOverRes = await workerFetch(chunkedReq, env, {})
      expect(streamOverRes.status).toBe(413)
      expect(cancelSpy).toHaveBeenCalledTimes(1)

      // 3. Non-ASCII & NUL byte payloads -> 400
      for (const badBytes of [
        new TextEncoder().encode('{"slug":"fumu","event":"page_view","target":"café"}'),
        new Uint8Array([0x7b, 0x00, 0x7d]),
      ]) {
        const badEncRes = await workerFetch(
          new Request('https://www.tabijiapp.com/api/pt/event', {
            method: 'POST',
            headers: { Origin: 'https://www.tabijiapp.com' },
            body: badBytes,
          }),
          env,
          {}
        )
        expect(badEncRes.status).toBe(400)
      }

      // 4. Non-production or missing Origin on POST and OPTIONS -> 403
      for (const badOrigin of ['https://evil.tabijiapp.com', 'http://localhost:3000', null]) {
        for (const method of ['POST', 'OPTIONS'] as const) {
          const headers = new Headers()
          if (badOrigin) headers.set('Origin', badOrigin)
          const originRes = await workerFetch(
            new Request('https://www.tabijiapp.com/api/pt/event', {
              method,
              headers,
              ...(method === 'POST' ? { body: '{"slug":"fumu","event":"page_view"}' } : {}),
            }),
            env,
            {}
          )
          expect(originRes.status).toBe(403)
        }
      }

      // 5. Disallowed HTTP methods (GET, DELETE) -> 405
      for (const method of ['GET', 'DELETE'] as const) {
        const methodRes = await workerFetch(
          new Request('https://www.tabijiapp.com/api/pt/event', {
            method,
            headers: { Origin: 'https://www.tabijiapp.com' },
          }),
          env,
          {}
        )
        expect(methodRes.status).toBe(405)
      }

      // 6. Aborted signal -> 499
      const ac = new AbortController()
      ac.abort()
      const abortRes = await workerFetch(
        new Request('https://www.tabijiapp.com/api/pt/event', {
          method: 'POST',
          headers: { Origin: 'https://www.tabijiapp.com' },
          signal: ac.signal,
          body: '{"slug":"fumu","event":"page_view"}',
        }),
        env,
        {}
      )
      expect(abortRes.status).toBe(499)

      // 7. Invalid slug, unknown event, invalid lang, invalid sid, or >6 keys -> 400
      for (const invalidPayload of [
        { slug: 'constructor', event: 'page_view' },
        { slug: '../etc', event: 'page_view' },
        { slug: 'fumu', event: 'unknown_event' },
        { slug: 'fumu', event: 'page_view', lang: 'fr' },
        { slug: 'fumu', event: 'page_view', a: 1, b: 2, c: 3, d: 4, e: 5 },
      ]) {
        const badSchemaRes = await workerFetch(
          new Request('https://www.tabijiapp.com/api/pt/event', {
            method: 'POST',
            headers: { Origin: 'https://www.tabijiapp.com' },
            body: JSON.stringify(invalidPayload),
          }),
          env,
          {}
        )
        expect(badSchemaRes.status).toBe(400)
      }

      for (const badSid of [
        '1234567',
        '0123456789abcdef0123456789abcdef0',
        'A1B2C3D4',
        'g1234567',
        'user@email.com',
        12345678,
      ]) {
        const badSidRes = await workerFetch(
          new Request('https://www.tabijiapp.com/api/pt/event', {
            method: 'POST',
            headers: { Origin: 'https://www.tabijiapp.com' },
            body: JSON.stringify({ slug: 'fumu', event: 'page_view', sid: badSid }),
          }),
          env,
          {}
        )
        expect(badSidRes.status).toBe(400)
        expect(await badSidRes.json()).toEqual({ error: 'INVALID_SID' })
      }

      expect(upstreamFetchSpy).not.toHaveBeenCalled()
      expect(writeDataPointSpy).toHaveBeenCalledTimes(8)
    })
  })
})
