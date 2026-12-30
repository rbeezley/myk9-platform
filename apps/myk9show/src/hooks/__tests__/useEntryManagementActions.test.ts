import { act, renderHook } from '@/test/utils/testUtils';
import { STATUS_UNDO_WINDOW_MS } from '@/lib/undoToast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntryManagementActions } from '../useEntryManagementActions';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { setEntryArmband } from '@/services/database/armbands';
import { compEntry, deleteEntry, uncompEntry } from '@/services/database/entries';
import { toast } from 'sonner';
import { auditService } from '@/services/AuditService';
import { updateReplicatedCheckInStatus } from '@/services/show-day/checkInStatus';
import { fromAny } from '@total-typescript/shoehorn';

const mocks = vi.hoisted(() => ({
  setEntryArmband: vi.fn(),
  getNextArmbandForShow: vi.fn(),
  changeSecretaryEntryStatus: vi.fn(),
  showUndoToast: vi.fn(),
}));

vi.mock('@/services/database/armbands', () => ({
  setEntryArmband: mocks.setEntryArmband,
  getNextArmbandForShow: mocks.getNextArmbandForShow,
}));

vi.mock('@/services/database/entries', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/database/entries')>();
  return {
    ...actual, // real implementations for executeStatusChange, executeBulkStatusChange, executeRemoveEntry
    updateEntryStatus: vi.fn(),
    getEntriesForExport: vi.fn(),
    compEntry: vi.fn(),
    uncompEntry: vi.fn(),
    deleteEntry: vi.fn(),
  };
});

vi.mock('@/services/notifications/ccSecretary', () => ({
  resolveSecretaryCc: vi.fn(),
}));

vi.mock('@/services/secretary/entry-workflow', () => ({
  changeSecretaryEntryStatus: mocks.changeSecretaryEntryStatus,
}));

vi.mock('@/lib/undoToast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/undoToast')>()),
  showUndoToast: mocks.showUndoToast,
}));

vi.mock('@/services/show-day/checkInStatus', () => ({
  updateReplicatedCheckInStatus: vi.fn(),
}));

vi.mock('@/services/AuditService', () => ({
  auditService: {
    log: vi.fn(),
    logAction: vi.fn(),
  },
}));

vi.mock('@/services/LoggingService', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

function makeEntry(): EntryManagementEntry {
  return {
    id: 'entry-1',
    registrationId: 'registration-1',
    entryNumber: '',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'UAT Secretary Dog',
    ownerName: 'UAT Owner',
    ownerEmail: 'owner@example.test',
    handlerName: 'UAT Handler',
    classes: [],
    totalFee: 10,
    paidAmount: 0,
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-05-08T12:00:00Z'),
    lastUpdated: new Date('2026-05-08T12:00:00Z'),
  };
}

describe('useEntryManagementActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setEntryArmband.mockResolvedValue({
      data: { updated: 1, armband: '89742' },
      error: null,
    });
    vi.mocked(updateReplicatedCheckInStatus).mockResolvedValue('mutation-1');
    mocks.changeSecretaryEntryStatus.mockResolvedValue({});
  });

  /**
   * Audit finding C2. `bulkActionEligibility` says a bulk status change "must
   * never" touch a closed entry, because re-approving a scored one corrupts
   * closed results and the move-up queue. The multi-select toolbar filtered
   * before calling this handler; the registration Actions menu passed every
   * entry in the group. The rule now lives in the handler, so no caller can
   * reopen the hole.
   */
  it('never writes a status change to a closed entry, even when the caller asks it to', async () => {
    const pending = { ...makeEntry(), id: 'pending-1', entryStatus: EntryStatus.PENDING };
    const scored = { ...makeEntry(), id: 'scored-1', entryStatus: EntryStatus.COMPLETED };
    const pulled = { ...makeEntry(), id: 'pulled-1', entryStatus: EntryStatus.SCRATCHED };

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [pending, scored, pulled],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );

    await act(async () => {
      // Exactly what the registration "Accept all" menu used to send.
      await result.current.handleEnrollmentBulkStatusChange(
        ['pending-1', 'scored-1', 'pulled-1'],
        EntryStatus.ACCEPTED
      );
    });

    const written = mocks.changeSecretaryEntryStatus.mock.calls.map(
      call => (call[0] as { entry: EntryManagementEntry }).entry.id
    );
    expect(written).toEqual(['pending-1']);
  });

  it('does nothing at all when no entry in the request is eligible', async () => {
    const scored = { ...makeEntry(), id: 'scored-1', entryStatus: EntryStatus.COMPLETED };

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [scored],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );

    let outcome: boolean | undefined;
    await act(async () => {
      outcome = await result.current.handleEnrollmentBulkStatusChange(
        ['scored-1'],
        EntryStatus.ACCEPTED
      );
    });

    expect(outcome).toBe(false);
    expect(mocks.changeSecretaryEntryStatus).not.toHaveBeenCalled();
  });

  it('reports a failed status mutation so the badge can offer retry', async () => {
    mocks.changeSecretaryEntryStatus.mockRejectedValueOnce(new Error('offline write failed'));
    const entry = makeEntry();
    const setEntries = vi.fn();

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries,
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );

    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED);
    });

    expect(saved).toBe(false);
    expect(mocks.showUndoToast).not.toHaveBeenCalled();
  });

  it('marks an accepted status change as queued when offline while keeping undo on the same seam', async () => {
    const originalOnline = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const entry = makeEntry();
    const setEntries = vi.fn();

    try {
      const { result } = renderHook(() =>
        useEntryManagementActions({
          entries: [entry],
          setEntries,
          selectedShowId: 'show-1',
          setError: vi.fn(),
          user: { id: 'secretary-1' },
        })
      );

      await act(async () => {
        await result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED);
      });

      expect(mocks.changeSecretaryEntryStatus).toHaveBeenCalled();
      expect(mocks.showUndoToast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Saved on this device. It will be sent when you are back online.',
          // The decision email waits for exactly this window (MYK9-1800).
          duration: STATUS_UNDO_WINDOW_MS,
        })
      );
    } finally {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: originalOnline });
    }
  });

  it('says what happened: the toast names the dog and the class, with the shared Undo window (MYK9-1940)', async () => {
    const entry: EntryManagementEntry = {
      ...makeEntry(),
      dogName: 'Hazel',
      armbandNumber: '110',
      classes: [{ id: 'class-1', name: 'Novice A', number: '101', fee: 10, status: 'entered' }],
    };
    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );

    await act(async () => {
      await result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED);
    });

    expect(mocks.showUndoToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '#110 Hazel accepted in Novice A',
        duration: STATUS_UNDO_WINDOW_MS,
      })
    );
  });

  describe('onStood: the decision was not undone (MYK9-1800)', () => {
    async function acceptWithOnStood() {
      const onStood = vi.fn();
      const view = renderHook(
        ({ entries }: { entries: EntryManagementEntry[] }) =>
          useEntryManagementActions({
            entries,
            setEntries: vi.fn(),
            selectedShowId: 'show-1',
            setError: vi.fn(),
            user: { id: 'secretary-1' },
          }),
        { initialProps: { entries: [makeEntry()] } }
      );
      await act(async () => {
        await view.result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED, undefined, {
          onStood,
        });
      });
      const toastStood = mocks.showUndoToast.mock.calls[0]?.[0].onStood as () => void;
      return { onStood, toastStood, showEntries: view.rerender };
    }

    it('passes on the entry as it is when the Undo toast closes, armband and all', async () => {
      const { onStood, toastStood, showEntries } = await acceptWithOnStood();
      const acceptedNow = {
        ...makeEntry(),
        entryStatus: EntryStatus.ACCEPTED,
        armbandNumber: '742',
      };
      showEntries({ entries: [acceptedNow] });

      toastStood();

      expect(onStood).toHaveBeenCalledTimes(1);
      expect(onStood).toHaveBeenCalledWith(acceptedNow);
    });

    it('passes on the decision as made when the list no longer holds the entry', async () => {
      const { onStood, toastStood, showEntries } = await acceptWithOnStood();
      showEntries({ entries: [] });

      toastStood();

      expect(onStood).toHaveBeenCalledTimes(1);
      expect(onStood).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'entry-1', entryStatus: EntryStatus.ACCEPTED })
      );
    });

    it('still passes on the entry when she switched to another show before the toast closed', async () => {
      const onStood = vi.fn();
      const view = renderHook(
        ({ entries, showId }: { entries: EntryManagementEntry[]; showId: string }) =>
          useEntryManagementActions({
            entries,
            setEntries: vi.fn(),
            selectedShowId: showId,
            setError: vi.fn(),
            user: { id: 'secretary-1' },
          }),
        { initialProps: { entries: [makeEntry()], showId: 'show-1' } }
      );
      await act(async () => {
        await view.result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED, undefined, {
          onStood,
        });
      });
      const toastStood = mocks.showUndoToast.mock.calls[0]?.[0].onStood as () => void;

      view.rerender({
        entries: [{ ...makeEntry(), id: 'other-entry', showId: 'show-2' }],
        showId: 'show-2',
      });
      toastStood();

      expect(onStood).toHaveBeenCalledTimes(1);
      expect(onStood).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'entry-1',
          showId: 'show-1',
          entryStatus: EntryStatus.ACCEPTED,
        })
      );
    });

    async function acceptThen(armbandPatch?: { armband: string; dogId: string; showId: string }) {
      mocks.changeSecretaryEntryStatus.mockResolvedValue(armbandPatch ? { armbandPatch } : {});
      const onStood = vi.fn();
      const view = renderHook(
        ({ entries, showId }: { entries: EntryManagementEntry[]; showId: string }) =>
          useEntryManagementActions({
            entries,
            setEntries: vi.fn(),
            selectedShowId: showId,
            setError: vi.fn(),
            user: { id: 'secretary-1' },
          }),
        { initialProps: { entries: [makeEntry()], showId: 'show-1' } }
      );
      await act(async () => {
        await view.result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED, undefined, {
          onStood,
        });
      });
      const toastStood = mocks.showUndoToast.mock.calls[0]?.[0].onStood as () => void;
      return { onStood, toastStood, view };
    }

    it('fires once when she went to another show and back and the list is still empty', async () => {
      const { onStood, toastStood, view } = await acceptThen();
      view.rerender({ entries: [], showId: 'show-2' });
      view.rerender({ entries: [], showId: 'show-1' });

      toastStood();

      expect(onStood).toHaveBeenCalledTimes(1);
      expect(onStood).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'entry-1', showId: 'show-1' })
      );
    });

    it('carries the armband the Accept assigned in the entry it passes on', async () => {
      const { onStood, toastStood, view } = await acceptThen({
        armband: '742',
        dogId: 'dog-1',
        showId: 'show-1',
      });
      view.rerender({ entries: [], showId: 'show-2' });

      toastStood();

      expect(onStood).toHaveBeenCalledWith(
        expect.objectContaining({ armbandNumber: '742', entryStatus: EntryStatus.ACCEPTED })
      );
    });

    it('asks the toast for nothing when no caller is waiting', async () => {
      const { result } = renderHook(() =>
        useEntryManagementActions({
          entries: [makeEntry()],
          setEntries: vi.fn(),
          selectedShowId: 'show-1',
          setError: vi.fn(),
          user: { id: 'secretary-1' },
        })
      );
      await act(async () => {
        await result.current.handleStatusChange('entry-1', EntryStatus.ACCEPTED);
      });

      expect(mocks.showUndoToast.mock.calls[0]?.[0].onStood).toBeUndefined();
    });
  });

  it('Undo of a Pull restores the check-in the dog had before the Pull (MYK9-1384)', async () => {
    const checkedIn: EntryManagementEntry = {
      ...makeEntry(),
      entryStatus: EntryStatus.ACCEPTED,
      classes: [
        {
          id: 'entry-1',
          classId: 'class-1',
          name: 'Novice',
          number: '1',
          fee: 10,
          status: 'entered',
          checkInStatus: 'checked-in',
        },
      ],
    };
    const setEntries = vi.fn();
    const render = (entry: EntryManagementEntry) =>
      renderHook(
        ({ current }) =>
          useEntryManagementActions({
            entries: [current],
            setEntries,
            selectedShowId: 'show-1',
            setError: vi.fn(),
            user: { id: 'secretary-1' },
          }),
        { initialProps: { current: entry } }
      );
    const { result, rerender } = render(checkedIn);

    await act(async () => {
      await result.current.handleStatusChange('entry-1', EntryStatus.SCRATCHED);
    });
    // The Pull itself carries no restore value.
    expect(mocks.changeSecretaryEntryStatus.mock.calls[0]?.[0]).not.toHaveProperty(
      'priorCheckInStatus'
    );

    // The entry as the list now holds it: pulled.
    rerender({
      current: {
        ...checkedIn,
        entryStatus: EntryStatus.SCRATCHED,
        classes: checkedIn.classes.map(c => ({ ...c, checkInStatus: 'pulled' as const })),
      },
    });
    const onUndo = mocks.showUndoToast.mock.calls[0]?.[0].onUndo as () => void;
    await act(async () => {
      onUndo();
    });

    expect(mocks.changeSecretaryEntryStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({
        newStatus: EntryStatus.ACCEPTED,
        priorCheckInStatus: 'checked-in',
      })
    );
  });

  it('assigns secretary armbands by entry id and requested armband number', async () => {
    const entry = makeEntry();
    const setEntries = vi.fn();
    const setError = vi.fn();

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries,
        selectedShowId: 'show-1',
        setError,
        user: { id: 'secretary-1', email: 'secretary@example.test' },
      })
    );

    act(() => {
      result.current.setArmbandDialog({
        open: true,
        entry,
        value: '89742',
      });
    });

    await act(async () => {
      await result.current.handleAssignArmband();
    });

    expect(setEntryArmband).toHaveBeenCalledWith('entry-1', '89742');
    expect(setError).not.toHaveBeenCalled();

    const updater = setEntries.mock.calls[0]?.[0];
    expect(typeof updater).toBe('function');
    expect(updater([entry])).toEqual([
      {
        ...entry,
        armbandNumber: '89742',
        entryNumber: '89742',
      },
    ]);
  });

  it('drops an entry the shared delete dialog removed from local state, with no server call', () => {
    const entry = makeEntry();
    const setEntries = vi.fn();
    const setError = vi.fn();

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries,
        selectedShowId: 'show-1',
        setError,
        user: { id: 'secretary-1', email: 'secretary@example.test' },
      })
    );

    act(() => {
      result.current.handleEntryRemoved('entry-1');
    });

    // The dialog already ran soft_delete_entry; this only patches the page's list.
    expect(deleteEntry).not.toHaveBeenCalled();
    const updater = setEntries.mock.calls[0]?.[0];
    expect(typeof updater).toBe('function');
    expect(updater([entry])).toEqual([]);
  });

  it('updates inline class check-in through the replicated check-in writer', async () => {
    const cls = {
      id: 'class-1',
      name: 'Novice A',
      number: '1',
      fee: 35,
      status: 'entered' as const,
      checkInStatus: 'no-status' as const,
    };
    const entry = {
      ...makeEntry(),
      classes: [cls],
    };
    const setEntries = vi.fn();
    const setError = vi.fn();

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries,
        selectedShowId: 'show-1',
        setError,
        user: { id: 'secretary-1', email: 'secretary@example.test' },
      })
    );

    await act(async () => {
      await result.current.handleCheckInStatusChange(entry, cls, 'checked-in');
    });

    expect(updateReplicatedCheckInStatus).toHaveBeenCalledWith('entry-1', 'checked-in');
  });
  it('says a check-in was not saved when the write fails (MYK9-3778)', async () => {
    vi.mocked(updateReplicatedCheckInStatus).mockRejectedValueOnce(new Error('QuotaExceededError'));
    const toastError = vi.spyOn(toast, 'error');
    const cls = {
      id: 'class-1',
      name: 'Novice A',
      number: '1',
      fee: 35,
      status: 'entered' as const,
      checkInStatus: 'no-status' as const,
    };
    const entry = { ...makeEntry(), classes: [cls] };
    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1', email: 'secretary@example.test' },
      })
    );

    await act(async () => {
      await result.current.handleCheckInStatusChange(entry, cls, 'checked-in');
    });

    expect(toastError).toHaveBeenCalledWith('That check-in was not saved. Try again.');
  });

  it('keeps a saved check-in on screen when the audit log fails (MYK9-3792)', async () => {
    vi.mocked(auditService.log).mockRejectedValueOnce(new Error('audit failed'));
    const toastError = vi.spyOn(toast, 'error');
    toastError.mockClear();
    const cls = {
      id: 'class-1',
      name: 'Novice A',
      number: '1',
      fee: 35,
      status: 'entered' as const,
      checkInStatus: 'no-status' as const,
    };
    const entry = { ...makeEntry(), classes: [cls] };
    let entries: EntryManagementEntry[] = [entry];
    const setEntries = vi.fn((update: React.SetStateAction<EntryManagementEntry[]>) => {
      entries = typeof update === 'function' ? update(entries) : update;
    });
    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [entry],
        setEntries,
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1', email: 'secretary@example.test' },
      })
    );

    await act(async () => {
      await result.current.handleCheckInStatusChange(entry, cls, 'checked-in');
    });

    expect(entries[0]?.classes[0]?.checkInStatus).toBe('checked-in');
    expect(toastError).not.toHaveBeenCalled();
  });

  /**
   * MYK9-639. A move-up creates the destination money-neutral and leaves every
   * cent on the superseded source. A comp clicked on the destination must land
   * on the source, or the secretary waives a $0 row and the real fee stays
   * collected — the exact shape of the bug this issue is about, moved one hop.
   * This drives the REAL handler, not `moneyRootIdOf`, because the stamp only
   * helps if the handler reads it.
   */
  it('comps the entry that holds the money, not the money-neutral destination clicked', async () => {
    vi.mocked(compEntry).mockResolvedValue(fromAny({ data: null, error: null }));
    const source = {
      ...makeEntry(),
      id: 'source-1',
      totalFee: 35,
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      moneyRootEntryId: 'source-1',
    };
    const destination = {
      ...makeEntry(),
      id: 'destination-1',
      totalFee: 0,
      paymentStatus: PaymentStatus.PENDING,
      moneyRootEntryId: 'source-1',
    };

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [source, destination],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );

    await act(async () => {
      await result.current.handleCompEntry('destination-1', 'Judge error');
    });

    expect(compEntry).toHaveBeenCalledWith({ entryId: 'source-1', reason: 'Judge error' });
  });

  it('removes the comp from the same entry it was applied to', async () => {
    vi.mocked(uncompEntry).mockResolvedValue(fromAny({ data: null, error: null }));
    const destination = {
      ...makeEntry(),
      id: 'destination-1',
      totalFee: 0,
      moneyRootEntryId: 'source-1',
    };

    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [destination],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );

    await act(async () => {
      await result.current.handleUncompEntry('destination-1');
    });

    expect(uncompEntry).toHaveBeenCalledWith('source-1');
  });

  // MYK9-774: a failed device read of the show's armbands used to answer [],
  // so "Next armband" suggested the show's starting number, which another dog
  // may already wear. The read throws now; the dialog says so and suggests none.
  it('shows an error in the armband dialog when the next armband cannot be worked out', async () => {
    mocks.getNextArmbandForShow.mockRejectedValue(
      new Error('Could not read armbands on this device')
    );
    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [makeEntry()],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );
    act(() => {
      result.current.setArmbandDialog({ open: true, entry: makeEntry(), value: '' });
    });

    await act(async () => {
      await result.current.handleNextArmband();
    });

    expect(result.current.armbandDialog.value).toBe('');
    expect(result.current.armbandDialog.error).toMatch(/Couldn't work out the next armband/);
  });

  it.each([
    { label: 'drops an earlier suggestion', filledBy: 'next', expected: '' },
    { label: 'keeps a number the secretary typed', filledBy: 'typing', expected: '205' },
  ])('when the next armband cannot be worked out, it $label', async ({ filledBy, expected }) => {
    const { result } = renderHook(() =>
      useEntryManagementActions({
        entries: [makeEntry()],
        setEntries: vi.fn(),
        selectedShowId: 'show-1',
        setError: vi.fn(),
        user: { id: 'secretary-1' },
      })
    );
    act(() => {
      result.current.setArmbandDialog({ open: true, entry: makeEntry(), value: '' });
    });
    if (filledBy === 'next') {
      mocks.getNextArmbandForShow.mockResolvedValueOnce(105);
      await act(async () => {
        await result.current.handleNextArmband();
      });
      expect(result.current.armbandDialog.value).toBe('105');
    } else {
      act(() => {
        result.current.setArmbandDialog(prev => ({ ...prev, value: '205', autoFilled: false }));
      });
    }

    mocks.getNextArmbandForShow.mockRejectedValueOnce(new Error('device read failed'));
    await act(async () => {
      await result.current.handleNextArmband();
    });

    expect(result.current.armbandDialog.value).toBe(expected);
    expect(result.current.armbandDialog.error).toMatch(/Couldn't work out the next armband/);
  });
});
