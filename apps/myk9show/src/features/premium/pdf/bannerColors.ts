/** MYK9-3403: the club's color on a Banner premium, readable on every surface. */
import type { GeneratedPremium } from '@/types/premium-types';
import {
  BANNER_PAPER_WARM,
  deriveBannerBrandColors,
} from '../../../../../../supabase/functions/_shared/bannerBrandColors.ts';

export function bannerPdfColors(data: Pick<GeneratedPremium, 'club'>, inkSaver: boolean) {
  if (inkSaver) return { band: '#ffffff', onBand: '#000000', accent: '#000000', fill: '#ffffff' };
  const colors = deriveBannerBrandColors(data.club?.accentColor);
  return {
    band: colors.flag,
    onBand: colors.textOnFlag,
    accent: colors.flagText,
    fill: BANNER_PAPER_WARM,
  };
}
