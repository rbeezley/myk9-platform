import { useMemo } from 'react';

import { buildReportPaperworkDescriptor } from '@/features/show-map/cockpit/buildReportPaperworkDescriptor';
import { isEmptyDescriptor } from '@/features/show-map/cockpit/printedSheetDescriptor';
import type { PaperworkDescriptor } from '@/features/show-map/cockpit/paperworkPrintState';
import type { ReportDbEntry, ReportScope } from '@/lib/reports/types';
import type { DbClass, DbTrial } from '@/types/database-mappings';

type DescriptorInput = Parameters<typeof buildReportPaperworkDescriptor>[0];

/**
 * The paperwork a Reports selection would print, for its printed status (moved out of the page,
 * MYK9-3317, unchanged). Armband labels pick their own scope and report their own descriptor.
 */
export function useReportPaperworkDescriptor(input: {
  reportType: string;
  scope: ReportScope;
  armbandDescriptor: PaperworkDescriptor | null;
  trials: unknown;
  classes: unknown;
  entries: unknown;
  assignedJudges: DescriptorInput['assignedJudges'];
}): PaperworkDescriptor | null {
  const { reportType, scope, armbandDescriptor, trials, classes, entries, assignedJudges } = input;
  return useMemo(() => {
    if (reportType === 'armband-labels') return armbandDescriptor;
    const descriptor = buildReportPaperworkDescriptor({
      reportId: reportType,
      scope,
      classes: (classes ?? []) as unknown as DescriptorInput['classes'],
      entries: (entries ?? []) as unknown as DescriptorInput['entries'],
      assignedJudges,
      printedSheets: {
        trials: (trials ?? []) as unknown as DbTrial[],
        classes: (classes ?? []) as unknown as DbClass[],
        entries: (entries ?? []) as unknown as ReportDbEntry[],
      },
    });
    // A sheet that prints nothing is never recorded, and has no status of its own.
    return descriptor && isEmptyDescriptor(descriptor) ? null : descriptor;
  }, [armbandDescriptor, reportType, scope, classes, entries, trials, assignedJudges]);
}
