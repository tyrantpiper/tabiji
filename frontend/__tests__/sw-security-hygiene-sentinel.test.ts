import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeHostname,
  isAllowedDomainOrSubdomain,
  EXTERNAL_CDN_DOMAINS,
  isExternalCdnImageRequest,
  isImmutableOpenFreeMapTileRequest,
  isSensitiveOrDynamicApiRequest,
  isNavigationFallbackRequest,
  sanitizePushLink,
  isSameOriginClientUrl,
  purgeLegacyApiCaches,
} from "@/lib/sw-routing";
import { deleteTripSnapshot } from "@/lib/idb-storage";

describe("🛡️ Security Sentinel: Service Worker Routing, Cache Isolation & Teamwork Hygiene", () => {
  const frontendDir = path.resolve(__dirname, "..");
  const repoRoot = path.resolve(frontendDir, "..");

  describe("Gate 1: CodeQL Incomplete URL Substring Sanitization Defense", () => {
    it("allows legitimate apex & subdomain CDN hosts (including FQDN trailing dots)", () => {
      expect(normalizeHostname("RES.CLOUDINARY.COM.")).toBe("res.cloudinary.com");
      expect(isAllowedDomainOrSubdomain("res.cloudinary.com", EXTERNAL_CDN_DOMAINS)).toBe(true);
      expect(isAllowedDomainOrSubdomain("res.cloudinary.com.", EXTERNAL_CDN_DOMAINS)).toBe(true);
      expect(
        isAllowedDomainOrSubdomain("cloudinary-proxy.ryanpig228.workers.dev", EXTERNAL_CDN_DOMAINS)
      ).toBe(true);
      expect(isAllowedDomainOrSubdomain("images.unsplash.com", EXTERNAL_CDN_DOMAINS)).toBe(true);
      expect(isAllowedDomainOrSubdomain("lh3.googleusercontent.com", EXTERNAL_CDN_DOMAINS)).toBe(true);
      expect(isAllowedDomainOrSubdomain("flagcdn.com", EXTERNAL_CDN_DOMAINS)).toBe(true);
      expect(isAllowedDomainOrSubdomain("tiles.mapillary.com", EXTERNAL_CDN_DOMAINS)).toBe(true);
    });

    it("rejects lookalike/prefix/suffix spoofing CDN & Supabase hosts", () => {
      const spoofedHosts = [
        "evil-cloudinary.com",
        "cloudinary.com.attacker.com",
        "notworkers.dev",
        "workers.dev.evil.org",
        "evil-unsplash.com",
        "evil-supabase.co",
        "supabase.co.attacker.com",
        "",
      ];
      for (const host of spoofedHosts) {
        expect(isAllowedDomainOrSubdomain(host, EXTERNAL_CDN_DOMAINS)).toBe(false);
        expect(
          isExternalCdnImageRequest({
            url: new URL(`https://${host || "invalid.local"}/photo.jpg`),
            sameOrigin: false,
          })
        ).toBe(false);
        expect(
          isSensitiveOrDynamicApiRequest({
            url: new URL(`https://${host || "invalid.local"}/auth/v1/token`),
            sameOrigin: false,
          })
        ).toBe(host === "" ? false : false);
      }
    });

    it("enforces sameOrigin check for /_next/image and allows real supabase.co auth endpoints", () => {
      expect(
        isExternalCdnImageRequest({
          url: new URL("https://tabijiapp.com/_next/image?url=%2Ficon.png&w=256&q=75"),
          sameOrigin: true,
        })
      ).toBe(true);
      expect(
        isExternalCdnImageRequest({
          url: new URL("https://evil.com/_next/image?url=foo"),
          sameOrigin: false,
        })
      ).toBe(false);
      expect(
        isSensitiveOrDynamicApiRequest({
          url: new URL("https://projref.supabase.co/auth/v1/token?grant_type=refresh_token"),
          sameOrigin: false,
        })
      ).toBe(true);
    });
  });

  describe("Gate 2: Zero Cross-User API CacheStorage Leakage (NetworkOnly Override)", () => {
    it("forces NetworkOnly on /api/trips (no trailing slash) and all same-origin /api/* paths", () => {
      const sameOriginEndpoints = [
        "/api",
        "/api/trips",
        "/api/trips/",
        "/api/trips/trip-123",
        "/api/users/me/preferences",
        "/api/expenses/trip-123",
        "/api/poi/all",
        "/api/app/donation-progress",
        "/api/auth/session",
        "/api/sign-cloudinary",
        "/api/parse-receipt",
      ];
      for (const ep of sameOriginEndpoints) {
        expect(
          isSensitiveOrDynamicApiRequest({
            url: new URL(`https://tabijiapp.com${ep}`),
            sameOrigin: true,
          })
        ).toBe(true);
      }
    });

    it("does NOT falsely block benign non-API static CDN images or /explore navigation", () => {
      expect(
        isSensitiveOrDynamicApiRequest({
          url: new URL("https://res.cloudinary.com/demo/image/upload/v1/sample.jpg"),
          sameOrigin: false,
        })
      ).toBe(false);
      expect(
        isSensitiveOrDynamicApiRequest({
          url: new URL("https://tabijiapp.com/explore?category=temple"),
          sameOrigin: true,
        })
      ).toBe(false);
    });

    it("places NetworkOnly API guard BEFORE ...defaultCache in sw.ts and removes dead bgSyncPlugin", () => {
      const swSrc = fs.readFileSync(path.join(frontendDir, "app", "sw.ts"), "utf-8");
      const guardIdx = swSrc.indexOf("isSensitiveOrDynamicApiRequest");
      const defaultCacheIdx = swSrc.indexOf("...defaultCache");
      expect(guardIdx).toBeGreaterThan(-1);
      expect(defaultCacheIdx).toBeGreaterThan(guardIdx);
      expect(swSrc).not.toContain("BackgroundSyncPlugin");
      expect(swSrc).not.toContain("bgSyncPlugin");
    });
  });

  describe("Gate 3: Push Notification Link & Client Origin Sanitization", () => {
    it("rejects backslash, control char, protocol-relative, and external redirect payloads", () => {
      const payloads = [
        "/\\\\evil.com",
        "\\\\evil.com",
        "//evil.com",
        "///evil.com",
        "/%5cevil.com",
        "/%2fevil.com",
        "javascript:alert(1)",
        "https://evil.com/trip",
        "/\\t/evil.com",
        "/\\n/evil.com",
        "/\\0/evil.com",
        "",
        "   ",
        null,
        undefined,
        123,
      ];
      for (const payload of payloads) {
        expect(sanitizePushLink(payload)).toBe("/");
      }
    });

    it("preserves benign internal deep links", () => {
      expect(sanitizePushLink("/")).toBe("/");
      expect(sanitizePushLink("/?trip=trip-abc&tab=tools&expense_id=exp-xyz")).toBe(
        "/?trip=trip-abc&tab=tools&expense_id=exp-xyz"
      );
      expect(sanitizePushLink("/explore?category=temple")).toBe("/explore?category=temple");
    });

    it("enforces exact origin equality instead of substring .includes()", () => {
      expect(isSameOriginClientUrl("https://tabijiapp.com/?trip=123", "https://tabijiapp.com")).toBe(true);
      expect(
        isSameOriginClientUrl("https://evil.com/?next=https://tabijiapp.com", "https://tabijiapp.com")
      ).toBe(false);
      expect(isSameOriginClientUrl("https://tabijiapp.com.evil.com/", "https://tabijiapp.com")).toBe(false);
    });
  });

  describe("Gate 4: Navigation Fallback Guard & Legacy 'apis' / 'trips-api-cache' Purge", () => {
    it("allows normal document navigation and blocks /api or _rsc", () => {
      expect(
        isNavigationFallbackRequest({
          request: { mode: "navigate" },
          url: new URL("https://tabijiapp.com/?trip=123"),
        })
      ).toBe(true);
      expect(
        isNavigationFallbackRequest({
          request: { mode: "navigate" },
          url: new URL("https://tabijiapp.com/api/trips"),
        })
      ).toBe(false);
      expect(
        isNavigationFallbackRequest({
          request: { mode: "navigate" },
          url: new URL("https://tabijiapp.com/?_rsc=abc"),
        })
      ).toBe(false);
    });

    it("purges both trips-api-cache and apis on activation & deleteTripSnapshot", async () => {
      const deleteBucketSpy = vi.fn(async (name: string) => name === "apis" || name === "trips-api-cache");
      const mockBuckets = {
        delete: deleteBucketSpy,
      } as unknown as CacheStorage;

      const purged = await purgeLegacyApiCaches(mockBuckets);
      expect(purged).toContain("trips-api-cache");
      expect(purged).toContain("apis");

      // Also verify deleteTripSnapshot cleans matching trip & trips list entries across both buckets
      const deletedUrls: string[] = [];
      const openSpy = vi.fn(async (cacheName: string) => {
        const entries =
          cacheName === "apis"
            ? [
                new Request("https://tabijiapp.com/api/trips"),
                new Request("https://tabijiapp.com/api/trips/trip-ghost"),
                new Request("https://tabijiapp.com/api/trips/trip-ghost-other"),
                new Request("https://tabijiapp.com/api/trips/trip-keep"),
              ]
            : [
                new Request("https://tabijiapp.com/api/trips/trip-ghost"),
                new Request("https://tabijiapp.com/api/trips/trip-ghost-other"),
              ];
        return {
          keys: async () => entries,
          delete: async (req: Request) => {
            deletedUrls.push(`${cacheName}:${new URL(req.url).pathname}`);
            return true;
          },
        };
      });
      const origCaches = (globalThis as { caches?: CacheStorage }).caches;
      Object.defineProperty(globalThis, "caches", {
        configurable: true,
        value: { open: openSpy },
      });
      try {
        await deleteTripSnapshot("trip-ghost");
      } finally {
        Object.defineProperty(globalThis, "caches", {
          configurable: true,
          value: origCaches,
        });
      }
      expect(deletedUrls).toContain("trips-api-cache:/api/trips/trip-ghost");
      expect(deletedUrls).toContain("apis:/api/trips/trip-ghost");
      expect(deletedUrls).toContain("apis:/api/trips");
      expect(deletedUrls).not.toContain("apis:/api/trips/trip-keep");
      expect(deletedUrls).not.toContain("apis:/api/trips/trip-ghost-other");
      expect(deletedUrls).not.toContain("trips-api-cache:/api/trips/trip-ghost-other");
    });
  });

  describe("Gate 5: Compiled public/sw.js Integrity, No SourceMap Exposure & Non-Self-Precache", () => {
    it("excludes /sw.js and /sw.js.map from self.__SW_MANIFEST and matches current sw.ts behavior", () => {
      const swBuilt = fs.readFileSync(path.join(frontendDir, "public", "sw.js"), "utf-8");
      const arrEnd = swBuilt.indexOf("];");
      const arrStart = swBuilt.indexOf("[");
      expect(arrStart).toBeGreaterThan(-1);
      expect(arrEnd).toBeGreaterThan(arrStart);
      const manifest = eval(swBuilt.slice(arrStart, arrEnd + 1)) as Array<{
        url: string;
        revision?: string | null;
      }>;
      expect(manifest.some((entry) => entry.url === "/sw.js" || entry.url === "/sw.js.map")).toBe(false);
      expect(manifest.some((entry) => entry.url === "/")).toBe(true);
      const installedMapLibre = JSON.parse(
        fs.readFileSync(path.join(frontendDir, "node_modules", "maplibre-gl", "package.json"), "utf-8")
      ) as { version: string };
      const maplibreWorkerEntries = manifest
        .map((entry) => entry.url)
        .filter((url) => url.startsWith("/maplibre/maplibre-gl-worker"));
      expect(maplibreWorkerEntries).toEqual([`/maplibre/maplibre-gl-worker-${installedMapLibre.version}.mjs`]);
      expect(swBuilt).toContain("trips-api-cache");
      expect(swBuilt).toContain("tabiji.invalid");
      expect(fs.existsSync(path.join(repoRoot, ".gitignore"))).toBe(true);
    });

    it("strips sourceMappingURL from public/sw.js, removes public/sw.js.map, and guards build-sw.mjs & .gitignore", () => {
      const swBuilt = fs.readFileSync(path.join(frontendDir, "public", "sw.js"), "utf-8");
      expect(swBuilt).not.toMatch(/sourceMappingURL/i);
      expect(fs.existsSync(path.join(frontendDir, "public", "sw.js.map"))).toBe(false);

      const buildSwSrc = fs.readFileSync(path.join(frontendDir, "scripts", "build-sw.mjs"), "utf-8");
      expect(buildSwSrc).toContain("sourcemap: false");
      expect(buildSwSrc).toContain("if (!res.ok)");
      expect(buildSwSrc).toContain('.endsWith(".map")');
      expect(buildSwSrc).toContain("sourceMappingURL");

      const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf-8");
      expect(gitignore).toContain("frontend/public/sw.js.map");
    });
  });

  describe("Gate 6: Immutable OpenFreeMap Tile CacheFirst, Worker Immutable Header & Preconnect", () => {
    it("matches only immutable HTTPS timestamped OpenFreeMap .pbf tiles and rejects mutable /planet, queries, spoofed hosts, and non-GET", () => {
      // Benign immutable snapshot tiles
      expect(
        isImmutableOpenFreeMapTileRequest({
          url: new URL("https://tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.pbf"),
          request: { method: "GET" },
          sameOrigin: false,
        })
      ).toBe(true);
      expect(
        isImmutableOpenFreeMapTileRequest({
          url: new URL("https://tiles.openfreemap.org./planet/20261220_080001/0/0/0.pbf"),
          request: { method: "GET" },
          sameOrigin: false,
        })
      ).toBe(true);

      // Mutable pointer, non-tile assets, spoofed hosts, queries, non-HTTPS, non-default ports, POST, sameOrigin
      const rejectedCases: Array<{
        rawUrl: string;
        method?: string;
        sameOrigin?: boolean;
      }> = [
        { rawUrl: "https://tiles.openfreemap.org/planet" },
        { rawUrl: "https://tiles.openfreemap.org/planet/" },
        { rawUrl: "https://tiles.openfreemap.org/styles/liberty" },
        { rawUrl: "https://tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.pbf?v=1" },
        { rawUrl: "http://tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.pbf" },
        { rawUrl: "https://tiles.openfreemap.org:8443/planet/20261220_080001_pt/14/14552/6451.pbf" },
        { rawUrl: "https://tiles.openfreemap.org.evil.com/planet/20261220_080001_pt/14/14552/6451.pbf" },
        { rawUrl: "https://evil-tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.pbf" },
        { rawUrl: "https://tiles.openfreemap.org/planet/latest/14/14552/6451.pbf" },
        { rawUrl: "https://tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.json" },
        { rawUrl: "https://tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.pbf", method: "POST" },
        { rawUrl: "https://tiles.openfreemap.org/planet/20261220_080001_pt/14/14552/6451.pbf", sameOrigin: true },
      ];
      for (const tc of rejectedCases) {
        expect(
          isImmutableOpenFreeMapTileRequest({
            url: new URL(tc.rawUrl),
            request: { method: tc.method ?? "GET" },
            sameOrigin: tc.sameOrigin ?? false,
          }),
          `expected reject for ${tc.rawUrl}`
        ).toBe(false);
      }
    });

    it("places NetworkOnly API/Auth guard at index 0 of runtimeCaching and separates map-tiles-immutable ahead of map-tiles", () => {
      const swSrc = fs.readFileSync(path.join(frontendDir, "app", "sw.ts"), "utf-8");
      const rcIdx = swSrc.indexOf("runtimeCaching:");
      const apiGuardIdx = swSrc.indexOf("isSensitiveOrDynamicApiRequest({ url, sameOrigin })", rcIdx);
      const localDataIdx = swSrc.indexOf('cacheName: "local-data"', rcIdx);
      const immutableIdx = swSrc.indexOf('cacheName: "map-tiles-immutable"', rcIdx);
      const mutableIdx = swSrc.indexOf('cacheName: "map-tiles"', rcIdx);

      expect(rcIdx).toBeGreaterThan(-1);
      expect(apiGuardIdx).toBeGreaterThan(rcIdx);
      expect(apiGuardIdx).toBeLessThan(localDataIdx);
      expect(immutableIdx).toBeGreaterThan(localDataIdx);
      expect(immutableIdx).toBeLessThan(mutableIdx);
      expect(swSrc).toContain("new CacheableResponsePlugin({ statuses: [200] })");
      expect(swSrc).toContain("purgeOnQuotaError: true");
      expect(swSrc).toContain("networkTimeoutSeconds: 4");

      const swBuilt = fs.readFileSync(path.join(frontendDir, "public", "sw.js"), "utf-8");
      expect(swBuilt).toContain("map-tiles-immutable");
    });

    it("scopes immutable Cache-Control strictly to versioned MapLibre workers while preserving 5 global security headers and /sw.js exclusion", () => {
      const nextConfigSrc = fs.readFileSync(path.join(frontendDir, "next.config.mjs"), "utf-8");
      expect(nextConfigSrc).toContain("source: '/((?!api(?:/|$)|sw\\\\.js$).*)'");
      expect(nextConfigSrc).toContain(
        "source: '/maplibre/maplibre-gl-worker-:version([0-9]+\\\\.[0-9]+\\\\.[0-9]+(?:-[0-9A-Za-z._-]+)?).mjs'"
      );
      expect(nextConfigSrc).toContain("value: 'public, max-age=31536000, immutable'");
    });

    it("places anonymous CORS preconnect for tiles.openfreemap.org strictly after high-priority splash preloads in RootLayout", () => {
      const layoutSrc = fs.readFileSync(path.join(frontendDir, "app", "layout.tsx"), "utf-8");
      const preloadPlaneIdx = layoutSrc.indexOf('href="/images/tabiji-paper-plane.png"');
      const preconnectIdx = layoutSrc.indexOf(
        '<link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />'
      );
      const dnsPrefetchIdx = layoutSrc.indexOf(
        '<link rel="dns-prefetch" href="https://tiles.openfreemap.org" />'
      );
      expect(preloadPlaneIdx).toBeGreaterThan(-1);
      expect(preconnectIdx).toBeGreaterThan(preloadPlaneIdx);
      expect(dnsPrefetchIdx).toBeGreaterThan(preconnectIdx);
    });
  });
});

