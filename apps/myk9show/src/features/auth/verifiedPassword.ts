/**
 * MYK9-3770: the password write for the emailed-link screens (sign-up, reset, invitation).
 *
 * It carries the access token of the account the link verified, never the shared session.
 * On a shared computer another tab can sign someone else in at any moment; this request
 * cannot reach their account. GoTrue's own rules (password strength, token expiry, secure
 * password change) still apply.
 */
import type { AuthFailure } from '@/lib/authErrorCopy';
import { timeoutSignal } from '@/lib/abortSignals';

/** How long after its link a screen stays usable, measured on this device's clock only. */
const LINK_WINDOW_MS = 15 * 60 * 1000;
/** A save that never answers would hold the screen's end-of-window sign-out off (MYK9-3836). */
const SAVE_TIMEOUT_MS = 30_000;

export interface VerifiedLink {
  /** The sign-in the link created (the token's `session_id`). */
  verifiedSessionId?: string | undefined;
  /** `Date.now()` when the callback verified the link. */
  verifiedAt?: number | undefined;
}

/**
 * Both times come from the same clock, so a clock that is wrong against the server does
 * not matter.
 */
export function isLinkStillOpen(link: VerifiedLink, now: number = Date.now()): boolean {
  return link.verifiedAt !== undefined && Math.abs(now - link.verifiedAt) <= LINK_WINDOW_MS;
}

export async function setVerifiedPassword(accessToken: string, password: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password }),
      signal: timeoutSignal(SAVE_TIMEOUT_MS),
    });
  } catch {
    // Status 0 is how authErrorCopy recognises "no connection".
    throw { status: 0 } satisfies AuthFailure;
  }
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { error_code?: string };
  throw { status: response.status, code: body.error_code } satisfies AuthFailure;
}
