/**
 * MYK9-2479: the form's money as the server left it after a saved desk payment was confirmed. A
 * queued payment's RPC answer never reaches the page, so the page reads the same columns the
 * direct path's answer carries: the form's status and totals, and each entry's own status after
 * the server's cascade. Online only, like the rest of the ledger.
 */
import { supabase } from './supabaseClient';
import type { RecordedEnrollmentPayment } from '@/features/payments/showPaymentLedger';

const ENROLLMENT_MONEY_COLUMNS =
  'id, payment_status, payment_reference, total_amount, paid_amount, card_covered_cents, refund_amount, refund_notes, refunded_at';

interface DbResult<T> {
  data: T | null;
  error: { message: string } | null;
}

// `show_payments` is newer than the generated types (see show-payments.ts): narrowed here.
const ledger = supabase as unknown as {
  from(table: 'show_payments'): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): {
        range(from: number, to: number): Promise<DbResult<{ enrollment_id: string | null }[]>>;
      };
    };
  };
};

/** The entry form a confirmed desk payment belongs to, from the ledger; null when it has none. */
export async function enrollmentOfClientPayment(clientPaymentId: string): Promise<string | null> {
  const { data, error } = await ledger
    .from('show_payments')
    .select('enrollment_id')
    .eq('client_payment_id', clientPaymentId)
    .range(0, 0);
  if (error) throw new Error(error.message);
  return data?.[0]?.enrollment_id ?? null;
}

/** The form's money and its entries' statuses, in the shape the payment RPC answers with. */
export async function readEnrollmentMoney(
  enrollmentId: string
): Promise<RecordedEnrollmentPayment> {
  const [enrollment, entries] = await Promise.all([
    supabase.from('enrollments').select(ENROLLMENT_MONEY_COLUMNS).eq('id', enrollmentId).single(),
    supabase.from('entries').select('id, payment_status').eq('registration_id', enrollmentId),
  ]);
  if (enrollment.error) throw new Error(enrollment.error.message);
  if (entries.error) throw new Error(entries.error.message);
  const row = enrollment.data as unknown as Omit<RecordedEnrollmentPayment, 'entries'>;
  return {
    ...row,
    entries: (entries.data ?? []).flatMap(entry =>
      entry.payment_status ? [{ id: entry.id, payment_status: entry.payment_status }] : []
    ),
  };
}
