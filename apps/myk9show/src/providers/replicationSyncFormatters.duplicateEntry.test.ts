import { describe, expect, it } from 'vitest';
import {
  formatSyncFailureReason,
  formatSyncFailureToast,
  splitSyncFailures,
  type SyncFailedEventDetail,
} from './replicationSyncFormatters';

const refused: SyncFailedEventDetail = {
  count: 1,
  message: 'failed',
  mutations: [
    {
      id: 'm1',
      tableName: 'entries',
      operation: 'INSERT',
      error:
        'Non-retryable error: duplicate key value violates unique constraint "entries_dog_class_unique_idx"',
    },
  ],
};

describe('a refused duplicate entry (MYK9-3726)', () => {
  it('says why in plain words and to note any money first', () => {
    const toast = formatSyncFailureToast(refused);
    expect(toast).toContain('already entered in that class');
    expect(toast).toContain('cash or a check');
    expect(toast).not.toMatch(/try again|duplicate key|unique/i);
  });

  it('gets its own notice, counted, apart from other refused writes', () => {
    const other = { ...refused.mutations[0]!, id: 'm3', tableName: 'dogs', error: 'nope' };
    const groups = splitSyncFailures({
      ...refused,
      count: 3,
      mutations: [refused.mutations[0]!, { ...refused.mutations[0]!, id: 'm2' }, other],
    });
    expect(groups.map(group => group.count)).toEqual([2, 1]);
    expect(formatSyncFailureToast(groups[0]!)).toContain('2 entries were not added');
  });

  it('adds no database reason line', () => {
    expect(formatSyncFailureReason(refused)).toBeUndefined();
  });
});
