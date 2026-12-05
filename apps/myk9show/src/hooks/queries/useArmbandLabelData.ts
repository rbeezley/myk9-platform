import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { ARMBAND_LABEL_ENTRIES_KEY, type ArmbandLabelEntry } from '@/lib/labels/armbandLabelTypes';
import { formatReportDate } from '@/lib/reports/reportUtils';
import {
  labelStatusConflicts,
  resolveArmbandLabelEntry,
} from '@/lib/labels/armbandLabelEligibility';
import { useShowVenueWifi } from './useShowVenueWifi';
import { useArmbandReplicaVerdicts } from './useArmbandReplicaVerdicts';
import { loadServerHeldEntryIds } from '@/services/database/entries/serverHeldFlags';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { resolveDogIdentityForOrganization } from '@/features/dogs/identity';
import type { DogRegistrationLike } from '@/features/dogs/identity';
import { getTrialRegistry } from '@/features/registries';
import {
  projectHandlerIdentity,
  type HandlerPersonLike,
} from '@/features/registries/handlerIdentity';

/** Exported for unit testing — pure function, no hooks */

/** Query-key prefix of the held-entry lookup; registration changes invalidate it (MYK9-1162). */
export const ARMBAND_LABEL_HELD_ENTRIES_KEY = ['armband-label-held-entries'] as const;
/** Query-key prefix of the "does the replica hold an unsent change?" check (MYK9-2691). */
const ARMBAND_LABEL_LOCAL_WORK_KEY = ['armband-label-local-work'] as const;
export function mapEntryToArmbandLabelEntry(
  raw: Record<string, unknown>
): ArmbandLabelEntry | null {
  // `entries.armband` is a text column. Read it as a number, as the Overview does
  // (buildClassPaperworkMap), so the specific-armband filter and the print fingerprint match.
  const armband = Number(raw.armband);
  if (!Number.isFinite(armband) || armband <= 0) return null;

  const dog = raw.dog as Record<string, unknown> | null;
  const owner = dog?.owner as HandlerPersonLike | null;
  const handlerPerson = raw.handler_person as HandlerPersonLike | null;
  const cls = raw.class as Record<string, unknown> | null;
  const trial = cls?.trial as Record<string, unknown> | null;

  const rawDate = (trial?.date as string) ?? '';
  const trialDate = rawDate ? formatReportDate(rawDate) : '';

  return {
    id: raw.id as string,
    dogId: (raw.dog_id as string) ?? '',
    trialId: (trial?.id as string) ?? '',
    classId: (cls?.id as string) ?? '',
    calendarDay: rawDate,
    armband,
    callName: (dog?.call_name as string) ?? '',
    // The registration with THIS trial's registry, never another registry's or `dogs.breed`
    // (MYK9-90): a borrowed breed is worse than a blank.
    breed:
      resolveDogIdentityForOrganization(
        dog?.registrations as DogRegistrationLike[] | null | undefined,
        getTrialRegistry(trial as { registry_id?: string | null } | null).id
      ).breed ?? '',
    // The entry's handler by the same rule the check-in sheet and catalog print (MYK9-570).
    handler:
      projectHandlerIdentity({
        assignedHandlerName: raw.handler as string | null,
        assignedHandlerId: raw.handler_id as string | null,
        assignedHandlerPerson: handlerPerson,
        ownerPerson: owner,
      }).name ?? '',
    trialDate,
    isDayOfShow: (raw.is_day_of_show as boolean) ?? false,
    entryStatus: (raw.entry_status as string | null | undefined) ?? null,
    checkInStatus: (raw.check_in_status as string | null | undefined) ?? null,
  };
}

export interface ArmbandLabelDataResult {
  entries: ArmbandLabelEntry[];
  wifiNetwork: string | null;
  wifiPassword: string | null;
  isLoading: boolean;
  /** The entries read failed and there is no earlier copy, so nothing can print (MYK9-2739). */
  isError: boolean;
  /** The latest read failed but an earlier one exists: labels use that copy (MYK9-2739). */
  usingCachedCopy: boolean;
}

export function useArmbandLabelData(showId: string | undefined): ArmbandLabelDataResult {
  const {
    data: entriesRaw,
    dataUpdatedAt: entriesReadAt,
    isPending: entriesPending,
    isFetching: entriesFetching,
    isError: entriesError,
  } = useQuery({
    queryKey: [...ARMBAND_LABEL_ENTRIES_KEY, showId],
    queryFn: async () => {
      if (!showId) return [];
      const { data, error } = await supabase
        .from('entries')
        .select(
          'id, dog_id, armband, is_day_of_show, entry_status, check_in_status, updated_at, handler, handler_id, handler_person:people!entries_handler_id_fkey(first_name, last_name), dog:dogs!inner(call_name, owner:people!dogs_owner_id_fkey(first_name, last_name), registrations:dog_registrations(id, organization, breed, is_primary, created_at)), class:classes!left(id, trial:trials!left(id, date, registry_id))'
        )
        .eq('show_id', showId)
        .is('deleted_at', null)
        .not('armband', 'is', null);
      // MYK9-2739: a failed read is not an empty show. Throwing keeps the prior cached rows
      // and puts the query in the error state, which the labels report as "could not check".
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!showId,
    retry: 1,
    // Must run offline too: the default 'online' mode pauses it without calling it, so the
    // labels would wait forever. Offline it fails and shows the error state instead.
    networkMode: 'always',
    // MYK9-2684: a pull, withdrawal or move changes who gets a label, and many screens make those
    // changes. Reading fresh each time the labels open keeps the print honest without every one
    // of those writers having to know about this read.
    staleTime: 0,
    refetchOnMount: 'always',
  });

  // MYK9-1162: no label for an entry awaiting a registration number. The flag is
  // computed server-side in the entry-results view and read every page at a time;
  // if that read fails (or the view predates the column) nothing is excluded. Holds
  // the replica knows are added by the eligibility rule, so an offline failure here
  // never erases them.
  const {
    data: heldEntryIds,
    isPending: heldQueryPending,
    isFetching: heldQueryFetching,
  } = useQuery({
    queryKey: [...ARMBAND_LABEL_HELD_ENTRIES_KEY, showId],
    queryFn: async () => (showId ? [...(await loadServerHeldEntryIds([showId]))] : []),
    enabled: !!showId,
    // Always re-asked when labels open: a number added or removed since the last
    // look changes which labels may print. Registration changes also invalidate it
    // (refreshRegistrationReads).
    staleTime: 0,
    refetchOnMount: 'always',
    // The lookup fails open on its own (no network: nothing held), so it must be
    // allowed to run offline. The default 'online' mode pauses it without calling
    // it, `isPending` never clears, and the labels wait on it forever.
    networkMode: 'always',
  });

  // A disabled query (no show yet) is pending forever; it holds nothing back.
  // A refetch counts as unsettled too: the cached answer it replaces may predate
  // a number being removed, so the labels wait for the current one.
  const heldPending = !!showId && (heldQueryPending || heldQueryFetching);
  // Same for the entries read itself: on reopen the cached rows may predate a pull, so
  // nothing is built from them until this open's read has settled (MYK9-2739).
  const entriesSettling = !!showId && (entriesPending || entriesFetching);
  // MYK9-2691: the replica's statuses, kept current while the labels are open; nothing is
  // built before its first read.
  const {
    verdicts: replicaVerdicts,
    vanishedAt,
    ready: replicaReady,
  } = useArmbandReplicaVerdicts(showId);
  const replicaPending = !!showId && !replicaReady;
  const hasCachedRows = entriesRaw !== undefined;

  const serverEntries = useMemo(
    () =>
      (entriesRaw ?? [])
        .map(e => mapEntryToArmbandLabelEntry(e as Record<string, unknown>))
        .filter((e): e is ArmbandLabelEntry => e !== null),
    [entriesRaw]
  );
  const serverUpdatedAt = useMemo(
    () =>
      new Map(
        (entriesRaw ?? []).map(e => {
          const row = e as Record<string, unknown>;
          return [row.id as string, (row.updated_at as string | null | undefined) ?? null];
        })
      ),
    [entriesRaw]
  );

  // Where the server row and the replica disagree, ask the replica whether it holds a change
  // this device has not sent: that change wins (MYK9-2691). Usually there are none to ask about.
  const conflictIds = useMemo(
    () => labelStatusConflicts(serverEntries, replicaVerdicts),
    [serverEntries, replicaVerdicts]
  );
  const {
    data: localWorkIds,
    isPending: localWorkQueryPending,
    isFetching: localWorkQueryFetching,
  } = useQuery({
    queryKey: [...ARMBAND_LABEL_LOCAL_WORK_KEY, showId, conflictIds.join(',')],
    queryFn: async () => {
      const ids: string[] = [];
      for (const id of conflictIds) {
        // An unreadable queue may hide this device's change, so the replica wins then.
        const local = await replicatedEntriesTable.hasUnsyncedLocalWork(id).catch(() => true);
        if (local) ids.push(id);
      }
      return ids;
    },
    enabled: !!showId && conflictIds.length > 0,
    staleTime: 0,
    networkMode: 'always',
  });
  const localWorkPending =
    conflictIds.length > 0 && (localWorkQueryPending || localWorkQueryFetching);

  const entriesWithheld = heldPending || entriesSettling || replicaPending || localWorkPending;

  const { data: venueWifi, isLoading: wifiLoading } = useShowVenueWifi(showId ?? null);

  // Labels are built only once the current held lookup has settled (answered, or
  // failed and fallen back to "nothing held"), first fetch or refetch alike, so a
  // slow or cached lookup can never let a held entry's label through.
  const entries = useMemo(() => {
    if (entriesWithheld) return [];
    const context = {
      verdicts: replicaVerdicts,
      serverUpdatedAt,
      localWorkIds: new Set(localWorkIds ?? []),
      vanishedAt,
      serverReadAt: entriesReadAt,
      serverHeldIds: new Set(heldEntryIds ?? []),
    };
    // MYK9-2684: withdrawn, pulled, `moved` and held entries are dropped at the source, so the
    // day list, dog picker and preset all see only entries that can print a label.
    return serverEntries
      .map(e => resolveArmbandLabelEntry(e, context))
      .filter((e): e is ArmbandLabelEntry => e !== null);
  }, [
    entriesWithheld,
    replicaVerdicts,
    serverUpdatedAt,
    localWorkIds,
    vanishedAt,
    entriesReadAt,
    heldEntryIds,
    serverEntries,
  ]);

  return {
    entries,
    wifiNetwork: venueWifi?.venueWifiNetwork ?? null,
    wifiPassword: venueWifi?.venueWifiPassword ?? null,
    isLoading: wifiLoading || entriesWithheld,
    isError: entriesError && !hasCachedRows,
    usingCachedCopy: entriesError && hasCachedRows,
  };
}
