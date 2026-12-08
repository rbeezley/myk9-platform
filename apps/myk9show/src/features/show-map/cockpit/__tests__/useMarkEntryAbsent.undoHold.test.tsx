/**
 * MYK9-2773, the rehearsal case end to end: the secretary marks a dog absent and rests the pointer
 * on Undo while the judge's queued score is still on its way. Syncs come and go, the score lands,
 * and only then does she press Undo. Undo must still be there, and it must keep the judge's score.
 * Real <Toaster/>, real Undo helper, real replica; only the network edges are stubbed.
 */
import { Toaster, toast } from 'sonner';
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { STATUS_UNDO_WINDOW_MS } from '@/lib/undoToast';
import { ReplicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { supabase } from '@/services/database/supabaseClient';

const h = vi.hoisted(() => ({ table: null as unknown as ReplicatedEntriesTable }));

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/services/replication', () => ({
  get replicatedEntriesTable() {
    return h.table;
  },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication/ReplicatedEntriesTable')>()),
  get replicatedEntriesTable() {
    return h.table;
  },
}));
vi.mock('@/utils/checkInTransitions', () => ({ transitionToCompleted: vi.fn() }));
vi.mock('@/hooks/useOptimisticScoring', () => ({
  useOptimisticScoring: () => ({
    submitScoreOptimistically: async ({ entryId, onSuccess, completedAt }: never) => {
      await h.table.updateEntry(entryId, {
        resultStatus: 'absent',
        result_status: 'absent',
        isScored: true,
        is_scored: true,
        scoringCompletedAt: completedAt,
        scoring_completed_at: completedAt,
      });
      (onSuccess as () => void)();
    },
  }),
}));

import { useMarkEntryAbsent } from '../useMarkEntryAbsent';

/** Sonner's delay between a toast being dismissed and its removal from the stack. */
const SONNER_REMOVAL_MS = 200;

const ROW = {
  id: 'entry-1',
  show_id: 'show-1',
  class_id: 'class-1',
  dog_id: 'dog-1',
  entry_status: 'confirmed',
  is_scored: false,
  result_status: 'pending',
  check_in_status: 'checked-in',
  version: 3,
};
const ENTRY = { entryId: 'entry-1', state: 'checked-in', queue: { armband: 102 } } as never;

function mockReadBack(data: unknown) {
  const node: Record<string, unknown> = {};
  node.select = vi.fn(() => node);
  node.eq = vi.fn(() => node);
  node.maybeSingle = vi.fn(() => Promise.resolve({ data, error: null }));
  vi.mocked(supabase.from).mockReturnValue(node as never);
}

/**
 * Time passing on the toast's clock while the Mac keeps syncing: each good download dismisses the
 * sync-failure notice, as ReplicationSyncProvider does. Real promises (the replica) keep running.
 */
async function waitOnTheToastWhileSyncing(ms: number) {
  for (let left = ms; left > 0; left -= 500) {
    act(() => {
      toast.dismiss('download-sync-failure');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(500, left));
    });
  }
}

describe('Mark absent Undo held while a score is queued (MYK9-2773)', () => {
  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    vi.mocked(supabase.from).mockReset();
    h.table = new ReplicatedEntriesTable();
    await h.table.clearCache();
    mockReadBack(ROW);
    await h.table.updateEntry('entry-1', { is_scored: false });
  });

  afterEach(async () => {
    // Sonner keeps its toasts in module state; one left there would show up in the next test's
    // Toaster with its own Undo button.
    act(() => {
      toast.dismiss();
    });
    vi.useRealTimers();
    // MYK9-2807: dismissing starts sonner's own 200 ms removal timeout, and nothing clears it when
    // the Toaster unmounts. Left to run, it fires after this file's jsdom is gone and React reads
    // `window` ("window is not defined", attributed to the last file the worker ran). Let it
    // finish while the page still exists.
    // Sonner starts the dismissal on an animation frame, and an async `act` holds the resulting
    // update back until it resolves, so flush the dismissal first and only then wait out removal.
    await act(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))));
    await act(() => new Promise(resolve => setTimeout(resolve, SONNER_REMOVAL_MS + 100)));
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  /**
   * The toast's clock (an interval on `performance.now()`) and sonner's animation frames run on
   * fake time from before Absent is pressed, so the clock is under test from its first tick. The
   * replica's and sonner's timeouts stay real, so writes and unmounts happen as they would.
   */
  function useToastClockFakeTime() {
    vi.useFakeTimers({
      toFake: [
        'setInterval',
        'clearInterval',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    });
  }

  async function markJuniAbsent() {
    render(<Toaster />);
    const { result } = renderHook(() =>
      useMarkEntryAbsent({ classId: 'class-1', className: 'Exterior Excellent' })
    );
    act(() => result.current.request(ENTRY));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect((await h.table.getEntryById('entry-1'))?.resultStatus).toBe('absent');
    return undo;
  }

  it('closes Undo after the window when nobody points at it (control)', async () => {
    useToastClockFakeTime();
    const undo = await markJuniAbsent();

    await waitOnTheToastWhileSyncing(STATUS_UNDO_WINDOW_MS + 500);

    await waitFor(() => expect(undo).not.toBeInTheDocument());
  });

  it('keeps Undo under the pointer until the score lands, then keeps the score', async () => {
    useToastClockFakeTime();
    const undo = await markJuniAbsent();
    fireEvent.mouseEnter(undo.closest('[data-sonner-toaster]')!);

    // The phone is still offline: several windows' worth of waiting.
    await waitOnTheToastWhileSyncing(STATUS_UNDO_WINDOW_MS * 3);
    // Real time for a closing toast to unmount (sonner's 200ms), had the hold failed.
    await act(() => new Promise(resolve => setTimeout(resolve, 500)));
    expect(screen.getByRole('button', { name: 'Undo' })).toBe(undo);
    expect(undo.closest('[data-sonner-toast]')).toHaveAttribute('data-removed', 'false');

    vi.useRealTimers();

    // The phone comes back and its Qualified score, saved after the Absent, reaches the Mac.
    await h.table.updateEntry('entry-1', {
      resultStatus: 'qualified',
      result_status: 'qualified',
      isScored: true,
      is_scored: true,
      searchTimeSeconds: 61,
      search_time_seconds: 61,
      scoringCompletedAt: '2099-01-01T00:00:05.000Z',
      scoring_completed_at: '2099-01-01T00:00:05.000Z',
    });

    fireEvent.click(undo);

    expect(await screen.findByText('Changed by someone else — not undone')).toBeInTheDocument();
    const stored = await h.table.getEntryById('entry-1');
    expect(stored?.resultStatus).toBe('qualified');
    expect(stored?.searchTimeSeconds).toBe(61);
  });
});
