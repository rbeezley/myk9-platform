import { describe, expect, it } from 'vitest';
import {
  formatSyncFailureReason,
  formatSyncFailureToast,
  type SyncFailedEventDetail,
} from './replicationSyncFormatters';

const refused: SyncFailedEventDetail = {
  count: 1,
  message: 'refused',
  mutations: [
    {
      id: 'm1',
      tableName: 'entries',
      operation: 'UPDATE',
      error: 'Non-retryable error: This dog is already entered in that class.',
      rpc: { name: 'move_up_entry', args: { p_entry_id: 'entry-1' } },
    } as SyncFailedEventDetail['mutations'][number],
  ],
};

describe('a class change the server refused (MYK9-3139)', () => {
  it('says it was a class change and what Discard does', () => {
    expect(formatSyncFailureToast(refused)).toBe(
      "We couldn't change this dog's class. Discard to put the dog back in its old class, or try again."
    );
  });

  it('says it once when both queued writes of the change failed', () => {
    const both: SyncFailedEventDetail = {
      ...refused,
      count: 2,
      mutations: [refused.mutations[0]!, { ...refused.mutations[0]!, id: 'm2' }],
    };
    expect(formatSyncFailureToast(both)).toBe(formatSyncFailureToast(refused));
  });

  it("shows the server's sentence as the reason", () => {
    expect(formatSyncFailureReason(refused)).toBe(
      'Reason: This dog is already entered in that class.'
    );
  });
});
