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
    expect(updates.checkInStatus).toBe('checked-in');
    const after = { ...entry, ...updates } as ReplicatedEntry;
    expect(entryUpdatesFor(after, { check_in_status: 'checked-in' })).toEqual({});
  });

  it('keeps an explicit null clear of a score-detail column, and sends it as null', () => {
    const scored = {
      ...base(),
      area1_time_seconds: 12.5,
      total_correct_finds: 2,
    } as ReplicatedEntry;
    const updates = entryUpdatesFor(scored, {
      area1_time_seconds: null,
      total_correct_finds: null,
    });
    const row = entryToSupabaseRow({ ...scored, ...updates } as ReplicatedEntry);
    expect(row.area1_time_seconds).toBeNull();
    expect(row.total_correct_finds).toBeNull();
    const cleared = { ...scored, ...updates } as ReplicatedEntry;
    expect(
      entryUpdatesFor(cleared, { area1_time_seconds: null, total_correct_finds: null })
    ).toEqual({});
  });

  it('writes a clear to a detail column the cached row never carried', () => {
    const updates = entryUpdatesFor(base(), { area2_time_seconds: null });
    expect(Object.keys(updates).length).toBeGreaterThan(0);
  });

  it('updates every total_score alias, so a clear or a new score is not read back stale', () => {
    const scored = { ...base(), totalScore: 100, totalPoints: 100 } as ReplicatedEntry;
    const cleared = { ...scored, ...entryUpdatesFor(scored, { total_score: null }) };
    expect(entryToSupabaseRow(cleared as ReplicatedEntry).total_score).toBeNull();
    const rescored = { ...scored, ...entryUpdatesFor(scored, { total_score: 95 }) };
    expect(entryToSupabaseRow(rescored as ReplicatedEntry).total_score).toBe(95);
    expect(rescored.totalPoints).toBe(95);
  });

  it('treats the same instant in two timestamp formats as already here', () => {
    const entry = {
      ...base(),
      scoringCompletedAt: '2026-12-20T15:30:00.120+00:00',
    } as ReplicatedEntry;
    expect(entryUpdatesFor(entry, { scoring_completed_at: '2026-12-20T15:30:00.12Z' })).toEqual({});
  });

  it('refuses a column the write path would drop, instead of sending a no-op', () => {
    expect(() => entryUpdatesFor(base(), { is_in_ring: true })).toThrow(/cannot be loaded/);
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

  it('replays scores and check-ins as one write per entry and reports the rest', async () => {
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
    expect(w.updateEntryWith.mock.calls.map(c => c[0])).toEqual(['e1']);
  });

  it('writes the net state once per entry, never the superseded value', async () => {
    const w = writer(base());
    const parsed = parseUnsentCopy(
      copyOf([
        change('1', { check_in_status: 'checked-in' }),
        change('2', { check_in_status: 'completed', is_scored: true }),
      ]),
      'me'
    );
    if (!parsed.ok) throw new Error('parse');
    const summary = await loadUnsentCopy(parsed.copy, w);
    expect(summary).toEqual({ loaded: 2, alreadyHere: 0, skipped: 0, failed: 0 });
    expect(w.updateEntryWith).toHaveBeenCalledTimes(1);
    // Loading it again, with the row already at the final state, writes nothing.
    expect(await loadUnsentCopy(parsed.copy, w)).toEqual({
      loaded: 0,
      alreadyHere: 2,
      skipped: 0,
      failed: 0,
    });
  });

  it('skips a malformed change instead of aborting the load', async () => {
    const w = writer(base());
    const parsed = parseUnsentCopy(
      copyOf([null as never, change('1', { check_in_status: 'x' })]),
      'me'
    );
    if (!parsed.ok) throw new Error('parse');
    expect(await loadUnsentCopy(parsed.copy, w)).toEqual({
      loaded: 1,
      alreadyHere: 0,
      skipped: 1,
      failed: 0,
    });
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
