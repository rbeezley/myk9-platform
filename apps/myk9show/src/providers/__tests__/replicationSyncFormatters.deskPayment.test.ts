import { describe, expect, it } from 'vitest';
import {
  formatSyncFailureReason,
  formatSyncFailureToast,
  type SyncFailedEventDetail,
} from '../replicationSyncFormatters';

/** A queued late entry the server refused (MYK9-2789), as the queue stores it (mutation-retry.ts). */
function refusedEntry(): SyncFailedEventDetail {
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
  };
}

describe('a paid late entry refused because the syncer may not record money (MYK9-2789)', () => {
  it('shows the server sentence as the reason under the "could not be sent" notice', () => {
    expect(formatSyncFailureToast(refusedEntry())).toBe(
      "We couldn't create this entry. Try again or discard this change."
    );
    expect(formatSyncFailureReason(refusedEntry())).toBe(
      "Reason: You can't record a payment for this club's show."
    );
  });
});
