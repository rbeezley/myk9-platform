/** MYK9-3369: the few lines the Poster and Magazine covers set large, read from the premium facts. */
import type { CoverContext } from './coverContext';

export interface CoverFact {
  label: string;
  value: string;
}

/** Rows with nothing to say are left out, never printed as "TBD". */
export function coverFactRows({ facts }: CoverContext): CoverFact[] {
  const { preEntry } = facts.fees;
  return [
    { label: 'Dates', value: facts.dateRange },
    { label: 'Place', value: facts.venue },
    {
      label: 'Entry',
      value: preEntry !== null && preEntry > 0 ? `$${preEntry} per dog, per class` : '',
    },
    { label: 'Closes', value: facts.entry.closes ?? '' },
    { label: 'Enter', value: 'Online via myK9Show' },
  ].filter(row => row.value);
}

export function trialCountLabel({ facts }: CoverContext): string {
  const n = facts.trials.length;
  return n === 0 ? '' : `${n} ${n === 1 ? 'trial' : 'trials'}`;
}

/** An embedded PNG or JPEG is the only logo a PDF can be sure to draw. */
export function coverLogo({ data }: CoverContext): string | null {
  const url = data.club?.logoUrl ?? '';
  return /^data:image\/(png|jpe?g);/i.test(url) ? url : null;
}

/** The title's size, shrunk so the longest word of the show name never breaks or runs off. */
export function coverTitleSize(name: string, max: number, columnWidth: number): number {
  const longest = Math.max(1, ...name.split(/\s+/).map(word => word.length));
  return Math.min(max, Math.floor(columnWidth / (longest * 0.72)));
}
