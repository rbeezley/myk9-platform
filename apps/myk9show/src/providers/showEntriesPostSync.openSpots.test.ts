import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { invalidateOpenSpotFigures } from './showEntriesPostSync';

describe('invalidateOpenSpotFigures (MYK9-3700)', () => {
  const stale = (tables: string[]) => {
    const client = new QueryClient();
    const keys = [classAvailabilityQueryKey('s1'), judgeDayCapacityKey('s1')];
    for (const key of keys) client.setQueryData(key, []);
    invalidateOpenSpotFigures(client, tables);
    return keys.map(key => client.getQueryState(key)?.isInvalidated);
  };

  it('marks open-spot figures stale once a trial or class change is sent up', () => {
    expect(stale(['trials'])).toEqual([true, true]);
    expect(stale(['classes'])).toEqual([true, true]);
  });

  it('leaves them alone for other uploads', () => {
    expect(stale(['dogs'])).toEqual([false, false]);
  });
});
