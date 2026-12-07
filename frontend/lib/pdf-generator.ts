"use client"

// 🆕 動態載入 PDF 庫 - 減少初始 bundle 約 500KB
// 使用 Singleton Pattern 確保只載入一次

// 類型定義（從 jspdf 提取核心類型）
type JsPDFConstructor = new (orientation?: string, unit?: string, format?: string) => {
    addPage: () => void
    addImage: (data: string, format: string, x: number, y: number, w: number, h: number) => void
    output: (type: string) => Blob
}

type Html2CanvasFunction = (element: HTMLElement, options?: {
    scale?: number
    useCORS?: boolean
    allowTaint?: boolean
    backgroundColor?: string
    logging?: boolean
}) => Promise<HTMLCanvasElement>

// Singleton 狀態
let pdfLibsLoaded = false
let jsPDFConstructor: JsPDFConstructor | null = null
let html2canvasFunction: Html2CanvasFunction | null = null

/**
 * 🆕 預載入 PDF 庫（可在 Tools 頁面進入時呼叫）
 * 使用 Promise.all 並行載入兩個庫
 */
export async function preloadPdfLibraries(): Promise<void> {
    if (pdfLibsLoaded) return

    try {
        const [jspdfModule, h2cModule] = await Promise.all([
            import("jspdf"),
            import("html2canvas-pro")
        ])
        jsPDFConstructor = jspdfModule.default as unknown as JsPDFConstructor
        html2canvasFunction = h2cModule.default as unknown as Html2CanvasFunction
        pdfLibsLoaded = true
    } catch (error) {
        console.error("Failed to preload PDF libraries:", error)
        // 重置狀態以允許重試
        pdfLibsLoaded = false
        jsPDFConstructor = null
        html2canvasFunction = null
        throw error
    }
}

/**
 * 🆕 取得 PDF 庫（內部使用，確保已載入）
 */
async function getPdfLibraries() {
    if (!pdfLibsLoaded) {
        await preloadPdfLibraries()
    }
    if (!jsPDFConstructor || !html2canvasFunction) {
        throw new Error("無法載入 PDF 產生器，請檢查網路連線後重試。")
    }
    return { jsPDF: jsPDFConstructor, html2canvas: html2canvasFunction }
}

// 類型定義
export interface TripPDFData {
    title: string
    startDate: string
    endDate: string
    coverImage?: string
    days: Array<{
        day: number
        date: string
        location?: string
        activities: Array<{
            time: string
            place: string
            desc?: string
            category: string
            memo?: string
        }>
        notes?: Array<{ title: string; content: string }>
        costs?: Array<{ title: string; amount: number }>
    }>
    expenses?: Array<{
        title: string
        amount: number
        category: string
        date: string
    }>
    flightInfo?: {
        outbound: Array<{ airline: string; flight: string; departure: string; arrival: string }>
        inbound: Array<{ airline: string; flight: string; departure: string; arrival: string }>
    }
    hotels?: Array<{
        name: string
        address: string
        checkIn?: string
        checkOut?: string
        check_in?: string
        check_out?: string
    }>
}

// 進度回調類型
export type ProgressCallback = (current: number, total: number, stage: string) => void

// 分類圖示對應
const CATEGORY_ICONS: Record<string, string> = {
    sightseeing: "🏛️",
    food: "🍜",
    transport: "🚃",
    shopping: "🛍️",
    hotel: "🏨",
    activity: "🎯",
    other: "📍"
}

// A4 尺寸常數
const PAGE_WIDTH = 794  // px (A4 at 96 DPI)
const PAGE_STYLE = `
    width: ${PAGE_WIDTH}px;
    min-height: 1123px;
    background-color: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif;
    padding: 40px;
    box-sizing: border-box;
    color: #1e293b;
`

/**
 * 防止 XSS 的 HTML 轉義
 */
function escapeHtml(text: string): string {
    if (!text) return ''
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
}

const MAX_COVER_URL_LENGTH = 2048
const SAFE_COVER_DNS_HOST_RE =
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/
const CANONICAL_PORT_RE = /^[1-9][0-9]{0,4}$/
const INVISIBLE_COVER_HOST_RE = /[\u00ad\u200b-\u200d]/
const CANONICAL_IPV4_RE = /^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3}$/
const NUMERIC_OR_HEX_LABEL_RE = /^(?:[0-9]+|0[xX][0-9a-fA-F]*)$/

function hasUnsafeCoverUrlChars(value: string): boolean {
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i)
        if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true
        if (code === 0x5c || code === 0x22 || code === 0x27 || code === 0x3c || code === 0x3e || code === 0xfeff) {
            return true
        }
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0
            if (next < 0xdc00 || next > 0xdfff) return true
            i++
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            return true
        }
    }
    return false
}

function trimAsciiSpaces(value: string): string {
    let start = 0
    let end = value.length
    while (start < end && value.charCodeAt(start) === 0x20) start++
    while (end > start && value.charCodeAt(end - 1) === 0x20) end--
    return value.slice(start, end)
}

/**
 * 🛡️ 驗證並正規化 PDF 封面圖片 URL
 * 與後端 validate_cover_image_url() 對齊：原始長度 <=2048、僅修剪 ASCII 空白、
 * 拒絕控制字元/孤立代理對/BOM/引號/角括號/反斜線/任何空白/userinfo(@)/非正規埠號/非 RFC 1123 主機。
 */
export function sanitizePdfImageUrl(raw?: string | null): string | null {
    if (typeof raw !== "string" || raw.length > MAX_COVER_URL_LENGTH) return null
    if (hasUnsafeCoverUrlChars(raw)) return null
    const trimmed = trimAsciiSpaces(raw)
    if (!trimmed || /\s/.test(trimmed)) return null

    const lower = trimmed.toLowerCase()
    if (!lower.startsWith("http://") && !lower.startsWith("https://")) return null

    const afterScheme = trimmed.indexOf("://")
    const rest = trimmed.slice(afterScheme + 3)
    const authorityEnd = rest.search(/[/?#]/)
    const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd)
    if (!authority || authority.includes("@")) return null

    const isBracketedIpv6 = authority.startsWith("[")
    let rawHostPart: string
    let rawPortPart: string | null = null

    if (isBracketedIpv6) {
        const closeIdx = authority.indexOf("]")
        if (closeIdx === -1) return null
        rawHostPart = authority.slice(0, closeIdx + 1)
        if (closeIdx + 1 < authority.length) {
            if (authority.charCodeAt(closeIdx + 1) !== 0x3a) return null
            rawPortPart = authority.slice(closeIdx + 2)
        }
    } else {
        const colonIdx = authority.indexOf(":")
        if (colonIdx !== -1) {
            if (authority.indexOf(":", colonIdx + 1) !== -1) return null
            rawHostPart = authority.slice(0, colonIdx)
            rawPortPart = authority.slice(colonIdx + 1)
        } else {
            rawHostPart = authority
        }
    }

    if (!rawHostPart || rawHostPart.includes("%") || INVISIBLE_COVER_HOST_RE.test(rawHostPart)) return null
    if (rawPortPart !== null) {
        if (!CANONICAL_PORT_RE.test(rawPortPart)) return null
        const portNum = Number(rawPortPart)
        if (portNum < 1 || portNum > 65535) return null
    }

    try {
        const parsed = new URL(trimmed)
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
        if (!parsed.hostname || parsed.username || parsed.password) return null
        if (isBracketedIpv6) {
            if (!parsed.hostname.startsWith("[") || !parsed.hostname.endsWith("]")) return null
            return parsed.href
        }
        const cleanHost =
            parsed.hostname.endsWith(".") && rawHostPart.endsWith(".")
                ? parsed.hostname.slice(0, -1)
                : parsed.hostname
        if (!cleanHost || cleanHost.length > 253 || !SAFE_COVER_DNS_HOST_RE.test(cleanHost)) return null
        const rawCleanHost = rawHostPart.endsWith(".") ? rawHostPart.slice(0, -1) : rawHostPart
        const rawLastLabel = rawCleanHost.split(/[.\u3002\uff0e\uff61]/).pop() ?? ""
        const cleanLastLabel = cleanHost.split(".").pop() ?? ""
        if (NUMERIC_OR_HEX_LABEL_RE.test(rawLastLabel) || NUMERIC_OR_HEX_LABEL_RE.test(cleanLastLabel)) {
            if (rawHostPart.endsWith(".") || !CANONICAL_IPV4_RE.test(rawHostPart) || parsed.hostname !== rawHostPart) {
                return null
            }
        }
        return parsed.href
    } catch {
        return null
    }
}

/**
 * 🆕 建立封面頁容器
 */
function createCoverContainer(data: TripPDFData): HTMLDivElement {
    const container = document.createElement("div")
    container.style.cssText = PAGE_STYLE + `
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
    `

    const safeCoverImage = sanitizePdfImageUrl(data.coverImage)

    container.innerHTML = `
        <h1 style="font-size: 36px; font-weight: bold; color: #1e293b; margin-bottom: 24px;">
            ${escapeHtml(data.title)}
        </h1>
        <p style="font-size: 18px; color: #64748b; margin-bottom: 40px;">
            ${escapeHtml(data.startDate)} - ${escapeHtml(data.endDate)}
        </p>
        ${safeCoverImage ? `<img src="${escapeHtml(safeCoverImage)}" crossorigin="anonymous" style="max-width: 80%; max-height: 400px; object-fit: cover; border-radius: 12px; margin-bottom: 40px;" />` : ''}
        <p style="font-size: 14px; color: #94a3b8; margin-top: auto; padding-top: 60px;">
            Generated by Tabiji App | ${new Date().toLocaleDateString()}
        </p>
    `
    return container
}

/**
 * 🆕 建立單天頁面容器
 */
function createDayContainer(dayData: TripPDFData['days'][0]): HTMLDivElement {
    const container = document.createElement("div")
    container.style.cssText = PAGE_STYLE

    const activities = (dayData.activities || []).map(act => `
        <div style="background-color: #f8fafc; padding: 14px; border-radius: 6px; border-left: 4px solid #3b82f6; margin-bottom: 10px;">
            <div style="font-weight: bold; font-size: 15px; color: #1e293b;">
                ${escapeHtml(act.time)} ${Object.prototype.hasOwnProperty.call(CATEGORY_ICONS, act.category) ? CATEGORY_ICONS[act.category] : '📍'} ${escapeHtml(act.place)}
            </div>
            ${act.desc ? `<div style="font-size: 13px; color: #64748b; margin-top: 6px; padding-left: 10px;">${escapeHtml(act.desc)}</div>` : ''}
            ${act.memo ? `<div style="font-size: 12px; color: #b45309; margin-top: 6px; padding-left: 10px; font-style: italic;">💡 ${escapeHtml(act.memo)}</div>` : ''}
        </div>
    `).join('')

    const notes = dayData.notes && dayData.notes.length > 0 ? `
        <div style="margin-top: 24px; background-color: #fffbeb; padding: 16px; border-radius: 8px;">
            <h3 style="font-size: 16px; font-weight: bold; margin-bottom: 12px; color: #92400e;">📝 筆記</h3>
            ${dayData.notes.map(note => `
                <div style="font-size: 13px; margin-bottom: 8px; color: #78350f;">
                    • <strong>${escapeHtml(note.title)}:</strong> ${escapeHtml(note.content)}
                </div>
            `).join('')}
        </div>
    ` : ''

    container.innerHTML = `
        <h2 style="font-size: 24px; font-weight: bold; color: #1e293b; border-bottom: 3px solid #3b82f6; padding-bottom: 12px; margin-bottom: 20px;">
            Day ${escapeHtml(String(dayData.day ?? ''))} - ${escapeHtml(dayData.date)}
        </h2>
        ${dayData.location ? `<p style="font-size: 15px; color: #64748b; margin-bottom: 20px;">📍 ${escapeHtml(dayData.location)}</p>` : ''}
        ${activities.length > 0 ? activities : '<p style="color: #94a3b8; font-style: italic;">無安排活動</p>'}
        ${notes}
    `
    return container
}

/**
 * 🆕 建立住宿頁面容器
 */
function createHotelsContainer(hotels: TripPDFData['hotels']): HTMLDivElement | null {
    if (!hotels || !Array.isArray(hotels) || hotels.length === 0) return null

    const container = document.createElement("div")
    container.style.cssText = PAGE_STYLE

    container.innerHTML = `
        <h2 style="font-size: 24px; font-weight: bold; color: #1e293b; border-bottom: 3px solid #10b981; padding-bottom: 12px; margin-bottom: 24px;">
            🏨 住宿資訊
        </h2>
        ${hotels.map(hotel => {
            const checkIn = (hotel.check_in ?? hotel.checkIn ?? '').trim()
            const checkOut = (hotel.check_out ?? hotel.checkOut ?? '').trim()
            const stayRange = [checkIn, checkOut].filter(Boolean).join(' - ')
            return `
            <div style="background-color: #f0fdf4; padding: 16px; border-radius: 8px; margin-bottom: 12px; border-left: 4px solid #10b981;">
                <div style="font-weight: bold; font-size: 16px; color: #166534; margin-bottom: 6px;">${escapeHtml(hotel.name)}</div>
                ${stayRange ? `<div style="font-size: 14px; color: #15803d;">${escapeHtml(stayRange)}</div>` : ''}
                ${hotel.address ? `<div style="font-size: 13px; color: #64748b; margin-top: 4px;">${escapeHtml(hotel.address)}</div>` : ''}
            </div>
        `
        }).join('')}
    `
    return container
}

/**
 * 🆕 將 HTML 容器渲染為 Canvas
 */
async function renderToCanvas(
    element: HTMLDivElement,
    html2canvas: Html2CanvasFunction
): Promise<HTMLCanvasElement> {
    element.style.position = 'absolute'
    element.style.left = '-9999px'
    element.style.top = '0'
    document.body.appendChild(element)

    try {
        const canvas = await html2canvas(element, {
            scale: 1.5,  // 🆕 降低 scale 提升效能
            useCORS: true,
            allowTaint: false,
            backgroundColor: "#ffffff",
            logging: false
        })
        return canvas
    } finally {
        document.body.removeChild(element)
    }
}

/**
 * 🆕 將長圖分頁添加到 PDF（保持原始比例，超過一頁自動分頁）
 */
function addImageWithPaging(
    pdf: { addPage: () => void; addImage: (data: string, format: string, x: number, y: number, w: number, h: number) => void },
    dataUrl: string,
    imgWidth: number,
    imgHeight: number,
    pageHeight: number,
    isFirstPage: boolean
): boolean {
    let position = 0
    let heightLeft = imgHeight
    let addedPage = false

    // 第一次添加
    if (!isFirstPage) {
        pdf.addPage()
        addedPage = true
    }
    pdf.addImage(dataUrl, "JPEG", 0, position, imgWidth, imgHeight)
    heightLeft -= pageHeight

    // 超過一頁的部分，繼續分頁
    while (heightLeft > 0) {
        position -= pageHeight
        pdf.addPage()
        pdf.addImage(dataUrl, "JPEG", 0, position, imgWidth, imgHeight)
        heightLeft -= pageHeight
        addedPage = true
    }

    return addedPage
}

/**
 * 🆕 生成行程 PDF（每天獨立渲染，避免崩潰和切割）
 * @param data 行程資料
 * @param onProgress 進度回調
 * @returns PDF blob URL
 */
export async function generateTripPDF(
    data: TripPDFData,
    onProgress?: ProgressCallback
): Promise<string> {
    // 空行程檢查
    if (!data.days || data.days.length === 0) {
        throw new Error("行程內容為空，無法生成 PDF。")
    }

    // 🆕 動態載入 PDF 庫
    onProgress?.(0, 1, "載入 PDF 元件...")
    const { jsPDF, html2canvas } = await getPdfLibraries()

    const pdf = new jsPDF("p", "mm", "a4")
    const imgWidth = 210  // A4 寬度 mm
    const imgHeight = 297 // A4 高度 mm
    const totalPages = 1 + data.days.length + (data.hotels?.length ? 1 : 0)
    let currentPage = 0
    let isFirstPage = true

    // 1. 封面頁
    onProgress?.(++currentPage, totalPages, "生成封面...")
    const coverContainer = createCoverContainer(data)
    const coverCanvas = await renderToCanvas(coverContainer, html2canvas)
    const coverHeight = (coverCanvas.height * imgWidth) / coverCanvas.width
    addImageWithPaging(pdf, coverCanvas.toDataURL("image/jpeg", 0.9), imgWidth, coverHeight, imgHeight, isFirstPage)
    isFirstPage = false

    // 2. 每天獨立一頁（🆕 核心優化）
    for (const dayData of data.days) {
        onProgress?.(++currentPage, totalPages, `生成 Day ${dayData.day}...`)

        const dayContainer = createDayContainer(dayData)
        const dayCanvas = await renderToCanvas(dayContainer, html2canvas)
        const dayHeight = (dayCanvas.height * imgWidth) / dayCanvas.width

        // 🆕 保持原始比例，超過一頁自動分頁
        addImageWithPaging(pdf, dayCanvas.toDataURL("image/jpeg", 0.9), imgWidth, dayHeight, imgHeight, isFirstPage)
        isFirstPage = false
    }

    // 3. 住宿頁
    const hotelsContainer = createHotelsContainer(data.hotels)
    if (hotelsContainer) {
        onProgress?.(++currentPage, totalPages, "生成住宿資訊...")
        const hotelsCanvas = await renderToCanvas(hotelsContainer, html2canvas)
        const hotelsHeight = (hotelsCanvas.height * imgWidth) / hotelsCanvas.width
        addImageWithPaging(pdf, hotelsCanvas.toDataURL("image/jpeg", 0.9), imgWidth, hotelsHeight, imgHeight, isFirstPage)
    }

    onProgress?.(totalPages, totalPages, "完成！")

    // 輸出 Blob URL
    const blob = pdf.output("blob")
    return URL.createObjectURL(blob)
}

/**
 * 下載 PDF
 */
export function downloadPDF(blobUrl: string, filename: string) {
    const link = document.createElement("a")
    link.href = blobUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    // 清理 blob URL
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}
