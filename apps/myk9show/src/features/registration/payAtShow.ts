import { supabase } from '@/lib/supabase';
import { formatCartCurrency } from '@/store/cartStore.helpers';

/**
 * MYK9-3893: what the entry's form still owes, in cents, from the columns the server settles on
 * (`private.enrollment_due_cents`). Reached through a saved entry: the wizard's own registration
 * id is a temporary one. Throws when the form cannot be read, so the receipt names no amount
 * rather than a guessed one.
 */
export async function fetchEntryFormDueCents(entryId: string): Promise<number> {
  const { data, error } = await supabase
    .from('entries')
    .select(
      'registration:registration_id (total_amount, paid_amount, refund_amount, card_covered_cents)'
    )
    .eq('id', entryId)
    .maybeSingle();
  if (error) throw error;
  const form = data?.registration;
  if (form?.total_amount == null) throw new Error('The entry form could not be read');
  const heldDeskCents = Math.round(
    (Number(form.paid_amount ?? 0) - Number(form.refund_amount ?? 0)) * 100
  );
  return Number(form.total_amount) - heldDeskCents - Number(form.card_covered_cents ?? 0);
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
