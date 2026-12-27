"use client"

import { useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { RefreshCw, Home, Compass } from "lucide-react"

interface ShareErrorProps {
    error: Error & { digest?: string }
    reset: () => void
}

export default function ShareError({ error: _error, reset }: ShareErrorProps) {
    void _error
    const router = useRouter()
    const [isPending, startTransition] = useTransition()

    const handleRetry = () => {
        startTransition(() => {
            router.refresh()
            reset()
        })
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F5EE] dark:bg-slate-950 px-6 py-12 text-slate-800 dark:text-slate-100">
            <div className="w-full max-w-md rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 p-8 shadow-sm text-center space-y-6">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-950/5 dark:bg-emerald-400/10 text-emerald-900 dark:text-emerald-300">
                    <Compass className="h-6 w-6" aria-hidden="true" />
                </div>

                <div className="space-y-2">
                    <p className="text-xs font-medium tracking-widest uppercase text-slate-400 dark:text-slate-500">
                        Tabiji 旅路
                    </p>
                    <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                        暫時無法載入分享行程
                    </h1>
                    <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                        連線或服務正在暖身中，請稍候再試，不會遺失您的行程連結。
                    </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                    <button
                        type="button"
                        onClick={handleRetry}
                        disabled={isPending}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-xl text-sm font-medium bg-[#0B3026] hover:bg-[#0f4033] text-[#F6F5EE] dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:text-white transition-colors disabled:opacity-60 cursor-pointer"
                    >
                        <RefreshCw
                            className={isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                            aria-hidden="true"
                        />
                        {isPending ? "重新載入中…" : "重新整理"}
                    </button>

                    <Link
                        href="/"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
                    >
                        <Home className="h-4 w-4" aria-hidden="true" />
                        返回首頁
                    </Link>
                </div>
            </div>
        </div>
    )
}
