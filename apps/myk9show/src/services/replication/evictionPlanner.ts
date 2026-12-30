/**
 * What a full browser may drop from the replica (MYK9-3766).
 *
 * Offline, a dropped row cannot be fetched again, so nothing belonging to a
 * show that has not ended is ever given up, nor the dogs and registrations its
 * entries use, nor clubs and people (small, and printed on show paperwork).
 * Ended shows go first, then dogs and registrations no current show uses.
 *
 * A row whose show cannot be worked out is kept: unknown is not "over".
 */
import { setEvictionPlanner, type EvictionPlanner } from '@myk9/replication';

// An ended show goes leaves first: a row is placed by the class, trial and show
// above it, so a parent dropped early would leave its children "unknown", and kept.
const ENDED_ROW = 0;
const ENDED_CLASS = 1;
const ENDED_TRIAL = 2;
const ENDED_SHOW = 3;
const UNUSED_DOG = 4;

interface LinkedData {
  showId?: string | null;
  trialId?: string | null;
  classId?: string | null;
  dogId?: string | null;
  endDate?: string | null;
}

/** Two days back: yesterday's show is kept, as it may still be running in a timezone behind this one. */
function lastEndedDay(now: Date): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2);
  const month = String(day.getMonth() + 1).padStart(2, '0');
  return `${day.getFullYear()}-${month}-${String(day.getDate()).padStart(2, '0')}`;
}

export const planShowEviction: EvictionPlanner = rows => {
  const cutoff = lastEndedDay(new Date());
  const ended = new Set<string>();
  const showOfTrial = new Map<string, string>();
  const trialOfClass = new Map<string, string>();
  for (const { tableName, id, data } of rows) {
    const d = data as LinkedData;
    if (tableName === 'shows' && d.endDate && d.endDate.slice(0, 10) <= cutoff) ended.add(id);
    else if (tableName === 'trials' && d.showId) showOfTrial.set(id, d.showId);
    else if (tableName === 'classes' && d.trialId) trialOfClass.set(id, d.trialId);
  }

  const showOf = (d: LinkedData): string | undefined => {
    if (d.showId) return d.showId;
    const trialId = d.trialId ?? (d.classId ? trialOfClass.get(d.classId) : undefined);
    return trialId ? showOfTrial.get(trialId) : undefined;
  };
  const isEnded = (showId: string | undefined) => showId !== undefined && ended.has(showId);

  const dogsInUse = new Set<string>();
  for (const { tableName, data } of rows) {
    if (tableName !== 'entries' && tableName !== 'waitlist_entries') continue;
    const d = data as LinkedData;
    if (d.dogId && !isEnded(showOf(d))) dogsInUse.add(d.dogId);
  }

  return ({ tableName, id, data }) => {
    const d = data as LinkedData;
    switch (tableName) {
      case 'shows':
        return ended.has(id) ? ENDED_SHOW : null;
      case 'dogs':
        return dogsInUse.has(id) ? null : UNUSED_DOG;
      case 'dog_registrations':
        return d.dogId && !dogsInUse.has(d.dogId) ? UNUSED_DOG : null;
      case 'trials':
        return isEnded(showOf(d)) ? ENDED_TRIAL : null;
      case 'classes':
        return isEnded(showOf(d)) ? ENDED_CLASS : null;
      case 'entries':
      case 'armbands':
      case 'judge_assignments':
      case 'waitlist_entries':
      case 'paperwork_prints':
        return isEnded(showOf(d)) ? ENDED_ROW : null;
      default:
        return null;
    }
  };
};

setEvictionPlanner(planShowEviction);
