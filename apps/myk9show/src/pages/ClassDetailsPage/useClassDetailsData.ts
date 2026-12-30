/**
 * Data hook for ClassDetailsPage
 *
 * Manages store data, class entries transformation, and parent context.
 *
 * Entries are sourced from two layers and merged:
 *   1. Supabase via React Query (`useClassEntriesWithQuery`) — the primary
 *      source for entries that have been synced to the database.
 *   2. The local Zustand entry store (`useEntryStore`) — captures entries
 *      created offline or via the registration wizard that haven't synced yet.
 *
 * Merging ensures entries are visible immediately after creation (local store)
 * *and* after they've been persisted to the server (React Query).
 */

import { useMemo } from 'react';
import { useParams, useLocation } from 'react-router-dom';
import { logger } from '@/services/LoggingService';
import { resolveClassFromStores } from '@/hooks/resolveClassFromStores';
import { useClassStoreCompat, useClassEntriesWithQuery } from '@/hooks/useClassStoreCompat';
import { useClassEntriesRaw, type RawEntryRow } from '@/hooks/queries/useClassEntriesRaw';
import { usePublicClassById } from '@/hooks/queries/usePublicClassById';
import { useTrialStore } from '@/store/trialStore';
import { useShowStore } from '@/store/showStore';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useEntriesByClass } from '@/hooks/useFilteredEntries';
import type { ShowEntry } from '@/types/entry-lifecycle';
import type { CompetitionData } from '@/store/entryStore';
import type { ClassEntryDisplay } from './types';
import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import type { SecretaryEntry } from '@/services/database/entries';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { useShowQuery } from '@/hooks/queries/useShowsDatabase';
import { useAuthContext } from '@/hooks/useAuthContext';
import { usePublicClassContextQuery } from '@/hooks/queries/publicClassContextQuery';
import { isAccountSession, isPublicGuest, type GuestReadState } from '@/hooks/guestServerRead';

/**
 * Exported for its contract test: this hand-written projection is the last hop
 * between the secretary read and the readiness strip, and a field dropped here
 * is invisible to a unit test of the pure summariser (LESSONS `last-hop-drop`).
 */
export function secretaryEntryToRawRow(entry: SecretaryEntry): RawEntryRow {
  return {
    id: entry.id,
    class_id: entry.class_id ?? '',
    show_id: entry.show_id ?? '',
    dog_id: entry.dog_id ?? '',
    registration_id: entry.registration_id,
    entry_status: entry.entry_status,
    payment_status: entry.payment_status,
    moved_from_entry_id: entry.moved_from_entry_id,
    // MYK9-1162: the run sheet leaves held entries off by this flag.
    awaiting_registration_number: entry.awaiting_registration_number,
    registration: entry.registration,
    handler_id: entry.handler_id,
    armband: entry.armband,
    handler: entry.handler,
    result_status: entry.result_status,
    is_scored: entry.is_scored,
    search_time_seconds: entry.search_time_seconds,
    element_time_seconds: entry.element_time_seconds ?? null,
    total_faults: entry.total_faults,
    final_placement: entry.final_placement,
    judge_notes: entry.judge_notes,
    disqualification_reason: entry.disqualification_reason,
    scoring_completed_at: entry.scoring_completed_at,
    check_in_status: entry.check_in_status,
    run_order: entry.run_order,
    dog: entry.dog
      ? {
          id: entry.dog.id,
          name: entry.dog.name,
          call_name: entry.dog.call_name,
          breed: entry.dog.breed,
          owner: entry.dog.owner
            ? {
                id: entry.dog.owner.id,
                first_name: entry.dog.owner.first_name,
                last_name: entry.dog.owner.last_name,
              }
            : null,
        }
      : null,
    created_at: entry.created_at,
    updated_at: entry.updated_at,
  };
}

/**
 * Transform a local ShowEntry (from useEntryStore) into ClassEntryDisplay.
 */
function localEntryToDisplay(
  entry: ShowEntry,
  dogsById: Map<string, { id: string; callName?: string | undefined; name?: string | undefined }>
): ClassEntryDisplay {
  const dog = dogsById.get(entry.dogId);

  const qualificationReason = (
    entry.competitionData as unknown as CompetitionData & { qualificationReason?: string }
  )?.qualificationReason;

  return {
    id: entry.id,
    armband: entry.registrationData?.armband || '',
    handler: entry.registrationData?.handler || '',
    dog: dog?.callName || dog?.name || 'Unknown Dog',
    status: ((entry.competitionData as unknown as CompetitionData & { qualification?: string })
      ?.qualification ||
      (entry.competitionData?.qualified
        ? 'Qualified'
        : 'Not Qualified')) as ClassEntryDisplay['status'],
    ...(qualificationReason !== undefined && { qualificationReason }),
    score: entry.competitionData?.score || '',
    time: entry.competitionData?.time || '',
    placement: entry.competitionData?.placement || '',
    classId: entry.classId,
  };
}

/**
 * Shown when a viewer who holds a club-staff role somewhere reaches a class
 * whose owning show cannot be resolved. Without this they would silently drop
 * to the exhibitor surface and believe the class had no entries.
 */
export const SHOW_SCOPE_UNAVAILABLE_MESSAGE =
  'We could not verify this show\u2019s ownership. Please retry.';

export function useClassDetailsData() {
  const { classId, showId, trialId } = useParams<{
    classId: string;
    showId?: string;
    trialId?: string;
  }>();
  const location = useLocation();
  const { user, loading: authLoading } = useAuthContext();
  // MYK9-783: signed out, or a ringside passcode session (isPublicGuest): on
  // this public page a passcode reads the server like any guest.
  const isGuest = isPublicGuest(user, authLoading);
  // MYK9-785: the class, trial and show stores are the device replica, which
  // holds what an earlier signed-in session could see. Only a real signed-in
  // account reads them; a guest, a passcode session, or a viewer whose auth
  // has not resolved yet never does.
  const readsDeviceStores = isAccountSession(user);
  const canReadEntryRows = readsDeviceStores;

  // Detect if we're in "results view mode" based on URL path
  const isResultsView = location.pathname.endsWith('/results');

  // Store hooks
  const { classes, updateClass } = useClassStoreCompat();
  const { dogs } = useDogStoreCompat();
  const dogsById = useMemo(() => new Map(dogs.map(d => [d.id, d])), [dogs]);
  const { trials, trialClasses: replicatedTrialClasses } = useTrialStore();
  const { shows } = useShowStore();

  // Get current class from URL parameter.
  // Fall back to the replication layer (trialStore.trialClasses) when the React
  // Query cache for getAllClasses hasn't loaded yet — classes created by the
  // wizard exist in IndexedDB before they've synced to Supabase.
  const classFromStore = useMemo(() => {
    if (!classId || !readsDeviceStores) return null;
    return resolveClassFromStores(classId, classes, replicatedTrialClasses);
  }, [classId, classes, replicatedTrialClasses, readsDeviceStores]);

  // Cold-session fallback. A true guest's replicated class store is empty (guest sync is
  // skipped), which would dead-end the public `/results` route on "No Classes Available"
  // even though the release-gated results view returns data. Read the class identity directly
  // via PostgREST (anon-safe — class + trial only). Enabled ONLY when the store has nothing,
  // so warm/authed sessions are unaffected. A guest or passcode session uses the guest context
  // below instead (MYK9-785); this covers a cold signed-in session.
  const { data: publicClass } = usePublicClassById(classId, {
    enabled: readsDeviceStores && !classFromStore && !!classId,
  });

  // A guest's class, trial and class list are the server's anon answer only.
  const guestContext = usePublicClassContextQuery({ showId, trialId, classId }, isGuest);
  const guestClassState: GuestReadState<unknown>['kind'] | null = readsDeviceStores
    ? null
    : authLoading
      ? 'loading'
      : guestContext.read.kind;
  const guestData =
    !readsDeviceStores && guestContext.read.kind === 'ready' ? guestContext.read.data : null;

  const currentClass = readsDeviceStores
    ? (classFromStore ?? publicClass ?? null)
    : (guestData?.currentClass ?? null);

  // Filter classes to only show classes from the same trial
  const trialClasses = !readsDeviceStores
    ? (guestData?.trialClasses ?? [])
    : currentClass
      ? classes.filter(cls => cls.trialId === currentClass.trialId)
      : classes;

  // Resolve the class's show before loading entries so staff surfaces can use
  // the same show-scoped cache as Show Desk and Entry Management.
  const parentTrial = !readsDeviceStores
    ? guestData?.parentTrial
    : trialId
      ? trials.find(trial => trial.id === trialId)
      : currentClass
        ? trials.find(trial => trial.id === currentClass.trialId)
        : undefined;

  // A guest's show is the server's anon answer (useShowQuery), never the
  // device store, which holds what an earlier signed-in session could see.
  const storedParentShow = !readsDeviceStores
    ? undefined
    : showId
      ? shows.find(show => show.id === showId)
      : parentTrial
        ? shows.find(show => show.id === parentTrial.showId)
        : undefined;
  const resolvedShowId = showId ?? storedParentShow?.id ?? parentTrial?.showId ?? undefined;

  // Parent show for DISPLAY (section links, headers). Separate concern from the
  // authorization gate below, which owns its own resolution states. Both read
  // `showQueryKeys.detail(id)`, so React Query dedupes them into one request.
  const { data: queriedShow, isPlaceholderData } = useShowQuery(
    storedParentShow ? '' : (resolvedShowId ?? '')
  );
  const parentShow = storedParentShow ?? (isPlaceholderData ? undefined : queriedShow);

  // ONE ownership gate for the whole page (MYK9-464). The hook owns the
  // resolving / resolved / unavailable transitions so this file never
  // hand-rolls them again; see useShowManageScope for why each state exists.
  const manageScope = useShowManageScope(resolvedShowId);

  const staffShowEntries = useSecretaryShowEntriesQuery(
    resolvedShowId ?? '',
    manageScope.canOperate && Boolean(classId && resolvedShowId)
  );
  // The show-wide secretary cache follows `canOperate`, NOT `canManage`: a club
  // admin of this club may edit the class but is not show-day staff, so they
  // read the public class query like every other non-operational viewer. One
  // predicate drives the staff query and the disabling of the public ones, so
  // the two can never disagree and strand a viewer with no entry source at all.
  const useStaffEntrySource = manageScope.canOperate;

  // --- Entry sources ---
  // 1. Database entries via React Query (primary source)
  const {
    entries: dbEntries,
    isLoading: dbEntriesLoading,
    error: dbEntriesError,
  } = useClassEntriesWithQuery(
    classId || '',
    !!classId && !useStaffEntrySource && canReadEntryRows
  );

  // 2. Local-only entries from the Zustand entry store (may include entries not yet synced)
  const localEntries = useEntriesByClass(
    useStaffEntrySource || canReadEntryRows ? classId || '' : ''
  );

  // Merge: use DB entries as the base, then add any local-only entries that
  // aren't already present (e.g., entries created via the wizard that haven't
  // been uploaded to Supabase yet).
  const localRawEntries = localEntries;

  // Raw DB entry rows with scoring columns intact (for ClassResultsTable)
  const {
    data: dbRawEntries = [],
    isLoading: dbRawEntriesLoading,
    error: dbRawEntriesError,
  } = useClassEntriesRaw(classId || undefined, !useStaffEntrySource && canReadEntryRows);

  const staffClassEntries = useMemo(
    () =>
      (staffShowEntries.data ?? [])
        // MYK9-3791: the raw row carries no mark, so a replaced expired offer stops here.
        .filter(entry => entry.class_id === classId && !entry.superseded_offer)
        .map(secretaryEntryToRawRow),
    [classId, staffShowEntries.data]
  );
  const effectiveRawEntries = useStaffEntrySource ? staffClassEntries : dbRawEntries;
  const staffEntriesError = staffShowEntries.isError
    ? staffShowEntries.error instanceof Error
      ? staffShowEntries.error.message
      : "We couldn't load entries for this show. Please retry."
    : null;

  // Transform & merge entries to format expected by ClassDetailsMain.
  // DB entries already have the right shape; local entries need transformation.
  //
  // The local entry store may have fresher data than the DB (e.g., armband
  // assigned via the registration wizard whose UPDATE mutation hasn't synced
  // to Supabase yet). For fields that are empty in the DB version but
  // populated locally, we backfill from the local entry.
  const classEntries = useMemo((): ClassEntryDisplay[] => {
    // Build a lookup of local entries by ID for backfill
    const localById = new Map<string, ShowEntry>();
    for (const entry of localEntries) {
      const typedEntry = entry as ShowEntry;
      localById.set(typedEntry.id, typedEntry);
    }

    // Build a lookup of raw DB entries for dog name resolution
    const rawById = new Map(dbRawEntries.map(r => [r.id, r]));

    // Start with database entries — resolve dog names from raw DB join data
    const dbDisplayEntries: ClassEntryDisplay[] = dbEntries.map(e => {
      // Backfill armband from local entry if DB version is empty
      let armband = e.armband || '';
      if (!armband) {
        const localEntry = localById.get(e.id);
        armband = localEntry?.registrationData?.armband || '';
      }

      // Get dog name from the raw DB join (mapDatabaseToEntry doesn't extract it)
      const raw = rawById.get(e.id);
      const dogName = raw?.dog?.call_name || raw?.dog?.name || e.dog || 'Unknown Dog';

      return {
        id: e.id,
        armband,
        handler: e.handler || '',
        dog: dogName,
        status: '' as ClassEntryDisplay['status'], // Scoring handled by rawEntries
        score: '',
        time: '',
        placement: '',
        classId: e.classId || '',
      };
    });

    // Build a set of IDs from the database entries
    const dbIds = new Set(dbDisplayEntries.map(e => e.id));

    // Add local-only entries that aren't in the database yet
    const localOnlyEntries: ClassEntryDisplay[] = [];
    for (const entry of localEntries) {
      const typedEntry = entry as ShowEntry;
      if (!dbIds.has(typedEntry.id)) {
        localOnlyEntries.push(localEntryToDisplay(typedEntry, dogsById));
      }
    }

    const merged = [...dbDisplayEntries, ...localOnlyEntries];

    logger.debug('Class entries merged', 'classes', {
      dbCount: dbDisplayEntries.length,
      localOnlyCount: localOnlyEntries.length,
      totalCount: merged.length,
    });

    return merged;
  }, [dbEntries, dbRawEntries, localEntries, dogsById]);

  return {
    // URL params
    classId,
    showId,
    trialId,
    isResultsView,

    // Class data. A guest's `classes` is the server's list for the trial.
    classes: readsDeviceStores ? classes : trialClasses,
    currentClass,
    trialClasses,
    // Non-null only for a viewer with no session: the page renders the
    // guest's loading / offline / error / not-found state from it.
    guestClassState,
    retryGuestClassRead: guestContext.refetch,

    // Entries
    localRawEntries,
    dbRawEntries: effectiveRawEntries,
    staffShowRawEntries: (staffShowEntries.data ?? []).map(secretaryEntryToRawRow),
    classEntries,
    // One switch over the ownership state machine, so every arm is reachable
    // and each state has exactly one loading/error meaning.
    entriesLoading:
      manageScope.status === 'resolving'
        ? true
        : useStaffEntrySource
          ? staffShowEntries.isLoading
          : dbEntriesLoading || dbRawEntriesLoading,
    entriesError:
      manageScope.status === 'resolving'
        ? null
        : manageScope.status === 'unavailable'
          ? SHOW_SCOPE_UNAVAILABLE_MESSAGE
          : useStaffEntrySource
            ? staffEntriesError
            : (dbRawEntriesError?.message ?? dbEntriesError),

    // Parent context
    parentTrial,
    parentShow,
    manageScope,

    // Dogs for entry lookups
    dogs,

    // Actions
    updateClass,
  };
}
