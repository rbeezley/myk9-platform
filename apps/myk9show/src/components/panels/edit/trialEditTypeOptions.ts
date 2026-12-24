import { resolveTrialTypeOptions } from '@/components/shows/wizard/steps/TrialConfigurationStep.helpers';

/** Kept for a trial whose show organization is not known to the panel. */
const GENERIC_TRIAL_TYPES = [
  'Scent Work',
  'Agility',
  'Obedience',
  'Rally',
  'Conformation',
  'Other',
];

/** The Trial Type choices in the edit panel: the wizard's, with no templates to wait for. */
export function trialEditTypeOptions(
  organization: string | undefined,
  currentValue: string | undefined
): string[] {
  if (organization) return resolveTrialTypeOptions(organization, [], currentValue);
  return currentValue && !GENERIC_TRIAL_TYPES.includes(currentValue)
    ? [currentValue, ...GENERIC_TRIAL_TYPES]
    : GENERIC_TRIAL_TYPES;
}

/** MYK9-2824: the Trial Number box shows a stored number only; an old name-valued one reads as empty, to be set. */
export function storedTrialNumberForEdit(stored: string | null | undefined): string {
  const trimmed = (stored ?? '').trim();
  return /^\d+$/.test(trimmed) ? trimmed : '';
}
