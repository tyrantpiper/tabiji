/**
 * Tabidachi Static Public Holidays Edge Worker (tabijiapp-static-holidays)
 * -------------------------------------------------------------------------
 * - 99.99% of canonical `/api/travel-data/holidays/{year}/{CODE}.json` requests are served
 *   directly by Cloudflare Workers Static Assets (`run_worker_first: false`, 0ms Worker CPU,
 *   unlimited free requests, zero Cloud Run cold starts).
 * - This lightweight fallback Worker handles:
 *   1. Method guard (only GET / HEAD / OPTIONS; 405 otherwise)
 *   2. OPTIONS dynamic CORS (strict origin allowlist, never Allow-Credentials: true)
 *   3. Lowercase / extensionless / `?subdiv=` normalization -> `env.ASSETS.fetch()` with
 *      explicit Cache-Control, Content-Type, X-Content-Type-Options, X-Holiday-Source headers
 *      (because `dist/_headers` does NOT apply to programmatic `env.ASSETS.fetch()`)
 *   4. Strict input validation (`2020..2035`, `^[A-Za-z]{2}(?:-[A-Za-z0-9]{1,8})?$`) -> 400
 *   5. Valid unsupported 2-letter country/subdiv -> 200 `{ supported: false, holidays: [] }` (1d cache)
 *   6. HTTP 499 client-abort guard (`enable_request_signal`)
 */

const MIN_YEAR = 2020;
const MAX_YEAR = 2035;
const CACHE_SUPPORTED = 'public, max-age=2592000, s-maxage=2592000';
const CACHE_UNSUPPORTED = 'public, max-age=86400, s-maxage=86400';

const ALLOWED_ORIGINS = new Set([
  'https://tabijiapp.com',
  'https://www.tabijiapp.com',
  'https://travel-pwa-five.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
]);

const ROUTE_RE = /^\/api\/travel-data\/holidays\/([^/]+)\/([^/]+)$/;
const YEAR_RE = /^\d{4}$/;
const COUNTRY_SPEC_RE = /^[A-Za-z]{2}(?:-[A-Za-z0-9]{1,8})?$/;
const SUBDIV_RE = /^[A-Za-z0-9]{1,8}$/;

function isClientAbort(request, err) {
  return Boolean(request?.signal?.aborted || err?.name === 'AbortError');
}

function abortedResponse() {
  return new Response(null, { status: 499 });
}

function applyCorsHeaders(headers, request) {
  headers.set('Vary', 'Origin');
  const origin = request.headers.get('Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    headers.set('Access-Control-Max-Age', '86400');
  }
  headers.delete('Access-Control-Allow-Credentials');
}

function jsonResponse(payload, status, request, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  applyCorsHeaders(headers, request);
  const body = request.method === 'HEAD' ? null : JSON.stringify(payload);
  return new Response(body, { status, headers });
}

export default {
  async fetch(request, env) {
    if (request.signal?.aborted) {
      return abortedResponse();
    }

    const method = (request.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      const headers = new Headers({
        'X-Content-Type-Options': 'nosniff',
      });
      applyCorsHeaders(headers, request);
      return new Response(null, { status: 204, headers });
    }

    if (method !== 'GET' && method !== 'HEAD') {
      const headers = new Headers({
        'Allow': 'GET, HEAD, OPTIONS',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      applyCorsHeaders(headers, request);
      return new Response(
        JSON.stringify({ detail: 'Method not allowed' }),
        { status: 405, headers }
      );
    }

    const url = new URL(request.url);
    const rawPathname = url.pathname;

    // Reject oversized paths, traversal, or encoded slashes/dots before regex parsing
    if (
      rawPathname.length > 128 ||
      rawPathname.includes('..') ||
      rawPathname.includes('\\') ||
      /%2e|%2f|%5c/i.test(rawPathname)
    ) {
      return jsonResponse({ detail: 'Invalid holiday path' }, 400, request, {
        'Cache-Control': 'no-store',
        'X-Holiday-Source': 'cf-worker-fallback',
      });
    }

    const match = ROUTE_RE.exec(rawPathname);
    if (!match) {
      return jsonResponse({ detail: 'Invalid holiday path' }, 400, request, {
        'Cache-Control': 'no-store',
        'X-Holiday-Source': 'cf-worker-fallback',
      });
    }

    const [, yearStr, rawSpecSegment] = match;
    if (!YEAR_RE.test(yearStr)) {
      return jsonResponse({ detail: 'Invalid year' }, 400, request, {
        'Cache-Control': 'no-store',
        'X-Holiday-Source': 'cf-worker-fallback',
      });
    }

    const year = Number(yearStr);
    if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
      return jsonResponse({ detail: 'Year out of range' }, 400, request, {
        'Cache-Control': 'no-store',
        'X-Holiday-Source': 'cf-worker-fallback',
      });
    }

    let spec = rawSpecSegment.trim();
    if (spec.toLowerCase().endsWith('.json')) {
      spec = spec.slice(0, -5);
    }
    if (!COUNTRY_SPEC_RE.test(spec)) {
      return jsonResponse({ detail: 'Invalid country specification' }, 400, request, {
        'Cache-Control': 'no-store',
        'X-Holiday-Source': 'cf-worker-fallback',
      });
    }

    const dashIdx = spec.indexOf('-');
    const country = (dashIdx >= 0 ? spec.slice(0, dashIdx) : spec).toUpperCase();
    let subdiv = dashIdx >= 0 ? spec.slice(dashIdx + 1).toUpperCase() : null;

    const querySubdiv = url.searchParams.get('subdiv');
    if (querySubdiv !== null && querySubdiv.trim() !== '') {
      const cleanedQ = querySubdiv.trim();
      if (!SUBDIV_RE.test(cleanedQ)) {
        return jsonResponse({ detail: 'Invalid subdivision parameter' }, 400, request, {
          'Cache-Control': 'no-store',
          'X-Holiday-Source': 'cf-worker-fallback',
        });
      }
      const upperQ = cleanedQ.toUpperCase();
      if (subdiv !== null && subdiv !== upperQ) {
        return jsonResponse({ detail: 'Conflicting subdivision parameter' }, 400, request, {
          'Cache-Control': 'no-store',
          'X-Holiday-Source': 'cf-worker-fallback',
        });
      }
      subdiv = upperQ;
    }

    const effectiveSubdiv = country === 'GB' && subdiv === null ? 'ENG' : subdiv;
    const canonicalStem =
      subdiv === null ? country : `${country}-${subdiv}`;
    const canonicalUrl = `${url.origin}/api/travel-data/holidays/${year}/${canonicalStem}.json`;

    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      try {
        const canonicalReq = new Request(canonicalUrl, {
          method,
          signal: request.signal,
        });
        const assetResp = await env.ASSETS.fetch(canonicalReq);
        if (request.signal?.aborted) {
          await assetResp?.body?.cancel?.().catch(() => {});
          return abortedResponse();
        }
        if (assetResp && assetResp.ok) {
          // dist/_headers does NOT apply to programmatic env.ASSETS.fetch(); set headers explicitly
          const headers = new Headers(assetResp.headers);
          headers.set('Content-Type', 'application/json; charset=utf-8');
          headers.set('Cache-Control', CACHE_SUPPORTED);
          headers.set('X-Content-Type-Options', 'nosniff');
          headers.set('X-Holiday-Source', 'cf-static-assets');
          applyCorsHeaders(headers, request);
          if (method === 'HEAD') {
            await assetResp.body?.cancel?.().catch(() => {});
            return new Response(null, { status: 200, headers });
          }
          return new Response(assetResp.body, {
            status: 200,
            headers,
          });
        }
        if (assetResp) {
          const status = assetResp.status;
          await assetResp.body?.cancel?.().catch(() => {});
          // Only HTTP 404 means the country/subdiv is unsupported; never cache transient 5xx as supported=false
          if (status !== 404) {
            return jsonResponse({ detail: 'Static asset backend unavailable' }, 503, request, {
              'Cache-Control': 'no-store',
              'X-Holiday-Source': 'cf-worker-fallback',
            });
          }
        }
      } catch (err) {
        if (isClientAbort(request, err)) {
          return abortedResponse();
        }
        return jsonResponse({ detail: 'Static asset lookup error' }, 503, request, {
          'Cache-Control': 'no-store',
          'X-Holiday-Source': 'cf-worker-fallback',
        });
      }
    }

    return jsonResponse(
      {
        year,
        country,
        subdiv: effectiveSubdiv,
        supported: false,
        source: 'python-holidays',
        holidays: [],
      },
      200,
      request,
      {
        'Cache-Control': CACHE_UNSUPPORTED,
        'X-Holiday-Source': 'cf-worker-fallback',
      }
    );
  },
};
