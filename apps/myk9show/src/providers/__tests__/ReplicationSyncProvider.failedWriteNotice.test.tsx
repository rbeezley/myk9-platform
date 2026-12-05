import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@/test/utils/testUtils';
import { Toaster, toast } from 'sonner';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';

// MYK9-2359: the failed-write notice has to survive a refused Try again or Discard on the REAL
// toaster. The unit tests in ReplicationSyncProvider.listener.test.tsx mount the buttons outside
// sonner, so they cannot see sonner closing the notice itself.

vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/hooks/useStoreSubscriptions', () => ({
  useStoreSubscriptions: () => undefined,
}));

const { retryFailedMutationMock, discardFailedMutationMock } = vi.hoisted(() => ({
  retryFailedMutationMock: vi.fn(),
  discardFailedMutationMock: vi.fn(),
}));

vi.mock(import('@myk9/replication'), async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    MutationManager: class {
      rowRefetchers = { register: () => () => undefined };
      discardReverters = { register: () => () => undefined };
      uploadPendingMutations = vi.fn().mockResolvedValue([]);
      getPendingCount = vi.fn().mockResolvedValue(0);
      getFailedMutations = vi.fn().mockResolvedValue([]);
      retryFailedMutation = retryFailedMutationMock;
      discardFailedMutation = discardFailedMutationMock;
    } as unknown as typeof actual.MutationManager,
  };
});

import { ReplicationSyncProvider } from '../ReplicationSyncProvider';

// Past sonner's exit animation and removal timer (200ms) with room to spare.
const PAST_SONNER_EXIT_MS = 2000;

async function mountNotice() {
  render(
    <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
      <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
        <Toaster />
      </ReplicationSyncProvider>
    </NetworkStatusTestProvider>
  );
  await act(async () => {
    window.dispatchEvent(
      new CustomEvent('replication:sync-failed', {
        detail: {
          count: 1,
          mutations: [
            {
              id: 'mut-notice-1',
              tableName: 'shows',
              operation: 'INSERT',
              error: "new row violates row-level security policy for table 'shows'",
            },
          ],
          message: '',
        },
      })
    );
    // Sonner shows a new notice a tick after it is queued.
    await vi.advanceTimersByTimeAsync(100);
  });
}

async function clickAndLetSonnerExit(name: 'Try again' | 'Discard') {
  await act(async () => {
    screen.getByRole('button', { name }).click();
    await vi.advanceTimersByTimeAsync(100);
  });
  // Sonner starts its 200ms removal timer only after React has rendered the dismissal, so the
  // exit needs a second act step to run to the end.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(PAST_SONNER_EXIT_MS);
  });
}

describe('ReplicationSyncProvider: the failed-write notice on the real toaster (MYK9-2359)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    retryFailedMutationMock.mockReset();
    discardFailedMutationMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    toast.dismiss();
    vi.useRealTimers();
  });

  it('stays on screen with both buttons after a Try again that fails', async () => {
    retryFailedMutationMock.mockRejectedValue(new Error('no live session'));
    await mountNotice();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();

    await clickAndLetSonnerExit('Try again');

    expect(retryFailedMutationMock).toHaveBeenCalledWith('mut-notice-1', expect.any(AbortSignal));
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
  });

  it('stays on screen with both buttons after a Discard that fails', async () => {
    discardFailedMutationMock.mockRejectedValue(new Error('queue owner mismatch'));
    await mountNotice();

    await clickAndLetSonnerExit('Discard');

    expect(discardFailedMutationMock).toHaveBeenCalledWith('mut-notice-1');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
  });
});
