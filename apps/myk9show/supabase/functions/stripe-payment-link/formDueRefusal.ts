// MYK9-3758: refuse a payment link that would collect more than the entry form still owes.
// The rule is _shared/formDueCap.ts. Links already out on the same form count against the
// balance, so two links cannot both collect it (links are made under the show's money lock).
// Deno-free so it runs under vitest.

import {
  dueCentsForEntry,
  lessOpenLinks,
  linesOverFormDue,
  loadFormDues,
  type CardLine,
  type FormDueClient,
} from '../_shared/formDueCap.ts';

export const FORM_OWES_NOTHING_MESSAGE =
  'This entry form already has enough money recorded to cover these classes.';
export const FORM_OWES_LESS_MESSAGE =
  'This entry form already has money recorded and owes less than these class fees.';
export const OPEN_LINK_COVERS_FORM_MESSAGE =
  'An open payment link for another class covers everything this entry form still owes.';
export const OPEN_LINK_LEAVES_LESS_MESSAGE =
  'An open payment link for another class leaves less than these class fees still to pay on this entry form.';
export const FORM_DUE_UNREADABLE_MESSAGE =
  'Could not check what this entry form still owes. Please try again.';

export interface FormDueRefusal {
  status: 409 | 503;
  error: string;
}

export async function refuseLinkOverFormDue(
  client: FormDueClient,
  lines: readonly CardLine[],
  /** The show's other payable links. */
  readOpenLinks: () => PromiseLike<{
    data: { entry_ids: string[] | null }[] | null;
    error: { message: string } | null;
  }>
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

  const open = await readOpenLinks();
  if (open.error) return unreadable(open.error.message);
  const openEntryIds = (open.data ?? []).flatMap(link => link.entry_ids ?? []);
  const left = lessOpenLinks(dues, openEntryIds);
  const [firstCovered] = linesOverFormDue(lines, left);
  if (!firstCovered) return null;
  const leavesSome = dueCentsForEntry(firstCovered, left) > 0;
  return {
    status: 409,
    error: leavesSome ? OPEN_LINK_LEAVES_LESS_MESSAGE : OPEN_LINK_COVERS_FORM_MESSAGE,
  };
}
