import { supabase } from '@/lib/supabase';
import { isRefundDecisionRpcMissing } from './denyPullRefundDecision';
import type { RecordedEnrollmentPayment } from './showPaymentLedger';

export type DeskRefundMethod = 'cash' | 'check';

/**
 * MYK9-2806: Pulls "Record refund" for ONE check or cash class. The server refunds exactly the
 * class fee from its entry form's check and cash ledger money, turns only that class refunded, and leaves its
 * siblings alone. No Stripe call: desk money goes back at the desk.
 */
export async function recordEntryDeskRefund(input: {
  entryId: string;
  /** The class fee in dollars; the server refuses any other amount. */
  amount: number;
  method: DeskRefundMethod;
  note: string;
}): Promise<RecordedEnrollmentPayment> {
  const { data, error } = await supabase.rpc('record_entry_desk_refund', {
    p_entry_id: input.entryId,
    p_amount: input.amount,
    p_method: input.method,
    ...(input.note.trim() ? { p_note: input.note.trim() } : {}),
  });
  if (error) throw error;
  if (!data) throw new Error('The refund was not confirmed.');
  // The form and each of its entries as the server left them (the same answer as
  // record_enrollment_payment), so the screen shows what was saved, not a stale copy.
  return data as unknown as RecordedEnrollmentPayment;
}

/**
 * The server does not have the class refund yet (the app is newer than the database). Restarting
 * the app cannot fix that, so the message says the refund was not recorded and when to retry.
 */
export const DESK_REFUND_NOT_AVAILABLE_MESSAGE =
  'This refund was not recorded: class refunds are not available on the server yet. Nothing changed. Try again after myK9Show is updated.';

/** Raised before anything is written: the caller may not record money on this show. */
export const DESK_REFUND_NOT_AUTHORIZED_MESSAGE =
  'Refund not recorded. Only the show secretary can record a refund. You can still record "No refund".';

/** What to tell the secretary when the server refuses, by the refusal's hint. */
export function deskRefundErrorMessage(error: unknown): string {
  if (isRefundDecisionRpcMissing(error)) return DESK_REFUND_NOT_AVAILABLE_MESSAGE;
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  if (code === '42501') return DESK_REFUND_NOT_AUTHORIZED_MESSAGE;
  const hint = error && typeof error === 'object' ? (error as { hint?: unknown }).hint : undefined;
  switch (hint) {
    case 'no_entry_form':
      return "This entry's payment is not on an entry form. Record its refund on the entry form after support moves it there.";
    case 'already_decided':
      return '"No refund" is already recorded for this class.';
    case 'not_refundable':
      return 'This class is not paid, or its refund is already recorded. Refresh to see it.';
    case 'moved_up':
      return 'This run moved up from another class, and its money stays with that class. Record its refund on the entry form.';
    case 'card_paid':
      return 'This class was paid by card. Refund it through the card instead.';
    // MYK9-2806 (Codex 4877 r3): a class refund comes only out of the form's check and cash.
    case 'no_desk_money':
      return 'Refund not recorded. This entry form has no check or cash money left to refund this class from. Use the entry form to record it.';
    case 'not_desk_paid':
      return 'Refund not recorded. This class was not paid by check or cash at the desk. Use the entry form to record it.';
    default:
      return "We couldn't record that refund. Try again.";
  }
}
