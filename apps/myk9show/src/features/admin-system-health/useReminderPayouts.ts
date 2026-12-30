/**
 * The status of the payouts that reminders (or a reminder link) are about.
 * Online-only admin read: it is evidence about the live ledger, so a failed or
 * offline read answers "unknown", never "gone".
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useOnlineStatus } from '@/lib/networkUtils';
import { chunk, ID_CHUNK_SIZE } from '@/utils/chunkIds';
import { PAYOUT_LEDGER_QUERY_KEY } from '@/features/payments/usePlatformPayoutLedger';
import { payoutIdOfReminder, type ReminderPayouts } from './payoutReminder';
import type { OperatorAlert } from './operatorAlertsTypes';

/** Ids of the unresolved reminders' payouts, sorted so the query key is stable. */
function reminderPayoutIds(alerts: OperatorAlert[]): string[] {
  const ids = alerts.filter(a => !a.resolvedAt).map(payoutIdOfReminder);
  return [...new Set(ids.filter((id): id is string => id !== null))].sort();
}

/** One read for every unresolved reminder in `alerts`. */
export function useReminderPayouts(alerts: OperatorAlert[]): ReminderPayouts {
  const ids = useMemo(() => reminderPayoutIds(alerts), [alerts]);
  return useReminderPayoutStatuses(ids).payouts;
}

export function useReminderPayoutStatuses(
  ids: string[],
  /** Never answer from a cache: for a decision the admin is about to act on. */
  { thisVisitOnly = false }: { thisVisitOnly?: boolean } = {}
): {
  payouts: ReminderPayouts;
  isLoading: boolean;
  retry: () => void;
} {
  const online = useOnlineStatus();
  const { data, error, fetchStatus, dataUpdatedAt, isLoading, refetch } = useQuery({
    // Under the ledger's key, so an approve or a hold rereads it too.
    queryKey: [...PAYOUT_LEDGER_QUERY_KEY, thisVisitOnly ? 'linked' : 'reminders', ids],
    // A removed payout must not keep an old "Open this payout" from the cache.
    refetchOnMount: 'always',
    ...(thisVisitOnly ? { gcTime: 0 } : {}),
    enabled: ids.length > 0,
    // As often as the alerts list, so a payout removed meanwhile is noticed.
    refetchInterval: 60_000,
    queryFn: async () => {
      // Chunked so a long backlog fits in the URL; one failed chunk leaves every
      // payout unknown, never "gone".
      const pages = await Promise.all(
        chunk(ids, ID_CHUNK_SIZE).map(async part => {
          const { data: rows, error: readError } = await supabase
            .from('show_payouts')
            .select('id, status')
            .in('id', part);
          if (readError) throw readError;
          return (rows ?? []) as Array<{ id: string; status: string }>;
        })
      );
      return { asked: ids, rows: pages.flat() };
    },
  });
  const payouts = useMemo<ReminderPayouts>(() => {
    if (!online || error || fetchStatus === 'paused' || !data) return null;
    return {
      asked: new Set(data.asked),
      statuses: new Map(data.rows.map(row => [row.id, row.status])),
      readAt: dataUpdatedAt,
    };
  }, [data, error, fetchStatus, online, dataUpdatedAt]);
  return { payouts, isLoading, retry: () => void refetch() };
}
