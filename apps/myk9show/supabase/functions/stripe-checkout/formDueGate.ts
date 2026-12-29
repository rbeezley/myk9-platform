// MYK9-3758: refuse a cart whose Finish Payment lines would collect more than the entry form
// still owes. A new class is a new purchase and is not capped. Deno-free so vitest covers it.

import {
  dueCentsForEntry,
  lessOpenPages,
  linesOverFormDue,
  loadFormDues,
  type FormDueClient,
} from '../_shared/formDueCap.ts';
import { readOpenCardEntryIds, type OpenCardPageClient } from '../_shared/openCardPages.ts';
import { dollars } from '../_shared/refundAlertCopy.ts';
import type { WaiverRefusal } from './waiverGate.ts';

export const FORM_PAID_MESSAGE =
  'The money already recorded on your entry form covers the classes you entered before. Remove them from this cart. Nobody has been charged. If a class still shows as unpaid, ask the show secretary.';
export const ENTRY_MISMATCH_MESSAGE =
  'A class in this cart no longer matches its entry. Remove it from the cart and finish paying from My Shows. Nobody has been charged.';
export const OPEN_PAGE_MESSAGE =
  'Another card payment, such as a payment link from the show secretary, is already open for classes on your entry form, and paying both would charge you more than you owe. Pay that one, or ask the show secretary. Nobody has been charged.';
export const FORM_DUE_CHECK_FAILED_MESSAGE =
  'We could not check what your entry form still owes. Nobody has been charged. Please try again.';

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
  showId: string;
  items: readonly CartLine[];
  centsByItemId: ReadonlyMap<string, number>;
  /** loadStoredEntryJunior's rows: the dog and class each named entry really has. */
  storedEntries: ReadonlyMap<string, { dog_id: string | null; class_id: string | null }>;
}

export async function decideCartFormDue(
  client: FormDueClient & OpenCardPageClient,
  { showId, items, centsByItemId, storedEntries }: CartFormDueInput
): Promise<{ kind: 'allow' } | WaiverRefusal> {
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

  const lines: { entryId: string; cents: number }[] = [];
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
  if (lines.length === 0) return { kind: 'allow' };

  const loaded = await loadFormDues(
    client,
    lines.map(line => line.entryId)
  );
  if (!loaded.ok) return unreadable(loaded.message);
  const { dues } = loaded;
  const [firstOver] = linesOverFormDue(lines, dues);
  if (firstOver) {
    const due = dueCentsForEntry(firstOver, dues);
    return refuse(due > 0 ? formOwesLessMessage(due) : FORM_PAID_MESSAGE);
  }
  if (dues.formIdByEntryId.size === 0) return { kind: 'allow' };

  const open = await readOpenCardEntryIds(client, showId);
  if (!open.ok) return unreadable(open.message);
  const left = lessOpenPages(dues, open.entryIds, lines);
  return linesOverFormDue(lines, left).length > 0 ? refuse(OPEN_PAGE_MESSAGE) : { kind: 'allow' };
}
