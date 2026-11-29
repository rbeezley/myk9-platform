import { describe, expect, it, vi } from 'vitest';
import {
  keepMyChange,
  keepOtherChange,
  type ConflictChoiceQueue,
  type ConflictChoiceTable,
} from './conflictChoices';

/** MYK9-1993: what each answer to the conflict notice does, and in what order. */

const PROMPT = { detectedAt: 100, remoteServerVersion: 5, localVersion: 2 };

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
  it('sends the kept write as soon as the conflict is cleared, and nothing more', async () => {
    const { table, queue, calls } = makeFakes();

    await keepMyChange(table, queue, 'classes', 'c1');

    expect(queue.sendRowNow).toHaveBeenCalledWith('classes', 'c1');
    expect(calls).toEqual(['resolve keep-local', 'send']);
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
  it('asks the table for one resolution, which drops the queued write with the release', async () => {
    const { table, calls } = makeFakes();

    expect(await keepOtherChange(table, 'c1')).toBe(true);

    expect(calls).toEqual(['resolve take-remote']);
  });

  it('rejects, so the choice can be asked again, when the write could not be made', async () => {
    const { table } = makeFakes();
    vi.mocked(table.resolveReplicationConflict).mockRejectedValueOnce(new Error('signed out'));

    await expect(keepOtherChange(table, 'c1')).rejects.toThrow('signed out');
  });
});

describe('a prompt (MYK9-2357)', () => {
  it('Keep the other change names the prompt, and reports a refusal', async () => {
    const { table } = makeFakes(false);

    expect(await keepOtherChange(table, 'c1', PROMPT)).toBe(false);

    expect(table.resolveReplicationConflict).toHaveBeenCalledWith('c1', 'take-remote', {
      expected: PROMPT,
    });
  });

  it('Keep my change sends nothing when the table refuses the prompt', async () => {
    const { table, queue } = makeFakes(false);

    expect(await keepMyChange(table, queue, 'classes', 'c1', PROMPT)).toBe(false);

    expect(table.resolveReplicationConflict).toHaveBeenCalledWith('c1', 'keep-local', {
      expected: PROMPT,
    });
    expect(queue.sendRowNow).not.toHaveBeenCalled();
  });
});
