/** Plain words for what an undo left in place or found added since (MYK9-2886). */
import { formatShortDate } from '@/lib/format/dates';
import type { AddedSince, LeftInPlace, RowId } from './useUndoMerge';

function tableWords(table: string): string {
  return table.replace(/^auth\.users$/, 'sign-in').replace(/_/g, ' ');
}

/** The row's name when it has one, else its short id, so two dogs never read the same. */
function rowWords(label: string | null | undefined, rowId: RowId | null | undefined): string {
  if (label) return ` "${label}"`;
  const id = rowId?.id ?? (rowId ? Object.values(rowId)[0] : null);
  return id == null ? '' : ` #${String(id).slice(0, 8)}`;
}

/** One plain line for a change the undo left where it was. */
export function leftInPlaceLine(item: LeftInPlace): string {
  const field = item.column ? ` (${item.column.replace(/_/g, ' ')})` : '';
  return `${tableWords(item.table)}${rowWords(item.label, item.rowId)}${field}: ${item.note ?? 'changed since the merge'}`;
}

/** One plain line for a row created for the kept record after the merge. */
export function addedSinceLine(item: AddedSince): string {
  return `${tableWords(item.table)}${rowWords(item.label, item.rowId)} (${item.column.replace(/_/g, ' ')}), added ${formatShortDate(item.createdAt)}`;
}
