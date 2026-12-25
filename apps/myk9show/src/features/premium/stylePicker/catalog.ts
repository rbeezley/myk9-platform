import type { PremiumStyle } from '@/types/premium-types';
import { isScentTrialType } from '@/types/template.types';

/** Picker order: the default first, then the one recommended for scent work (MYK9-3405). */
export const STYLE_PICKER_ORDER: readonly PremiumStyle[] = [
  'monogram',
  'fieldGuide',
  'magazine',
  'poster',
  'heritage',
  'gazette',
  'banner',
  'headline',
];

/** The owner-approved "best suited for" lines (MYK9-3405). `card` sits under the thumbnail. */
const STYLE_FIT: Record<PremiumStyle, { card: string; full: string }> = {
  monogram: {
    card: 'Default for new clubs',
    full: 'Any club or sport. Elegant, professional and timeless.',
  },
  fieldGuide: {
    card: 'Warm and outdoorsy',
    full: 'Scent work clubs. Warm, distinctive and outdoorsy.',
  },
  magazine: {
    card: 'Polished and editorial',
    full: 'Clubs that want a sophisticated, editorial look.',
  },
  poster: { card: 'Bold and memorable', full: 'Clubs that want a bold, memorable personality.' },
  heritage: {
    card: 'Formal and traditional',
    full: 'Long-standing clubs that want a formal, traditional look.',
  },
  gazette: {
    card: 'Newspaper with detail',
    full: 'Clubs with a lot to tell, laid out like a newspaper.',
  },
  banner: {
    card: 'Strong color, quick facts',
    full: 'Clubs that want their color up front and facts at a glance.',
  },
  headline: {
    card: 'Clean and modern',
    full: 'Clubs that want a plain, modern page with little decoration.',
  },
};

const SCENT_WORK_RECOMMENDATION = 'Recommended for scent work';

export function isRecommended(style: PremiumStyle, scentWork: boolean): boolean {
  return scentWork && style === 'fieldGuide';
}

export function styleCardLine(style: PremiumStyle, scentWork: boolean): string {
  return isRecommended(style, scentWork) ? SCENT_WORK_RECOMMENDATION : STYLE_FIT[style].card;
}

export function styleBestFor(style: PremiumStyle): string {
  return STYLE_FIT[style].full;
}

/** Sample pictures of each style, shipped in `public/` and left out of the offline precache. */
export function styleImage(style: PremiumStyle, kind: 'thumb' | 'page' | 'premium'): string {
  return `/style-previews/${style === 'fieldGuide' ? 'field-guide' : style}-${kind}.webp`;
}

/** True when any trial is a scent sport (Scent Work, Nosework or Scent Detection). */
export function isScentWork(trialTypes: ReadonlyArray<string | null | undefined>): boolean {
  return trialTypes.some(isScentTrialType);
}
