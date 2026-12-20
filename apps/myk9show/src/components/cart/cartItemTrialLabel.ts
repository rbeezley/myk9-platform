/**
 * Which trial a cart line is for (MYK9-3292).
 *
 * The same dog in the same class on Saturday and Sunday made two cart lines
 * that read identically, so an exhibitor could remove the wrong day or think
 * one was a duplicate charge. Each line names its trial's day and the
 * secretary's trial label, which also separates two trials on one day.
 */

import { formatTrialLabel } from '@myk9/core';
import { formatTrialDayLabel } from '@/features/_shared/trialDateEligibility';

export interface CartTrialSource {
  id: string;
  name?: string | null | undefined;
  date: string | null;
}

/** "Sat Jan 16 · Saturday T1"; the day or the name alone when the other is missing. */
export function formatCartTrialLabel(trial: Omit<CartTrialSource, 'id'>): string | null {
  const day = formatTrialDayLabel(trial.date);
  const name = trial.name?.trim() ? formatTrialLabel({ name: trial.name }) : null;
  const label = [day, name].filter(Boolean).join(' · ');
  return label || null;
}

/** Trial label by trial id, for the cart's lines. */
export function cartTrialLabelsById(
  trials: readonly CartTrialSource[] | null | undefined
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  for (const trial of trials ?? []) {
    const label = formatCartTrialLabel(trial);
    if (label) labels.set(trial.id, label);
  }
  return labels;
}
