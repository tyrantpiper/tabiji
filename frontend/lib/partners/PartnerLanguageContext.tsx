"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import type { PartnerLanguage } from "./types"

export const PARTNER_PORTAL_LANG_KEY = "tabiji_partner_portal_lang"

export interface PartnerLanguageContextValue {
  language: PartnerLanguage
  isLanguageResolved: boolean
  setLanguage: (lang: PartnerLanguage) => void
}

const defaultValue: PartnerLanguageContextValue = {
  language: "zh",
  isLanguageResolved: true,
  setLanguage: () => {},
}

const PartnerLanguageContext =
  createContext<PartnerLanguageContextValue>(defaultValue)

const PARTNER_LANG_HTML_MAP: Record<PartnerLanguage, string> = {
  zh: "zh-Hant",
  en: "en",
  ja: "ja",
  ko: "ko",
}

export function isValidPartnerLanguage(value: unknown): value is PartnerLanguage {
  return value === "zh" || value === "en" || value === "ja" || value === "ko"
}

export function detectPartnerLanguageFromNavigator(): PartnerLanguage {
  if (typeof navigator === "undefined") {
    return "zh"
  }
  const candidates: string[] = []
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    for (const entry of navigator.languages) {
      if (typeof entry === "string" && entry.trim()) {
        candidates.push(entry.trim().toLowerCase())
      }
    }
  } else if (typeof navigator.language === "string" && navigator.language.trim()) {
    candidates.push(navigator.language.trim().toLowerCase())
  }

  for (const tag of candidates) {
    if (tag === "ja" || tag.startsWith("ja-")) return "ja"
    if (tag === "ko" || tag.startsWith("ko-")) return "ko"
    if (tag === "zh" || tag.startsWith("zh-")) return "zh"
    if (/^[a-z]{2,3}(?:-[a-z0-9]+)*$/.test(tag)) return "en"
  }
  return "zh"
}

function resolvePartnerLanguageFromLocation(): PartnerLanguage {
  if (typeof window === "undefined") {
    return "zh"
  }
  try {
    const searchParams = new URLSearchParams(window.location.search)
    const urlLang = searchParams.get("lang")
    if (isValidPartnerLanguage(urlLang)) {
      try {
        sessionStorage.setItem(PARTNER_PORTAL_LANG_KEY, urlLang)
      } catch {
        // Ignore restricted sessionStorage (Safari Private / IAB)
      }
      return urlLang
    }
    const stored = sessionStorage.getItem(PARTNER_PORTAL_LANG_KEY)
    if (isValidPartnerLanguage(stored)) {
      return stored
    }
  } catch {
    // Graceful fallback when storage or location API is restricted
  }
  return detectPartnerLanguageFromNavigator()
}

function persistPartnerLanguageToBrowser(safeLang: PartnerLanguage): void {
  if (typeof window === "undefined") return
  try {
    sessionStorage.setItem(PARTNER_PORTAL_LANG_KEY, safeLang)
  } catch {
    // Ignore restricted sessionStorage
  }
  try {
    const url = new URL(window.location.href)
    if (safeLang === "zh") {
      url.searchParams.delete("lang")
    } else {
      url.searchParams.set("lang", safeLang)
    }
    window.history.replaceState(null, "", url.pathname + url.search + url.hash)
  } catch {
    // Ignore history errors
  }
}

function readPartnerLanguageOnPopState(): PartnerLanguage {
  if (typeof window === "undefined") return "zh"
  try {
    const searchParams = new URLSearchParams(window.location.search)
    const urlLang = searchParams.get("lang")
    const nextLang: PartnerLanguage = isValidPartnerLanguage(urlLang)
      ? urlLang
      : "zh"
    try {
      sessionStorage.setItem(PARTNER_PORTAL_LANG_KEY, nextLang)
    } catch {
      // Ignore storage restrictions
    }
    return nextLang
  } catch {
    return "zh"
  }
}

export function PartnerLanguageProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [language, setLanguageState] = useState<PartnerLanguage>("zh")
  const [isLanguageResolved, setIsLanguageResolved] = useState(false)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Read ?lang=, sessionStorage, and navigator.languages after mount without useSearchParams Suspense boundary
    setLanguageState(resolvePartnerLanguageFromLocation())
    setIsLanguageResolved(true)

    const handlePopState = () => {
      setLanguageState(readPartnerLanguageOnPopState())
    }

    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [])

  useEffect(() => {
    if (!isLanguageResolved) return
    if (typeof document !== "undefined") {
      document.documentElement.lang = PARTNER_LANG_HTML_MAP[language]
    }
  }, [isLanguageResolved, language])

  const setLanguage = useCallback((nextLang: PartnerLanguage) => {
    const safeLang: PartnerLanguage = isValidPartnerLanguage(nextLang)
      ? nextLang
      : "zh"
    setLanguageState(safeLang)
    setIsLanguageResolved(true)
    persistPartnerLanguageToBrowser(safeLang)
  }, [])

  const value = useMemo(
    () => ({
      language,
      isLanguageResolved,
      setLanguage,
    }),
    [language, isLanguageResolved, setLanguage]
  )

  return (
    <PartnerLanguageContext.Provider value={value}>
      {children}
    </PartnerLanguageContext.Provider>
  )
}

export function usePartnerLanguage(): PartnerLanguageContextValue {
  return useContext(PartnerLanguageContext) || defaultValue
}
