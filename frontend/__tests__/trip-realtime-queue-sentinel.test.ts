import React from "react"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, act } from "@testing-library/react"
import {
    broadcastTripEvent,
    useTripRealtime,
    __resetRealtimeCoordinatorForTesting,
    __getRealtimeCoordinatorStatsForTesting,
} from "@/lib/hooks/useTripRealtime"

interface MockChannel {
    name: string
    send: ReturnType<typeof vi.fn>
    on: ReturnType<typeof vi.fn>
    subscribe: ReturnType<typeof vi.fn>
    triggerSubscribe: (status: string, callbackIndex?: number) => void
    triggerBroadcast: (msg: { payload: Record<string, unknown> }) => void
}

const {
    mockSwrMutate,
    mockRemoveChannel,
    createdChannels,
    mockSupabaseChannel,
    autoSubscribeRef,
    reuseChannelByNameRef,
    channelsByName,
} = vi.hoisted(() => {
    const mockSwrMutate = vi.fn()
    const mockRemoveChannel = vi.fn()
    const createdChannels: MockChannel[] = []
    const autoSubscribeRef = { current: true }
    const reuseChannelByNameRef = { current: false }
    const channelsByName = new Map<string, MockChannel>()

    const mockSupabaseChannel = vi.fn((name: string) => {
        if (reuseChannelByNameRef.current) {
            const existing = channelsByName.get(name)
            if (existing) {
                return existing
            }
        }
        const subCbs: Array<(status: string) => void> = []
        const broadcastCbs: Array<(msg: { payload: Record<string, unknown> }) => void> = []
        const ch: MockChannel = {
            name,
            on: vi.fn((_type: string, _filter: unknown, cb?: (msg: { payload: Record<string, unknown> }) => void) => {
                if (cb) broadcastCbs.push(cb)
                return ch
            }),
            subscribe: vi.fn((cb?: (status: string) => void) => {
                if (cb) subCbs.push(cb)
                if (autoSubscribeRef.current) {
                    cb?.("SUBSCRIBED")
                }
                return ch
            }),
            send: vi.fn(async () => "ok"),
            triggerSubscribe: (status: string, callbackIndex?: number) => {
                const idx = callbackIndex ?? subCbs.length - 1
                subCbs[idx]?.(status)
            },
            triggerBroadcast: (msg: { payload: Record<string, unknown> }) => {
                for (const cb of [...broadcastCbs]) {
                    cb(msg)
                }
            },
        }
        createdChannels.push(ch)
        if (reuseChannelByNameRef.current) {
            channelsByName.set(name, ch)
        }
        return ch
    })

    return {
        mockSwrMutate,
        mockRemoveChannel,
        createdChannels,
        mockSupabaseChannel,
        autoSubscribeRef,
        reuseChannelByNameRef,
        channelsByName,
    }
})

vi.mock("swr", () => ({
    useSWRConfig: () => ({ mutate: mockSwrMutate }),
}))

vi.mock("@/lib/supabase", () => ({
    getSupabaseClient: () => ({
        channel: mockSupabaseChannel,
        removeChannel: mockRemoveChannel,
    }),
}))

vi.mock("sonner", () => ({
    toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

function RealtimeHarness({ tripId }: { tripId: string }) {
    useTripRealtime(tripId, "user-test")
    return React.createElement("div", null, tripId)
}

describe("Wave 4.1 Sentinel: RealtimeChannelCoordinator Bounded TTL Queue & Zero fallbackChannel Leak", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date("2026-12-27T00:00:00Z"))
        __resetRealtimeCoordinatorForTesting()
        mockSwrMutate.mockClear()
        mockSupabaseChannel.mockClear()
        mockRemoveChannel.mockClear()
        createdChannels.length = 0
        autoSubscribeRef.current = true
        reuseChannelByNameRef.current = false
        channelsByName.clear()
    })

    afterEach(() => {
        __resetRealtimeCoordinatorForTesting()
        vi.useRealTimers()
    })

    it("never creates an unsubscribed anonymous fallbackChannel when broadcasting before mount", async () => {
        await broadcastTripEvent("trip-unmounted-1", "item:mutate", {
            action: "create",
            id: "item-1",
            dayNumber: 1,
        })

        expect(mockSupabaseChannel).not.toHaveBeenCalled()
        expect(createdChannels).toHaveLength(0)
    })

    it("expires queued items older than 30s TTL and replays only fresh items upon SUBSCRIBED", async () => {
        await broadcastTripEvent("trip-ttl-1", "item:mutate", {
            action: "create",
            id: "stale-item",
            dayNumber: 1,
        })

        vi.advanceTimersByTime(31_000)

        await broadcastTripEvent("trip-ttl-1", "item:mutate", {
            action: "update",
            id: "fresh-item",
            dayNumber: 2,
        })

        expect(mockSupabaseChannel).not.toHaveBeenCalled()

        const { unmount } = render(React.createElement(RealtimeHarness, { tripId: "trip-ttl-1" }))
        expect(createdChannels).toHaveLength(1)
        const ch = createdChannels[0]
        expect(ch.send).toHaveBeenCalledTimes(1)
        expect(ch.send.mock.calls[0][0].payload.id).toBe("fresh-item")
        unmount()
    })

    it("does not replay any item if all queued items exceed 30s TTL before SUBSCRIBED", async () => {
        await broadcastTripEvent("trip-ttl-all-stale", "item:mutate", {
            action: "create",
            id: "only-stale",
            dayNumber: 1,
        })

        vi.advanceTimersByTime(30_001)

        const { unmount } = render(React.createElement(RealtimeHarness, { tripId: "trip-ttl-all-stale" }))
        expect(createdChannels).toHaveLength(1)
        expect(createdChannels[0].send).not.toHaveBeenCalled()
        unmount()
    })

    it("bounds per-trip queue to MAX_QUEUE_PER_TRIP=20 by evicting oldest items via shift()", async () => {
        for (let i = 1; i <= 25; i += 1) {
            await broadcastTripEvent("trip-cap-20", "item:mutate", {
                action: "update",
                id: `item-${i}`,
                dayNumber: 1,
            })
        }

        const { unmount } = render(React.createElement(RealtimeHarness, { tripId: "trip-cap-20" }))
        expect(createdChannels).toHaveLength(1)
        const ch = createdChannels[0]
        expect(ch.send).toHaveBeenCalledTimes(20)
        const sentIds = ch.send.mock.calls.map((c: Array<{ payload: { id: string } }>) => c[0].payload.id)
        expect(sentIds[0]).toBe("item-6")
        expect(sentIds[19]).toBe("item-25")
        unmount()
    })

    it("bounds distinct queued trips to MAX_QUEUED_TRIPS=32 by evicting oldest trip key", async () => {
        for (let t = 1; t <= 33; t += 1) {
            await broadcastTripEvent(`trip-ring-${t}`, "item:mutate", {
                action: "create",
                id: `ev-${t}`,
                dayNumber: 1,
            })
        }

        // Oldest trip (trip-ring-1) MUST have been evicted
        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-ring-1" }))
        expect(createdChannels[0].send).not.toHaveBeenCalled()
        r1.unmount()

        // Second trip (trip-ring-2) and newest trip (trip-ring-33) MUST still flush
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-ring-2" }))
        expect(createdChannels[1].send).toHaveBeenCalledTimes(1)
        expect(createdChannels[1].send.mock.calls[0][0].payload.id).toBe("ev-2")
        r2.unmount()

        const r33 = render(React.createElement(RealtimeHarness, { tripId: "trip-ring-33" }))
        expect(createdChannels[2].send).toHaveBeenCalledTimes(1)
        expect(createdChannels[2].send.mock.calls[0][0].payload.id).toBe("ev-33")
        r33.unmount()
    })

    it("flushes queue on SUBSCRIBED and deletes queueMap key immediately (zero duplicate replay)", async () => {
        autoSubscribeRef.current = false
        await broadcastTripEvent("trip-flush-del", "item:mutate", {
            action: "create",
            id: "once-1",
            dayNumber: 1,
        })
        await broadcastTripEvent("trip-flush-del", "item:mutate", {
            action: "update",
            id: "once-2",
            dayNumber: 1,
        })

        const { unmount } = render(React.createElement(RealtimeHarness, { tripId: "trip-flush-del" }))
        const ch = createdChannels[0]
        expect(ch.send).not.toHaveBeenCalled()

        act(() => {
            ch.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch.send).toHaveBeenCalledTimes(2)

        // Second SUBSCRIBED reconnect event MUST NOT replay drained queue
        act(() => {
            ch.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch.send).toHaveBeenCalledTimes(2)
        unmount()
    })

    it("purges expired zombie trips before evicting a fresh trip when queueMap reaches MAX_QUEUED_TRIPS=32", async () => {
        for (let t = 1; t <= 32; t += 1) {
            await broadcastTripEvent(`trip-zombie-${t}`, "item:mutate", {
                action: "create",
                id: `old-${t}`,
                dayNumber: 1,
            })
        }

        // Advance past 30s TTL so trips 1..32 expire, then refresh trip-zombie-1 with a fresh event
        vi.advanceTimersByTime(31_000)
        await broadcastTripEvent("trip-zombie-1", "item:mutate", {
            action: "update",
            id: "fresh-1",
            dayNumber: 2,
        })

        // Queueing a 33rd trip must sweep expired zombie trips 2..32 instead of evicting fresh trip-zombie-1
        await broadcastTripEvent("trip-zombie-33", "item:mutate", {
            action: "create",
            id: "fresh-33",
            dayNumber: 1,
        })

        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-zombie-1" }))
        expect(createdChannels[0].send).toHaveBeenCalledTimes(1)
        expect(createdChannels[0].send.mock.calls[0][0].payload.id).toBe("fresh-1")
        r1.unmount()

        const r33 = render(React.createElement(RealtimeHarness, { tripId: "trip-zombie-33" }))
        expect(createdChannels[1].send).toHaveBeenCalledTimes(1)
        expect(createdChannels[1].send.mock.calls[0][0].payload.id).toBe("fresh-33")
        r33.unmount()
    })

    it("does not leak statusMap or destroy pre-mount queue when late setSubscribed fires after detach", async () => {
        autoSubscribeRef.current = false
        const { unmount } = render(React.createElement(RealtimeHarness, { tripId: "trip-late-sub" }))
        const ch1 = createdChannels[0]
        expect(__getRealtimeCoordinatorStatsForTesting("trip-late-sub")).toEqual({
            hasChannel: true,
            status: "CONNECTING",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })

        unmount()
        expect(__getRealtimeCoordinatorStatsForTesting("trip-late-sub")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })

        // Late SUBSCRIBED callback from detached channel must be a complete no-op
        act(() => {
            ch1.triggerSubscribe("SUBSCRIBED")
        })
        expect(__getRealtimeCoordinatorStatsForTesting("trip-late-sub")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })

        // Pre-mount broadcast queued after detach must NOT be wiped by another stale callback from ch1
        await broadcastTripEvent("trip-late-sub", "item:mutate", {
            action: "create",
            id: "fresh-after-detach",
            dayNumber: 1,
        })
        act(() => {
            ch1.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch1.send).not.toHaveBeenCalled()
        expect(__getRealtimeCoordinatorStatsForTesting("trip-late-sub")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 1,
            totalStatusEntries: 0,
            totalQueueTrips: 1,
            totalEpochEntries: 0,
        })

        // Fresh mount flushes the preserved queue cleanly
        autoSubscribeRef.current = true
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-late-sub" }))
        const ch2 = createdChannels[1]
        expect(ch2.send).toHaveBeenCalledTimes(1)
        expect(ch2.send.mock.calls[0][0].payload.id).toBe("fresh-after-detach")
        r2.unmount()
    })

    it("ignores stale ch1 setSubscribed and detach when ch2 has already replaced it for the same tripId", async () => {
        autoSubscribeRef.current = false
        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-replace" }))
        const ch1 = createdChannels[0]

        // Second mount attaches ch2 for the same tripId before r1 cleans up
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-replace" }))
        const ch2 = createdChannels[1]

        await broadcastTripEvent("trip-replace", "item:mutate", {
            action: "create",
            id: "queued-for-ch2",
            dayNumber: 1,
        })
        expect(__getRealtimeCoordinatorStatsForTesting("trip-replace").queueLength).toBe(1)

        // Late SUBSCRIBED from stale ch1 MUST NOT flip ch2 status or drain queue
        act(() => {
            ch1.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch1.send).not.toHaveBeenCalled()
        expect(ch2.send).not.toHaveBeenCalled()
        expect(__getRealtimeCoordinatorStatsForTesting("trip-replace")).toEqual({
            hasChannel: true,
            status: "CONNECTING",
            queueLength: 1,
            totalStatusEntries: 1,
            totalQueueTrips: 1,
            totalEpochEntries: 1,
        })

        // ch2 subscribes and drains the queued event
        act(() => {
            ch2.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch2.send).toHaveBeenCalledTimes(1)
        expect(ch2.send.mock.calls[0][0].payload.id).toBe("queued-for-ch2")
        expect(__getRealtimeCoordinatorStatsForTesting("trip-replace").status).toBe("SUBSCRIBED")

        // Stale r1 cleanup calling detach(tripId, ch1) MUST NOT detach active ch2
        r1.unmount()
        expect(__getRealtimeCoordinatorStatsForTesting("trip-replace")).toEqual({
            hasChannel: true,
            status: "SUBSCRIBED",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })
        expect(mockRemoveChannel).toHaveBeenCalledWith(ch1)

        await broadcastTripEvent("trip-replace", "item:mutate", {
            action: "update",
            id: "live-on-ch2",
            dayNumber: 2,
        })
        expect(ch2.send).toHaveBeenCalledTimes(2)
        expect(ch2.send.mock.calls[1][0].payload.id).toBe("live-on-ch2")
        expect(ch1.send).not.toHaveBeenCalled()

        // Active r2 cleanup properly detaches ch2
        r2.unmount()
        expect(__getRealtimeCoordinatorStatsForTesting("trip-replace")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })
        expect(mockRemoveChannel).toHaveBeenCalledWith(ch2)
    })

    it("does not resurrect queueMap when detach happens while broadcast send() is in-flight and rejects or returns non-ok", async () => {
        // Case A: in-flight send() rejects after detach
        let rejectSend!: (err: Error) => void
        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-inflight-reject" }))
        const ch1 = createdChannels[0]
        ch1.send.mockImplementationOnce(
            () => new Promise<string>((_resolve, reject) => { rejectSend = reject })
        )

        const pendingReject = broadcastTripEvent("trip-inflight-reject", "item:mutate", {
            action: "create",
            id: "ghost-reject",
            dayNumber: 1,
        })
        expect(ch1.send).toHaveBeenCalledTimes(1)

        // Detach while send() is in-flight
        r1.unmount()
        rejectSend(new Error("socket closed"))
        await pendingReject

        expect(__getRealtimeCoordinatorStatsForTesting("trip-inflight-reject")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })

        // Remounting MUST NOT replay the rejected ghost event
        const r1Remount = render(React.createElement(RealtimeHarness, { tripId: "trip-inflight-reject" }))
        expect(createdChannels[1].send).not.toHaveBeenCalled()
        r1Remount.unmount()

        // Case B: in-flight send() resolves to non-"ok" ("timed out") after detach
        let resolveSend!: (val: string) => void
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-inflight-nonok" }))
        const ch2 = createdChannels[2]
        ch2.send.mockImplementationOnce(
            () => new Promise<string>((resolve) => { resolveSend = resolve })
        )

        const pendingNonOk = broadcastTripEvent("trip-inflight-nonok", "item:mutate", {
            action: "update",
            id: "ghost-timeout",
            dayNumber: 2,
        })
        expect(ch2.send).toHaveBeenCalledTimes(1)

        r2.unmount()
        resolveSend("timed out")
        await pendingNonOk

        expect(__getRealtimeCoordinatorStatsForTesting("trip-inflight-nonok")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })

        const r2Remount = render(React.createElement(RealtimeHarness, { tripId: "trip-inflight-nonok" }))
        expect(createdChannels[3].send).not.toHaveBeenCalled()
        r2Remount.unmount()

        // Case C (Benign control): still-attached channel transient failure DOES queue and replay on reconnect
        const r3 = render(React.createElement(RealtimeHarness, { tripId: "trip-transient-fail" }))
        const ch3 = createdChannels[4]
        ch3.send.mockResolvedValueOnce("timed out")

        await broadcastTripEvent("trip-transient-fail", "item:mutate", {
            action: "update",
            id: "retry-me",
            dayNumber: 3,
        })
        expect(__getRealtimeCoordinatorStatsForTesting("trip-transient-fail").queueLength).toBe(1)

        act(() => {
            ch3.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch3.send).toHaveBeenCalledTimes(2)
        expect(ch3.send.mock.calls[1][0].payload.id).toBe("retry-me")
        expect(__getRealtimeCoordinatorStatsForTesting("trip-transient-fail").queueLength).toBe(0)
        r3.unmount()
    })

    it("does not pollute ch2 queue when in-flight ch1 broadcast fails after ch2 replaces ch1 without prior detach", async () => {
        let rejectCh1!: (err: Error) => void
        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-replace-inflight" }))
        const ch1 = createdChannels[0]
        ch1.send.mockImplementationOnce(
            () => new Promise<string>((_resolve, reject) => { rejectCh1 = reject })
        )

        const pendingCh1 = broadcastTripEvent("trip-replace-inflight", "item:mutate", {
            action: "create",
            id: "stale-ch1-event",
            dayNumber: 1,
        })

        // Replace ch1 with ch2 before r1 unmounts
        autoSubscribeRef.current = false
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-replace-inflight" }))
        const ch2 = createdChannels[1]

        rejectCh1(new Error("ch1 dropped"))
        await pendingCh1

        expect(__getRealtimeCoordinatorStatsForTesting("trip-replace-inflight")).toEqual({
            hasChannel: true,
            status: "CONNECTING",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })

        act(() => {
            ch2.triggerSubscribe("SUBSCRIBED")
        })
        expect(ch2.send).not.toHaveBeenCalled()

        r1.unmount()
        r2.unmount()
    })

    it("defeats Supabase RealtimeClient.channel() same-instance ABA reuse across remount and overlapping mounts", async () => {
        reuseChannelByNameRef.current = true
        autoSubscribeRef.current = false

        // 1. ABA unmount -> immediate remount returning the EXACT SAME channel instance chA
        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-aba-same-ref" }))
        const chA = createdChannels[0]
        act(() => {
            chA.triggerSubscribe("SUBSCRIBED", 0)
        })

        let rejectStaleSend!: (err: Error) => void
        chA.send.mockImplementationOnce(
            () => new Promise<string>((_resolve, reject) => { rejectStaleSend = reject })
        )
        const pendingStale = broadcastTripEvent("trip-aba-same-ref", "item:mutate", {
            action: "create",
            id: "aba-ghost-event",
            dayNumber: 1,
        })

        // Unmount r1 and immediately mount r2 before async removeChannel() completes -> returns SAME chA
        r1.unmount()
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-aba-same-ref" }))
        expect(createdChannels).toHaveLength(1)

        // r1's in-flight send rejects AFTER r2 attached the same chA -> epoch mismatch MUST block resurrection
        rejectStaleSend(new Error("unsubscribed"))
        await pendingStale
        expect(__getRealtimeCoordinatorStatsForTesting("trip-aba-same-ref")).toEqual({
            hasChannel: true,
            status: "CONNECTING",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })

        // r1's stale subscribe callback (index 0) MUST NOT flip r2's status to SUBSCRIBED
        act(() => {
            chA.triggerSubscribe("SUBSCRIBED", 0)
        })
        expect(__getRealtimeCoordinatorStatsForTesting("trip-aba-same-ref").status).toBe("CONNECTING")

        // 2. Overlapping mount r3 also receives SAME chA; unmounting older r2 MUST NOT detach or removeChannel(chA)
        const r3 = render(React.createElement(RealtimeHarness, { tripId: "trip-aba-same-ref" }))
        mockRemoveChannel.mockClear()
        r2.unmount()
        expect(mockRemoveChannel).not.toHaveBeenCalled()
        expect(__getRealtimeCoordinatorStatsForTesting("trip-aba-same-ref")).toEqual({
            hasChannel: true,
            status: "CONNECTING",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })

        // Active r3 subscribes cleanly (callback index 2) and receives live broadcasts
        act(() => {
            chA.triggerSubscribe("SUBSCRIBED", 2)
        })
        expect(__getRealtimeCoordinatorStatsForTesting("trip-aba-same-ref").status).toBe("SUBSCRIBED")
        expect(chA.send).toHaveBeenCalledTimes(1) // Only the initial stale send; zero ghost replay

        // Final r3 unmount detaches and removes chA cleanly
        r3.unmount()
        expect(mockRemoveChannel).toHaveBeenCalledTimes(1)
        expect(mockRemoveChannel).toHaveBeenCalledWith(chA)
        expect(__getRealtimeCoordinatorStatsForTesting("trip-aba-same-ref")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })
    })

    it("continues flushing remaining queued items when channel.send throws synchronously during setSubscribed", async () => {
        autoSubscribeRef.current = false
        await broadcastTripEvent("trip-sync-throw", "item:mutate", {
            action: "create",
            id: "sync-throw-1",
            dayNumber: 1,
        })
        await broadcastTripEvent("trip-sync-throw", "item:mutate", {
            action: "update",
            id: "sync-ok-2",
            dayNumber: 2,
        })

        const { unmount } = render(React.createElement(RealtimeHarness, { tripId: "trip-sync-throw" }))
        const ch = createdChannels[0]
        ch.send
            .mockImplementationOnce(() => {
                throw new Error("synchronous socket state error")
            })
            .mockResolvedValueOnce("ok")

        expect(() => {
            act(() => {
                ch.triggerSubscribe("SUBSCRIBED")
            })
        }).not.toThrow()

        expect(ch.send).toHaveBeenCalledTimes(2)
        expect(ch.send.mock.calls[0][0].payload.id).toBe("sync-throw-1")
        expect(ch.send.mock.calls[1][0].payload.id).toBe("sync-ok-2")
        expect(__getRealtimeCoordinatorStatsForTesting("trip-sync-throw").queueLength).toBe(0)
        unmount()
    })

    it("silences superseded and unmounted broadcast listeners when Supabase reuses the same channel instance (ABA)", () => {
        reuseChannelByNameRef.current = true
        const collabEvents: CustomEvent[] = []
        const onCollab = (ev: Event) => collabEvents.push(ev as CustomEvent)
        window.addEventListener("tabiji:collab-event", onCollab)

        try {
            const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-aba-listener" }))
            const chA = createdChannels[0]
            // Overlapping mount reuses exact same chA instance
            const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-aba-listener" }))
            expect(createdChannels).toHaveLength(1)

            // Unmount r1 (leaves chA active for r2 without removeChannel)
            r1.unmount()
            expect(mockRemoveChannel).not.toHaveBeenCalled()

            // Remote broadcast arrives on chA -> MUST invoke ONLY active r2 listener once (zero duplicate dispatch/mutate)
            act(() => {
                chA.triggerBroadcast({
                    payload: {
                        event: "item:mutate",
                        tripId: "trip-aba-listener",
                        senderSessionId: "remote-peer-session",
                        action: "update",
                        id: "item-aba-1",
                        dayNumber: 1,
                    },
                })
            })
            expect(collabEvents).toHaveLength(1)
            expect(mockSwrMutate).toHaveBeenCalledTimes(1)

            // After active r2 unmounts, a late buffered broadcast on chA MUST be completely ignored
            r2.unmount()
            collabEvents.length = 0
            mockSwrMutate.mockClear()

            act(() => {
                chA.triggerBroadcast({
                    payload: {
                        event: "item:mutate",
                        tripId: "trip-aba-listener",
                        senderSessionId: "remote-peer-session",
                        action: "update",
                        id: "item-aba-after-unmount",
                        dayNumber: 1,
                    },
                })
            })
            expect(collabEvents).toHaveLength(0)
            expect(mockSwrMutate).not.toHaveBeenCalled()
        } finally {
            window.removeEventListener("tabiji:collab-event", onCollab)
        }
    })

    it("aborts remaining queued flush items if channel.send synchronously detaches the channel during setSubscribed", async () => {
        autoSubscribeRef.current = false
        await broadcastTripEvent("trip-reentrant-detach", "item:mutate", {
            action: "create",
            id: "flush-first",
            dayNumber: 1,
        })
        await broadcastTripEvent("trip-reentrant-detach", "item:mutate", {
            action: "update",
            id: "flush-second-must-stop",
            dayNumber: 2,
        })

        const rendered = render(React.createElement(RealtimeHarness, { tripId: "trip-reentrant-detach" }))
        const ch = createdChannels[0]
        ch.send.mockImplementationOnce(() => {
            rendered.unmount()
            return Promise.resolve("ok")
        })

        act(() => {
            ch.triggerSubscribe("SUBSCRIBED")
        })

        expect(ch.send).toHaveBeenCalledTimes(1)
        expect(ch.send.mock.calls[0][0].payload.id).toBe("flush-first")
        expect(__getRealtimeCoordinatorStatsForTesting("trip-reentrant-detach")).toEqual({
            hasChannel: false,
            status: undefined,
            queueLength: 0,
            totalStatusEntries: 0,
            totalQueueTrips: 0,
            totalEpochEntries: 0,
        })
    })

    it("preserves ch2 SUBSCRIBED state and empty queue when in-flight ch1 send rejects after detach -> attach(ch2) -> setSubscribed(ch2)", async () => {
        let rejectCh1!: (err: Error) => void
        const r1 = render(React.createElement(RealtimeHarness, { tripId: "trip-full-handoff" }))
        const ch1 = createdChannels[0]
        ch1.send.mockImplementationOnce(
            () => new Promise<string>((_resolve, reject) => { rejectCh1 = reject })
        )

        const pendingCh1 = broadcastTripEvent("trip-full-handoff", "item:mutate", {
            action: "create",
            id: "stale-ch1-handoff",
            dayNumber: 1,
        })
        expect(ch1.send).toHaveBeenCalledTimes(1)

        // Full lifecycle transition while ch1.send() is in-flight: detach(ch1) -> attach(ch2) -> setSubscribed(ch2)
        r1.unmount()
        const r2 = render(React.createElement(RealtimeHarness, { tripId: "trip-full-handoff" }))
        const ch2 = createdChannels[1]
        expect(__getRealtimeCoordinatorStatsForTesting("trip-full-handoff")).toEqual({
            hasChannel: true,
            status: "SUBSCRIBED",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })

        // Stale ch1.send() rejects AFTER ch2 is already SUBSCRIBED -> MUST NOT touch ch2 status/queue/epoch
        rejectCh1(new Error("stale ch1 closed"))
        await pendingCh1

        expect(__getRealtimeCoordinatorStatsForTesting("trip-full-handoff")).toEqual({
            hasChannel: true,
            status: "SUBSCRIBED",
            queueLength: 0,
            totalStatusEntries: 1,
            totalQueueTrips: 0,
            totalEpochEntries: 1,
        })
        expect(ch2.send).not.toHaveBeenCalled()

        // Live broadcast on ch2 still succeeds cleanly
        await broadcastTripEvent("trip-full-handoff", "item:mutate", {
            action: "update",
            id: "fresh-on-ch2",
            dayNumber: 2,
        })
        expect(ch2.send).toHaveBeenCalledTimes(1)
        expect(ch2.send.mock.calls[0][0].payload.id).toBe("fresh-on-ch2")
        r2.unmount()
    })
})
