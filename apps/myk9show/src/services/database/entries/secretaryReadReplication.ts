import { DEFAULT_TIMEOUT_MS, withTimeout } from '@myk9/core';
import { supabase } from '../supabaseClient';
import { chunk, ID_CHUNK_SIZE } from '@/utils/chunkIds';
import { timeoutSignal } from '@/lib/abortSignals';
import { replicatedEntryResultsLine } from '@/services/replication/replicatedEntryResultsLine';
import {
  replicatedArmbandsTable,
  type ReplicatedArmband,
} from '@/services/replication/ReplicatedArmbandsTable';
import {
  replicatedClassesTable,
  type ReplicatedClass,
} from '@/services/replication/ReplicatedClassesTable';
import {
  replicatedDogsTable,
  type ReplicatedDog,
} from '@/services/replication/ReplicatedDogsTable';
import {
  replicatedEntriesTable,
  type ReplicatedEntry,
} from '@/services/replication/ReplicatedEntriesTable';
import {
  replicatedTrialsTable,
  type ReplicatedTrial,
} from '@/services/replication/ReplicatedTrialsTable';
import { assertShowEntriesNotForeign } from '@/services/replication/entriesShowSyncState';
import { buildMapFromArray } from '../_shared/maps';
import { resolveEntryArmband } from '@/features/_shared/entryArmband';
import { getTrialTimezone } from '@/features/registries';
import { projectEntryHandlerIdentity } from './entryHandlerProjection';
import { isOffline, loadHandlerPeople, type HandlerPersonRow } from './handlerHydration';
import {
  collectHandlerIdentityIds,
  handlerPeopleMapFromRows,
  withReplicatedDogOwner,
} from './entryHandlerReadBoundary';
import {
  postgrestGetSecretaryPullMetadataMap,
  type SecretaryPullMetadata,
} from './secretaryPostgrest';
import type { SecretaryEntry } from './secretaryTypes';
import { joinRowsOrEmpty } from '../_shared/readRows';
import { hasUnsyncedLocalWrite, withLocalPlacements } from './secretaryLocalPlacements';

interface SecretaryPerson {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  auth_user_id: string | null;
}

interface SecretaryPeopleSnapshot {
  peopleMap: Map<string, SecretaryPerson>;
  authoritative: boolean;
}

interface SecretaryEnrollment {
  id: string;
  confirmation_number: string;
  payment_status: string | null;
  payment_reference: string | null;
  total_amount: number | null;
  paid_amount: number | null;
  card_covered_cents: number | null;
  handler_id: string | null;
  refund_amount: number | null;
  refund_notes: string | null;
  refunded_at: string | null;
}

export interface SecretaryEntryRelations {
  dogsMap: ReadonlyMap<string, ReplicatedDog>;
  classesMap: ReadonlyMap<string, ReplicatedClass>;
  armbandsByEntryId: ReadonlyMap<string, ReplicatedArmband>;
  armbandsByDogId: ReadonlyMap<string, ReplicatedArmband>;
  peopleMap: ReadonlyMap<string, SecretaryPerson>;
  handlerIdentityPeopleMap?: ReadonlyMap<string, HandlerPersonRow>;
  enrollmentsMap: ReadonlyMap<string, SecretaryEnrollment>;
  trialsMap: ReadonlyMap<string, ReplicatedTrial>;
  /** `null`: the saved refund decisions could not be read (MYK9-2099). */
  pullMetadataMap: ReadonlyMap<string, SecretaryPullMetadata> | null;
}

type SecretaryDog = Pick<ReplicatedDog, 'id' | 'name' | 'callName' | 'breed' | 'ownerId'>;

function isNotDeleted(row: {
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;
}) {
  return !row.deletedAt && !row.deleted_at;
}

function stringFrom(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function numberFrom(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function booleanFrom(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function replicatedField(entry: ReplicatedEntry, camel: string, snake: string): unknown {
  const record = entry as unknown as Record<string, unknown>;
  return record[camel] ?? record[snake] ?? null;
}

function replicatedClassNumber(cls: ReplicatedClass): string | null {
  const record = cls as unknown as Record<string, unknown>;
  return stringFrom(record.classNumber ?? record.class_number);
}

/**
 * A dog built from the entry's own columns when the device has no row for it. It still exists
 * when the entry has no dog name or breed but does have an owner id, so `toSecretaryEntry` can
 * attach that owner to it (MYK9-2617). The owner id itself is read from the entry there.
 */
function fallbackDogFromEntry(entry: ReplicatedEntry, dogId: string): SecretaryDog | null {
  const callName = entry.dogCallName ?? entry.dog_call_name ?? null;
  const breed = entry.dogBreed ?? entry.dog_breed ?? null;
  if (!callName && !breed && !entry.dogOwnerId) return null;

  return {
    id: dogId,
    name: callName ?? 'Unknown Dog',
    ...(callName ? { callName } : {}),
    breed: breed ?? 'Unknown',
  };
}

/**
 * One bounded `.in('id', ...)` read per ID_CHUNK_SIZE ids (a long list overflows the URL), each
 * under its own deadline. Offline, a timeout or a failed chunk all throw, so the caller keeps its
 * existing "enrichment unavailable" answer instead of a partial map posing as the whole.
 */
async function readRowsByIdChunks<T>(
  ids: readonly string[],
  read: (batch: string[], signal: AbortSignal) => PromiseLike<{ data: unknown; error: unknown }>,
  label: string
): Promise<T[]> {
  if (isOffline()) throw new Error(`${label}: offline`);
  const batches = await Promise.all(
    chunk(ids, ID_CHUNK_SIZE).map(async batch => {
      const { data, error } = await withTimeout(
        read(batch, timeoutSignal(DEFAULT_TIMEOUT_MS)),
        DEFAULT_TIMEOUT_MS,
        label
      );
      if (error || !data) throw new Error(`${label}: read failed`);
      return data as T[];
    })
  );
  return batches.flat();
}

async function loadSecretaryPeopleMap(
  entries: readonly ReplicatedEntry[]
): Promise<SecretaryPeopleSnapshot> {
  const uniqueIds = collectHandlerIdentityIds(entries);
  if (uniqueIds.length === 0) return { peopleMap: new Map(), authoritative: true };

  try {
    const people = await readRowsByIdChunks<SecretaryPerson>(
      uniqueIds,
      (batch, signal) =>
        supabase
          .from('people')
          .select('id, first_name, last_name, email, auth_user_id')
          .in('id', batch)
          .abortSignal(signal),
      'Secretary people enrichment'
    );
    return { peopleMap: new Map(people.map(person => [person.id, person])), authoritative: true };
  } catch {
    return { peopleMap: new Map(), authoritative: false };
  }
}

async function loadSecretaryEnrollmentsMap(
  entries: ReplicatedEntry[]
): Promise<Map<string, SecretaryEnrollment>> {
  const uniqueIds = [...new Set(entries.map(e => e.registrationId).filter(Boolean))] as string[];
  if (uniqueIds.length === 0) return new Map();

  try {
    const enrollments = await readRowsByIdChunks<SecretaryEnrollment>(
      uniqueIds,
      (batch, signal) =>
        supabase
          .from('enrollments')
          .select(
            'id, confirmation_number, payment_status, payment_reference, total_amount, paid_amount, card_covered_cents, handler_id, refund_amount, refund_notes, refunded_at'
          )
          .in('id', batch)
          .abortSignal(signal),
      'Secretary enrollment enrichment'
    );
    return new Map(enrollments.map(enrollment => [enrollment.id, enrollment]));
  } catch {
    return new Map();
  }
}

/**
 * Reconciliation is online-only. Offline (or on a failed or timed-out read) Entry Management stays
 * usable, but the answer is `null`, never an empty map: an empty map reads as "nothing decided" and
 * would put every denied refund back on the list as one to decide (MYK9-2099).
 */
async function loadSecretaryPullMetadataMap(
  showId: string
): Promise<Map<string, SecretaryPullMetadata> | null> {
  if (isOffline()) return null;
  try {
    return await withTimeout(
      postgrestGetSecretaryPullMetadataMap(showId),
      DEFAULT_TIMEOUT_MS,
      'Secretary pull metadata'
    );
  } catch {
    return null;
  }
}

/**
 * Exported for the projection test (MYK9-639). This is a hand-written 58-key
 * row build with no spread, so a column added to `SecretaryEntry` and to the
 * PostgREST select can still be missing HERE and nothing type-checks it —
 * exactly how `moved_from_entry_id` came to be `undefined` on every Entry
 * Management row while the aggregations that consume it looked correct.
 */
export function toSecretaryEntry(
  entry: ReplicatedEntry,
  {
    dogsMap,
    classesMap,
    armbandsByEntryId,
    armbandsByDogId,
    peopleMap,
    handlerIdentityPeopleMap = new Map(),
    enrollmentsMap,
    trialsMap,
    pullMetadataMap,
  }: SecretaryEntryRelations
): SecretaryEntry {
  const dogId = entry.dogId ?? null;
  const classId = entry.classId ?? null;
  const handlerId = entry.handlerId ?? null;
  const dog = dogId ? (dogsMap.get(dogId) ?? fallbackDogFromEntry(entry, dogId)) : null;
  const cls = classId ? (classesMap.get(classId) ?? null) : null;
  const ownerId = dog?.ownerId ?? entry.dogOwnerId ?? null;
  const owner = ownerId ? (peopleMap.get(ownerId) ?? null) : null;
  const handler = handlerId ? (peopleMap.get(handlerId) ?? null) : null;
  const enrollment = entry.registrationId
    ? (enrollmentsMap.get(entry.registrationId) ?? null)
    : null;
  const trialId = entry.trialId ?? entry.trial_id ?? null;
  const trial = trialId ? (trialsMap.get(trialId) ?? null) : null;
  const pullMetadata = pullMetadataMap?.get(entry.id) ?? null;
  const handler_identity = projectEntryHandlerIdentity(entry, handlerIdentityPeopleMap);
  const armband = resolveEntryArmband(
    { id: entry.id, dogId, armband: entry.armband },
    { byEntryId: armbandsByEntryId, byDogId: armbandsByDogId }
  );
  const createdAt =
    stringFrom(replicatedField(entry, 'createdAt', 'created_at')) ?? entry.submittedAt ?? null;
  const updatedAt =
    entry.updated_at ?? stringFrom(replicatedField(entry, 'updatedAt', 'updated_at'));

  return {
    id: entry.id,
    dog_id: dogId,
    class_id: classId,
    trial_id: trialId,
    show_id: entry.showId ?? null,
    handler: entry.handler ?? null,
    handler_id: handlerId,
    payment_status: entry.paymentStatus ?? null,
    entry_status: entry.entryStatus ?? entry.entry_status ?? entry.status ?? null,
    entry_fee: entry.entryFee ?? null,
    submitted_at: entry.submittedAt ?? null,
    created_at: createdAt,
    updated_at: updatedAt,
    armband,
    special_requests: entry.specialRequests ?? entry.special_requests ?? null,
    jump_height: entry.jumpHeight ?? null,
    run_order: entry.runOrder ?? null,
    is_in_ring: booleanFrom(replicatedField(entry, 'isInRing', 'is_in_ring')),
    is_scored: booleanFrom(replicatedField(entry, 'isScored', 'is_scored')),
    result_status: stringFrom(replicatedField(entry, 'resultStatus', 'result_status')),
    search_time_seconds: numberFrom(
      replicatedField(entry, 'searchTimeSeconds', 'search_time_seconds')
    ),
    element_time_seconds: numberFrom(
      replicatedField(entry, 'elementTimeSeconds', 'element_time_seconds')
    ),
    total_faults: numberFrom(replicatedField(entry, 'totalFaults', 'total_faults')),
    final_placement: numberFrom(replicatedField(entry, 'finalPlacement', 'final_placement')),
    points_earned: numberFrom(replicatedField(entry, 'pointsEarned', 'points_earned')),
    placement_tie: stringFrom(replicatedField(entry, 'placementTie', 'placement_tie')),
    placement_tiebreak: numberFrom(
      replicatedField(entry, 'placementTiebreak', 'placement_tiebreak')
    ),
    judge_notes: stringFrom(replicatedField(entry, 'judgeNotes', 'judge_notes')),
    results_line: replicatedEntryResultsLine(entry),
    disqualification_reason: stringFrom(
      replicatedField(entry, 'disqualificationReason', 'disqualification_reason')
    ),
    scoring_completed_at: stringFrom(
      replicatedField(entry, 'scoringCompletedAt', 'scoring_completed_at')
    ),
    check_in_status: entry.checkInStatus ?? entry.check_in_status ?? null,
    // MYK9-1757: from the SAME replicated row as check_in_status, never a side-read. The server
    // alone stamps it, so a row with unsynced local work (its check-in may have been cleared and
    // re-flagged on this device since the stamp arrived) says only "flagged" until the next sync.
    // After the upload is acknowledged the row is `synced`; MYK9-1766 covers that case by nulling the
    // stale stamp on the local row when a check-in status change is written.
    check_in_pulled_by: hasUnsyncedLocalWrite(entry)
      ? null
      : stringFrom(replicatedField(entry, 'checkInPulledBy', 'check_in_pulled_by')),
    withdrawal_reason: entry.withdrawalReason ?? entry.withdrawal_reason ?? null,
    // MYK9-2741: from the replicated row, like check_in_pulled_by, so it is there offline and
    // before a queued Withdraw syncs (the local write patches the row). The view carries it.
    withdrawal_reason_code: stringFrom(
      replicatedField(entry, 'withdrawalReasonCode', 'withdrawal_reason_code')
    ),
    left_before_acceptance:
      replicatedField(entry, 'leftBeforeAcceptance', 'left_before_acceptance') === true,
    withdrawn_at: pullMetadata?.withdrawn_at ?? null,
    payment_method: entry.paymentMethod ?? null,
    refund_amount: numberFrom(replicatedField(entry, 'refundAmount', 'refund_amount')),
    discount_amount: numberFrom(replicatedField(entry, 'discountAmount', 'discount_amount')),
    club_refunded_amount: numberFrom(
      replicatedField(entry, 'clubRefundedAmount', 'club_refunded_amount')
    ),
    card_paid: replicatedField(entry, 'cardPaid', 'card_paid') === true,
    refunded_at: stringFrom(replicatedField(entry, 'refundedAt', 'refunded_at')),
    stripe_payment_intent_id: stringFrom(
      replicatedField(entry, 'stripePaymentIntentId', 'stripe_payment_intent_id')
    ),
    // MYK9-639: the supersession link. Without it every money figure on Entry
    // Management for a moved-up dog reads $0 -- silently, because a MISSING
    // link resolves the row to itself with no `problem` to surface.
    moved_from_entry_id: stringFrom(
      replicatedField(entry, 'movedFromEntryId', 'moved_from_entry_id')
    ),
    awaiting_registration_number: booleanFrom(
      replicatedField(entry, 'awaitingRegistrationNumber', 'awaiting_registration_number')
    ),
    // MYK9-1930: the upload clears `_localOnly`; the server attaches the entry form on that
    // INSERT and the next pull brings its id.
    ...(entry._localOnly === true ? { saved_on_device_only: true } : {}),
    comped: booleanFrom(replicatedField(entry, 'comped', 'comped')),
    comped_reason: stringFrom(replicatedField(entry, 'compedReason', 'comped_reason')),
    refund_decision: pullMetadata?.refund_decision ?? null,
    refund_decided_at: pullMetadata?.refund_decided_at ?? null,
    ...(pullMetadataMap === null ? { refund_decision_unknown: true } : {}),
    // Secretary payment bookkeeping (20260828200000). Carried here so the warm
    // replicated read and the cold PostgREST fallback expose the same fields.
    payment_reference: stringFrom(replicatedField(entry, 'paymentReference', 'payment_reference')),
    payment_received_on: stringFrom(
      replicatedField(entry, 'paymentReceivedOn', 'payment_received_on')
    ),
    payment_notes: stringFrom(replicatedField(entry, 'paymentNotes', 'payment_notes')),
    registration_id: entry.registrationId ?? null,
    registration: enrollment
      ? {
          id: enrollment.id,
          confirmation_number: enrollment.confirmation_number,
          payment_status: enrollment.payment_status,
          payment_reference: enrollment.payment_reference,
          total_amount: enrollment.total_amount,
          paid_amount: enrollment.paid_amount,
          card_covered_cents: enrollment.card_covered_cents,
          handler_id: enrollment.handler_id,
          refund_amount: enrollment.refund_amount,
          refund_notes: enrollment.refund_notes,
          refunded_at: enrollment.refunded_at,
        }
      : null,
    trial: trial
      ? {
          trial_type: trial.trialType ?? null,
          timezone: getTrialTimezone(trial),
          trial_date: trial.date ?? null,
          trial_number: trial.trialNumber ?? null,
        }
      : null,
    handler_person: handler
      ? {
          id: handler.id,
          first_name: handler.first_name,
          last_name: handler.last_name,
          auth_user_id: handler.auth_user_id,
        }
      : null,
    handler_identity,
    dog: dog
      ? {
          id: dog.id,
          name: dog.name,
          call_name: dog.callName ?? null,
          breed: dog.breed ?? null,
          owner: ownerId
            ? {
                id: ownerId,
                first_name: owner?.first_name ?? null,
                last_name: owner?.last_name ?? null,
                email: owner?.email ?? null,
                auth_user_id: owner?.auth_user_id ?? null,
              }
            : null,
        }
      : null,
    class: cls
      ? {
          id: cls.id,
          name: cls.name,
          class_number: replicatedClassNumber(cls),
          element: cls.element ?? null,
          level: cls.level ?? null,
          max_entries: cls.maxEntries ?? null,
        }
      : null,
  };
}

export async function getReplicatedSecretaryEntriesForShow(showId: string) {
  // Another account's synced show is not this account's roster (MYK9-1133).
  await assertShowEntriesNotForeign(showId);
  const [allEntries, syncMetadata] = await Promise.all([
    replicatedEntriesTable.getEntriesByShow(showId),
    replicatedEntriesTable.getSyncMetadata(showId),
  ]);
  // A zero-row sync can reflect a transient RLS gap. The caller verifies an
  // empty queue independently before presenting it as authoritative.
  const isColdStore = syncMetadata?.totalRows === undefined || allEntries.length === 0;
  const entries = allEntries.filter(isNotDeleted);
  // Nothing to label: skip the joins. On a cold device they wait behind the global pass's own
  // downloads of those tables (dogs, classes, armbands), which delayed the show's entries
  // download, the only thing this read was waiting to learn about (MYK9-2975).
  if (entries.length === 0) return { data: [] as SecretaryEntry[], error: null, isColdStore };
  const [dogs, classes, armbands, trials] = await Promise.all([
    // Joins that label the entries (see joinRowsOrEmpty): throwing would drop
    // readable entries and their unsynced writes for a server list (MYK9-774).
    joinRowsOrEmpty(replicatedDogsTable.getAllDogs(), 'owner and handler labels'),
    joinRowsOrEmpty(replicatedClassesTable.getAllOrThrow(), 'class labels'),
    joinRowsOrEmpty(replicatedArmbandsTable.getByShow(showId), 'armbands'),
    joinRowsOrEmpty(replicatedTrialsTable.getTrialsByShow(showId), 'trials'),
  ]);
  const dogsMap = buildMapFromArray(dogs.filter(isNotDeleted), d => d.id);
  const entriesWithOwners = entries.map(entry => withReplicatedDogOwner(entry, dogsMap));
  const classesMap = buildMapFromArray(classes.filter(isNotDeleted), c => c.id);
  const trialsMap = buildMapFromArray(trials, t => t.id);
  const assignedArmbands = armbands.filter(a => a.isAvailable !== true);
  const armbandsByEntryId = buildMapFromArray(
    assignedArmbands.filter(a => a.entryId),
    a => a.entryId as string
  );
  const armbandsByDogId = buildMapFromArray(
    assignedArmbands.filter(a => a.dogId),
    a => a.dogId as string
  );
  const [secretaryPeople, hydratedHandlerPeople, enrollmentsMap, pullMetadataMap] =
    await Promise.all([
      loadSecretaryPeopleMap(entriesWithOwners),
      loadHandlerPeople(collectHandlerIdentityIds(entriesWithOwners)),
      loadSecretaryEnrollmentsMap(entries),
      entries.length > 0 ? loadSecretaryPullMetadataMap(showId) : Promise.resolve(new Map()),
    ]);
  const peopleMap = secretaryPeople.peopleMap;
  const handlerIdentityPeopleMap = secretaryPeople.authoritative
    ? handlerPeopleMapFromRows(peopleMap.values())
    : hydratedHandlerPeople;
  const data = entriesWithOwners
    .map(entry =>
      toSecretaryEntry(entry, {
        dogsMap,
        classesMap,
        armbandsByEntryId,
        armbandsByDogId,
        peopleMap,
        handlerIdentityPeopleMap,
        enrollmentsMap,
        trialsMap,
        pullMetadataMap,
      })
    )
    .sort((a, b) =>
      (a.created_at ?? a.submitted_at ?? a.id).localeCompare(b.created_at ?? b.submitted_at ?? b.id)
    );

  return {
    data: await withLocalPlacements(showId, entriesWithOwners, data),
    error: null,
    isColdStore,
  };
}
