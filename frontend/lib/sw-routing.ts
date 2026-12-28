/**
 * Service Worker Pure Routing, Hostname Allowlist, Push Link Sanitizer & Cache Purge Helpers
 * ==========================================================================================
 * Zero side effects — shared cleanly between frontend/app/sw.ts (Serwist runtime) and Vitest unit tests.
 */

export const EXTERNAL_CDN_DOMAINS = [
  "cloudinary.com",
  "workers.dev",
  "unsplash.com",
  "googleusercontent.com",
  "flagcdn.com",
  "mapillary.com",
] as const;

export const SUPABASE_AUTH_DOMAINS = ["supabase.co"] as const;

export const OPENFREEMAP_TILE_HOST = "tiles.openfreemap.org";

/**
 * Matches immutable OpenFreeMap timestamped planet vector tile snapshots only:
 * e.g. /planet/20261220_080001_pt/14/14552/6451.pbf (upstream max-age=315360000).
 * Deliberately excludes mutable /planet TileJSON, query strings, and non-HTTPS/spoofed hosts.
 */
const IMMUTABLE_OPENFREEMAP_TILE_PATH_RE =
  /^\/planet\/\d{8}_\d{6}(?:_[a-z0-9]{1,8})?\/\d{1,2}\/\d{1,7}\/\d{1,7}\.pbf$/;

export function isImmutableOpenFreeMapTileRequest({
  url,
  request,
  sameOrigin = false,
}: {
  url: Pick<URL, "protocol" | "hostname" | "port" | "pathname" | "search">;
  request?: Pick<Request, "method">;
  sameOrigin?: boolean;
}): boolean {
  if (sameOrigin) return false;
  if (request && request.method !== "GET") return false;
  if (url.protocol !== "https:") return false;
  if (normalizeHostname(url.hostname) !== OPENFREEMAP_TILE_HOST) return false;
  if (url.port !== "" || url.search !== "") return false;
  return IMMUTABLE_OPENFREEMAP_TILE_PATH_RE.test(url.pathname);
}

export const LEGACY_API_CACHE_NAMES = ["trips-api-cache", "apis"] as const;

export function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.+$/, "");
}

export function isAllowedDomainOrSubdomain(
  hostname: string,
  allowedDomains: readonly string[]
): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;
  return allowedDomains.some((rawDomain) => {
    const domain = normalizeHostname(rawDomain);
    if (!domain) return false;
    return normalized === domain || normalized.endsWith(`.${domain}`);
  });
}

export function isExternalCdnImageRequest({
  url,
  sameOrigin = true,
}: {
  url: Pick<URL, "hostname" | "pathname">;
  sameOrigin?: boolean;
}): boolean {
  const isNextImage =
    sameOrigin &&
    (url.pathname === "/_next/image" || url.pathname.startsWith("/_next/image/"));
  const isExternalCdn = isAllowedDomainOrSubdomain(url.hostname, EXTERNAL_CDN_DOMAINS);
  return isNextImage || isExternalCdn;
}

export function isAffiliateGatewayPath(pathname: string): boolean {
  return pathname === "/go" || pathname.startsWith("/go/");
}

export function isSensitiveOrDynamicApiRequest({
  url,
  sameOrigin = false,
}: {
  url: Pick<URL, "hostname" | "pathname">;
  sameOrigin?: boolean;
}): boolean {
  const isSupabaseAuth =
    isAllowedDomainOrSubdomain(url.hostname, SUPABASE_AUTH_DOMAINS) &&
    url.pathname.includes("/auth/v1/");
  const isSameOriginApi =
    sameOrigin && (url.pathname === "/api" || url.pathname.startsWith("/api/"));
  const isSameOriginAffiliateGateway = sameOrigin && isAffiliateGatewayPath(url.pathname);
  const isExplicitSensitiveApiPath =
    url.pathname.startsWith("/api/auth/") ||
    url.pathname.startsWith("/api/sign-cloudinary") ||
    url.pathname.startsWith("/api/parse-receipt") ||
    url.pathname === "/api/trips" ||
    url.pathname.startsWith("/api/trips/");
  return isSupabaseAuth || isSameOriginApi || isSameOriginAffiliateGateway || isExplicitSensitiveApiPath;
}

export function isNavigationFallbackRequest({
  request,
  url,
}: {
  request: Pick<Request, "mode">;
  url: Pick<URL, "pathname" | "searchParams">;
}): boolean {
  return (
    request.mode === "navigate" &&
    url.pathname !== "/api" &&
    !url.pathname.startsWith("/api/") &&
    !isAffiliateGatewayPath(url.pathname) &&
    !url.searchParams.has("_rsc")
  );
}

export function isDocumentFallbackAllowed(
  request: Pick<Request, "destination" | "url">,
  selfOrigin?: string
): boolean {
  if (request.destination !== "document") return false;
  try {
    const parsed = new URL(request.url);
    if (selfOrigin && parsed.origin !== selfOrigin) {
      return false;
    }
    if (
      parsed.pathname === "/api" ||
      parsed.pathname.startsWith("/api/") ||
      isAffiliateGatewayPath(parsed.pathname) ||
      parsed.searchParams.has("_rsc")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function hasControlOrBackslash(input: string): boolean {
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

export function sanitizePushLink(rawLink: unknown): string {
  if (typeof rawLink !== "string" || hasControlOrBackslash(rawLink)) {
    return "/";
  }
  const trimmed = rawLink.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  if (/^\/%(?:5c|2f)/i.test(trimmed)) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://tabiji.invalid");
    if (parsed.origin !== "https://tabiji.invalid") return "/";
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) return "/";
    if (hasControlOrBackslash(parsed.href)) return "/";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function isSameOriginClientUrl(clientUrl: string, selfOrigin: string): boolean {
  if (!clientUrl || !selfOrigin) return false;
  try {
    return new URL(clientUrl).origin === new URL(selfOrigin).origin;
  } catch {
    return false;
  }
}

export async function purgeLegacyApiCaches(
  cacheStorage: CacheStorage | undefined = typeof caches !== "undefined" ? caches : undefined
): Promise<string[]> {
  if (!cacheStorage || typeof cacheStorage.delete !== "function") {
    return [];
  }
  const deletedNames: string[] = [];
  await Promise.all(
    LEGACY_API_CACHE_NAMES.map(async (cacheName) => {
      try {
        const deleted = await cacheStorage.delete(cacheName);
        if (deleted) deletedNames.push(cacheName);
      } catch {
        // Ignore CacheStorage cleanup errors
      }
    })
  );
  return deletedNames;
}

