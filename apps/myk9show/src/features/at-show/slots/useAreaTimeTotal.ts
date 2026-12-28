import { useEffect, useState } from 'react';
import { replicatedClassesTable } from '@/services/replication';
import { classAreaTimeTotal } from '../areaTimeTotal';

/** The class's shared area total for display; undefined while loading or when it has none. */
export function useAreaTimeTotal(classId: string): number | undefined {
  const [total, setTotal] = useState<number>();
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cls = await replicatedClassesTable.get(classId);
      const found = cls ? await classAreaTimeTotal(cls) : undefined;
      if (!cancelled) setTotal(typeof found === 'number' ? found : undefined);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [classId]);
  return total;
}
