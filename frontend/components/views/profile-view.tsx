"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
    LogOut, CreditCard, Edit3, Save, Camera, Trash2, Smartphone, User, Loader2,
    Shield, Copy, Globe, Sparkles, Moon, Sun, Palette, AlertTriangle,
    ChevronDown, ChevronUp, Brain, ChevronRight, ChevronLeft,
    BookOpen, Mail, Check, BellRing, Type, RefreshCw, Bot
} from "lucide-react"
import { rotateAccountRecoveryKey, fetchLatestRecoveryKey } from "@/lib/auth-session"
import { isDefaultPlaceholderNickname, normalizeUserInputNickname, sanitizeEffectiveNickname } from "@/lib/nickname-utils"
import { getSupabaseClient } from "@/lib/supabase"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { TranslationKey } from "@/lib/i18n"
import { cn, openExternalLink } from "@/lib/utils"
import { ZoomableImage } from "@/components/ui/zoomable-image"
import { useHaptic } from "@/lib/hooks"

import { useLanguage } from "@/lib/LanguageContext"
import { SyncEngineControl } from "@/lib/sync-engine"
import { useTheme, ACCENT_COLORS, AccentColor, VALID_FONT_SCALES, FONT_SCALE_TIERS } from "@/lib/ThemeContext"
import { ImageUpload } from "@/components/ui/image-upload"
import { toast } from "sonner"
import {
    Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog"
import { VisuallyHidden } from "@radix-ui/react-visually-hidden"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { debugLog } from "@/lib/debug"
import { usersApi, appApi } from "@/lib/api"
import type { UserPreference } from "@/lib/api"
import { UsageGuideDialog } from "@/components/UsageGuideDialog"
import { UsageGuideContent } from "@/components/UsageGuideContent"
import { getSecureApiKey } from "@/lib/security"
import { usePushNotifications } from "@/lib/hooks/usePushNotifications"
import { AIKeyDialog } from "@/components/ai/ai-key-dialog"
import { MCPConnectorDialog } from "@/components/ai/mcp-connector-dialog"



export function ProfileView({ isActive = true }: { isActive?: boolean } = {}) {
    const pendingRefreshRef = useRef(false)
    const { lang, setLang, t } = useLanguage()
    const zh = lang === 'zh'
    const { isDark, toggleDark, accentColor, setAccentColor, currentTheme, fontScale, setFontScale } = useTheme()
    const haptic = useHaptic()
    const [subView, setSubView] = useState<'main' | 'account' | 'guide'>('main')
    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const mainScrollPosRef = useRef<number>(0)
    const [recoveryKeyDisplay, setRecoveryKeyDisplay] = useState<string>("")
    const [isRotatingKey, setIsRotatingKey] = useState<boolean>(false)

    useEffect(() => {
        if (typeof window === "undefined") return

        const cached = localStorage.getItem("user_recovery_key") || localStorage.getItem("user_uuid") || ""
        if (cached) setRecoveryKeyDisplay(cached)

        // 🛡️ 跨裝置密文保險庫自動對齊
        fetchLatestRecoveryKey().then((latestKey) => {
            if (latestKey) {
                setRecoveryKeyDisplay(latestKey)
            }
        }).catch(() => {})

        // 🔔 監聽全域反應式金鑰變更事件 (由 AppClientLayer 或背景保險庫同步觸發)，0ms 即時更新顯示
        const handleKeyUpdated = (e: Event) => {
            const ce = e as CustomEvent<{ recoveryKey: string }>
            if (ce.detail?.recoveryKey) {
                setRecoveryKeyDisplay(ce.detail.recoveryKey)
            }
        }
        window.addEventListener("tabiji:recovery_key_updated", handleKeyUpdated)

        return () => {
            window.removeEventListener("tabiji:recovery_key_updated", handleKeyUpdated)
        }
    }, [])

    const handleRotateKey = useCallback(async () => {
        const confirmed = window.confirm(zh ? "確定要輪替引繼碼嗎？舊引繼碼將立即作廢，所有既有行程不受影響。" : "Rotate recovery key? Old key will be invalidated. Existing trips are unaffected.")
        if (!confirmed) return
        setIsRotatingKey(true)
        try {
            const newKey = await rotateAccountRecoveryKey()
            setRecoveryKeyDisplay(newKey)
            toast.success(zh ? "已成功換發新引繼碼，舊密鑰已作廢！" : "New recovery key issued. Old key revoked!")

            // 📡 即時向其他已登入裝置廣播新引繼碼
            const currentUuid = localStorage.getItem("user_uuid")
            if (currentUuid) {
                const client = getSupabaseClient()
                if (client) {
                    const channel = client.channel(`user-sync:${currentUuid}`)
                    channel.send({
                        type: "broadcast",
                        event: "CREDENTIAL_ROTATED",
                        payload: { timestamp: Date.now() }
                    }).catch(() => {})
                }
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to rotate key"
            toast.error(msg)
        } finally {
            setIsRotatingKey(false)
        }
    }, [zh])

    // 🎯 導航至子視圖之安全包裝函式（記錄精確捲動位置並切換）
    const navigateToSubView = useCallback((target: 'account' | 'guide') => {
        haptic.selection()
        if (scrollContainerRef.current) {
            mainScrollPosRef.current = scrollContainerRef.current.scrollTop
        }
        setSubView(target)
    }, [haptic])

    // 🎯 滾動位置生命週期調度（防範 AnimatePresence mode="wait" 截斷，進入置頂、返回還原）
    useEffect(() => {
        const container = scrollContainerRef.current
        if (!container) return

        if (subView !== 'main') {
            requestAnimationFrame(() => {
                container.scrollTo({ top: 0, behavior: 'instant' })
            })
        } else {
            let active = true
            const rafId1 = requestAnimationFrame(() => {
                const rafId2 = requestAnimationFrame(() => {
                    if (active && container && mainScrollPosRef.current > 0) {
                        container.scrollTo({ top: mainScrollPosRef.current, behavior: 'instant' })
                    }
                })
                return () => cancelAnimationFrame(rafId2)
            })
            return () => {
                active = false
                cancelAnimationFrame(rafId1)
            }
        }
    }, [subView])
    const [isEditing, setIsEditing] = useState(false)
    const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false)
    const [mcpDialogOpen, setMcpDialogOpen] = useState(false)
    const [memoryToDelete, setMemoryToDelete] = useState<UserPreference | null>(null)
    const [isDeletingMemory, setIsDeletingMemory] = useState(false)
    const [hasApiKey, setHasApiKey] = useState(false)
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
    const [deleteConfirmText, setDeleteConfirmText] = useState("")
    const [isDeleting, setIsDeleting] = useState(false)
    const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false)
    const [usageGuideOpen, setUsageGuideOpen] = useState(false)
    const [pushGuideOpen, setPushGuideOpen] = useState(false)

    // 🆕 捐贈功能 state（僅儲存百分比，不接觸原始台幣金額）
    const [donationPercentage, setDonationPercentage] = useState<number | null>(null)
    const [isDonationLoading, setIsDonationLoading] = useState(true)
    const [showDonation, setShowDonation] = useState(true)
    const [donationExpanded, setDonationExpanded] = useState(false)
    const donationReqSeqRef = useRef(0)
    const profileReqSeqRef = useRef(0)
    const isEditingRef = useRef(false)
    const isMountedRef = useRef(true)

    // 🆕 POI 推薦偏好設定
    const [poiPreferences, setPoiPreferences] = useState({
        prefer_rating: true,
        prefer_distance: false,
        prefer_price: false
    })

    const [profile, setProfile] = useState({
        nickname: "Traveler",
        avatarUrl: "",
        email: "",
        bio: "Explorer"
    })

    // 🧠 AI Adaptive Memory Preferences
    const [preferences, setPreferences] = useState<UserPreference[]>([])
    const [isLoadPrefs, setIsLoadPrefs] = useState(false)
    const [memoryExpanded, setMemoryExpanded] = useState(false)
    const [contactDialogOpen, setContactDialogOpen] = useState(false)
    const [copied, setCopied] = useState(false)
 // 🧠 AI 記憶展開狀態

    // 🔔 推播通知狀態
    const { permissionState, isSubscribed, subscribe, unsubscribe, isSupported, isLoading: isPushLoading } = usePushNotifications()

    useEffect(() => {
        isEditingRef.current = isEditing
    }, [isEditing])

    const fetchProfileData = useCallback(async () => {
        const reqSeq = ++profileReqSeqRef.current
        const userId = localStorage.getItem("user_uuid")
        const name = localStorage.getItem("user_nickname")
        const avatar = localStorage.getItem("user_avatar")

        // 1. Load from cache first (Optimistic — 編輯中絕不覆寫草稿)
        const safeCachedName = normalizeUserInputNickname(name) || "Traveler"
        if (isMountedRef.current) {
            setProfile(prev => ({
                ...prev,
                nickname: isEditingRef.current ? prev.nickname : safeCachedName,
                avatarUrl: avatar || ""
            }))
        }

        // 2. Fetch from API (Single Source of Truth)
        if (userId) {
            usersApi.getProfile(userId)
                .then(data => {
                    if (!isMountedRef.current || reqSeq !== profileReqSeqRef.current) return
                    if (localStorage.getItem("user_uuid") !== userId) return

                    const rawServerName = typeof data.name === "string" ? data.name.trim() : ""
                    const sanitizedServerRealName = sanitizeEffectiveNickname(rawServerName)
                    const isPlaceholderTraveler =
                        !sanitizedServerRealName &&
                        Boolean(rawServerName) &&
                        isDefaultPlaceholderNickname(rawServerName) &&
                        /traveler/i.test(rawServerName)
                    const localName = localStorage.getItem("user_nickname")
                    const hasValidLocalRealName = !isDefaultPlaceholderNickname(localName)
                    const shouldApplyServerName =
                        !isEditingRef.current &&
                        (Boolean(sanitizedServerRealName) || (isPlaceholderTraveler && !hasValidLocalRealName))
                    const resolvedServerName = sanitizedServerRealName ?? "Traveler"

                    setProfile(prev => ({
                        ...prev,
                        nickname: shouldApplyServerName ? resolvedServerName : prev.nickname,
                        avatarUrl: data.avatar_url || prev.avatarUrl
                    }))
                    // Sync cache (🛡️ 禁止以後端預設佔位名覆蓋本機有效真名，且編輯中或過期請求不覆寫)
                    if (shouldApplyServerName) localStorage.setItem("user_nickname", resolvedServerName)
                    if (data.avatar_url) localStorage.setItem("user_avatar", data.avatar_url)
                })
                .catch(err => {
                    if (isMountedRef.current && reqSeq === profileReqSeqRef.current) {
                        console.error("Failed to fetch profile:", err)
                    }
                })

            // 🧠 載入 AI 記憶偏好
            if (isMountedRef.current) setIsLoadPrefs(true)
            usersApi.getPreferences(userId)
                .then(data => {
                    if (
                        isMountedRef.current &&
                        reqSeq === profileReqSeqRef.current &&
                        localStorage.getItem("user_uuid") === userId
                    ) {
                        setPreferences(data)
                    }
                })
                .catch(err => console.error("Failed to load preferences:", err))
                .finally(() => {
                    if (isMountedRef.current && reqSeq === profileReqSeqRef.current) {
                        setIsLoadPrefs(false)
                    }
                })
        }
    }, [])

    useEffect(() => {
        isMountedRef.current = true
        let effectActive = true
        let authRevalidateTimer: ReturnType<typeof setTimeout> | null = null
        void fetchProfileData()

        // Check keys & listen for updates
        const updateKeyStatus = () => {
            const secureKey = getSecureApiKey()
            if (effectActive && isMountedRef.current) {
                setHasApiKey(!!secureKey)
            }
        }
        updateKeyStatus()
        window.addEventListener("apiKeyUpdated", updateKeyStatus)

        // 🛡️ 監聽金鑰更新/重認證完成事件，延遲 300ms 自動刷新 Profile 與偏好
        const handleAuthRevalidated = () => {
            if (authRevalidateTimer !== null) clearTimeout(authRevalidateTimer)
            authRevalidateTimer = setTimeout(() => {
                authRevalidateTimer = null
                if (effectActive && isMountedRef.current) void fetchProfileData()
            }, 300)
        }
        window.addEventListener("tabiji:recovery_key_updated", handleAuthRevalidated)

        // 🆕 載入 POI 偏好設定
        const savedPoiPrefs = localStorage.getItem("poi_preferences")
        if (savedPoiPrefs && effectActive && isMountedRef.current) {
            try {
                setPoiPreferences(JSON.parse(savedPoiPrefs))
            } catch { /* ignore */ }
        }

        return () => {
            effectActive = false
            if (authRevalidateTimer !== null) {
                clearTimeout(authRevalidateTimer)
                authRevalidateTimer = null
            }
            window.removeEventListener("apiKeyUpdated", updateKeyStatus)
            window.removeEventListener("tabiji:recovery_key_updated", handleAuthRevalidated)
        }
    }, [zh, fetchProfileData])

    // 🆕 捐贈進度讀取（Fail-Closed：失敗、離線、無設定或當月已關閉皆整張隱藏，絕不顯示假 0% 或殘留舊值）
    const refreshDonationProgress = useCallback(async () => {
        const reqSeq = ++donationReqSeqRef.current
        const dismissedMonth = localStorage.getItem('donation_dismissed')
        const currentMonth = new Date().toISOString().slice(0, 7)

        if (dismissedMonth === currentMonth) {
            setShowDonation(false)
            setDonationPercentage(null)
            setIsDonationLoading(false)
            return
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setShowDonation(false)
            setDonationPercentage(null)
            setIsDonationLoading(false)
            return
        }

        setShowDonation(true)
        setIsDonationLoading(true)

        try {
            const data = await appApi.getDonationProgress()
            if (!isMountedRef.current || reqSeq !== donationReqSeqRef.current) return

            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                setDonationPercentage(null)
                setShowDonation(false)
                return
            }

            if (
                !data ||
                data.available !== true ||
                typeof data.percentage !== 'number' ||
                !Number.isFinite(data.percentage)
            ) {
                setDonationPercentage(null)
                setShowDonation(false)
                return
            }

            // 自動月份重置：如果是新的月份，百分比歸 0%
            const storedMonth = data.month
            const nowMonth = new Date().toISOString().slice(0, 7)
            if (storedMonth && storedMonth !== nowMonth) {
                setDonationPercentage(0)
            } else {
                setDonationPercentage(Math.min(Math.max(data.percentage, 0), 120))
            }
            setShowDonation(true)
        } catch (err) {
            if (isMountedRef.current && reqSeq === donationReqSeqRef.current) {
                debugLog('[Donation] Failed to fetch progress:', err)
                setDonationPercentage(null)
                setShowDonation(false)
            }
        } finally {
            if (isMountedRef.current && reqSeq === donationReqSeqRef.current) {
                setIsDonationLoading(false)
            }
        }
    }, [])

    // 🆕 2026: Scoped active-view refresh event listener (with hidden-tab dirty-flag)
    useEffect(() => {
        const executeRefresh = () => {
            console.log("🔄 ProfileView: Global refresh triggered via Tab Hub")
            void fetchProfileData()
            void refreshDonationProgress()
        }
        if (isActive && pendingRefreshRef.current) {
            pendingRefreshRef.current = false
            executeRefresh()
        }
        const handleRefresh = (e: Event) => {
            const target = (e as CustomEvent<{ target?: string }>)?.detail?.target
            if (target && target !== "profile") return
            if (!isActive) {
                pendingRefreshRef.current = true
                return
            }
            executeRefresh()
        }
        window.addEventListener('refresh-active-view', handleRefresh)
        return () => window.removeEventListener('refresh-active-view', handleRefresh)
    }, [isActive, fetchProfileData, refreshDonationProgress])

    useEffect(() => {
        isMountedRef.current = true
        const handleOffline = () => {
            donationReqSeqRef.current += 1
            if (!isMountedRef.current) return
            setDonationPercentage(null)
            setShowDonation(false)
            setIsDonationLoading(false)
        }
        const handleOnline = () => {
            void refreshDonationProgress()
        }

        window.addEventListener('offline', handleOffline)
        window.addEventListener('online', handleOnline)
        void refreshDonationProgress()

        return () => {
            isMountedRef.current = false
            window.removeEventListener('offline', handleOffline)
            window.removeEventListener('online', handleOnline)
        }
    }, [refreshDonationProgress])

    const handleSaveProfile = async () => {
        const userId = localStorage.getItem("user_uuid")
        if (!userId) {
            toast.error(t('profile_user_not_found'))
            return
        }

        const nextNickname = normalizeUserInputNickname(profile.nickname)
        if (!nextNickname) {
            toast.warning(t('landing_please_enter_nickname'))
            return
        }

        const previousNickname = normalizeUserInputNickname(localStorage.getItem("user_nickname")) || "Traveler"
        // 🛡️ 作廢所有在途舊版 getProfile 請求，杜絕慢速舊回應覆蓋剛儲存的新暱稱
        profileReqSeqRef.current += 1
        isEditingRef.current = false

        try {
            // Optimistic update
            localStorage.setItem("user_nickname", nextNickname)
            setProfile(prev => ({ ...prev, nickname: nextNickname }))
            setIsEditing(false)

            // API update
            await usersApi.updateProfile(userId, { name: nextNickname })
            toast.success(t('profile_updated'))
        } catch (error) {
            console.error(error)
            // Rollback (僅於帳號未切換時回滾 localStorage，元件未卸載時回滾 UI)
            if (localStorage.getItem("user_uuid") === userId) {
                localStorage.setItem("user_nickname", previousNickname)
            }
            if (isMountedRef.current && localStorage.getItem("user_uuid") === userId) {
                setProfile(prev => ({ ...prev, nickname: previousNickname }))
            }
            toast.error(error instanceof Error ? error.message : "Failed to update profile on server")
        }
    }

    const handleConfirmDeleteMemory = async () => {
        if (!memoryToDelete) return
        
        const userId = localStorage.getItem("user_uuid")
        if (!userId) return

        setIsDeletingMemory(true)
        try {
            await usersApi.deletePreference(userId, memoryToDelete.id)
            setPreferences(prev => prev.filter(p => p.id !== memoryToDelete.id))
            toast.success(t('update_success'))
            setMemoryToDelete(null)
        } catch {
            toast.error(t('profile_delete_failed'))
        } finally {
            setIsDeletingMemory(false)
        }
    }

    const handleRemoveAvatar = async () => {
        if (!confirm("Remove avatar?")) return
        const userId = localStorage.getItem("user_uuid")

        setProfile(prev => ({ ...prev, avatarUrl: "" }))
        localStorage.removeItem("user_avatar")

        if (userId) {
            try {
                await usersApi.updateProfile(userId, { avatar_url: "" }) // Send empty string to clear
            } catch (err) {
                console.error("Failed to remove avatar on server:", err)
            }
        }
    }

    const handleAvatarChange = async (url: string) => {
        const userId = localStorage.getItem("user_uuid")

        setProfile(prev => ({ ...prev, avatarUrl: url }))
        if (url) {
            localStorage.setItem("user_avatar", url)
        } else {
            localStorage.removeItem("user_avatar")
        }

        if (userId) {
            try {
                await usersApi.updateProfile(userId, { avatar_url: url })
            } catch (err) {
                console.error("Failed to update avatar on server:", err)
                toast.error("Failed to sync avatar")
            }
        }
    }

    const handleLogout = () => {
        const warnMessage = zh
            ? "⚠️ 確定要登出嗎？\n\n注意：若您有尚未同步至雲端的本機離線行程，登出將清除本機暫存且無法復原！請確認已備份您的引繼碼。"
            : "⚠️ Are you sure you want to logout?\n\nWarning: Any unsynced offline trips will be cleared. Please ensure you have backed up your recovery key.";
        if (confirm(warnMessage)) {
            localStorage.clear()
            window.location.reload()
        }
    }

    const handleClearCache = () => {
        if (confirm("This will clear all app cache. Continue?")) {
            // 🛡️ 清快取時保留引繼碼、使用者識別與憑證，避免單機誤清除後永久鎖死
            const PRESERVED_KEYS = [
                "user_uuid",
                "user_recovery_key",
                "tabiji_session_token",
                "tabiji_pop_token",
                "user_nickname",
                "user_avatar",
            ]
            const preserved: Record<string, string> = {}
            for (const key of PRESERVED_KEYS) {
                const val = localStorage.getItem(key)
                if (val !== null) preserved[key] = val
            }
            localStorage.clear()
            for (const [key, val] of Object.entries(preserved)) {
                localStorage.setItem(key, val)
            }
            window.location.reload()
        }
    }

    const OFFICIAL_CONTACT_EMAIL = "contact@tabijiapp.com"

    const handleCopyEmail = async () => {
        try {
            await navigator.clipboard.writeText(OFFICIAL_CONTACT_EMAIL)
            setCopied(true)
            toast.success(zh ? "已複製信箱！" : "Email copied!")
            setTimeout(() => setCopied(false), 2000)
        } catch {
            toast.error(zh ? "無法複製，請手動輸入" : "Failed to copy")
        }
    }

    const handleWriteEmail = (e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        
        // 🚀 GMAIL DIRECT COMPOSE: Bypasses system-level mailto issues
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${OFFICIAL_CONTACT_EMAIL}`
        openExternalLink(gmailUrl)
    }

    const handleDeleteAllData = async () => {
        if (deleteConfirmText !== "DELETE") {
            toast.error(t('profile_type_delete'))
            return
        }
        setIsDeleting(true)
        try {
            const userId = localStorage.getItem("user_uuid")
            if (!userId) throw new Error(t('profile_user_not_found'))

            const data = await usersApi.deleteUserData(userId)
            toast.success(zh ? `已刪除 ${data.deleted?.trips || 0} 個行程、${data.deleted?.expenses || 0} 筆消費` : `Deleted ${data.deleted?.trips || 0} trips and ${data.deleted?.expenses || 0} expenses`)

            // 清除 localStorage 並重新載入
            localStorage.clear()
            window.location.reload()
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : t('profile_delete_failed'))
        } finally {
            setIsDeleting(false)
            setDeleteDialogOpen(false)
            setDeleteConfirmText("")
        }
    }

    return (
        <div ref={scrollContainerRef} className="h-full bg-[#F6F5EE] dark:bg-[#121A18] overflow-y-auto overflow-x-hidden overscroll-y-contain overscroll-x-none relative">
            <AnimatePresence mode="wait" initial={false}>
                {subView === 'main' ? (
                    <motion.div
                        key="profile-main"
                        initial={{ opacity: 0, x: -16 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -16 }}
                        transition={{ duration: 0.2 }}
                        className="min-h-screen pb-32 bg-[#F6F5EE] dark:bg-[#121A18]"
                    >
                        <div className={cn("h-48 relative overflow-hidden bg-linear-to-br", currentTheme.gradient)}>
                            <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1480796927426-f609979314bd?q=80&w=2000&auto=format&fit=crop')] bg-cover bg-center opacity-30"></div>
                            <div className="absolute inset-0 bg-linear-to-b from-transparent to-[#F6F5EE]/90 dark:to-[#121A18]/90"></div>
                        </div>

                        <div className="w-full max-w-4xl lg:max-w-5xl mx-auto px-5 sm:px-8">
                            {/* Avatar & Profile Hero */}
                            <div className="relative -mt-20">
                                <div className="flex flex-col items-center gap-5">
                                    {/* Avatar Wrapper */}
                                    <div className="relative group">
                                        {/* Avatar Display - 點擊可預覽 */}
                                        <div
                                            className="relative w-28 h-28 border-4 border-white dark:border-[#1E2927] shadow-xl bg-white dark:bg-[#1E2927] rounded-full overflow-hidden cursor-pointer hover:ring-4 hover:ring-[#0B3026]/10 dark:hover:ring-white/10 transition-all duration-300"
                                            onClick={() => profile.avatarUrl && setAvatarPreviewOpen(true)}
                                        >
                                            <Avatar className="w-full h-full">
                                                <AvatarImage src={profile.avatarUrl || undefined} className="object-cover" />
                                                <AvatarFallback className="bg-[#0B3026]/5 dark:bg-white/5 text-[#0B3026] dark:text-white text-3xl font-bold flex items-center justify-center w-full h-full">
                                                    {profile.nickname.slice(0, 1).toUpperCase()}
                                                </AvatarFallback>
                                            </Avatar>
                                        </div>
                                    </div>

                                    {/* 🆕 Action Row: 按鈕移至下方，日系極簡風格 (Icon Only) */}
                                    <div className="flex items-center gap-4">
                                        {/* Upload Button - Icon Only */}
                                        <ImageUpload
                                            value=""
                                            onChange={handleAvatarChange}
                                            folder="ryan_travel/avatars"
                                            icon={
                                                <div
                                                    className="w-11 h-11 rounded-full bg-white dark:bg-[#1E2927] border border-[#0B3026]/10 dark:border-white/10 shadow-xs flex items-center justify-center hover:bg-[#0B3026]/5 dark:hover:bg-white/5 active:scale-95 transition-all group cursor-pointer"
                                                    title={t('profile_switch_avatar')}
                                                >
                                                    <Camera className="w-5 h-5 text-[#0B3026]/60 dark:text-[#88A29A] group-hover:text-[#1E2927] dark:group-hover:text-[#E5EBEA] transition-colors" />
                                                </div>
                                            }
                                            showPreview={false} // Custom trigger
                                        />

                                        {/* Remove Button - Icon Only */}
                                        {profile.avatarUrl && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); handleRemoveAvatar(); }}
                                                className="w-11 h-11 rounded-full bg-white dark:bg-[#1E2927] border border-[#0B3026]/10 dark:border-white/10 shadow-xs flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/30 hover:border-red-200 dark:hover:border-red-900/50 active:scale-95 transition-all group cursor-pointer"
                                                title={t('profile_preview')}
                                            >
                                                <Trash2 className="w-5 h-5 text-[#0B3026]/60 dark:text-[#88A29A] group-hover:text-red-500 transition-colors" />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* 頭像全螢幕預覽 (使用 ZoomableImage) */}
                                <Dialog open={avatarPreviewOpen} onOpenChange={setAvatarPreviewOpen}>
                                    <DialogContent className="max-w-[90vw] max-h-[90vh] p-0 bg-black/90 border-0 flex items-center justify-center">
                                        <VisuallyHidden>
                                            <DialogTitle>{t('profile_preview')}</DialogTitle>
                                            <DialogDescription>{t('profile_preview_desc')}</DialogDescription>
                                        </VisuallyHidden>
                                        {profile.avatarUrl && (
                                            <div className="relative w-full h-[80vh]">
                                                <ZoomableImage
                                                    src={profile.avatarUrl}
                                                    alt="Avatar Preview"
                                                    onClose={() => setAvatarPreviewOpen(false)}
                                                />
                                            </div>
                                        )}
                                    </DialogContent>
                                </Dialog>

                                <div className="mt-4 text-center space-y-1 w-full flex flex-col items-center">
                                    {isEditing ? (
                                        <div className="flex flex-col items-center gap-3 w-full max-w-70">
                                            <Input
                                                value={profile.nickname}
                                                onChange={e => setProfile({ ...profile, nickname: e.target.value })}
                                                className="text-center font-bold text-xl h-12 bg-white dark:bg-[#1E2927] border-[#0B3026]/10 dark:border-white/10 text-[#1E2927] dark:text-[#E5EBEA] rounded-2xl shadow-xs focus-visible:ring-[#0B3026]"
                                                placeholder="Enter nickname"
                                            />
                                            <div className="flex gap-2 w-full">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="flex-1 h-11 rounded-xl border-[#0B3026]/10 dark:border-white/10"
                                                    onClick={() => {
                                                        isEditingRef.current = false
                                                        setProfile(prev => ({
                                                            ...prev,
                                                            nickname: normalizeUserInputNickname(localStorage.getItem("user_nickname")) || "Traveler"
                                                        }))
                                                        setIsEditing(false)
                                                    }}
                                                >
                                                    Cancel
                                                </Button>
                                                <Button size="sm" className="flex-1 h-11 bg-[#0B3026] text-white dark:bg-white dark:text-[#121A18] rounded-xl shadow-md hover:bg-[#164E40]" onClick={handleSaveProfile}>
                                                    <Save className="w-4 h-4 mr-2" /> Save
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <h2 className="text-2xl font-bold text-[#1E2927] dark:text-[#E5EBEA] flex items-center justify-center gap-2 group">
                                                {profile.nickname}
                                                <button
                                                    onClick={() => {
                                                        isEditingRef.current = true
                                                        setIsEditing(true)
                                                    }}
                                                    className="p-1.5 bg-white/80 hover:bg-white dark:bg-[#1E2927]/80 dark:hover:bg-[#1E2927] rounded-full transition-all shadow-2xs border border-[#0B3026]/10 dark:border-white/10 -mr-8 cursor-pointer"
                                                    title={t('profile_edit_tooltip')}
                                                >
                                                    <Edit3 className="w-4 h-4 text-[#0B3026]/60 dark:text-[#88A29A]" />
                                                </button>
                                            </h2>
                                            <p className="text-xs text-[#0B3026]/60 dark:text-[#88A29A] font-semibold tracking-wider uppercase">{t('rank_explorer')}</p>
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* Cards Stack */}
                            <div className="space-y-6 mt-6">
                                {/* 🆕 捐贈區塊 - 藥學系治療窗口版 (Tabiji Paper Card) */}
                                {showDonation && (() => {
                                    if (isDonationLoading) {
                                        return (
                                            <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl p-5 shadow-xs border border-[#0B3026]/10 dark:border-white/10 relative overflow-hidden">
                                                <div className="flex items-center justify-between mb-4">
                                                    <Skeleton className="h-5 w-24 bg-[#0B3026]/10 dark:bg-white/10" />
                                                    <Skeleton className="h-5 w-16 rounded-full bg-[#0B3026]/10 dark:bg-white/10" />
                                                </div>
                                                <Skeleton className="h-3 w-40 mb-6 bg-[#0B3026]/10 dark:bg-white/10" />
                                                <div className="mb-4">
                                                    <Skeleton className="h-6 w-full rounded-full bg-[#0B3026]/10 dark:bg-white/10" />
                                                    <div className="flex justify-between mt-2 px-1">
                                                        <Skeleton className="h-2 w-4 bg-[#0B3026]/10 dark:bg-white/10" />
                                                        <Skeleton className="h-2 w-4 bg-[#0B3026]/10 dark:bg-white/10" />
                                                        <Skeleton className="h-2 w-4 bg-[#0B3026]/10 dark:bg-white/10" />
                                                        <Skeleton className="h-2 w-4 bg-[#0B3026]/10 dark:bg-white/10" />
                                                        <Skeleton className="h-2 w-4 bg-[#0B3026]/10 dark:bg-white/10" />
                                                    </div>
                                                </div>
                                                <div className="flex justify-between items-end mb-4">
                                                    <Skeleton className="h-3 w-16 bg-[#0B3026]/10 dark:bg-white/10" />
                                                    <Skeleton className="h-6 w-14 bg-[#0B3026]/10 dark:bg-white/10" />
                                                </div>
                                                <div className="space-y-2 mb-4">
                                                    <Skeleton className="h-2 w-1/2 bg-[#0B3026]/10 dark:bg-white/10" />
                                                    <Skeleton className="h-2 w-2/3 bg-[#0B3026]/10 dark:bg-white/10" />
                                                </div>
                                                <Skeleton className="h-10 w-full rounded-xl bg-[#0B3026]/10 dark:bg-white/10" />
                                            </div>
                                        )
                                    }

                                    if (donationPercentage === null) {
                                        return null
                                    }

                                    const percentage = Math.min(Math.max(donationPercentage, 0), 120)

                                    const getTherapeuticStatus = () => {
                                        if (percentage < 30) return {
                                            zone: 'ineffective',
                                            label: t('profile_donation_status_low'),
                                            labelBg: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20',
                                            message: t('profile_donation_msg_low'),
                                            emoji: '😵'
                                        }
                                        if (percentage < 80) return {
                                            zone: 'therapeutic',
                                            label: t('profile_donation_status_ok'),
                                            labelBg: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20',
                                            message: t('profile_donation_msg_ok'),
                                            emoji: '😊'
                                        }
                                        return {
                                            zone: 'toxic',
                                            label: t('profile_donation_status_high'),
                                            labelBg: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20',
                                            message: t('profile_donation_msg_high'),
                                            emoji: '🤩'
                                        }
                                    }

                                    const status = getTherapeuticStatus()

                                    const milestones = [
                                        { percent: 0, label: t('profile_donation_milestone_1'), desc: t('profile_donation_milestone_1_desc') },
                                        { percent: 25, label: t('profile_donation_milestone_2'), desc: t('profile_donation_milestone_2_desc') },
                                        { percent: 50, label: t('profile_donation_milestone_3'), desc: t('profile_donation_milestone_3_desc') },
                                        { percent: 75, label: t('profile_donation_milestone_4'), desc: t('profile_donation_milestone_4_desc') },
                                        { percent: 100, label: t('profile_donation_milestone_5'), desc: t('profile_donation_milestone_5_desc') }
                                    ]

                                    return (
                                        <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl p-5 shadow-xs border border-[#0B3026]/10 dark:border-white/10 relative overflow-hidden transition-all">
                                            <div className="absolute top-0 right-0 p-3 opacity-15 pointer-events-none select-none">
                                                <span className="text-5xl">{status.emoji}</span>
                                            </div>

                                            <div className="flex items-center justify-between mb-2">
                                                <h3 className="text-sm font-bold text-[#1E2927] dark:text-[#E5EBEA] flex items-center gap-2">
                                                    {t('profile_donation_monitor')}
                                                </h3>
                                                <span className={cn(
                                                    "text-[10px] px-2.5 py-1 rounded-full font-bold",
                                                    status.labelBg
                                                )}>
                                                    {status.label}
                                                </span>
                                            </div>

                                            <p className="text-xs text-[#0B3026]/70 dark:text-[#88A29A] mb-4 leading-relaxed">
                                                {status.message}
                                            </p>

                                            <div className="mb-4">
                                                <div className="relative h-6">
                                                    <div className="absolute inset-0 rounded-full overflow-hidden bg-[#0B3026]/8 dark:bg-white/8 border border-[#0B3026]/10 dark:border-white/10">
                                                        <div className="absolute inset-0 flex">
                                                            <div className="w-[25%] border-r border-[#0B3026]/10 dark:border-white/10" />
                                                            <div className="w-[25%] border-r border-[#0B3026]/10 dark:border-white/10" />
                                                            <div className="w-[25%] border-r border-[#0B3026]/10 dark:border-white/10" />
                                                            <div className="flex-1" />
                                                        </div>

                                                        <div
                                                            className="absolute inset-y-0 left-0 rounded-full transition-all duration-1000 ease-out"
                                                            style={{
                                                                width: `${Math.min(percentage, 100)}%`,
                                                                background: 'linear-gradient(90deg, #E56E25 0%, #F59E0B 100%)',
                                                                boxShadow: '0 0 10px rgba(229, 110, 37, 0.4)'
                                                            }}
                                                        />
                                                    </div>

                                                    {milestones.map((m) => {
                                                        const isAchieved = percentage >= m.percent
                                                        let bgStyle = {}

                                                        if (isAchieved) {
                                                            if (m.percent === 0) bgStyle = { background: 'transparent' }
                                                            else if (m.percent === 25) bgStyle = { background: 'conic-gradient(#E56E25 90deg, transparent 0)' }
                                                            else if (m.percent === 50) bgStyle = { background: 'conic-gradient(#E56E25 180deg, transparent 0)' }
                                                            else if (m.percent === 75) bgStyle = { background: 'conic-gradient(#E56E25 270deg, transparent 0)' }
                                                            else bgStyle = { background: '#E56E25' }
                                                        } else {
                                                            bgStyle = { background: 'transparent' }
                                                        }

                                                        let leftPos = `${m.percent}%`
                                                        if (m.percent === 0) leftPos = '6px'
                                                        else if (m.percent === 100) leftPos = 'calc(100% - 6px)'

                                                        return (
                                                            <Popover key={m.percent}>
                                                                <PopoverTrigger asChild>
                                                                    <div
                                                                        className={cn(
                                                                            "absolute top-[60%] -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white dark:border-[#1E2927] transition-all cursor-pointer z-10",
                                                                            isAchieved && m.percent !== 0 ? "shadow-md" : ""
                                                                        )}
                                                                        style={{
                                                                            left: leftPos,
                                                                            transform: 'translate(-50%, -50%)',
                                                                            ...bgStyle
                                                                        }}
                                                                    />
                                                                </PopoverTrigger>
                                                                <PopoverContent side="top" className="w-auto p-2 text-xs bg-white/95 dark:bg-[#1E2927]/95 backdrop-blur-md border border-[#0B3026]/10 dark:border-white/10 shadow-lg">
                                                                    <div className="font-semibold text-[#1E2927] dark:text-[#E5EBEA]">{m.label}</div>
                                                                    <div className="text-[#0B3026]/70 dark:text-[#88A29A] text-[10px]">{m.desc}</div>
                                                                </PopoverContent>
                                                            </Popover>
                                                        )
                                                    })}
                                                </div>

                                                <div className="relative mt-1 text-[9px] text-[#0B3026]/50 dark:text-white/50 h-4">
                                                    <span className="absolute left-0">0%</span>
                                                    <span className={cn("absolute", percentage >= 25 ? "text-[#E56E25] font-bold" : "")} style={{ left: '25%', transform: 'translateX(-50%)' }}>25%</span>
                                                    <span className={cn("absolute", percentage >= 50 ? "text-[#E56E25] font-bold" : "")} style={{ left: '50%', transform: 'translateX(-50%)' }}>50%</span>
                                                    <span className={cn("absolute", percentage >= 75 ? "text-[#E56E25] font-bold" : "")} style={{ left: '75%', transform: 'translateX(-50%)' }}>75%</span>
                                                    <span className={cn("absolute right-0", percentage >= 100 ? "text-[#E56E25] font-bold" : "")}>100%</span>
                                                </div>
                                            </div>

                                            {(() => {
                                                const displayPercentage = percentage > 0 && percentage < 1
                                                    ? percentage.toFixed(1)
                                                    : Math.floor(percentage);
                                                return (
                                                    <div className="flex justify-between items-end text-xs text-[#0B3026]/70 dark:text-[#88A29A] mb-3">
                                                        <span className="mb-1">{t('profile_accumulator')}</span>
                                                        <div
                                                            className="text-right flex items-baseline justify-end"
                                                            aria-label={`${t('profile_accumulator')}: ${displayPercentage}%`}
                                                        >
                                                            <span className="text-lg font-bold text-[#E56E25] dark:text-[#E56E25]">
                                                                {displayPercentage}%
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })()}

                                            <div className="text-[10px] text-[#0B3026]/70 dark:text-[#88A29A] mb-3 space-y-1">
                                                {percentage >= 0 && (
                                                    <div>
                                                        ✅ {percentage < 25 ? (percentage < 1 && percentage > 0 ? percentage.toFixed(1) : Math.floor(percentage)) : 0}% - {t('profile_donation_milestone_1')}
                                                    </div>
                                                )}
                                                {percentage >= 25 && (
                                                    <div>
                                                        ✅ {percentage < 50 ? Math.floor(percentage) : 25}% - {t('profile_donation_milestone_2')}
                                                    </div>
                                                )}
                                                {percentage >= 50 && (
                                                    <div>
                                                        ✅ {percentage < 75 ? Math.floor(percentage) : 50}% - {t('profile_donation_milestone_3')}
                                                    </div>
                                                )}
                                                {percentage >= 75 && (
                                                    <div>
                                                        ✅ {percentage < 100 ? Math.floor(percentage) : 75}% - {t('profile_donation_milestone_4')}
                                                    </div>
                                                )}
                                                {percentage >= 100 && <div>🔓 100% - {t('profile_donation_milestone_5')}</div>}
                                            </div>

                                            <button
                                                onClick={() => setDonationExpanded(!donationExpanded)}
                                                className="w-full bg-[#0B3026]/5 hover:bg-[#0B3026]/10 dark:bg-white/5 dark:hover:bg-white/10 rounded-xl p-2.5 flex items-center justify-center gap-2 text-xs font-semibold text-[#1E2927] dark:text-[#E5EBEA] transition-all border border-[#0B3026]/10 dark:border-white/10 cursor-pointer"
                                            >
                                                {donationExpanded ? (
                                                    <>{t('profile_donation_qr_collapse')} <ChevronUp className="w-4 h-4" /></>
                                                ) : (
                                                    <>{t('profile_donation_qr_expand')} <ChevronDown className="w-4 h-4" /></>
                                                )}
                                            </button>

                                            {donationExpanded && (
                                                <div className="bg-[#F6F5EE]/80 dark:bg-[#121A18]/80 rounded-xl p-4 text-center mt-3 border border-[#0B3026]/10 dark:border-white/10">
                                                    <Image
                                                        src="/donation-qr.png"
                                                        alt="Donation QR Code"
                                                        width={180}
                                                        height={180}
                                                        className="mx-auto rounded-lg shadow-sm"
                                                    />
                                                    <p className="text-xs text-[#0B3026]/70 dark:text-[#88A29A] mt-2 mb-3">
                                                        {t('profile_donation_scan_hint')}
                                                    </p>

                                                    <div className="text-left bg-white dark:bg-[#1E2927] p-3 rounded-xl border border-[#0B3026]/10 dark:border-white/10 mb-3 shadow-2xs">
                                                        <h4 className="text-xs font-bold text-[#1E2927] dark:text-[#E5EBEA] mb-1 flex items-center gap-1.5">
                                                            <Smartphone className="w-3.5 h-3.5 text-[#E56E25]" />
                                                            {t('profile_donation_phone_pay')} <span className="text-[#0B3026]/50 dark:text-white/50 font-normal">(代碼 812)</span>
                                                        </h4>
                                                        <p className="text-[10px] text-[#0B3026]/70 dark:text-[#88A29A] mb-2 leading-relaxed">
                                                            {t('profile_donation_phone_desc')}
                                                        </p>
                                                        <div className="flex items-center gap-2">
                                                            <code className="bg-[#F6F5EE] dark:bg-[#121A18] border border-[#0B3026]/10 dark:border-white/10 px-2 py-1.5 rounded-lg text-xs font-mono text-[#1E2927] dark:text-[#E5EBEA] flex-1 text-center tracking-wider font-bold">
                                                                0908879076
                                                            </code>
                                                            <Button
                                                                size="sm"
                                                                variant="outline"
                                                                className="h-8 w-8 p-0 shrink-0 border-[#0B3026]/10 dark:border-white/10 hover:bg-[#0B3026]/5 dark:hover:bg-white/10 rounded-lg"
                                                                onClick={() => {
                                                                    navigator.clipboard.writeText("0908879076")
                                                                    toast.success(t('profile_key_copied'))
                                                                }}
                                                                title={t('profile_copy_key')}
                                                            >
                                                                <Copy className="w-3.5 h-3.5 text-[#0B3026]/70 dark:text-[#88A29A]" />
                                                            </Button>
                                                        </div>
                                                    </div>

                                                    <p className="text-[10px] text-[#0B3026]/50 dark:text-white/50 mt-1">
                                                        {t('profile_donation_pharmacist')}
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    )
                                })()}

                                {/* Card 2: 帳號復原金鑰 (Tabiji Paper Card) */}
                                <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl p-5 shadow-xs border border-[#0B3026]/10 dark:border-white/10 relative overflow-hidden">
                                    <div className="absolute top-0 right-0 p-3 opacity-10 text-[#0B3026] dark:text-white pointer-events-none select-none">
                                        <Shield className="w-16 h-16" />
                                    </div>
                                    <div className="flex items-center gap-2 mb-1">
                                        <Shield className="w-4 h-4 text-[#E56E25]" />
                                        <h3 className="text-xs font-bold text-[#0B3026]/60 dark:text-[#88A29A] uppercase tracking-wider">{t('account_recovery_key')}</h3>
                                    </div>
                                    <p className="text-xs text-[#0B3026]/70 dark:text-[#88A29A] mb-3 leading-relaxed">
                                        {t('recovery_key_desc')}
                                    </p>
                                    <div className="bg-[#F6F5EE] dark:bg-[#121A18] rounded-xl p-3 flex items-center justify-between border border-[#0B3026]/10 dark:border-white/10 gap-2">
                                        <code className="text-xs font-mono text-[#E56E25] truncate max-w-45 sm:max-w-60 font-semibold">
                                            {recoveryKeyDisplay || "Loading..."}
                                        </code>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                disabled={isRotatingKey}
                                                className="h-7 text-xs hover:bg-[#0B3026]/5 dark:hover:bg-white/10 text-[#1E2927] dark:text-[#E5EBEA] rounded-lg px-2"
                                                onClick={handleRotateKey}
                                                title={zh ? "作廢舊金鑰並換發新金鑰" : "Revoke old key and issue new"}
                                            >
                                                <RefreshCw className={cn("w-3.5 h-3.5 mr-1 text-[#E56E25]", isRotatingKey && "animate-spin")} /> {zh ? "輪替" : "Rotate"}
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                className="h-7 text-xs hover:bg-[#0B3026]/5 dark:hover:bg-white/10 text-[#1E2927] dark:text-[#E5EBEA] rounded-lg px-2"
                                                onClick={() => {
                                                    if (SyncEngineControl.isPaused()) {
                                                        toast.warning(zh ? "⚠️ 注意：此裝置金鑰待重新驗證，可能已在其他裝置更新！" : "⚠️ Warning: This key is pending re-authentication.");
                                                    }
                                                    const keyToCopy = recoveryKeyDisplay || (typeof window !== "undefined" ? (localStorage.getItem("user_recovery_key") || localStorage.getItem("user_uuid") || "") : "");
                                                    if (navigator.clipboard && navigator.clipboard.writeText) {
                                                        navigator.clipboard.writeText(keyToCopy);
                                                        toast.success(t('code_copied'));
                                                    } else {
                                                        const textArea = document.createElement("textarea");
                                                        textArea.value = keyToCopy;
                                                        document.body.appendChild(textArea);
                                                        textArea.select();
                                                        document.execCommand('copy');
                                                        document.body.removeChild(textArea);
                                                        toast.success(t('code_copied'));
                                                    }
                                                }}
                                            >
                                                <Copy className="w-3.5 h-3.5 mr-1 text-[#0B3026]/70 dark:text-[#88A29A]" /> {t('copy')}
                                            </Button>
                                        </div>
                                    </div>
                                </div>

                                {/* Bento Group 1: 外觀與顯示 */}
                                <div className="space-y-2">
                                    <h3 className="text-xs font-bold text-[#0B3026]/60 dark:text-[#88A29A] uppercase tracking-wider px-1">
                                        {zh ? "外觀與顯示" : "Appearance & Display"}
                                    </h3>
                                    <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl border border-[#0B3026]/10 dark:border-white/10 overflow-hidden shadow-xs divide-y divide-[#0B3026]/5 dark:divide-white/5">
                                        <MenuItem icon={Globe} label={t('language')} value={lang === 'zh' ? '繁體中文' : 'English'} onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')} />

                                        {/* 🌙 Dark Mode Toggle */}
                                        <div className="flex items-center justify-between p-4 text-[#1E2927] dark:text-[#E5EBEA]">
                                            <div className="flex items-center gap-3">
                                                {isDark ? <Moon className="w-5 h-5 text-indigo-400" /> : <Sun className="w-5 h-5 text-amber-500" />}
                                                <span className="text-sm font-medium">{t('profile_theme')}</span>
                                            </div>
                                            <Switch checked={isDark} onCheckedChange={toggleDark} />
                                        </div>

                                        {/* 🎨 Accent Color Selector */}
                                        <div className="p-4 text-[#1E2927] dark:text-[#E5EBEA]">
                                            <div className="flex items-center gap-3 mb-3">
                                                <Palette className="w-5 h-5 text-[#0B3026]/60 dark:text-[#88A29A]" />
                                                <span className="text-sm font-medium">{t('profile_accent_color')}</span>
                                            </div>
                                            <div className="flex gap-2 ml-8">
                                                {(Object.keys(ACCENT_COLORS) as AccentColor[]).map(color => (
                                                    <button
                                                        key={color}
                                                        onClick={() => setAccentColor(color)}
                                                        className={cn(
                                                            "w-8 h-8 rounded-full flex items-center justify-center text-sm transition-all",
                                                            `bg-linear-to-br ${ACCENT_COLORS[color].gradient}`,
                                                            accentColor === color
                                                                ? "ring-2 ring-offset-2 ring-[#0B3026] dark:ring-white scale-110"
                                                                : "opacity-70 hover:opacity-100"
                                                        )}
                                                        title={zh ? ACCENT_COLORS[color].name : ((ACCENT_COLORS[color] as { nameEn?: string }).nameEn || ACCENT_COLORS[color].name)}
                                                    >
                                                        {accentColor === color && "✓"}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* 🔤 Font Size / Text Scale Adjustment */}
                                        <div className="p-4 text-[#1E2927] dark:text-[#E5EBEA]">
                                            <div className="flex items-center justify-between mb-3">
                                                <div className="flex items-center gap-3">
                                                    <Type className="w-5 h-5 text-[#0B3026]/60 dark:text-[#88A29A]" />
                                                    <div className="flex flex-col">
                                                        <span className="text-sm font-medium">{t('profile_font_size')}</span>
                                                        <span className="text-[10px] text-[#0B3026]/60 dark:text-[#88A29A] font-normal">{t('profile_font_size_desc')}</span>
                                                    </div>
                                                </div>
                                                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#0B3026]/5 dark:bg-white/10 text-[#0B3026] dark:text-[#E5EBEA]">
                                                    {fontScale}% · {zh ? FONT_SCALE_TIERS[fontScale].labelZh : FONT_SCALE_TIERS[fontScale].labelEn}
                                                </span>
                                            </div>

                                            {/* 📱 即時預覽卡 */}
                                            <div className="p-3 mb-4 rounded-xl bg-[#F6F5EE]/80 dark:bg-[#121A18]/80 border border-[#0B3026]/10 dark:border-white/10 shadow-2xs transition-all">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="font-bold text-[#1E2927] dark:text-[#E5EBEA] text-sm">
                                                        {t('profile_font_preview_title')}
                                                    </span>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300">
                                                        {t('profile_font_preview_tag')}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-[#0B3026]/70 dark:text-[#88A29A] mt-1">
                                                    {t('profile_font_preview_subtitle')}
                                                </p>
                                            </div>

                                            {/* 🎚️ 4 段式分段步進器 */}
                                            <div 
                                                className="flex items-center justify-between gap-3 px-2"
                                                role="radiogroup"
                                                aria-label={t('profile_font_size')}
                                            >
                                                <span className="text-xs font-bold text-[#0B3026]/50 dark:text-white/50 select-none" aria-hidden="true">A</span>
                                                <div className="relative flex-1 flex items-center justify-between py-2">
                                                    <div className="absolute left-2 right-2 h-1.5 bg-[#0B3026]/10 dark:bg-white/10 rounded-full" />
                                                    {(() => {
                                                        const minScale = VALID_FONT_SCALES[0]
                                                        const maxScale = VALID_FONT_SCALES[VALID_FONT_SCALES.length - 1]
                                                        const progressRatio = maxScale > minScale ? (fontScale - minScale) / (maxScale - minScale) : 0
                                                        return (
                                                            <div
                                                                className="absolute left-2 h-1.5 rounded-full transition-all duration-200 bg-[#E56E25]"
                                                                style={{
                                                                    width: `${progressRatio * 100}%`
                                                                }}
                                                            />
                                                        )
                                                    })()}
                                                    {VALID_FONT_SCALES.map((scale) => {
                                                        const isSelected = fontScale === scale
                                                        return (
                                                            <button
                                                                key={scale}
                                                                type="button"
                                                                role="radio"
                                                                aria-checked={isSelected}
                                                                onClick={() => {
                                                                    haptic.selection()
                                                                    setFontScale(scale)
                                                                }}
                                                                className={cn(
                                                                    "relative z-10 w-6 h-6 rounded-full flex items-center justify-center transition-all cursor-pointer focus:outline-hidden",
                                                                    isSelected
                                                                        ? "bg-white dark:bg-[#1E2927] border-2 border-[#E56E25] shadow-md scale-115"
                                                                        : "bg-[#0B3026]/20 dark:bg-white/20 hover:bg-[#0B3026]/40 dark:hover:bg-white/40 scale-90"
                                                                )}
                                                                aria-label={`${scale}% - ${zh ? FONT_SCALE_TIERS[scale].labelZh : FONT_SCALE_TIERS[scale].labelEn}`}
                                                                title={`${scale}%`}
                                                            >
                                                                {isSelected && <span className="w-2 h-2 rounded-full bg-[#E56E25]" />}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                                <span className="text-base font-bold text-[#1E2927] dark:text-[#E5EBEA] select-none" aria-hidden="true">A</span>
                                            </div>

                                            <div className="flex justify-between text-[11px] text-[#0B3026]/60 dark:text-[#88A29A] px-1 mt-1 font-medium select-none">
                                                {VALID_FONT_SCALES.map((scale) => (
                                                    <span
                                                        key={scale}
                                                        className={cn(
                                                            "transition-colors",
                                                            fontScale === scale && "text-[#E56E25] font-bold"
                                                        )}
                                                    >
                                                        {zh ? FONT_SCALE_TIERS[scale].labelZh : FONT_SCALE_TIERS[scale].labelEn}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Bento Group 2: AI 智慧核心 */}
                                <div className="space-y-2">
                                    <h3 className="text-xs font-bold text-[#0B3026]/60 dark:text-[#88A29A] uppercase tracking-wider px-1">
                                        {zh ? "AI 智慧核心" : "AI Intelligence"}
                                    </h3>
                                    <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl border border-[#0B3026]/10 dark:border-white/10 overflow-hidden shadow-xs divide-y divide-[#0B3026]/5 dark:divide-white/5">
                                        {/* 🧠 AI Adaptive Memory Section */}
                                        <div className="p-4">
                                            <div className="flex items-center justify-between mb-4">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
                                                        <Brain className="w-5 h-5 text-blue-500" />
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-sm font-bold text-[#1E2927] dark:text-[#E5EBEA]">{t('profile_ai_memory')}</span>
                                                        <span className="text-[10px] text-[#0B3026]/60 dark:text-[#88A29A] font-medium">{t('profile_ai_memory_desc')}</span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {isLoadPrefs && <Loader2 className="w-4 h-4 animate-spin text-[#0B3026]/40 dark:text-white/40" />}
                                                    {preferences.length > 0 && (
                                                        <button
                                                            onClick={() => setMemoryExpanded(!memoryExpanded)}
                                                            className="p-1.5 hover:bg-black/5 dark:hover:bg-white/5 rounded-full transition-all text-[#0B3026]/60 dark:text-[#88A29A] cursor-pointer"
                                                            title={memoryExpanded ? "收合" : "展開全部"}
                                                        >
                                                            {memoryExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {preferences.length === 0 ? (
                                                <div className="ml-11 py-2 text-[11px] text-[#0B3026]/60 dark:text-[#88A29A] italic">
                                                    {isLoadPrefs ? t('loading') : t('profile_ai_memory_empty')}
                                                </div>
                                            ) : (
                                                <div className="relative group/memory">
                                                    <div className={cn(
                                                        "ml-11 flex flex-wrap gap-2 transition-all duration-500 ease-in-out relative",
                                                        !memoryExpanded && preferences.length > 3 ? "max-h-24 overflow-hidden" : "max-h-250"
                                                    )}>
                                                        {preferences.map((pref) => (
                                                            <div
                                                                key={pref.id}
                                                                className="group relative flex items-center gap-2 px-3 py-1.5 bg-[#F6F5EE] dark:bg-[#121A18] border border-[#0B3026]/10 dark:border-white/10 rounded-xl hover:border-blue-300 dark:hover:border-blue-800 transition-all"
                                                            >
                                                                <div className="flex flex-col">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="text-[9px] font-bold uppercase tracking-wider text-blue-500">
                                                                            {t(`profile_pref_${pref.category}` as TranslationKey) || pref.category}
                                                                        </span>
                                                                        <span className="text-xs font-medium text-[#1E2927] dark:text-[#E5EBEA]">{pref.preference}</span>
                                                                    </div>
                                                                    {pref.reasoning && (
                                                                        <span className="text-[8px] text-[#0B3026]/60 dark:text-[#88A29A] leading-tight max-w-37.5 truncate">{pref.reasoning}</span>
                                                                    )}
                                                                </div>
                                                                <button
                                                                    onClick={() => setMemoryToDelete(pref)}
                                                                    className="opacity-40 lg:opacity-0 group-hover:opacity-100 p-1.5 hover:bg-red-500/10 rounded-md transition-all cursor-pointer"
                                                                    title={t('profile_pref_delete')}
                                                                >
                                                                    <Trash2 className="w-4 h-4 text-red-400" />
                                                                </button>
                                                            </div>
                                                        ))}
                                                    </div>

                                                    {!memoryExpanded && preferences.length > 3 && (
                                                        <div className="absolute bottom-0 left-0 right-0 h-12 bg-linear-to-t from-white dark:from-[#1E2927] to-transparent pointer-events-none z-10" />
                                                    )}

                                                    {preferences.length > 3 && (
                                                        <div className={cn(
                                                            "ml-11 mt-2 flex justify-start transition-opacity duration-300",
                                                            memoryExpanded ? "opacity-100" : "opacity-70 group-hover/memory:opacity-100"
                                                        )}>
                                                            <button
                                                                onClick={() => setMemoryExpanded(!memoryExpanded)}
                                                                className="text-[10px] font-bold text-blue-500 hover:text-blue-600 flex items-center gap-1 py-1 cursor-pointer"
                                                            >
                                                                {memoryExpanded ? (
                                                                    <><ChevronUp className="w-3 h-3" /> {zh ? "收起" : "Collapse"}</>
                                                                ) : (
                                                                    <><ChevronDown className="w-3 h-3" /> {zh ? `瀏覽全部 (${preferences.length})` : `View All (${preferences.length})`}</>
                                                                )}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* Gemini API Key */}
                                        <div 
                                            onClick={() => setApiKeyDialogOpen(true)}
                                            className="flex items-center justify-between p-4 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-[#1E2927] dark:text-[#E5EBEA]"
                                        >
                                            <div className="flex items-center gap-3">
                                                <Sparkles className="w-5 h-5 text-amber-500" />
                                                <span className="text-sm font-medium">{t('profile_gemini_api_key')}</span>
                                            </div>
                                            <span className={cn("text-xs px-2.5 py-1 rounded-full font-medium", hasApiKey ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20" : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20")}>
                                                {hasApiKey ? t('profile_key_active') : t('profile_key_inactive')}
                                            </span>
                                        </div>

                                        <AIKeyDialog
                                            open={apiKeyDialogOpen}
                                            onOpenChange={setApiKeyDialogOpen}
                                        />

                                        {/* 外部 AI 串接 (MCP) */}
                                        <div 
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => setMcpDialogOpen(true)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" || e.key === " ") {
                                                    e.preventDefault()
                                                    setMcpDialogOpen(true)
                                                }
                                            }}
                                            className="flex items-center justify-between p-4 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-[#1E2927] dark:text-[#E5EBEA]"
                                        >
                                            <div className="flex items-center gap-3">
                                                <Bot className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                                                <div className="flex flex-col text-left">
                                                    <span className="text-sm font-medium">{t('profile_mcp_title')}</span>
                                                    <span className="text-xs text-[#0B3026]/60 dark:text-[#88A29A]">{t('profile_mcp_desc')}</span>
                                                </div>
                                            </div>
                                            <ChevronRight className="w-4 h-4 text-[#0B3026]/40 dark:text-white/40" />
                                        </div>

                                        <MCPConnectorDialog
                                            open={mcpDialogOpen}
                                            onOpenChange={setMcpDialogOpen}
                                        />

                                        {/* 🧠 AI 記憶移除確認視窗 */}
                                        <Dialog 
                                            open={!!memoryToDelete} 
                                            onOpenChange={() => {
                                                if (!isDeletingMemory) setMemoryToDelete(null)
                                            }}
                                        >
                                            <DialogContent className="sm:max-w-100 bg-white dark:bg-[#1E2927] border-[#0B3026]/10 dark:border-white/10">
                                                <DialogHeader>
                                                    <DialogTitle className="flex items-center gap-2 text-red-600">
                                                        <Brain className="w-5 h-5 text-blue-500" />
                                                        {t('profile_memory_delete_confirm_title')}
                                                    </DialogTitle>
                                                    <DialogDescription asChild>
                                                        <div className="text-left text-sm text-[#0B3026]/70 dark:text-[#88A29A] pt-2">
                                                            {t('profile_memory_delete_confirm_desc')}
                                                            {memoryToDelete && (
                                                                <div className="mt-4 p-3 bg-[#F6F5EE] dark:bg-[#121A18] rounded-xl border border-[#0B3026]/10 dark:border-white/10">
                                                                    <span className="text-[10px] font-bold text-blue-500 uppercase tracking-wider block mb-1">
                                                                        {t(`profile_pref_${memoryToDelete.category}` as TranslationKey) || memoryToDelete.category}
                                                                    </span>
                                                                    <p className="text-sm font-medium text-[#1E2927] dark:text-[#E5EBEA]">
                                                                        &quot;{memoryToDelete.preference}&quot;
                                                                    </p>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </DialogDescription>
                                                </DialogHeader>
                                                <DialogFooter className="mt-4">
                                                    <Button 
                                                        variant="outline" 
                                                        onClick={() => setMemoryToDelete(null)}
                                                        disabled={isDeletingMemory}
                                                        className="border-[#0B3026]/10 dark:border-white/10"
                                                    >
                                                        {t('cancel')}
                                                    </Button>
                                                    <Button
                                                        variant="destructive"
                                                        onClick={() => handleConfirmDeleteMemory()}
                                                        disabled={isDeletingMemory}
                                                        className="min-w-25 bg-red-600 hover:bg-red-700"
                                                    >
                                                        {isDeletingMemory ? (
                                                            <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('profile_memory_deleting')}</>
                                                        ) : (
                                                            <>{t('profile_pref_delete')}</>
                                                        )}
                                                    </Button>
                                                </DialogFooter>
                                            </DialogContent>
                                        </Dialog>

                                        {/* 🆕 POI 推薦偏好設定 */}
                                        <div className="p-4 space-y-3">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Globe className="w-5 h-5 text-blue-500" />
                                                <span className="text-sm font-medium text-[#1E2927] dark:text-[#E5EBEA]">{t('poi_pref_title')}</span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <Label htmlFor="pref-rating" className="text-sm text-[#0B3026]/80 dark:text-[#88A29A]">{t('poi_pref_rating')}</Label>
                                                <Switch
                                                    id="pref-rating"
                                                    checked={poiPreferences.prefer_rating}
                                                    onCheckedChange={(checked) => {
                                                        const newPrefs = { ...poiPreferences, prefer_rating: checked }
                                                        setPoiPreferences(newPrefs)
                                                        localStorage.setItem("poi_preferences", JSON.stringify(newPrefs))
                                                    }}
                                                />
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <Label htmlFor="pref-distance" className="text-sm text-[#0B3026]/80 dark:text-[#88A29A]">{t('poi_pref_distance')}</Label>
                                                <Switch
                                                    id="pref-distance"
                                                    checked={poiPreferences.prefer_distance}
                                                    onCheckedChange={(checked) => {
                                                        const newPrefs = { ...poiPreferences, prefer_distance: checked }
                                                        setPoiPreferences(newPrefs)
                                                        localStorage.setItem("poi_preferences", JSON.stringify(newPrefs))
                                                    }}
                                                />
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <Label htmlFor="pref-price" className="text-sm text-[#0B3026]/80 dark:text-[#88A29A]">{t('poi_pref_price')}</Label>
                                                <Switch
                                                    id="pref-price"
                                                    checked={poiPreferences.prefer_price}
                                                    onCheckedChange={(checked) => {
                                                        const newPrefs = { ...poiPreferences, prefer_price: checked }
                                                        setPoiPreferences(newPrefs)
                                                        localStorage.setItem("poi_preferences", JSON.stringify(newPrefs))
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Bento Group 3: 系統與服務 */}
                                <div className="space-y-2">
                                    <h3 className="text-xs font-bold text-[#0B3026]/60 dark:text-[#88A29A] uppercase tracking-wider px-1">
                                        {zh ? "系統與服務" : "System & Services"}
                                    </h3>
                                    <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl border border-[#0B3026]/10 dark:border-white/10 overflow-hidden shadow-xs divide-y divide-[#0B3026]/5 dark:divide-white/5">
                                        {/* 🔔 推播通知開關 */}
                                        {isSupported && (
                                            <div 
                                                className="flex items-center justify-between p-4 text-[#1E2927] dark:text-[#E5EBEA] cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                                                onClick={() => {
                                                    if (permissionState === "denied") {
                                                        setPushGuideOpen(true)
                                                    }
                                                }}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <BellRing className="w-5 h-5 text-purple-500" />
                                                    <div className="flex flex-col">
                                                        <span className="text-sm font-medium">
                                                            {zh ? "推播通知" : "Push Notifications"}
                                                        </span>
                                                        {permissionState === "denied" && (
                                                            <span className="text-[10px] text-red-500 hover:underline">
                                                                {zh ? "已在系統中封鎖 (點此查看解除指南)" : "Blocked in system (tap to view guide)"}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <Switch
                                                    checked={isSubscribed}
                                                    disabled={isPushLoading}
                                                    className={`cursor-pointer ${permissionState === "denied" ? "opacity-60" : ""}`}
                                                    onCheckedChange={async (checked) => {
                                                        if (permissionState === "denied") {
                                                            setPushGuideOpen(true)
                                                            return
                                                        }
                                                        if (checked) {
                                                            const ok = await subscribe()
                                                            if (ok) {
                                                                toast.success(zh ? "推播通知已開啟 🔔" : "Notifications enabled 🔔")
                                                            } else {
                                                                toast.error(zh ? "開啟推播失敗，請確認推播支援與服務狀態" : "Failed to enable notifications")
                                                            }
                                                        } else {
                                                            await unsubscribe()
                                                            toast.info(zh ? "推播通知已關閉" : "Notifications disabled")
                                                        }
                                                    }}
                                                />
                                            </div>
                                        )}

                                        <MenuItem 
                                            icon={User} 
                                            label={t('account_settings')} 
                                            showChevron 
                                            onClick={() => navigateToSubView('account')} 
                                        />
                                        <MenuItem 
                                            icon={BookOpen} 
                                            label={t('usage_guide')} 
                                            showChevron 
                                            onClick={() => navigateToSubView('guide')} 
                                        />
                                        <MenuItem icon={CreditCard} label={t('default_currency')} value="TWD (NT$)" />
                                        <MenuItem 
                                            icon={Mail} 
                                            label={zh ? "聯絡開發者" : "Contact Developer"} 
                                            showChevron 
                                            onClick={() => setContactDialogOpen(true)} 
                                        />
                                    </div>
                                </div>

                                {/* 登出按鈕 */}
                                <Button 
                                    variant="outline" 
                                    className="w-full h-12 text-red-500 border-red-500/20 hover:bg-red-500/10 hover:text-red-600 rounded-2xl active:scale-98 transition-all cursor-pointer" 
                                    onClick={handleLogout}
                                >
                                    <LogOut className="w-4 h-4 mr-2" /> {t('logout')}
                                </Button>
                            </div>
                        </div>
                    </motion.div>
                ) : subView === 'account' ? (
                    <motion.div
                        key="profile-account"
                        initial={{ opacity: 0, x: "100%" }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: "100%" }}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="min-h-screen pb-32 bg-[#F6F5EE] dark:bg-[#121A18]"
                    >
                        <div className="w-full max-w-4xl lg:max-w-5xl mx-auto px-5 sm:px-8 pt-16 sm:pt-14">
                            {/* 1. iOS Top Navigation Bar */}
                            <div className="flex items-center justify-between mb-6">
                                <button
                                    type="button"
                                    onClick={() => {
                                        haptic.selection()
                                        setSubView('main')
                                    }}
                                    className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center bg-white/80 dark:bg-[#1E2927]/80 border border-[#0B3026]/10 dark:border-white/10 text-[#1E2927] dark:text-[#E5EBEA] hover:bg-black/5 dark:hover:bg-white/5 active:scale-90 transition-all shadow-2xs cursor-pointer select-none"
                                    aria-label="Back"
                                >
                                    <ChevronLeft className="w-5 h-5 -ml-0.5" />
                                </button>
                                <h2 className="text-base font-bold text-[#1E2927] dark:text-[#E5EBEA]">
                                    {t('account_settings')}
                                </h2>
                                <div className="w-10" />
                            </div>

                            {/* 2. iOS Group 1: 帳號身分與專屬引繼碼 (Tabiji Paper Card) */}
                            <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl p-4 mb-4 shadow-xs border border-[#0B3026]/10 dark:border-white/10 relative overflow-hidden">
                                <div className="absolute top-0 right-0 p-3 opacity-10 text-[#0B3026] dark:text-white pointer-events-none select-none">
                                    <Shield className="w-16 h-16" />
                                </div>
                                <div className="flex items-center gap-2 mb-1">
                                    <Shield className="w-4 h-4 text-[#E56E25]" />
                                    <div className="text-xs font-bold text-[#0B3026]/60 dark:text-[#88A29A] uppercase tracking-wider">
                                        {t('account_recovery_key') || '帳號專屬引繼碼 (RECOVERY KEY)'}
                                    </div>
                                </div>
                                <p className="text-[11px] text-[#0B3026]/70 dark:text-[#88A29A] mb-3 leading-relaxed">
                                    {t('recovery_key_desc') || '類似 1Password 私密金鑰，更換手機或還原帳號專用。請妥善私密保存，切勿分享給同伴。'}
                                </p>
                                <div className="bg-[#F6F5EE] dark:bg-[#121A18] rounded-xl p-3 flex items-center justify-between border border-[#0B3026]/10 dark:border-white/10 gap-2">
                                    <code className="text-xs font-mono text-[#E56E25] truncate max-w-45 sm:max-w-60 font-semibold">
                                        {recoveryKeyDisplay || "guest-session"}
                                    </code>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            disabled={isRotatingKey}
                                            className="h-7 text-xs hover:bg-[#0B3026]/5 dark:hover:bg-white/10 text-[#1E2927] dark:text-[#E5EBEA] rounded-lg px-2"
                                            onClick={handleRotateKey}
                                            title={zh ? "作廢舊金鑰並換發新金鑰" : "Revoke old key and issue new"}
                                        >
                                            <RefreshCw className={cn("w-3.5 h-3.5 mr-1 text-[#E56E25]", isRotatingKey && "animate-spin")} /> {zh ? "輪替" : "Rotate"}
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 text-xs hover:bg-[#0B3026]/5 dark:hover:bg-white/10 text-[#1E2927] dark:text-[#E5EBEA] rounded-lg px-2"
                                            onClick={() => {
                                                if (SyncEngineControl.isPaused()) {
                                                    toast.warning(zh ? "⚠️ 注意：此裝置金鑰待重新驗證，可能已在其他裝置更新！" : "⚠️ Warning: This key is pending re-authentication.");
                                                }
                                                const keyToCopy = recoveryKeyDisplay || (typeof window !== "undefined" ? (localStorage.getItem("user_recovery_key") || localStorage.getItem("user_uuid") || "") : "");
                                                if (navigator.clipboard && navigator.clipboard.writeText) {
                                                    navigator.clipboard.writeText(keyToCopy);
                                                    haptic.tap();
                                                    toast.success(t('code_copied') || '已複製代碼！');
                                                } else {
                                                    const textArea = document.createElement("textarea");
                                                    textArea.value = keyToCopy;
                                                    document.body.appendChild(textArea);
                                                    textArea.select();
                                                    document.execCommand('copy');
                                                    document.body.removeChild(textArea);
                                                    haptic.tap();
                                                    toast.success(t('code_copied') || '已複製代碼！');
                                                }
                                            }}
                                        >
                                            <Copy className="w-3.5 h-3.5 mr-1 text-[#0B3026]/70 dark:text-[#88A29A]" /> {t('copy')}
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            {/* 3. iOS Group 2: 資料與快取維護 (Tabiji Paper Card) */}
                            <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl overflow-hidden mb-4 shadow-xs border border-[#0B3026]/10 dark:border-white/10">
                                <div className="px-4 pt-3 pb-1 text-xs font-bold text-[#0B3026]/60 dark:text-[#88A29A] uppercase tracking-wider">
                                    {t('cache_and_data') || '資料維護'}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        haptic.error()
                                        handleClearCache()
                                    }}
                                    className="w-full flex items-center justify-between p-4 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer border-none bg-transparent outline-hidden"
                                >
                                    <div className="flex items-center gap-3">
                                        <Trash2 className="w-4 h-4 text-amber-500" />
                                        <span className="text-sm font-medium text-[#1E2927] dark:text-[#E5EBEA]">
                                            {t('clear_cache')}
                                        </span>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-[#0B3026]/40 dark:text-[#88A29A]/50" />
                                </button>
                            </div>

                            {/* 4. iOS Group 3: 危險操作區 (Tabiji Paper Card) */}
                            <div className="bg-white/80 dark:bg-[#1E2927]/80 backdrop-blur-md rounded-2xl overflow-hidden shadow-xs border border-red-500/20 mb-6">
                                <div className="px-4 pt-3 pb-1 text-xs font-bold text-rose-500 uppercase tracking-wider">
                                    {t('danger_zone') || '危險操作'}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        haptic.error()
                                        setDeleteDialogOpen(true)
                                    }}
                                    className="w-full flex items-center justify-between p-4 text-left hover:bg-red-500/10 transition-colors text-red-600 cursor-pointer border-none bg-transparent outline-hidden"
                                >
                                    <div className="flex items-center gap-3">
                                        <AlertTriangle className="w-4 h-4 text-red-500" />
                                        <span className="text-sm font-medium">
                                            {t('profile_delete_all_data')}
                                        </span>
                                    </div>
                                    <span className="text-xs text-red-400 font-mono">GDPR</span>
                                </button>
                            </div>

                            {/* 5. 帳號登出 */}
                            <Button 
                                variant="outline" 
                                className="w-full h-12 text-red-500 border-red-500/20 hover:bg-red-500/10 hover:text-red-600 rounded-2xl active:scale-98 transition-all cursor-pointer" 
                                onClick={handleLogout}
                            >
                                <LogOut className="w-4 h-4 mr-2" /> {t('logout')}
                            </Button>
                        </div>
                    </motion.div>
                ) : (
                    <motion.div
                        key="profile-guide"
                        initial={{ opacity: 0, x: "100%" }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: "100%" }}
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="min-h-screen pb-32 bg-[#F6F5EE] dark:bg-[#121A18]"
                    >
                        <div className="w-full max-w-4xl lg:max-w-5xl mx-auto px-5 sm:px-8 pt-16 sm:pt-14">
                            {/* 1. iOS Top Navigation Bar */}
                            <div className="flex items-center justify-between mb-6">
                                <button
                                    type="button"
                                    onClick={() => {
                                        haptic.selection()
                                        setSubView('main')
                                    }}
                                    className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center bg-white/80 dark:bg-[#1E2927]/80 border border-[#0B3026]/10 dark:border-white/10 text-[#1E2927] dark:text-[#E5EBEA] hover:bg-black/5 dark:hover:bg-white/5 active:scale-90 transition-all shadow-2xs cursor-pointer select-none"
                                    aria-label="Back"
                                >
                                    <ChevronLeft className="w-5 h-5 -ml-0.5" />
                                </button>
                                <h2 className="text-base font-bold text-[#1E2927] dark:text-[#E5EBEA]">
                                    {t('usage_guide')}
                                </h2>
                                <div className="w-10" />
                            </div>

                            {/* 2. Usage Guide Content */}
                            <UsageGuideContent />
                        </div>
                    </motion.div>
                )}
    </AnimatePresence>

    {/* 🔴 刪除所有資料 (GDPR) Dialog */}
    <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-100">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-red-600">
                    <AlertTriangle className="w-5 h-5" />
                    {t('profile_delete_all_data')}
                </DialogTitle>
                <DialogDescription asChild>
                    <div className="text-left text-sm text-muted-foreground">
                        {t('profile_delete_warning')}
                        <ul className="list-disc pl-5 mt-2 space-y-1 text-slate-500">
                            <li>{t('profile_all_trips')}</li>
                            <li>{t('profile_all_expenses')}</li>
                            <li>{t('profile_all_photos')}</li>
                        </ul>
                        <p className="mt-3 text-red-600 font-bold">{t('profile_delete_irreversible')}</p>
                    </div>
                </DialogDescription>
            </DialogHeader>
            <div className="py-4">
                <Label htmlFor="deleteConfirm" className="text-sm text-slate-600">
                    {t('profile_type_delete')}
                </Label>
                <Input
                    id="deleteConfirm"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    className="mt-2 font-mono"
                />
            </div>
            <DialogFooter>
                <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>{t('cancel')}</Button>
                <Button
                    variant="destructive"
                    onClick={handleDeleteAllData}
                    disabled={deleteConfirmText !== "DELETE" || isDeleting}
                >
                    {isDeleting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Trash2 className="w-4 h-4 mr-2" />}
                    {t('profile_confirm_delete')}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    {/* ✉️ 聯絡開發者 Dialog */}
    <Dialog open={contactDialogOpen} onOpenChange={setContactDialogOpen}>
        <DialogContent className="sm:max-w-100 border-blue-100/50 bg-white/90 backdrop-blur-xl dark:bg-slate-900/90 dark:border-slate-800">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-blue-600">
                    <Mail className="w-5 h-5" />
                    {zh ? "聯絡開發者" : "Contact Developer"}
                </DialogTitle>
                <DialogDescription className="text-left pt-2">
                    {zh ? "如果您有任何建議、功能回報或合作意向，歡迎隨時聯繫我。" : "Feel free to reach out for suggestions, bug reports, or collaboration."}
                </DialogDescription>
            </DialogHeader>
            
            <div className="py-6 flex flex-col items-center gap-4">
                <div className="p-4 bg-blue-50/50 dark:bg-blue-900/20 rounded-2xl border border-blue-100 dark:border-blue-900/50 w-full flex flex-col items-center gap-1 group">
                    <span className="text-[10px] font-bold text-blue-400 uppercase tracking-widest">{zh ? '官方信箱' : 'OFFICIAL EMAIL'}</span>
                    <span className="text-lg font-mono font-medium text-slate-700 dark:text-slate-200">{OFFICIAL_CONTACT_EMAIL}</span>
                </div>

                <div className="flex gap-3 w-full">
                    <Button 
                        variant="outline" 
                        className={cn(
                            "flex-1 h-11 transition-all duration-300",
                            copied ? "border-green-500 text-green-500 bg-green-50 dark:bg-green-900/10" : "border-slate-200 dark:border-slate-700"
                        )}
                        onClick={handleCopyEmail}
                    >
                        {copied ? <Check className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
                        {zh ? (copied ? "已複製" : "複製信箱") : (copied ? "Copied" : "Copy")}
                    </Button>
                <Button 
                    className="flex-1 h-11 bg-blue-600 hover:bg-blue-700 text-white"
                    onClick={handleWriteEmail}
                >
                    <Mail className="w-4 h-4 mr-2" />
                    {zh ? "撰寫郵件" : "Write Email"}
                </Button>
                </div>
            </div>
        </DialogContent>
    </Dialog>

    {/* 📖 使用說明 Dialog */}
    <UsageGuideDialog open={usageGuideOpen} onOpenChange={setUsageGuideOpen} />

    {/* 🔔 推播權限解鎖引導 Dialog */}
    <Dialog open={pushGuideOpen} onOpenChange={setPushGuideOpen}>
        <DialogContent className="max-w-md p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
                    <BellRing className="w-5 h-5 text-purple-500" />
                    {zh ? "如何解除推播通知封鎖？" : "How to Unblock Notifications"}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {zh ? "通知權限目前在您的系統或瀏覽器中被設定為封鎖，請依照下方指引手動允許：" : "Notifications are currently blocked. Please follow the steps below to allow them:"}
                </DialogDescription>
            </DialogHeader>

            <div className="space-y-3.5 my-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
                    <p className="font-bold text-slate-800 dark:text-slate-200 mb-1.5 flex items-center gap-1.5 text-[13px]">
                        <Smartphone className="w-4 h-4 text-indigo-500" />
                        {zh ? "🍎 iPhone / iPad (iOS PWA)" : "🍎 iPhone / iPad (iOS PWA)"}
                    </p>
                    <ol className="list-decimal list-inside space-y-1 text-slate-500 dark:text-slate-400">
                        <li>{zh ? "回到手機主畫面，開啟「設定」" : "Go to iPhone Settings"}</li>
                        <li>{zh ? "往下滑找到「Tabiji」或「Safari」" : "Scroll down to 'Tabiji' or 'Safari'"}</li>
                        <li>{zh ? "點選「通知」並開啟「允許通知」" : "Tap 'Notifications' and toggle 'Allow'"}</li>
                    </ol>
                </div>

                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
                    <p className="font-bold text-slate-800 dark:text-slate-200 mb-1.5 flex items-center gap-1.5 text-[13px]">
                        <Globe className="w-4 h-4 text-blue-500" />
                        {zh ? "🌐 Android / Chrome / Edge" : "🌐 Android / Chrome / Edge"}
                    </p>
                    <ol className="list-decimal list-inside space-y-1 text-slate-500 dark:text-slate-400">
                        <li>{zh ? "點擊網址列左側的「鎖頭 🔒」或「網站控制項」" : "Click the lock icon 🔒 next to the URL"}</li>
                        <li>{zh ? "點選「網站設定」或「權限」" : "Tap 'Site settings' or 'Permissions'"}</li>
                        <li>{zh ? "將「通知」改為「允許」，完成後重新整理頁面" : "Change 'Notifications' to 'Allow' and reload"}</li>
                    </ol>
                </div>
            </div>

            <DialogFooter>
                <Button
                    className="w-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-xl font-bold cursor-pointer"
                    onClick={() => setPushGuideOpen(false)}
                >
                    {zh ? "我知道了" : "Got it"}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</div>
    )
}

interface MenuItemProps {
    icon: React.ComponentType<{ className?: string }>
    label: string
    value?: string
    isDestructive?: boolean
    showChevron?: boolean
    onClick?: () => void
}

function MenuItem({ icon: Icon, label, value, isDestructive, showChevron, onClick }: MenuItemProps) {
    return (
        <div 
            className={cn(
                "flex items-center justify-between p-4 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors select-none", 
                isDestructive 
                    ? "text-red-500 hover:bg-red-500/10" 
                    : "text-[#1E2927] dark:text-[#E5EBEA]"
            )} 
            onClick={onClick}
        >
            <div className="flex items-center gap-3">
                <Icon className={cn("w-5 h-5", isDestructive ? "text-red-400" : "text-[#0B3026]/60 dark:text-[#88A29A]")} />
                <span className="text-sm font-medium">{label}</span>
            </div>
            <div className="flex items-center gap-2">
                {value && <span className="text-xs text-[#0B3026]/70 dark:text-[#88A29A] bg-[#0B3026]/5 dark:bg-white/10 px-2 py-1 rounded-md">{value}</span>}
                {showChevron && <ChevronRight className="w-4 h-4 text-[#0B3026]/40 dark:text-[#88A29A]/50" />}
            </div>
        </div>
    )
}
