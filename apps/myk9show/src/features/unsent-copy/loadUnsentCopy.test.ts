import { describe, expect, it, vi } from 'vitest';
import type { PendingMutation } from '@myk9/replication';
import {
  loadSummaryText,
  loadUnsentCopy,
  parseUnsentCopy,
  replayableFields,
  runLoadUnsentCopy,
  type EntryWriter,
} from './loadUnsentCopy';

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

function parsedCopy(changes: PendingMutation[]) {
  const parsed = parseUnsentCopy(copyOf(changes), 'me');
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.copy;
}

/** A writer that remembers what it was given, as a row would: a repeat finds it already here. */
function writer() {
  const held: Record<string, Record<string, unknown>> = {};
  const writeSavedRingsideColumns = vi.fn<EntryWriter['writeSavedRingsideColumns']>(
    async (id, saved) => {
      const row = (held[id] ??= {});
      const differs = Object.entries(saved).some(([column, value]) => row[column] !== value);
      Object.assign(row, saved);
      return differs ? 'queued' : 'same';
    }
  );
  return { writeSavedRingsideColumns };
}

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

describe('loadUnsentCopy', () => {
  it('writes the net state once per entry, never the superseded value', async () => {
    const w = writer();
    const copy = parsedCopy([
      change('1', { check_in_status: 'checked-in' }),
      change('2', { check_in_status: 'completed', is_scored: true }),
      change('3', { armband: 7 }),
    ]);
    expect(await loadUnsentCopy(copy, w)).toEqual({
      loaded: 2,
      alreadyHere: 0,
      skipped: 1,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
    expect(w.writeSavedRingsideColumns).toHaveBeenCalledTimes(1);
    expect(w.writeSavedRingsideColumns).toHaveBeenCalledWith(
      'e1',
      { check_in_status: 'completed', is_scored: true },
      undefined
    );
  });

  it('queues nothing the second time the same file is loaded', async () => {
    const w = writer();
    const copy = parsedCopy([change('1', { check_in_status: 'checked-in' })]);
    await loadUnsentCopy(copy, w);
    expect(await loadUnsentCopy(copy, w)).toEqual({
      loaded: 0,
      alreadyHere: 1,
      skipped: 0,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
  });

  it('skips a malformed change instead of aborting the load', async () => {
    const copy = parsedCopy([null as never, change('1', { check_in_status: 'x' })]);
    expect(await loadUnsentCopy(copy, writer())).toEqual({
      loaded: 1,
      alreadyHere: 0,
      skipped: 1,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
  });

  it('counts an entry that cannot be loaded as failed, not lost silently', async () => {
    const w = { writeSavedRingsideColumns: vi.fn().mockRejectedValue(new Error('not found')) };
    const copy = parsedCopy([change('1', { check_in_status: 'checked-in' })]);
    const summary = await loadUnsentCopy(copy, w);
    expect(summary).toMatchObject({ failed: 1, failedIds: ['e1'] });
    expect(loadSummaryText(summary)).toContain('could not be loaded (entry e1)');
  });

  it('passes the first saved server version and lists entries that moved on', async () => {
    const w = {
      writeSavedRingsideColumns: vi.fn().mockResolvedValue('newer'),
    };
    const copy = parsedCopy([
      change('1', { check_in_status: 'checked-in' }, { serverVersion: 3 }),
      change('2', { check_in_status: 'completed' }, { serverVersion: 4 }),
    ]);
    const summary = await loadUnsentCopy(copy, w);
    expect(w.writeSavedRingsideColumns).toHaveBeenCalledWith(
      'e1',
      { check_in_status: 'completed' },
      3
    );
    expect(summary).toMatchObject({ loaded: 0, newer: 2, newerIds: ['e1'] });
    expect(loadSummaryText(summary)).toContain('changed since the copy was saved (entry e1)');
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

describe('loadSummaryText', () => {
  it('says what happened in plain words', () => {
    expect(
      loadSummaryText({
        loaded: 2,
        alreadyHere: 1,
        skipped: 3,
        newer: 0,
        failed: 0,
        newerIds: [],
        failedIds: [],
      })
    ).toBe(
      'Loaded 2 changes. 1 was already here. 3 were not scores or check-ins and stay in the file.'
    );
  });
});
