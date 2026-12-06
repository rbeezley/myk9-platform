import { classRefundLabel } from '@/features/payments/classRefundAttribution';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { formatTrialLabel } from './entryFormTrialSummary';

/**
 * MYK9-2828: the entry form's one-class desk refunds, one label per class the ledger names and
 * that is still refunded (`classRefunded`, plan rule 3), in the form's order.
 */
export function entryFormClassRefundLabels(entries: readonly EntryManagementEntry[]): string[] {
  const trials = new Set(
    entries.flatMap(entry => entry.classes.map(cls => cls.trialId ?? cls.trialNumber ?? ''))
  );
  const multiTrial = trials.size > 1;
  return entries
    .filter(entry => entry.classRefunded === true)
    .flatMap(entry =>
      entry.classes.map(cls =>
        classRefundLabel(
          entry.dogName,
          cls.name,
          multiTrial ? formatTrialLabel(cls.trialDate, cls.trialNumber) || undefined : undefined
        )
      )
    );
}
