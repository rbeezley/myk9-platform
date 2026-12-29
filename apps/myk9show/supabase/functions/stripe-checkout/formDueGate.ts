// MYK9-3758: refuse a cart whose Finish Payment lines would collect more than the entry form
// still owes. A new class is a new purchase and is not capped. Deno-free so vitest covers it.

import { linesOverFormDue, loadFormDues, type FormDueClient } from '../_shared/formDueCap.ts';
import { dollars } from '../_shared/refundAlertCopy.ts';
import type { WaiverRefusal } from './waiverGate.ts';

export const FORM_PAID_MESSAGE =
  'The money already recorded on your entry form covers the classes you entered before. Remove them from this cart. Nobody has been charged. If a class still shows as unpaid, ask the show secretary.';
export const FORM_DUE_CHECK_FAILED_MESSAGE =
  'We could not check what your entry form still owes. Nobody has been charged. Please try again.';

export function formOwesLessMessage(dueCents: number): string {
  const due = `$${dollars(dueCents)}`;
  return `Your entry form already has money recorded and still owes ${due}, less than this cart charges for the classes you entered before. Remove some of those classes until they come to ${due} or less, or pay the show secretary directly. Nobody has been charged.`;
}

export async function decideCartFormDue(
  client: FormDueClient,
  items: readonly { id: string; entry_id: string | null }[],
  centsByItemId: ReadonlyMap<string, number>
): Promise<{ kind: 'allow' } | WaiverRefusal> {
  const lines = items.flatMap(item =>
    item.entry_id ? [{ entryId: item.entry_id, cents: centsByItemId.get(item.id) ?? 0 }] : []
  );
  if (lines.length === 0) return { kind: 'allow' };
  const loaded = await loadFormDues(
    client,
    lines.map(line => line.entryId)
  );
  if (!loaded.ok) {
    return {
      kind: 'refuse',
      status: 503,
      body: { error: FORM_DUE_CHECK_FAILED_MESSAGE },
      diagnostic: `entry form due read failed: ${loaded.message}`,
    };
  }
  const { dues } = loaded;
  const [firstOver] = linesOverFormDue(lines, dues);
  if (!firstOver) return { kind: 'allow' };
  const due = dues.dueCentsByFormId.get(dues.formIdByEntryId.get(firstOver)!) ?? 0;
  return {
    kind: 'refuse',
    status: 409,
    body: { error: due > 0 ? formOwesLessMessage(due) : FORM_PAID_MESSAGE },
  };
}
