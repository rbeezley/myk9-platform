/**
 * Venue WiFi Mutation Hook
 *
 * React Query mutation for updating venue_wifi_network and
 * venue_wifi_password on the shows table.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { notifications } from '@/lib/notifications';
import { SHOW_SETTINGS_COPY } from './showSettingsErrorCopy';
import { showQueryKeys } from '../queries/useShowsDatabase';

interface VenueWifiUpdate {
  showId: string;
  network: string;
  password: string;
}

export function useVenueWifiMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ showId, network, password }: VenueWifiUpdate) => {
      const { data, error } = await supabase
        .from('shows')
        .update({
          venue_wifi_network: network || null,
          venue_wifi_password: password || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', showId)
        .select('id');

      if (error) throw error;
      // A permission refusal can come back as success with no row changed.
      if (data?.length !== 1) throw new Error('The Wi-Fi info was not saved');
    },
    onSuccess: (_, { showId }) => {
      queryClient.invalidateQueries({ queryKey: showQueryKeys.detail(showId) });
      notifications.success('Wi-Fi info saved');
    },
    onError: () => {
      notifications.error(SHOW_SETTINGS_COPY.wifiFailed);
    },
  });
}
