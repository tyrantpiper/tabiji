import React from "react"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import ReactMarkdown from "react-markdown"
import {
    toSafeCitationUrl,
    getCitationRemarkPlugins,
    CITATION_MARKDOWN_COMPONENTS,
} from "@/lib/citation-markdown"
import DeepResearchCard, { type DeepResearchData } from "@/components/chat/DeepResearchCard"
import type { GroundingSource } from "@/components/chat/SourceCitation"

const require = createRequire(import.meta.url)
const babel = require("@babel/core") as {
    transformSync: (
        code: string,
        opts: Record<string, unknown>
    ) => { code?: string | null } | null
}
const reactCompilerPlugin = require("babel-plugin-react-compiler")

function renderMarkdownWithCitations(md: string, sources?: GroundingSource[]) {
    return render(
        <ReactMarkdown
            remarkPlugins={getCitationRemarkPlugins(sources)}
            components={CITATION_MARKDOWN_COMPONENTS}
        >
            {md}
        </ReactMarkdown>
    )
}

describe("Wave 4.3 Sentinel: Clickable Inline [N] Citation Chips & URL Hardening", () => {
    it("toSafeCitationUrl accepts safe http(s) URLs and blocks schemes, credentials, raw @, controls, whitespace, backslash, and >2048 chars", () => {
        expect(toSafeCitationUrl("https://www.japan.travel/en/")).toBe("https://www.japan.travel/en/")
        expect(toSafeCitationUrl("http://example.com/guide?a=1#top")).toBe("http://example.com/guide?a=1#top")
        // '@' in path (e.g. YouTube/Medium handle) is legitimate and allowed
        expect(toSafeCitationUrl("https://www.youtube.com/@tabiji")).toBe("https://www.youtube.com/@tabiji")

        const blocked = [
            null,
            undefined,
            "",
            "   ",
            "javascript:alert(1)",
            "JAVASCRIPT:void(0)",
            "data:text/html,<script>alert(1)</script>",
            "ftp://files.example.com/doc.pdf",
            "https://user:pass@evil.com/phish",
            "https://user@evil.com/phish",
            "https://@evil.com/empty-userinfo-bypass",
            "https:@evil.com/?foo=://bar",
            "https:/@evil.com/?foo=://bar",
            "http:https://evil.com",
            "https://evil.com\\@good.com/path",
            "https://example.com/has space",
            "https://example.com/ctrl\x00byte",
            "https://example.com/newline\nbar",
            "https://example.com/" + "a".repeat(2040),
        ]
        for (const bad of blocked) {
            expect(toSafeCitationUrl(bad), `Expected rejection for: ${String(bad)}`).toBeNull()
        }
    })

    it("renders [1] and consecutive [1][2] as clickable chips with strict rel and referrerPolicy", () => {
        const sources: GroundingSource[] = [
            { title: "東京觀光官網", uri: "https://www.gotokyo.org/tc/", citation_index: 1 },
            { title: "JR 東日本", uri: "https://www.jreast.co.jp/multi/zh-CHT/", citation_index: 2 },
        ]
        const { container } = renderMarkdownWithCitations(
            "淺草寺非常熱門 [1]，交通建議搭乘電車 [1][2]。",
            sources
        )

        const chips = container.querySelectorAll('a[data-citation-chip="true"]')
        expect(chips).toHaveLength(3)

        expect(chips[0].textContent).toBe("[1]")
        expect(chips[0].getAttribute("href")).toBe("https://www.gotokyo.org/tc/")
        expect(chips[0].getAttribute("data-citation-index")).toBe("1")
        expect(chips[0].getAttribute("target")).toBe("_blank")
        expect(chips[0].getAttribute("rel")).toBe("noopener noreferrer")
        expect(chips[0].getAttribute("referrerpolicy")).toBe("no-referrer")
        expect(chips[0].getAttribute("title")).toBe("東京觀光官網")
        expect(chips[0].className).toContain("no-underline")

        expect(chips[2].textContent).toBe("[2]")
        expect(chips[2].getAttribute("href")).toBe("https://www.jreast.co.jp/multi/zh-CHT/")
        expect(chips[2].getAttribute("data-citation-index")).toBe("2")
    })

    it("transforms **[1]** inside GFM tables without breaking table markup", () => {
        const sources: GroundingSource[] = [
            { title: "Tabelog", uri: "https://tabelog.com/tokyo/", citation_index: 1 },
        ]
        const md = [
            "| 店名 | 來源 |",
            "| --- | --- |",
            "| 一蘭拉麵 | **[1]** |",
        ].join("\n")

        const { container } = renderMarkdownWithCitations(md, sources)
        expect(container.querySelector("table")).toBeTruthy()
        const chip = container.querySelector('td strong a[data-citation-chip="true"]')
        expect(chip).toBeTruthy()
        expect(chip?.getAttribute("href")).toBe("https://tabelog.com/tokyo/")
    })

    it("never transforms inline code, fenced code blocks, or nested links", () => {
        const sources: GroundingSource[] = [
            { title: "Official", uri: "https://example.com/official", citation_index: 1 },
        ]
        const md = [
            "陣列索引 `arr[1]` 不應轉換。",
            "",
            "```ts",
            "const v = items[1]",
            "```",
            "",
            "既有連結 [outer [1]](https://outer.example.com/page) 不應巢狀。",
        ].join("\n")

        const { container } = renderMarkdownWithCitations(md, sources)
        expect(container.querySelectorAll('a[data-citation-chip="true"]')).toHaveLength(0)

        const inlineCode = container.querySelector("code")
        expect(inlineCode?.textContent).toBe("arr[1]")

        const links = container.querySelectorAll("a")
        expect(links).toHaveLength(1)
        expect(links[0].getAttribute("href")).toBe("https://outer.example.com/page")
        expect(links[0].textContent).toBe("outer [1]")
        expect(links[0].querySelector("a")).toBeNull()
    })

    it("keeps [0], [01], and out-of-range [99] as plain text and preserves index alignment when malicious URLs are present", () => {
        // Legacy sources without citation_index:
        // - javascript:/data:/ftp: are filtered out BEFORE numbering (matching SourceCitation.tsx:38-58)
        // - https://user:pass@evil.com and https://@evil.com pass /^https?:\/\//i in SourceCitation.tsx
        //   so they occupy indices [1] and [2], while toSafeCitationUrl blocks them from becoming clickable chips,
        //   keeping the legitimate source aligned at [3]!
        const sources: GroundingSource[] = [
            { title: "JS XSS", uri: "javascript:alert(1)" },
            { title: "Data XSS", uri: "data:text/html,boom" },
            { title: "FTP", uri: "ftp://files.example.com/a" },
            { title: "Creds", uri: "https://user:pass@evil.com/phish" },
            { title: "Empty Userinfo", uri: "https://@evil.com/phish" },
            { title: "Legit Guide", uri: "https://travel.taipei/zh-tw" },
        ]

        const { container } = renderMarkdownWithCitations(
            "無效 [0] [01] [99]，被擋 [1] [2]，安全對齊 [3]。",
            sources
        )

        const chips = container.querySelectorAll('a[data-citation-chip="true"]')
        expect(chips).toHaveLength(1)
        expect(chips[0].textContent).toBe("[3]")
        expect(chips[0].getAttribute("href")).toBe("https://travel.taipei/zh-tw")
        expect(container.textContent).toContain("[0] [01] [99]")
        expect(container.textContent).toContain("[1] [2]")
    })

    it("supports legacy sources without citation_index using 1-based indexing and WeakMap caches plugin tuples", () => {
        const legacySources: GroundingSource[] = [
            { title: "", uri: "https://www.reddit.com/r/JapanTravel/comments/1" },
            { title: "Visit Japan", uri: "https://www.japan.travel/en/" },
        ]

        const p1 = getCitationRemarkPlugins(legacySources)
        const p2 = getCitationRemarkPlugins(legacySources)
        expect(p1).toBe(p2)
        expect(getCitationRemarkPlugins([])).toBe(getCitationRemarkPlugins(undefined))

        const { container } = renderMarkdownWithCitations("參考 [1] 與 [2]。", legacySources)
        const chips = container.querySelectorAll('a[data-citation-chip="true"]')
        expect(chips).toHaveLength(2)
        expect(chips[0].getAttribute("title")).toBe("reddit.com")
        expect(chips[0].getAttribute("href")).toBe("https://www.reddit.com/r/JapanTravel/comments/1")
        expect(chips[1].getAttribute("title")).toBe("Visit Japan")
        expect(chips[1].getAttribute("href")).toBe("https://www.japan.travel/en/")
    })

    it("does not allow explicit non-positive/non-integer citation_index (0, -1, 1.5) to collide with real [1] and preserves #anchor links", () => {
        const sources: GroundingSource[] = [
            { title: "ZeroIdx", uri: "https://zero.example.com", citation_index: 0 },
            { title: "NegIdx", uri: "https://neg.example.com", citation_index: -1 },
            { title: "FloatIdx", uri: "https://float.example.com", citation_index: 1.5 },
            { title: "RealOne", uri: "https://real.example.com/guide", citation_index: 1 },
        ]
        const { container } = renderMarkdownWithCitations(
            "重點整理 [1]，[跳到摘要](#summary) 與 [官網](https://official.example.com)。",
            sources
        )
        const chips = container.querySelectorAll('a[data-citation-chip="true"]')
        expect(chips).toHaveLength(1)
        expect(chips[0].getAttribute("href")).toBe("https://real.example.com/guide")
        expect(chips[0].getAttribute("title")).toBe("RealOne")

        const anchorLink = container.querySelector('a[href="#summary"]')
        expect(anchorLink).toBeTruthy()
        expect(anchorLink?.getAttribute("target")).toBeNull()

        const extLink = container.querySelector('a[href="https://official.example.com"]')
        expect(extLink?.getAttribute("target")).toBe("_blank")
        expect(extLink?.getAttribute("rel")).toBe("noopener noreferrer")
    })

    it("integrates with DeepResearchCard and compiles DeepResearchCard with zero React Compiler errors", () => {
        const cardData: DeepResearchData = {
            id: "dr-cite-1",
            status: "completed",
            prompt: "東京晴空塔門票攻略",
            outputText: "## 票價整理\n建議提前線上預訂 [1]，並參考官方公告 [2]。",
            engine: "antigravity",
            sources: [
                { title: "Tokyo Skytree", uri: "https://www.tokyo-skytree.jp/en/", citation_index: 1 },
                { title: "Japan Travel", uri: "https://www.japan.travel/en/", citation_index: 2 },
            ],
        }

        const { container } = render(<DeepResearchCard data={cardData} />)
        const inlineChips = container.querySelectorAll('a[data-citation-chip="true"]')
        expect(inlineChips).toHaveLength(2)
        expect(inlineChips[0].getAttribute("href")).toBe("https://www.tokyo-skytree.jp/en/")
        expect(inlineChips[0].getAttribute("rel")).toBe("noopener noreferrer")
        expect(inlineChips[0].getAttribute("referrerpolicy")).toBe("no-referrer")
        expect(inlineChips[1].getAttribute("href")).toBe("https://www.japan.travel/en/")

        // Bottom SourceCitation pills remain intact
        expect(screen.getByText("Tokyo Skytree")).toBeTruthy()
        expect(screen.getByText("Japan Travel")).toBeTruthy()

        // Verify React Compiler compiles DeepResearchCard with zero errors
        const cardPath = path.resolve(__dirname, "..", "components", "chat", "DeepResearchCard.tsx")
        const src = fs.readFileSync(cardPath, "utf-8")
        const errors: Array<{ kind: string; reason?: string }> = []
        const compiled = babel.transformSync(src, {
            filename: cardPath,
            parserOpts: { plugins: ["typescript", "jsx"] },
            plugins: [
                [
                    reactCompilerPlugin,
                    {
                        logger: {
                            logEvent(_fn: string | null, ev: { kind: string; detail?: { reason?: string } }) {
                                if (
                                    ev.kind === "CompileError" ||
                                    ev.kind === "CompileDiagnostic" ||
                                    ev.kind === "PipelineError"
                                ) {
                                    errors.push({ kind: ev.kind, reason: ev.detail?.reason })
                                }
                            },
                        },
                    },
                ],
            ],
            babelrc: false,
            configFile: false,
        })
        expect(Boolean(compiled?.code)).toBe(true)
        expect(errors).toEqual([])
    })
})
