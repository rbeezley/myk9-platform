import { DEFAULT_PREMIUM_STYLE, type PremiumStyle } from '@/types/premium-types';

/**
 * Whether a new show's style is the secretary's own choice rather than the one filled in from
 * the club. A draft that never recorded it (older, or untouched) counts a non-default style.
 */
export function isStyleChosen(show: {
  style?: PremiumStyle | undefined;
  styleInherited?: boolean | undefined;
}): boolean {
  if (show.styleInherited !== undefined) return !show.styleInherited;
  return show.style !== undefined && show.style !== DEFAULT_PREMIUM_STYLE;
}
