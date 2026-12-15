/**
 * MYK9-2565 guard: a field the replicated show row holds but `mapReplicatedShowToDbRow` drops
 * reads as its default in the Edit show form (MYK9-2114, then MYK9-2565). Every `ReplicatedShow`
 * key must be mapped or sit on the exclusion list below with a reason.
 */
import { describe, expect, it } from 'vitest';
import { REPLICATED_SHOW_ROW_FIELDS } from '@/services/mappers/replicatedShowRowFields';
import type { ReplicatedShow } from '@/services/replication/replicatedShowTypes';

/** Every key of ReplicatedShow; the type forces a new key to be added here, then classified. */
const KEYS: Record<keyof ReplicatedShow, true> = {
  id: true,
  name: true,
  organization: true,
  startDate: true,
  endDate: true,
  location: true,
  latitude: true,
  longitude: true,
  venueName: true,
  city: true,
  state: true,
  address: true,
  zipCode: true,
  status: true,
  deletedAt: true,
  entryOpenDate: true,
  entryCloseDate: true,
  entryOpenTime: true,
  entryCloseTime: true,
  preEntryFee: true,
  dayOfShowFee: true,
  juniorHandlerFee: true,
  startingArmbandNumber: true,
  clubId: true,
  maxEntriesPerDog: true,
  maxTotalEntries: true,
  defaultJudgeDayCapacity: true,
  allowsNonOwnerHandlers: true,
  isNationals: true,
  acceptCheckPayments: true,
  acceptCashPayments: true,
  onlineEntriesEnabled: true,
  usesDeviceScoring: true,
  usesPaperPacket: true,
  usesVolunteers: true,
  publishesOwnPremium: true,
  allowsWaitlist: true,
  allowsClassChangesAfterClose: true,
  allowsSameDayMoveUps: true,
  serverVersion: true,
  logoUrl: true,
  coverImageUrl: true,
  accentColor: true,
  confirmationMessage: true,
  style: true,
  experienceIsPublished: true,
  experiencePublishedAt: true,
  experiencePublishedStyle: true,
  experiencePublishedContent: true,
  ascaSanctionStatus: true,
  scentsByLevel: true,
  spectatorsPolicy: true,
  photographerContact: true,
  closedAt: true,
  reopenedAt: true,
  entryMethod: true,
  entryDrawRanAt: true,
  _version: true,
  _lastModified: true,
  _lastModifiedBy: true,
  _syncStatus: true,
  _localOnly: true,
};

const NOT_ON_THE_READ_ROW: Record<string, string> = {
  deletedAt:
    'the row always carries deleted_at: null; soft-deleted shows are filtered before the map',
  serverVersion:
    'read from the replicated row directly by showStore, not through the DB-shaped row',
  closedAt:
    'the close record has no reader of this row; the close-out flow reads it from the replica',
  reopenedAt:
    'the close record has no reader of this row; the close-out flow reads it from the replica',
  entryMethod:
    'MYK9-3072: read from the replica by the offline desk only; the method setting reads the server',
  entryDrawRanAt: 'MYK9-3072: read from the replica by the offline desk only; written by the draw',
  _version: 'sync metadata',
  _lastModified: 'sync metadata',
  _lastModifiedBy: 'sync metadata',
  _syncStatus: 'sync metadata',
  _localOnly: 'sync metadata',
};

describe('mapReplicatedShowToDbRow covers every replicated show field (MYK9-2565)', () => {
  const mapped = new Set<string>(Object.values(REPLICATED_SHOW_ROW_FIELDS));

  it.each(Object.keys(KEYS))('%s is mapped or excluded with a reason', key => {
    expect(mapped.has(key) || key in NOT_ON_THE_READ_ROW).toBe(true);
  });

  it('maps no field that is also excluded', () => {
    for (const key of Object.keys(NOT_ON_THE_READ_ROW)) expect(mapped.has(key)).toBe(false);
  });

  it('maps only fields the replicated show has', () => {
    for (const key of mapped) expect(key in KEYS).toBe(true);
  });
});
