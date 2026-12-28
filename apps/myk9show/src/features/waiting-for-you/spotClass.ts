import type { WaitlistSpotClass } from './waitlistSpots';

/** The class facts `findOpenWaitlistSpots` reads, from a `ClassWithWaitlistCount`. */
export function toSpotClass(cls: {
  id: string;
  name: string;
  trial_id: string;
  trial?: { max_total_entries?: number | null; name?: string | null } | null;
  max_entries: number | null;
  /** Entries holding a seat (`countSeatHoldingEntries`). */
  accepted_count: number;
}): WaitlistSpotClass {
  return {
    id: cls.id,
    name: cls.name,
    trialId: cls.trial_id,
    trialName: cls.trial?.name ?? null,
    trialMaxEntries: cls.trial?.max_total_entries ?? null,
    maxEntries: cls.max_entries,
    seatHoldingCount: cls.accepted_count,
  };
}
