import type { MetadataRoute } from "next";
import { getIndexablePartners } from "@/lib/partners/registry";

// Static deterministic metadata only (compatible with Next.js 16 cacheComponents / PPR).
export default function sitemap(): MetadataRoute.Sitemap {
    const partnerEntries: MetadataRoute.Sitemap = getIndexablePartners().map(
        (partner) => ({
            url: `https://www.tabijiapp.com/pt/${partner.slug}`,
            lastModified: partner.lastModified,
            changeFrequency: "weekly",
            priority: 0.7,
        })
    );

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
        ...partnerEntries,
    ];
}
