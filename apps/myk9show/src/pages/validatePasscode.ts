/**
 * Client wrapper around the `validate-passcode` edge function (Phase 1b).
 *
 * The edge function is the trust boundary: it HMAC-validates the passcode,
 * rate-limits by IP, and on success returns the show + ringside role. This
 * wrapper normalizes its responses into a single discriminated result so the
 * smart-input page can branch without poking at HTTP internals.
 */

import { supabase } from '@/services/database/supabaseClient';
import type { UserRole as RingsideRole } from '@myk9/ringside';
import { getPasscodeDeviceId } from './passcodeDeviceId';

export type ValidatePasscodeResult =
  | {
      ok: true;
      role: RingsideRole;
      showId: string;
      showName: string;
      /** MYK9-3705: a judge code's judge, when the server names one. */
      judgeName?: string;
      /**
       * True iff the edge fn stamped the ringside claim onto an anonymous
       * caller's session (Phase C). False for a signed-in account (never
       * stamped) AND for an anon caller the fn validated but couldn't stamp.
       * The anon-session orchestrator treats `false` in its flow as a failure.
       */
      sessionStamped: boolean;
    }
  | { ok: false; kind: 'invalid' | 'rate_limited' | 'error'; message: string };

/** Calm, enumeration-resistant copy — never leak which part failed. */
const GENERIC_INVALID =
  "That code didn't work. Check it and try again. If it's right, it may have been replaced: ask the secretary for the new one.";
const RATE_LIMITED = 'Too many attempts. Please wait 15 minutes and try again.';
const SERVER_ERROR = "Couldn't connect. Check your signal and try again.";

/** The server names the true wait and who can help; fall back if its body cannot be read. */
async function rateLimitedMessage(error: unknown): Promise<string> {
  try {
    const response = (error as { context: Response }).context;
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === 'string' && body.message ? body.message : RATE_LIMITED;
  } catch {
    return RATE_LIMITED;
  }
}

/**
 * `preview` asks only whose code this is (MYK9-3705). It sends the public key in place of the
 * session, so the server has no anonymous session to stamp the code onto.
 */
export async function validatePasscode(
  passcode: string,
  { preview = false }: { preview?: boolean } = {}
): Promise<ValidatePasscodeResult> {
  const { data, error } = await supabase.functions.invoke('validate-passcode', {
    body: { passcode, deviceId: getPasscodeDeviceId() },
    ...(preview
      ? { headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` } }
      : {}),
  });

  if (!error && data?.success && data?.showData) {
    return {
      ok: true,
      role: data.role as RingsideRole,
      showId: String(data.showData.showId),
      showName: String(data.showData.showName ?? ''),
      ...(typeof data.showData.judgeName === 'string'
        ? { judgeName: data.showData.judgeName }
        : {}),
      sessionStamped: data.sessionStamped === true,
    };
  }

  // Non-2xx: supabase-js exposes the Response on error.context. 401 = bad
  // passcode (generic copy), 429 = rate limited, everything else = server-side.
  const status = (error as { context?: { status?: number } } | null)?.context?.status;
  if (status === 429) {
    return { ok: false, kind: 'rate_limited', message: await rateLimitedMessage(error) };
  }
  if (status === 401) return { ok: false, kind: 'invalid', message: GENERIC_INVALID };
  return { ok: false, kind: 'error', message: SERVER_ERROR };
}
