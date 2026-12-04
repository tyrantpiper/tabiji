/**
 * @vitest-environment node
 * Wave 2 Track A — Push Batch Resilience & Cleanup Sentinel (Mantis Block G)
 *
 * Verifies inside real compiled Edge Function modules (notify-countdown & notify-event):
 * 1. 48 subscriptions execute with bounded concurrency <= 12 (never serial 1-by-1, never unbounded 48).
 * 2. Per-push 3s hard Promise.race timeout isolates stalled push endpoints and clears timers cleanly.
 * 3. Only HTTP 404 / 410 trigger deletion; 500 / 429 / timeout subscriptions are strictly preserved.
 * 4. Deletions use primary key `id` in chunks of CHUNK=20 (preventing HTTP 414 on 9.1KB endpoints).
 * 5. Deadline truncation still executes `finally` cleanup for already-collected deadSubIds.
 * 6. notify-countdown emits Realtime Broadcast BEFORE Web Push delivery.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { describe, it, expect } from 'vitest'

interface EdgeExports {
    PUSH_CONCURRENCY: number
    PER_PUSH_TIMEOUT_MS: number
    PUSH_DEADLINE_MS: number
    DELETE_CHUNK_SIZE: number
    sendWebPushBatchResilient: (
        jobs: Array<{
            sub: { id: string; endpoint: string; p256dh: string; auth: string }
            payload: string
            userId?: string
        }>,
        opts: {
            webpush: { sendNotification: (sub: unknown, payload: string, options?: unknown) => Promise<unknown> }
            supabase: { from: (table: string) => unknown }
            concurrency?: number
            perPushTimeoutMs?: number
            deadlineMs?: number
            deleteChunkSize?: number
        },
    ) => Promise<{
        sent: number
        failed: number
        timedOut: number
        deadDeleted: number
        skippedDueToDeadline: number
    }>
    deleteDeadPushSubscriptionsById: (
        supabase: { from: (table: string) => unknown },
        deadSubIds: string[],
        chunkSize?: number,
    ) => Promise<number>
}

function loadEdgeModule(
    relPath: string,
    envMap: Record<string, string> = {},
    createClientSpy: (url: string, key: string) => unknown = () => ({}),
) {
    const repoRoot = path.resolve(__dirname, '..', '..')
    const srcPath = path.join(repoRoot, relPath)
    const holder: { handler: ((req: Request) => Promise<Response>) | null } = { handler: null }
    const rawSrc = fs
        .readFileSync(srcPath, 'utf-8')
        .replace(/^import\s+"jsr:[^"]+";\s*$/m, '')
        .replace(/^import\s+\{\s*createClient\s*\}\s+from\s+"npm:@supabase\/supabase-js@2";\s*$/m, '')

    const compiled = ts.transpileModule(rawSrc, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            esModuleInterop: true,
        },
    })

    const mod = { exports: {} as Record<string, unknown> }
    const sandbox = {
        module: mod,
        exports: mod.exports,
        createClient: createClientSpy,
        Deno: {
            env: { get: (k: string) => envMap[k] },
            serve: (fn: (req: Request) => Promise<Response>) => {
                holder.handler = fn
            },
        },
        fetch: globalThis.fetch,
        AbortController: globalThis.AbortController,
        Request,
        Response,
        Headers,
        URL,
        FormData,
        TextEncoder,
        TextDecoder,
        crypto: globalThis.crypto,
        atob: globalThis.atob,
        console,
        setTimeout,
        clearTimeout,
    }
    vm.runInNewContext(compiled.outputText, sandbox, { filename: srcPath })
    return {
        exports: mod.exports as unknown as EdgeExports,
        handler: holder.handler!,
        rawSrc,
    }
}

describe('Wave 2 Track A: Web Push Batch Resilience & ID-Chunked Cleanup', () => {
    for (const edgeRel of [
        'supabase/functions/notify-countdown/index.ts',
        'supabase/functions/notify-event/index.ts',
    ]) {
        it(`${edgeRel}: enforces concurrency <= 12 across 48 subs, deletes only 404/410 in CHUNK=20 by id, preserves 500/429/timeout`, async () => {
            const { exports: edgeExports } = loadEdgeModule(edgeRel)
            expect(edgeExports.PUSH_CONCURRENCY).toBe(12)
            expect(edgeExports.PER_PUSH_TIMEOUT_MS).toBe(3000)
            expect(edgeExports.PUSH_DEADLINE_MS).toBe(14000)
            expect(edgeExports.DELETE_CHUNK_SIZE).toBe(20)

            let inFlight = 0
            let maxInFlight = 0
            const deletedChunks: Array<{ column: string; ids: string[] }> = []

            const fakeSupabase = {
                from: (table: string) => {
                    expect(table).toBe('push_subscriptions')
                    return {
                        delete: () => ({
                            in: async (col: string, ids: string[]) => {
                                deletedChunks.push({ column: col, ids: [...ids] })
                                return { error: null }
                            },
                        }),
                    }
                },
            }

            // 48 subscriptions simulating real user 3f7abf22:
            // 0..24 (25 subs): 404 Gone/NotFound -> DELETE
            // 25..34 (10 subs): 410 Gone -> DELETE
            // 35..38 (4 subs): 500 -> KEEP
            // 39..41 (3 subs): 429 -> KEEP
            // 42..43 (2 subs): hung > perPushTimeoutMs -> TIMEOUT, KEEP
            // 44..47 (4 subs): 201 OK -> SENT
            const jobs = Array.from({ length: 48 }, (_, i) => ({
                sub: {
                    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
                    endpoint: `https://fcm.googleapis.com/fcm/send/${'x'.repeat(180)}_${i}`,
                    p256dh: 'p256dh-key',
                    auth: 'auth-key',
                },
                payload: JSON.stringify({ title: 'T-7', body: 'Hokkaido' }),
                userId: 'user-3f7abf22',
            }))

            const fakeWebPush = {
                sendNotification: async (sub: unknown) => {
                    inFlight += 1
                    if (inFlight > maxInFlight) maxInFlight = inFlight
                    try {
                        const endpoint = (sub as { endpoint: string }).endpoint
                        const idx = Number(endpoint.split('_').pop())
                        await new Promise((r) => setTimeout(r, 5))
                        if (idx < 25) {
                            throw Object.assign(new Error('Not Found'), { statusCode: 404 })
                        }
                        if (idx < 35) {
                            throw Object.assign(new Error('Gone'), { statusCode: 410 })
                        }
                        if (idx < 39) {
                            throw Object.assign(new Error('Server Error'), { statusCode: 500 })
                        }
                        if (idx < 42) {
                            throw Object.assign(new Error('Rate Limited'), { statusCode: 429 })
                        }
                        if (idx < 44) {
                            // Never settles within 60ms test timeout
                            await new Promise((r) => setTimeout(r, 500))
                        }
                        return { statusCode: 201 }
                    } finally {
                        inFlight -= 1
                    }
                },
            }

            const result = await edgeExports.sendWebPushBatchResilient(jobs, {
                webpush: fakeWebPush,
                supabase: fakeSupabase,
                concurrency: 12,
                perPushTimeoutMs: 60,
                deadlineMs: 5000,
                deleteChunkSize: 20,
            })

            expect(maxInFlight).toBeGreaterThan(1)
            expect(maxInFlight).toBeLessThanOrEqual(12)
            expect(result.sent).toBe(4)
            expect(result.timedOut).toBe(2)
            expect(result.deadDeleted).toBe(35)

            // Must delete strictly by primary key `id` in chunks <= 20 (20 + 15 = 35)
            expect(deletedChunks.length).toBe(2)
            expect(deletedChunks.every((c) => c.column === 'id')).toBe(true)
            expect(deletedChunks.map((c) => c.ids.length)).toEqual([20, 15])

            const allDeleted = new Set(deletedChunks.flatMap((c) => c.ids))
            expect(allDeleted.size).toBe(35)
            for (let i = 35; i < 48; i++) {
                expect(allDeleted.has(jobs[i].sub.id)).toBe(false)
            }
        })

        it(`${edgeRel}: deadline truncation still executes finally cleanup for already-collected deadSubIds`, async () => {
            const { exports: edgeExports } = loadEdgeModule(edgeRel)
            const deletedIds: string[] = []
            const fakeSupabase = {
                from: () => ({
                    delete: () => ({
                        in: async (col: string, ids: string[]) => {
                            expect(col).toBe('id')
                            deletedIds.push(...ids)
                            return { error: null }
                        },
                    }),
                }),
            }

            const jobs = Array.from({ length: 10 }, (_, i) => ({
                sub: {
                    id: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`,
                    endpoint: `https://push.local/${i}`,
                    p256dh: 'k',
                    auth: 'a',
                },
                payload: '{}',
            }))

            const fakeWebPush = {
                sendNotification: async (sub: unknown) => {
                    const idx = Number((sub as { endpoint: string }).endpoint.split('/').pop())
                    if (idx < 2) {
                        await new Promise((r) => setTimeout(r, 15))
                        throw Object.assign(new Error('Gone'), { statusCode: 410 })
                    }
                    await new Promise((r) => setTimeout(r, 250))
                    return { statusCode: 201 }
                },
            }

            const summary = await edgeExports.sendWebPushBatchResilient(jobs, {
                webpush: fakeWebPush,
                supabase: fakeSupabase,
                concurrency: 2,
                perPushTimeoutMs: 120,
                deadlineMs: 180,
                deleteChunkSize: 20,
            })

            expect(summary.skippedDueToDeadline).toBeGreaterThan(0)
            expect(deletedIds).toContain(jobs[0].sub.id)
            expect(deletedIds).toContain(jobs[1].sub.id)
        })

        it(`${edgeRel}: classifies internal web-push socket timeouts (ETIMEDOUT / Socket timeout / AbortError) as timedOut without deleting`, async () => {
            const { exports: edgeExports } = loadEdgeModule(edgeRel)
            let deleteCalled = false
            const fakeSupabase = {
                from: () => ({
                    delete: () => ({
                        in: async () => {
                            deleteCalled = true
                            return { error: null }
                        },
                    }),
                }),
            }

            const jobs = [0, 1, 2, 3, 4].map((i) => ({
                sub: {
                    id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
                    endpoint: `https://push.local/sock/${i}`,
                    p256dh: 'k',
                    auth: 'a',
                },
                payload: '{}',
            }))

            const fakeWebPush = {
                sendNotification: async (sub: unknown) => {
                    const idx = Number((sub as { endpoint: string }).endpoint.split('/').pop())
                    if (idx === 0) {
                        throw Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
                    }
                    if (idx === 1) {
                        throw new Error('Socket timeout')
                    }
                    if (idx === 2) {
                        const abortErr = new Error('The operation was aborted')
                        abortErr.name = 'AbortError'
                        throw abortErr
                    }
                    if (idx === 3) {
                        throw Object.assign(new Error('connect ETIMEDOUT'), { statusCode: null, code: 'ETIMEDOUT' })
                    }
                    throw Object.assign(new Error('Socket timeout'), { statusCode: 0 })
                },
            }

            const summary = await edgeExports.sendWebPushBatchResilient(jobs, {
                webpush: fakeWebPush,
                supabase: fakeSupabase,
                concurrency: 5,
                perPushTimeoutMs: 500,
                deadlineMs: 3000,
            })

            expect(summary.sent).toBe(0)
            expect(summary.failed).toBe(0)
            expect(summary.timedOut).toBe(5)
            expect(summary.deadDeleted).toBe(0)
            expect(deleteCalled).toBe(false)

            // Non-finite numeric options must safely fall back to bounded defaults (never spawn 0 workers)
            const nanSummary = await edgeExports.sendWebPushBatchResilient([jobs[0]], {
                webpush: { sendNotification: async () => ({ statusCode: 201 }) },
                supabase: fakeSupabase,
                concurrency: Number.NaN,
                perPushTimeoutMs: Number.NaN,
                deadlineMs: Number.NaN,
                deleteChunkSize: Number.NaN,
            })
            expect(nanSummary.sent).toBe(1)
            expect(nanSummary.skippedDueToDeadline).toBe(0)
        })
    }

    it('notify-countdown: uses single .in(start_date, targetDates), normalizes YYYY-MM-DD, hoists web-push, logs push_batch summary, and emits broadcast BEFORE Web Push', () => {
        const { rawSrc } = loadEdgeModule('supabase/functions/notify-countdown/index.ts')
        expect(rawSrc).toContain(".in('start_date', targetDates)")
        expect(rawSrc).toContain(".slice(0, 10)")
        expect(rawSrc).toContain("[notify-countdown] push_batch")
        expect(rawSrc).toContain(".select('id, user_id, endpoint, p256dh, auth')")
        expect(rawSrc).not.toContain(".delete().eq('endpoint'")

        const broadcastIdx = rawSrc.indexOf('await emitCountdownRefreshBroadcast(')
        const webPushImportIdx = rawSrc.indexOf("import('npm:web-push@3')")
        expect(broadcastIdx).toBeGreaterThan(-1)
        expect(webPushImportIdx).toBeGreaterThan(-1)
        expect(broadcastIdx).toBeLessThan(webPushImportIdx)
    })

    it('notify-event: batches push_subscriptions lookup via .in(user_id, ...), selects id column, and logs push_batch summary', () => {
        const { rawSrc } = loadEdgeModule('supabase/functions/notify-event/index.ts')
        expect(rawSrc).toContain(".select('id, user_id, endpoint, p256dh, auth')")
        expect(rawSrc).toContain(".in('user_id',")
        expect(rawSrc).toContain("[notify-event] push_batch")
        expect(rawSrc).not.toContain(".delete().eq('endpoint'")
    })
})
