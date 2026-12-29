/**
 * MYK9-3728: a class finished offline from paper is not yet Completed on the server. Recording the
 * judge's initials queues the completion behind the class's unsent scores, then the sign-off behind
 * both, so the upload order can never ask the server to sign off an open class.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const classes = vi.hoisted(() => ({
  get: vi.fn(),
  updateClass: vi.fn(async () => 'completion-write'),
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

  it('completes the class behind its scores, then signs off behind both', async () => {
    classes.get.mockResolvedValue({ classStatus: 'upcoming' });

    await expect(record()).resolves.toEqual({ recorded: ['c1'], failed: [] });

    expect(classes.updateClass).toHaveBeenCalledWith(
      'c1',
      { classStatus: 'completed' },
      { dependsOn: ['score-1', 'score-2'] }
    );
    expect(classes.setJudgeSignOff).toHaveBeenCalledWith(
      'c1',
      { at: AT, by: 'auth-x' },
      { dependsOn: ['score-1', 'score-2', 'completion-write'] }
    );
    expect(classes.updateClass.mock.invocationCallOrder[0]).toBeLessThan(
      classes.setJudgeSignOff.mock.invocationCallOrder[0]!
    );
  });

  it('leaves a completed class alone', async () => {
    classes.get.mockResolvedValue({ classStatus: 'completed' });

    await record();

    expect(classes.updateClass).not.toHaveBeenCalled();
    expect(classes.setJudgeSignOff).toHaveBeenCalledWith(
      'c1',
      { at: AT, by: 'auth-x' },
      { dependsOn: undefined }
    );
  });
});
