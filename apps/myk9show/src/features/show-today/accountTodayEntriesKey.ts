import type { QueryClient } from '@tanstack/react-query';
import type { AccountTodayEntryId } from './accountTodayEntries.helpers';

export const accountTodayEntriesQueryKey = (userId: string | undefined) =>
  ['account-today-entries', userId ?? 'anonymous'] as const;

/**
 * MYK9-1307: the exhibitor's own online entry and check-in never write the entries replica, so the
 * replica subscription cannot see them. Call this where those changes succeed.
 */
export function invalidateAccountTodayEntries(
  queryClient: QueryClient,
  userId: string | undefined
): Promise<void> {
  forgetRecentAccountTodayEntryIds();
  return queryClient.invalidateQueries({ queryKey: accountTodayEntriesQueryKey(userId) });
}

/**
 * MYK9-3199: how long the server's answer to "which of my entries are today" is reused when the
 * refetch was only driven by replica churn (one per 30 s window, MYK9-1307). The answer changes
 * when the exhibitor adds, withdraws or checks in an entry (those call the invalidate helper
 * above, which forgets it at once) or the date rolls over, not when the sync rewrites a row.
 * The hydration from the replica still re-reads the local rows on every refetch.
 */
export const ACCOUNT_TODAY_IDS_REUSE_MS = 90_000;

interface RecentIds {
  userId: string;
  at: number;
  ids: AccountTodayEntryId[];
}

let recentIds: RecentIds | null = null;

export function rememberAccountTodayEntryIds(userId: string, ids: AccountTodayEntryId[]): void {
  recentIds = { userId, at: Date.now(), ids };
}

/** The reusable answer for this user, or null when there is none or it is too old. */
export function recentAccountTodayEntryIds(
  userId: string | undefined
): AccountTodayEntryId[] | null {
  if (!userId || !recentIds || recentIds.userId !== userId) return null;
  return Date.now() - recentIds.at < ACCOUNT_TODAY_IDS_REUSE_MS ? recentIds.ids : null;
}

export function forgetRecentAccountTodayEntryIds(): void {
  recentIds = null;
}
