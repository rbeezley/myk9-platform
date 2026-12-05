import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement } from 'react';
import { act, render } from '@/test/utils/testUtils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';

// Keep the provider's module-load side effects quiet. We only care about the
// `replication:sync-failed` listener wiring, so stub the heavy dependencies.
vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock('@/hooks/useStoreSubscriptions', () => ({
  useStoreSubscriptions: () => undefined,
}));

const { retryFailedMutationMock, discardFailedMutationMock, getFailedMutationsMock } = vi.hoisted(
  () => ({
    retryFailedMutationMock: vi.fn().mockResolvedValue(undefined),
    discardFailedMutationMock: vi.fn().mockResolvedValue('discarded'),
    getFailedMutationsMock: vi.fn().mockResolvedValue([]),
  })
);

vi.mock(import('@myk9/replication'), async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    MutationManager: class {
      rowRefetchers = { register: () => () => undefined };
      discardReverters = { register: () => () => undefined };
      uploadPendingMutations = vi.fn().mockResolvedValue([]);
      getPendingCount = vi.fn().mockResolvedValue(0);
      getFailedMutations = getFailedMutationsMock;
      retryFailedMutation = retryFailedMutationMock;
      discardFailedMutation = discardFailedMutationMock;
    } as unknown as typeof actual.MutationManager,
  };
});

import { ReplicationSyncProvider } from '../ReplicationSyncProvider';
import { toast } from 'sonner';

type ToastOptions = {
  id?: string;
  duration?: number;
  // The notice's buttons are elements the provider owns (ToastButton), so it decides when to close.
  action?: ReactElement<{ onClick: () => void; children: string }>;
  cancel?: ReactElement<{ onClick: () => void; children: string }>;
};

function renderProvider() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NetworkStatusTestProvider
        value={{
          isOnline: true,
          quality: null,
        }}
      >
        <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
          <div />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    </QueryClientProvider>
  );
}

function dispatchSyncFailed() {
  window.dispatchEvent(
    new CustomEvent('replication:sync-failed', {
      detail: {
        count: 1,
        mutations: [
          {
            id: 'mut-1',
            tableName: 'shows',
            operation: 'INSERT',
            error: "new row violates row-level security policy for table 'shows'",
          },
        ],
        message: '',
      },
    })
  );
}

describe('ReplicationSyncProvider — replication:sync-failed listener', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.dismiss).mockClear();
    retryFailedMutationMock.mockClear();
    discardFailedMutationMock.mockClear();
  });

  it('surfaces a persistent toast with Retry/Discard when a sync-failed event fires', () => {
    renderProvider();

    act(() => {
      dispatchSyncFailed();
    });

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "We couldn't create this show. Try again or discard this change.",
      expect.objectContaining({
        description: expect.objectContaining({
          props: { reason: "You don't have permission to change this show." },
        }),
        duration: Infinity,
        action: expect.objectContaining({
          props: expect.objectContaining({ children: 'Try again' }),
        }),
        cancel: expect.objectContaining({
          props: expect.objectContaining({ children: 'Discard' }),
        }),
      })
    );
  });

  // MYK9-2011 (owner decision 6): a refused score lives on the Scores not sent list, which names
  // the dog and the score. The per-change toast named neither and offered a Discard that did not.
  it('leaves a refused score to the Scores not sent list instead of a per-change toast', () => {
    renderProvider();

    act(() => {
      window.dispatchEvent(
        new CustomEvent('replication:sync-failed', {
          detail: {
            count: 1,
            mutations: [
              {
                id: 'score-mut-1',
                tableName: 'entries',
                operation: 'UPDATE',
                error: 'Non-retryable error: not authorized to score this class',
                failureKind: 'authorization',
                rpc: {
                  name: 'ringside_update_entry',
                  fields: { result_status: 'qualified', is_scored: true },
                },
              },
            ],
            message: '',
          },
        })
      );
    });

    expect(toast.error).not.toHaveBeenCalled();
    expect(retryFailedMutationMock).not.toHaveBeenCalled();
  });

  it('keeps unrelated failures retryable when a batch also contains a score authorization failure', () => {
    renderProvider();

    act(() => {
      window.dispatchEvent(
        new CustomEvent('replication:sync-failed', {
          detail: {
            count: 2,
            mutations: [
              {
                id: 'score-mut-1',
                tableName: 'entries',
                operation: 'UPDATE',
                failureKind: 'authorization',
                rpc: {
                  name: 'ringside_update_entry',
                  fields: { scoring_completed_at: '2026-07-24T12:00:00Z' },
                },
              },
              {
                id: 'show-mut-1',
                tableName: 'shows',
                operation: 'UPDATE',
                error: 'Max retries exceeded: timeout',
                failureKind: 'max-retries',
              },
            ],
            message: '',
          },
        })
      );
    });

    const calls = vi.mocked(toast.error).mock.calls;
    expect(calls).toHaveLength(2);
    const authorizationCall = calls.find(([message]) =>
      String(message).startsWith('Score not saved')
    );
    const retryableCall = calls.find(([message]) =>
      String(message).startsWith("We couldn't update this show")
    );
    expect((authorizationCall?.[1] as ToastOptions).action?.props.children).toBe(
      'Try again after access is fixed'
    );
    expect((retryableCall?.[1] as ToastOptions).action?.props.children).toBe('Try again');

    act(() => {
      (retryableCall?.[1] as ToastOptions).action?.props.onClick();
    });
    expect(retryFailedMutationMock).toHaveBeenCalledWith('show-mut-1', expect.any(AbortSignal));
    expect(retryFailedMutationMock).not.toHaveBeenCalledWith('score-mut-1', expect.anything());
  });

  it('uses distinct fallback toast IDs when split failures have no mutation IDs', () => {
    renderProvider();

    act(() => {
      window.dispatchEvent(
        new CustomEvent('replication:sync-failed', {
          detail: {
            count: 2,
            mutations: [
              {
                tableName: 'entries',
                operation: 'UPDATE',
                failureKind: 'authorization',
                rpc: {
                  name: 'ringside_update_entry',
                  fields: { result_status: 'qualified' },
                },
              },
              {
                tableName: 'shows',
                operation: 'UPDATE',
                failureKind: 'max-retries',
              },
            ],
            message: '',
          },
        })
      );
    });

    const ids = vi
      .mocked(toast.error)
      .mock.calls.map(([, options]) => (options as ToastOptions).id);
    expect(ids).toEqual(['sync-failed:authorization:unknown', 'sync-failed:other:unknown']);
  });

  it('caps failed-sync toasts so repeated failures do not stack endlessly', () => {
    renderProvider();

    act(() => {
      for (const id of ['mut-1', 'mut-2', 'mut-3', 'mut-4']) {
        window.dispatchEvent(
          new CustomEvent('replication:sync-failed', {
            detail: {
              count: 1,
              mutations: [{ id, tableName: 'entries', operation: 'UPDATE', error: 'timeout' }],
              message: '',
            },
          })
        );
      }
    });

    expect(toast.dismiss).toHaveBeenCalledWith('sync-failed:mut-1');
  });

  it('Retry re-queues the failed mutations and dismisses the toast once they are queued', async () => {
    renderProvider();

    act(() => {
      dispatchSyncFailed();
    });

    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as ToastOptions;
    act(() => {
      options.action!.props.onClick();
    });

    // The notice stays until the action has worked (MYK9-2359).
    expect(toast.dismiss).not.toHaveBeenCalled();
    expect(retryFailedMutationMock).toHaveBeenCalledWith('mut-1', expect.any(AbortSignal));
    await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith('sync-failed:mut-1'));
  });

  it('Discard tells the header at once, not at the next poll', async () => {
    const heard = vi.fn();
    window.addEventListener('replication:unsent-changed', heard);
    renderProvider();

    act(() => {
      dispatchSyncFailed();
    });

    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as ToastOptions;
    act(() => {
      options.cancel!.props.onClick();
    });

    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    window.removeEventListener('replication:unsent-changed', heard);
  });

  it('Discard removes the failed mutations and dismisses the toast once they are gone', async () => {
    renderProvider();

    act(() => {
      dispatchSyncFailed();
    });

    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as ToastOptions;
    act(() => {
      options.cancel!.props.onClick();
    });

    expect(discardFailedMutationMock).toHaveBeenCalledWith('mut-1');
    expect(retryFailedMutationMock).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith('sync-failed:mut-1'));
  });

  describe('a notice that groups three writes (MYK9-2359)', () => {
    function dispatchThreeFailed() {
      window.dispatchEvent(
        new CustomEvent('replication:sync-failed', {
          detail: {
            count: 3,
            mutations: ['mut-1', 'mut-2', 'mut-3'].map(id => ({
              id,
              tableName: 'shows',
              operation: 'INSERT',
              error: 'network timeout',
            })),
            message: '',
          },
        })
      );
    }

    /** The notice as last shown under a toast id. */
    function noticeFor(toastId: string) {
      const call = vi
        .mocked(toast.error)
        .mock.calls.filter(([, options]) => (options as ToastOptions)?.id === toastId)
        .at(-1);
      return { title: call?.[0], options: call?.[1] as ToastOptions };
    }
    const lastNotice = () => noticeFor('sync-failed:mut-1');

    it('after one Try again works, the notice counts and discards only the other two', async () => {
      retryFailedMutationMock
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('offline'));
      renderProvider();
      act(() => {
        dispatchThreeFailed();
      });
      expect(lastNotice().title).toMatch(/3 changes/);

      await act(async () => {
        lastNotice().options.action!.props.onClick();
      });
      // mut-1 is back in the queue, so the two left are re-keyed to the first of them.
      await vi.waitFor(() => expect(noticeFor('sync-failed:mut-2').title).toMatch(/2 changes/));

      await act(async () => {
        noticeFor('sync-failed:mut-2').options.cancel!.props.onClick();
      });
      await vi.waitFor(() => expect(discardFailedMutationMock).toHaveBeenCalledTimes(2));
      expect(discardFailedMutationMock).toHaveBeenCalledWith('mut-2');
      expect(discardFailedMutationMock).toHaveBeenCalledWith('mut-3');
      expect(discardFailedMutationMock).not.toHaveBeenCalledWith('mut-1');
    });

    it('a requeued write that fails again gets its own notice and leaves the narrowed one alone', async () => {
      retryFailedMutationMock
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('offline'));
      renderProvider();
      act(() => {
        dispatchThreeFailed();
      });
      await act(async () => {
        lastNotice().options.action!.props.onClick();
      });
      // mut-1 went back to the queue, so the two left are re-keyed to the first of them.
      await vi.waitFor(() => expect(noticeFor('sync-failed:mut-2').title).toMatch(/2 changes/));
      expect(toast.dismiss).toHaveBeenCalledWith('sync-failed:mut-1');
      vi.mocked(toast.error).mockClear();

      act(() => {
        dispatchSyncFailed(); // mut-1 failed again
      });
      expect(noticeFor('sync-failed:mut-1').options).toBeDefined();

      // mut-1 has a notice of its own, and its Discard acts on mut-1 alone.
      await act(async () => {
        noticeFor('sync-failed:mut-1').options.cancel!.props.onClick();
      });
      await vi.waitFor(() => expect(discardFailedMutationMock).toHaveBeenCalledTimes(1));
      expect(discardFailedMutationMock).toHaveBeenCalledWith('mut-1');
      // The narrowed notice was not replaced: nothing re-shows it under its own id.
      expect(
        vi
          .mocked(toast.error)
          .mock.calls.some(([, o]) => (o as ToastOptions)?.id === 'sync-failed:mut-2')
      ).toBe(false);
      expect(toast.dismiss).not.toHaveBeenCalledWith('sync-failed:mut-2');
    });

    it('after one Discard works, a later Try again acts on only the other two', async () => {
      discardFailedMutationMock
        .mockRejectedValueOnce(new Error('db'))
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('db'));
      renderProvider();
      act(() => {
        dispatchThreeFailed();
      });

      await act(async () => {
        lastNotice().options.cancel!.props.onClick();
      });
      await vi.waitFor(() => expect(lastNotice().title).toMatch(/2 changes/));

      await act(async () => {
        lastNotice().options.action!.props.onClick();
      });
      await vi.waitFor(() => expect(retryFailedMutationMock).toHaveBeenCalledTimes(2));
      expect(retryFailedMutationMock).toHaveBeenCalledWith('mut-1', expect.any(AbortSignal));
      expect(retryFailedMutationMock).toHaveBeenCalledWith('mut-3', expect.any(AbortSignal));
      expect(retryFailedMutationMock).not.toHaveBeenCalledWith('mut-2', expect.anything());
    });
  });

  it('Try again is off while it runs but Discard stays on, and Try again comes back if it fails (MYK9-2359, MYK9-2609)', async () => {
    let failRetry: (err: Error) => void = () => {};
    retryFailedMutationMock.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          failRetry = reject;
        })
    );
    renderProvider();
    act(() => {
      dispatchSyncFailed();
    });
    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as ToastOptions;
    const notice = render(
      <>
        {options.action}
        {options.cancel}
      </>
    );
    const tryAgain = notice.getByRole('button', { name: 'Try again' }) as HTMLButtonElement;
    const discard = notice.getByRole('button', { name: 'Discard' }) as HTMLButtonElement;
    expect(tryAgain.disabled).toBe(false);
    expect(discard.disabled).toBe(false);

    act(() => {
      tryAgain.click();
    });
    expect(tryAgain.disabled).toBe(true);
    // MYK9-2609: a pending Try again never holds Discard.
    expect(discard.disabled).toBe(false);

    await act(async () => {
      failRetry(new Error('offline'));
    });
    await vi.waitFor(() => expect(tryAgain.disabled).toBe(false));
    expect(discard.disabled).toBe(false);
    expect(toast.dismiss).not.toHaveBeenCalledWith('sync-failed:mut-1');
  });

  it('Discard pressed during a stalled Try again cancels it and closes the notice (MYK9-2609)', async () => {
    let retrySignal: AbortSignal | undefined;
    retryFailedMutationMock.mockImplementationOnce(
      (_id: string, signal: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          retrySignal = signal;
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        })
    );
    renderProvider();
    act(() => {
      dispatchSyncFailed();
    });
    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as ToastOptions;
    const notice = render(
      <>
        {options.action}
        {options.cancel}
      </>
    );
    const tryAgain = notice.getByRole('button', { name: 'Try again' }) as HTMLButtonElement;
    const discard = notice.getByRole('button', { name: 'Discard' }) as HTMLButtonElement;

    act(() => {
      tryAgain.click();
    });
    await act(async () => {
      discard.click();
    });

    await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith('sync-failed:mut-1'));
    expect(retrySignal?.aborted).toBe(true);
    expect(discardFailedMutationMock).toHaveBeenCalledWith('mut-1');
    // The cancelled Try again leaves the notice to Discard: no "can't reach" message.
    expect(vi.mocked(toast.error)).toHaveBeenCalledTimes(1);
    expect(tryAgain.disabled).toBe(false);
  });

  it('a Discard that fails keeps the notice open (MYK9-2359)', async () => {
    discardFailedMutationMock.mockRejectedValueOnce(new Error('db'));
    renderProvider();

    act(() => {
      dispatchSyncFailed();
    });

    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as ToastOptions;
    act(() => {
      options.cancel!.props.onClick();
    });

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('could not be discarded'), {
        id: 'sync-failed:mut-1:why',
      })
    );
    expect(toast.dismiss).not.toHaveBeenCalledWith('sync-failed:mut-1');
  });

  it('removes the listener on unmount so late events do not toast', () => {
    const { unmount } = renderProvider();
    unmount();

    act(() => {
      dispatchSyncFailed();
    });

    expect(toast.error).not.toHaveBeenCalled();
  });
});
