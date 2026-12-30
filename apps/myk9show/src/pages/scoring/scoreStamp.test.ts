import { describe, it, expect } from 'vitest';
import { scoreStamp } from './scoreStamp';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

const stamp = (row: Record<string, unknown>) => scoreStamp(row as unknown as ReplicatedEntry);
const scored = { result_status: 'qualified', search_time_seconds: 40, total_faults: 0 };

describe('scoreStamp (MYK9-3761)', () => {
  it.each(['area2_time_seconds', 'total_correct_finds', 'points_earned'])(
    'sees a change to %s alone',
    field => {
      expect(stamp({ ...scored, [field]: 3 })).not.toBe(stamp(scored));
    }
  );

  it('tells a missing value from a recorded 0', () => {
    expect(stamp({ ...scored, points_earned: 0 })).not.toBe(stamp(scored));
  });

  it('reads the server spelling of the same score as the same', () => {
    expect(stamp({ ...scored, search_time_seconds: '40.00', scoring_completed_at: 'x' })).toBe(
      stamp(scored)
    );
    expect(stamp({ result_status: 'pending' })).toBe(stamp({}));
  });
});
