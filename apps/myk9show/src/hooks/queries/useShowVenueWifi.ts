/**
 * Query hook for fetching venue WiFi fields from the shows table.
 *
 * These fields were added by migration 127 and are not part of the
 * local Show interface, so we query them directly from Supabase.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { cacheStrategies } from '@/lib/queryClient';
import { showQueryKeys } from './useShowsDatabase';

export interface ShowVenueWifi {
  venueWifiNetwork: string | null;
  venueWifiPassword: string | null;
}

async function fetchShowVenueWifi(showId: string): Promise<ShowVenueWifi> {
  const { data, error } = await supabase
    .from('shows')
    .select('venue_wifi_network, venue_wifi_password')
    .eq('id', showId)
    .single();

  if (error) throw error;

  return {
    venueWifiNetwork: data.venue_wifi_network ?? null,
    venueWifiPassword: data.venue_wifi_password ?? null,
  };
}

/**
 * `enabled: false` is for a caller that knows there is no internet (MYK9-3138): a page that booted
 * offline leaves TanStack's onlineManager reporting online, so this read would otherwise start,
 * hang and keep the caller's loading state up.
 */
export function useShowVenueWifi(showId: string | null, enabled = true) {
  return useQuery({
    queryKey: [...showQueryKeys.detail(showId!), 'venueWifi'],
    queryFn: () => fetchShowVenueWifi(showId!),
    enabled: !!showId && enabled,
    ...cacheStrategies.moderate,
  });
}
