/** Assembles Banner presentation metadata around the canonical landing facts. */

import { useMemo } from 'react';
import type { Trial } from '@/components/trials/types/trial.types';
import { useLandingShowData } from '@/features/_shared/landing/useLandingShowData';
import type { Show } from '@/types/show-types';
import { useBannerBrandColor } from '../hooks/useBannerBrandColor';
import type { BannerJudge, BannerLandingData } from './types';

export function useBannerLandingData(
  show: Show | null | undefined,
  currentTrial: Trial | null | undefined,
  allTrials: Trial[]
): BannerLandingData {
  const shared = useLandingShowData(show, currentTrial, allTrials);
  const brandColors = useBannerBrandColor(show);

  return useMemo(() => {
    const judges: BannerJudge[] = shared.judges.map(judge => {
      const trials = judge.trialNumbers ?? [];
      return {
        id: judge.id,
        name: judge.name,
        trialsLabel: trials.length > 0 ? `Trials ${trials.join(' · ')}` : null,
        trials: judge.trials,
        elements: judge.elements,
        city: judge.city ?? null,
        elementPanel: null,
        bio: null,
      };
    });
    const fees = shared.fees.map(fee => ({
      ...fee,
      sub: fee.label === 'Day-of entry' ? 'per dog, per class, day of show' : 'per dog, per class',
    }));

    return {
      ...shared,
      brandColors,
      judges,
      fees,
      officers: shared.clubOfficers ?? [],
      onTheDay: [],
    };
  }, [shared, brandColors]);
}
