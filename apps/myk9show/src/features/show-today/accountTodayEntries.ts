import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';
import {
  hydrateAccountTodayEntriesFromReplicatedRows,
  persistAccountTodayClassFavorites,
  type AccountTodayEntryId,
} from './accountTodayEntries.helpers';
import type { HydratedAccountTodayEntry } from './showTodayBanner.helpers';
import {
  accountTodayEntriesQueryKey,
  invalidateAccountTodayEntries,
  recentAccountTodayEntryIds,
  rememberAccountTodayEntryIds,
} from './accountTodayEntriesKey';
import { createAccountTodayEntriesSubscriptionRegistry } from './accountTodayEntriesSubscriptions';

export { accountTodayEntriesQueryKey, invalidateAccountTodayEntries };

const accountTodaySubscriptions = createAccountTodayEntriesSubscriptionRegistry([
  replicatedEntriesTable,
  replicatedClassesTable,
  replicatedTrialsTable,
  replicatedShowsTable,
]);

// The 60 s remount/refocus refresh is the backstop for own-entry paths that write no replica row
// (card checkout's post-return entry creation, edits, withdrawals). Replica-write invalidations are
// coalesced to one per 30 s window (MYK9-1307); explicit invalidations make the wizard submit and
// self check-in immediate.
export const ACCOUNT_TODAY_STALE_MS = 60_000;

interface UseAccountTodayEntriesOptions {
  enabled?: boolean;
}

export async function fetchAccountTodayEntryIds(): Promise<AccountTodayEntryId[]> {
  const { data, error } = await supabase.rpc('get_account_today_entries');
  if (error) throw error;
  return data ?? [];
}

/**
 * `reuseForUserId`: the signed-in user whose recent server answer may stand in for the RPC
 * (MYK9-3199). Omit it to always ask the server.
 */
export async function fetchHydratedAccountTodayEntries(
  reuseForUserId?: string
): Promise<HydratedAccountTodayEntry[]> {
  const reused = recentAccountTodayEntryIds(reuseForUserId);
  const accountEntryIds = reused ?? (await fetchAccountTodayEntryIds());
  if (!reused && reuseForUserId) rememberAccountTodayEntryIds(reuseForUserId, accountEntryIds);
  if (accountEntryIds.length === 0) return [];

  // MYK9-774: getAll() on purpose — the server RPC already named every entry,
  // and hydrateAccountTodayEntriesFromReplicatedRows falls back to the RPC row's
  // own fields for anything the device cannot supply, so [] only loses detail.
  const [entries, classes, trials, shows] = await Promise.all([
    replicatedEntriesTable.getAll(),
    replicatedClassesTable.getAll(),
    replicatedTrialsTable.getAll(),
    replicatedShowsTable.getAll(),
  ]);

  return hydrateAccountTodayEntriesFromReplicatedRows(accountEntryIds, {
    entries,
    classes,
    trials,
    shows,
  });
}

export function useAccountTodayEntries(options: UseAccountTodayEntriesOptions = {}) {
  const { user } = useAuthContext();
  const queryClient = useQueryClient();
  const enabled = (options.enabled ?? true) && !!user;
  const queryKey = useMemo(() => accountTodayEntriesQueryKey(user?.id), [user?.id]);

  useEffect(() => {
    if (!enabled) return;
    return accountTodaySubscriptions.retain(queryClient, queryKey);
  }, [enabled, queryClient, queryKey]);

  return useQuery({
    queryKey,
    queryFn: () => fetchHydratedAccountTodayEntries(user?.id),
    enabled,
    staleTime: ACCOUNT_TODAY_STALE_MS,
  });
}

export function usePreFavoriteAccountTodayEntries() {
  const accountEntries = useAccountTodayEntries();

  return useCallback(
    async (showId: string): Promise<boolean> => {
      const entries = accountEntries.data ?? (await fetchHydratedAccountTodayEntries());
      return persistAccountTodayClassFavorites(showId, entries);
    },
    [accountEntries.data]
  );
}

export function useAccountTodayAutoFavorites(showId: string | undefined) {
  const queryClient = useQueryClient();
  const accountEntries = useAccountTodayEntries({ enabled: !!showId });
  const showEntries = useMemo(
    () => (showId ? (accountEntries.data ?? []).filter(entry => entry.showId === showId) : []),
    [accountEntries.data, showId]
  );
  const hasAccountEntryForShow = showEntries.length > 0;

  useEffect(() => {
    if (!showId || showEntries.length === 0) return;
    const changed = persistAccountTodayClassFavorites(showId, showEntries);
    if (changed) {
      void queryClient.invalidateQueries({ queryKey: ['at-show', 'classlist', showId] });
    }
  }, [queryClient, showEntries, showId]);

  return {
    hasAccountEntryForShow,
    isLoading: accountEntries.isLoading,
    // Sticky: `data` survives later refetches and errors, unlike `isSuccess`/`isFetched`.
    hasServerAnswer: accountEntries.data !== undefined,
    error: accountEntries.error as Error | null,
  };
}
