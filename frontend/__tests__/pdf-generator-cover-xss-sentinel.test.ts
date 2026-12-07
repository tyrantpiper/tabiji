import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const capturedContainers: HTMLElement[] = []

vi.mock('jspdf', () => {
    class MockJsPDF {
        addPage = vi.fn()
        addImage = vi.fn()
        output = vi.fn(() => new Blob(['pdf'], { type: 'application/pdf' }))
    }
    return { default: MockJsPDF }
})

vi.mock('html2canvas-pro', () => ({
    default: vi.fn(async (element: HTMLElement) => {
        capturedContainers.push(element.cloneNode(true) as HTMLElement)
        return {
            width: 794,
            height: 1123,
            toDataURL: () => 'data:image/jpeg;base64,AAAA',
        }
    }),
}))

import { generateTripPDF, sanitizePdfImageUrl, type TripPDFData } from '@/lib/pdf-generator'

function makeBaseTrip(coverImage?: string): TripPDFData {
    return {
        title: '東京 <5> 日遊',
        startDate: '2026-10-15',
        endDate: '2026-10-19',
        coverImage,
        days: [
            {
                day: 1,
                date: '2026-10-15',
                activities: [
                    { time: '09:00', place: '淺草寺', category: 'sightseeing' },
                ],
            },
        ],
    }
}

describe('Security Sentinel: PDF Generator coverImage Stored DOM XSS Defense', () => {
    const originalCreateObjectURL = URL.createObjectURL

    beforeEach(() => {
        capturedContainers.length = 0
        URL.createObjectURL = vi.fn(() => 'blob:mock-pdf-url')
    })

    afterEach(() => {
        URL.createObjectURL = originalCreateObjectURL
    })

    describe('sanitizePdfImageUrl()', () => {
        const maliciousPayloads: string[] = [
            'javascript:alert(1)',
            'JaVaScRiPt:alert(document.domain)',
            'java\tscript:alert(1)',
            'java\nscript:alert(1)',
            '\x00javascript:alert(1)',
            'data:image/svg+xml,<svg onload=alert(1)>',
            'data:image/png;base64,iVBORw0KGgo=',
            'vbscript:msgbox(1)',
            'file:///etc/passwd',
            'ftp://example.com/cover.jpg',
            'blob:https://www.tabijiapp.com/1234',
            '//evil.com/cover.jpg',
            '/images/local.jpg',
            'http:example.com/cover.jpg',
            'https:/example.com/cover.jpg',
            'https://evil.com/x.jpg" onerror="alert(1)',
            "https://evil.com/x.jpg' onerror='alert(1)",
            'https://evil.com/x.jpg"><script>alert(1)</script>',
            'https://evil.com/x.jpg><svg onload=alert(1)>',
            'https://evil.com\\@good.com/cover.jpg',
            'https://evil.com/cover.jpg\r\nX-Test: 1',
            'https://evil.com/cover.jpg\x7f.png',
            'https://evil.com/cover.jpg\u0085.png',
            'https://user:pass@evil.com/cover.jpg',
            'https://@evil.com/cover.jpg',
            'https://evil.com/cover.jpg onerror=alert(1)',
            'https://evil.com/cover\u00a0img.jpg',
            'https://.evil.com/cover.jpg',
            'https://..evil.com/cover.jpg',
            'https://example.com../cover.jpg',
            'https://example.com.../cover.jpg',
            'https://evil.com\u3002/cover.jpg',
            'https://evil.com\uff0e/cover.jpg',
            'https://evil.com\uff61/cover.jpg',
            'https://1.2.3.256/cover.jpg',
            'https://999.999.999.999/cover.jpg',
            'https://08.0.0.1/cover.jpg',
            'https://0177.0.0.1/cover.jpg',
            'https://2130706433/cover.jpg',
            'https://0x7f000001/cover.jpg',
            'https://0x/cover.jpg',
            'https://127.1/cover.jpg',
            'https://1.2.3.4.5/cover.jpg',
            'https://1.2.3.4./cover.jpg',
            'https://1.2.3\u30024/cover.jpg',
            'https://\uff11.\uff12.\uff13.\uff14/cover.jpg',
            'https://example.123/cover.jpg',
            'https://example.0x/cover.jpg',
            'https://example.0x1/cover.jpg',
            'https://example%2ecom/cover.jpg',
            'https://ex%61mple.com/cover.jpg',
            'https://foo\u200dbar.com/cover.jpg',
            'https://foo\u200cbar.com/cover.jpg',
            'https://\u200bexample.com/cover.jpg',
            'https://ex\u00adample.com/cover.jpg',
            'https://-evil.com/cover.jpg',
            'https://evil-.com/cover.jpg',
            'https://evil!host/cover.jpg',
            'https://bad_host.example.com/cover.jpg',
            'https://example.com;evil=1/cover.jpg',
            'https://evil.com:/cover.jpg',
            'https://evil.com:0/cover.jpg',
            'https://evil.com:00443/cover.jpg',
            'https://evil.com:65536/cover.jpg',
            'https://[2001:db8::1]:/cover.jpg',
            'https://[2001:db8::1]:0/cover.jpg',
            'https://[2001:db8::1]:00443/cover.jpg',
            'https://[1.2.3.4]/cover.jpg',
            'https://[fe80::1%eth0]/cover.jpg',
            'https://[fe80::1%25eth0]/cover.jpg',
            '\u00a0',
            '\u00a0https://example.com/cover.jpg',
            'https://example.com/cover.jpg\u00a0',
            '\u3000https://example.com/cover.jpg',
            '\u2028https://example.com/cover.jpg',
            '\ufeffhttps://example.com/cover.jpg',
            'https://example.com/cover\ufeffimg.jpg',
            'https://example.com/\ud800.jpg',
            'https://example.com/\udc00.jpg',
            'https://example.com/\ud800',
            'https://example.com/' + 'a'.repeat(2029), // 2049 chars (> 2048)
            ' '.repeat(2049),
            ' '.repeat(10000) + 'https://example.com/cover.jpg',
            'null',
            'undefined',
            '',
            '   ',
        ]

        it.each(maliciousPayloads)('rejects unsafe payload: %j', (payload) => {
            expect(sanitizePdfImageUrl(payload)).toBeNull()
        })

        it('rejects null, undefined, and non-string inputs', () => {
            expect(sanitizePdfImageUrl(null)).toBeNull()
            expect(sanitizePdfImageUrl(undefined)).toBeNull()
            expect(sanitizePdfImageUrl(123 as unknown as string)).toBeNull()
            expect(sanitizePdfImageUrl({} as unknown as string)).toBeNull()
        })

        it('accepts benign http(s) URLs including query params, @ in path, and exact 2048-char boundary', () => {
            const unsplash =
                'https://images.unsplash.com/photo-1503899036084-c55cdd92da26?w=1200&q=80&auto=format&fit=crop'
            expect(sanitizePdfImageUrl(unsplash)).toBe(unsplash)
            expect(sanitizePdfImageUrl(`  ${unsplash}  `)).toBe(unsplash)
            expect(sanitizePdfImageUrl('http://example.com/cover.jpg')).toBe('http://example.com/cover.jpg')
            expect(sanitizePdfImageUrl('HTTPS://EXAMPLE.COM/cover.jpg')).toBe('https://example.com/cover.jpg')
            expect(sanitizePdfImageUrl('https://example.com/img@2x.png?a=1&b=a@b')).toBe(
                'https://example.com/img@2x.png?a=1&b=a@b'
            )
            expect(sanitizePdfImageUrl('https://example.com./cover.jpg')).toBe('https://example.com./cover.jpg')
            expect(sanitizePdfImageUrl('https://1.2.3.4/cover.jpg')).toBe('https://1.2.3.4/cover.jpg')
            expect(sanitizePdfImageUrl('https://123.example.com/cover.jpg')).toBe('https://123.example.com/cover.jpg')
            expect(sanitizePdfImageUrl('https://example.123a/cover.jpg')).toBe('https://example.123a/cover.jpg')
            expect(sanitizePdfImageUrl('https://example.0xg/cover.jpg')).toBe('https://example.0xg/cover.jpg')
            expect(sanitizePdfImageUrl('https://example.com:443/cover.jpg')).toBe('https://example.com/cover.jpg')
            expect(sanitizePdfImageUrl('https://example.com:65535/cover.jpg')).toBe(
                'https://example.com:65535/cover.jpg'
            )
            expect(sanitizePdfImageUrl('https://[2001:db8::1]:8080/cover.jpg')).toBe(
                'https://[2001:db8::1]:8080/cover.jpg'
            )
            expect(sanitizePdfImageUrl('https://日本語.jp/cover.jpg')).toBe('https://xn--wgv71a119e.jp/cover.jpg')
            expect(sanitizePdfImageUrl('https://example.com/🗼.jpg')).toBe(
                'https://example.com/%F0%9F%97%BC.jpg'
            )

            const boundary2048 = 'https://example.com/' + 'a'.repeat(2028)
            expect(boundary2048).toHaveLength(2048)
            expect(sanitizePdfImageUrl(boundary2048)).toBe(boundary2048)
        })
    })

    describe('generateTripPDF() cover container DOM safety', () => {
        it.each([
            'https://evil.com/x.jpg" onerror="alert(1)',
            'https://evil.com/x.jpg"><script>window.__pdfXss=1</script><img src="x',
            'javascript:alert(1)',
            'data:image/svg+xml,<svg onload=alert(1)>',
        ])('omits img and blocks DOM/attribute injection for %j', async (payload) => {
            const blobUrl = await generateTripPDF(makeBaseTrip(payload))
            expect(blobUrl).toBe('blob:mock-pdf-url')
            expect(capturedContainers.length).toBeGreaterThanOrEqual(1)

            const cover = capturedContainers[0]
            expect(cover.querySelectorAll('img')).toHaveLength(0)
            expect(cover.querySelectorAll('script')).toHaveLength(0)
            expect(cover.querySelectorAll('svg')).toHaveLength(0)
            expect(cover.querySelectorAll('[onerror],[onload],[onclick]')).toHaveLength(0)
            expect(cover.querySelector('h1')?.textContent?.trim()).toBe('東京 <5> 日遊')
        })

        it('renders benign https cover image with escaped ampersands and intact src attribute', async () => {
            const benignUrl =
                'https://images.unsplash.com/photo-1503899036084-c55cdd92da26?w=1200&q=80&auto=format&fit=crop'
            await generateTripPDF(makeBaseTrip(benignUrl))

            const cover = capturedContainers[0]
            const imgs = cover.querySelectorAll('img')
            expect(imgs).toHaveLength(1)
            expect(imgs[0].getAttribute('src')).toBe(benignUrl)
            expect(imgs[0].getAttribute('crossorigin')).toBe('anonymous')
            expect(cover.innerHTML).toContain('&amp;q=80&amp;auto=format')
        })

        it('renders benign http cover image and cleanly omits empty coverImage', async () => {
            await generateTripPDF(makeBaseTrip('http://example.com/cover.jpg'))
            expect(capturedContainers[0].querySelector('img')?.getAttribute('src')).toBe(
                'http://example.com/cover.jpg'
            )

            capturedContainers.length = 0
            await generateTripPDF(makeBaseTrip(undefined))
            expect(capturedContainers[0].querySelectorAll('img')).toHaveLength(0)
        })

        it('escapes unexpected runtime string dayData.day and blocks prototype lookup on act.category', async () => {
            const trip = makeBaseTrip('https://example.com/cover.jpg')
            trip.days = [
                {
                    day: '1<img src=x onerror=alert(1)>' as unknown as number,
                    date: '2026-10-15',
                    activities: [
                        { time: '09:00', place: '淺草寺', category: 'toString' },
                    ],
                },
            ]
            await generateTripPDF(trip)
            const dayPage = capturedContainers[1]
            expect(dayPage.querySelectorAll('img')).toHaveLength(0)
            expect(dayPage.querySelectorAll('[onerror]')).toHaveLength(0)
            expect(dayPage.querySelector('h2')?.textContent).toContain('Day 1<img src=x onerror=alert(1)>')
            expect(dayPage.textContent).not.toContain('function toString')
            expect(dayPage.textContent).toContain('📍')
        })
    })
})
