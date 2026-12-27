import { createElement } from "react"
import type { Components, Options } from "react-markdown"
import remarkGfm from "remark-gfm"
import type { GroundingSource } from "@/components/chat/SourceCitation"

type RemarkPluginsProp = NonNullable<Options["remarkPlugins"]>

interface MdastNode {
    type: string
    value?: string
    url?: string
    title?: string | null
    children?: MdastNode[]
    data?: {
        hProperties?: Record<string, string>
    }
}

interface ResolvedCitation {
    index: number
    url: string
    title: string
}

const MAX_CITATION_URL_LENGTH = 2048
const SOURCE_CITATION_HTTP_RE = /^https?:\/\//i
const UNSAFE_URL_CHARS_RE = /[\x00-\x1f\x7f\s\\]/
const CITATION_TOKEN_RE = /\[([1-9]\d?)\]/g

const SKIP_MDAST_NODE_TYPES: ReadonlySet<string> = new Set([
    "code",
    "inlineCode",
    "link",
    "linkReference",
    "definition",
    "html",
    "footnoteDefinition",
    "footnoteReference",
])

/**
 * Strictly validate an external citation URL.
 * Enforces <=2048 chars, zero control/whitespace/backslash chars, http(s) protocol,
 * zero credentials (username/password), and zero raw `@` in authority (blocking `https://@evil.com`).
 */
export function toSafeCitationUrl(rawUri?: string | null): string | null {
    if (typeof rawUri !== "string") return null
    const trimmed = rawUri.trim()
    if (!trimmed || trimmed.length > MAX_CITATION_URL_LENGTH) return null
    if (UNSAFE_URL_CHARS_RE.test(trimmed)) return null
    // Enforce explicit http:// or https:// prefix BEFORE inspecting raw authority so
    // schemeless-slash WHATWG forms like `https:@evil.com/?foo=://bar` cannot bypass the `@` guard.
    if (!SOURCE_CITATION_HTTP_RE.test(trimmed)) return null

    const schemeSepIdx = trimmed.indexOf("://")
    const rawAuthority = trimmed.slice(schemeSepIdx + 3).split(/[/?#]/, 1)[0]
    if (!rawAuthority || rawAuthority.includes("@")) return null

    let parsed: URL
    try {
        parsed = new URL(trimmed)
    } catch {
        return null
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    if (parsed.username || parsed.password) return null
    if (!parsed.hostname) return null
    if (parsed.href.length > MAX_CITATION_URL_LENGTH) return null

    return parsed.href
}

function buildCitationMap(
    sources?: readonly GroundingSource[] | null
): Map<number, ResolvedCitation> {
    const map = new Map<number, ResolvedCitation>()
    if (!Array.isArray(sources) || sources.length === 0) return map

    // Align index numbering identically with SourceCitation.tsx:38-58 so [N] never drifts
    const validSources = sources.filter((s) =>
        Boolean(
            s &&
                typeof s === "object" &&
                typeof s.uri === "string" &&
                SOURCE_CITATION_HTTP_RE.test(s.uri.trim())
        )
    )

    for (let idx = 0; idx < validSources.length; idx += 1) {
        const source = validSources[idx]
        let citationNum: number
        if (typeof source.citation_index === "number" && Number.isFinite(source.citation_index)) {
            // SourceCitation.tsx displays explicit finite citation_index verbatim; never fall back to idx+1
            // on non-positive / non-integer explicit indices, or it would collide with a real [1] citation.
            if (!Number.isInteger(source.citation_index) || source.citation_index < 1) {
                continue
            }
            citationNum = source.citation_index
        } else {
            citationNum = idx + 1
        }

        const safeUrl = toSafeCitationUrl(source.uri)
        if (!safeUrl || map.has(citationNum)) continue

        const domain = (() => {
            try {
                return new URL(safeUrl).hostname.replace(/^www\./, "")
            } catch {
                return safeUrl
            }
        })()
        const safeTitle =
            typeof source.title === "string" ? source.title.trim() : ""

        map.set(citationNum, {
            index: citationNum,
            url: safeUrl,
            title: safeTitle || domain,
        })
    }

    return map
}

function splitTextWithCitations(
    value: string,
    citationMap: Map<number, ResolvedCitation>
): MdastNode[] | null {
    CITATION_TOKEN_RE.lastIndex = 0
    let match: RegExpExecArray | null = CITATION_TOKEN_RE.exec(value)
    if (!match) return null

    const out: MdastNode[] = []
    let cursor = 0
    let replaced = false

    const appendText = (segment: string) => {
        if (!segment) return
        const prev = out[out.length - 1]
        if (prev && prev.type === "text" && typeof prev.value === "string") {
            prev.value += segment
        } else {
            out.push({ type: "text", value: segment })
        }
    }

    while (match !== null) {
        const token = match[0]
        const num = Number.parseInt(match[1], 10)
        const entry = citationMap.get(num)
        const start = match.index

        if (entry) {
            if (start > cursor) {
                appendText(value.slice(cursor, start))
            }
            out.push({
                type: "link",
                url: entry.url,
                title: entry.title,
                data: {
                    hProperties: {
                        "data-citation-chip": "true",
                        "data-citation-index": String(num),
                        target: "_blank",
                        rel: "noopener noreferrer",
                        referrerPolicy: "no-referrer",
                    },
                },
                children: [{ type: "text", value: `[${num}]` }],
            })
            cursor = start + token.length
            replaced = true
        }

        match = CITATION_TOKEN_RE.exec(value)
    }

    if (!replaced) return null
    if (cursor < value.length) {
        appendText(value.slice(cursor))
    }
    return out
}

function transformMdastNode(
    node: MdastNode,
    citationMap: Map<number, ResolvedCitation>
): void {
    if (!node || typeof node !== "object") return
    if (SKIP_MDAST_NODE_TYPES.has(node.type)) return
    if (!Array.isArray(node.children) || node.children.length === 0) return

    const nextChildren: MdastNode[] = []
    let changed = false

    for (const child of node.children) {
        if (
            child &&
            child.type === "text" &&
            typeof child.value === "string" &&
            child.value.includes("[")
        ) {
            const replacement = splitTextWithCitations(child.value, citationMap)
            if (replacement) {
                nextChildren.push(...replacement)
                changed = true
                continue
            }
        } else if (child) {
            transformMdastNode(child, citationMap)
        }
        nextChildren.push(child)
    }

    if (changed) {
        node.children = nextChildren
    }
}

/**
 * Standard unified@11 remark attacher that converts inline `[N]` markers in text nodes
 * into clickable citation link nodes aligned with GroundingSource indices.
 */
export function remarkCitationChips(options?: {
    sources?: readonly GroundingSource[]
}) {
    const citationMap = buildCitationMap(options?.sources)
    return (tree: MdastNode): void => {
        if (citationMap.size === 0) return
        transformMdastNode(tree, citationMap)
    }
}

const DEFAULT_REMARK_PLUGINS: RemarkPluginsProp = [remarkGfm]
const pluginCache = new WeakMap<readonly GroundingSource[], RemarkPluginsProp>()

export function getCitationRemarkPlugins(
    sources?: readonly GroundingSource[] | null
): RemarkPluginsProp {
    if (!Array.isArray(sources) || sources.length === 0) {
        return DEFAULT_REMARK_PLUGINS
    }
    const cached = pluginCache.get(sources)
    if (cached) return cached

    if (buildCitationMap(sources).size === 0) {
        pluginCache.set(sources, DEFAULT_REMARK_PLUGINS)
        return DEFAULT_REMARK_PLUGINS
    }

    const plugins: RemarkPluginsProp = [
        remarkGfm,
        [remarkCitationChips, { sources }],
    ]
    pluginCache.set(sources, plugins)
    return plugins
}

const CITATION_CHIP_CLASS =
    "not-prose inline-flex items-center justify-center align-baseline mx-0.5 px-1.5 py-0.5 text-[10px] leading-none font-semibold rounded-full no-underline hover:no-underline bg-tabiji-forest/10 text-tabiji-forest border border-tabiji-forest/20 hover:bg-tabiji-forest/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 dark:hover:bg-emerald-500/25 transition-colors"

export const CITATION_MARKDOWN_COMPONENTS: Components = {
    a({ node: _node, children, className, ...props }) {
        void _node
        const isCitationChip =
            (props as Record<string, unknown>)["data-citation-chip"] === "true"

        if (isCitationChip) {
            const safeHref = toSafeCitationUrl(
                typeof props.href === "string" ? props.href : null
            )
            if (!safeHref) {
                return createElement("span", null, children)
            }
            return createElement(
                "a",
                {
                    ...props,
                    href: safeHref,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    referrerPolicy: "no-referrer",
                    className: className
                        ? `${CITATION_CHIP_CLASS} ${className}`
                        : CITATION_CHIP_CLASS,
                },
                children
            )
        }

        const isFragmentLink =
            typeof props.href === "string" && props.href.startsWith("#")
        if (isFragmentLink) {
            return createElement("a", { ...props, className }, children)
        }

        return createElement(
            "a",
            {
                ...props,
                className,
                target: props.target ?? "_blank",
                rel: props.rel ?? "noopener noreferrer",
            },
            children
        )
    },
}
