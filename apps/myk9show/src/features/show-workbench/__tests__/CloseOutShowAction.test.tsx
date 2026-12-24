import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { NO_FLAGS } from '@/features/show-closeout/flaggedPullsTestUtils';
import { CloseOutShowAction } from '../CloseOutShowAction';
import {
  clearPendingCloseNote,
  queuePendingCloseNote,
  readPendingCloseNote,
} from '../pendingCloseNotes';

const updateShowMock = vi.hoisted(() => vi.fn());
const updateTrialMock = vi.hoisted(() => vi.fn());
const updateClassMock = vi.hoisted(() => vi.fn());
const saveOpenLinesMock = vi.hoisted(() => vi.fn());
const network = vi.hoisted(() => ({ online: true }));

vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => network.online }));

vi.mock('@/services/database/showCloseNotes', () => ({
  saveClosedOpenLines: saveOpenLinesMock,
  saveReopenReason: vi.fn(),
}));

vi.mock('../ReopenShowAction', () => ({ ReopenShowAction: () => null }));

vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { updateShow: updateShowMock },
  replicatedTrialsTable: { updateTrial: updateTrialMock },
  replicatedClassesTable: { updateClass: updateClassMock },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

const baseProps = {
  show: { id: 'show-1', status: 'published' },
  trials: [
    { id: 'trial-open', status: 'in_progress' },
    { id: 'trial-completed', status: 'completed' },
    { id: 'trial-cancelled', status: 'cancelled' },
  ],
  classes: [
    { id: 'class-open', status: 'in_progress', entryCount: 2, scoredCount: 2 },
    { id: 'class-completed', status: 'completed', entryCount: 1, scoredCount: 1 },
    { id: 'class-cancelled', status: 'cancelled', entryCount: 1, scoredCount: 0 },
  ],
  entries: [],
  incidents: { reportableCount: 0, urgentCount: 0 },
  submissions: [{ status: 'sent' }],
  flaggedPulls: NO_FLAGS,
};

describe('CloseOutShowAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    clearPendingCloseNote('show-1');
    network.online = true;
    updateShowMock.mockResolvedValue('show-mutation');
    updateTrialMock.mockResolvedValue('trial-mutation');
    updateClassMock.mockResolvedValue('class-mutation');
    saveOpenLinesMock.mockResolvedValue(undefined);
  });

  it('renders the closed state without offering another mutation', () => {
    render(<CloseOutShowAction {...baseProps} show={{ id: 'show-1', status: 'completed' }} />);

    expect(screen.getByRole('heading', { name: 'Show closed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close the show' })).not.toBeInTheDocument();
  });

  // Owner decision 2026-11-27 (MYK9-2428): only a published show closes, so a reopen that
  // restores `published` always puts it back where it was.
  it.each(['draft', 'upcoming', 'in_progress', 'cancelled'])(
    'offers no close for a %s show and says when it can be closed',
    status => {
      render(<CloseOutShowAction {...baseProps} show={{ id: 'show-1', status }} />);

      expect(screen.queryByRole('button', { name: 'Close the show' })).not.toBeInTheDocument();
      expect(screen.getByText('A show can be closed once it is published.')).toBeInTheDocument();
    }
  );

  it('shows closeout concerns before confirmation', async () => {
    const { user } = render(
      <CloseOutShowAction
        {...baseProps}
        classes={[{ id: 'class-open', status: 'in_progress', entryCount: 2, scoredCount: 1 }]}
        entries={[
          {
            id: 'entry-1',
            entry_fee: 35,
            entry_status: 'scratched',
            check_in_status: 'pulled',
            payment_status: 'paid',
          },
        ]}
        incidents={{ reportableCount: 1, urgentCount: 1 }}
        submissions={[]}
      />
    );

    expect(screen.getByText('Review before closing the show')).toBeInTheDocument();
    expect(screen.getByText('1 class still has unscored entries.')).toBeInTheDocument();
    expect(
      screen.getByText('No AKC result submission has been recorded for this show.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    expect(await screen.findByRole('button', { name: 'Close anyway' })).toBeInTheDocument();
  });

  it('queues replicated closeout updates for only open hierarchy rows', async () => {
    const { toast } = await import('sonner');
    const { user } = render(<CloseOutShowAction {...baseProps} />);

    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close the show' }));

    await waitFor(() =>
      expect(updateShowMock).toHaveBeenCalledWith('show-1', {
        status: 'completed',
        closedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      })
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Show closed.'));
    expect(updateTrialMock).toHaveBeenCalledTimes(1);
    expect(updateTrialMock).toHaveBeenCalledWith('trial-open', {
      status: 'completed',
      statusBeforeClose: 'in_progress',
    });
    expect(updateClassMock).toHaveBeenCalledTimes(1);
    expect(updateClassMock).toHaveBeenCalledWith('class-open', {
      classStatus: 'completed',
      statusBeforeClose: 'in_progress',
    });
    expect(updateTrialMock.mock.invocationCallOrder[0]).toBeLessThan(
      updateShowMock.mock.invocationCallOrder[0]
    );
    expect(updateClassMock.mock.invocationCallOrder[0]).toBeLessThan(
      updateShowMock.mock.invocationCallOrder[0]
    );
  });

  it('reports a failed child cascade without closing the parent show', async () => {
    const { toast } = await import('sonner');
    updateClassMock.mockRejectedValueOnce(new Error('offline queue unavailable'));
    const { user } = render(<CloseOutShowAction {...baseProps} />);

    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close the show' }));

    expect(
      await screen.findByText(
        'Closing the show did not finish. Try again after checking your connection.'
      )
    ).toBeInTheDocument();
    expect(updateShowMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Closing the show did not finish. Please try again.');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('records what was still open, and says so when that note cannot be saved', async () => {
    const { toast } = await import('sonner');
    saveOpenLinesMock.mockRejectedValueOnce(new Error('offline'));
    const { user } = render(<CloseOutShowAction {...baseProps} entries={[]} submissions={[]} />);

    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close anyway' }));

    await waitFor(() => expect(saveOpenLinesMock).toHaveBeenCalledTimes(1));
    expect(saveOpenLinesMock).toHaveBeenCalledWith(
      'show-1',
      expect.arrayContaining([expect.objectContaining({ key: expect.any(String) })])
    );
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        'Closed on this device. The list of what was still open needs a connection, and will be sent when you are back online.'
      )
    );
    expect(toast.success).toHaveBeenCalledWith('Show closed.');
  });

  it('keeps a retryable copy of the open items until they are saved (S7)', async () => {
    saveOpenLinesMock.mockRejectedValueOnce(new Error('offline'));
    const { user } = render(<CloseOutShowAction {...baseProps} entries={[]} submissions={[]} />);
    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close anyway' }));
    await waitFor(() => expect(saveOpenLinesMock).toHaveBeenCalledTimes(1));
    expect(readPendingCloseNote('show-1')).not.toBeNull();
  });

  it('still sends the list, for this show, when the device refuses storage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    try {
      const { user } = render(<CloseOutShowAction {...baseProps} entries={[]} submissions={[]} />);
      await user.click(screen.getByRole('button', { name: 'Close the show' }));
      await user.click(await screen.findByRole('button', { name: 'Close anyway' }));
      await waitFor(() => expect(saveOpenLinesMock).toHaveBeenCalledTimes(1));
      expect(saveOpenLinesMock).toHaveBeenCalledWith(
        'show-1',
        expect.arrayContaining([expect.objectContaining({ key: expect.any(String) })])
      );
    } finally {
      setItem.mockRestore();
    }
  });

  it("never sends one show's unsent list under another show", async () => {
    queuePendingCloseNote('show-other', [{ key: 'other', count: 1 }]);
    const closed = { id: 'show-2', status: 'completed' };
    render(<CloseOutShowAction {...baseProps} show={closed} />);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(saveOpenLinesMock).not.toHaveBeenCalled();
    clearPendingCloseNote('show-other');
  });

  it('a saved list leaves no copy behind', async () => {
    const { user } = render(<CloseOutShowAction {...baseProps} entries={[]} submissions={[]} />);
    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close anyway' }));
    await waitFor(() => expect(readPendingCloseNote('show-1')).toBeNull());
  });

  it('says what waits for a connection when closing offline', async () => {
    network.online = false;
    saveOpenLinesMock.mockRejectedValue(new Error('offline'));
    const { user } = render(<CloseOutShowAction {...baseProps} />);
    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    expect(
      await screen.findByText(/You are offline. The show will close on this device/)
    ).toBeInTheDocument();
  });

  it('a closed show with an unsent list says so, and waits for a connection to send it', () => {
    network.online = false;
    queuePendingCloseNote('show-1', [{ key: 'k', count: 2 }]);
    render(<CloseOutShowAction {...baseProps} show={{ id: 'show-1', status: 'completed' }} />);
    expect(
      screen.getByText('Closed on this device, outstanding items still to send')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send now' })).toBeDisabled();
    expect(saveOpenLinesMock).not.toHaveBeenCalled();
    expect(readPendingCloseNote('show-1')).not.toBeNull();
  });

  it('sends an unsent list on its own once online, then clears the copy', async () => {
    queuePendingCloseNote('show-1', [{ key: 'k', count: 2 }]);
    render(<CloseOutShowAction {...baseProps} show={{ id: 'show-1', status: 'completed' }} />);
    await waitFor(() =>
      expect(saveOpenLinesMock).toHaveBeenCalledWith('show-1', [{ key: 'k', count: 2 }])
    );
    await waitFor(() => expect(readPendingCloseNote('show-1')).toBeNull());
    expect(
      screen.queryByText('Closed on this device, outstanding items still to send')
    ).not.toBeInTheDocument();
  });

  it('closing online sends the list once, even after the show reads as closed, with no pending banner', async () => {
    let resolveSave: () => void = () => undefined;
    saveOpenLinesMock.mockReturnValue(new Promise<void>(resolve => (resolveSave = resolve)));
    const { user, rerender } = render(<CloseOutShowAction {...baseProps} />);
    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close the show' }));
    await waitFor(() => expect(saveOpenLinesMock).toHaveBeenCalledTimes(1));
    // The replica now says completed while the first request is still in flight.
    rerender(<CloseOutShowAction {...baseProps} show={{ id: 'show-1', status: 'completed' }} />);
    expect(
      screen.queryByText('Closed on this device, outstanding items still to send')
    ).not.toBeInTheDocument();
    resolveSave();
    await waitFor(() => expect(readPendingCloseNote('show-1')).toBeNull());
    expect(saveOpenLinesMock).toHaveBeenCalledTimes(1);
  });

  it('finishes closing before the note save settles', async () => {
    const { toast } = await import('sonner');
    let finish: () => void = () => undefined;
    saveOpenLinesMock.mockReturnValue(new Promise<void>(resolve => (finish = resolve)));
    const { user } = render(<CloseOutShowAction {...baseProps} />);

    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close the show' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Show closed.'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(saveOpenLinesMock).toHaveBeenCalledTimes(1);
    // Settle it, so no send stays in flight for the next test.
    finish();
    await waitFor(() => expect(readPendingCloseNote('show-1')).toBeNull());
  });

  it('reports a failed parent closeout after child updates queue', async () => {
    const { toast } = await import('sonner');
    updateShowMock.mockRejectedValueOnce(new Error('offline queue unavailable'));
    const { user } = render(<CloseOutShowAction {...baseProps} />);

    await user.click(screen.getByRole('button', { name: 'Close the show' }));
    await user.click(await screen.findByRole('button', { name: 'Close the show' }));

    expect(
      await screen.findByText(
        'Closing the show did not finish. Try again after checking your connection.'
      )
    ).toBeInTheDocument();
    expect(updateTrialMock).toHaveBeenCalledWith('trial-open', {
      status: 'completed',
      statusBeforeClose: 'in_progress',
    });
    expect(updateClassMock).toHaveBeenCalledWith('class-open', {
      classStatus: 'completed',
      statusBeforeClose: 'in_progress',
    });
    expect(toast.error).toHaveBeenCalledWith('Closing the show did not finish. Please try again.');
    expect(toast.success).not.toHaveBeenCalled();
  });
});
