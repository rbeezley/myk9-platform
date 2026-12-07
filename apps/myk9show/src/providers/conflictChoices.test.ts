import { describe, expect, it, vi } from 'vitest';
import {
  keepMyChange,
  keepOtherChange,
  type ConflictChoiceQueue,
  type ConflictChoiceTable,
} from './conflictChoices';

/** MYK9-1993 / MYK9-2357: what each answer to the conflict notice does, and in what order. */

const SHOWN = { localVersion: 3, detectedAt: 10, remoteServerVersion: 7 };

function makeFakes(resolved = true) {
  const calls: string[] = [];
  const table = {
    resolveReplicationConflict: vi.fn(async (_id: string, choice: string) => {
      calls.push(`resolve ${choice}`);
      return resolved;
    }),
  } as unknown as ConflictChoiceTable;
  const queue = {
    sendRowNow: vi.fn(async () => {
      calls.push('send');
      return [];
    }),
  } as unknown as ConflictChoiceQueue;
  return { table, queue, calls };
}

describe('Keep my change', () => {
  it('answers the prompt that was shown, then sends the kept write', async () => {
    const { table, queue, calls } = makeFakes();

    expect(await keepMyChange(table, queue, 'classes', 'c1', SHOWN)).toBe(true);

    expect(table.resolveReplicationConflict).toHaveBeenCalledWith('c1', 'keep-local', {
      expected: SHOWN,
    });
    expect(queue.sendRowNow).toHaveBeenCalledWith('classes', 'c1');
    expect(calls).toEqual(['resolve keep-local', 'send']);
  });

  it('sends nothing when the row changed since the prompt was shown', async () => {
    const { table, queue } = makeFakes(false);

    expect(await keepMyChange(table, queue, 'classes', 'c1', SHOWN)).toBe(false);

    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });

  it('a failed send does not undo the saved choice', async () => {
    const { table, queue } = makeFakes();
    vi.mocked(queue.sendRowNow).mockRejectedValueOnce(new Error('offline'));

    await expect(keepMyChange(table, queue, 'classes', 'c1', SHOWN)).resolves.toBe(true);
  });

  it('rejects without sending when the choice could not be saved', async () => {
    const { table, queue } = makeFakes();
    vi.mocked(table.resolveReplicationConflict).mockRejectedValueOnce(
      new Error('queue unavailable')
    );

    await expect(keepMyChange(table, queue, 'classes', 'c1', SHOWN)).rejects.toThrow(
      'queue unavailable'
    );
    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });
});

describe('Keep the other change', () => {
  it('answers the prompt that was shown in one step, sending nothing', async () => {
    const { table, queue, calls } = makeFakes();

    expect(await keepOtherChange(table, 'c1', SHOWN)).toBe(true);

    expect(table.resolveReplicationConflict).toHaveBeenCalledWith('c1', 'take-remote', {
      expected: SHOWN,
    });
    expect(calls).toEqual(['resolve take-remote']);
    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });

  it('reports a refused choice', async () => {
    const { table } = makeFakes(false);

    expect(await keepOtherChange(table, 'c1', SHOWN)).toBe(false);
  });
});
