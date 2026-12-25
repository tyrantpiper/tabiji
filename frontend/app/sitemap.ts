import type { MetadataRoute } from "next";

// Static deterministic metadata only (compatible with Next.js 16 cacheComponents / PPR).
export default function sitemap(): MetadataRoute.Sitemap {
    return [
        {
            url: "https://www.tabijiapp.com/",
            lastModified: "2026-12-03",
            changeFrequency: "weekly",
            priority: 1,
        },
        {
            url: "https://www.tabijiapp.com/official",
            lastModified: "2026-12-03",
            changeFrequency: "weekly",
            priority: 0.8,
        },
        {
            url: "https://www.tabijiapp.com/pt/fumu",
            lastModified: "2026-12-25",
            changeFrequency: "weekly",
            priority: 0.7,
        },
    ];
}
