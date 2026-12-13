import { describe, it, expect, vi, afterEach } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  isSensitiveOrDynamicApiRequest,
  isNavigationFallbackRequest,
  isDocumentFallbackAllowed,
} from "@/lib/sw-routing"
import {
  AFFILIATE_PLATFORMS,
  buildTpMediaUrl,
  buildLegacyTpUrl,
  buildContextualPlatformUrl,
  formatDate,
  normalizeStayDates,
  normalizeTpTrs,
} from "@/lib/affiliate-config"
import {
  AIRALO_COUNTRY_SLUG_MAP,
  TRIP_VERIFIED_CITY_IDS,
  YESIM_COUNTRY_SLUG_MAP,
  resolveTripComCityId,
} from "@/lib/affiliate-destinations"
import {
  buildTripContext,
  extractDestination,
  extractKnownDestination,
  extractCountryCode,
  extractFlightContext,
  matchChecklistAffiliateIntent,
  isTicketableActivity,
} from "@/lib/affiliate-utils"
import { resolveAirportFromDestination } from "@/lib/airport-mapping"
import { openExternalLink } from "@/lib/utils"

describe("Security Sentinel & Affiliate Safety Net (Round 2 Comprehensive Suite)", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // ============================================================================
  // Mantis Block G Benign Controls
  // ============================================================================
  describe("benign controls", () => {
    it("benign_1: normal document navigation and /api exclusion still work", () => {
      expect(
        isNavigationFallbackRequest({
          request: { mode: "navigate" },
          url: new URL("https://www.tabijiapp.com/?trip=abc"),
        })
      ).toBe(true)
      expect(
        isSensitiveOrDynamicApiRequest({
          url: new URL("https://www.tabijiapp.com/api/trips"),
          sameOrigin: true,
        })
      ).toBe(true)
    })

    it("benign_2: extractDestination preserves known cities & countries", () => {
      expect(extractDestination("東京 5 日遊")).toBe("東京")
      expect(extractDestination("義大利10日夢幻之旅")).toBe("義大利")
      expect(extractDestination("London & UK Trip")?.toLowerCase()).toBe("london")
    })

    it("benign_3: openExternalLink preserves exact default noopener,noreferrer contract", () => {
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
      openExternalLink("https://maps.google.com/?q=Tokyo")
      expect(openSpy).toHaveBeenCalledWith(
        "https://maps.google.com/?q=Tokyo",
        "_blank",
        "noopener,noreferrer"
      )
    })

    it("benign_4: 12Go Asia preserves direct marker link with ASCII slug guard and zero c44/tp.media", () => {
      const twelveGo = AFFILIATE_PLATFORMS.find((p) => p.id === "12go")!
      const url = twelveGo.buildUrl({
        destination: "Thailand",
        transferRoute: { origin: "Bangkok", destination: "Chiang Mai" },
      })
      expect(url).not.toContain("tp.media/r?")
      expect(url).not.toContain("c44.travelpayouts.com")
      expect(url).toContain("12go.asia/en/travel/bangkok/chiang-mai")

      // CJK / parenthesized routes must NOT produce 404 slugs
      const cjkUrl = twelveGo.buildUrl({
        destination: "曼谷",
        transferRoute: { origin: "Narita International Airport (NRT)", destination: "東京" },
      })
      expect(cjkUrl).not.toContain("/en/travel/")
      const parsedCjkUrl = new URL(cjkUrl)
      expect(parsedCjkUrl.protocol).toBe("https:")
      expect(parsedCjkUrl.hostname).toBe("12go.asia")
      // Q2: disabled by default unless NEXT_PUBLIC_TP_12GO_ENABLED === 'true'
      if (process.env.NEXT_PUBLIC_TP_12GO_ENABLED !== "true") {
        expect(twelveGo.enabled).toBe(false)
      }
    })
  })

  // ============================================================================
  // Exploit PoCs & Round 2 Adversarial Invariants
  // ============================================================================
  describe("exploit PoCs & Round 2 safety nets", () => {
    it("exploit_1: SW treats /go and /go/* as NetworkOnly and excludes from navigation & document fallbacks", () => {
      expect(
        isSensitiveOrDynamicApiRequest({
          url: new URL("https://www.tabijiapp.com/go/klook/tokyo"),
          sameOrigin: true,
        })
      ).toBe(true)
      expect(
        isSensitiveOrDynamicApiRequest({
          url: new URL("https://www.tabijiapp.com/go"),
          sameOrigin: true,
        })
      ).toBe(true)
      expect(
        isNavigationFallbackRequest({
          request: { mode: "navigate" },
          url: new URL("https://www.tabijiapp.com/go/klook/tokyo"),
        })
      ).toBe(false)
      expect(
        isDocumentFallbackAllowed(
          { destination: "document", url: "https://www.tabijiapp.com/go/klook" },
          "https://www.tabijiapp.com"
        )
      ).toBe(false)
      expect(
        isDocumentFallbackAllowed(
          { destination: "document", url: "https://www.tabijiapp.com/api/trips" },
          "https://www.tabijiapp.com"
        )
      ).toBe(false)
      expect(
        isDocumentFallbackAllowed(
          { destination: "document", url: "https://www.tabijiapp.com/?_rsc=123" },
          "https://www.tabijiapp.com"
        )
      ).toBe(false)
      expect(
        isDocumentFallbackAllowed(
          { destination: "document", url: "https://evil.example.com/" },
          "https://www.tabijiapp.com"
        )
      ).toBe(false)
      expect(
        isDocumentFallbackAllowed(
          { destination: "document", url: "https://www.tabijiapp.com/?trip=1" },
          "https://www.tabijiapp.com"
        )
      ).toBe(true)
    })

    it("exploit_2: Trip.com bilingual hosts (tw/www), /trains/europe/, 25 verified cityIds, 4 modes, and zero c121", () => {
      const tripcom = AFFILIATE_PLATFORMS.find((p) => p.id === "tripcom")!
      expect(tripcom.enabled).toBe(true)

      // 25 verified cityIds count check (distinct IDs)
      expect(new Set(Object.values(TRIP_VERIFIED_CITY_IDS)).size).toBe(25)

      // Okinawa -> Naha 92573 (never 11059), Busan -> 253 (never 759), Jeju -> 737, Hokkaido not forced to Sapporo
      expect(resolveTripComCityId("沖繩")).toBe(92573)
      expect(resolveTripComCityId("釜山")).toBe(253)
      expect(resolveTripComCityId("濟州")).toBe(737)
      expect(resolveTripComCityId("北海道 函館")).toBeUndefined()

      // Bilingual host switch: zh -> tw.trip.com, en -> www.trip.com
      const zhHotel = tripcom.buildUrl({ destination: "京都", checkinDate: "2026-10-01", lang: "zh" })
      expect(zhHotel).toContain("https://tw.trip.com/hotels/list")
      expect(zhHotel).toContain("city=734")
      expect(zhHotel).toContain("checkout=2026-10-02") // hotel auto +1 night
      expect(zhHotel).not.toContain("c121.travelpayouts.com")

      const enHotel = tripcom.buildUrl({ destination: "Tokyo", checkinDate: "2026-10-01", lang: "en" })
      expect(enHotel).toContain("https://www.trip.com/hotels/list")
      expect(enHotel).toContain("city=228")
      expect(enHotel).toContain("locale=en-US")

      // Europe train -> /trains/europe/ (200); Fukuoka must NOT match UK!
      const euTrain = tripcom.buildUrl({ destination: "義大利 羅馬", serviceType: "train", lang: "zh" })
      expect(euTrain).toContain("https://tw.trip.com/trains/europe/")
      expect(euTrain).not.toContain("/trains/eu/")
      const fukuokaTrain = tripcom.buildUrl({ destination: "Fukuoka", serviceType: "train", lang: "en" })
      expect(fukuokaTrain).toContain("https://www.trip.com/trains/?")
      expect(fukuokaTrain).not.toContain("/trains/europe/")

      // Flight city code mapping (NRT -> tyo, TPE -> tpe) + eSIM things-to-do/list
      const flightUrl = tripcom.buildUrl({
        serviceType: "flight",
        departureAirport: "TPE",
        arrivalAirport: "NRT",
        checkinDate: "2026-11-17",
        checkoutDate: "2026-11-21",
        lang: "zh",
        placement: "empty_flight",
      })
      expect(flightUrl).toContain("tw.trip.com/flights/showfarefirst")
      expect(flightUrl).toContain("dcity=tpe")
      expect(flightUrl).toContain("acity=tyo")

      const esimUrl = tripcom.buildUrl({ serviceType: "esim", countryCode: "JP", lang: "zh" })
      expect(esimUrl).toContain("tw.trip.com/things-to-do/list")
      expect(decodeURIComponent(esimUrl)).toContain("日本+eSIM")
    })

    it("exploit_3: Airalo 25-country -esim slugs, Yesim full names, Kiwi/Kiwitaxi/Radical/Welcome fixes, disabled dead partners", () => {
      expect(Object.keys(AIRALO_COUNTRY_SLUG_MAP).length).toBe(25)
      const airalo = AFFILIATE_PLATFORMS.find((p) => p.id === "airalo")!
      for (const [iso, expectedSlug] of Object.entries(AIRALO_COUNTRY_SLUG_MAP)) {
        const url = airalo.buildUrl({ countryCode: iso, placement: "chk_esim" })
        expect(decodeURIComponent(url)).toContain(`airalo.com/${expectedSlug}`)
      }
      // Unknown country safely falls back to homepage
      expect(decodeURIComponent(airalo.buildUrl({ countryCode: "ZZ" }))).toContain("https://www.airalo.com")

      const yesim = AFFILIATE_PLATFORMS.find((p) => p.id === "yesim")!
      expect(Object.keys(YESIM_COUNTRY_SLUG_MAP).length).toBe(15)
      expect(decodeURIComponent(yesim.buildUrl({ countryCode: "KR" }))).toContain("yesim.app/country/south-korea/")
      expect(decodeURIComponent(yesim.buildUrl({ countryCode: "ZZ" }))).toContain("https://yesim.app/")

      // Kiwi uses from/to/YYYY-MM-DD, Kiwitaxi uses /en/search, Radical uses /luggage-storage/{slug}, Welcome supports ZH
      const kiwi = AFFILIATE_PLATFORMS.find((p) => p.id === "kiwi")!
      const kiwiUrl = decodeURIComponent(kiwi.buildUrl({ departureAirport: "TPE", arrivalAirport: "NRT", checkinDate: "2026-10-01" }))
      expect(kiwiUrl).toContain("from=TPE")
      expect(kiwiUrl).toContain("to=NRT")
      expect(kiwiUrl).toContain("departure=2026-10-01")

      const kiwitaxi = AFFILIATE_PLATFORMS.find((p) => p.id === "kiwitaxi")!
      expect(decodeURIComponent(kiwitaxi.buildUrl({ arrivalAirport: "FCO" }))).toContain("kiwitaxi.com/en/search")

      const radical = AFFILIATE_PLATFORMS.find((p) => p.id === "radical-storage")!
      expect(decodeURIComponent(radical.buildUrl({ destination: "東京" }))).toContain("radicalstorage.com/luggage-storage/tokyo")

      const welcome = AFFILIATE_PLATFORMS.find((p) => p.id === "welcome-pickups")!
      expect(decodeURIComponent(welcome.buildUrl({ destination: "東京" }))).toContain("welcomepickups.com/tokyo/")

      // Dead/unattributed partners disabled and no c104/c84 fallback
      const agoda = AFFILIATE_PLATFORMS.find((p) => p.id === "agoda")!
      const booking = AFFILIATE_PLATFORMS.find((p) => p.id === "booking")!
      const wegotrip = AFFILIATE_PLATFORMS.find((p) => p.id === "wegotrip")!
      const nordvpn = AFFILIATE_PLATFORMS.find((p) => p.id === "nordvpn")!
      expect(agoda.buildUrl({ destination: "東京" })).not.toContain("c104.travelpayouts.com")
      expect(booking.buildUrl({ destination: "東京" })).not.toContain("c84.travelpayouts.com")
      expect(wegotrip.enabled).toBe(false)
      expect(nordvpn.enabled).toBe(false)
    })

    it("exploit_4: extractDestination/extractKnownDestination word boundaries, token noise stripping (preserves 蜜月灣/遊樂園), & 4-layer buildTripContext", () => {
      // ASCII word boundaries protect Tsukiji/Bukchon/Shinjuku/Ikebukuro/Harajuku/Busan across BOTH affiliate-utils AND airport-mapping
      expect(extractDestination("Shinjuku 3 Days")).not.toBe("uk")
      expect(extractDestination("Tsukiji Market Walk")).not.toBe("uk")
      expect(extractDestination("Bukchon Hanok Village")).not.toBe("uk")
      expect(extractDestination("Ikebukuro Shopping")).not.toBe("uk")
      expect(extractDestination("Harajuku & Shibuya")).not.toBe("uk")
      expect(resolveAirportFromDestination("Shinjuku")).not.toBe("LHR")
      expect(resolveAirportFromDestination("Tsukiji")).not.toBe("LHR")
      expect(resolveAirportFromDestination("Bukchon")).not.toBe("LHR")
      expect(resolveAirportFromDestination("Fukuoka 5 Days")).toBe("FUK")
      expect(resolveAirportFromDestination("US")).toBe("LAX")
      expect(buildTripContext({ title: "Shinjuku 3 Days" }, null).arrivalAirport).not.toBe("LHR")
      expect(extractCountryCode("ukraine")).not.toBe("GB")
      expect(extractCountryCode("us")).toBe("US")
      expect(extractCountryCode("Visit us soon")).toBeUndefined()
      expect(extractCountryCode("t")).toBeUndefined()

      // Lowercase English pronoun "us" must NEVER hijack prompts/titles, while uppercase "US" still resolves
      expect(extractKnownDestination("Help us plan a 3-day hiking itinerary")).toBeUndefined()
      expect(extractKnownDestination("Come with us 2026")).toBeUndefined()
      expect(buildTripContext({ title: "Come with us 2026" }, null).countryCode).toBeUndefined()
      expect(extractKnownDestination("US Road Trip")).toBe("US")

      // City-over-country precedence: country + city titles resolve the city & preserve verified Trip.com cityId
      expect(extractKnownDestination("義大利羅馬5日遊")).toBe("羅馬")
      expect(resolveTripComCityId(extractKnownDestination("義大利羅馬5日遊"))).toBe(343)
      expect(extractKnownDestination("Thailand Bangkok 5 Days")).toBe("Bangkok")
      expect(resolveTripComCityId(extractKnownDestination("Thailand Bangkok 5 Days"))).toBe(359)
      expect(extractKnownDestination("South Korea Seoul Trip")).toBe("Seoul")
      expect(resolveTripComCityId(extractKnownDestination("South Korea Seoul Trip"))).toBe(274)
      expect(extractKnownDestination("Switzerland Zurich Trip")).toBe("Zurich")
      expect(resolveTripComCityId(extractKnownDestination("Switzerland Zurich Trip"))).toBe(434)
      expect(extractKnownDestination("北海道札幌5日遊")).toBe("札幌")
      expect(resolveTripComCityId(extractKnownDestination("北海道札幌5日遊"))).toBe(641)
      // Unlisted city in Hokkaido still does NOT force Sapporo (641)
      expect(resolveTripComCityId(extractKnownDestination("北海道 函館"))).toBeUndefined()

      // Token-level noise stripping strips '家族' but preserves '蜜月灣' and '遊樂園'
      expect(extractDestination("家族 河口湖 自由行")).toBe("河口湖")
      expect(extractDestination("家族 蜜月灣 2日遊")).toBe("蜜月灣")
      expect(extractDestination("親子 遊樂園 之旅")).toBe("遊樂園")

      // extractKnownDestination never turns arbitrary questions into city names
      expect(extractKnownDestination("請問怎麼省預算安排自由行？")).toBeUndefined()
      expect(extractKnownDestination("京都紅葉季門票怎麼買")).toBe("京都")

      // extractFlightContext ignores untouched default TPE->NRT placeholder, preserves custom KHH->KIX
      expect(
        extractFlightContext({
          outbound: [{ dep_airport: "TPE", arr_airport: "NRT", airline: "", code: "", dep_time: "", pnr: "", pnrs: [] }],
        })
      ).toEqual({})
      expect(
        extractFlightContext({
          outbound: [{ dep_airport: "KHH", arr_airport: "KIX" }],
        })
      ).toEqual({ departureAirport: "KHH", arrivalAirport: "KIX" })

      // 4-layer buildTripContext: daily_locations, coords, excluded food/hotel categories, travelers never 0
      const ctxFromCoords = buildTripContext(
        { id: "t-coord", title: "秘密小冒險", members: [] },
        {
          days: [
            {
              activities: [
                { place_name: "一蘭拉麵", category: "food", lat: 35.6895, lng: 139.6917 },
                { place_name: "東京晴空塔", category: "sightseeing", lat: 35.71, lng: 139.8107 },
              ],
            },
          ],
        },
        "zh"
      )
      expect(ctxFromCoords.destination).toBe("東京")
      expect(ctxFromCoords.countryCode).toBe("JP")
      expect(ctxFromCoords.travelers).toBeUndefined() // never 0!
      expect(ctxFromCoords.itineraryActivities?.some((a) => a.name === "一蘭拉麵")).toBe(false)
      expect(ctxFromCoords.itineraryActivities?.some((a) => a.name === "東京晴空塔")).toBe(true)

      // Contextual intent matchers
      expect(matchChecklistAffiliateIntent("買日本網卡 / eSIM")).toBe("esim")
      expect(matchChecklistAffiliateIntent("JR Pass 周遊券")).toBe("transit")
      expect(matchChecklistAffiliateIntent("護照")).toBeNull()
      expect(isTicketableActivity({ place: "淺草寺", category: "sightseeing" })).toBe(true)
      expect(isTicketableActivity({ place: "一蘭拉麵", category: "food" })).toBe(false)
      expect(isTicketableActivity({ place: "Day 1", category: "header", time: "00:00" })).toBe(false)
    })

    it("exploit_5: openExternalLink blocks control chars, https:/// and https://\\, uses parsed.href, and enforces strict https whitelist for allowOriginReferrer", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)

      const hostile = [
        "https:javascript:alert(1)",
        "https://",
        "https:///evil.com",
        "https://\\evil.com",
        "https://example.com/\r\nSet-Cookie: a=b",
        "tel:+8131234\x005678",
      ]
      for (const u of hostile) {
        openExternalLink(u, { allowOriginReferrer: true })
        expect(openSpy).not.toHaveBeenCalled()
      }

      // Whitelisted https partner with allowOriginReferrer omits noreferrer (keeps noopener)
      openExternalLink("https://tw.trip.com/hotels/list?city=228", { allowOriginReferrer: true })
      expect(openSpy).toHaveBeenLastCalledWith(
        "https://tw.trip.com/hotels/list?city=228",
        "_blank",
        "noopener"
      )

      // Non-whitelisted host, http, userinfo, or custom port MUST keep noopener,noreferrer
      openExternalLink("https://evil.example.com/phish", { allowOriginReferrer: true })
      expect(openSpy).toHaveBeenLastCalledWith("https://evil.example.com/phish", "_blank", "noopener,noreferrer")
      openExternalLink("http://tw.trip.com/hotels/list", { allowOriginReferrer: true })
      expect(openSpy).toHaveBeenLastCalledWith("http://tw.trip.com/hotels/list", "_blank", "noopener,noreferrer")
      openExternalLink("https://user@tw.trip.com/hotels/list", { allowOriginReferrer: true })
      expect(openSpy).toHaveBeenLastCalledWith("https://user@tw.trip.com/hotels/list", "_blank", "noopener,noreferrer")
      openExternalLink("https://tw.trip.com:8443/hotels/list", { allowOriginReferrer: true })
      expect(openSpy).toHaveBeenLastCalledWith("https://tw.trip.com:8443/hotels/list", "_blank", "noopener,noreferrer")

      warnSpy.mockRestore()
    })

    it("exploit_6: tp.media dot-syntax marker.{sub_id}, trs digit guard, Aviasales single-flight new URL(), timezone-safe dates, and zero 602410", () => {
      // Dot-syntax marker.{sub_id} + &sub_id= + trs regex + banned 602410 fail-open
      expect(buildTpMediaUrl("602410", 4110, "https://www.klook.com/")).toBe("https://www.klook.com/")
      expect(buildTpMediaUrl("", 4110, "https://www.klook.com/")).toBe("https://www.klook.com/")
      expect(buildLegacyTpUrl("", "c111", 3791, "https://www.kiwi.com/")).toBe("https://www.kiwi.com/")
      expect(normalizeTpTrs("abc123")).toBe("")
      expect(normalizeTpTrs("456789")).toBe("456789")

      const tracked = buildTpMediaUrl("724189", 4110, "https://www.klook.com/", {
        subId: "card_ticket",
        trs: "invalid",
      })
      expect(tracked).toContain("marker=724189.card_ticket")
      expect(tracked).toContain("&sub_id=card_ticket")
      expect(tracked).not.toContain("trs=")

      // Aviasales single-flight link must NEVER produce double '?', escape /search/ via %2e%2e, or leak banned marker=602410
      const aviasales = AFFILIATE_PLATFORMS.find((p) => p.id === "aviasales")!
      const singleFlightUrl = aviasales.buildUrl({
        flightLink: "/search/TPE1711NRT1?t=BR123",
        placement: "price_pill",
      })
      const decodedTarget = decodeURIComponent(
        new URL(singleFlightUrl).searchParams.get("u") || singleFlightUrl
      )
      expect(decodedTarget.split("?").length - 1).toBe(1)
      expect(decodedTarget).toContain("t=BR123")
      expect(decodedTarget).toContain("locale=en")
      expect(decodedTarget).toContain("currency=TWD")

      const traversalUrl = aviasales.buildUrl({ flightLink: "/search/%2e%2e/evil" })
      expect(decodeURIComponent(traversalUrl)).not.toContain("/evil")
      const prevMarker = process.env.NEXT_PUBLIC_TP_MARKER
      delete process.env.NEXT_PUBLIC_TP_MARKER
      try {
        const strippedMarkerUrl = aviasales.buildUrl({ flightLink: "/search/TPE1711NRT1?marker=602410&t=BR1" })
        expect(strippedMarkerUrl).not.toContain("602410")
      } finally {
        if (prevMarker !== undefined) process.env.NEXT_PUBLIC_TP_MARKER = prevMarker
      }

      // Kiwi must never emit impossible same-city route (TPE -> TPE)
      const kiwi = AFFILIATE_PLATFORMS.find((p) => p.id === "kiwi")!
      const sameCityKiwi = decodeURIComponent(kiwi.buildUrl({ departureAirport: "TPE", arrivalAirport: "TPE" }))
      expect(sameCityKiwi).not.toContain("from=TPE&to=TPE")

      // Timezone-safe calendar parsing & stay date normalization
      expect(formatDate("2026/3/5")).toBe("2026-03-05")
      expect(formatDate("2026-02-31")).toBe("")
      expect(normalizeStayDates("2026-10-01", "2026-10-01", "hotel")).toEqual({
        checkin: "2026-10-01",
        checkout: "2026-10-02",
      })
      expect(normalizeStayDates("2026-10-01", "2026-10-01", "flight")).toEqual({
        checkin: "2026-10-01",
        checkout: "",
      })
      expect(normalizeStayDates("2026-05-01", "2026-05-04", "hotel", "2026-12-08")).toEqual({
        checkin: "2026-12-09",
        checkout: "2026-12-12",
      })

      // buildContextualPlatformUrl returns null for disabled platform
      expect(buildContextualPlatformUrl("wegotrip", { destination: "東京" }, "card_ticket")).toBeNull()

      // DeepResearchCard has zero hardcoded 602410 & layout.tsx removed Drive script
      const cardSrc = fs.readFileSync(
        path.resolve(__dirname, "../components/chat/DeepResearchCard.tsx"),
        "utf-8"
      )
      expect(cardSrc).not.toContain("602410")
      const layoutSrc = fs.readFileSync(
        path.resolve(__dirname, "../app/layout.tsx"),
        "utf-8"
      )
      expect(layoutSrc).not.toContain("NEXT_PUBLIC_TP_DRIVE_URL")
    })
  })
})
