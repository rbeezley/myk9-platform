import { supabase } from '@/lib/supabase';
import { formatCartCurrency } from '@/store/cartStore.helpers';

/**
 * MYK9-3893: what the entry form still owes, in cents, from the columns the server settles on
 * (`private.enrollment_due_cents`). Throws when the form cannot be read, so the receipt names
 * no amount rather than a guessed one.
 */
export async function fetchFormDueCents(enrollmentId: string): Promise<number> {
  const { data, error } = await supabase
    .from('enrollments')
    .select('total_amount, paid_amount, refund_amount, card_covered_cents')
    .eq('id', enrollmentId)
    .maybeSingle();
  if (error) throw error;
  if (data?.total_amount == null) throw new Error('The entry form could not be read');
  const heldDeskCents = Math.round(
    (Number(data.paid_amount ?? 0) - Number(data.refund_amount ?? 0)) * 100
  );
  return Number(data.total_amount) - heldDeskCents - Number(data.card_covered_cents ?? 0);
}

/** The entry submitted screen's instruction, in the confirmation email's words. */
export function payAtShowText(
  method: 'check' | 'cash',
  clubName: string | undefined,
  amountCents: number | null
): string {
  const payee = clubName?.trim() || 'the hosting club';
  if (amountCents === null) {
    return method === 'check'
      ? `Pay at the show: check payable to ${payee}.`
      : 'Pay at the show: cash, exact amount.';
  }
  const amount = formatCartCurrency(amountCents);
  return method === 'check'
    ? `Pay at the show: ${amount} by check, payable to ${payee}.`
    : `Pay at the show: ${amount} in cash, exact amount.`;
}
