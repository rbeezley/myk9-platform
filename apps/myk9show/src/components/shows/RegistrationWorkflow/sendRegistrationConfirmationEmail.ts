import { supabase } from '@/lib/supabase';

/**
 * Invokes the `send-registration-email` edge function for a registration
 * (enrollment) id. This is the SAME sender the Entries Management page uses to
 * resend confirmations — we reuse it so
 * the wizard's confirmation email is byte-for-byte the one secretaries can later
 * resend, and so idempotency lives in one place.
 *
 * Every call without `entryIds` sends an email (MYK9-3458); only a submission (`entryIds`) is
 * sent once, and the server takes one resend a minute per form. Guard against firing it repeatedly on re-render (see ConfirmationStep).
 */
export const RECENTLY_SENT_MESSAGE =
  'This email went out less than a minute ago. Try again in a minute.';

export interface SendRegistrationConfirmationResult {
  ok: boolean;
  error?: string;
  /** The server sent nothing: this form's email went out less than a minute ago. */
  recentlySent?: boolean;
}

export async function sendRegistrationConfirmationEmail(
  registrationId: string,
  /** The entries a submission just created. Omit for a resend of the registration as it stands. */
  entryIds?: string[]
): Promise<SendRegistrationConfirmationResult> {
  const { data, error } = await supabase.functions.invoke('send-registration-email', {
    body: entryIds?.length ? { registrationId, entryIds } : { registrationId },
  });

  if (error) {
    return { ok: false, error: error.message ?? 'Failed to send confirmation email' };
  }
  // The function answers HTTP 200 with { success: false } when the mail provider fails.
  const answer = data as { success?: boolean; recentlySent?: boolean } | null;
  if (answer?.recentlySent) {
    return { ok: false, recentlySent: true, error: RECENTLY_SENT_MESSAGE };
  }
  if (answer?.success === false) {
    return { ok: false, error: 'Failed to send confirmation email' };
  }
  return { ok: true };
}
