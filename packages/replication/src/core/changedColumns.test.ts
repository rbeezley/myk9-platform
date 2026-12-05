import { describe, expect, it } from 'vitest';
import { changedColumnsPayload } from './changedColumns';

const columnsOf = (payload: Record<string, unknown>) => Object.keys(payload).sort();

interface Row {
  id: string;
  name: string;
  status: string;
  hideCount?: number | undefined;
  stamp?: string | undefined;
}

/** A mapper with a renamed key, a coerced key and a column no caller ever sets. */
const toRow = (row: Row): Record<string, unknown> => ({
  id: row.id,
  name: row.name,
  status: row.status === 'Completed' ? 'completed' : row.status,
  num_hides: row.hideCount ?? null,
  server_stamp: row.stamp ?? null,
  updated_at: 'now',
});

const before: Row = { id: 'r1', name: 'Novice', status: 'in_progress', hideCount: 2, stamp: 'old' };

describe('changedColumns (MYK9-2636)', () => {
  it('keeps id, updated_at and the columns the edit changes', () => {
    const updates = { name: 'Advanced' };
    const payload = changedColumnsPayload({
      before,
      updates,
      after: { ...before, ...updates },
      toRow,
    });
    expect(payload).toEqual({ id: 'r1', name: 'Advanced', updated_at: 'now' });
  });

  it('maps a renamed key to its column through the mapper', () => {
    const updates = { hideCount: 4 };
    expect(
      columnsOf(changedColumnsPayload({ before, updates, after: { ...before, ...updates }, toRow }))
    ).toEqual(['id', 'num_hides', 'updated_at']);
  });

  it('sends a named key even when its value is unchanged', () => {
    const updates = { status: 'in_progress' };
    expect(
      changedColumnsPayload({ before, updates, after: { ...before, ...updates }, toRow })
    ).toEqual({ id: 'r1', status: 'in_progress', updated_at: 'now' });
  });

  it('never sends a column the caller did not name and did not change', () => {
    const updates = { name: 'Advanced' };
    const payload = changedColumnsPayload({
      before,
      updates,
      after: { ...before, ...updates },
      toRow,
    });
    expect(payload).not.toHaveProperty('server_stamp');
    expect(payload).not.toHaveProperty('status');
  });

  it('sends a column the edit changed without naming it (a derived value)', () => {
    const after = { ...before, name: 'Advanced', stamp: 'cleared-locally' };
    expect(changedColumnsPayload({ before, updates: { name: 'Advanced' }, after, toRow })).toEqual({
      id: 'r1',
      name: 'Advanced',
      server_stamp: 'cleared-locally',
      updated_at: 'now',
    });
  });

  it('ignores a probe the mapper refuses', () => {
    const strict = (row: Row) => {
      if (typeof row.status !== 'string') throw new Error('unknown status');
      return toRow(row);
    };
    const updates = { status: 'Completed' };
    expect(
      changedColumnsPayload({ before, updates, after: { ...before, ...updates }, toRow: strict })
    ).toEqual({ id: 'r1', status: 'completed', updated_at: 'now' });
  });

  it('sends a named key whose mapper folds every probe, through keyColumns', () => {
    interface Folded {
      id: string;
      classStatus?: string;
    }
    const fold = (row: Folded) => ({
      id: row.id,
      status: row.classStatus === 'in_progress' ? 'in_progress' : 'upcoming',
      updated_at: 'now',
    });
    const folded: Folded = { id: 'r1', classStatus: 'upcoming' };
    const updates = { classStatus: 'upcoming' };
    const after = { ...folded, ...updates };
    expect(changedColumnsPayload({ before: folded, updates, after, toRow: fold })).toEqual({
      id: 'r1',
      updated_at: 'now',
    });
    expect(
      changedColumnsPayload({
        before: folded,
        updates,
        after,
        toRow: fold,
        keyColumns: { classStatus: 'status' },
      })
    ).toEqual({ id: 'r1', status: 'upcoming', updated_at: 'now' });
  });
});
