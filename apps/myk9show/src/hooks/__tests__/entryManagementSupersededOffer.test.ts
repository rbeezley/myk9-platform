import { describe, expect, it } from 'vitest';
import { mapSecretaryEntryToEntryManagementEntry } from '../useEntryManagementData';
import { getEntryManagementCountSummary } from '@/utils/entryCountSelectors';
import { EntryStatus } from '@/types/show-registration-types';
import type { SecretaryEntry } from '@/services/database/entries';

const expired = (extra: Partial<SecretaryEntry>) =>
  mapSecretaryEntryToEntryManagementEntry({
    id: 'entry-1',
    entry_status: 'promotion-expired',
    payment_status: 'pending',
    entry_fee: 30,
    created_at: '2026-03-01T10:00:00Z',
    ...extra,
  } as SecretaryEntry);

describe('an expired offer on Entry Management (MYK9-3791)', () => {
  it('awaits review while nothing has replaced it', () => {
    const entry = expired({});

    expect(entry.entryStatus).toBe(EntryStatus.PENDING);
    expect(getEntryManagementCountSummary([entry]).stats).toMatchObject({ pending: 1 });
  });

  it('is settled once replaced, and keeps its stored status', () => {
    const entry = expired({ superseded_offer: true });

    expect(entry.entryStatus).toBe(EntryStatus.REJECTED);
    expect(entry.rawEntryStatus).toBe('promotion-expired');
    expect(getEntryManagementCountSummary([entry]).stats).toMatchObject({ pending: 0 });
  });
});
