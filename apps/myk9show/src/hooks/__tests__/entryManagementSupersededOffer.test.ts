import { describe, expect, it } from 'vitest';
import { mapSecretaryEntryToEntryManagementEntry } from '../useEntryManagementData';
import { resolveEntryStatusActions } from '@/components/entries/management/entryActions';
import {
  getEligibleForBulkAction,
  getEligibleForBulkStatusChange,
} from '@/components/entries/management/bulkActionEligibility';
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

describe('no status change is offered on a replaced offer (MYK9-3791)', () => {
  const handlers = { onStatusChange: () => undefined, onBulkStatusChange: () => undefined };
  const statusActions = (extra: Partial<SecretaryEntry>) =>
    resolveEntryStatusActions(expired(extra), handlers).map(action => action.id);

  it('offers none for one entry', () => {
    expect(statusActions({})).toContain('accept');
    expect(statusActions({ superseded_offer: true })).toEqual([]);
  });

  it('leaves it out of bulk accept and reject', () => {
    const replaced = expired({ superseded_offer: true, entry_status: 'promotion-expired' });

    expect(getEligibleForBulkStatusChange([replaced], EntryStatus.ACCEPTED)).toEqual([]);
    expect(getEligibleForBulkAction([replaced], 'approve')).toEqual([]);
    expect(getEligibleForBulkStatusChange([replaced], EntryStatus.REJECTED)).toEqual([]);
    expect(getEligibleForBulkAction([replaced], 'reject')).toEqual([]);
  });
});
