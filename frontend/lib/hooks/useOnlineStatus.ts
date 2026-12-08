"use client"

import { useEffect, useState } from "react"

/**
 * SSR-safe online status hook for detecting network connectivity.
 * Initializes to `true` on server and initial client render (preventing hydration mismatch),
 * then syncs with `navigator.onLine` post-mount.
 */
export function useOnlineStatus(): boolean {
    const [isOnline, setIsOnline] = useState(true)

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Sync with browser state on mount
        setIsOnline(navigator.onLine)

        const handleOnline = () => setIsOnline(true)
        const handleOffline = () => setIsOnline(false)

        window.addEventListener("online", handleOnline)
        window.addEventListener("offline", handleOffline)

        return () => {
            window.removeEventListener("online", handleOnline)
            window.removeEventListener("offline", handleOffline)
        }
    }, [])

    return isOnline
}
