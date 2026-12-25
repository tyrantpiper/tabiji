"use client"

import { useState, useEffect, useRef } from "react"
import { AnimatePresence } from "framer-motion"
import { ArrowRight, ShieldCheck, History, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { WelcomeWizard } from "@/components/onboarding/WelcomeWizard"
import { useOnboardingStore } from "@/lib/stores/onboardingStore"
import { useLanguage, type Language } from "@/lib/LanguageContext"
import { LandingLanguageSwitcher } from "@/components/auth/landing-language-switcher"
import { cn } from "@/lib/utils"
import dynamic from "next/dynamic"

// 🚀 [Perf Audit 2026] 斷開首頁與核心 App 的強連結
// 這將使首頁體積減少 90% (移除地圖、DND、PDF 等重型庫)
function AppShellSkeleton() {
    return (
        <div className="min-h-screen bg-[#162832] dark:bg-[#162832] [@media(display-mode:standalone)]:bg-[#162832] flex flex-col" />
    )
}

// 🛡️ 防禦 ChunkLoadError 導致的 React 根樹白屏
import React from "react"
interface ChunkErrorBoundaryProps {
    children: React.ReactNode
    title?: string
    description?: string
    retryLabel?: string
}

class ChunkErrorBoundary extends React.Component<
    ChunkErrorBoundaryProps,
    { hasError: boolean }
> {
    state = { hasError: false };
    static getDerivedStateFromError() {
        return { hasError: true };
    }
    componentDidCatch(error: Error) {
        console.warn("⚠️ [ChunkBoundary] AppShell failed to mount:", error);
    }
    render() {
        if (this.state.hasError) {
            const title = this.props.title ?? "離線載入中"
            const description =
                this.props.description ??
                "核心模組正在嘗試從本地離線快取載入，請確認裝置快取或重試"
            const retryLabel = this.props.retryLabel ?? "重新整理"

            return (
                <div className="min-h-screen bg-stone-50 dark:bg-slate-900 flex flex-col items-center justify-center p-6 text-center">
                    <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/50 flex items-center justify-center text-amber-600 dark:text-amber-400 mb-4 text-2xl">
                        ☁️
                    </div>
                    <h2 className="text-lg font-bold text-stone-800 dark:text-stone-100">{title}</h2>
                    <p className="text-sm text-stone-500 dark:text-stone-400 mt-1 mb-6 max-w-xs">
                        {description}
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            this.setState({ hasError: false });
                            window.location.reload();
                        }}
                        className="px-5 py-2.5 bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-xl text-sm font-medium active:scale-95 transition-transform shadow-md cursor-pointer"
                    >
                        {retryLabel}
                    </button>
                </div>
            );
        }
        return this.props.children;
    }
}

const AppShell = dynamic(() => import("@/components/views/app-shell").then(mod => mod.AppShell), {
    ssr: false,
    loading: () => <AppShellSkeleton />,
})

import { toast } from "sonner"
import { usersApi } from "@/lib/api"
import { restoreAccountWithKey, ensureValidSession } from "@/lib/auth-session"
import { normalizeUserInputNickname } from "@/lib/nickname-utils"
import { debugLog, debugWarn } from "@/lib/debug"
import {
    savePendingPartnerClaim,
    readPendingPartnerClaim,
    getPartnerClaimDisplayMeta,
    isValidPartnerClaimLang,
} from "@/lib/partners/claim-handoff"

import { generateSecureUUID, isValidRecoveryKey, TBJ_REC_REGEX } from "@/lib/security"

function generateUUID() {
    return generateSecureUUID();
}

function clearActiveSelection(inputEl: HTMLInputElement | null) {
    if (inputEl) {
        try {
            if (
                inputEl.selectionStart !== inputEl.selectionEnd &&
                typeof inputEl.setSelectionRange === "function"
            ) {
                const end = inputEl.value.length
                inputEl.setSelectionRange(end, end)
            }
        } catch {
            // Ignore input types that do not support selection ranges
        }
        inputEl.blur()
    }
    if (typeof window !== "undefined" && typeof window.getSelection === "function") {
        window.getSelection()?.removeAllRanges()
    }
}

function clearPersistedTripSelection() {
    for (const storageKey of ["trip-storage", "tabidachi-trip-storage"]) {
        try {
            const rawTripStorage = localStorage.getItem(storageKey)
            if (rawTripStorage) {
                const parsed = JSON.parse(rawTripStorage)
                if (parsed && parsed.state) {
                    parsed.state.activeTripId = null
                    parsed.state.activeTripTitle = null
                    parsed.state.userId = null
                    localStorage.setItem(storageKey, JSON.stringify(parsed))
                }
            }
        } catch {
            // Ignore json parse error
        }
    }
}

function runViewTransition(update: () => void) {
    if (typeof document !== "undefined" && typeof document.startViewTransition === "function") {
        document.startViewTransition(update)
    } else {
        update()
    }
}

function syncPartnerClaimFromLocation(): string | null {
    if (typeof window === "undefined") return null
    try {
        const params = new URLSearchParams(window.location.search)
        const claimSlug = params.get("claim_partner")
        if (claimSlug !== null) {
            const rawPartnerLang = params.get("partner_lang") ?? params.get("lang")
            const partnerLang = isValidPartnerClaimLang(rawPartnerLang)
                ? rawPartnerLang
                : undefined
            const saved = savePendingPartnerClaim(claimSlug, partnerLang)
            try {
                const cleanUrl = new URL(window.location.href)
                cleanUrl.searchParams.delete("claim_partner")
                cleanUrl.searchParams.delete("partner_lang")
                window.history.replaceState(null, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash)
            } catch {
                // Graceful fallback if history API is unavailable
            }
            return saved ? claimSlug : null
        }
        const existingPending = readPendingPartnerClaim()
        return existingPending ? existingPending.slug : null
    } catch {
        return null
    }
}

export function LandingPage() {
    const { lang, setLang, t } = useLanguage()
    const [mounted, setMounted] = useState(false)
    const [isLoggedIn, setIsLoggedIn] = useState(false)
    const [nickname, setNickname] = useState("")
    const [showRecover, setShowRecover] = useState(false)
    const [recoverCode, setRecoverCode] = useState("")
    const [showWizard, setShowWizard] = useState(false)
    const [pendingPartnerSlug, setPendingPartnerSlug] = useState<string | null>(null)
    const [isLoggingIn, setIsLoggingIn] = useState(false)
    const [isRecovering, setIsRecovering] = useState(false)
    const isLoggingInRef = useRef(false)
    const isRecoveringRef = useRef(false)
    const isMountedRef = useRef(true)
    const recoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const nicknameInputRef = useRef<HTMLInputElement>(null)
    const recoverInputRef = useRef<HTMLInputElement>(null)

    // 🆕 Onboarding state
    const { isCompleted: isOnboardingComplete } = useOnboardingStore()

    useEffect(() => {
        isMountedRef.current = true
        return () => {
            isMountedRef.current = false
            if (recoverTimerRef.current !== null) {
                clearTimeout(recoverTimerRef.current)
                recoverTimerRef.current = null
            }
        }
    }, [])

    useEffect(() => {
        /* eslint-disable -- SSR hydration pattern: must set mounted after client render */
        setMounted(true)

        const search = typeof window !== "undefined" ? window.location.search : ""
        try {
            const adoptedPartnerSlug = syncPartnerClaimFromLocation()
            if (adoptedPartnerSlug) {
                setPendingPartnerSlug(adoptedPartnerSlug)
            }

            // 🧭 暫存深層連結，確保登入後導航不丟失
            if (search.includes("trip=")) {
                sessionStorage.setItem("pending_deep_link", search)
            }

            const storedName = localStorage.getItem("user_nickname")
            const storedId = localStorage.getItem("user_uuid")
            if (storedName && storedId && storedId !== "null" && storedId !== "undefined") {
                setNickname(storedName)
                setIsLoggedIn(true)
            }
        } catch {
            // Graceful fallback when web storage is blocked (e.g. Safari Private Mode / sandboxed iframe)
        }
        /* eslint-enable */
    }, [])

    const handleLanguageChange = (nextLang: Language) => {
        if (isLoggingInRef.current || isRecoveringRef.current || nextLang === lang) return
        setLang(nextLang)
    }

    const handleLogin = async () => {
        if (isLoggingInRef.current || isRecoveringRef.current) return
        const sanitizedNickname = normalizeUserInputNickname(nickname)
        if (!sanitizedNickname) { toast.warning(t('landing_please_enter_nickname')); return }

        clearActiveSelection(nicknameInputRef.current)
        isLoggingInRef.current = true
        setIsLoggingIn(true)

        try {
            // 1. 若連線正常，優先透過 ensureValidSession 讓伺服器正規派發合法憑證與使用者 ID (原子帶入初始暱稱，若本機殘留孤兒 UUID 亦一併補登/自癒)
            let uuid = localStorage.getItem("user_uuid")?.trim() || null
            if (uuid === "null" || uuid === "undefined") {
                uuid = null
            }
            const hasCachedToken = Boolean(localStorage.getItem("tabiji_session_token")?.trim())
            if ((!uuid || !hasCachedToken) && navigator.onLine) {
                const hadPreexistingUuid = Boolean(uuid)
                await Promise.resolve(
                    ensureValidSession(false, { initialName: sanitizedNickname })
                ).catch(() => null)
                if (!isMountedRef.current) return
                uuid = localStorage.getItem("user_uuid")?.trim() || null
                if (uuid === "null" || uuid === "undefined") {
                    uuid = null
                }
                // 🛡️ 若原本殘留無效孤兒 UUID 在換票時遭訪客自癒清除，立即補發一次全新建帳請求
                if (hadPreexistingUuid && !uuid && navigator.onLine) {
                    await Promise.resolve(
                        ensureValidSession(false, { initialName: sanitizedNickname })
                    ).catch(() => null)
                    if (!isMountedRef.current) return
                    uuid = localStorage.getItem("user_uuid")?.trim() || null
                    if (uuid === "null" || uuid === "undefined") {
                        uuid = null
                    }
                }
            }

            // 2. 📴 離線防衛降級路徑：完全斷網時本機安全派發離線 UUID，保證 100% 正常進入 AppShell
            if (!uuid) {
                uuid = generateUUID()
                localStorage.setItem("user_uuid", uuid)
            }

            localStorage.setItem("user_nickname", sanitizedNickname)

            // 🆕 Sync nickname to backend database (Nickname <-> RecoveryKey Binding; 五雲過渡期相容保底)
            if (navigator.onLine) {
                try {
                    await usersApi.updateProfile(uuid, { name: sanitizedNickname })
                    debugLog("✅ [Profile] Nickname synced to backend:", sanitizedNickname)
                } catch (err) {
                    // Non-blocking: sync failure shouldn't block login
                    debugWarn("⚠️ [Profile] Failed to sync nickname to backend:", err)
                }
            }

            if (!isMountedRef.current) return

            // 🆕 通知 ChatWidget 用戶已登入
            window.dispatchEvent(new CustomEvent('user-login-state-changed'))

            const performTransition = () => {
                if (!isMountedRef.current) return
                if (!isOnboardingComplete) {
                    setShowWizard(true)
                } else {
                    setIsLoggedIn(true)
                }
            }

            // 🏆 [2026 Native Flow] 使用瀏覽器內置過渡引擎，確保 60FPS 流暢換場
            runViewTransition(performTransition)
        } catch (err) {
            console.error("Login Error", err)
            if (isMountedRef.current) {
                isLoggingInRef.current = false
                setIsLoggingIn(false)
                const message = err instanceof Error && err.message ? err.message : t('landing_login_failed')
                toast.error(message)
            }
        }
    }

    const handleRecover = async () => {
        if (isRecoveringRef.current || isLoggingInRef.current) return

        const cleanCode = recoverCode.trim()
        if (!isValidRecoveryKey(cleanCode)) {
            toast.error(t('landing_invalid_code') || "引繼碼格式不正確")
            return
        }

        clearActiveSelection(recoverInputRef.current)
        isRecoveringRef.current = true
        setIsRecovering(true)

        // 🛡️ Cryptographic account recovery via signed session token
        const toastId = toast.loading(t('landing_verifying_identity'))
        try {
            const session = await restoreAccountWithKey(cleanCode)
            if (!isMountedRef.current) {
                toast.dismiss(toastId)
                return
            }

            // Default nickname fallback
            const fallbackName = nickname || "Traveler"
            let fetchedName = fallbackName
            let fetchedAvatar = ""

            // Call API via usersApi (Unified)
            try {
                const data = await usersApi.getProfile(session.userId)
                if (data.name) fetchedName = data.name
                if (data.avatar_url) fetchedAvatar = data.avatar_url
            } catch (err) {
                debugWarn("Profile fetch failed, using fallback", err)
            }

            if (!isMountedRef.current) {
                toast.dismiss(toastId)
                return
            }

            localStorage.setItem("user_nickname", fetchedName)
            if (fetchedAvatar) {
                localStorage.setItem("user_avatar", fetchedAvatar)
            }

            // 🛡️ 物理四清：引繼換帳號時立即抹除前一階段匿名或殘留的行程狀態 (含 Zustand 持久化快取)
            localStorage.removeItem("active_trip_id")
            localStorage.removeItem("active_trip_title")
            clearPersistedTripSelection()

            // 🔒 設置 5 秒引繼過渡時間鎖，杜絕跨帳號異步加載時之誤判 Toast 警報
            if (typeof window !== "undefined") {
                sessionStorage.setItem("tabiji_identity_transition_lock", Date.now().toString())
            }

            // 🆕 通知 App 身分已切換，觸發 SWR 重新 fetch 行程
            window.dispatchEvent(new CustomEvent('user-login-state-changed'))

            toast.dismiss(toastId)
            toast.success(t('landing_welcome_back', { name: fetchedName }))

            const goToApp = () => {
                if (!isMountedRef.current) return
                runViewTransition(() => setIsLoggedIn(true))
            }

            // 🏆 [2026 Smooth Handoff] 讓成功訊息顯示 0.8秒後，優雅地換場
            recoverTimerRef.current = setTimeout(goToApp, 800)

        } catch (e: unknown) {
            console.error("Recovery Error", e)
            toast.dismiss(toastId)

            if (!isMountedRef.current) return

            const isOffline = typeof navigator !== "undefined" && !navigator.onLine
            if (isOffline) {
                try {
                    // Allow offline recovery for local-first cached operations
                    localStorage.removeItem("tabiji_session_token")
                    localStorage.removeItem("tabiji_pop_token")
                    if (TBJ_REC_REGEX.test(cleanCode)) {
                        localStorage.setItem("user_recovery_key", cleanCode)
                        localStorage.setItem("user_uuid", cleanCode)
                    } else {
                        localStorage.removeItem("user_recovery_key")
                        localStorage.setItem("user_uuid", cleanCode.toLowerCase())
                    }
                    localStorage.setItem("user_nickname", nickname || "Traveler")
                    localStorage.removeItem("active_trip_id")
                    localStorage.removeItem("active_trip_title")
                    clearPersistedTripSelection()
                    if (typeof window !== "undefined") {
                        sessionStorage.setItem("tabiji_identity_transition_lock", Date.now().toString())
                        window.dispatchEvent(new CustomEvent('user-login-state-changed'))
                    }
                    toast.success(t('landing_recovered_offline'))
                    recoverTimerRef.current = setTimeout(() => {
                        if (!isMountedRef.current) return
                        runViewTransition(() => setIsLoggedIn(true))
                    }, 800)
                } catch (offlineErr) {
                    console.error("Offline Recovery Error", offlineErr)
                    if (isMountedRef.current) {
                        isRecoveringRef.current = false
                        setIsRecovering(false)
                        const message = offlineErr instanceof Error && offlineErr.message ? offlineErr.message : t('landing_recover_failed')
                        toast.error(message)
                    }
                }
            } else {
                const message = e instanceof Error && e.message ? e.message : t('landing_verify_failed')
                toast.error(message)
                isRecoveringRef.current = false
                setIsRecovering(false)
            }
        }
    }

    // 🛡️ 徹底消滅未 Hydration 期間的純白屏死鎖，立即給出骨架屏
    if (!mounted) return <AppShellSkeleton />;

    // 🆕 Show welcome wizard overlay
    if (showWizard) {
        return (
            <AnimatePresence>
                <WelcomeWizard onComplete={() => {
                    // 🆕 通知 ChatWidget 用戶已完成登入
                    window.dispatchEvent(new CustomEvent('user-login-state-changed'))
                    setShowWizard(false)
                    setIsLoggedIn(true)
                }} />
            </AnimatePresence>
        )
    }

    if (isLoggedIn) {
        return (
            <ChunkErrorBoundary
                title={t('landing_offline_loading_title')}
                description={t('landing_offline_loading_desc')}
                retryLabel={t('landing_offline_retry')}
            >
                <AppShell />
            </ChunkErrorBoundary>
        )
    }

    const partnerClaimMeta = getPartnerClaimDisplayMeta(pendingPartnerSlug, lang)

    return (
        <div className="min-h-screen bg-stone-50 dark:bg-slate-900 flex flex-col relative">
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute -top-20 -left-20 w-64 h-64 bg-amber-100 dark:bg-amber-900/30 rounded-full blur-3xl opacity-50"></div>
                <div className="absolute top-40 -right-20 w-80 h-80 bg-blue-100 dark:bg-blue-900/30 rounded-full blur-3xl opacity-50"></div>
            </div>

            <div className="absolute top-[calc(max(env(safe-area-inset-top,0px),0px)+0.75rem)] right-4 z-20">
                <LandingLanguageSwitcher
                    lang={lang}
                    onChange={handleLanguageChange}
                    disabled={isLoggingIn || isRecovering}
                    labels={{
                        groupAria: t('landing_lang_switcher_aria'),
                        zhLabel: t('landing_lang_zh'),
                        enLabel: t('landing_lang_en'),
                        switchToZhAria: t('landing_lang_switch_to_zh'),
                        switchToEnAria: t('landing_lang_switch_to_en'),
                    }}
                />
            </div>

            <main className="flex-1 flex flex-col items-center justify-center px-6 pt-[calc(max(env(safe-area-inset-top,0px),0px)+4rem)] pb-24 sm:pb-12 z-10 w-full text-center">
                {/* 品牌人物純線條勾勒立繪 (純粹藝術圖騰 Brand Icon、無水墨底圖、大氣放大、雙主題自適應) */}
                <div className="relative mb-3 flex items-center justify-center shrink">
                    <div
                        className="h-48 sm:h-56 md:h-60 max-h-[28vh] aspect-1630/2546 bg-slate-900 dark:bg-white transition-colors duration-300"
                        style={{
                            aspectRatio: '1630 / 2546',
                            maskImage: 'url(/images/tabiji-person-outline.png?v=3)',
                            WebkitMaskImage: 'url(/images/tabiji-person-outline.png?v=3)',
                            maskSize: 'contain',
                            WebkitMaskSize: 'contain',
                            maskRepeat: 'no-repeat',
                            WebkitMaskRepeat: 'no-repeat',
                            maskPosition: 'center',
                            WebkitMaskPosition: 'center',
                        }}
                        aria-hidden="true"
                    />
                </div>

                {/* 語意化 H1 標題：內部封裝原畫手寫草寫體 tabiji 與紙飛機 (Wordmark) */}
                <h1 className="relative flex items-center justify-center mb-1">
                    <span className="sr-only">Tabiji</span>
                    <div
                        className="h-12 w-48 sm:h-14 sm:w-52 bg-slate-900 dark:bg-white transition-colors duration-300"
                        style={{
                            maskImage: 'url(/images/tabiji-cursive-logo.png)',
                            WebkitMaskImage: 'url(/images/tabiji-cursive-logo.png)',
                            maskSize: 'contain',
                            WebkitMaskSize: 'contain',
                            maskRepeat: 'no-repeat',
                            WebkitMaskRepeat: 'no-repeat',
                            maskPosition: 'center',
                            WebkitMaskPosition: 'center',
                        }}
                        aria-hidden="true"
                    />
                </h1>

                {/* 旅行提案副標題 (優雅清晰品牌標籤) */}
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mb-8 tracking-[0.3em] uppercase font-medium">
                    {t('landing_subtitle')}
                </p>

                <div className={cn("w-full max-w-xs space-y-6", (isLoggingIn || isRecovering) && "select-none")}>

                    {!showRecover ? (
                        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-700">
                            {partnerClaimMeta && (
                                <div
                                    data-testid="partner-claim-welcome-banner"
                                    className="rounded-2xl border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 text-left shadow-sm"
                                >
                                    <p className="text-[11px] font-semibold tracking-wider uppercase text-amber-800 dark:text-amber-300">
                                        {partnerClaimMeta.badgeText}
                                    </p>
                                    <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                                        {partnerClaimMeta.bannerText}
                                    </p>
                                </div>
                            )}
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">{t('landing_nickname_label')}</label>
                                <Input
                                    ref={nicknameInputRef}
                                    placeholder={t('landing_nickname_placeholder')}
                                    className={cn(
                                        "h-14 bg-white dark:bg-slate-800 border-stone-200 dark:border-slate-700 text-lg text-center rounded-2xl shadow-sm focus-visible:ring-slate-900 dark:focus-visible:ring-slate-500 dark:text-white dark:placeholder:text-slate-500",
                                        isLoggingIn && "select-none"
                                    )}
                                    value={nickname}
                                    onChange={(e) => setNickname(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.nativeEvent.isComposing && !isLoggingInRef.current) {
                                            e.preventDefault()
                                            handleLogin()
                                        }
                                    }}
                                    disabled={isLoggingIn}
                                    enterKeyHint="go"
                                    autoComplete="off"
                                />
                            </div>

                            <Button
                                type="button"
                                onClick={handleLogin}
                                disabled={isLoggingIn}
                                aria-busy={isLoggingIn}
                                className={cn(
                                    "w-full h-14 rounded-2xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 shadow-xl shadow-slate-200/50 dark:shadow-black/20 transition-all text-lg font-medium select-none",
                                    !isLoggingIn && "hover:scale-[1.02]"
                                )}
                            >
                                {isLoggingIn ? (
                                    <>
                                        <Loader2 className="size-5 animate-spin shrink-0" />
                                        <span className="truncate">{t('landing_preparing_journey')}</span>
                                    </>
                                ) : (
                                    <>
                                        {t('landing_start_journey')} <ArrowRight className="ml-2 w-5 h-5" />
                                    </>
                                )}
                            </Button>

                            <div className="pt-6">
                                <div className="relative"><div className="absolute inset-0 flex items-center"><span className="w-full border-t border-stone-200 dark:border-slate-700" /></div><div className="relative flex justify-center text-xs uppercase"><span className="bg-stone-50 dark:bg-slate-900 px-2 text-stone-400 dark:text-slate-500">{t('landing_or')}</span></div></div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={isLoggingIn}
                                    className="w-full mt-4 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 select-none"
                                    onClick={() => { if (!isLoggingInRef.current) setShowRecover(true) }}
                                >
                                    <History className="w-4 h-4 mr-2" /> {t('landing_use_recovery')}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-lg border border-stone-100 dark:border-slate-700 animate-in zoom-in-95 duration-300">
                            <div className="text-center mb-4">
                                <div className="w-10 h-10 bg-indigo-50 dark:bg-indigo-900/30 rounded-full flex items-center justify-center mx-auto mb-2"><ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /></div>
                                <h3 className="font-bold text-slate-800 dark:text-white">{t('landing_account_recovery')}</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('landing_enter_uuid')}</p>
                            </div>
                            <Input
                                ref={recoverInputRef}
                                className={cn(
                                    "h-10 text-xs font-mono bg-stone-50 dark:bg-slate-900 dark:border-slate-600 dark:text-white mb-4 text-center",
                                    isRecovering && "select-none"
                                )}
                                placeholder={t('landing_recovery_placeholder')}
                                value={recoverCode}
                                onChange={e => setRecoverCode(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.nativeEvent.isComposing && !isRecoveringRef.current) {
                                        e.preventDefault()
                                        handleRecover()
                                    }
                                }}
                                disabled={isRecovering}
                                enterKeyHint="go"
                            />
                            <div className="flex gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={isRecovering}
                                    className="flex-1 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700 select-none"
                                    onClick={() => { if (!isRecoveringRef.current) setShowRecover(false) }}
                                >
                                    {t('cancel')}
                                </Button>
                                <Button
                                    type="button"
                                    disabled={isRecovering}
                                    aria-busy={isRecovering}
                                    className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white select-none"
                                    onClick={handleRecover}
                                >
                                    {isRecovering ? (
                                        <>
                                            <Loader2 className="size-4 animate-spin shrink-0" />
                                            <span className="truncate">{t('landing_recovering')}</span>
                                        </>
                                    ) : (
                                        t('landing_recover')
                                    )}
                                </Button>
                            </div>
                        </div>
                    )}

                </div>
            </main>

            <footer className="py-6 text-center">
                <p className="text-[10px] text-slate-300 dark:text-slate-600 uppercase tracking-widest">{t('landing_footer_tagline')}</p>
            </footer>
        </div>
    )
}
