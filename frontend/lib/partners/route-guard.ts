/**
 * Tabiji Partner Route Guard
 * Strictly isolates `/pt` and `/pt/*` routes from main-app chrome, trip fetching, and language/storage side effects.
 * Avoids prefix collisions such as `/pts` by matching exact `/pt` or `/pt/`.
 */
export function isPartnerPathname(pathname: string | null | undefined): boolean {
    if (typeof pathname !== "string") return false
    const clean = pathname.split(/[?#]/)[0]
    return clean === "/pt" || clean.startsWith("/pt/")
}
