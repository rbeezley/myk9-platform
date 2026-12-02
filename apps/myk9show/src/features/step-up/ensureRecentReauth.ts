/**
 * MYK9-2682: ask for the password BEFORE a step-up-gated call starts, not from inside it.
 *
 * `stepUpFetch` answers a refusal by prompting mid-request, so the button that started the
 * request shows its busy label ("Refunding…") the whole time the prompt is loading and open.
 * On a money action that reads as a refund that never finishes. A caller that awaits this
 * first gets the prompt while the button is still idle, then makes the call with a fresh
 * session, so the server does not refuse it and the call runs exactly once.
 *
 * Resolves true when the call may go ahead: the session already re-authenticated in the
 * client window, or the person just confirmed. Resolves false when they cancelled (or the
 * prompt could not be shown); the caller shows its step-up refusal copy and sends nothing.
 *
 * With no signed-in session there is no one to ask: the call goes ahead and the server
 * answers it, as before. `stepUpFetch` stays the backstop for a refusal that still arrives.
 */
import { supabase } from '@/services/database/supabaseClient';
import { requestStepUp, useStepUpStore } from './stepUpStore';
import { isFreshlyReauthenticated, tokenSubject } from './stepUpToken';

export async function ensureRecentReauth(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? null;
  if (!tokenSubject(token) || isFreshlyReauthenticated(token)) return true;
  return (await requestStepUp(token)) !== null;
}

/**
 * True while a confirmation prompt is loading or open. A gated button whose request was
 * refused anyway (the backstop path) shows this instead of its "…ing" label, so it never
 * claims the action is running while it waits on the person.
 */
export function useStepUpPromptPending(): boolean {
  return useStepUpStore(state => state.pending !== null);
}
