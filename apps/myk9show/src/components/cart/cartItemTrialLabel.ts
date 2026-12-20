/**
 * Which trial a cart line is for (MYK9-3292).
 *
 * The same dog in the same class on Saturday and Sunday made two cart lines
 * that read identically, so an exhibitor could remove the wrong day or think
 * one was a duplicate charge. Each line names its trial's day and identity.
 * The identity reuses the check-in roster's resolver: name plus number when two
 * same-day trials share a name, and a "#n" suffix only when even that collides.
 */

import { buildTrialRingResolver } from '@/components/entries/management/checkInDesk/trialRingLabel';
import { formatTrialDayLabel } from '@/features/_shared/trialDateEligibility';

export interface CartTrialSource {
  id: string;
  name?: string | null | undefined;
  trial_number?: string | null | undefined;
  date: string | null;
}

/** Trial label by trial id, e.g. "Sat Jan 16 · Saturday T1"; the day or identity alone when the other is missing. */
export function cartTrialLabelsById(
  trials: readonly CartTrialSource[] | null | undefined
): ReadonlyMap<string, string> {
  // The read returns trials in no fixed order, and the "#n" suffix follows input order, so sort
  // first: a reload must never swap which line is "#1" (MYK9-3292, Codex round 2).
  const ordered = [...(trials ?? [])].sort(
    (a, b) => (a.date ?? '\uffff').localeCompare(b.date ?? '\uffff') || a.id.localeCompare(b.id)
  );
  const sources = ordered.map(trial => ({
    trialId: trial.id,
    trialName: trial.name,
    trialNumber: trial.trial_number,
    trialDate: trial.date,
  }));
  const identityOf = buildTrialRingResolver(sources);
  const labels = new Map<string, string>();
  for (const source of sources) {
    const label = [formatTrialDayLabel(source.trialDate), identityOf(source)]
      .filter(Boolean)
      .join(' · ');
    if (label) labels.set(source.trialId, label);
  }
  return labels;
}
