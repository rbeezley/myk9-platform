// MYK9-3758: refuse a payment link that would collect more than the entry form still owes.
// The rule is _shared/formDueCap.ts. Card pages already open on the same form count against
// the balance, so two pages cannot both collect it. Deno-free so it runs under vitest.

import {
  dueCentsForEntry,
  lessOpenPages,
  linesOverFormDue,
  loadFormDues,
  type CardLine,
  type FormDueClient,
} from '../_shared/formDueCap.ts';
import { readOpenCardEntryIds, type OpenCardPageClient } from '../_shared/openCardPages.ts';

export const FORM_OWES_NOTHING_MESSAGE =
  'This entry form already has enough money recorded to cover these classes.';
export const FORM_OWES_LESS_MESSAGE =
  'This entry form already has money recorded and owes less than these class fees.';
export const OPEN_PAGE_COVERS_FORM_MESSAGE =
  'A card payment already open for another class covers everything this entry form still owes.';
export const OPEN_PAGE_LEAVES_LESS_MESSAGE =
  'A card payment already open for another class leaves less than these class fees still to pay on this entry form.';
export const FORM_DUE_UNREADABLE_MESSAGE =
  'Could not check what this entry form still owes. Please try again.';

export interface FormDueRefusal {
  status: 409 | 503;
  error: string;
}

export async function refuseLinkOverFormDue(
  client: FormDueClient & OpenCardPageClient,
  showId: string,
  lines: readonly CardLine[]
): Promise<FormDueRefusal | null> {
  const unreadable = (message: string): FormDueRefusal => {
    console.error('Could not read what the entry form still owes:', message);
    return { status: 503, error: FORM_DUE_UNREADABLE_MESSAGE };
  };
  const loaded = await loadFormDues(
    client,
    lines.map(line => line.entryId)
  );
  if (!loaded.ok) return unreadable(loaded.message);
  const { dues } = loaded;

  const [firstOver] = linesOverFormDue(lines, dues);
  if (firstOver) {
    const owesSome = dueCentsForEntry(firstOver, dues) > 0;
    return { status: 409, error: owesSome ? FORM_OWES_LESS_MESSAGE : FORM_OWES_NOTHING_MESSAGE };
  }
  if (dues.formIdByEntryId.size === 0) return null;

  const open = await readOpenCardEntryIds(client, showId);
  if (!open.ok) return unreadable(open.message);
  const left = lessOpenPages(dues, open.entryIds, lines);
  const [firstCovered] = linesOverFormDue(lines, left);
  if (!firstCovered) return null;
  const leavesSome = dueCentsForEntry(firstCovered, left) > 0;
  return {
    status: 409,
    error: leavesSome ? OPEN_PAGE_LEAVES_LESS_MESSAGE : OPEN_PAGE_COVERS_FORM_MESSAGE,
  };
}
