import { describe, expect, it } from 'vitest';
import {
  classifyTableSyncResults,
  createTablesStatus,
  getPostSyncInvalidationKeys,
  shouldRequestPostUploadSync,
  tallyDownloadFailures,
} from '../replicationSyncStatus';

describe('replicationSyncStatus helpers', () => {
  it('creates a table status map using the requested status', () => {
    expect(createTablesStatus(['shows', 'entries'], 'idle')).toEqual({
      shows: 'idle',
      entries: 'idle',
    });
  });

  it('classifies successes, aborts, failures, and recovered replicas', () => {
    const result = classifyTableSyncResults(
      [
        { name: 'shows', ok: true, recoveredFromEmptyReplica: true },
        {
          name: 'entries',
          ok: false,
          error: 'AbortError: superseded',
          recoveredFromEmptyReplica: false,
        },
        { name: 'dogs', ok: false, error: 'permission denied', recoveredFromEmptyReplica: false },
        { name: 'classes', ok: false, recoveredFromEmptyReplica: false },
      ],
      error => error?.includes('AbortError') ?? false
    );

    expect(result.tableStatusUpdates).toEqual({
      shows: 'success',
      entries: 'idle',
      dogs: 'error',
      classes: 'error',
    });
    expect(result.downloadFailures).toEqual([
      { name: 'dogs', error: 'permission denied' },
      { name: 'classes', error: 'Unknown error' },
    ]);
    expect(result.recoveredTables).toEqual(['shows']);
    expect(result.abortedTables).toEqual([{ name: 'entries', error: 'AbortError: superseded' }]);
  });

  it('keeps a short replica not-ok but out of the download-failure toast list (MYK9-2254)', () => {
    const result = classifyTableSyncResults(
      [
        {
          name: 'trials',
          ok: false,
          error: 'short',
          recoveredFromEmptyReplica: false,
          shortReplica: true,
        },
        { name: 'dogs', ok: false, error: 'denied', recoveredFromEmptyReplica: false },
      ],
      () => false
    );
    expect(result.tableStatusUpdates.trials).toBe('error');
    expect(result.downloadFailures).toEqual([{ name: 'dogs', error: 'denied' }]);
  });

  it('returns replicated table query keys plus the judge assignment join key', () => {
    expect(getPostSyncInvalidationKeys(['shows', 'entries'])).toEqual([
      ['shows'],
      ['entries'],
      ['judges', 'assignments'],
    ]);
  });

  it('refreshes the premium judge-affiliation checklist once a roster, person, class or trial upload lands', () => {
    expect(getPostSyncInvalidationKeys(['judge_assignments'])).toContainEqual([
      'premiumJudgeAffiliations',
    ]);
    expect(getPostSyncInvalidationKeys(['people'])).toContainEqual(['premiumJudgeAffiliations']);
    expect(getPostSyncInvalidationKeys(['classes'])).toContainEqual(['premiumJudgeAffiliations']);
    expect(getPostSyncInvalidationKeys(['trials'])).toContainEqual(['premiumJudgeAffiliations']);
    expect(getPostSyncInvalidationKeys(['entries'])).not.toContainEqual([
      'premiumJudgeAffiliations',
    ]);
  });

  it('does not hide a failed scope behind a successful scope of the same table', () => {
    const result = classifyTableSyncResults(
      [
        { name: 'entries', ok: false, error: 'denied', recoveredFromEmptyReplica: false },
        { name: 'entries', ok: true, recoveredFromEmptyReplica: false },
      ],
      () => false
    );
    expect(result.tableStatusUpdates.entries).toBe('error');
    expect(result.downloadFailures).toEqual([{ name: 'entries', error: 'denied' }]);
  });

  it('requests a follow-up download sync when an uploaded table is replicated', () => {
    const replicatedTables = new Set(['shows', 'entries', 'armbands']);

    expect(shouldRequestPostUploadSync(['entries'], replicatedTables, false)).toBe(true);
  });

  it('does not request a follow-up download sync for non-replicated table uploads', () => {
    const replicatedTables = new Set(['shows', 'entries', 'armbands']);

    expect(shouldRequestPostUploadSync(['entry_carts'], replicatedTables, false)).toBe(false);
  });

  it('does not request a nested download sync while a full sync is already running', () => {
    const replicatedTables = new Set(['shows', 'entries', 'armbands']);

    expect(shouldRequestPostUploadSync(['entries'], replicatedTables, true)).toBe(false);
  });
});

describe('tallyDownloadFailures (MYK9-2748)', () => {
  const armbands = { name: 'armbands', error: 'JWT expired' };

  it('does not toast a table whose first download failed, then clears it on success', () => {
    const first = tallyDownloadFailures([armbands], new Set(), ['armbands', 'shows']);
    expect(first.toastable).toEqual([]);
    expect([...first.failedTables]).toEqual(['armbands']);

    const second = tallyDownloadFailures([], first.failedTables, ['armbands', 'shows']);
    expect(second.toastable).toEqual([]);
    expect(second.failedTables.size).toBe(0);
  });

  it('toasts a table that fails on two consecutive passes', () => {
    const first = tallyDownloadFailures([armbands], new Set(), ['armbands']);
    const second = tallyDownloadFailures([armbands], first.failedTables, ['armbands']);
    expect(second.toastable).toEqual([armbands]);
  });

  it('keeps history for tables a scoped pass did not run', () => {
    const next = tallyDownloadFailures([], new Set(['armbands']), ['entries']);
    expect([...next.failedTables]).toEqual(['armbands']);
  });
});
