import { describe, expect, it, vi } from 'vitest';
import type { PendingMutation } from '@myk9/replication';
import {
  entryToSupabaseRow,
  rowToEntry,
} from '@/services/replication/ReplicatedEntriesTable.mapper';
import type {
  EntryRow,
  ReplicatedEntry,
} from '@/services/replication/ReplicatedEntriesTable.mapper';
import { RINGSIDE_RPC_COLUMNS } from '@/services/replication/ringsideEntryRpc';
import {
  entryUpdatesFor,
  loadSummaryText,
  loadUnsentCopy,
  parseUnsentCopy,
  replayableFields,
  runLoadUnsentCopy,
  type EntryWriter,
} from './loadUnsentCopy';

const base = (): ReplicatedEntry =>
  rowToEntry({ id: 'e1', check_in_status: 'no-status', is_scored: false } as unknown as EntryRow);

const change = (
  id: string,
  fields: Record<string, unknown>,
  extra: Partial<PendingMutation> = {}
) =>
  ({
    id,
    authUserId: 'me',
    tableName: 'entries',
    operation: 'UPDATE',
    rowId: 'e1',
    data: { id: 'e1', ...fields },
    rpc: { name: 'ringside_update_entry', fields },
    timestamp: 1,
    retries: 0,
    status: 'pending',
    ...extra,
  }) as PendingMutation;

const copyOf = (changes: PendingMutation[], accountId = 'me') =>
  JSON.stringify({
    format: 'myk9-unsent-work',
    version: 1,
    savedAt: '2026-12-20T00:00:00Z',
    accountId,
    changes,
  });

describe('parseUnsentCopy', () => {
  it("accepts this account's copy", () => {
    expect(parseUnsentCopy(copyOf([]), 'me').ok).toBe(true);
  });
  it("refuses another account's copy", () => {
    const r = parseUnsentCopy(copyOf([], 'someone-else'), 'me');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/different account/);
  });
  it('refuses a file that is not a copy', () => {
    expect(parseUnsentCopy('not json', 'me').ok).toBe(false);
    expect(parseUnsentCopy('{"format":"other"}', 'me').ok).toBe(false);
  });
});

describe('replayableFields', () => {
  it('takes ringside-only entry updates and skips everything else', () => {
    expect(replayableFields(change('a', { check_in_status: 'checked-in' }))).toEqual({
      check_in_status: 'checked-in',
    });
    expect(replayableFields(change('b', { armband: 5 }))).toBeNull();
    expect(replayableFields(change('c', {}, { tableName: 'dogs' }))).toBeNull();
    expect(replayableFields(change('d', { check_in_status: 'x' }, { rpc: undefined }))).toBeNull();
  });
});

describe('entryUpdatesFor', () => {
  it('returns only the changed columns, so a row that already holds them needs none', () => {
    const entry = base();
    const updates = entryUpdatesFor(entry, { check_in_status: 'checked-in' });
    expect(Object.keys(updates).sort()).toEqual(['checkInStatus', 'check_in_status']);
    expect(updates.checkInStatus).toBe('checked-in');
    const after = { ...entry, ...updates } as ReplicatedEntry;
    expect(entryUpdatesFor(after, { check_in_status: 'checked-in' })).toEqual({});
  });

  it('maps every ringside column to an entry key the write path accepts', () => {
    const entry = base();
    const row = entryToSupabaseRow(entry);
    for (const column of RINGSIDE_RPC_COLUMNS) {
      if (!(column in row)) continue;
      // A column the mapper round-trips must be seen as unchanged for its own value.
      expect(entryUpdatesFor(entry, { [column]: row[column] })).toEqual({});
    }
  });
});

describe('loadUnsentCopy', () => {
  function writer(entry: ReplicatedEntry) {
    let current = entry;
    const updateEntryWith = vi.fn<EntryWriter['updateEntryWith']>(async (_id, build) => {
      const updates = build(current);
      if (!updates) return null;
      current = { ...current, ...updates };
      return 'mutation-id';
    });
    return { updateEntryWith };
  }

  it('replays scores and check-ins in order and reports the rest', async () => {
    const w = writer(base());
    const parsed = parseUnsentCopy(
      copyOf([
        change('1', { check_in_status: 'checked-in' }),
        change('2', { is_scored: true, result_status: 'qualified' }),
        change('3', { armband: 7 }),
      ]),
      'me'
    );
    if (!parsed.ok) throw new Error('parse');
    const summary = await loadUnsentCopy(parsed.copy, w);
    expect(summary).toEqual({ loaded: 2, alreadyHere: 0, skipped: 1, failed: 0 });
    expect(w.updateEntryWith.mock.calls.map(c => c[0])).toEqual(['e1', 'e1']);
  });

  it('queues nothing the second time the same file is loaded', async () => {
    const w = writer(base());
    const parsed = parseUnsentCopy(copyOf([change('1', { check_in_status: 'checked-in' })]), 'me');
    if (!parsed.ok) throw new Error('parse');
    await loadUnsentCopy(parsed.copy, w);
    const again = await loadUnsentCopy(parsed.copy, w);
    expect(again).toEqual({ loaded: 0, alreadyHere: 1, skipped: 0, failed: 0 });
  });

  it('counts an entry that cannot be found as failed, not lost silently', async () => {
    const w = { updateEntryWith: vi.fn().mockRejectedValue(new Error('Entry e1 not found')) };
    const parsed = parseUnsentCopy(copyOf([change('1', { check_in_status: 'checked-in' })]), 'me');
    if (!parsed.ok) throw new Error('parse');
    expect((await loadUnsentCopy(parsed.copy, w)).failed).toBe(1);
  });
});

describe('loadSummaryText', () => {
  it('says what happened in plain words', () => {
    expect(loadSummaryText({ loaded: 2, alreadyHere: 1, skipped: 3, failed: 0 })).toBe(
      'Loaded 2 changes. 1 was already here. 3 were not scores or check-ins and stay in the file.'
    );
  });
});

describe('runLoadUnsentCopy', () => {
  it('asks to sign in when there is no account', async () => {
    const result = await runLoadUnsentCopy(new File(['{}'], 'c.json'), null);
    expect(result).toEqual({ tone: 'problem', text: 'Sign in to load a saved copy.' });
  });

  it('refuses a file that is not a copy without touching the entries', async () => {
    const result = await runLoadUnsentCopy(
      { text: async () => 'not json' } as unknown as File,
      'me'
    );
    expect(result.tone).toBe('problem');
    expect(result.text).toMatch(/not a saved copy/);
  });
});
