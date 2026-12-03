import {
  classifyRawEntryAttention,
  resolveRawMoneyEntry,
} from '@/features/entry-operations/attentionClassification';
import type { RawOperationalEntryInput } from '@/features/entry-operations/attentionClassification';
import { formMoneyCovered } from '@/components/entries/management/enrollmentPayment';
import type { EntryLike } from './attention';

/** The enrollment (entry form) money a raw entry row carries. */
interface RawFormMoney {
  total_amount?: number | null;
  paid_amount?: number | null;
  card_covered_cents?: number | null;
  refund_amount?: number | null;
  payment_status?: string | null;
}

/** A raw entry row with its form: the subset of `SecretaryEntry` the count reads. */
export interface PaymentDueEntryLike extends EntryLike {
  registration_id?: string | null;
  stripe_payment_intent_id?: string | null;
  registration?: RawFormMoney | null;
}

/**
 * The form the entry hangs off, keyed as `groupEntriesByEnrollment` keys it, so the count and the
 * Entries list's Payment due queue name the same forms.
 */
function formKey(entry: PaymentDueEntryLike, index: number): string {
  if (entry.registration_id) return entry.registration_id;
  if (entry.stripe_payment_intent_id) return `pi:${entry.stripe_payment_intent_id}`;
  return `entry:${entry.id ?? `row-${index}`}`;
}

/**
 * Whether the form's own money covers it. `enrollments.total_amount` is CENTS, `paid_amount` and
 * `refund_amount` are DOLLARS (MYK9-2695); `enrollmentPayment` owns that arithmetic.
 */
function rawFormCovered(entry: PaymentDueEntryLike): boolean {
  const registration = entry.registration;
  if (!entry.registration_id || registration?.total_amount == null) return false;
  return formMoneyCovered({
    enrollmentId: entry.registration_id,
    totalAmount: registration.total_amount,
    totalAmountUnit: 'cents',
    paidAmount: registration.paid_amount ?? 0,
    cardCoveredAmount: (registration.card_covered_cents ?? 0) / 100,
    entries: [{ enrollmentRefundAmount: registration.refund_amount ?? null }],
  } as Parameters<typeof formMoneyCovered>[0]);
}

/**
 * MYK9-2724: entry forms that still owe money, one per form. The server cascade stamps every
 * entry on a part-paid form `pending`, so counting entries read "Resolve 2 payments" for one
 * form owing $30 once. A form counts when an entry on it is due by the shared entry classifier
 * and its own money does not cover it; a form with no loaded enrollment row falls back to the
 * entry statuses alone.
 */
export function countFormsOwingPayment(entries: readonly PaymentDueEntryLike[]): number {
  const owing = new Set<string>();
  const covered = new Map<string, boolean>();
  entries.forEach((entry, index) => {
    const due = classifyRawEntryAttention(
      entry as RawOperationalEntryInput,
      entries as readonly RawOperationalEntryInput[]
    ).includes('payment_due');
    if (!due) return;
    // A move-up destination is money-neutral: its form is the source's (MYK9-639), as the
    // Entries list groups it after `withEntryManagementMoneyRoots`.
    const moneyEntry = resolveRawMoneyEntry(entry, entries as readonly RawOperationalEntryInput[]);
    const root = moneyEntry as PaymentDueEntryLike;
    const key = formKey(root, index);
    if (!covered.has(key)) covered.set(key, rawFormCovered(root));
    if (!covered.get(key)) owing.add(key);
  });
  return owing.size;
}
