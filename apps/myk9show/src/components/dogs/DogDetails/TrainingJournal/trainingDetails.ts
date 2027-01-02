import type { TrainingDetails } from '@/types/training';
import { pluralize } from '@/utils/pluralize';

export const DISTRACTION_CHOICES = ['Food', 'Toy', 'Animal', 'Person', 'Noise'] as const;

/** The details worth saving, or null when the handler filled in none. */
export function cleanDetails(details: TrainingDetails): TrainingDetails | null {
  const kept = Object.entries(details).filter(([, value]) => {
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== '';
  });
  return kept.length > 0 ? (Object.fromEntries(kept) as TrainingDetails) : null;
}

/** Short tags for an entry card. */
export function detailTags(details: TrainingDetails | null | undefined): string[] {
  if (!details) return [];
  const { hides, found, falseAlerts, odor, hideAge, weather, blind, distractions, difficulty } =
    details;
  return [
    hides === 0 ? 'Blank search' : hides && `${hides} ${pluralize(hides, 'hide')}`,
    found !== undefined && `Found ${found}`,
    falseAlerts !== undefined && `False alerts: ${falseAlerts}`,
    odor,
    hideAge && `Hide sat ${hideAge}`,
    weather,
    blind === true && 'Blind',
    blind === false && 'Knew the hides',
    // The column accepts any JSON object, so the stored shape is not guaranteed.
    ...(Array.isArray(distractions) ? distractions : []),
    difficulty && `Difficulty ${difficulty} of 5`,
  ].filter((tag): tag is string => typeof tag === 'string' && tag !== '');
}

/** `list` with `item` added, or removed when already there. */
export const toggled = (list: readonly string[], item: string) =>
  list.includes(item) ? list.filter(value => value !== item) : [...list, item];
