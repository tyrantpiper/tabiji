// @ts-nocheck
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-timestamp, x-webhook-signature',
};

const MAX_SIGNED_WEBHOOK_BYTES = 1024 * 1024;
const WEBHOOK_SIGNATURE_MAX_SKEW_SEC = 300;
const WEBHOOK_TIMESTAMP_RE = /^\d{10,13}$/;
const WEBHOOK_SIG_HEX64_RE = /^[0-9a-f]{64}$/i;
const JWT_SEGMENT_RE = /^[A-Za-z0-9_-]+=*$/;

// Countdown milestones (days before trip)
const COUNTDOWN_DAYS = [7, 3, 1];

export const PUSH_CONCURRENCY = 12;
export const PER_PUSH_TIMEOUT_MS = 3000;
export const PUSH_DEADLINE_MS = 14000;
export const DELETE_CHUNK_SIZE = 20;

const COUNTDOWN_EMOJI: Record<number, string> = {
  7: '✈️',
  3: '📦',
  1: '🎉',
};

type PushSubRow = {
  id: string;
  user_id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type PushBatchJob = {
  sub: PushSubRow;
  payload: string;
  userId?: string;
};

function isPushTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof e.name === 'string' ? e.name : '';
  const code = typeof e.code === 'string' ? e.code.toUpperCase() : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    name === 'PushTimeoutError' ||
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    code === 'ETIMEDOUT' ||
    code === 'ESOCKETTIMEDOUT' ||
    msg.includes('socket timeout') ||
    msg.includes('timed out')
  );
}

async function sendSinglePushWithTimeout(
  webpush: { sendNotification: (sub: unknown, payload: string, options?: unknown) => Promise<unknown> },
  sub: PushSubRow,
  payload: string,
  timeoutMs: number
): Promise<void> {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const sendPromise = Promise.resolve().then(() =>
    webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      payload,
      { timeout: timeoutMs }
    )
  );
  // Prevent UnhandledPromiseRejection if outer timeout wins before sendPromise settles
  sendPromise.catch(() => {});

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(`Web push timed out after ${timeoutMs}ms`);
      err.name = 'PushTimeoutError';
      reject(err);
    }, timeoutMs);
  });

  try {
    await Promise.race([sendPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

export async function deleteDeadPushSubscriptionsById(
  supabase: { from: (table: string) => unknown },
  deadSubIds: string[],
  chunkSize: number = DELETE_CHUNK_SIZE
): Promise<number> {
  const uniqueIds = Array.from(new Set(deadSubIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const safeChunkSize = Math.max(1, Math.min(chunkSize, 50));
  let deletedCount = 0;
  for (let i = 0; i < uniqueIds.length; i += safeChunkSize) {
    const chunk = uniqueIds.slice(i, i + safeChunkSize);
    try {
      const { error } = await (supabase.from('push_subscriptions') as {
        delete: () => { in: (col: string, vals: string[]) => Promise<{ error?: unknown }> };
      })
        .delete()
        .in('id', chunk);
      if (error) {
        console.error('Failed to delete dead push subscriptions chunk:', error);
      } else {
        deletedCount += chunk.length;
      }
    } catch (err) {
      console.error('Exception deleting dead push subscriptions chunk:', err);
    }
  }
  return deletedCount;
}

export async function sendWebPushBatchResilient(
  jobs: PushBatchJob[],
  opts: {
    webpush: { sendNotification: (sub: unknown, payload: string, options?: unknown) => Promise<unknown> };
    supabase: { from: (table: string) => unknown };
    concurrency?: number;
    perPushTimeoutMs?: number;
    deadlineMs?: number;
    deleteChunkSize?: number;
  }
): Promise<{
  sent: number;
  failed: number;
  timedOut: number;
  deadDeleted: number;
  skippedDueToDeadline: number;
}> {
  const rawConcurrency = opts.concurrency ?? PUSH_CONCURRENCY;
  const concurrency = Math.max(1, Math.min(50, Number.isFinite(rawConcurrency) ? Math.floor(rawConcurrency) : PUSH_CONCURRENCY));
  const rawPerPushTimeout = opts.perPushTimeoutMs ?? PER_PUSH_TIMEOUT_MS;
  const perPushTimeoutMs = Math.max(20, Number.isFinite(rawPerPushTimeout) ? rawPerPushTimeout : PER_PUSH_TIMEOUT_MS);
  const rawDeadline = opts.deadlineMs ?? PUSH_DEADLINE_MS;
  const deadlineMs = Math.max(50, Number.isFinite(rawDeadline) ? rawDeadline : PUSH_DEADLINE_MS);
  const rawChunkSize = opts.deleteChunkSize ?? DELETE_CHUNK_SIZE;
  const deleteChunkSize = Math.max(1, Math.min(50, Number.isFinite(rawChunkSize) ? Math.floor(rawChunkSize) : DELETE_CHUNK_SIZE));

  if (!jobs || jobs.length === 0) {
    return { sent: 0, failed: 0, timedOut: 0, deadDeleted: 0, skippedDueToDeadline: 0 };
  }

  const deadlineAt = Date.now() + deadlineMs;
  const deadSubIds: string[] = [];
  let cursor = 0;
  let started = 0;
  let sent = 0;
  let failed = 0;
  let timedOut = 0;
  let deadDeleted = 0;

  try {
    const workerCount = Math.min(concurrency, jobs.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= 50) {
          break;
        }
        const idx = cursor++;
        if (idx >= jobs.length) {
          break;
        }
        started += 1;
        const job = jobs[idx];
        const effectiveTimeout = Math.min(perPushTimeoutMs, Math.max(25, remainingMs - 10));
        try {
          await sendSinglePushWithTimeout(opts.webpush, job.sub, job.payload, effectiveTimeout);
          sent += 1;
        } catch (pushErr: unknown) {
          const rawStatus = (pushErr as { statusCode?: unknown })?.statusCode;
          const statusCode =
            typeof rawStatus === 'number' || (typeof rawStatus === 'string' && rawStatus.trim() !== '')
              ? Number(rawStatus)
              : Number.NaN;
          const hasHttpStatus = Number.isFinite(statusCode) && statusCode >= 100;
          if (statusCode === 404 || statusCode === 410) {
            if (job.sub.id) {
              deadSubIds.push(job.sub.id);
            }
            failed += 1;
          } else if (!hasHttpStatus && isPushTimeoutError(pushErr)) {
            timedOut += 1;
            console.warn(`Push timed out for sub ${job.sub.id || 'unknown'} (${effectiveTimeout}ms)`);
          } else {
            failed += 1;
            console.error(`Push failed for ${job.userId || job.sub.id || 'unknown'}:`, pushErr);
          }
        }
      }
    });

    await Promise.all(workers);
  } finally {
    if (deadSubIds.length > 0) {
      deadDeleted = await deleteDeadPushSubscriptionsById(opts.supabase, deadSubIds, deleteChunkSize);
    }
  }

  const skippedDueToDeadline = Math.max(0, jobs.length - started);
  return { sent, failed, timedOut, deadDeleted, skippedDueToDeadline };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function isUsableServiceKey(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return Boolean(trimmed) && !trimmed.startsWith('sb_publishable_');
}

function resolveSupabaseInternalApiKeys(): string[] {
  const candidates: string[] = [];
  const pushUnique = (val: unknown) => {
    if (!isUsableServiceKey(val)) return;
    const trimmed = val.trim();
    if (!candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  try {
    const parsed = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (isPlainObject(parsed)) {
      pushUnique(parsed.default);
      for (const val of Object.values(parsed)) {
        pushUnique(val);
      }
    }
  } catch {
    // ignore malformed SUPABASE_SECRET_KEYS JSON
  }
  pushUnique(Deno.env.get('SUPABASE_SECRET_KEY'));
  pushUnique(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  return candidates;
}

function resolveServiceSecretKey(): string {
  const keys = resolveSupabaseInternalApiKeys();
  return keys.length > 0 ? keys[0] : '';
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  if (!token || /[\s\r\n]/.test(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  if (!parts.every((part) => part.length > 0 && JWT_SEGMENT_RE.test(part))) return null;
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const pad = b64.length % 4;
    if (pad === 1) return null;
    if (pad > 0) b64 += '='.repeat(4 - pad);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isValidServiceRoleJwtClaims(payload: Record<string, unknown> | null): boolean {
  if (!payload || payload.role !== 'service_role') return false;
  const exp = payload.exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (exp <= nowSec) return false;
  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSec) {
      return false;
    }
  }
  return true;
}

async function verifyServiceRoleTokenViaGoTrue(token: string, supabaseUrl: string): Promise<boolean> {
  const baseUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return false;
  try {
    const parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return false;
  } catch {
    return false;
  }
  if (!isValidServiceRoleJwtClaims(decodeJwtPayload(token))) return false;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`${baseUrl}/auth/v1/admin/users?page=1&per_page=1`, {
      method: 'GET',
      headers: {
        apikey: token,
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });
    await resp.body?.cancel().catch(() => {});
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function verifyNotifyWebhookSignatureViaRpc(
  ts: number,
  signatureHex: string,
  rawBody: string,
  supabaseUrl: string
): Promise<boolean> {
  const baseUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return false;
  try {
    const parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return false;
  } catch {
    return false;
  }

  const keys = resolveSupabaseInternalApiKeys();
  if (keys.length === 0) return false;

  const payloadJson = JSON.stringify({
    p_timestamp: ts,
    p_signature: signatureHex.toLowerCase(),
    p_body: rawBody,
  });

  for (const key of keys) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        apikey: key,
      };
      if (!key.startsWith('sb_')) {
        headers.Authorization = `Bearer ${key}`;
      }
      const resp = await fetch(`${baseUrl}/rest/v1/rpc/verify_notify_webhook_signature`, {
        method: 'POST',
        headers,
        body: payloadJson,
        signal: controller.signal,
      });
      if (resp.ok) {
        try {
          const verified = await resp.json();
          return verified === true;
        } catch {
          return false;
        }
      }
      await resp.body?.cancel().catch(() => {});
      if (resp.status !== 401 && resp.status !== 403) {
        return false;
      }
    } catch {
      return false;
    } finally {
      clearTimeout(timeoutId);
    }
  }
  return false;
}

async function authorizeNotifyRequest(req: Request, supabaseUrl: string): Promise<boolean> {
  const internalApiKeys = resolveSupabaseInternalApiKeys();
  const authHeader = req.headers.get('authorization') || '';
  const bearerMatch = authHeader.trim().match(/^bearer\s+(.+)$/i);
  const token = bearerMatch ? bearerMatch[1].trim() : '';
  const apiKeyHeader = (req.headers.get('apikey') || '').trim();
  const webhookTsHeader = (req.headers.get('x-webhook-timestamp') || '').trim();
  const webhookSigHeader = (req.headers.get('x-webhook-signature') || '').trim();

  let authorized =
    (Boolean(token) && internalApiKeys.some((key) => timingSafeEqual(token, key))) ||
    (Boolean(apiKeyHeader) && internalApiKeys.some((key) => timingSafeEqual(apiKeyHeader, key)));

  if (!authorized && token) {
    authorized = await verifyServiceRoleTokenViaGoTrue(token, supabaseUrl);
  }

  if (!authorized && webhookTsHeader && webhookSigHeader) {
    const contentLenHeader = req.headers.get('content-length');
    const declaredLen = contentLenHeader ? Number(contentLenHeader) : 0;
    const withinDeclaredLimit = !Number.isFinite(declaredLen) || declaredLen <= MAX_SIGNED_WEBHOOK_BYTES;

    if (
      withinDeclaredLimit &&
      WEBHOOK_TIMESTAMP_RE.test(webhookTsHeader) &&
      WEBHOOK_SIG_HEX64_RE.test(webhookSigHeader)
    ) {
      const ts = Number(webhookTsHeader);
      const nowSec = Math.floor(Date.now() / 1000);
      if (Number.isSafeInteger(ts) && Math.abs(nowSec - ts) <= WEBHOOK_SIGNATURE_MAX_SKEW_SEC) {
        const rawBody = await req.text();
        if (new TextEncoder().encode(rawBody).byteLength <= MAX_SIGNED_WEBHOOK_BYTES) {
          authorized = await verifyNotifyWebhookSignatureViaRpc(ts, webhookSigHeader, rawBody, supabaseUrl);
        }
      }
    }
  }

  return authorized;
}

async function emitCountdownRefreshBroadcast(
  supabaseUrl: string,
  serviceKey: string,
  userIds: string[]
): Promise<void> {
  const baseUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
  const key = (serviceKey || '').trim();
  const uniqueIds = Array.from(new Set(userIds.map((id) => (id || '').trim()).filter(Boolean)));
  if (!baseUrl || !key || uniqueIds.length === 0) return;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 2000) : null;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      apikey: key,
    };
    if (!key.startsWith('sb_')) {
      headers.Authorization = `Bearer ${key}`;
    }

    const ts = Date.now();
    const messages = uniqueIds.map((uid) => ({
      topic: `user-notif:${uid}`,
      event: 'notif:refresh',
      payload: { ts },
    }));

    const resp = await fetch(`${baseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ messages }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!resp.ok) {
      console.warn('notify-countdown broadcast non-2xx:', resp.status);
    }
    await resp.body?.cancel().catch(() => {});
  } catch (err) {
    console.warn('notify-countdown broadcast refresh skipped:', err);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const authorized = await authorizeNotifyRequest(req, supabaseUrl);
  if (!authorized) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabase = createClient(
      supabaseUrl,
      resolveServiceSecretKey()
    );

    // Find trips starting in 7, 3, or 1 days in a single query
    const results: Array<{ user: string; trip: string; days: number }> = [];
    const pendingPushEntries: Array<{ userId: string; payload: string }> = [];

    const now = new Date();
    const targetDateToDays = new Map<string, number>();
    for (const daysAhead of COUNTDOWN_DAYS) {
      const targetDate = new Date(now);
      targetDate.setDate(targetDate.getDate() + daysAhead);
      const dateStr = targetDate.toISOString().split('T')[0];
      targetDateToDays.set(dateStr, daysAhead);
    }
    const targetDates = Array.from(targetDateToDays.keys());

    const { data: trips } = await supabase
      .from('itineraries')
      .select('id, title, start_date')
      .in('start_date', targetDates);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayStartIso = todayStart.toISOString();

    if (trips && trips.length > 0) {
      for (const trip of trips) {
        const tripStartDate = String(trip.start_date || '').trim().slice(0, 10);
        const daysAhead = targetDateToDays.get(tripStartDate);
        if (!daysAhead) continue;

        // Get all members of this trip
        const { data: members } = await supabase
          .from('trip_members')
          .select('user_id')
          .eq('itinerary_id', trip.id);

        if (!members || members.length === 0) continue;

        for (const member of members) {
          // Dedup: check if we already sent this type today
          const { data: existing } = await supabase
            .from('notifications')
            .select('id')
            .eq('user_id', member.user_id)
            .eq('type', 'trip_countdown')
            .gte('created_at', todayStartIso)
            .contains('metadata', { trip_id: trip.id, days_left: daysAhead })
            .limit(1);

          if (existing && existing.length > 0) continue;

          const emoji = COUNTDOWN_EMOJI[daysAhead] || '✈️';
          const title = `${emoji} Trip Countdown!`;
          const body = daysAhead === 1
            ? `Tomorrow is the day! "${trip.title}" starts tomorrow!`
            : `"${trip.title}" is ${daysAhead} days away!`;

          // Insert notification
          const { error: insertErr } = await supabase
            .from('notifications')
            .insert({
              user_id: member.user_id,
              type: 'trip_countdown',
              title,
              body,
              link: `/?trip=${trip.id}&day=0`,
              metadata: { trip_id: trip.id, days_left: daysAhead },
            });

          if (insertErr) {
            console.error('Insert notification failed:', insertErr);
          } else {
            results.push({ user: member.user_id, trip: trip.title, days: daysAhead });
          }

          pendingPushEntries.push({
            userId: member.user_id,
            payload: JSON.stringify({ title, body, link: `/?trip=${trip.id}&day=0`, tag: 'trip_countdown' }),
          });
        }
      }
    }

    // Safety net: emit in-app realtime refresh broadcast BEFORE Web Push delivery
    if (results.length > 0) {
      await emitCountdownRefreshBroadcast(
        Deno.env.get('SUPABASE_URL') || '',
        resolveServiceSecretKey(),
        results.map((r) => String(r.user || ''))
      );
    }

    // Hoisted lazy Web Push batch delivery (bounded concurrency=12, 3s per-push, 14s budget, id CHUNK=20 cleanup)
    const vapidPub = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPriv = Deno.env.get('VAPID_PRIVATE_KEY');

    if (vapidPub && vapidPriv && pendingPushEntries.length > 0) {
      try {
        const { default: webpush } = await import('npm:web-push@3');
        webpush.setVapidDetails('mailto:ryanpig228@gmail.com', vapidPub, vapidPriv);

        const uniqueUserIds = Array.from(new Set(pendingPushEntries.map((e) => e.userId).filter(Boolean)));
        const subsByUser = new Map<string, PushSubRow[]>();

        for (let i = 0; i < uniqueUserIds.length; i += DELETE_CHUNK_SIZE) {
          const userChunk = uniqueUserIds.slice(i, i + DELETE_CHUNK_SIZE);
          const { data: subs } = await supabase
            .from('push_subscriptions')
            .select('id, user_id, endpoint, p256dh, auth')
            .in('user_id', userChunk);

          if (subs) {
            for (const sub of subs as PushSubRow[]) {
              const uid = String(sub.user_id || '');
              if (!uid) continue;
              const list = subsByUser.get(uid) || [];
              list.push(sub);
              subsByUser.set(uid, list);
            }
          }
        }

        const pushJobs: PushBatchJob[] = [];
        for (const entry of pendingPushEntries) {
          const userSubs = subsByUser.get(entry.userId) || [];
          for (const sub of userSubs) {
            pushJobs.push({ sub, payload: entry.payload, userId: entry.userId });
          }
        }

        if (pushJobs.length > 0) {
          const pushSummary = await sendWebPushBatchResilient(pushJobs, { webpush, supabase });
          if (
            pushSummary.timedOut > 0 ||
            pushSummary.skippedDueToDeadline > 0 ||
            pushSummary.deadDeleted > 0 ||
            pushSummary.failed > 0
          ) {
            console.warn(
              `[notify-countdown] push_batch total=${pushJobs.length} sent=${pushSummary.sent} failed=${pushSummary.failed} timedOut=${pushSummary.timedOut} deadDeleted=${pushSummary.deadDeleted} skipped=${pushSummary.skippedDueToDeadline}`
            );
          }
        }
      } catch (e) {
        console.error('Web push module error:', e);
      }
    }

    return new Response(
      JSON.stringify({ message: 'OK', notifications_sent: results.length, details: results }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('notify-countdown error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
