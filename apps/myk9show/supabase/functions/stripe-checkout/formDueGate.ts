// MYK9-3758: refuse a cart whose Finish Payment lines would collect more than the entry form
// still owes. A new class is a new purchase and is not capped. Deno-free so vitest covers it.

import {
  dueCentsForEntry,
  linesOverFormDue,
  loadFormDues,
  type CardLine,
  type FormDueClient,
} from '../_shared/formDueCap.ts';
import { cardPageRefusalStatus, type CardPageRefusal } from '../_shared/cardPageReservation.ts';
import { dollars } from '../_shared/refundAlertCopy.ts';
import type { WaiverRefusal } from './waiverGate.ts';

export const FORM_PAID_MESSAGE =
  'The money already recorded on your entry form covers the classes you entered before. Remove them from this cart. Nobody has been charged. If a class still shows as unpaid, ask the show secretary.';
export const ENTRY_MISMATCH_MESSAGE =
  'A class in this cart no longer matches its entry. Remove it from the cart and finish paying from My Shows. Nobody has been charged.';
export const FORM_DUE_CHECK_FAILED_MESSAGE =
  'We could not check what your entry form still owes. Nobody has been charged. Please try again.';

const PAGE_REFUSED_MESSAGES: Record<CardPageRefusal, string> = {
  paid: 'A card payment for this entry form is already processing. Give it a few seconds, then check My Shows.',
  not_due:
    'A class in this cart is already paid or no longer needs a payment. Remove it from this cart. Nobody has been charged.',
  over_due:
    'What your entry form owes just changed. Nobody has been charged. Reload this page and try again.',
  opening:
    'Another payment page is being opened for this entry form. Nobody has been charged. Please try again in a moment.',
  unavailable:
    'We could not safely close an earlier payment page for this entry form. Please try again in a moment.',
};

/** MYK9-3780: the answer when a Finish Payment page may not be opened. */
export function cardPageRefusal(refusal: CardPageRefusal): {
  status: 409 | 503;
  body: { error: string };
} {
  return {
    status: cardPageRefusalStatus(refusal),
    body: { error: PAGE_REFUSED_MESSAGES[refusal] },
  };
}

export function formOwesLessMessage(dueCents: number): string {
  const due = `$${dollars(dueCents)}`;
  return `Your entry form already has money recorded and still owes ${due}, less than this cart charges for the classes you entered before. Remove some of those classes until they come to ${due} or less, or pay the show secretary directly. Nobody has been charged.`;
}

interface CartLine {
  id: string;
  dog_id: string;
  class_id: string;
  entry_id: string | null;
}

export interface CartFormDueInput {
  items: readonly CartLine[];
  centsByItemId: ReadonlyMap<string, number>;
  /** loadStoredEntryJunior's rows: the dog and class each named entry really has. */
  storedEntries: ReadonlyMap<string, { dog_id: string | null; class_id: string | null }>;
}

export async function decideCartFormDue(
  client: FormDueClient,
  { items, centsByItemId, storedEntries }: CartFormDueInput
): Promise<{ kind: 'allow'; lines: CardLine[] } | WaiverRefusal> {
  const refuse = (error: string): WaiverRefusal => ({
    kind: 'refuse',
    status: 409,
    body: { error },
  });
  const unreadable = (message: string): WaiverRefusal => ({
    kind: 'refuse',
    status: 503,
    body: { error: FORM_DUE_CHECK_FAILED_MESSAGE },
    diagnostic: `entry form due read failed: ${message}`,
  });

  const lines: CardLine[] = [];
  for (const item of items) {
    if (!item.entry_id) continue;
    // entry_id is client-writable; the cart policy proves only the dog. An entry of any
    // other dog is refused before its form is read, so no one learns another form's balance.
    const entry = storedEntries.get(item.entry_id);
    if (entry?.dog_id !== item.dog_id || entry.class_id !== item.class_id) {
      return refuse(ENTRY_MISMATCH_MESSAGE);
    }
    lines.push({ entryId: item.entry_id, cents: centsByItemId.get(item.id) ?? 0 });
  }
  if (lines.length === 0) return { kind: 'allow', lines };

  const loaded = await loadFormDues(
    client,
    lines.map(line => line.entryId)
  );
  if (!loaded.ok) return unreadable(loaded.message);
  const { dues } = loaded;
  const [firstOver] = linesOverFormDue(lines, dues);
  if (!firstOver) return { kind: 'allow', lines };
  const due = dueCentsForEntry(firstOver, dues);
  return refuse(due > 0 ? formOwesLessMessage(due) : FORM_PAID_MESSAGE);
}
