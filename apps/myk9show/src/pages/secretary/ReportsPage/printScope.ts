import { formatClassLabel } from '@/lib/utils';
import type { ReportDefinition } from '@/lib/reports/types';

import { formatTrialOptionLabel } from '@/lib/reports/trialOptionLabel';

interface PrintScopeInput {
  report: Pick<ReportDefinition, 'scopes' | 'supportsDogFilter'> & { id?: string };
  showName: string | undefined;
  trialId: string;
  classId: string;
  dogId: string;
  trials: ReadonlyArray<{ id: string; name: string; trial_number: string; date: string }>;
  classes: ReadonlyArray<{
    id: string;
    name: string;
    element: string;
    level: string;
    section: string;
  }>;
  dogLabel?: string | undefined;
  /** A picked judge's day; it replaces the trial and class picks. */
  judgeDayLabel?: string | undefined;
}

/**
 * MYK9-3251: the exact scope Print and Download act on, said once above them. Built from the same
 * trial, class and dog picks the preview reads (owner: "preview and print scope must name the same
 * trial and classes"), so the line and the preview cannot disagree.
 */
/**
 * Reports that print ONE dog when no dog is picked, and what they print instead. The transfer
 * form renders the first live entry of each class it prints (AKCScentWorkTransferFormPreview), so "All dogs"
 * would promise forms it never prints.
 */
const DOG_WHEN_NONE_PICKED: Readonly<Record<string, string>> = {
  'akc-scent-work-transfer-form': 'First eligible dog in each class',
};

export function describePrintScope(input: PrintScopeInput): string[] {
  const { report, trialId, classId, dogId } = input;
  const parts: string[] = [];
  if (input.showName) parts.push(input.showName);
  const hasTrial = report.scopes.includes('trial') || report.scopes.includes('class');
  if (input.judgeDayLabel) {
    parts.push(input.judgeDayLabel);
  } else if (hasTrial) {
    const trial = input.trials.find(t => t.id === trialId);
    // A pick that names an id the options do not hold yet (offline, still loading) is not "All".
    parts.push(
      trialId === 'all' ? 'All trials' : trial ? formatTrialOptionLabel(trial) : 'Chosen trial'
    );
    if (report.scopes.includes('class')) {
      const cls = input.classes.find(c => c.id === classId);
      parts.push(
        classId === 'all'
          ? 'All classes'
          : cls
            ? formatClassLabel(cls.element, cls.level, cls.name, cls.section) || 'Class'
            : 'Chosen class'
      );
    }
  } else {
    parts.push('Whole show');
  }
  if (report.supportsDogFilter) {
    const noneDog = (report.id && DOG_WHEN_NONE_PICKED[report.id]) || 'All dogs';
    parts.push(dogId === 'all' ? noneDog : (input.dogLabel ?? 'Chosen dog'));
  }
  return parts;
}
