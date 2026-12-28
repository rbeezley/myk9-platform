import { useEffect, useState } from 'react';
import { useLiveClasses } from '../useLiveClasses';
import { classAreaTimeTotal } from '../areaTimeTotal';

/**
 * The class's shared area total for display; undefined while loading or when it has none.
 * Follows the replica, so it matches what Save will check after a level change.
 */
export function useAreaTimeTotal(classId: string): number | undefined {
  const cls = useLiveClasses([classId])?.[0];
  const { trialId, element, level } = cls ?? {};
  const [total, setTotal] = useState<number>();
  useEffect(() => {
    let cancelled = false;
    void classAreaTimeTotal({ trialId, element, level })
      .catch(() => undefined)
      .then(found => {
        if (!cancelled) setTotal(typeof found === 'number' ? found : undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [trialId, element, level]);
  return total;
}
