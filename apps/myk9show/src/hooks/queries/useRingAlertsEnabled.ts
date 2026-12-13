import { useQuery } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { loadSmsNotificationPreference } from '@/features/notifications/smsPreferenceService';

/**
 * MYK9-3025: whether the ACCOUNT's ring alerts are on (`notification_preferences.upcoming_runs`,
 * the switch in Account > Notifications), read once when "Your dogs today" opens. A missing
 * row counts as on, as the settings page treats it. Unknown (offline, loading, failed) is
 * `null`, and a caller must then say nothing about alerts rather than promise one.
 * One read per open; no interval and no refetch on focus.
 */
export function useRingAlertsEnabled(): boolean | null {
  const { user } = useAuthContext();
  const isOnline = useIsOnline();
  const { data, isError } = useQuery({
    queryKey: ['ring-alerts-enabled', user?.id ?? null],
    queryFn: async () => (await loadSmsNotificationPreference(user?.id))?.upcoming_runs !== false,
    enabled: isOnline && Boolean(user?.id),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  return isOnline && !isError && data !== undefined ? data : null;
}
