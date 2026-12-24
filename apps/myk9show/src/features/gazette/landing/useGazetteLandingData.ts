/** Assembles Gazette presentation metadata around the canonical landing facts. */

import { useMemo } from 'react';
import type { Trial } from '@/components/trials/types/trial.types';
import { buildJourneySteps } from '@/features/_shared/landing/landingData';
import { useLandingShowData } from '@/features/_shared/landing/useLandingShowData';
import type { Show } from '@/types/show-types';
import type { GazetteAccommodation, GazetteLandingData } from './types';

export { buildJourneySteps };

export function useGazetteLandingData(
  show: Show | null | undefined,
  currentTrial: Trial | null | undefined,
  allTrials: Trial[]
): GazetteLandingData {
  const shared = useLandingShowData(show, currentTrial, allTrials);

  return useMemo(() => {
    const accommodations: GazetteAccommodation[] = shared.accommodations.map(accommodation => ({
      ...accommodation,
      type: 'Lodging',
    }));
    if (shared.vetClinic) {
      accommodations.push({
        ...shared.vetClinic,
        type: 'Emergency vet',
      });
    }

    return {
      ...shared,
      trials: shared.trials.map(trial => ({
        ...trial,
        ...(trial.judgeName ? { judge: trial.judgeName } : {}),
      })),
      judges: shared.judges.map(judge => ({
        ...judge,
        hall: null,
        bio: null,
      })),
      trialChairTitle: null,
      // MYK9-3183: a pre-entry-only show offers no day-of price, even a stored one. Filtered
      // here so the headline price and the fee details read the same list.
      fees:
        show?.acceptsDayOfEntries === false
          ? shared.fees.filter(fee => fee.label !== 'Day-of entry')
          : shared.fees,
      accommodations,
      officers: shared.clubOfficers ?? [],
      secretaryPhone: null,
    };
  }, [shared, show]);
}
