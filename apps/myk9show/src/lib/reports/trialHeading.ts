import { formatTrialLabel } from '@myk9/core';
import { formatCatalogDate } from './catalogFields';

/** "Trial label — date", for reports that must say which trial a class belongs to. */
export function trialHeading(
  trial: { name?: string | undefined; trialNumber: string; date: string } | undefined
): string {
  if (!trial) return '';
  const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
  const date = formatCatalogDate(trial.date);
  return date ? `${label} — ${date}` : label;
}
