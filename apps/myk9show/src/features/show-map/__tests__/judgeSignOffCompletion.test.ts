/**
 * MYK9-3728: a class finished offline from paper is not yet Completed on the server. The sign-off
 * is queued behind the class's unsent scores and never writes the completion itself: the server
 * completes it from the scores it accepts, and refuses the sign-off if one did not land.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const classes = vi.hoisted(() => ({
  get: vi.fn(),
  updateClass: vi.fn(),
  setJudgeSignOff: vi.fn(async () => 'sign-off-write'),
}));
const entries = vi.hoisted(() => ({
  queuedWriteIdsForClass: vi.fn(async () => ['score-1', 'score-2']),
}));

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: classes,
  replicatedEntriesTable: entries,
}));

import { recordJudgeDaySignOff } from '../judgeSignOffMutations';

const AT = '2026-10-10T21:15:00.000Z';
const record = () => recordJudgeDaySignOff({ classIds: ['c1'], recordedBy: 'auth-x', at: AT });

describe('recording initials for a class finished on this device (MYK9-3728)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queues the sign-off behind its unsent scores, with no status write', async () => {
    classes.get.mockResolvedValue({ classStatus: 'upcoming' });

    await expect(record()).resolves.toEqual({ recorded: ['c1'], failed: [] });

    expect(classes.setJudgeSignOff).toHaveBeenCalledWith(
      'c1',
      { at: AT, by: 'auth-x' },
      { dependsOn: ['score-1', 'score-2'] }
    );
    expect(classes.updateClass).not.toHaveBeenCalled();
  });

  it('waits on no score for a completed class', async () => {
    classes.get.mockResolvedValue({ classStatus: 'completed' });

    await record();

    expect(classes.setJudgeSignOff).toHaveBeenCalledWith(
      'c1',
      { at: AT, by: 'auth-x' },
      { dependsOn: undefined }
    );
  });
});
