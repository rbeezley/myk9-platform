/**
 * MYK9-2479: the forms' money as the server left it after saved desk payments were confirmed. A
 * queued payment's RPC answer never reaches the page, so the page reads the same columns the
 * direct path's answer carries: each form's status and totals, and each entry's own status after
 * the server's cascade. Batched by form, in bounded id lists, every result paged: a large backlog
 * sent at once is read whole, never cut at PostgREST's row cap. Online only, like the ledger.
 */
import { supabase } from './supabaseClient';
import type { RecordedEnrollmentPayment } from '@/features/payments/showPaymentLedger';

const ENROLLMENT_MONEY_COLUMNS =
  'id, payment_status, payment_reference, total_amount, paid_amount, card_covered_cents, refund_amount, refund_notes, refunded_at';
/** Ids per request: keeps the URL short. */
const ID_CHUNK = 100;
/** PostgREST caps a response at max_rows (1000). */
const PAGE_SIZE = 1000;

interface DbResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface PagedQuery<T> {
  in(column: string, values: string[]): PagedQuery<T>;
  order(column: string, options: { ascending: boolean }): PagedQuery<T>;
  range(from: number, to: number): PromiseLike<DbResult<T>>;
}

// `show_payments` is newer than the generated types (see show-payments.ts), and the three reads
// share one paged shape: narrowed here, in one place.
const db = supabase as unknown as {
  from<T>(table: 'show_payments' | 'enrollments' | 'entries'): {
    select(columns: string): PagedQuery<T>;
  };
};

function chunks(ids: readonly string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) out.push(ids.slice(i, i + ID_CHUNK));
  return out;
}

/** Every row of one select over `ids`, chunked and paged. Throws on any failed page. */
async function readAll<T>(
  table: 'show_payments' | 'enrollments' | 'entries',
  columns: string,
  idColumn: string,
  ids: readonly string[]
): Promise<T[]> {
  const rows: T[] = [];
  for (const chunk of chunks(ids)) {
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await db
        .from<T>(table)
        .select(columns)
        .in(idColumn, chunk)
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const page = data ?? [];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }
  return rows;
}

/** The entry forms these confirmed desk payments belong to, from the ledger. */
export async function enrollmentsOfClientPayments(clientPaymentIds: string[]): Promise<string[]> {
  const rows = await readAll<{ enrollment_id: string | null }>(
    'show_payments',
    'id, enrollment_id',
    'client_payment_id',
    clientPaymentIds
  );
  return [...new Set(rows.flatMap(row => (row.enrollment_id ? [row.enrollment_id] : [])))];
}

/** Each form's money and its entries' statuses, in the shape the payment RPC answers with. */
export async function readEnrollmentsMoney(
  enrollmentIds: string[]
): Promise<Map<string, RecordedEnrollmentPayment>> {
  const [enrollments, entries] = await Promise.all([
    readAll<RecordedEnrollmentPayment>(
      'enrollments',
      ENROLLMENT_MONEY_COLUMNS,
      'id',
      enrollmentIds
    ),
    readAll<{ id: string; registration_id: string | null; payment_status: string | null }>(
      'entries',
      'id, registration_id, payment_status',
      'registration_id',
      enrollmentIds
    ),
  ]);
  const money = new Map<string, RecordedEnrollmentPayment>();
  for (const row of enrollments) money.set(row.id, { ...row, entries: [] });
  for (const entry of entries) {
    const form = entry.registration_id ? money.get(entry.registration_id) : undefined;
    if (form && entry.payment_status) {
      form.entries!.push({ id: entry.id, payment_status: entry.payment_status });
    }
  }
  return money;
}
