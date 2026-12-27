import { useEffect, useState } from 'react';
import type { ReportDataSet, ReportDefinition } from '@/lib/reports/types';

interface BuiltReportPdf {
  dataSet: ReportDataSet;
  report: ReportDefinition | undefined;
  sortOrder: string;
  layout: string | undefined;
  retryKey: number;
  bytes: Uint8Array | null;
  error: string | null;
}

/**
 * Builds a `buildPdf` report once per selection, not on every render. The renderer loads jsPDF on
 * demand (MYK9-2582), so the bytes arrive asynchronously and are kept with the inputs they were
 * built from: a result for an older selection is never shown as the current one. A throw from the
 * renderer comes back as `error` so it can be shown inline with a retry, never left to blank the
 * pane or bubble to an error boundary. `retryKey` re-runs the build after a transient failure.
 */
export function useBuiltReportPdf(
  dataSet: ReportDataSet | null,
  report: ReportDefinition | undefined,
  sortOrder: string,
  retryKey: number,
  layout?: string
): BuiltReportPdf | null {
  const [built, setBuilt] = useState<BuiltReportPdf | null>(null);

  useEffect(() => {
    if (!dataSet || !report?.buildPdf) return;
    let superseded = false;
    const settle = (bytes: Uint8Array | null, error: string | null) => {
      if (!superseded) setBuilt({ dataSet, report, sortOrder, layout, retryKey, bytes, error });
    };
    Promise.resolve()
      .then(() => report.buildPdf!(dataSet, sortOrder, layout))
      .then(
        bytes => settle(bytes, null),
        (error: unknown) =>
          settle(null, error instanceof Error ? error.message : 'Could not build the PDF.')
      );
    return () => {
      superseded = true;
    };
  }, [dataSet, report, sortOrder, layout, retryKey]);

  return built &&
    built.dataSet === dataSet &&
    built.report === report &&
    built.sortOrder === sortOrder &&
    built.layout === layout &&
    built.retryKey === retryKey
    ? built
    : null;
}
