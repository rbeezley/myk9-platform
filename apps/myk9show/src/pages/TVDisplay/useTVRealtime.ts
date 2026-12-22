import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { subscribeToShowChanges } from '@/features/show-live-sync/showChangeSignal';
import { createTVRefresher } from './tvRefresher';

const POLL_INTERVAL_MS = 30_000;

interface TVRealtimeState {
  isConnected: boolean;
}

export function useTVRealtime(showId: string): TVRealtimeState {
  const queryClient = useQueryClient();
  const [isConnected, setIsConnected] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!showId) return;

    const refresher = createTVRefresher(queryClient, showId);

    const unsubscribe = subscribeToShowChanges(
      showId,
      signal => {
        // The board shows no paperwork data.
        if (signal.table !== 'paperwork_prints') refresher.changed();
      },
      status => {
        const connected = status === 'SUBSCRIBED';
        setIsConnected(connected);

        if (!connected && !pollRef.current) {
          pollRef.current = setInterval(refresher.poll, POLL_INTERVAL_MS);
        }
        if (connected && pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
          refresher.catchUp(); // Refresh immediately on reconnect
        }
      }
    );

    return () => {
      unsubscribe();
      refresher.dispose();
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [showId, queryClient]);

  return { isConnected };
}
