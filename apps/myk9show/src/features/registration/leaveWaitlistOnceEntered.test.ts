import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntrySubmissionOutcome } from '@/services/database/entries';

const { from, eq, select, evict } = vi.hoisted(() => ({
  from: vi.fn(),
  eq: vi.fn(),
  select: vi.fn(),
  evict: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { from } }));
vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', () => ({
  replicatedWaitlistEntriesTable: { delete: evict },
}));

import { leaveWaitlistOnceEntered } from './leaveWaitlistOnceEntered';

const outcome = (classId: string, kind: EntrySubmissionOutcome['outcome']) =>
  ({ dogId: 'dog-1', classId, outcome: kind }) as EntrySubmissionOutcome;

describe('leaveWaitlistOnceEntered (MYK9-3666)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const query = { eq, select };
    eq.mockReturnValue(query);
    from.mockReturnValue({ delete: () => query });
    select.mockResolvedValue({ data: [{ id: 'wait-1' }], error: null });
    evict.mockResolvedValue(undefined);
  });

  it("removes the entered dog's waiting row for that class, and no other", async () => {
    const left = await leaveWaitlistOnceEntered([
      outcome('class-1', 'created'),
      outcome('class-2', 'waitlisted'),
      outcome('class-3', 'denied'),
    ]);

    expect(from).toHaveBeenCalledTimes(1);
    expect(eq.mock.calls).toEqual([
      ['class_id', 'class-1'],
      ['dog_id', 'dog-1'],
      ['status', 'waiting'],
    ]);
    expect(evict).toHaveBeenCalledWith('wait-1');
    expect(left).toBe(0);
  });

  it('counts a row it could not check and keeps this device’s copy', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    select.mockResolvedValue({ data: null, error: new Error('no answer') });

    expect(await leaveWaitlistOnceEntered([outcome('class-1', 'created')])).toBe(1);
    expect(evict).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});
