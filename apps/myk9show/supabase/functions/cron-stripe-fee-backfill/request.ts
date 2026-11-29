// Who may call the job, and from which date. pg_cron sends the function secret and the
// service-role key and no body: the nightly run reads the last 30 days. A hand run may pass
// { "since": "2026-10-01" } to reach older orders, and only with the service-role key.
import { defaultSince } from './backfillRun.ts';

export async function constantTimeEquals(
  provided: string | null,
  expected: string | undefined
): Promise<boolean> {
  if (!provided || !expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

export type BackfillRequest =
  { ok: true; sinceIso: string } | { ok: false; status: 400 | 403 | 405; error: string };

export async function parseBackfillRequest(
  req: Request,
  secrets: { cronSecret: string | undefined; serviceRoleKey: string | undefined },
  now: Date
): Promise<BackfillRequest> {
  if (req.method !== 'POST') return { ok: false, status: 405, error: 'Method not allowed' };
  if (!(await constantTimeEquals(req.headers.get('x-function-secret'), secrets.cronSecret))) {
    return { ok: false, status: 403, error: 'Forbidden' };
  }

  const text = await req.text();
  let body: unknown = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      return { ok: false, status: 400, error: 'Body must be JSON' };
    }
  }
  const since = (body as { since?: unknown } | null)?.since;
  if (since === undefined || since === null) {
    return { ok: true, sinceIso: defaultSince(now) };
  }

  const bearer = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null;
  if (!(await constantTimeEquals(bearer, secrets.serviceRoleKey))) {
    return { ok: false, status: 403, error: 'since needs the service-role key' };
  }
  const parsed = typeof since === 'string' ? Date.parse(since) : NaN;
  if (!Number.isFinite(parsed) || parsed > now.getTime()) {
    return { ok: false, status: 400, error: 'since must be a past date, e.g. 2026-10-01' };
  }
  return { ok: true, sinceIso: new Date(parsed).toISOString() };
}
