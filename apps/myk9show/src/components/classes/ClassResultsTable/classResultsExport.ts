import { dropExportColumns, exportRowsCsv } from '@/utils/downloadCsv';
import type { ScoringRow } from './types';

/** The one results export: the header Actions "Export CSV" (staff only). */
export const CLASS_RESULTS_EXPORT_HEADERS = [
  'Armband',
  'Dog',
  'Handler',
  'Placement',
  'Qualification',
  'Search Time',
  'Faults',
] as const;

export function classResultsExportRows(rows: readonly ScoringRow[]): (string | number | null)[][] {
  return rows.map(row => [
    row.armband,
    row.dogName,
    row.handlerName,
    row.placement,
    row.qualification,
    row.searchTime,
    row.faults,
  ]);
}

export function exportClassResults(rows: readonly ScoringRow[], omit: readonly string[] = []) {
  const { headers, rows: cells } = dropExportColumns(
    CLASS_RESULTS_EXPORT_HEADERS,
    classResultsExportRows(rows),
    omit
  );
  exportRowsCsv('class-results', headers, cells);
}
