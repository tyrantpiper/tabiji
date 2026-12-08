import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { formatNumberSafe } from "./format"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * 💰 Safe currency formatting
 */
export function formatCurrency(
  amount: number | string | null | undefined,
  fallback: string = "0"
) {
  return formatNumberSafe(amount, fallback);
}

export { formatNumberSafe } from "./format"

export interface OpenExternalLinkOptions {
    /**
     * Only for strictly whitelisted HTTPS affiliate partner hosts:
     * omits `noreferrer` (always retaining `noopener`) and applies strict-origin-when-cross-origin
     * so affiliate anti-fraud verification receives a clean Origin Referer.
     */
    allowOriginReferrer?: boolean;
}

const AFFILIATE_ORIGIN_REFERRER_HOSTS = new Set([
    'tp.media',
    'tw.trip.com',
    'www.trip.com',
    'www.klook.com',
    'www.kkday.com',
    'www.airalo.com',
    'www.aviasales.com',
    'www.booking.com',
    'www.agoda.com',
    'yesim.app',
    'saily.com',
    'www.welcomepickups.com',
    'radicalstorage.com',
    '12go.asia',
    'kiwitaxi.com',
    'www.tiqets.com',
    'www.kiwi.com',
    'www.airhelp.com',
    'c1.travelpayouts.com',
    'c89.travelpayouts.com',
    'c111.travelpayouts.com',
    'c120.travelpayouts.com',
]);

/**
 * 🌍 Safe PWA External Link Opener
 * 解決 iOS 17.4+ PWA (Standalone WebKit) 環境下，直接使用 window.open 
 * 觸發 Universal Link (如 Google Maps) 會跳出「不支援的連結無法開啟」的問題。
 */
export function openExternalLink(url?: string | null, options?: OpenExternalLinkOptions) {
    if (
        !url ||
        typeof window === 'undefined' ||
        typeof document === 'undefined' ||
        typeof navigator === 'undefined'
    ) {
        return;
    }

    const trimmed = url.trim();
    // 🛡️ Sentinel Defense: 阻斷內嵌 ASCII/C1 控制字元 (CR/LF/TAB/NUL) 與非白名單協議
    if (/[\u0000-\u001f\u007f-\u009f]/.test(trimmed) || !/^(https?|maps|geo|tel|mailto):/i.test(trimmed)) {
        console.warn(`[Security] Blocked unsafe external link protocol: ${trimmed}`);
        return;
    }

    let safeHref = trimmed;
    let shouldSendOriginReferrer = false;

    // 🛡️ HTTP(S) 權威主機嚴格驗證：強制 /^https?:\/\/[^/\\]/i 與 new URL() 並以標準化 parsed.href 開啟
    if (/^https?:/i.test(trimmed)) {
        if (!/^https?:\/\/[^/\\]/i.test(trimmed)) {
            console.warn(`[Security] Blocked unsafe external link protocol: ${trimmed}`);
            return;
        }
        try {
            const parsed = new URL(trimmed);
            if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
                console.warn(`[Security] Blocked unsafe external link protocol: ${trimmed}`);
                return;
            }
            safeHref = parsed.href;
            if (
                options?.allowOriginReferrer === true &&
                parsed.protocol === 'https:' &&
                !parsed.username &&
                !parsed.password &&
                !parsed.port
            ) {
                const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
                if (AFFILIATE_ORIGIN_REFERRER_HOSTS.has(normalizedHost)) {
                    shouldSendOriginReferrer = true;
                }
            }
        } catch {
            console.warn(`[Security] Blocked unsafe external link protocol: ${trimmed}`);
            return;
        }
    }

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const nav = window.navigator as unknown as { standalone?: boolean };

    if (isIOS && nav.standalone) {
        // iOS PWA 專用降級解法：動態建立 <a> 標籤，模擬實體點擊（永保 noopener）
        const a = document.createElement('a');
        a.href = safeHref;
        a.target = '_blank';
        a.rel = shouldSendOriginReferrer ? 'noopener' : 'noopener noreferrer';
        if (shouldSendOriginReferrer) {
            a.referrerPolicy = 'strict-origin-when-cross-origin';
        }
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    } else {
        // Android, Web, 與非 PWA 環境：永保 noopener，僅白名單 https 合作商省略 noreferrer
        window.open(safeHref, '_blank', shouldSendOriginReferrer ? 'noopener' : 'noopener,noreferrer');
    }
}

/**
 * 🖼️ 將原始 Cloudinary 網址轉換為 Cloudflare Worker Proxy 網址
 * 自動套用白名單內的寬度 (例如 w_640)，並透過 Worker 在邊緣節點進行格式優化與快取。
 */
export function getOptimizedImageUrl(originalUrl?: string | null, width: 320 | 640 | 768 | 1024 | 1280 = 640): string {
    if (!originalUrl) return '';

    let parsed: URL;
    try {
        parsed = new URL(originalUrl);
    } catch {
        return originalUrl;
    }

    // 🛡️ 嚴格比對官方 Cloudinary HTTPS 主機名（防範 URL 子字串偽造）
    if (
        parsed.protocol === 'https:' &&
        parsed.hostname.toLowerCase() === 'res.cloudinary.com' &&
        !parsed.username &&
        !parsed.password &&
        !parsed.port
    ) {
        // 使用正則表達式萃取 /image/upload/ 後面的路徑
        // 例如：https://res.cloudinary.com/REDACTED_CLOUDINARY_CLOUD/image/upload/v12345/my_image.jpg
        // 會萃取出 v12345/my_image.jpg
        // 如果原本的 URL 已經包含其他轉換參數 (如 /w_1024,c_limit...)，也會被拔掉保留最乾淨的路徑
        const uploadPathMatch = parsed.pathname.match(/\/image\/upload\/(?:[a-zA-Z0-9_,]+\/)?(v\d+\/.*)$/);
        
        if (uploadPathMatch && uploadPathMatch[1]) {
            const cleanPath = uploadPathMatch[1];
            // 🛡️ 優先讀取環境變數或專案真實 Cloudflare Worker，絕不使用硬編碼無效主機
            const rawHost = process.env.NEXT_PUBLIC_CLOUDINARY_PROXY_HOST;
            const workerHost = rawHost !== undefined ? rawHost.trim() : "cloudinary-proxy.ryanpig228.workers.dev";
            
            if (workerHost && !workerHost.includes("REDACTED") && workerHost.toLowerCase() !== "none") {
                return `https://${workerHost}/w_${width}/${cleanPath}`;
            }

            // 🛡️ 雙保險原生轉換：直接截取 base url (/image/upload/) 拼接精確的 cleanPath
            const baseMatch = parsed.pathname.match(/^(\/[^/]+\/image\/upload\/)/);
            if (baseMatch) {
                return `https://res.cloudinary.com${baseMatch[1]}w_${width},c_limit,f_auto,q_auto/${cleanPath}`;
            }
        }
    }
    
    return originalUrl;
}
