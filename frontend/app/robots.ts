import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            {
                userAgent: "*",
                allow: ["/", "/official", "/pt/"],
                disallow: ["/api/", "/share/", "/ledger/", "/splash-preview"],
            },
        ],
        sitemap: "https://www.tabijiapp.com/sitemap.xml",
    };
}
