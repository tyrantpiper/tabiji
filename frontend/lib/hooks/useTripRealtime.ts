"use client"

import { useEffect, useRef } from "react"
import { useSWRConfig } from "swr"
import { getSupabaseClient } from "@/lib/supabase"
import { toast } from "sonner"

// 🛡️ 全域客戶端 Session ID，用於抑制自己引發的廣播與 WAL 回音 (Self-Echo Suppression)
declare global {
    interface Window {
        __tabijiClientSessionId?: string;
    }
}

export const getClientSessionId = (): string => {
    if (typeof window === "undefined") return "ssr"
    if (!window.__tabijiClientSessionId) {
        window.__tabijiClientSessionId = crypto.randomUUID()
    }
    return window.__tabijiClientSessionId
}

const MAX_QUEUE_PER_TRIP = 20
const MAX_QUEUED_TRIPS = 32
const QUEUE_TTL_MS = 30_000

interface QueuedBroadcastItem {
    event: string
    payload: Record<string, unknown>
    queuedAt: number
}

// 🛡️ 模組級單例頻道協調器 (保證連線建立期廣播不丟包、集中管理跨組件通道)
class RealtimeChannelCoordinator {
    private static instance: RealtimeChannelCoordinator | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private channelMap: Map<string, any> = new Map();
    private statusMap: Map<string, "DISCONNECTED" | "CONNECTING" | "SUBSCRIBED"> = new Map();
    private queueMap: Map<string, QueuedBroadcastItem[]> = new Map();
    private epochMap: Map<string, number> = new Map();
    private nextEpoch = 0;

    public static get(): RealtimeChannelCoordinator {
        if (!RealtimeChannelCoordinator.instance) {
            RealtimeChannelCoordinator.instance = new RealtimeChannelCoordinator();
        }
        return RealtimeChannelCoordinator.instance;
    }

    public resetForTesting() {
        this.channelMap.clear();
        this.statusMap.clear();
        this.queueMap.clear();
        this.epochMap.clear();
        this.nextEpoch = 0;
    }

    public getStatsForTesting(tripId: string) {
        return {
            hasChannel: this.channelMap.has(tripId),
            status: this.statusMap.get(tripId),
            queueLength: this.queueMap.get(tripId)?.length ?? 0,
            totalStatusEntries: this.statusMap.size,
            totalQueueTrips: this.queueMap.size,
            totalEpochEntries: this.epochMap.size,
        };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public attach(tripId: string, channel: any): number {
        const epoch = ++this.nextEpoch;
        this.channelMap.set(tripId, channel);
        this.statusMap.set(tripId, "CONNECTING");
        this.epochMap.set(tripId, epoch);
        return epoch;
    }

    public setSubscribed(tripId: string, expectedChannel?: unknown, expectedEpoch?: number): boolean {
        const channel = this.channelMap.get(tripId);
        if (
            !channel ||
            (expectedChannel !== undefined && channel !== expectedChannel) ||
            (expectedEpoch !== undefined && this.epochMap.get(tripId) !== expectedEpoch)
        ) {
            return false;
        }
        this.statusMap.set(tripId, "SUBSCRIBED");
        const activeEpoch = this.epochMap.get(tripId);
        const queue = this.queueMap.get(tripId);
        this.queueMap.delete(tripId);
        if (!queue || queue.length === 0) return true;
        const now = Date.now();
        while (queue.length > 0) {
            if (this.channelMap.get(tripId) !== channel || this.epochMap.get(tripId) !== activeEpoch) {
                break;
            }
            const item = queue.shift();
            if (item && now - item.queuedAt <= QUEUE_TTL_MS) {
                try {
                    const res = channel.send({ type: "broadcast", event: item.event, payload: item.payload });
                    if (res && typeof res.catch === "function") {
                        res.catch(() => {});
                    }
                } catch {
                    /* ignore synchronous send failure so remaining queued items still flush */
                }
            }
        }
        return true;
    }

    public detach(tripId: string, expectedChannel?: unknown, expectedEpoch?: number): boolean {
        if (
            (expectedChannel !== undefined && this.channelMap.get(tripId) !== expectedChannel) ||
            (expectedEpoch !== undefined && this.epochMap.get(tripId) !== expectedEpoch)
        ) {
            return false;
        }
        this.channelMap.delete(tripId);
        this.statusMap.delete(tripId);
        this.queueMap.delete(tripId); // 🧹 清理殘留佇列避免跨生命週期幽靈重放
        this.epochMap.delete(tripId);
        return true;
    }

    public isChannelActive(tripId: string, channel: unknown): boolean {
        return this.channelMap.get(tripId) === channel;
    }

    public isAttachmentActive(tripId: string, channel: unknown, epoch: number): boolean {
        return this.channelMap.get(tripId) === channel && this.epochMap.get(tripId) === epoch;
    }

    public async broadcast(tripId: string, event: string, payload: Record<string, unknown>) {
        const channel = this.channelMap.get(tripId);
        const status = this.statusMap.get(tripId);
        const epoch = this.epochMap.get(tripId);

        if (status === "SUBSCRIBED" && channel) {
            try {
                const res = await channel.send({ type: "broadcast", event: "collab:event", payload: { ...payload, event } });
                if (res === "ok") return;
            } catch { /* Fallback to queue */ }
            if (this.channelMap.get(tripId) !== channel || this.epochMap.get(tripId) !== epoch) return;
        }

        // 未就緒或連線暫斷時排入有界 TTL 佇列（嚴禁建立未訂閱／未清理之匿名 fallbackChannel）
        const now = Date.now();
        let queue = this.queueMap.get(tripId);
        if (queue) {
            queue = queue.filter((item) => now - item.queuedAt <= QUEUE_TTL_MS);
            this.queueMap.delete(tripId);
            this.queueMap.set(tripId, queue);
        } else {
            if (this.queueMap.size >= MAX_QUEUED_TRIPS) {
                // 先淘汰全部已逾 TTL 之過期行程佇列，避免過期殘留鍵擠掉活躍新行程
                for (const [k, items] of this.queueMap.entries()) {
                    if (!items.some((item) => now - item.queuedAt <= QUEUE_TTL_MS)) {
                        this.queueMap.delete(k);
                    }
                }
            }
            if (this.queueMap.size >= MAX_QUEUED_TRIPS) {
                const oldestKey = this.queueMap.keys().next().value;
                if (oldestKey !== undefined) {
                    this.queueMap.delete(oldestKey);
                }
            }
            queue = [];
            this.queueMap.set(tripId, queue);
        }

        while (queue.length >= MAX_QUEUE_PER_TRIP) {
            queue.shift();
        }
        queue.push({ event: "collab:event", payload: { ...payload, event }, queuedAt: now });
    }
}

export function __resetRealtimeCoordinatorForTesting() {
    RealtimeChannelCoordinator.get().resetForTesting();
}

export function __getRealtimeCoordinatorStatsForTesting(tripId: string) {
    return RealtimeChannelCoordinator.get().getStatsForTesting(tripId);
}

function isPrivateRecord(entry: unknown): boolean {
    return Boolean(entry && typeof entry === "object" && (entry as { is_private?: boolean }).is_private)
}

/**
 * 🛡️ 傳輸層隱私剝離：任何經由共享 WebSocket 頻道廣播的清單／花費／票券
 * 絕對禁止夾帶 is_private: true 項目或 private_owner_id 原生使用者 UUID。
 */
export function stripPrivateForBroadcast<T>(items: T[]): T[] {
    if (!Array.isArray(items)) return []
    const result: T[] = []
    for (const entry of items) {
        if (!entry || typeof entry !== "object") {
            result.push(entry)
            continue
        }
        if ((entry as { is_private?: boolean }).is_private) {
            continue
        }
        if ("private_owner_id" in entry) {
            const { private_owner_id: _omitted, ...publicCopy } = entry as Record<string, unknown>
            void _omitted
            result.push(publicCopy as T)
        } else {
            result.push(entry)
        }
    }
    return result
}

/**
 * 🛡️ 接收端隱私過濾：公開項目放行；具 private_owner_id 之私人項目僅建立者本人可見；
 * 無主歷史私人項目僅於 allowOwnerlessRescue 為真（行程建立者）時放行。
 */
export function filterVisiblePrivateItems<T>(
    items: T[],
    currentUserId?: string | null,
    allowOwnerlessRescue = false
): T[] {
    if (!Array.isArray(items)) return []
    return items.filter((entry) => {
        if (!entry || typeof entry !== "object") return false
        const rec = entry as { is_private?: boolean; private_owner_id?: string }
        if (!rec.is_private) return true
        if (rec.private_owner_id) {
            return Boolean(currentUserId && rec.private_owner_id === currentUserId)
        }
        return allowOwnerlessRescue
    })
}

/**
 * 🛡️ 接收端安全合併：將旅伴廣播的公開更新與本機既有之個人私人項目合併，
 * 避免他方公開廣播把自己的私人項目從 DOM 或 SWR 快取中洗掉。
 */
export function mergeIncomingWithLocalPrivate<T>(
    existing: T[] | undefined | null,
    incoming: T[],
    currentUserId?: string | null,
    allowOwnerlessIncoming = false,
    allowOwnerlessExisting = false
): T[] {
    const visibleIncoming = filterVisiblePrivateItems(incoming, currentUserId, allowOwnerlessIncoming)
    const existingList = Array.isArray(existing) ? existing : []
    const existingOwnPrivate = filterVisiblePrivateItems(
        existingList,
        currentUserId,
        allowOwnerlessExisting
    ).filter((entry) => isPrivateRecord(entry))

    if (existingOwnPrivate.length === 0) {
        return visibleIncoming
    }

    const incomingIds = new Set<string>()
    for (const item of visibleIncoming) {
        if (item && typeof item === "object" && "id" in item && typeof (item as { id?: unknown }).id === "string") {
            incomingIds.add((item as { id: string }).id)
        }
    }

    const preservedPrivate = existingOwnPrivate.filter((item) => {
        if (item && typeof item === "object" && "id" in item && typeof (item as { id?: unknown }).id === "string") {
            return !incomingIds.has((item as { id: string }).id)
        }
        const sig = JSON.stringify(item)
        return !visibleIncoming.some((inc) => JSON.stringify(inc) === sig)
    })

    return [...visibleIncoming, ...preservedPrivate]
}

export type RealtimeTripEvent =
    | "tip:update"
    | "tip:typing"
    | "item:reorder"
    | "item:mutate"
    | "checklist:update"
    | "expense:update"
    | "info:update"
    | "capsule:update"
    | "capsule:unveil"

export const ALLOWED_REALTIME_EVENTS: ReadonlySet<string> = new Set<RealtimeTripEvent>([
    "tip:update",
    "tip:typing",
    "item:reorder",
    "item:mutate",
    "checklist:update",
    "expense:update",
    "info:update",
    "capsule:update",
    "capsule:unveil",
])

const ALLOWED_INFO_SCOPES: ReadonlySet<string> = new Set(["flight_hotel", "cover_image", "title"])
const ALLOWED_TIP_TYPES: ReadonlySet<string> = new Set(["notes", "costs", "tickets"])
const ALLOWED_ITEM_MUTATE_ACTIONS: ReadonlySet<string> = new Set([
    "create",
    "update",
    "delete",
    "delete_day",
    "update_dates",
    "import",
])
const ALLOWED_EXPENSE_ACTIONS: ReadonlySet<string> = new Set(["create", "update", "delete"])

const FORBIDDEN_ID_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"])

function isValidDayInt(v: unknown): v is number {
    return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 365
}

function isSafeShortId(v: unknown): v is string {
    return (
        typeof v === "string" &&
        v.trim().length > 0 &&
        v.length <= 64 &&
        !FORBIDDEN_ID_KEYS.has(v.trim()) &&
        !/[\x00-\x1f\x7f]/.test(v)
    )
}

function getOwn(obj: Record<string, unknown>, key: string): unknown {
    return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined
}

/**
 * 🛡️ True Opaque Realtime Signal 嚴格白名單過濾器
 * 公開 WebSocket 房間僅允許傳遞無敏感業務資料的門鈴訊號（scope/dayIndex/type/action/orderedItemIds），
 * 全面剝除 PNR、訂房編號、清單與筆記明文、封面 URL、標題與原生使用者 UUID。
 */
export function sanitizeOpaqueBroadcastPayload(
    event: string,
    data: unknown
): Record<string, unknown> {
    if (!data || typeof data !== "object" || Array.isArray(data)) return {}
    const raw = data as Record<string, unknown>
    const out: Record<string, unknown> = {}

    switch (event) {
        case "info:update": {
            const scope = getOwn(raw, "scope")
            if (typeof scope === "string" && ALLOWED_INFO_SCOPES.has(scope)) {
                out.scope = scope
            }
            return out
        }
        case "checklist:update": {
            const dayIndex = getOwn(raw, "dayIndex")
            if (isValidDayInt(dayIndex)) {
                out.dayIndex = dayIndex
            }
            return out
        }
        case "tip:update":
        case "tip:typing": {
            const dayIndex = getOwn(raw, "dayIndex")
            const type = getOwn(raw, "type")
            if (isValidDayInt(dayIndex)) {
                out.dayIndex = dayIndex
            }
            if (typeof type === "string" && ALLOWED_TIP_TYPES.has(type)) {
                out.type = type
            }
            return out
        }
        case "capsule:update": {
            const dayNumber = getOwn(raw, "day_number")
            const action = getOwn(raw, "action")
            if (isValidDayInt(dayNumber)) {
                out.day_number = dayNumber
            }
            if (action === "sealed") {
                out.action = "sealed"
            }
            return out
        }
        case "capsule:unveil": {
            const dayNumber = getOwn(raw, "day_number")
            if (isValidDayInt(dayNumber)) {
                out.day_number = dayNumber
            }
            return out
        }
        case "item:reorder": {
            const dayNumber = getOwn(raw, "dayNumber")
            const orderedItemIds = getOwn(raw, "orderedItemIds")
            if (isValidDayInt(dayNumber)) {
                out.dayNumber = dayNumber
            }
            if (Array.isArray(orderedItemIds)) {
                const safeIds: string[] = []
                const limit = Math.min(orderedItemIds.length, 500)
                for (let i = 0; i < limit; i++) {
                    const entry = orderedItemIds[i]
                    if (isSafeShortId(entry)) {
                        safeIds.push(entry)
                    }
                }
                if (safeIds.length > 0) {
                    out.orderedItemIds = safeIds
                }
            }
            return out
        }
        case "item:mutate": {
            const action = getOwn(raw, "action")
            const id = getOwn(raw, "id")
            const dayNumber = getOwn(raw, "dayNumber")
            if (typeof action === "string" && ALLOWED_ITEM_MUTATE_ACTIONS.has(action)) {
                out.action = action
            }
            if (isSafeShortId(id)) {
                out.id = id
            }
            if (isValidDayInt(dayNumber)) {
                out.dayNumber = dayNumber
            }
            return out
        }
        case "expense:update": {
            const action = getOwn(raw, "action")
            const id = getOwn(raw, "id")
            const deletedId = getOwn(raw, "deleted_id")
            if (typeof action === "string" && ALLOWED_EXPENSE_ACTIONS.has(action)) {
                out.action = action
            }
            if (isSafeShortId(id)) {
                out.id = id
            }
            if (isSafeShortId(deletedId)) {
                out.deleted_id = deletedId
            }
            return out
        }
        default:
            return out
    }
}

/**
 * ⚡ 廣播即時協同事件給同一行程的其他協同者 (Phoenix Channels 記憶體扇出，<10ms)
 * 🛡️ 強制套用 True Opaque Realtime Signal 白名單，確保公開 WebSocket 房間零業務明文與零原生 UUID 外洩
 */
export const broadcastTripEvent = async (
    tripId: string,
    event: RealtimeTripEvent,
    data: Record<string, unknown>
) => {
    if (typeof window === "undefined" || !tripId) return
    if (!ALLOWED_REALTIME_EVENTS.has(event)) return

    const safeData = sanitizeOpaqueBroadcastPayload(event, data)

    await RealtimeChannelCoordinator.get().broadcast(tripId, event, {
        ...safeData,
        tripId,
        senderSessionId: getClientSessionId(),
        timestamp: Date.now(),
    });
}

/**
 * 🔄 E6: Supabase Realtime 跨裝置即時協同 Hook
 * 監聽當前行程 (itineraries)、細項 (itinerary_items) 與分帳費用 (expenses) 的變更
 * 採 True Opaque Realtime Signal：公開 Broadcast 僅傳遞門鈴訊號，所有業務資料一律經鑑權 HTTPS SWR 拉取
 */
export function useTripRealtime(tripId: string | null | undefined, _userId?: string | null) {
    void _userId
    const { mutate } = useSWRConfig()
    const lastToastTimeRef = useRef<number>(0)
    const clientSessionId = getClientSessionId()

    useEffect(() => {
        if (!tripId || typeof window === "undefined") return

        const supabase = getSupabaseClient()
        if (!supabase) return

        const channelName = `realtime-trip-${tripId}`
        const channel = supabase.channel(channelName)
        const attachEpoch = RealtimeChannelCoordinator.get().attach(tripId, channel)
        let isEffectActive = true

        // ⚡ Broadcast 記憶體協同事件 (True Opaque Realtime Signal；不再依賴會被匿名 RLS 靜默攔截的 postgres_changes)
        channel.on(
            "broadcast",
            { event: "collab:event" },
            (msg) => {
                // 🛡️ 封鎖卸載後晚到回呼與 Supabase 同實例重用 (ABA) 殘留舊監聽器之重複觸發
                if (!isEffectActive || !RealtimeChannelCoordinator.get().isAttachmentActive(tripId, channel, attachEpoch)) return
                const payload = msg?.payload
                if (!payload || typeof payload !== "object" || Array.isArray(payload)) return
                // 🛡️ 關鍵加固：抑制自己發送的廣播，避免本地焦點與游標被覆蓋
                if (payload.senderSessionId === clientSessionId) return
                // 🛡️ 嚴格事件白名單閘道：拒絕未知或偽造的事件名稱
                if (typeof payload.event !== "string" || !ALLOWED_REALTIME_EVENTS.has(payload.event)) return
                // 🛡️ 跨行程信封防偽：若封包攜帶 tripId 但與訂閱頻道不符，一律拒收
                if (payload.tripId !== undefined && payload.tripId !== tripId) return
                console.log("⚡ [Realtime Broadcast] Remote collab event:", payload.event)

                // 🛡️ 縱深防禦：接收端再次以白名單清洗，杜絕舊版或惡意發送端夾帶明文業務資料與原生 UUID
                const safeSignal = sanitizeOpaqueBroadcastPayload(payload.event, payload)
                const sanitizedPayload: Record<string, unknown> = {
                    ...safeSignal,
                    event: payload.event,
                    ...(typeof payload.senderSessionId === "string" && payload.senderSessionId.length <= 128
                        ? { senderSessionId: payload.senderSessionId }
                        : {}),
                    ...(payload.tripId === tripId ? { tripId } : {}),
                    ...(typeof payload.timestamp === "number" && Number.isFinite(payload.timestamp)
                        ? { timestamp: payload.timestamp }
                        : {}),
                }

                // 派發自定義 DOM 事件以通知特定元件 (例如卡片重排、編輯中草稿保護提醒或膠囊破印盛典)
                if (typeof window !== "undefined") {
                    window.dispatchEvent(new CustomEvent("tabiji:collab-event", { detail: sanitizedPayload }))
                }

                // 鏡像更新 SWR 快取 (針對細項異動與拖曳與行程主表設定變更)
                if (payload.event === "item:reorder" || payload.event === "item:mutate" || payload.event === "info:update") {
                    mutate((key: unknown) => {
                        if (Array.isArray(key) && key[0] === `/api/trips/${tripId}`) return true
                        if (Array.isArray(key) && key[0] === "/api/trips") return true
                        return false
                    }, undefined, { revalidate: true })

                    if (payload.event === "item:mutate") {
                        const now = Date.now()
                        if (now - lastToastTimeRef.current > 3000) {
                            lastToastTimeRef.current = now
                            toast.info("📍 旅伴已更新景點清單", { duration: 2500 })
                        }
                    }
                }

                // 📝 每日提醒 / 花費 / 票券 / 行前清單門鈴事件：一律觸發鑑權 HTTPS SWR 重拉，嚴禁 patch 未鑑權廣播陣列
                if (payload.event === "tip:update" || payload.event === "checklist:update") {
                    mutate(
                        (key: unknown) => Array.isArray(key) && key[0] === `/api/trips/${tripId}`,
                        undefined,
                        { revalidate: true }
                    )
                }

                // 💰 記帳廣播事件處理
                if (payload.event === "expense:update") {
                    mutate((key: unknown) => {
                        if (Array.isArray(key) && typeof key[0] === "string" && key[0].startsWith(`/api/trips/${tripId}/expenses`)) return true
                        if (typeof key === "string" && key.includes(`/api/trips/${tripId}/expenses`)) return true
                        if (typeof key === "string" && (key.includes("/api/ledger/expenses") || key.includes("/api/ledger/summary"))) return true
                        return false
                    }, undefined, { revalidate: true })

                    const now = Date.now()
                    if (now - lastToastTimeRef.current > 3000) {
                        lastToastTimeRef.current = now
                        toast.info("💰 旅伴已更新記帳資料", { duration: 2500 })
                    }
                }

                // 📮 時光膠囊廣播事件處理 (進度刷新與破印盛典同步)
                if (payload.event === "capsule:update" || payload.event === "capsule:unveil") {
                    mutate((key: unknown) => {
                        if (Array.isArray(key) && typeof key[0] === "string" && key[0].startsWith(`/api/trips/${tripId}/capsules`)) return true
                        if (typeof key === "string" && key.includes(`/api/trips/${tripId}/capsules`)) return true
                        return false
                    }, undefined, { revalidate: true })

                    if (payload.event === "capsule:update") {
                        const now = Date.now()
                        if (now - lastToastTimeRef.current > 3000) {
                            lastToastTimeRef.current = now
                            toast.info("💌 旅伴已封存時光膠囊", { duration: 2500 })
                        }
                    }
                }
            }
        )

        channel.subscribe((status) => {
            if (status === "SUBSCRIBED") {
                if (RealtimeChannelCoordinator.get().setSubscribed(tripId, channel, attachEpoch)) {
                    console.log(`🌐 [Realtime] Subscribed to trip collaboration: ${tripId}`)
                }
            }
        })

        return () => {
            isEffectActive = false
            const coordinator = RealtimeChannelCoordinator.get()
            coordinator.detach(tripId, channel, attachEpoch)
            if (!coordinator.isChannelActive(tripId, channel)) {
                supabase.removeChannel(channel)
            }
        }
    }, [tripId, mutate, clientSessionId])
}

