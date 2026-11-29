// MYK9-2506: who each receipt goes to. Deno-free so vitest can import it.
//
// A receipt goes to the dog's OWNER (`_shared/exhibitorRecipient.ts`), never to the person who
// filled in the form: that person only decides who may ASK for the receipt (index.ts). A form
// with dogs of two owners sends each owner one receipt for only their own dogs and fees.

import {
  groupEntriesByOwner,
  ownerEmail,
  type OwnedEntry,
  type OwnerPerson,
} from '../_shared/exhibitorRecipient.ts';
import { payAtShowMethod } from './registrationEmailHtml.ts';
import { summarizeSubmission, type SubmittedEntryRow } from './submissionReceipt.ts';

export type ReceiptEntryRow = OwnedEntry & SubmittedEntryRow;

export interface OwnerReceipt<T extends ReceiptEntryRow> {
  to: string;
  firstName: string;
  entries: T[];
  subtotal: number;
  discount: number | undefined;
  total: number;
  payAtShow: 'check' | 'cash' | undefined;
  /** Appended to a resend's Resend key so two owners' receipts are two messages. */
  keySuffix: string;
}

export interface ReceiptPlan<T extends ReceiptEntryRow> {
  receipts: OwnerReceipt<T>[];
  /** Entries whose owner has no address (or that have no owner): no receipt can reach them. */
  unreachableIds: string[];
}

/**
 * Plans one receipt per owner with an address. `submission`: the entries a check or cash
 * submission just created, so each receipt totals its own entries. Otherwise a resend of the
 * form as it stands: one owner keeps the form's own totals and payment; with several owners the
 * form's totals are not any one owner's, so each receipt totals that owner's entries.
 */
export function planOwnerReceipts<T extends ReceiptEntryRow>(args: {
  entries: T[];
  submission: boolean;
  registration: {
    total_amount?: number | null;
    discount_amount?: number | null;
    payment_method?: string | null;
    payment_status?: string | null;
  };
}): ReceiptPlan<T> {
  const groups = groupEntriesByOwner(args.entries);
  const formTotals = !args.submission && groups.length === 1;
  const receipts: OwnerReceipt<T>[] = [];
  const unreachableIds: string[] = [];
  for (const group of groups) {
    const to = group.ownerId ? ownerEmail(group.owner) : null;
    if (!to) {
      unreachableIds.push(...group.entries.map(entry => entry.id));
      continue;
    }
    const own = summarizeSubmission(group.entries);
    receipts.push({
      to,
      firstName: firstNameOf(group.owner),
      entries: group.entries,
      subtotal: formTotals ? args.registration.total_amount || 0 : own.totalCents,
      discount: formTotals ? (args.registration.discount_amount ?? undefined) : 0,
      total: formTotals ? args.registration.total_amount || 0 : own.totalCents,
      payAtShow: formTotals
        ? payAtShowMethod(args.registration.payment_method, args.registration.payment_status)
        : own.payAtShow,
      keySuffix: groups.length === 1 ? '' : `:${group.ownerId}`,
    });
  }
  return { receipts, unreachableIds };
}

function firstNameOf(owner: OwnerPerson | null): string {
  return owner?.first_name?.trim() || 'there';
}
