"use client"

import { Suspense, useContext, useEffect, useRef, useState, ReactNode, useTransition, useCallback } from "react"
import { usePathname } from "next/navigation"
import { toast } from "sonner"
import { useTrips } from "./hooks"
import { useTripStore } from "./stores/tripStore"
import { sampleTripApi, partnerTripsApi } from "./api"
import { deleteTripSnapshot } from "./idb-storage"
import { TripContext, useTripContextSafe } from "./trip-context-core"
import { isPartnerPathname } from "./partners/route-guard"
import {
    readPendingPartnerClaim,
    clearPendingPartnerClaim,
    getPartnerClaimToastCopy,
    PARTNER_CLAIM_EVENT,
} from "./partners/claim-handoff"

export { useTripContextSafe }

function safeLocalGet(key: string): string | null {
    if (typeof window === "undefined") return null
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

function safeLocalSet(key: string, value: string): void {
    if (typeof window === "undefined") return
    try {
        localStorage.setItem(key, value)
    } catch {
        // Graceful fallback when web storage is blocked (e.g. Safari Private Mode / sandboxed IAB)
    }
}

function safeLocalRemove(key: string): void {
    if (typeof window === "undefined") return
    try {
        localStorage.removeItem(key)
    } catch {
        // Graceful fallback
    }
}

function safeSessionGet(key: string): string | null {
    if (typeof window === "undefined") return null
    try {
        return sessionStorage.getItem(key)
    } catch {
        return null
    }
}

function safeSessionSet(key: string, value: string): void {
    if (typeof window === "undefined") return
    try {
        sessionStorage.setItem(key, value)
    } catch {
        // Graceful fallback
    }
}

function PartnerPathObserver({ onChange }: { onChange: (isPartner: boolean) => void }) {
    const pathname = usePathname()

    useEffect(() => {
        const effectivePathname =
            pathname || (typeof window !== "undefined" ? window.location?.pathname : "")
        onChange(isPartnerPathname(effectivePathname))
    }, [pathname, onChange])

    return null
}

// 🛡️ Identity Validation (Support legacy & modern UUID)
const isValidUserId = (id: string | null): id is string => {
    if (!id || id === "null" || id === "undefined") return false
    // UUID format check
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (uuidRegex.test(id)) return true
    // Legacy support: Alphanumeric username-style IDs (3-64 characters)
    const legacyRegex = /^[a-zA-Z0-9_\-.]{3,64}$/
    return legacyRegex.test(id)
}

export function TripProvider({ children }: { children: ReactNode }) {
    // Use Zustand store for state management
    const activeTripId = useTripStore((s) => s.activeTripId)
    const userId = useTripStore((s) => s.userId)
    const setActiveTripId = useTripStore((s) => s.setActiveTripId)
    const setUserId = useTripStore((s) => s.setUserId)
    const setActiveTripTitle = useTripStore((s) => s.setActiveTripTitle)
    const [isTransitioning, startTransition] = useTransition()
    const [isPartnerRoute, setIsPartnerRoute] = useState<boolean>(() =>
        typeof window !== "undefined" ? isPartnerPathname(window.location?.pathname) : false
    )
    const claimingPartnerRef = useRef(false)
    const [claimTriggerSeq, setClaimTriggerSeq] = useState(0)

    // 初始化時從 localStorage 讀取 user_uuid (保持向後兼容)
    useEffect(() => {
        if (isPartnerRoute) return
        if (typeof window !== "undefined") {
            const storedUserId = safeLocalGet("user_uuid")

            // 🛡️ Data Sanitization: 防止 "null" 字串傳遞
            if (storedUserId) {
                if (isValidUserId(storedUserId)) {
                    if (storedUserId !== userId) {
                        setUserId(storedUserId)
                    }
                } else {
                    console.warn("🛡️ Detected invalid user_uuid in localStorage, clearing...", storedUserId)
                    safeLocalRemove("user_uuid")
                    setUserId(null)
                }
            }

            // 如果 store 沒有 activeTripId，嘗試從舊的 localStorage 恢復
            const savedTripId = safeLocalGet("active_trip_id")
            if (savedTripId && !activeTripId) {
                if (isValidUserId(savedTripId)) {
                    setActiveTripId(savedTripId)
                } else {
                    safeLocalRemove("active_trip_id")
                }
            }
        }
    }, [isPartnerRoute, activeTripId, userId, setActiveTripId, setUserId])

    // 🆕 監聽登入狀態變化事件 (來自 LandingPage)
    useEffect(() => {
        const handleLoginStateChanged = () => {
            if (typeof window === "undefined") return
            const storedId = safeLocalGet("user_uuid")
            if (storedId && isValidUserId(storedId)) {
                console.log("🔐 [TripProvider] Login state change detected, syncing identity:", storedId)
                setUserId(storedId)
                setActiveTripId(null)
                setActiveTripTitle(null)
                safeLocalRemove("active_trip_id")
                safeLocalRemove("active_trip_title")
            }
        }
        window.addEventListener('user-login-state-changed', handleLoginStateChanged)
        return () => {
            window.removeEventListener('user-login-state-changed', handleLoginStateChanged)
        }
    }, [setUserId, setActiveTripId, setActiveTripTitle])

    // 🎁 監聽 Scheme B 待領取合作行程事件與網路恢復事件
    useEffect(() => {
        if (typeof window === "undefined") return
        const bumpClaimCheck = () => {
            setClaimTriggerSeq((n) => n + 1)
        }
        window.addEventListener(PARTNER_CLAIM_EVENT, bumpClaimCheck)
        window.addEventListener("online", bumpClaimCheck)
        return () => {
            window.removeEventListener(PARTNER_CLAIM_EVENT, bumpClaimCheck)
            window.removeEventListener("online", bumpClaimCheck)
        }
    }, [])

    const { trips, isLoading, isError, mutate } = useTrips(isPartnerRoute ? null : userId)

    // 🔧 FIX: 當 userId 從 Zustand hydration 準備好後，保底刷新 trips (帶 2 秒去重時間閘門)
    const lastTripsMutateTimeRef = useRef(0)
    useEffect(() => {
        if (isPartnerRoute) return
        if (userId && mutate) {
            const now = Date.now()
            if (now - lastTripsMutateTimeRef.current > 2000) {
                lastTripsMutateTimeRef.current = now
                mutate()
            }
        }
    }, [isPartnerRoute, userId, mutate])

    // 🎓 Auto-seed sample trip for onboarding (new + existing users)
    const hasSeedAttempted = useRef(false)
    useEffect(() => {
        if (isPartnerRoute || !userId || isLoading || hasSeedAttempted.current) return
        if (typeof window === "undefined") return
        if (safeLocalGet("sample_trip_seeded") === "true") return

        hasSeedAttempted.current = true
        sampleTripApi.seed(userId).then((res) => {
            if (res.status === "success" || res.status === "skipped") {
                safeLocalSet("sample_trip_seeded", "true")
            }
            if (res.status === "success") {
                console.log("🎓 [Sample Trip] Seeded successfully:", res.trip_id)
                mutate() // Refresh trip list to show sample trip
            }
        }).catch((err) => {
            console.warn("⚠️ [Sample Trip] Seed failed (non-critical):", err)
            hasSeedAttempted.current = false // Allow retry on next render
        })
    }, [isPartnerRoute, userId, isLoading, mutate])

    // 🎁 Scheme B 自動領取合作夥伴行程 (嚴格排除 /pt*、tbj_rec_* 離線碼與斷網狀態)
    useEffect(() => {
        if (isPartnerRoute) return
        if (!userId || userId.toLowerCase().startsWith("tbj_rec_")) return
        if (claimingPartnerRef.current) return

        const pending = readPendingPartnerClaim()
        if (!pending) return

        const hasUrlEnLang =
            typeof window !== "undefined" &&
            new URLSearchParams(window.location.search).get("lang") === "en"
        const uiLang =
            safeLocalGet("app_language") === "en" ||
            hasUrlEnLang ||
            Boolean(pending.lang && pending.lang !== "zh")
                ? "en"
                : "zh"
        const isOnline = typeof navigator === "undefined" || navigator.onLine
        if (!isOnline) {
            toast.info(getPartnerClaimToastCopy("offline", uiLang))
            return
        }

        const claimFn = partnerTripsApi?.claim
        if (typeof claimFn !== "function") return

        claimingPartnerRef.current = true
        let cancelled = false

        const claimRequest = pending.lang
            ? claimFn(pending.slug, pending.lang)
            : claimFn(pending.slug)

        void claimRequest.then(
            async (res) => {
                clearPendingPartnerClaim()
                if (cancelled) {
                    claimingPartnerRef.current = false
                    return
                }
                await Promise.resolve(mutate?.()).catch(() => {})
                setActiveTripId(res.trip_id)
                safeLocalSet("active_trip_id", res.trip_id)
                if (res.title) {
                    setActiveTripTitle(res.title)
                    safeLocalSet("active_trip_title", res.title)
                }
                safeSessionSet("pending_deep_link", `?trip=${encodeURIComponent(res.trip_id)}`)
                if (typeof window !== "undefined") {
                    window.dispatchEvent(
                        new CustomEvent("tabidachi-open-trip-detail", {
                            detail: { tripId: res.trip_id },
                        })
                    )
                }
                toast.success(
                    getPartnerClaimToastCopy(
                        res.status === "already_claimed" ? "already_claimed" : "claimed",
                        uiLang,
                        res.title
                    )
                )
                claimingPartnerRef.current = false
            },
            (err: unknown) => {
                const status =
                    err && typeof err === "object" && "status" in err
                        ? Number((err as { status?: unknown }).status)
                        : NaN
                if (status === 400 || status === 404) {
                    clearPendingPartnerClaim()
                }
                if (!cancelled) {
                    toast.error(getPartnerClaimToastCopy("error", uiLang))
                }
                claimingPartnerRef.current = false
            }
        )

        return () => {
            cancelled = true
            claimingPartnerRef.current = false
        }
    }, [isPartnerRoute, userId, claimTriggerSeq, mutate, setActiveTripId, setActiveTripTitle])

    // 🛡️ 雙向秒級自癒：當子視圖或 SWR 捕獲 404 時秒級調用
    const handleTripNotFound = useCallback((invalidId: string) => {
        // 🔒 零誤判防線：檢查該行程是否仍存在於使用者的有效清單中
        const tripStillExistsInList = trips.some((t: { id: string }) => t.id === invalidId)
        if (tripStillExistsInList) {
            // 該行程在使用者清單中依然合法（可能是暫時性網路抖動或唯讀副本延遲），絕對不誤判清除！
            console.warn("🛡️ [TripContext] 404 received, but trip still exists in user's trip list. Aborting destructive clear to prevent regression.")
            return
        }

        console.warn("🛡️ [TripContext] Confirmed ghost trip (not in list + 404):", invalidId, "- Initiating silent healing...")
        startTransition(() => {
            // 挑選備用行程：直接取清單第 1 個有效行程，或設為 null
            const fallbackTrip = trips.length > 0 ? trips[0] : null
            const nextId = fallbackTrip ? fallbackTrip.id : null
            const nextTitle = fallbackTrip ? (fallbackTrip.title || null) : null

            // 1. 同步更新 Zustand store 與持久化
            setActiveTripId(nextId)
            setActiveTripTitle(nextTitle)

            // 2. 同步清理 legacy localStorage 鍵，杜絕雙重恢復
            if (nextId) {
                safeLocalSet("active_trip_id", nextId)
                if (nextTitle) safeLocalSet("active_trip_title", nextTitle)
            } else {
                safeLocalRemove("active_trip_id")
                safeLocalRemove("active_trip_title")
            }

            // 3. ⚡ 三清閉環：同步抹除 IndexedDB 與 L1 記憶體中的幽靈快照
            deleteTripSnapshot(invalidId)
        })
    }, [trips, setActiveTripId, setActiveTripTitle])

    // 🛡️ 身分過渡守衛：追蹤 userId 變更，防止帳號切換誤判為行程遭刪除
    const prevUserIdRef = useRef<string | null>(userId)
    useEffect(() => {
        if (prevUserIdRef.current && prevUserIdRef.current !== userId) {
            console.log("🔐 [TripProvider] User transition detected:", prevUserIdRef.current, "->", userId)
            setActiveTripId(null)
            setActiveTripTitle(null)
            safeLocalRemove("active_trip_id")
            safeLocalRemove("active_trip_title")
        }
        prevUserIdRef.current = userId
    }, [userId, setActiveTripId, setActiveTripTitle])

    // 當 trips 載入完成，驗證 activeTripId 是否有效
    useEffect(() => {
        if (isPartnerRoute) return
        if (!isLoading) {
            if (trips.length > 0) {
                if (activeTripId) {
                    // 檢查快取的 ID 是否存在於 trips 中
                    const tripExists = trips.some((t: { id: string }) => t.id === activeTripId)
                    if (!tripExists) {
                        console.log("⚠️ 快取的行程已刪除或不屬於當前使用者，自動選擇最新行程")
                        // 🛡️ 只有在身分穩定且確實在清單遺失時才彈出警告；帳號切換/引繼過渡期間保持靜默
                        const isTransitionLocked = () => {
                            if (typeof window === "undefined") return false
                            const lock = safeSessionGet("tabiji_identity_transition_lock")
                            return lock ? Date.now() - parseInt(lock, 10) < 5000 : false
                        }
                        if (prevUserIdRef.current === userId && !isTransitionLocked()) {
                            toast.warning("該行程不存在或無存取權限，已切換至預設行程")
                        }
                        deleteTripSnapshot(activeTripId)
                        const latestTrip = trips[0]
                        setActiveTripId(latestTrip.id)
                        setActiveTripTitle(latestTrip.title || null)
                        safeLocalSet("active_trip_id", latestTrip.id)
                        if (latestTrip.title) safeLocalSet("active_trip_title", latestTrip.title)
                    }
                } else {
                    // 沒有選中行程時，預設選中最新的行程
                    const latestTrip = trips[0]
                    setActiveTripId(latestTrip.id)
                    setActiveTripTitle(latestTrip.title || null)
                    safeLocalSet("active_trip_id", latestTrip.id)
                    if (latestTrip.title) safeLocalSet("active_trip_title", latestTrip.title)
                }
            } else if (trips.length === 0 && activeTripId) {
                if (claimingPartnerRef.current) return
                // 🛡️ 零誤判離線防禦：只有在確實在線且無 API 錯誤的情況下，清單為空才判定名下無行程
                // 斷網或離線時，100% 保留 activeTripId，杜絕冷啟動自我抹殺
                const isDefinitelyOnline = typeof navigator !== "undefined" ? navigator.onLine : true
                if (isDefinitelyOnline && !isError) {
                    setActiveTripId(null)
                    setActiveTripTitle(null)
                    safeLocalRemove("active_trip_id")
                    safeLocalRemove("active_trip_title")
                }
            }
        }
    }, [isPartnerRoute, isLoading, isError, trips, activeTripId, setActiveTripId, setActiveTripTitle, userId])

    // 當切換行程時的處理函數
    const handleSetActiveTripId = (id: string | null) => {
        startTransition(() => {
            setActiveTripId(id)
            if (id) {
                // 同步到舊的 localStorage 格式 (向後兼容)
                safeLocalSet("active_trip_id", id)
                const trip = trips.find((t: { id: string }) => t.id === id)
                if (trip?.title) {
                    safeLocalSet("active_trip_title", trip.title)
                    setActiveTripTitle(trip.title)
                }
            } else {
                safeLocalRemove("active_trip_id")
                safeLocalRemove("active_trip_title")
                setActiveTripTitle(null)
            }
        })
    }

    const activeTrip = trips.find((t: { id: string; title?: string }) => t.id === activeTripId) || null

    // 當 activeTrip 變更時，更新 title
    useEffect(() => {
        if (isPartnerRoute) return
        if (activeTrip?.title) {
            safeLocalSet("active_trip_title", activeTrip.title)
            setActiveTripTitle(activeTrip.title)
        }
    }, [isPartnerRoute, activeTrip, setActiveTripTitle])

    return (
        <TripContext.Provider value={{
            activeTripId,
            setActiveTripId: handleSetActiveTripId,
            handleTripNotFound,
            trips,
            isLoading,
            activeTrip,
            mutate,
            userId,
            isTransitioning
        }}>
            <Suspense fallback={null}>
                <PartnerPathObserver onChange={setIsPartnerRoute} />
            </Suspense>
            {children}
        </TripContext.Provider>
    )
}

export function useTripContext() {
    const context = useContext(TripContext)
    if (context === undefined) {
        throw new Error("useTripContext must be used within a TripProvider")
    }
    return context
}

