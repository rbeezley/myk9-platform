// MYK9-3758: refuse a payment link that would collect more than the entry form still owes.
// The rule is _shared/formDueCap.ts; this adds what only links need: other links already
// out on the same form count against the balance, so two links cannot both collect it.
// Deno-free so it runs under vitest.

import {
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
  'An open payment link for another class already covers what this entry form still owes.';
export const FORM_DUE_UNREADABLE_MESSAGE =
  'Could not check what this entry form still owes. Please try again.';

export interface FormDueRefusal {
  status: 409 | 503;
  error: string;
}

export async function refuseLinkOverFormDue(
  client: FormDueClient,
  lines: readonly CardLine[],
  /** Entry ids of the show's other payable links. */
  readOpenLinkEntryIds: () => PromiseLike<{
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
    const due = dues.dueCentsByFormId.get(dues.formIdByEntryId.get(firstOver)!) ?? 0;
    return { status: 409, error: due > 0 ? FORM_OWES_LESS_MESSAGE : FORM_OWES_NOTHING_MESSAGE };
  }
  if (dues.formIdByEntryId.size === 0) return null;

  const openLinks = await readOpenLinkEntryIds();
  if (openLinks.error) return unreadable(openLinks.error.message);
  const openEntryIds = (openLinks.data ?? []).flatMap(link => link.entry_ids ?? []);
  return linesOverFormDue(lines, lessOpenLinks(dues, openEntryIds)).length > 0
    ? { status: 409, error: OPEN_LINK_COVERS_FORM_MESSAGE }
    : null;
}
