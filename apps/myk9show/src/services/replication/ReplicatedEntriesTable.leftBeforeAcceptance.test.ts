/**
 * MYK9-3567: `left_before_acceptance` on the replica path. The server's trigger owns the value;
 * a local status write predicts it so a report printed before the upload is already right, and it
 * is never uploaded.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPendingEntryStatus } from '@/features/_shared/entryPendingStatus';
import { mapReplicatedEntryToDbRow } from '@/services/mappers/entryMappers';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';
import { entryToSupabaseRow, rowToEntry, type EntryRow } from './ReplicatedEntriesTable.mapper';
import {
  leftBeforeAcceptancePatch,
  NEVER_ACCEPTED_ENTRY_STATUSES,
} from './ReplicatedEntriesTable.support';

vi.mock('@myk9/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/core')>()),
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const viewRow = (fields: Record<string, unknown>) =>
  ({ id: 'entry-1', show_id: 'show-1', class_id: 'class-1', ...fields }) as unknown as EntryRow;
const current = (entryStatus: string, checkInStatus = 'no-status') =>
  rowToEntry(viewRow({ entry_status: entryStatus, check_in_status: checkInStatus }));
const flagAfter = (from: ReplicatedEntry, to: string) =>
  leftBeforeAcceptancePatch(from, { entryStatus: to as never }).leftBeforeAcceptance;

describe('the never-accepted status list', () => {
  const migration = readFileSync(
    resolve(
      __dirname,
      '../../../../../supabase/migrations/20261225224700_myk9_3567_left_before_acceptance.sql'
    ),
    'utf8'
  );

  it('is the same list in the backfill, the trigger and the app', () => {
    const lists = [...migration.matchAll(/ IN \(\s*('no-status', 'draft'[^)]*)\)/g)].map(match =>
      [...match[1]!.matchAll(/'([^']+)'/g)].map(value => value[1])
    );
    expect(lists).toHaveLength(2);
    for (const list of lists) {
      expect([...list].sort()).toEqual([...NEVER_ACCEPTED_ENTRY_STATUSES].sort());
    }
  });

  it.each([
    'no-status',
    'draft',
    'submitted',
    'waitlisted',
    'paid',
    'pending-payment',
    'promotion-expired',
    'confirmed',
    'move-up-requested',
    'checked-in',
    'completed',
  ])('agrees with the review lane about %s', status => {
    expect(NEVER_ACCEPTED_ENTRY_STATUSES.has(status)).toBe(isPendingEntryStatus(status));
  });
});

describe('leftBeforeAcceptancePatch', () => {
  it.each([...NEVER_ACCEPTED_ENTRY_STATUSES])('flags a withdrawal or pull from %s', status => {
    expect(flagAfter(current(status), 'withdrawn')).toBe(true);
    expect(flagAfter(current(status), 'scratched')).toBe(true);
  });

  it.each(['confirmed', 'move-up-requested', 'checked-in'])('does not flag one from %s', status => {
    expect(flagAfter(current(status), 'withdrawn')).toBe(false);
    expect(flagAfter(current(status), 'scratched')).toBe(false);
  });

  it('leaves a checked-in dog counted, and a pulled one until the server decides', () => {
    expect(flagAfter(current('submitted', 'checked-in'), 'withdrawn')).toBe(false);
    expect(flagAfter(current('submitted', 'pulled'), 'scratched')).toBe(false);
  });

  it('leaves the value alone between withdrawn and scratched, and on a non-status write', () => {
    expect(leftBeforeAcceptancePatch(current('withdrawn'), { entryStatus: 'scratched' })).toEqual(
      {}
    );
    expect(leftBeforeAcceptancePatch(current('submitted'), { armband: 7 } as never)).toEqual({});
  });

  it('clears the flag when the entry is put back in', () => {
    expect(flagAfter(current('withdrawn'), 'confirmed')).toBe(false);
  });
});

describe('left_before_acceptance on the replica path', () => {
  it('goes from the view row to the read row, and is never uploaded', () => {
    const entry = rowToEntry(viewRow({ entry_status: 'withdrawn', left_before_acceptance: true }));
    expect(entry.leftBeforeAcceptance).toBe(true);
    expect(mapReplicatedEntryToDbRow(entry).left_before_acceptance).toBe(true);
    const upload = entryToSupabaseRow(entry);
    expect(upload).not.toHaveProperty('left_before_acceptance');
    expect(upload).not.toHaveProperty('leftBeforeAcceptance');
  });

  it('is undefined when the view masks it', () => {
    expect(
      rowToEntry(viewRow({ left_before_acceptance: null })).leftBeforeAcceptance
    ).toBeUndefined();
  });
});

describe('a local withdrawal before it uploads', () => {
  let table: ReplicatedEntriesTable;

  const reset = async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  };
  beforeEach(async () => {
    await reset();
    table = new ReplicatedEntriesTable();
    await table.clearCache();
  });
  afterEach(reset);

  it.each([
    ['submitted', true],
    ['confirmed', false],
  ])('from %s reads leftBeforeAcceptance = %s at once', async (from, expected) => {
    await table.batchSet([current(from)]);
    await table.updateEntry('entry-1', { entryStatus: 'withdrawn', entry_status: 'withdrawn' });
    expect((await table.getEntryById('entry-1'))?.leftBeforeAcceptance).toBe(expected);
  });
});
