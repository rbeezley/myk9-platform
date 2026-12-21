import type { QueryClient } from '@tanstack/react-query';

// Kept apart from the hooks so the sync provider (app shell) imports only this small module.
/**
 * MYK9-3252: the answers live outside the `['classes']` prefix, which every class download
 * invalidates (three or four times in a cold start, so the 4-read batch went out 3-4 times).
 * Freshness comes from `refreshSelfCheckinAfterClassSync` and from the settings writes instead.
 */
export const selfCheckinKeys = {
  all: ['self-checkin'] as const,
  forClass: (classId: string | null) => ['self-checkin', classId] as const,
};

/**
 * An answer younger than this is not read again after a class download. Below the 60 s sync
 * cadence, so an open screen still refreshes on every regular pass; the burst of passes at
 * startup (and a scoped pass right after a full one) reuses the answer it just read.
 */
export const SELF_CHECKIN_REFRESH_MIN_AGE_MS = 45 * 1000;

/**
 * One shared refresh signal, called once per class download: every mounted answer old enough
 * is invalidated in ONE call, so their refetches start together and the batch loader still
 * sends one 4-read batch, never one per class. An answer already being read is left to finish.
 */
export function refreshSelfCheckinAfterClassSync(
  queryClient: QueryClient,
  now: number = Date.now()
): Promise<void> {
  return queryClient.invalidateQueries(
    {
      queryKey: selfCheckinKeys.all,
      predicate: query =>
        query.state.fetchStatus !== 'fetching' &&
        now - query.state.dataUpdatedAt >= SELF_CHECKIN_REFRESH_MIN_AGE_MS,
    },
    { cancelRefetch: false }
  );
}
