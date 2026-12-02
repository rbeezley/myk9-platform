/**
 * MYK9-2682: ask for the password BEFORE a step-up-gated call starts, not from inside it.
 *
 * `stepUpFetch` answers a refusal by prompting mid-request, so the button that started the
 * request shows its busy label ("Refunding…") the whole time the prompt is loading and open.
 * On a money action that reads as a refund that never finishes. A caller that awaits this
 * first gets the prompt while the button is still idle, then makes the call with a fresh
 * session, so the server does not refuse it and the call runs exactly once.
 *
 * The answer carries the confirmed token, and the caller sends the call with exactly that
 * token (`stepUpAuthHeaders`). Like stepUpFetch's replay, the call is never sent under an
 * account other than the one that confirmed, even if another tab switches accounts between
 * the confirmation and the call.
 *
 * With no signed-in session (or a token naming no account) it refuses: a call sent without
 * a pinned token would go out as whoever the shared client holds by then.
 */
import { supabase } from '@/services/database/supabaseClient';
import { requestStepUp, useStepUpStore } from './stepUpStore';
import { isWithinServerStepUpWindow, tokenSubject } from './stepUpToken';

export type RecentReauth =
  /** Go ahead, sending exactly `accessToken`. */
  | { confirmed: true; accessToken: string }
  /** Cancelled, no account to confirm, or the prompt could not be shown: send nothing. */
  | { confirmed: false };

export async function ensureRecentReauth(): Promise<RecentReauth> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? null;
  const subject = tokenSubject(token);
  if (!token || !subject) return { confirmed: false };
  if (isWithinServerStepUpWindow(token)) return { confirmed: true, accessToken: token };
  const confirmedToken = await requestStepUp(token);
  if (!confirmedToken || tokenSubject(confirmedToken) !== subject) return { confirmed: false };
  return { confirmed: true, accessToken: confirmedToken };
}

/** The headers that pin a call to the confirmed token. */
export function stepUpAuthHeaders(accessToken: string): { headers: { Authorization: string } } {
  return { headers: { Authorization: `Bearer ${accessToken}` } };
}

/**
 * True while a confirmation prompt is loading or open. A gated button whose request was
 * refused anyway (the backstop path) shows this instead of its "…ing" label, so it never
 * claims the action is running while it waits on the person.
 */
export function useStepUpPromptPending(): boolean {
  return useStepUpStore(state => state.pending !== null);
}
