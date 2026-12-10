import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ensureShowLoaded, type PastShowLoadState } from '@/services/replication/pastShowLoader';

/**
 * MYK9-2913: opening a completed show loads its trials, classes, judge assignments and armbands
 * (a first sync leaves them out). `not-downloaded` means offline with nothing cached.
 */
export function useEnsureShowLoaded(showId: string | undefined): PastShowLoadState | 'loading' {
  const queryClient = useQueryClient();
  const [state, setState] = useState<{ showId: string; value: PastShowLoadState } | null>(null);

  useEffect(() => {
    if (!showId) return undefined;
    let cancelled = false;
    const run = () => {
      void ensureShowLoaded(showId).then(value => {
        if (cancelled) return;
        setState({ showId, value });
        if (value === 'loaded') {
          for (const key of ['trials', 'classes', 'judge_assignments', 'armbands']) {
            void queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
      });
    };
    run();
    // Coming back online retries a show that was not downloaded.
    window.addEventListener('online', run);
    return () => {
      cancelled = true;
      window.removeEventListener('online', run);
    };
  }, [showId, queryClient]);

  return state && state.showId === showId ? state.value : 'loading';
}
