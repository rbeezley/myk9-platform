/**
 * Waitlist Mappers
 *
 * Maps replicated waitlist entry data + joined dog/class data
 * into the composite shapes expected by waitlistQueries consumers.
 */

import type { ReplicatedWaitlistEntry } from '@/services/replication/ReplicatedWaitlistEntriesTable';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { ReplicatedTrial } from '@/services/replication/ReplicatedTrialsTable';
import type { WaitlistEntry, ClassWithWaitlistCount } from '@/services/database/waitlists';

/**
 * Map a ReplicatedWaitlistEntry + joined dog/class into the WaitlistEntry shape
 * expected by the original PostgREST query consumers.
 */
export function mapWaitlistEntry(
  entry: ReplicatedWaitlistEntry,
  dog: ReplicatedDog | null,
  cls: ReplicatedClass | null
): WaitlistEntry {
  return {
    id: entry.id,
    class_id: entry.classId,
    dog_id: entry.dogId,
    exhibitor_id: entry.exhibitorId ?? null,
    handler_id: entry.handlerId ?? null,
    position: entry.position,
    status: entry.status,
    joined_via: entry.joinedVia ?? 'online',
    offered_at: entry.offeredAt ?? null,
    offer_expires_at: entry.offerExpiresAt ?? null,
    created_at: entry.createdAt ?? null,
    updated_at: entry.updatedAt ?? null,
    dog: dog
      ? {
          id: dog.id,
          name: dog.name,
          call_name: dog.callName ?? null,
        }
      : null,
    class: cls
      ? {
          id: cls.id,
          name: cls.name,
          class_number: null, // ReplicatedClass does not have classNumber
          max_entries: cls.maxEntries ?? null,
        }
      : null,
  };
}

/** The class name the Waitlist tab shows: element, level and section, else the stored name. */
export function waitlistClassDisplayName(cls: ReplicatedClass): string {
  return (
    [cls.element, cls.level, cls.section].filter(Boolean).join(' ') || cls.name || 'Unnamed Class'
  );
}

/**
 * Map a ReplicatedClass + trial + counts into the ClassWithWaitlistCount shape
 * expected by the original PostgREST query consumers.
 */
export function mapClassWithWaitlistCount(
  cls: ReplicatedClass,
  trial: ReplicatedTrial | null,
  acceptedCount: number,
  waitlistCount: number,
  offeredCount = 0,
  runOutCount = 0
): ClassWithWaitlistCount {
  return {
    id: cls.id,
    name: waitlistClassDisplayName(cls),
    class_number: null, // ReplicatedClass does not have classNumber
    max_entries: cls.maxEntries ?? null,
    allows_waitlist: cls.allowsWaitlist ?? null,
    trial_id: cls.trialId ?? '',
    trial: trial
      ? {
          id: trial.id,
          name: trial.name ?? null,
          date: trial.date ?? null,
          timezone: trial.timezone ?? null,
          max_total_entries: trial.maxTotalEntries ?? null,
        }
      : null,
    accepted_count: acceptedCount,
    waitlist_count: waitlistCount,
    offered_count: offeredCount,
    run_out_count: runOutCount,
  };
}
