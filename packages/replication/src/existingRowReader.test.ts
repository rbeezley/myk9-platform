import { describe, expect, it, vi } from 'vitest';
import { createExistingRowReader } from './existingRowReader';
import type { ReplicatedTable } from './core/ReplicatedTable';
import type { ReplicatedRow } from './types';

/** MYK9-2578 (Codex P2): a dirty row acknowledged after its chunk was read is read again. */
const row = (id: string, isDirty: boolean) =>
  ({ id, isDirty, data: { id } }) as unknown as ReplicatedRow<{ id: string }>;

describe('createExistingRowReader', () => {
  it('re-reads a dirty row at use time, so an acknowledged one reads clean', async () => {
    const reads = vi
      .fn()
      .mockResolvedValueOnce(new Map([['a', row('a', true)]]))
      .mockResolvedValueOnce(new Map([['a', row('a', false)]]));
    const table = { getReplicatedRowsIncludingOtherAccounts: reads } as unknown as ReplicatedTable<{
      id: string;
    }>;

    const existing = await createExistingRowReader(table, ['a'])(0);

    expect(existing?.isDirty).toBe(false);
    expect(reads).toHaveBeenLastCalledWith(['a']);
  });

  it('reads clean and missing rows once per chunk', async () => {
    const reads = vi.fn().mockResolvedValue(new Map([['a', row('a', false)]]));
    const table = { getReplicatedRowsIncludingOtherAccounts: reads } as unknown as ReplicatedTable<{
      id: string;
    }>;
    const read = createExistingRowReader(table, ['a', 'b']);

    expect((await read(0))?.id).toBe('a');
    expect(await read(1)).toBeNull();
    expect(reads).toHaveBeenCalledTimes(1);
  });
});
