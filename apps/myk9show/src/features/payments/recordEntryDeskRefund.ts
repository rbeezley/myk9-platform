import { supabase } from '@/lib/supabase';

export type DeskRefundMethod = 'cash' | 'check';

/**
 * MYK9-2736: Pulls "Record refund" for ONE check or cash class. The server refunds exactly the
 * class fee from its entry form's desk money, turns only that class refunded, and leaves its
 * siblings alone. No Stripe call: desk money goes back at the desk.
 */
export async function recordEntryDeskRefund(input: {
  entryId: string;
  /** The class fee in dollars; the server refuses any other amount. */
  amount: number;
  method: DeskRefundMethod;
  note: string;
}): Promise<void> {
  const { error } = await supabase.rpc('record_entry_desk_refund', {
    p_entry_id: input.entryId,
    p_amount: input.amount,
    p_method: input.method,
    ...(input.note.trim() ? { p_note: input.note.trim() } : {}),
  });
  if (error) throw error;
}

/** What to tell the secretary when the server refuses, by the refusal's hint. */
export function deskRefundErrorMessage(error: unknown): string {
  const hint = error && typeof error === 'object' ? (error as { hint?: unknown }).hint : undefined;
  switch (hint) {
    case 'no_entry_form':
      return "This entry's payment is not on an entry form. Record its refund on the entry form after support moves it there.";
    case 'already_decided':
      return '"No refund" is already recorded for this class.';
    case 'not_refundable':
      return 'This class is not paid, or its refund is already recorded. Refresh to see it.';
    case 'card_paid':
      return 'This class was paid by card. Refund it through the card instead.';
    default:
      return "We couldn't record that refund. Try again.";
  }
}
