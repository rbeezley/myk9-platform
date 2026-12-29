import { describe, expect, it } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { scoreStamp } from './scoreStamp';

const entry = (fields: Record<string, unknown> = {}) =>
  ({
    id: 'e1',
    result_status: 'qualified',
    search_time_seconds: 20,
    total_faults: 0,
    ...fields,
  }) as unknown as ReplicatedEntry;

describe('scoreStamp', () => {
  it.each(['area2_time_seconds', 'total_correct_finds', 'points_earned'])(
    'changes when %s is corrected',
    field => {
      expect(scoreStamp(entry({ [field]: 1 }))).not.toBe(scoreStamp(entry()));
    }
  );

  it('reads blank, null, 0 and numeric text as the server echoes them', () => {
    expect(scoreStamp(entry({ search_time_seconds: '20.00', area2_time_seconds: 0 }))).toBe(
      scoreStamp(entry({ area2_time_seconds: null }))
    );
  });
});
