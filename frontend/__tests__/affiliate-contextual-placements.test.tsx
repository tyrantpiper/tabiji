import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, act } from "@testing-library/react"
import EditableDailyChecklist from "@/components/itinerary/EditableDailyChecklist"
import { TimelineCard } from "@/components/timeline-card"
import { BookingTab } from "@/components/views/info/BookingTab"
import { SmartRecommendation } from "@/components/views/info/SmartRecommendation"
import DeepResearchCard from "@/components/chat/DeepResearchCard"
import PublicTripView from "@/app/share/[shareCode]/PublicTripView"
import { LanguageProvider } from "@/lib/LanguageContext"
import type { Activity, Trip } from "@/lib/itinerary-types"

function renderWithLang(ui: React.ReactElement) {
  return render(<LanguageProvider>{ui}</LanguageProvider>)
}

describe("Contextual Affiliate Placements & Disappear-on-Completion", () => {
  const prevMarker = process.env.NEXT_PUBLIC_TP_MARKER
  const prevAlliance = process.env.NEXT_PUBLIC_TRIP_ALLIANCEID
  const prevSid = process.env.NEXT_PUBLIC_TRIP_SID

  beforeEach(() => {
    process.env.NEXT_PUBLIC_TP_MARKER = "724189"
    process.env.NEXT_PUBLIC_TRIP_ALLIANCEID = "8222075"
    process.env.NEXT_PUBLIC_TRIP_SID = "311160081"
  })

  afterEach(() => {
    if (prevMarker === undefined) delete process.env.NEXT_PUBLIC_TP_MARKER
    else process.env.NEXT_PUBLIC_TP_MARKER = prevMarker
    if (prevAlliance === undefined) delete process.env.NEXT_PUBLIC_TRIP_ALLIANCEID
    else process.env.NEXT_PUBLIC_TRIP_ALLIANCEID = prevAlliance
    if (prevSid === undefined) delete process.env.NEXT_PUBLIC_TRIP_SID
    else process.env.NEXT_PUBLIC_TRIP_SID = prevSid
    vi.restoreAllMocks()
  })

  it("EditableDailyChecklist renders chk_esim & chk_transit when unchecked and disappears immediately when checked", () => {
    const onUpdate = vi.fn().mockResolvedValue(true)
    const { unmount } = renderWithLang(
      <EditableDailyChecklist
        tripId="trip-tokyo-1"
        day={1}
        items={[
          { id: "i1", text: "日本網卡 / eSIM", checked: false },
          { id: "i2", text: "買 JR Pass 周遊券", checked: false },
          { id: "i3", text: "護照", checked: false },
        ]}
        onUpdate={onUpdate}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    expect(document.querySelector('[data-affiliate-row="chk_esim"]')).toBeTruthy()
    expect(document.querySelector('[data-affiliate-row="chk_transit"]')).toBeTruthy()

    // Check off eSIM item -> chk_esim disappears immediately on optimistic toggle
    const esimBtn = screen.getByText("日本網卡 / eSIM").closest("button")!
    fireEvent.click(esimBtn)
    expect(document.querySelector('[data-affiliate-row="chk_esim"]')).toBeNull()
    expect(document.querySelector('[data-affiliate-row="chk_transit"]')).toBeTruthy()

    // Check off JR Pass item -> chk_transit disappears immediately too
    const transitBtn = screen.getByText("買 JR Pass 周遊券").closest("button")!
    fireEvent.click(transitBtn)
    expect(document.querySelector('[data-affiliate-row="chk_transit"]')).toBeNull()
    unmount()

    // Initial checked items render zero contextual rows
    renderWithLang(
      <EditableDailyChecklist
        tripId="trip-tokyo-1"
        day={1}
        items={[
          { id: "i1", text: "日本網卡 / eSIM", checked: true },
          { id: "i2", text: "買 JR Pass 周遊券", checked: true },
        ]}
        onUpdate={onUpdate}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )
    expect(document.querySelector('[data-affiliate-row="chk_esim"]')).toBeNull()
    expect(document.querySelector('[data-affiliate-row="chk_transit"]')).toBeNull()
  })

  it("BookingTab renders FTC booking_disclosure and never shows blank category tabs", () => {
    renderWithLang(
      <BookingTab
        tripContext={{
          tripId: "trip-rome-1",
          destination: "羅馬",
          countryCode: "IT",
          checkinDate: "2026-10-01",
          checkoutDate: "2026-10-05",
          lang: "zh",
        }}
        lang="zh"
      />
    )
    expect(screen.getByTestId("booking-disclosure")).toBeTruthy()
    expect(screen.getByText("Trip.com")).toBeTruthy()
  })

  it("DeepResearchCard renders contextual research_cta without TripProvider and never turns question text into a city", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    renderWithLang(
      <DeepResearchCard
        data={{
          id: "dr-1",
          status: "completed",
          prompt: "京都賞楓 5 天怎麼規劃交通與門票？",
          outputText: "建議先預訂清水寺周邊與嵐山小火車。",
        }}
      />
    )
    const tripBtn = document.querySelector('[data-affiliate-placement="research_cta"][data-affiliate-id="tripcom_flight"]') as HTMLButtonElement | null
    expect(tripBtn).toBeTruthy()
    fireEvent.click(tripBtn!)
    expect(openSpy).toHaveBeenCalled()
    const calledUrl = String(openSpy.mock.calls[0][0])
    expect(calledUrl).not.toContain("602410")
    expect(calledUrl).toContain("trip.com")
  })

  it("DeepResearchCard never mistakes English pronoun 'us' for United States and SmartRecommendation guards same-city TPE->TPE", () => {
    const { unmount } = renderWithLang(
      <DeepResearchCard
        data={{
          id: "dr-us-pronoun",
          status: "completed",
          prompt: "Help us plan a 3-day hiking itinerary",
          outputText: "Bring sturdy boots and water.",
        }}
      />
    )
    const klookBtn = document.querySelector('[data-affiliate-placement="research_cta"][data-affiliate-id="klook"]') as HTMLButtonElement | null
    expect(klookBtn).toBeTruthy()
    expect(klookBtn!.textContent).not.toMatch(/\bus\b/i)
    unmount()

    renderWithLang(
      <SmartRecommendation
        tripContext={{ departureAirport: "TPE", arrivalAirport: "TPE", lang: "zh" }}
        lang="zh"
      />
    )
    expect(screen.queryByText(/TPE → TPE/)).toBeNull()
  })

  it("PublicTripView renders share_footer contextual card with disclosure notice", () => {
    const mockTrip = {
      id: "share-tokyo-1",
      title: "東京 5 日自由行",
      start_date: "2026-11-17",
      end_date: "2026-11-21",
      days: [
        {
          day: 1,
          activities: [
            { id: "a1", time: "10:00", place: "淺草寺", category: "sightseeing" },
          ],
        },
      ],
    } as unknown as Trip

    render(<PublicTripView trip={mockTrip} />)
    expect(document.querySelector('[data-affiliate-row="share_footer"]')).toBeTruthy()
    expect(screen.getByTestId("affiliate-disclosure-share_footer")).toBeTruthy()
  })

  it("EditableDailyChecklist quick-add presets default to private, stay visible after adding, and support atomic batch Add All with deduplication and rollback", async () => {
    const onUpdate = vi.fn().mockResolvedValue(true)
    const { unmount } = renderWithLang(
      <EditableDailyChecklist
        tripId="trip-tokyo-2"
        day={1}
        items={[]}
        onUpdate={onUpdate}
        userId="user-traveler-1"
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    // 1. Single quick-add chip defaults to private (is_private: true, owner-bound) & shows chk_esim pill
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /\+ 網卡 \/ eSIM/ }))
    })
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenLastCalledWith([
      expect.objectContaining({
        text: "網卡 / eSIM",
        checked: false,
        is_private: true,
        private_owner_id: "user-traveler-1",
      }),
    ])
    expect(document.querySelector('[data-affiliate-row="chk_esim"]')).toBeTruthy()

    // 2. Compact quick-add bar MUST remain visible for the 3 remaining unadded presets
    expect(screen.getByTestId("checklist-quick-add-bar")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /\+ 網卡 \/ eSIM/ })).toBeNull()
    expect(screen.getByRole("button", { name: /\+ 護照/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /\+ 行動電源/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /\+ 萬用轉接頭/ })).toBeTruthy()

    // 3. Batch "一鍵加入全部" adds all 3 remaining presets in ONE atomic onUpdate call, all private, zero duplicates
    const addAllBtn = screen.getByTestId("checklist-add-all-presets")
    expect(addAllBtn.textContent).toContain("一鍵加入全部")
    expect(addAllBtn.textContent).toContain("(3)")
    await act(async () => {
      fireEvent.click(addAllBtn)
    })
    expect(onUpdate).toHaveBeenCalledTimes(2)
    const batchArg = onUpdate.mock.calls[1][0] as Array<{ text: string; is_private?: boolean; private_owner_id?: string }>
    expect(batchArg).toHaveLength(4)
    expect(batchArg.map((i) => i.text)).toEqual(["網卡 / eSIM", "護照", "行動電源", "萬用轉接頭"])
    for (const item of batchArg) {
      expect(item.is_private).toBe(true)
      expect(item.private_owner_id).toBe("user-traveler-1")
    }
    // All 4 presets added -> compact quick-add bar disappears cleanly
    expect(screen.queryByTestId("checklist-quick-add-bar")).toBeNull()
    unmount()

    // 4. Bilingual dedup + failure rollback + double-tap lock + readOnly guard
    let resolveBatch!: (ok: boolean) => void
    const pendingBatchUpdate = vi.fn().mockImplementation(
      () => new Promise<boolean>((resolve) => { resolveBatch = resolve })
    )
    const { unmount: unmount2 } = renderWithLang(
      <EditableDailyChecklist
        tripId="trip-tokyo-3"
        day={1}
        items={[{ id: "en-1", text: "Passport", checked: false }]}
        onUpdate={pendingBatchUpdate}
        userId="user-traveler-2"
      />
    )
    // "Passport" (English) prevents duplicate "+ 護照" in Chinese mode
    expect(screen.queryByRole("button", { name: /\+ 護照/ })).toBeNull()
    const batchBtn2 = screen.getByTestId("checklist-add-all-presets")
    expect(batchBtn2.textContent).toContain("(3)")
    // Single-frame double-tap calls onUpdate only ONCE
    fireEvent.click(batchBtn2)
    fireEvent.click(batchBtn2)
    expect(pendingBatchUpdate).toHaveBeenCalledTimes(1)
    // Return false -> rolls back optimistic batch addition and restores quick-add bar
    await act(async () => {
      resolveBatch(false)
    })
    expect(screen.getByTestId("checklist-quick-add-bar")).toBeTruthy()
    expect(screen.queryByText("行動電源")).toBeNull()
    unmount2()

    // 5. readOnly hides quick-add bar completely
    renderWithLang(
      <EditableDailyChecklist
        tripId="trip-tokyo-ro"
        day={1}
        items={[{ id: "ro-1", text: "自訂項目", checked: false }]}
        onUpdate={vi.fn().mockResolvedValue(true)}
        readOnly
      />
    )
    expect(screen.queryByTestId("checklist-quick-add-bar")).toBeNull()
  })

  it("TimelineCard DetailDialog renders full card_ticket when unbooked, ultra-compact Compare/Add-on toggle when reservation_code is set, and never renders for food or editing", () => {
    const baseActivity = {
      id: "act-skytree",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 2100,
      reservation_code: "",
    } as unknown as Activity

    const { unmount } = renderWithLang(
      <TimelineCard
        activity={baseActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    // Open detail dialog via local memo button -> full card_ticket pill row shown immediately
    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    unmount()

    // With reservation_code filled -> hides full row by default, retains ultra-compact "比價／加購" toggle
    const bookedActivity = { ...baseActivity, reservation_code: "KLK-998877" } as unknown as Activity
    const { unmount: unmount2 } = renderWithLang(
      <TimelineCard
        activity={bookedActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeNull()
    const compareToggle = screen.getByTestId("card-ticket-compare-toggle")
    expect(compareToggle).toBeTruthy()
    expect(compareToggle.textContent).toContain("比價／加購")
    expect(compareToggle.getAttribute("aria-expanded")).toBe("false")

    // Clicking "比價／加購" expands inline Klook / KKday / Trip.com with placement="card_ticket"
    fireEvent.click(compareToggle)
    expect(compareToggle.getAttribute("aria-expanded")).toBe("true")
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()
    expect(document.querySelector('[data-affiliate-placement="card_ticket"][data-affiliate-id="klook"]')).toBeTruthy()
    expect(document.querySelector('[data-affiliate-placement="card_ticket"][data-affiliate-id="kkday"]')).toBeTruthy()
    expect(document.querySelector('[data-affiliate-placement="card_ticket"][data-affiliate-id="tripcom_activity"]')).toBeTruthy()

    // Clicking toggle again collapses cleanly
    fireEvent.click(compareToggle)
    expect(compareToggle.getAttribute("aria-expanded")).toBe("false")
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeNull()

    // Entering edit mode hides the compact toggle
    const editButtons = screen.getAllByRole("button", { name: /編輯|Edit/i })
    fireEvent.click(editButtons[0])
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    unmount2()

    // Food category (even with reservation_code) -> never renders ticket CTA or compare toggle!
    const foodActivity = { ...baseActivity, place: "一蘭拉麵", category: "food", reservation_code: "RAMEN-1" } as unknown as Activity
    renderWithLang(
      <TimelineCard
        activity={foodActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeNull()
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
  })

  it("TimelineCard clearing reservation_code persists empty string (not undefined) so user can return to full card_ticket row", async () => {
    const onUpdateActivity = vi.fn().mockResolvedValue(true)
    const bookedActivity = {
      id: "act-skytree-clear",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 2100,
      reservation_code: "KLK-998877",
    } as unknown as Activity

    const { rerender, unmount } = renderWithLang(
      <TimelineCard
        activity={bookedActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={onUpdateActivity}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    expect(screen.getByTestId("card-ticket-compare-toggle")).toBeTruthy()
    const editButtons = screen.getAllByRole("button", { name: /編輯|Edit/i })
    fireEvent.click(editButtons[0])
    const codeInput = screen.getByDisplayValue("KLK-998877")
    fireEvent.change(codeInput, { target: { value: "   " } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /儲存變更|Save Changes/i }))
    })
    expect(onUpdateActivity).toHaveBeenCalledTimes(1)
    expect(onUpdateActivity).toHaveBeenCalledWith(
      "act-skytree-clear",
      expect.objectContaining({
        reservation_code: "",
      })
    )

    rerender(
      <LanguageProvider>
        <TimelineCard
          activity={{ ...bookedActivity, reservation_code: "" }}
          index={1}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onUpdateActivity={onUpdateActivity}
          tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
        />
      </LanguageProvider>
    )
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    unmount()
  })

  it("TimelineCard preserves expanded Compare/Add-on panel across SWR revalidation, links aria-controls, and hides when offline", () => {
    const bookedActivity = {
      id: "act-skytree-swr",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 2100,
      reservation_code: "KLK-998877",
      sub_items: [{ name: "Official", desc: "Guide", link: "https://example.com" }],
    } as unknown as Activity

    const { rerender, unmount } = renderWithLang(
      <TimelineCard
        activity={bookedActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    const compareToggle = screen.getByTestId("card-ticket-compare-toggle")
    fireEvent.click(compareToggle)
    expect(compareToggle.getAttribute("aria-expanded")).toBe("true")
    const controlsId = compareToggle.getAttribute("aria-controls")
    expect(controlsId).toBeTruthy()
    expect(document.getElementById(controlsId!)).toBeTruthy()
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()

    // SWR background revalidation passes fresh activity object with new sub_items array reference -> MUST NOT collapse!
    rerender(
      <LanguageProvider>
        <TimelineCard
          activity={{
            ...bookedActivity,
            sub_items: [{ name: "Official", desc: "Guide", link: "https://example.com" }],
          }}
          index={1}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onUpdateActivity={vi.fn().mockResolvedValue(true)}
          tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
        />
      </LanguageProvider>
    )
    expect(screen.getByTestId("card-ticket-compare-toggle").getAttribute("aria-expanded")).toBe("true")
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()

    // Offline hides compare toggle & expanded row cleanly; online restores toggle
    const onLineSpy = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false)
    act(() => {
      window.dispatchEvent(new Event("offline"))
    })
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeNull()

    onLineSpy.mockReturnValue(true)
    act(() => {
      window.dispatchEvent(new Event("online"))
    })
    expect(screen.getByTestId("card-ticket-compare-toggle")).toBeTruthy()
    unmount()
  })

  it("EditableDailyChecklist deduplicates slash spacing & fullwidth slash variants", () => {
    const { unmount: unmountSlash } = renderWithLang(
      <EditableDailyChecklist
        tripId="trip-slash-1"
        day={1}
        items={[{ id: "s1", text: "網卡/eSIM", checked: false }]}
        onUpdate={vi.fn().mockResolvedValue(true)}
        userId="user-1"
      />
    )
    expect(screen.queryByRole("button", { name: /\+ 網卡 \/ eSIM/ })).toBeNull()
    expect(screen.getByTestId("checklist-add-all-presets").textContent).toContain("(3)")
    unmountSlash()

    renderWithLang(
      <EditableDailyChecklist
        tripId="trip-slash-2"
        day={1}
        items={[{ id: "s2", text: "網卡／eSIM", checked: false }]}
        onUpdate={vi.fn().mockResolvedValue(true)}
        userId="user-1"
      />
    )
    expect(screen.queryByRole("button", { name: /\+ 網卡 \/ eSIM/ })).toBeNull()
    expect(screen.getByTestId("checklist-add-all-presets").textContent).toContain("(3)")
  })

  it("EditableDailyChecklist rolls back dirty pending debounced toggle to committed baseline when batch Add All fails", async () => {
    vi.useFakeTimers()
    try {
      const failingBatchUpdate = vi.fn().mockResolvedValue(false)
      renderWithLang(
        <EditableDailyChecklist
          tripId="trip-dirty-rb"
          day={1}
          items={[{ id: "c1", text: "護照", checked: false }]}
          onUpdate={failingBatchUpdate}
          userId="user-1"
        />
      )
      fireEvent.click(screen.getByText("護照"))
      expect(screen.getByText("1/1 (100%)")).toBeTruthy()
      await act(async () => {
        vi.advanceTimersByTime(150)
      })
      await act(async () => {
        fireEvent.click(screen.getByTestId("checklist-add-all-presets"))
      })
      expect(failingBatchUpdate).toHaveBeenCalledTimes(1)
      // Must roll back to committed baseline 0/1 (0%), NOT dirty 1/1 (100%)!
      expect(screen.getByText("0/1 (0%)")).toBeTruthy()
      await act(async () => {
        vi.advanceTimersByTime(600)
      })
      expect(failingBatchUpdate).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("EditableDailyChecklist preserves committed quick-add items after cancelling inline Add form and localizes English UI", async () => {
    const staticEmptyItems: Array<{ id: string; text: string; checked: boolean }> = []
    const { unmount: unmountCancel } = renderWithLang(
      <EditableDailyChecklist
        tripId="trip-cancel-keep"
        day={1}
        items={staticEmptyItems}
        onUpdate={vi.fn().mockResolvedValue(true)}
        userId="user-1"
      />
    )
    fireEvent.click(screen.getByRole("button", { name: /新增第一筆項目/ }))
    const customInput = screen.getByPlaceholderText(/輸入待辦事項/) as HTMLInputElement
    fireEvent.change(customInput, { target: { value: "防曬乳" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /\+ 護照/ }))
    })
    expect(customInput.value).toBe("防曬乳")
    expect(screen.getByText("護照")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^取消$/ }))
    // Committed quick-added item MUST survive closing the inline Add form!
    expect(screen.getByText("護照")).toBeTruthy()
    expect(screen.getByTestId("checklist-quick-add-bar")).toBeTruthy()
    unmountCancel()

    localStorage.setItem("app_language", "en")
    try {
      const { unmount: unmountEn } = renderWithLang(
        <div>
          <EditableDailyChecklist
            tripId="trip-en-1"
            day={1}
            items={[{ id: "e1", text: "Passport", checked: false }]}
            onUpdate={vi.fn().mockResolvedValue(true)}
            userId="user-en"
          />
          <TimelineCard
            activity={{
              id: "act-en-1",
              time: "10:00",
              place: "Tokyo Skytree",
              desc: "Observatory",
              category: "sightseeing",
              reservation_code: "EN-7788",
            } as unknown as Activity}
            index={0}
            onEdit={vi.fn()}
            onDelete={vi.fn()}
            onUpdateActivity={vi.fn().mockResolvedValue(true)}
            tripContext={{ destination: "Tokyo", countryCode: "JP", lang: "en" }}
          />
        </div>
      )
      expect(screen.getByText("Quick-add personal essentials")).toBeTruthy()
      expect(screen.getByTestId("checklist-add-all-presets").textContent).toContain("Add All (3)")
      fireEvent.click(screen.getByRole("button", { name: /Memo|Notes/i }))
      expect(screen.getByTestId("card-ticket-compare-toggle").textContent).toContain("Compare / Add-on")
      unmountEn()
    } finally {
      localStorage.removeItem("app_language")
    }
  })

  it("TimelineCard DetailDialog avoids dangling aria-controls when collapsed and resets compare panel when reservation_code transitions externally", () => {
    const bookedActivity = {
      id: "act-skytree-aria",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 2100,
      reservation_code: "KLK-998877",
    } as unknown as Activity

    const { rerender, unmount } = renderWithLang(
      <TimelineCard
        activity={bookedActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    const compareToggle = screen.getByTestId("card-ticket-compare-toggle")
    expect(compareToggle.getAttribute("aria-expanded")).toBe("false")
    expect(compareToggle.getAttribute("aria-controls")).toBeNull()

    fireEvent.click(compareToggle)
    expect(compareToggle.getAttribute("aria-expanded")).toBe("true")
    const controlsId = compareToggle.getAttribute("aria-controls")
    expect(controlsId).toBeTruthy()
    expect(document.getElementById(controlsId!)).toBeTruthy()

    // External reservation_code removal -> full card_ticket row; re-adding starts collapsed cleanly
    rerender(
      <LanguageProvider>
        <TimelineCard
          activity={{ ...bookedActivity, reservation_code: "" }}
          index={1}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onUpdateActivity={vi.fn().mockResolvedValue(true)}
          tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
        />
      </LanguageProvider>
    )
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()

    rerender(
      <LanguageProvider>
        <TimelineCard
          activity={{ ...bookedActivity, reservation_code: "KLK-NEW" }}
          index={1}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onUpdateActivity={vi.fn().mockResolvedValue(true)}
          tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
        />
      </LanguageProvider>
    )
    expect(screen.getByTestId("card-ticket-compare-toggle").getAttribute("aria-expanded")).toBe("false")
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeNull()
    unmount()
  })

  it("TimelineCard DetailDialog resets abandoned edit mode when closed and reopened", () => {
    const bookedActivity = {
      id: "act-skytree-abandon",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 2100,
      reservation_code: "KLK-998877",
    } as unknown as Activity

    const { unmount } = renderWithLang(
      <TimelineCard
        activity={bookedActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    fireEvent.click(screen.getAllByRole("button", { name: /編輯|Edit/i })[0])
    const codeInput = screen.getByDisplayValue("KLK-998877")
    fireEvent.change(codeInput, { target: { value: "UNSAVED-DRAFT" } })

    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }))
    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))

    expect(screen.queryByDisplayValue("UNSAVED-DRAFT")).toBeNull()
    expect(screen.getByTestId("card-ticket-compare-toggle")).toBeTruthy()
    expect(screen.getByText("KLK-998877")).toBeTruthy()
    unmount()
  })

  it("TimelineCard DetailDialog does not snap back to stale reservation_code right after Save before parent rerenders", async () => {
    const onUpdateActivity = vi.fn().mockResolvedValue(true)
    const bookedActivity = {
      id: "act-skytree-snapback",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 2100,
      reservation_code: "KLK-998877",
    } as unknown as Activity

    const { unmount } = renderWithLang(
      <TimelineCard
        activity={bookedActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={onUpdateActivity}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    fireEvent.click(screen.getAllByRole("button", { name: /編輯|Edit/i })[0])
    fireEvent.change(screen.getByDisplayValue("KLK-998877"), { target: { value: "" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /儲存變更|Save Changes/i }))
    })
    expect(onUpdateActivity).toHaveBeenCalledWith(
      "act-skytree-snapback",
      expect.objectContaining({ reservation_code: "" })
    )
    // Even before parent rerenders with updated activity prop, UI must reflect saved empty code immediately!
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    unmount()
  })

  it("TimelineCard DetailDialog treats whitespace-only reservation_code consistently as empty", () => {
    const whitespaceActivity = {
      id: "act-skytree-ws",
      time: "10:00",
      place: "東京晴空塔",
      desc: "登展望台",
      category: "sightseeing",
      cost: 0,
      reservation_code: "   ",
    } as unknown as Activity

    const { unmount } = renderWithLang(
      <TimelineCard
        activity={whitespaceActivity}
        index={1}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdateActivity={vi.fn().mockResolvedValue(true)}
        tripContext={{ destination: "東京", countryCode: "JP", lang: "zh" }}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: /備忘|筆記|Memo|Notes/i }))
    expect(screen.queryByTitle(/複製預約代碼|Copy code/i)).toBeNull()
    expect(document.querySelector('[data-affiliate-row="card_ticket"]')).toBeTruthy()
    expect(screen.queryByTestId("card-ticket-compare-toggle")).toBeNull()
    unmount()
  })

  it("EditableDailyChecklist preserves committed quick-add items on Cancel Add even after an earlier prop update arrived during in-flight mutation, and trims whitespace userId", async () => {
    let resolveFirst!: (ok: boolean) => void
    const onUpdate = vi
      .fn()
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolveFirst = resolve }))
      .mockResolvedValue(true)

    const initialEmpty: Array<{ id: string; text: string; checked: boolean }> = []
    const { rerender, unmount } = renderWithLang(
      <EditableDailyChecklist
        tripId="trip-inflight-prop"
        day={1}
        items={initialEmpty}
        onUpdate={onUpdate}
        userId="   "
      />
    )

    // 1. Click + 護照 while onUpdate is in flight; parent delivers a new items prop ref mid-flight
    fireEvent.click(screen.getByRole("button", { name: /\+ 護照/ }))
    const midFlightItems = [
      { id: "srv-1", text: "護照", checked: false, is_private: true, private_owner_id: undefined },
    ]
    rerender(
      <LanguageProvider>
        <EditableDailyChecklist
          tripId="trip-inflight-prop"
          day={1}
          items={midFlightItems}
          onUpdate={onUpdate}
          userId="   "
        />
      </LanguageProvider>
    )
    await act(async () => {
      resolveFirst(true)
    })

    // 2. Open inline Add form, quick-add + 網卡 / eSIM (commits locally while parent prop is still midFlightItems), then Cancel inline Add
    fireEvent.click(screen.getByRole("button", { name: /^新增$/ }))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /\+ 網卡 \/ eSIM/ }))
    })
    expect(screen.getByText("網卡 / eSIM")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^取消$/ }))

    // Committed 網卡 / eSIM MUST NOT be wiped out by stale midFlightItems prop!
    expect(screen.getByText("護照")).toBeTruthy()
    expect(screen.getByText("網卡 / eSIM")).toBeTruthy()
    // Whitespace userId must NOT be written as "   "
    expect(onUpdate.mock.calls[0][0][0].private_owner_id).toBeUndefined()
    unmount()
  })
})
