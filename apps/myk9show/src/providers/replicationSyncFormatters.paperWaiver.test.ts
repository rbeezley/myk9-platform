import { describe, expect, it } from 'vitest';
import { formatSyncFailureToast, type SyncFailedEventDetail } from './replicationSyncFormatters';

const refused = (id: string) =>
  ({
    id,
    tableName: 'waiver_acceptances',
    operation: 'INSERT',
    error: 'Non-retryable error: This show does not ask for that waiver.',
    rpc: { name: 'record_waiver_acceptances' },
  }) as SyncFailedEventDetail['mutations'][number];

describe('a paper waiver the server refused (MYK9-3109)', () => {
  it('says the entries are held and what Discard does', () => {
    expect(
      formatSyncFailureToast({ count: 1, message: 'refused', mutations: [refused('w1')] })
    ).toContain('discard the waiver to send them without it');
  });

  it('counts every waiver Discard will drop', () => {
    expect(
      formatSyncFailureToast({
        count: 2,
        message: 'refused',
        mutations: [refused('w1'), refused('w2')],
      })
    ).toContain('discard all 2 waivers');
  });
});
