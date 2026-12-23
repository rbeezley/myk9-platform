/** The hero facts a style's invitation sets large, beyond the shared landing data (MYK9-3400, 3401). */
import type { LandingData, LandingJudge } from './landingData';
import type { OfferedClassesTrial } from './offeredClasses';
import type { Show } from '@/types/show-types';
import { formatVenueAddress } from '@/utils/venueMaps';
import { publicVenueLines } from '../../../../../../supabase/functions/_shared/showPublicFacts.ts';

export interface HeroFee {
  amount: string;
  /** The day-of price, when it differs. */
  dayOf?: string | null;
  /** Some classes carry their own price. */
  classesDiffer?: boolean;
}

/** Lowest to highest, across the registries' scent work levels. */
const LEVEL_ORDER = ['novice', 'advanced', 'excellent', 'superior', 'master', 'detective', 'elite'];

const levelRank = (level: string) => LEVEL_ORDER.indexOf(level.toLowerCase());

/** Lowest first; unranked levels keep their place after the ranked ones. */
export function levelsByRank(levels: readonly string[]): string[] {
  const rank = (level: string) => (levelRank(level) < 0 ? LEVEL_ORDER.length : levelRank(level));
  return [...levels].sort((a, b) => rank(a) - rank(b));
}

/** "Novice to Master"; '' unless every level is one whose rank is known. */
export function levelSpan(levels: readonly string[]): string {
  const ranks = levels.map(levelRank);
  if (ranks.length < 2 || ranks.some(rank => rank < 0)) return '';
  const low = levels[ranks.indexOf(Math.min(...ranks))];
  const high = levels[ranks.indexOf(Math.max(...ranks))];
  return `${low} to ${high}`;
}

/** Some class is priced apart from the show's pre-entry fee (the premium's rule, MYK9-1931). */
function classFeesDiffer(show: Show | null | undefined): boolean {
  const preEntry = Number(show?.preEntryFee);
  return (show?.trials ?? []).some(trial =>
    (trial.classes ?? []).some(cls => {
      const fee = Number(cls.entryFee);
      return fee > 0 && fee !== preEntry;
    })
  );
}

function heroFee(
  show: Show | null | undefined,
  data: Pick<LandingData, 'feeToday' | 'fees'>
): HeroFee | null {
  const amount = data.feeToday ?? data.fees[0]?.amount;
  if (!amount) return null;
  const later = data.fees.find(fee => fee.label === 'Day-of entry');
  return {
    amount,
    dayOf: later && later.amount !== amount ? later.amount : null,
    classesDiffer: classFeesDiffer(show),
  };
}

/**
 * The venue as every public surface names it. A typed address leads with its first line; the
 * structured columns lead with the town, as drawn.
 */
function venueFacts(show: Show | null | undefined) {
  const lines = publicVenueLines(
    show
      ? {
          location: show.location,
          venue_name: show.venueName,
          address: show.address,
          city: show.city,
          state: show.state,
          zip_code: show.zipCode,
        }
      : null
  );
  const town = show?.location?.trim() ? '' : formatVenueAddress([show?.city, show?.state]);
  const details = town
    ? [show?.venueName, show?.address].filter((line): line is string => !!line)
    : lines.slice(1);
  return {
    venue: town || lines[0] || null,
    venueDetail: details,
    mapsTarget: lines.join(', '),
  };
}

/** Trial id to everyone judging it, from the confirmed assignments. */
export function judgesByTrial(judges: LandingJudge[]): Map<string, string> {
  const names = new Map<string, string[]>();
  for (const judge of judges) {
    for (const trialId of judge.trialIds ?? []) {
      names.set(trialId, [...(names.get(trialId) ?? []), judge.name]);
    }
  }
  return new Map([...names].map(([trialId, list]) => [trialId, list.join(', ')]));
}

export function heroFacts(
  show: Show | null | undefined,
  data: Pick<LandingData, 'feeToday' | 'fees'>,
  offered: OfferedClassesTrial[]
) {
  const elements = offered.flatMap(trial => trial.elements);
  const names = [...new Set(elements.map(element => element.element))];
  const levels = [
    ...new Set(elements.flatMap(element => element.levels.map(l => l.level)).filter(Boolean)),
  ];
  return {
    fee: heroFee(show, data),
    ...venueFacts(show),
    elementsLabel: names.join(', '),
    levelsLabel: levelSpan(levels),
  };
}
