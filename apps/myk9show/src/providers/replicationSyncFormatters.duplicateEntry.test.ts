import { describe, expect, it } from 'vitest';
import {
  formatSyncFailureReason,
  formatSyncFailureToast,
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

  it('adds no database reason line', () => {
    expect(formatSyncFailureReason(refused)).toBeUndefined();
  });
});
