import { describe, expect, it } from 'vitest';
import {
  formatSyncFailureReason,
  formatSyncFailureToast,
  type SyncFailedEventDetail,
} from '../replicationSyncFormatters';

/** A queued late entry the server refused (MYK9-2789), as the queue stores it (mutation-retry.ts). */
function refusedEntry(overrides: Partial<SyncFailedEventDetail> = {}): SyncFailedEventDetail {
  return {
    count: 1,
    message: '1 change could not be sent.',
    mutations: [
      {
        id: 'mut-1',
        tableName: 'entries',
        operation: 'INSERT',
        failureKind: 'authorization',
        error: "Non-retryable error: You can't record a payment for this club's show.",
      },
    ],
    ...overrides,
  };
}

describe('a paid late entry refused because the syncer may not record money (MYK9-2789)', () => {
  it('says why in plain words and what to do, instead of "Try again"', () => {
    expect(formatSyncFailureToast(refusedEntry())).toBe(
      "We couldn't save this paid late entry. You can't record a payment for this club's show. Discard it, then enter it again as pay at show, or ask the club's secretary to take the payment."
    );
  });

  it('adds no Reason line that would repeat the sentence', () => {
    expect(formatSyncFailureReason(refusedEntry())).toBeUndefined();
  });

  it('keeps the instructions when one registration queued several refused paid entries', () => {
    const detail = refusedEntry();
    detail.count = 3;
    detail.mutations = ['mut-1', 'mut-2', 'mut-3'].map(id => ({ ...detail.mutations[0]!, id }));
    expect(formatSyncFailureToast(detail)).toBe(
      "We couldn't save these 3 paid late entries. You can't record a payment for this club's show. Discard them, then enter them again as pay at show, or ask the club's secretary to take the payment."
    );
    expect(formatSyncFailureReason(detail)).toBeUndefined();
  });

  it('keeps the generic count headline when other refused changes are grouped with it', () => {
    const detail = refusedEntry();
    detail.count = 2;
    detail.mutations.push({
      id: 'mut-2',
      tableName: 'entries',
      operation: 'UPDATE',
      error: 'Non-retryable error: boom',
    });
    expect(formatSyncFailureToast(detail)).toBe(
      "We couldn't save 2 changes. Try again or discard these changes."
    );
  });
});
