/**
 * React Query hooks for the /admin/health board's unresolved-operator-alerts
 * section (MP-08/MP-12). A direct Supabase read is correct here — this is
 * server-authoritative, online-only admin data (RLS-gated to site admins via
 * `is_site_admin()`), not show-day persistent data, so it does not go through
 * `@myk9/replication` (same rationale as `useSystemHealthSnapshots`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { parseOperatorAlert } from './operatorAlertsSelectors';
import type { OperatorAlert } from './operatorAlertsTypes';

export const OPERATOR_ALERTS_QUERY_KEY = ['admin', 'system-health', 'operator-alerts'] as const;

/**
 * Phone-delivery records, not alerts (MYK9-2847): the daily "payout waiting" page is its own
 * operator_alerts row so the insert trigger pages it, but the payout's reminder alert
 * (source cron-process-payouts) is the one thing on the board to act on. Showing the page
 * row too would count the payout twice and offer a Resolve that only stops phone retries.
 * Kept in step with public.page_payout_waiting() in
 * supabase/migrations/20261207051300_myk9_2847_payout_waiting_page.sql.
 */
export const PHONE_DELIVERY_ALERT_SOURCE = 'payout-waiting-page';

const ALERT_COLUMNS =
  'id, created_at, source, severity, title, detail, dedupe_key, resolved_at, resolved_by, urgent, page_state, page_attempts, paged_at, reminded_at, reminder_attempts, page_detail' as const;

async function fetchUnresolvedOperatorAlerts(): Promise<OperatorAlert[]> {
  const { data, error } = await supabase
    .from('operator_alerts')
    .select(ALERT_COLUMNS)
    .is('resolved_at', null)
    .neq('source', PHONE_DELIVERY_ALERT_SOURCE)
    .order('created_at', { ascending: false });

  if (error) throw error;

  return (data ?? []).map(row => parseOperatorAlert(row));
}

export function useOperatorAlerts() {
  return useQuery({
    queryKey: OPERATOR_ALERTS_QUERY_KEY,
    queryFn: fetchUnresolvedOperatorAlerts,
    staleTime: 30_000,
    // Polls like the health snapshot beside it. Without this a failed read
    // stays failed for the life of the tab, and both surfaces that show this
    // count tell the operator it will retry when nothing would.
    refetchInterval: 60_000,
  });
}

/** Resolves an alert via the SECURITY DEFINER `resolve_operator_alert` RPC
 * (site-admin-gated inside the function; no direct UPDATE grant exists on the
 * table). On success, invalidates the unresolved list so the board drops it. */
export function useResolveOperatorAlert() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (alertId: string): Promise<void> => {
      const { error } = await supabase.rpc('resolve_operator_alert', { p_alert_id: alertId });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: OPERATOR_ALERTS_QUERY_KEY });
    },
  });
}
