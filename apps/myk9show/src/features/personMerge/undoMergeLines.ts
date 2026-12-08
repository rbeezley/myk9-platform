/** Plain words for what an undo left in place (MYK9-2886). */
import type { LeftInPlace } from './useUndoMerge';

/** One plain line for a change the undo left where it was. */
export function leftInPlaceLine(item: LeftInPlace): string {
  const what = item.table.replace(/^auth\.users$/, 'sign-in').replace(/_/g, ' ');
  const field = item.column ? ` (${item.column.replace(/_/g, ' ')})` : '';
  return `${what}${field}: ${item.note ?? 'changed since the merge'}`;
}
