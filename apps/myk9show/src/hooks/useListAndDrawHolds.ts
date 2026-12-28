import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';

/**
 * The classes these dogs hold without an entry: a waiting or offered wait-list place, or a
 * random-draw request. Online-only: with no answer this reports none, and the server still refuses.
 */
export function useListAndDrawHolds(dogIds: readonly string[]) {
  const [held, setHeld] = useState<ReadonlySet<string>>(() => new Set());
  const dogKey = dogIds.join(',');

  useEffect(() => {
    let isActive = true;

    const load = async () => {
      const ids = dogKey ? dogKey.split(',') : [];
      if (ids.length === 0) {
        setHeld(new Set());
        return;
      }
      try {
        const [waiting, drawn] = await Promise.all([
          supabase
            .from('waitlist_entries')
            .select('dog_id, class_id')
            .in('dog_id', ids)
            .in('status', ['waiting', 'offered']),
          supabase
            .from('entry_draw_requests')
            .select('dog_id, class_id')
            .in('dog_id', ids)
            .eq('status', 'requested'),
        ]);
        const error = waiting.error ?? drawn.error;
        if (error) throw error;
        if (!isActive) return;
        setHeld(
          new Set(
            [...(waiting.data ?? []), ...(drawn.data ?? [])].map(
              row => `${row.dog_id}:${row.class_id}`
            )
          )
        );
      } catch (error) {
        if (!isActive) return;
        logger.warn(
          'Error loading wait list and draw picks for class selection',
          'registration',
          { dogIds: ids },
          error as Error
        );
        setHeld(new Set());
      }
    };

    void load();

    return () => {
      isActive = false;
    };
  }, [dogKey]);

  return useCallback((dogId: string, classId: string) => held.has(`${dogId}:${classId}`), [held]);
}
