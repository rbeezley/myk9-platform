import type { GeneratedPremium } from '@/types/premium-types';
import { buildPremiumFacts } from './premiumFacts';
import { stableSerialize } from './premiumPublishIntent';

/**
 * MYK9-2645: a fingerprint of the facts a premium PRINTS, stored when the premium is published
 * and compared with the same fingerprint of the show's facts as they stand now. A premium is
 * stale when the two differ, whatever else wrote to the show row (publishing the show only
 * changes its status).
 *
 * It is taken over {@link buildPremiumFacts}, the one list every premium style prints from, so a
 * fact added there is covered without a second list here. Left out on purpose, because they are
 * not facts and a secretary can edit them away from the show's data (which would read as stale
 * forever): the two narratives, the style, and the cover image.
 */
const NOT_PRINTED_FACTS = ['showHours', 'trialInformation', 'style', 'coverImageUrl'] as const;

function byKey<T>(items: readonly T[], key: (item: T) => unknown): T[] {
  return [...items].sort((a, b) => {
    const left = stableSerialize(key(a));
    const right = stableSerialize(key(b));
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

/**
 * Two reads of an unchanged show must fingerprint the same, or the card reads stale forever.
 * Where the database does not give a list one total order, the same facts can arrive in another
 * order: a trial's classes (a nested select), tied classes, judges that share a created_at, and
 * the template's accommodations. Those are put in a fixed order here. Lists that carry their
 * own order stay as they are, so reordering them still counts as a change: trials (date, start
 * time, id), the committee (sort_order), and the officers (position, then name, sorted by
 * buildOfficerFacts). The premium carries no read time: `generatedAt` belongs to the
 * generation log, not to GeneratedPremium, and is dropped here too in case a caller adds one.
 */
function canonicalPremium(premium: GeneratedPremium): GeneratedPremium {
  const rest: GeneratedPremium = { ...premium };
  delete (rest as { generatedAt?: unknown }).generatedAt;
  return {
    ...rest,
    supplemental: {
      ...rest.supplemental,
      accommodations: byKey(rest.supplemental.accommodations ?? [], a => a),
    },
    trials: (rest.trials ?? []).map(trial => ({
      ...trial,
      classes: byKey(trial.classes ?? [], c => c),
      judges: byKey(trial.judges ?? [], j => [j.name, j.residence ?? '', j.affiliation ?? '']).map(
        j => ({ ...j, classes: [...(j.classes ?? [])].sort() })
      ),
    })),
  };
}

export function printedFactsOf(premium: GeneratedPremium): Record<string, unknown> {
  const printed: Record<string, unknown> = { ...buildPremiumFacts(canonicalPremium(premium)) };
  for (const key of NOT_PRINTED_FACTS) delete printed[key];
  // MYK9-3128: a show with no venue extras prints nothing more than before, so a premium published earlier is not stale.
  // MYK9-3129: likewise a trial with no judge grid (fewer than two judges) prints what it always did.
  printed.trials = (printed.trials as Array<Record<string, unknown>>).map(trial => {
    const { judgeGrid, ...rest } = trial;
    return judgeGrid ? trial : rest;
  });
  if (Array.isArray(printed.venueExtras) && printed.venueExtras.length === 0) {
    delete printed.venueExtras;
  }
  return printed;
}

export async function premiumFactsFingerprint(premium: GeneratedPremium): Promise<string> {
  const bytes = new TextEncoder().encode(stableSerialize(printedFactsOf(premium)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
