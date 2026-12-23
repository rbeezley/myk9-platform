/** Assembles Monogram presentation metadata around the canonical landing facts. */

import { useMemo } from 'react';
import type { Trial } from '@/components/trials/types/trial.types';
import { useLandingShowData } from '@/features/_shared/landing/useLandingShowData';
import type { Show } from '@/types/show-types';
import { buildMonogram } from '../utils/buildMonogram';
import type { MonogramLandingData } from './types';

export function useMonogramLandingData(
  show: Show | null | undefined,
  currentTrial: Trial | null | undefined,
  allTrials: Trial[]
): MonogramLandingData {
  const shared = useLandingShowData(show, currentTrial, allTrials);

  return useMemo(
    () => ({
      ...shared,
      // No club name known: the show's initials, not those of "the host club".
      monogramLetters: buildMonogram(
        shared.clubKnown === false ? shared.showName : shared.clubName,
        4
      ),
      judges: shared.judges.map(judge => ({
        id: judge.id,
        name: judge.name,
        initials: buildMonogram(judge.name, 2),
        trials: judge.trials,
        trialIds: judge.trialIds ?? [],
        city: judge.city ?? null,
        elements: judge.elements,
        credential: null,
        bio: null,
      })),
      // MYK9-3183: a pre-entry-only show offers no day-of price, even a stored one. Filtered
      // here so the headline price and the fee details read the same list.
      fees:
        show?.acceptsDayOfEntries === false
          ? shared.fees.filter(fee => fee.label !== 'Day-of entry')
          : shared.fees,
      officers: shared.clubOfficers ?? [],
    }),
    [shared, show]
  );
}
