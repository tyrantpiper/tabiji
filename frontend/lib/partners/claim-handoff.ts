/**
 * Scheme B Partner Trip Claim Handoff
 * Manages `sessionStorage["tabiji_pending_partner_claim"]` safely with:
 * - Prototype-safe slug allowlist (`hasOwnProperty`)
 * - Bounded timestamp validation (`-60s <= Date.now() - createdAt <= 10m`)
 * - Safari Private Mode / IAB storage `try/catch` protection
 * - Static bilingual display metadata & toast copy (zero coupling to M4 files)
 */

import type { PartnerLanguage } from "./types"

export const PARTNER_CLAIM_STORAGE_KEY = "tabiji_pending_partner_claim"
export const PARTNER_CLAIM_TTL_MS = 10 * 60 * 1000
export const PARTNER_CLAIM_FUTURE_SKEW_MS = 60_000
export const PARTNER_CLAIM_EVENT = "tabiji:pending-partner-claim"

const PARTNER_SLUG_REGEX = /^[a-z0-9-]{1,32}$/

export interface PartnerClaimDisplayMeta {
    slug: string
    titleZh: string
    titleEn: string
    partnerNameZh: string
    partnerNameEn: string
}

export const CLAIMABLE_PARTNER_META: Record<string, PartnerClaimDisplayMeta> = {
    fumu: {
        slug: "fumu",
        titleZh: "浮暮咖啡・高醫深夜散步地圖",
        titleEn: "Fumu Coffee · Kaohsiung Night Walk",
        partnerNameZh: "浮暮咖啡 Fumu Coffee",
        partnerNameEn: "Fumu Coffee",
    },
}

export interface PendingPartnerClaim {
    slug: string
    createdAt: number
    lang?: PartnerLanguage
}

export function isValidPartnerClaimLang(lang: unknown): lang is PartnerLanguage {
    return lang === "zh" || lang === "en" || lang === "ja" || lang === "ko"
}

export function isValidPartnerSlug(slug: unknown): slug is string {
    return (
        typeof slug === "string" &&
        PARTNER_SLUG_REGEX.test(slug) &&
        Object.prototype.hasOwnProperty.call(CLAIMABLE_PARTNER_META, slug)
    )
}

export function clearPendingPartnerClaim(): void {
    if (typeof window === "undefined") return
    try {
        sessionStorage.removeItem(PARTNER_CLAIM_STORAGE_KEY)
    } catch {
        // Graceful fallback when sessionStorage is blocked (e.g. Safari Private Mode / sandboxed IAB)
    }
}

export function savePendingPartnerClaim(
    slug: string,
    lang?: PartnerLanguage
): boolean {
    if (!isValidPartnerSlug(slug)) return false
    if (typeof window === "undefined") return false
    try {
        const payload: PendingPartnerClaim = isValidPartnerClaimLang(lang)
            ? { slug, createdAt: Date.now(), lang }
            : { slug, createdAt: Date.now() }
        sessionStorage.setItem(PARTNER_CLAIM_STORAGE_KEY, JSON.stringify(payload))
        window.dispatchEvent(
            new CustomEvent(PARTNER_CLAIM_EVENT, {
                detail: isValidPartnerClaimLang(lang) ? { slug, lang } : { slug },
            })
        )
        return true
    } catch {
        return false
    }
}

export function readPendingPartnerClaim(): PendingPartnerClaim | null {
    if (typeof window === "undefined") return null
    try {
        const raw = sessionStorage.getItem(PARTNER_CLAIM_STORAGE_KEY)
        if (!raw) return null

        const parsed = JSON.parse(raw) as unknown
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            clearPendingPartnerClaim()
            return null
        }

        const record = parsed as { slug?: unknown; createdAt?: unknown; lang?: unknown }
        if (!isValidPartnerSlug(record.slug)) {
            clearPendingPartnerClaim()
            return null
        }

        if (typeof record.createdAt !== "number" || !Number.isFinite(record.createdAt)) {
            clearPendingPartnerClaim()
            return null
        }

        const ageMs = Date.now() - record.createdAt
        if (ageMs < -PARTNER_CLAIM_FUTURE_SKEW_MS || ageMs > PARTNER_CLAIM_TTL_MS) {
            clearPendingPartnerClaim()
            return null
        }

        if (isValidPartnerClaimLang(record.lang)) {
            return {
                slug: record.slug,
                createdAt: record.createdAt,
                lang: record.lang,
            }
        }

        return {
            slug: record.slug,
            createdAt: record.createdAt,
        }
    } catch {
        clearPendingPartnerClaim()
        return null
    }
}

export function consumePendingPartnerClaim(): PendingPartnerClaim | null {
    const pending = readPendingPartnerClaim()
    clearPendingPartnerClaim()
    return pending
}

export function getPartnerClaimDisplayMeta(
    slug: string | null | undefined,
    lang: "zh" | "en" = "zh"
): {
    slug: string
    title: string
    partnerName: string
    badgeText: string
    bannerText: string
} | null {
    if (!isValidPartnerSlug(slug)) return null
    const entry = CLAIMABLE_PARTNER_META[slug]
    const title = lang === "en" ? entry.titleEn : entry.titleZh
    const partnerName = lang === "en" ? entry.partnerNameEn : entry.partnerNameZh
    const badgeText = lang === "en" ? "Partner Map · Free" : "聯名地圖 · 免費收錄"
    const bannerText =
        lang === "en"
            ? `Ready to save "${title}" for free (won't count toward your 3-trip limit). Enter a nickname to begin.`
            : `即將為你免費收錄《${title}》（不佔行程上限），輸入暱稱即可開啟`

    return {
        slug: entry.slug,
        title,
        partnerName,
        badgeText,
        bannerText,
    }
}

export function getPartnerClaimToastCopy(
    status: "claimed" | "already_claimed" | "offline" | "error",
    lang: "zh" | "en" = "zh",
    title?: string
): string {
    const safeTitle = title?.trim()
    if (lang === "en") {
        switch (status) {
            case "claimed":
                return safeTitle ? `Saved "${safeTitle}" to your trips!` : "Saved partner map to your trips!"
            case "already_claimed":
                return safeTitle ? `Opened "${safeTitle}"` : "Opened your saved partner map"
            case "offline":
                return "Connect to the internet to save this partner map to your account"
            case "error":
                return "Unable to save partner map right now. Please try again."
        }
    }
    switch (status) {
        case "claimed":
            return safeTitle ? `已免費收錄《${safeTitle}》！` : "已免費收錄聯名行程！"
        case "already_claimed":
            return safeTitle ? `已為你開啟《${safeTitle}》` : "已為你開啟聯名行程"
        case "offline":
            return "請連線後領取聯名行程至帳號"
        case "error":
            return "暫時無法領取聯名行程，請稍後重試"
    }
}
