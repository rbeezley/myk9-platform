import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useExistingEntries } from '../useExistingEntries';
import { createChainableQuery, mockSupabase } from '@/test/mocks/supabase';
import { useShowRegistrationStore } from '@/store/showRegistrationStore';
import { EntryStatus, type ShowRegistration } from '@/types/show-registration-types';
import {
  replicatedEntriesTable,
  type ReplicatedEntry,
} from '@/services/replication/ReplicatedEntriesTable';
import { getScopeOwnership } from '@/services/replication/scopeAccountStamp';

vi.mock('@/services/replication/scopeAccountStamp', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication/scopeAccountStamp')>()),
  getScopeOwnership: vi.fn(),
}));

const deviceRow = (classId: string, extra: Partial<ReplicatedEntry> = {}) =>
  ({
    id: `device-${classId}`,
    dogId: 'dog-1',
    classId,
    showId: 'show-offline',
    entryStatus: EntryStatus.ACCEPTED,
    ...extra,
  }) as ReplicatedEntry;

const offline = () =>
  mockSupabase.from.mockReturnValue(
    createChainableQuery({ data: null, error: { message: 'Failed to fetch' } })
  );

describe('useExistingEntries', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(getScopeOwnership).mockReset().mockResolvedValue('owned');
    vi.spyOn(replicatedEntriesTable, 'getEntriesByShow').mockResolvedValue([]);
    vi.spyOn(replicatedEntriesTable, 'unsentMoveUps').mockResolvedValue([]);
    useShowRegistrationStore.setState({ registrations: [] });
  });

  it('with no connection, knows the classes the saved copy holds (MYK9-3726)', async () => {
    offline();
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      deviceRow('class-held'),
      deviceRow('class-withdrawn', { entryStatus: 'withdrawn' }),
      deviceRow('class-deleted', { deletedAt: '2026-12-29T00:00:00Z' }),
    ]);
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => {
      expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-held')).toBe(true);
    });
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-withdrawn')).toBe(false);
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-deleted')).toBe(false);
    expect(result.current.unverified).toBe(false);
  });

  it('holds a live class against staff, never an ended one (MYK9-3749)', async () => {
    offline();
    const ended = ['withdrawn', 'not_accepted', 'promotion-expired'];
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      deviceRow('class-done', { entryStatus: 'completed' }),
      deviceRow('class-moved', { entryStatus: 'moved' }),
      ...ended.map(entryStatus => deviceRow(`class-${entryStatus}`, { entryStatus })),
    ]);
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => {
      expect(result.current.getStaffBlockReason('dog-1', 'class-done')).not.toBeNull();
    });
    expect(result.current.getStaffBlockReason('dog-1', 'class-moved')).not.toBeNull();
    for (const status of ended) {
      expect(result.current.getStaffBlockReason('dog-1', `class-${status}`)).toBeNull();
    }
  });

  it('holds the class a saved class change is moving the dog into', async () => {
    offline();
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      deviceRow('class-old', { entryStatus: 'moved' }),
    ]);
    vi.mocked(replicatedEntriesTable.unsentMoveUps).mockResolvedValue([
      { sourceEntryId: 'device-class-old', targetClassId: 'class-new', newEntryId: 'new-1' },
    ]);
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => {
      expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-new')).toBe(true);
    });
  });

  it.each([
    ['fails', () => Promise.reject(new Error('queue'))],
    ['is not ready', () => Promise.resolve(null)],
  ])('keeps the saved entries and still warns when the saved-change queue %s', async (_, queue) => {
    // The server answers, but it cannot know what this device has not sent.
    mockSupabase.from.mockReturnValue(createChainableQuery({ data: [], error: null }));
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      deviceRow('class-unsent', { _syncStatus: 'pending' }),
    ]);
    vi.mocked(replicatedEntriesTable.unsentMoveUps).mockImplementation(queue);
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => expect(result.current.unverified).toBe(true));
    await waitFor(() =>
      expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-unsent')).toBe(true)
    );
  });

  it('warns about a part copy while the server has not answered', async () => {
    const hanging: Record<string, () => unknown> = {};
    for (const step of ['select', 'eq', 'is', 'order']) hanging[step] = () => hanging;
    hanging.range = () => new Promise(() => {});
    mockSupabase.from.mockReturnValue(hanging);
    vi.mocked(getScopeOwnership).mockResolvedValue('never-synced');
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => expect(result.current.unverified).toBe(true));
  });

  it('says it could not check when neither copy can be read', async () => {
    offline();
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockRejectedValue(new Error('read'));
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => expect(result.current.unverified).toBe(true));
  });

  it('does not call a show never downloaded here fully checked', async () => {
    offline();
    vi.mocked(getScopeOwnership).mockResolvedValue('never-synced');
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => expect(result.current.unverified).toBe(true));
  });

  it("does not answer from another account's saved copy", async () => {
    offline();
    vi.mocked(getScopeOwnership).mockResolvedValue('foreign');
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([deviceRow('class-held')]);
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => expect(result.current.unverified).toBe(true));
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-held')).toBe(false);
  });

  it('keeps an entry this device has not sent yet when the connected read succeeds', async () => {
    mockSupabase.from.mockReturnValue(createChainableQuery({ data: [], error: null }));
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      deviceRow('class-unsent', { _syncStatus: 'pending' }),
      deviceRow('class-stale'),
    ]);
    const { result } = renderHook(() => useExistingEntries('show-offline'));
    await waitFor(() => {
      expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-unsent')).toBe(true);
    });
    // A synced device row the connected read no longer returns is stale.
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-stale')).toBe(false);
  });

  it('carries the handler stored on a filed entry (MYK9-3100)', async () => {
    mockSupabase.from.mockReturnValue(
      createChainableQuery({
        data: [
          {
            id: 'e1',
            dog_id: 'dog-1',
            class_id: 'class-1',
            registration_id: 'r1',
            entry_status: EntryStatus.ACCEPTED,
            payment_status: 'paid_online',
            handler_id: 'person-1',
            handler: 'Sam',
          },
        ],
        error: null,
      })
    );
    const { result } = renderHook(() => useExistingEntries('show-handler'));
    await waitFor(() => {
      expect(result.current.getExistingEntry('dog-1', 'class-1')).toMatchObject({
        handlerId: 'person-1',
        handler: 'Sam',
      });
    });
  });

  it('does not block class re-entry for terminal server entries', async () => {
    mockSupabase.from.mockReturnValue(
      createChainableQuery({
        data: [
          {
            id: 'withdrawn-entry',
            dog_id: 'dog-1',
            class_id: 'class-withdrawn',
            registration_id: 'registration-withdrawn',
            entry_status: EntryStatus.CANCELLED,
            payment_status: 'refunded',
          },
          {
            id: 'scratched-entry',
            dog_id: 'dog-1',
            class_id: 'class-scratched',
            registration_id: 'registration-scratched',
            entry_status: EntryStatus.SCRATCHED,
            payment_status: 'paid_online',
          },
          {
            id: 'accepted-entry',
            dog_id: 'dog-1',
            class_id: 'class-accepted',
            registration_id: 'registration-accepted',
            entry_status: EntryStatus.ACCEPTED,
            payment_status: 'paid_online',
          },
          {
            id: 'completed-entry',
            dog_id: 'dog-1',
            class_id: 'class-completed',
            registration_id: 'registration-completed',
            entry_status: EntryStatus.COMPLETED,
            payment_status: 'paid_online',
          },
          {
            id: 'pulled-entry',
            dog_id: 'dog-1',
            class_id: 'class-pulled',
            registration_id: 'registration-pulled',
            entry_status: EntryStatus.ACCEPTED,
            check_in_status: 'pulled',
            payment_status: 'paid_online',
          },
        ],
        error: null,
      })
    );

    const { result } = renderHook(() => useExistingEntries('show-1'));

    await waitFor(() => {
      expect(result.current.getExistingEntry('dog-1', 'class-accepted')).toMatchObject({
        registrationId: 'registration-accepted',
        entryStatus: EntryStatus.ACCEPTED,
      });
    });

    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-withdrawn')).toBe(false);
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-scratched')).toBe(false);
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-completed')).toBe(false);
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-pulled')).toBe(false);
    expect(result.current.getExistingEntry('dog-1', 'class-withdrawn')).toBeUndefined();
    expect(result.current.getExistingEntry('dog-1', 'class-scratched')).toBeUndefined();
    expect(result.current.getEntriesForDog('dog-1')).toHaveLength(1);
  });

  it('does not block class re-entry for withdrawn local registrations', () => {
    const registrations: ShowRegistration[] = [
      {
        id: 'registration-withdrawn',
        showId: 'show-1',
        userId: 'user-1',
        handlerId: 'handler-1',
        status: 'submitted',
        entryStatus: EntryStatus.CANCELLED,
        totalFees: 0,
        paymentStatus: 'pending',
        createdAt: new Date('2026-07-04T12:00:00.000Z'),
        updatedAt: new Date('2026-07-04T12:00:00.000Z'),
        entries: [
          {
            id: 'entry-withdrawn',
            registrationId: 'registration-withdrawn',
            dogId: 'dog-1',
            dogName: 'Scout',
            trialId: 'trial-1',
            trialName: 'Trial 1',
            handlerName: 'Handler',
            classes: [
              {
                id: 'class-entry-withdrawn',
                entryId: 'entry-withdrawn',
                classId: 'class-withdrawn',
                className: 'Novice',
                classNumber: '101',
                fee: 25,
                status: 'entered',
              },
            ],
          },
        ],
      },
      {
        id: 'registration-accepted',
        showId: 'show-1',
        userId: 'user-1',
        handlerId: 'handler-1',
        status: 'submitted',
        entryStatus: EntryStatus.ACCEPTED,
        totalFees: 0,
        paymentStatus: 'pending',
        createdAt: new Date('2026-07-04T12:00:00.000Z'),
        updatedAt: new Date('2026-07-04T12:00:00.000Z'),
        entries: [
          {
            id: 'entry-accepted',
            registrationId: 'registration-accepted',
            dogId: 'dog-1',
            dogName: 'Scout',
            trialId: 'trial-1',
            trialName: 'Trial 1',
            handlerName: 'Handler',
            classes: [
              {
                id: 'class-entry-accepted',
                entryId: 'entry-accepted',
                classId: 'class-accepted',
                className: 'Advanced',
                classNumber: '102',
                fee: 25,
                status: 'entered',
              },
            ],
          },
        ],
      },
    ];
    useShowRegistrationStore.setState({ registrations });

    const { result } = renderHook(() => useExistingEntries('show-1'));

    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-withdrawn')).toBe(false);
    expect(result.current.checkIfDogEnteredInClass('dog-1', 'class-accepted')).toBe(true);
    expect(result.current.getEntriesForDog('dog-1')).toHaveLength(1);
  });
});
