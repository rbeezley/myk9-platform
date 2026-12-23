/** The hero facts the shared landing data does not already carry (MYK9-3400). */
import type { OfferedClassesTrial } from '@/features/_shared/landing/offeredClasses';
import type { Show } from '@/types/show-types';
import { formatVenueAddress } from '@/utils/venueMaps';
import type { MonogramHeroFee } from './sections/HeroBlock';
import type { MonogramLandingData } from './types';

/** Lowest to highest, across the registries' scent work levels. */
const LEVEL_ORDER = ['novice', 'advanced', 'excellent', 'superior', 'master', 'detective', 'elite'];

/** "Novice to Master"; '' unless every level is one whose rank is known. */
function levelSpan(levels: string[]): string {
  const ranks = levels.map(level => LEVEL_ORDER.indexOf(level.toLowerCase()));
  if (ranks.length < 2 || ranks.some(rank => rank < 0)) return '';
  const low = levels[ranks.indexOf(Math.min(...ranks))];
  const high = levels[ranks.indexOf(Math.max(...ranks))];
  return `${low} to ${high}`;
}

function heroFee(data: MonogramLandingData): MonogramHeroFee | null {
  const amount = data.feeToday ?? data.fees[0]?.amount;
  if (!amount) return null;
  const later = data.fees.find(fee => fee.label === 'Day-of entry');
  return { amount, dayOf: later && later.amount !== amount ? later.amount : null };
}

export function heroFacts(
  show: Show | null | undefined,
  data: MonogramLandingData,
  offered: OfferedClassesTrial[]
) {
  const elements = offered.flatMap(trial => trial.elements);
  const names = [...new Set(elements.map(element => element.element))];
  const levels = [
    ...new Set(elements.flatMap(element => element.levels.map(l => l.level)).filter(Boolean)),
  ];
  return {
    fee: heroFee(data),
    town: formatVenueAddress([show?.city, show?.state]) || null,
    street: show?.address ?? null,
    mapsTarget:
      formatVenueAddress([
        show?.venueName,
        show?.address,
        show?.city,
        show?.state,
        show?.zipCode,
      ]) || formatVenueAddress([show?.location]),
    elementsLabel: names.join(', '),
    levelsLabel: levelSpan(levels),
  };
}
