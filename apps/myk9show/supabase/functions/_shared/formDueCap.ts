// MYK9-3758: a card payment never collects more than the entry form still owes.
//
// Cash and checks are recorded on the FORM (enrollments), so on a part-paid form every
// class still reads payment_status 'pending' at its full fee. Charging each pending class
// in full collected the money the form already held a second time.
//
// WHAT A FORM OWES is private.enrollment_due_cents (migration 20261117204700):
//   total_amount - (paid_amount - refund_amount) x 100 - card_covered_cents
// PostgREST cannot call a private function, so this is its one edge-function copy;
// formDueCap.test.ts fails if the SQL rule changes. On top of it, a class the
// webhook has stamped paid whose stripe_orders row is not written yet counts as paid, so
// two lines of one charge, or a redelivery, never both claim the same balance.
//
// WHOLE CLASSES ONLY. A class is charged its full fee or not at all: payouts, refunds and
// card_covered_cents all read the entry's fee, so a reduced charge would pay the club, or
// refund the exhibitor, money that was never collected.
//
// Deno-free so it runs under vitest.

import { frozenEntryFeeCents } from './cartItemPricing.ts';

interface FormEntryRow {
  id: string;
  registration_id: string | null;
  moved_from_entry_id: string | null;
  entry_fee: number | string | null;
  payment_status: string | null;
  stripe_payment_intent_id: string | null;
  card_paid: boolean | null;
  refund_amount: number | string | null;
  deleted_at: string | null;
}

interface FormRow {
  id: string;
  total_amount: number | null;
  paid_amount: number | string | null;
  refund_amount: number | string | null;
  card_covered_cents: number | null;
}

const ENTRY_COLUMNS =
  'id, registration_id, moved_from_entry_id, entry_fee, payment_status, stripe_payment_intent_id, card_paid, refund_amount, deleted_at';
const FORM_COLUMNS = 'id, total_amount, paid_amount, refund_amount, card_covered_cents';

/** Same cap as the move-up chain walks elsewhere (moneyRoot.ts MONEY_ROOT_MAX_DEPTH). */
const MAX_ROOT_HOPS = 16;

/** The slice of a supabase-js client this module needs, so tests can fake it. */
export interface FormDueClient {
  from(table: 'entries' | 'enrollments'): {
    select(columns: string): {
      in(
        column: string,
        values: string[]
      ): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
    };
  };
}

export interface FormDues {
  /** The form whose total holds this entry's fee; absent when no form counts it. */
  formIdByEntryId: ReadonlyMap<string, string>;
  /** The entry's stored fee in cents (its money root's, after a move-up). */
  storedCentsByEntryId: ReadonlyMap<string, number>;
  /** What each form still owes, never below zero. */
  dueCentsByFormId: ReadonlyMap<string, number>;
  /** Every entry on those forms. */
  formEntries: readonly FormEntryRow[];
}

export type FormDuesResult = { ok: true; dues: FormDues } | { ok: false; message: string };

/** private.enrollment_due_cents, unclamped: negative when the form holds more than it owes. */
export function enrollmentDueCents(form: Omit<FormRow, 'id'>): number {
  const deskNet = Number(form.paid_amount ?? 0) - Number(form.refund_amount ?? 0);
  return (form.total_amount ?? 0) - Math.round(deskNet * 100) - (form.card_covered_cents ?? 0);
}

/** Stamped paid by the webhook, with no order yet to move it into card_covered_cents. */
function isStampedWithoutOrder(entry: FormEntryRow): boolean {
  return (
    entry.payment_status === 'paid' &&
    entry.stripe_payment_intent_id !== null &&
    entry.card_paid !== true &&
    entry.refund_amount === null &&
    entry.deleted_at === null
  );
}

function rootOf(id: string, rows: ReadonlyMap<string, FormEntryRow>): FormEntryRow | undefined {
  let row = rows.get(id);
  for (let hop = 0; hop < MAX_ROOT_HOPS && row?.moved_from_entry_id; hop += 1) {
    const parent = rows.get(row.moved_from_entry_id);
    if (!parent) break;
    row = parent;
  }
  return row;
}

/**
 * Reads what the entry forms behind these entries still owe. Run with the service-role
 * client. A failed read is returned, never treated as "nothing held": callers fail closed.
 */
export async function loadFormDues(
  client: FormDueClient,
  entryIds: readonly string[]
): Promise<FormDuesResult> {
  const rows = new Map<string, FormEntryRow>();
  let wanted = [...new Set(entryIds)];
  for (let hop = 0; hop <= MAX_ROOT_HOPS && wanted.length > 0; hop += 1) {
    const { data, error } = await client.from('entries').select(ENTRY_COLUMNS).in('id', wanted);
    if (error) return { ok: false, message: error.message };
    for (const row of (data ?? []) as FormEntryRow[]) rows.set(row.id, row);
    wanted = [
      ...new Set(
        [...rows.values()]
          .map(row => row.moved_from_entry_id)
          .filter((id): id is string => !!id && !rows.has(id))
      ),
    ];
  }

  const formIdByEntryId = new Map<string, string>();
  const storedCentsByEntryId = new Map<string, number>();
  for (const id of entryIds) {
    const root = rootOf(id, rows);
    const cents = frozenEntryFeeCents(root);
    // An entry with no stored fee adds nothing to its form's total, so the total says
    // nothing about it: it is priced from the show's fees, as before.
    if (!root?.registration_id || cents === null) continue;
    formIdByEntryId.set(id, root.registration_id);
    storedCentsByEntryId.set(id, cents);
  }

  const formIds = [...new Set(formIdByEntryId.values())];
  const dueCentsByFormId = new Map<string, number>();
  if (formIds.length === 0) {
    return {
      ok: true,
      dues: { formIdByEntryId, storedCentsByEntryId, dueCentsByFormId, formEntries: [] },
    };
  }

  const [forms, onForms] = await Promise.all([
    client.from('enrollments').select(FORM_COLUMNS).in('id', formIds),
    client.from('entries').select(ENTRY_COLUMNS).in('registration_id', formIds),
  ]);
  const error = forms.error ?? onForms.error;
  if (error) return { ok: false, message: error.message };

  const formEntries = (onForms.data ?? []) as FormEntryRow[];
  for (const form of (forms.data ?? []) as FormRow[]) {
    const stampedCents = formEntries
      .filter(entry => entry.registration_id === form.id && isStampedWithoutOrder(entry))
      .reduce((sum, entry) => sum + (frozenEntryFeeCents(entry) ?? 0), 0);
    dueCentsByFormId.set(form.id, Math.max(0, enrollmentDueCents(form) - stampedCents));
  }
  const unread = formIds.filter(id => !dueCentsByFormId.has(id));
  if (unread.length > 0) return { ok: false, message: `entry form ${unread[0]} was not found` };
  return {
    ok: true,
    dues: { formIdByEntryId, storedCentsByEntryId, dueCentsByFormId, formEntries },
  };
}

/**
 * The same dues less what other open card pages on those forms can still collect. The lines
 * being bought are left out: a second page for the same class is settled by its own guards.
 */
export function lessOpenPages(
  dues: FormDues,
  openEntryIds: readonly string[],
  lines: readonly CardLine[]
): FormDues {
  const rows = new Map(dues.formEntries.map(entry => [entry.id, entry]));
  const buying = new Set(lines.map(line => rootOf(line.entryId, rows)?.id));
  const roots = new Map<string, FormEntryRow>();
  for (const id of openEntryIds) {
    const root = rootOf(id, rows);
    if (root?.payment_status === 'pending' && !buying.has(root.id)) roots.set(root.id, root);
  }
  const dueCentsByFormId = new Map(dues.dueCentsByFormId);
  for (const root of roots.values()) {
    const formId = root.registration_id;
    if (!formId) continue;
    const left = (dueCentsByFormId.get(formId) ?? 0) - (frozenEntryFeeCents(root) ?? 0);
    dueCentsByFormId.set(formId, Math.max(0, left));
  }
  return { ...dues, dueCentsByFormId };
}

export interface CardLine {
  entryId: string;
  /** What this line charges, service fee excluded. */
  cents: number;
}

/**
 * The lines that would take a form past what it owes, in input order. Lines are fitted one
 * at a time, so on a form that owes $30 the first $30 class fits and the next does not.
 */
export function linesOverFormDue(lines: readonly CardLine[], dues: FormDues): string[] {
  const left = new Map(dues.dueCentsByFormId);
  const over: string[] = [];
  for (const line of lines) {
    const formId = dues.formIdByEntryId.get(line.entryId);
    if (!formId) continue;
    const remaining = left.get(formId) ?? 0;
    if (line.cents > remaining) over.push(line.entryId);
    else left.set(formId, remaining - line.cents);
  }
  return over;
}

/** What the form behind a line `linesOverFormDue` returned still owes. */
export function dueCentsForEntry(entryId: string, dues: FormDues): number {
  return dues.dueCentsByFormId.get(dues.formIdByEntryId.get(entryId) ?? '') ?? 0;
}
