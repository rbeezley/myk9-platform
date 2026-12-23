import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEntryStore } from '@/store/entryStore';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowStoreCompat } from '@/hooks/useShowStoreCompat';
import { getDogDisplayName } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import { getClassName } from '@/components/classes/types/classTypes';
import { buildTrialDisambiguators } from '@/features/_shared/classLabel';
import { useMyShowResults } from '@/features/at-show/useMyShowResults';
import { buildScheduleResult } from './scheduleEntryResult';
import {
  isRunnableScheduleStatus,
  resolveClassSection,
} from '@/services/entryDisplay/entryDisplaySelectors';
import { dogsAheadInClass, ownEntryQueueStateInClass } from '@/utils/showEntryRunQueue';
import type { RunQueueState } from '@myk9/ringside/run-queue';
import { formatWeekdayLongMonthDay } from '@/lib/format/dates';
import { hasScopedClubRole, hasScopedShowRole } from '@/utils/roleScopes';
import { resolveMoveUpDisplay } from '@/hooks/moveUpDisplay';
import { selectOwnedDogIds } from '@/utils/dogOwnership';
import { resolveClassJudgeName } from '@/utils/classJudgeDisplay';
import type { SyncableShowEntry } from '@/store/entry-store-types';
import type { EntryStatus } from '@/types/entry-lifecycle';
import type { EntryPaymentStatus } from '@/components/shows/tabs/entryResultDisplay';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';
import { isCheckInStatus, type CheckInStatus } from '@myk9/core';
import { dbSecondsToInputFormat } from '@/utils/scoringMappings';
import {
  hasHeldFlag,
  isFinishedEntry,
  type FinishedFlagFields,
  type HeldFlagFields,
  type ResultStatusFields,
} from '../../../../supabase/functions/_shared/runOrder';
import { compareClassSchedule } from '@/features/_shared/classScheduleOrder';

export interface EnrichedShowEntry {
  entryId: string;
  classId: string;
  trialId: string;
  dogId: string;
  dogName: string;
  armband: string;
  /**
   * The dog's state (MYK9-992): in ring / done / pulled, or "waiting" once the
   * secretary has set an order. Never a counted place (exhibitors do not hold
   * the class queue) and never the stored number. Null while no order is set.
   */
  queue: RunQueueState | null;
  checkInStatus?: CheckInStatus;
  element: string;
  level: string;
  section: string;
  classTitle: string;
  trialDate: string; // "YYYY-MM-DD"
  dayLabel: string; // "Saturday, May 10"
  trialName: string; // "Trial 1", "Trial 2 PM"
  startTime: string; // "9:00 AM" or ""
  judgeName: string;
  dogsAhead: number;
  // Lifecycle + payment state, carried through so terminal states (withdrawn,
  // scratched, refunded) render the same on this tab as on the secretary's
  // Entry Management view (UX-P1-04) instead of falling through to "Upcoming".
  entryStatus: EntryStatus;
  paymentStatus: EntryPaymentStatus;
  hasResult: boolean;
  /** Recorded absent or withdrawn: closing a class marks these scored, but no run happened. */
  didNotCompete?: boolean;
  /** Set on a move-up destination row: the human name of the class moved up from. */
  movedUpFrom?: string;
  result?: {
    qualified: boolean;
    time?: string;
    placement?: number;
    faults?: number;
    /** MYK9-263/MYK9-805: true until the class is released — the schedule
     *  must label the result preliminary the same way My Shows does. Optional
     *  only for hand-built fixtures; the hook always sets it. */
    isPreliminary?: boolean;
    /** The class's results are posted; a score-authorized own read carries results before that. */
    isReleased?: boolean;
  };
}

export interface DogEntriesGroup {
  dogId: string;
  dogName: string;
  entries: EnrichedShowEntry[];
}

export interface UseShowEntriesForUserResult {
  dogGroups: DogEntriesGroup[];
  allEntries: EnrichedShowEntry[];
  scheduleEntries: EnrichedShowEntry[];
  totalClasses: number;
  scheduleDogCount: number;
  isLoading: boolean;
  isError: boolean;
}

export interface CanonicalShowEntrySource {
  /** Rows already filtered by the route's owned-entry projection. */
  rows: readonly SubmittedEntryDbRow[];
  state: SubmittedEntryReadState;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function relatedString(
  row: SubmittedEntryDbRow | undefined,
  relation: 'class' | 'dog',
  field: string
): string | undefined {
  const related = row?.[relation];
  if (!related || typeof related !== 'object') return undefined;
  return stringValue((related as Record<string, unknown>)[field]);
}

function canonicalEntryStatus(value: unknown): EntryStatus {
  switch (value) {
    case 'accepted':
      return 'confirmed';
    case 'pending':
      return 'submitted';
    case 'rejected':
      return 'not_accepted';
    case 'cancelled':
      return 'withdrawn';
    default:
      return (stringValue(value) ?? 'no-status') as EntryStatus;
  }
}

function canonicalCheckInStatus(value: unknown): CheckInStatus | undefined {
  return typeof value === 'string' && isCheckInStatus(value) ? value : undefined;
}

function canonicalPaymentStatus(
  value: unknown
): SyncableShowEntry['registrationData']['paymentStatus'] {
  return value === 'paid' || value === 'refunded' ? value : 'pending';
}

export function normalizeCanonicalEntry(row: SubmittedEntryDbRow): SyncableShowEntry | null {
  const id = stringValue(row.id);
  const showId = stringValue(row.show_id);
  const classId = stringValue(row.class_id);
  const dogId = stringValue(row.dog_id);
  if (!id || !showId || !classId || !dogId) return null;

  const submittedAt = stringValue(row.submitted_at) ?? stringValue(row.created_at) ?? '';
  const updatedAt = stringValue(row.updated_at) ?? submittedAt;
  const checkInStatus = canonicalCheckInStatus(row.check_in_status);
  const specialRequests = stringValue(row.special_requests);
  const armband = stringValue(row.armband);
  const handlerId = stringValue(row.handler_id);
  const registrationId = stringValue(row.registration_id);
  const runOrder = numberValue(row.run_order);
  const resultStatus = stringValue(row.result_status);
  const hasReleasedResult =
    row.is_scored === true && resultStatus !== undefined && resultStatus !== 'pending';
  const searchTime = dbSecondsToInputFormat(numberValue(row.search_time_seconds));
  const finalPlacement = numberValue(row.final_placement);
  const totalFaults = numberValue(row.total_faults);
  const competitionData = hasReleasedResult
    ? {
        ...(searchTime ? { time: searchTime } : {}),
        ...(finalPlacement !== undefined ? { placement: String(finalPlacement) } : {}),
        qualified: resultStatus === 'qualified',
        ...(totalFaults !== undefined ? { faults: totalFaults } : {}),
        recordedBy: '',
        recordedAt: stringValue(row.scoring_completed_at) ?? updatedAt,
      }
    : undefined;

  return {
    id,
    showId,
    classId,
    dogId,
    status: canonicalEntryStatus(row.entry_status),
    // The stand-in above is not a stated Pending: the queue leaves a missing status runnable (MYK9-2391).
    ...(stringValue(row.entry_status) === undefined ? { lifecycleMissing: true as const } : {}),
    ...(checkInStatus ? { checkInStatus } : {}),
    // The run queue reads these as Ringside's replicated queue does (MYK9-2772).
    ...(hasHeldFlag(row as HeldFlagFields) ? { awaitingRegistrationNumber: true as const } : {}),
    // MYK9-2786: done in this class, readable while the result is withheld.
    ...(isFinishedEntry(row as FinishedFlagFields & ResultStatusFields & { is_scored?: boolean })
      ? { isFinished: true as const }
      : {}),
    ...(stringValue(row.deleted_at) ? { deletedAt: stringValue(row.deleted_at) } : {}),
    registrationData: {
      submittedAt,
      handler: stringValue(row.handler) ?? '',
      ...(handlerId ? { handlerId } : {}),
      entryFee: numberValue(row.entry_fee) ?? 0,
      paymentStatus: canonicalPaymentStatus(row.payment_status),
      ...(specialRequests ? { specialRequests } : {}),
      ...(armband ? { armband } : {}),
      ...(runOrder !== undefined ? { runOrder } : {}),
    },
    statusHistory: [],
    ...(registrationId ? { registrationId } : {}),
    createdAt: submittedAt,
    updatedAt,
    _version: numberValue(row.version) ?? 0,
    _lastModified: new Date(updatedAt || 0),
    _lastModifiedBy: 'canonical-show-entry-read',
    _syncStatus: 'synced',
    ...(competitionData ? { competitionData } : {}),
  };
}

export function mergeCanonicalEntry(
  canonical: SyncableShowEntry,
  stored: SyncableShowEntry | undefined
): SyncableShowEntry {
  if (!stored) return canonical;
  return {
    ...stored,
    status: canonical.status,
    // Travels with the status, including undefined: a cached flag must not outlive the row
    // that set it (MYK9-2391).
    lifecycleMissing: canonical.lifecycleMissing,
    // The canonical read decides these too, including undefined: a held or finished flag or a
    // deletion cached on the store row must not outlive the server clearing it (MYK9-2772,
    // MYK9-2786).
    awaitingRegistrationNumber: canonical.awaitingRegistrationNumber,
    isFinished: canonical.isFinished,
    deletedAt: canonical.deletedAt,
    deleted_at: canonical.deletedAt,
    // Replace the complete released result, including undefined when withheld.
    // Merging fields would retain stale local times or placements.
    competitionData: canonical.competitionData,
    // The canonical per-show read is authoritative. A null status explicitly
    // clears a stale local status such as `pulled`.
    checkInStatus: canonical.checkInStatus ?? 'no-status',
    registrationData: {
      ...stored.registrationData,
      ...canonical.registrationData,
    },
    updatedAt: canonical.updatedAt,
  };
}

const scheduleKey = (e: EnrichedShowEntry) => ({ day: e.trialDate, time: e.startTime });
const compareByTime = (a: EnrichedShowEntry, b: EnrichedShowEntry) =>
  compareClassSchedule(scheduleKey(a), scheduleKey(b));

interface ClassNameFields {
  element?: string | null | undefined;
  level?: string | null | undefined;
  section?: string | null | undefined;
  className?: string | undefined;
}

function classDisplayName(cls: ClassNameFields): string {
  return getClassName({
    element: cls.element ?? '',
    level: cls.level ?? '',
    section: resolveClassSection(cls.section),
    className: cls.className,
  });
}

export function useShowEntriesForUser(
  showId: string | undefined,
  canonicalSource?: CanonicalShowEntrySource
): UseShowEntriesForUserResult {
  const { userWithRoles, isAdmin, isSecretary, hasRole, personId } = useAuthContext();
  const {
    entries: storeEntries,
    isLoading,
    error,
  } = useEntryStore(
    useShallow(s => ({ entries: s.entries, isLoading: s.isLoading, error: s.error }))
  );
  const { classes } = useClassStoreCompat();
  const { dogs } = useDogStoreCompat();
  const { shows } = useShowStoreCompat();

  // Offline the people lookup behind `databaseUserId` never answers; the device-cached pairing does (MYK9-2819).
  const databaseUserId = userWithRoles?.databaseUserId ?? personId ?? undefined;
  const currentShow = shows.find(show => show.id === showId);
  const showClubId = currentShow?.clubId;
  const showUsesDevice = currentShow?.usesDeviceScoring;
  const clubAdminCanSeeShow =
    hasRole(UserRole.CLUB_ADMIN) &&
    hasScopedClubRole(userWithRoles, UserRole.CLUB_ADMIN, showClubId);
  const secretaryCanSeeShow =
    isSecretary &&
    (hasScopedClubRole(userWithRoles, UserRole.SECRETARY, showClubId) ||
      hasScopedShowRole(userWithRoles, UserRole.SECRETARY, showId));
  const canSeeAll = isAdmin || secretaryCanSeeShow || clubAdminCanSeeShow;
  // Staff read the device rows; everyone else reads their own masked results.
  const ownResults = useMyShowResults(canSeeAll ? undefined : showId);

  return useMemo(() => {
    const sourceIsLoading = canonicalSource ? canonicalSource.state === 'loading' : isLoading;
    const sourceIsError = canonicalSource ? canonicalSource.state === 'error' : !!error;
    const empty = {
      dogGroups: [],
      allEntries: [],
      scheduleEntries: [],
      totalClasses: 0,
      scheduleDogCount: 0,
      isLoading: sourceIsLoading,
      isError: sourceIsError,
    };

    if (!showId) return empty;

    const storeEntryById = new Map(storeEntries.map(entry => [entry.id, entry]));
    const canonicalRowById = new Map(
      (canonicalSource?.rows ?? []).flatMap(row => {
        const id = stringValue(row.id);
        return id ? [[id, row] as const] : [];
      })
    );
    const allShowEntries = canonicalSource
      ? canonicalSource.rows.flatMap(row => {
          const canonical = normalizeCanonicalEntry(row);
          return canonical
            ? [mergeCanonicalEntry(canonical, storeEntryById.get(canonical.id))]
            : [];
        })
      : storeEntries.filter(e => e.showId === showId);
    let myEntries = allShowEntries;
    let visibleDogIds = new Set(allShowEntries.map(e => e.dogId));
    if (!canSeeAll) {
      if (canonicalSource) {
        // The route projection already applied owned-dog filtering. Keep these
        // rows renderable while the independent dog store is still cold.
        visibleDogIds = new Set(allShowEntries.map(entry => entry.dogId));
      } else {
        if (!databaseUserId) return empty;
        visibleDogIds = selectOwnedDogIds(dogs, databaseUserId);
        if (visibleDogIds.size === 0) return empty;
        myEntries = allShowEntries.filter(e => visibleDogIds.has(e.dogId));
      }
    }
    if (myEntries.length === 0) return empty;

    // A move-up leaves the source row (status='moved') and a new destination row
    // for the same dog. Suppress the dead source row (it never runs in its old
    // class) and remember each destination's origin class for an annotation, so
    // this view agrees with the secretary's Show Map (which resolves the dog to
    // its destination class).
    const { suppressedEntryIds, movedUpFromClassIdByEntryId } = resolveMoveUpDisplay(
      myEntries.map(e => ({
        id: e.id,
        dogId: e.dogId,
        classId: e.classId,
        status: e.status,
        specialRequests: e.registrationData.specialRequests,
      }))
    );

    const classMap = new Map(classes.map(c => [c.id, c]));

    // MYK9-489/MYK9-805: `getClassName`/`classDisplayName` build a label from
    // element+level+section alone, which renders two different classes in the
    // same trial (e.g. "Interior Advanced" and "Interior Advanced Preliminary")
    // identically. `buildTrialDisambiguators` scopes the shared MYK9-487/489
    // rule to each trial, the same way the public premium and the
    // registration wizard already use it.
    const relevantTrialIds = new Set(
      myEntries.map(e => classMap.get(e.classId)?.trialId).filter((id): id is string => !!id)
    );
    const disambiguatorByTrialId = buildTrialDisambiguators(
      classes.map(c => ({
        trialId: c.trialId,
        name: c.className,
        element: c.element,
        level: c.level,
        section: c.section,
      })),
      relevantTrialIds
    );

    const dogNameMap = new Map(
      dogs
        .filter(d => visibleDogIds.has(d.id))
        .map(d => [d.id, getDogDisplayName(d) || 'Unknown Dog'])
    );

    // Pre-group runnable show entries by classId for O(N) dogsAhead computation.
    // Withdrawn / scratched / not-accepted / moved source rows remain available
    // in the history list, but they are not physically ahead in the run schedule.
    const entriesByClassId = new Map<string, SyncableShowEntry[]>();
    for (const e of allShowEntries) {
      if (!isRunnableScheduleStatus(e.status) || suppressedEntryIds.has(e.id)) continue;
      const bucket = entriesByClassId.get(e.classId);
      if (bucket) bucket.push(e);
      else entriesByClassId.set(e.classId, [e]);
    }

    const enriched: EnrichedShowEntry[] = [];
    for (const entry of myEntries) {
      if (suppressedEntryIds.has(entry.id)) continue;
      const cls = classMap.get(entry.classId);
      const canonicalRow = canonicalRowById.get(entry.id);
      if (!cls && !canonicalRow) continue;
      const fallbackClassTitle =
        relatedString(canonicalRow, 'class', 'name') ?? 'Class details pending';
      const fallbackDogName =
        relatedString(canonicalRow, 'dog', 'call_name') ??
        relatedString(canonicalRow, 'dog', 'name') ??
        'Unknown Dog';

      const checkInStatus = canonicalCheckInStatus(
        entry.checkInStatus ?? canonicalRow?.check_in_status
      );
      // Shared run queue (see utils/showEntryRunQueue): the in-ring dog is
      // excluded, so this is the same number the entry-list pill, the ring
      // conflict label and the "your turn" push all report.
      const dogsAhead = dogsAheadInClass(entriesByClassId.get(entry.classId) ?? [], entry.id) ?? 0;
      // Own rows only (see ownEntryQueueState): state, never a counted place.
      const queue = ownEntryQueueStateInClass(entry, cls?.scoresOnPaper, showUsesDevice);

      const movedUpFromClassId = movedUpFromClassIdByEntryId.get(entry.id);
      const movedUpFromClass = movedUpFromClassId ? classMap.get(movedUpFromClassId) : undefined;
      const movedUpFrom = movedUpFromClass ? classDisplayName(movedUpFromClass) : undefined;

      const trialDate = (cls?.trialDate ?? '').split('T')[0];
      const element = cls?.element ?? fallbackClassTitle;
      const level = cls?.level ?? '';
      const section = cls?.section ?? '';

      const result = buildScheduleResult(
        canSeeAll,
        entry.competitionData,
        ownResults.get(entry.id),
        {
          resultsReleasedAt: cls?.results_released_at,
          judgeSignedOffAt: cls?.judge_signed_off_at,
        },
        { checkInStatus, entryStatus: entry.status }
      );
      const hasResult = !!result;
      const resultStatus = canSeeAll
        ? canonicalRow?.result_status
        : ownResults.get(entry.id)?.resultStatus;
      const didNotCompete = resultStatus === 'absent' || resultStatus === 'withdrawn';

      const classTitleBase = cls ? classDisplayName(cls) || fallbackClassTitle : fallbackClassTitle;
      const classExtra = cls
        ? (disambiguatorByTrialId.get(cls.trialId)?.({
            name: cls.className,
            element: cls.element,
            level: cls.level,
            section: cls.section,
          }) ?? '')
        : '';
      const classTitle = classExtra ? `${classTitleBase} ${classExtra}` : classTitleBase;

      enriched.push({
        entryId: entry.id,
        classId: entry.classId,
        trialId: cls?.trialId ?? stringValue(canonicalRow?.trial_id) ?? '',
        dogId: entry.dogId,
        dogName: dogNameMap.get(entry.dogId) ?? fallbackDogName,
        armband: entry.registrationData.armband ?? '',
        queue,
        ...(checkInStatus ? { checkInStatus } : {}),
        element,
        level,
        section,
        classTitle,
        trialDate,
        dayLabel: formatWeekdayLongMonthDay(trialDate),
        trialName: cls?.trial ?? '',
        startTime: cls?.startTime ?? '',
        judgeName: cls ? resolveClassJudgeName(cls, currentShow?.assignedJudges ?? []) : '',
        dogsAhead,
        entryStatus: entry.status,
        paymentStatus: entry.registrationData.paymentStatus,
        hasResult,
        ...(didNotCompete ? { didNotCompete } : {}),
        ...(movedUpFrom ? { movedUpFrom } : {}),
        ...(result ? { result } : {}),
      });
    }

    const allEntries = [...enriched].sort(compareByTime);
    const scheduleEntries = allEntries.filter(entry => isRunnableScheduleStatus(entry.entryStatus));
    const scheduleDogCount = new Set(scheduleEntries.map(entry => entry.dogId)).size;

    const dogGroupMap = new Map<string, EnrichedShowEntry[]>();
    for (const entry of enriched) {
      const bucket = dogGroupMap.get(entry.dogId);
      if (bucket) bucket.push(entry);
      else dogGroupMap.set(entry.dogId, [entry]);
    }

    const dogGroups: DogEntriesGroup[] = Array.from(dogGroupMap.entries()).map(
      ([dogId, entries]) => ({
        dogId,
        dogName: dogNameMap.get(dogId) ?? 'Unknown Dog',
        entries: [...entries].sort(compareByTime),
      })
    );

    return {
      dogGroups,
      allEntries,
      scheduleEntries,
      totalClasses: scheduleEntries.length,
      scheduleDogCount,
      isLoading: sourceIsLoading,
      isError: sourceIsError,
    };
  }, [
    showId,
    databaseUserId,
    canSeeAll,
    storeEntries,
    classes,
    dogs,
    currentShow?.assignedJudges,
    showUsesDevice,
    isLoading,
    error,
    canonicalSource,
    ownResults,
  ]);
}
