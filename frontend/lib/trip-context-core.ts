"use client"

import { createContext, useContext } from "react"

export interface TripContextType {
    activeTripId: string | null
    setActiveTripId: (id: string | null) => void
    handleTripNotFound: (invalidId: string) => void
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    trips: any[]
    isLoading: boolean
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    activeTrip: any | null
    mutate: () => Promise<unknown>
    userId: string | null
    isTransitioning: boolean
}

export const TripContext = createContext<TripContextType | undefined>(undefined)

/**
 * Safe nullable accessor for TripContext.
 * Returns null when rendered outside TripProvider (e.g., standalone share views or isolated tests).
 */
export function useTripContextSafe(): TripContextType | null {
    return useContext(TripContext) ?? null
}
