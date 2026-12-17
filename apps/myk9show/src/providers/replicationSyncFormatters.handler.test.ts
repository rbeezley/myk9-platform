import { describe, expect, it } from 'vitest';
import { formatSyncFailureToast, type SyncFailedEventDetail } from './replicationSyncFormatters';

const change = (id: string) =>
  ({
    id,
    tableName: 'entries',
    operation: 'UPDATE',
    error: 'Non-retryable error: handler not found',
    rpc: { name: 'update_entry_handler_for_entry_management', args: { p_entry_id: id } },
  }) as SyncFailedEventDetail['mutations'][number];

describe('a handler change the server refused (MYK9-3139)', () => {
  it('says it was a handler change and what Discard does', () => {
    expect(
      formatSyncFailureToast({ count: 1, message: 'refused', mutations: [change('e1')] })
    ).toBe(
      "We couldn't change this entry's handler. Discard to put the old handler back, or try again."
    );
  });

  it('counts the entries when several failed', () => {
    expect(
      formatSyncFailureToast({
        count: 2,
        message: 'refused',
        mutations: [change('e1'), change('e2')],
      })
    ).toBe(
      "We couldn't change the handler on 2 entries. Discard to put the old handlers back, or try again."
    );
  });
});
