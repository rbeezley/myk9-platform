import { describe, expect, it, vi } from 'vitest';
import {
  keepMyChange,
  isConflictChanged,
  keepOtherChange,
  type ConflictChoiceQueue,
  type ConflictChoiceTable,
} from './conflictChoices';

/** MYK9-1993: what each answer to the conflict notice does, and in what order. */

function makeFakes(resolved = true) {
  const calls: string[] = [];
  const table = {
    resolveReplicationConflict: vi.fn(async (_id: string, choice: string) => {
      calls.push(`resolve ${choice}`);
      return resolved;
    }),
    getConflictToken: vi.fn(async () => (resolved ? { version: 3, detectedAt: 10 } : null)),
  } as unknown as ConflictChoiceTable;
  const queue = {
    sendRowNow: vi.fn(async () => {
      calls.push('send');
      return [];
    }),
    discardPendingMutationsForRow: vi.fn(async () => {
      calls.push('discard queued');
    }),
  } as unknown as ConflictChoiceQueue;
  return { table, queue, calls };
}

describe('Keep my change', () => {
  it('sends the kept write as soon as the conflict is cleared, and nothing more', async () => {
    const { table, queue, calls } = makeFakes();

    await keepMyChange(table, queue, 'classes', 'c1');

    expect(queue.sendRowNow).toHaveBeenCalledWith('classes', 'c1');
    expect(calls).toEqual(['resolve keep-local', 'send']);
    expect(queue.discardPendingMutationsForRow).not.toHaveBeenCalled();
  });

  it('sends nothing when the conflict was already resolved somewhere else', async () => {
    const { table, queue } = makeFakes(false);

    await keepMyChange(table, queue, 'classes', 'c1');

    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });
});

describe('Keep my change failing (MYK9-2337)', () => {
  it('rejects without sending when the row could not be released, so the choice can be asked again', async () => {
    const { table, queue } = makeFakes();
    vi.mocked(table.resolveReplicationConflict).mockRejectedValueOnce(
      new Error('queue unavailable')
    );

    await expect(keepMyChange(table, queue, 'classes', 'c1')).rejects.toThrow('queue unavailable');
    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });
});

describe('Keep the other change', () => {
  it('drops the queued write before the row leaves the conflict', async () => {
    const { table, queue, calls } = makeFakes();

    await keepOtherChange(table, queue, 'classes', 'c1');

    expect(queue.discardPendingMutationsForRow).toHaveBeenCalledWith('classes', 'c1', {
      throughRowRevision: 3,
    });
    expect(calls).toEqual(['discard queued', 'resolve take-remote']);
    expect(table.resolveReplicationConflict).toHaveBeenCalledWith('c1', 'take-remote', {
      expected: { version: 3, detectedAt: 10 },
    });
    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });

  it('keeps the conflict open when the queued write could not be dropped', async () => {
    const { table, queue } = makeFakes();
    vi.mocked(queue.discardPendingMutationsForRow).mockRejectedValueOnce(new Error('signed out'));

    await expect(keepOtherChange(table, queue, 'classes', 'c1')).rejects.toThrow('signed out');
    expect(table.resolveReplicationConflict).not.toHaveBeenCalled();
  });
});

describe('Two prompts for one row (MYK9-2357)', () => {
  it('refuses a stale prompt before any queued write is discarded', async () => {
    const { table, queue } = makeFakes();

    const stale = keepOtherChange(table, queue, 'classes', 'c1', 9);

    await expect(stale).rejects.toSatisfy(isConflictChanged);
    expect(queue.discardPendingMutationsForRow).not.toHaveBeenCalled();
    expect(table.resolveReplicationConflict).not.toHaveBeenCalled();
  });

  it('lets the current prompt through', async () => {
    const { table, queue } = makeFakes();

    await keepOtherChange(table, queue, 'classes', 'c1', 10);

    expect(queue.discardPendingMutationsForRow).toHaveBeenCalledWith('classes', 'c1', {
      throughRowRevision: 3,
    });
  });

  it('only drops writes the row had when the token was read, so a later save keeps its write', async () => {
    const { table, queue } = makeFakes();

    await keepOtherChange(table, queue, 'classes', 'c1', 10);

    expect(queue.discardPendingMutationsForRow).toHaveBeenCalledWith(
      'classes',
      'c1',
      expect.objectContaining({ throughRowRevision: 3 })
    );
  });

  it('does nothing for a second prompt once the row was already resolved', async () => {
    const { table, queue } = makeFakes(false);

    await keepOtherChange(table, queue, 'classes', 'c1', 10);

    expect(queue.discardPendingMutationsForRow).not.toHaveBeenCalled();
  });

  it('asks the table to refuse a stale keep-my-change prompt and sends nothing', async () => {
    const { table, queue } = makeFakes();
    vi.mocked(table.resolveReplicationConflict).mockRejectedValueOnce(
      Object.assign(new Error('changed'), { name: 'ConflictChangedError' })
    );

    await expect(keepMyChange(table, queue, 'classes', 'c1', 9)).rejects.toSatisfy(
      isConflictChanged
    );
    expect(table.resolveReplicationConflict).toHaveBeenCalledWith('c1', 'keep-local', {
      expected: { detectedAt: 9 },
    });
    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });
});
