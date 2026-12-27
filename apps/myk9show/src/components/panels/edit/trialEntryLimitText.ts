import { parseLimitInput } from '@/components/shows/wizard/steps/wizardLimits';

/** A trial's entry limit as Edit Trial's box shows it; no limit is an empty box (MYK9-3672). */
export const trialLimitText = (limit: number | null | undefined) => (limit ? String(limit) : '');

/** Why the typed limit cannot be saved, or null. */
export function trialLimitTextError(text: string): string | null {
  const input = parseLimitInput(text);
  return input.kind === 'error' ? input.message : null;
}

/** The limit to store: `null` clears it. */
export function limitTextToSave(text: string): number | null {
  const input = parseLimitInput(text);
  return input.kind === 'set' ? input.value : null;
}
