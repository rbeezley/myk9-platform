/**
 * MYK9-2479: the forms' money as the server left it after saved desk payments were confirmed. A
 * queued payment's RPC answer never reaches the page, so the page reads the same columns the
 * direct path's answer carries: each form's status and totals, and each entry's own status after
 * the server's cascade. Batched: one read per table for every form a batch names. Online only,
 * like the rest of the ledger.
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
      in(column: string, values: string[]): Promise<DbResult<{ enrollment_id: string | null }[]>>;
    };
  };
};

/** The entry forms these confirmed desk payments belong to, from the ledger. */
export async function enrollmentsOfClientPayments(clientPaymentIds: string[]): Promise<string[]> {
  if (clientPaymentIds.length === 0) return [];
  const { data, error } = await ledger
    .from('show_payments')
    .select('enrollment_id')
    .in('client_payment_id', clientPaymentIds);
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).flatMap(row => (row.enrollment_id ? [row.enrollment_id] : [])))];
}

/** Each form's money and its entries' statuses, in the shape the payment RPC answers with. */
export async function readEnrollmentsMoney(
  enrollmentIds: string[]
): Promise<Map<string, RecordedEnrollmentPayment>> {
  const money = new Map<string, RecordedEnrollmentPayment>();
  if (enrollmentIds.length === 0) return money;
  const [enrollments, entries] = await Promise.all([
    supabase.from('enrollments').select(ENROLLMENT_MONEY_COLUMNS).in('id', enrollmentIds),
    supabase
      .from('entries')
      .select('id, registration_id, payment_status')
      .in('registration_id', enrollmentIds),
  ]);
  if (enrollments.error) throw new Error(enrollments.error.message);
  if (entries.error) throw new Error(entries.error.message);
  for (const row of (enrollments.data ?? []) as unknown as RecordedEnrollmentPayment[]) {
    money.set(row.id, { ...row, entries: [] });
  }
  for (const entry of entries.data ?? []) {
    const form = entry.registration_id ? money.get(entry.registration_id) : undefined;
    if (form && entry.payment_status) {
      form.entries!.push({ id: entry.id, payment_status: entry.payment_status });
    }
  }
  return money;
}
