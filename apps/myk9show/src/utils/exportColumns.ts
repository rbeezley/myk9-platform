/**
 * Column choice for CSV exports (MYK9-3113): which columns a secretary wants, remembered per
 * export on this device. Pure helpers; the dialog is `ExportColumnsDialog`.
 */

const STORAGE_PREFIX = 'myk9:export-columns:';

/** Keeps only the chosen headers (and their cells), in the export's original order. */
export function selectExportColumns<Cell>(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<Cell>>,
  selected: readonly string[]
): { headers: string[]; rows: Cell[][] } {
  const keep = headers.map(header => selected.includes(header));
  return {
    headers: headers.filter((_, index) => keep[index]),
    rows: rows.map(row => row.filter((_, index) => keep[index])),
  };
}

/**
 * The columns to pre-select: the saved choice minus any column that no longer exists, or every
 * column when nothing usable was saved.
 */
export function resolveSavedColumns(
  headers: readonly string[],
  saved: readonly string[] | null
): string[] {
  if (!saved) return [...headers];
  const kept = headers.filter(header => saved.includes(header));
  return kept.length > 0 ? kept : [...headers];
}

export function loadExportColumns(exportId: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + exportId);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every(item => typeof item === 'string') ? parsed : null;
  } catch {
    return null;
  }
}

export function saveExportColumns(exportId: string, columns: readonly string[]): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + exportId, JSON.stringify(columns));
  } catch {
    // Storage full or blocked: the choice just is not remembered.
  }
}
