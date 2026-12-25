import type { ShowDayDetailRow } from '@/types/show-day-types';

export function markRowCheckedIn<T extends Record<string, unknown>>(
  rows: T[] | undefined,
  entryId: string
) {
  if (!rows) return rows;
  return rows.map(row =>
    row.id === entryId ? { ...row, check_in_status: 'checked-in' } : row
  ) as T[];
}

export function markShowDayDetailsCheckedIn(
  rows: ShowDayDetailRow[] | undefined,
  entryId: string
): ShowDayDetailRow[] | undefined {
  if (!rows) return rows;
  return rows.map(row => (row.id === entryId ? { ...row, check_in_status: 'checked-in' } : row));
}
