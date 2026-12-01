import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { captureCsvDownload } from '@/test/utils/csvDownload';
import { ShowBulkActionsBar } from './ShowBulkActionsBar';
import { updateShow } from '@/services/database/shows';
import { deleteShowRecord as deleteShow } from '@/services/showDeletion';
import { notifications } from '@/lib/notifications';
import { replicatedShowsTable } from '@/services/replication';
import type { EnhancedShow } from '@/hooks/useBrowseShowsData';

vi.mock('@/services/database/shows', () => ({
  updateShow: vi.fn().mockResolvedValue({ data: {}, error: null }),
}));

vi.mock('@/services/showDeletion', () => ({
  deleteShowRecord: vi.fn().mockResolvedValue({ data: {}, error: null }),
}));

// A tiny stand-in for the show store that really applies setState, so the test
// asserts the OUTCOME (the show is gone from the local copy), not a call.
const showStoreState = vi.hoisted(() => ({
  current: { shows: [] as { id: string }[], selectedShowId: '' },
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: {
    getState: () => showStoreState.current,
    setState: (update: unknown) => {
      const patch =
        typeof update === 'function'
          ? (update as (s: typeof showStoreState.current) => object)(showStoreState.current)
          : update;
      showStoreState.current = { ...showStoreState.current, ...(patch as object) };
    },
  },
}));

// The shared delete dialog reads its counts from delete_preview; nothing blocks here.
vi.mock('@/features/delete/deletePreview', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/delete/deletePreview')>()),
  fetchDeletePreview: vi.fn().mockResolvedValue({
    trials: 1,
    classes: 2,
    entries: 3,
    shows: 0,
    dogs: 0,
    paid: 0,
    scored: 0,
    blocking: 0,
  }),
}));

// Nothing queued in these tests: the queue itself is covered by deleteUnsyncedWork's own test.
vi.mock('@/features/delete/deleteUnsyncedWork', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/delete/deleteUnsyncedWork')>()),
  deviceHasUnsavedWork: vi.fn().mockResolvedValue({ total: 0, failed: 0 }),
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

function makeShow(id: string, name: string, status = 'draft'): EnhancedShow {
  return {
    id,
    name,
    organization: 'AKC',
    startDate: '2026-07-01',
    endDate: '2026-07-02',
    location: 'Fairgrounds',
    status,
  } as EnhancedShow;
}

const shows = [makeShow('show-1', 'Summer Classic'), makeShow('show-2', 'Fall Trial')];

const deleteRowsIfClean = vi.hoisted(() => vi.fn());

describe('ShowBulkActionsBar', () => {
  const onClearSelection = vi.fn();
  const onBulkComplete = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(replicatedShowsTable, 'deleteRowsIfClean').mockImplementation(deleteRowsIfClean);
    showStoreState.current = {
      shows: [{ id: 'show-1' }, { id: 'show-2' }],
      selectedShowId: '',
    };
    // Atomic replica purge: every id is clean, so every id is deleted.
    deleteRowsIfClean.mockImplementation(async (ids: Iterable<string>) => ({
      deleted: [...ids],
      kept: [],
    }));
    vi.mocked(updateShow).mockResolvedValue({ data: {}, error: null } as Awaited<
      ReturnType<typeof updateShow>
    >);
    vi.mocked(deleteShow).mockResolvedValue({ data: {}, error: null } as Awaited<
      ReturnType<typeof deleteShow>
    >);
  });

  function renderBar() {
    return render(
      <ShowBulkActionsBar
        selectedShows={shows}
        onClearSelection={onClearSelection}
        onBulkComplete={onBulkComplete}
      />
    );
  }

  function bulkBar() {
    return screen.getByRole('toolbar', { name: /bulk actions/i });
  }

  function dialog() {
    return screen.getByRole('alertdialog');
  }

  /** Opens the shared delete dialog and presses Delete once the counts are in. */
  async function confirmBulkDelete(user: ReturnType<typeof userEvent.setup>) {
    await user.click(within(bulkBar()).getByRole('button', { name: /^delete$/i }));
    const confirm = within(
      await screen.findByRole('alertdialog', { name: 'Delete 2 shows?' })
    ).getByRole('button', { name: 'Delete 2 shows' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);
  }

  it('Export downloads the CSV on the press, with no confirm step (MYK9-1793)', async () => {
    const download = captureCsvDownload();
    const user = userEvent.setup();
    renderBar();

    try {
      await user.click(within(bulkBar()).getByRole('button', { name: /^export$/i }));

      const csv = download.csv();
      expect(csv).toContain('Name,Organization,Start Date,End Date,Location,Status');
      expect(csv.split('\n')).toHaveLength(3);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(onBulkComplete).toHaveBeenCalledTimes(1);
    } finally {
      download.restore();
    }
  });

  it('bulk status change persists a DB-valid status for every selected show', async () => {
    const user = userEvent.setup();
    renderBar();

    // The bar's own "Mark cancelled" button and the dialog's confirm button
    // share the same accessible name, so each click is scoped to its own
    // container rather than the destructive-click-picks-another-row trap
    // (docs/lessons/README.md#confirm-click-destructive).
    await user.click(within(bulkBar()).getByRole('button', { name: /mark cancelled/i }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /mark cancelled/i })
    );

    await waitFor(() => {
      expect(updateShow).toHaveBeenCalledWith('show-1', { status: 'cancelled' });
      expect(updateShow).toHaveBeenCalledWith('show-2', { status: 'cancelled' });
    });
    expect(onBulkComplete).toHaveBeenCalledTimes(1);
  });

  const REOPEN = 'Reopen a closed show with Reopen show on its Results tab first.';

  function renderSelection(selectedShows: EnhancedShow[]) {
    return render(
      <ShowBulkActionsBar
        selectedShows={selectedShows}
        onClearSelection={onClearSelection}
        onBulkComplete={onBulkComplete}
      />
    );
  }

  it('skips a closed show in a mixed selection and says so (MYK9-2526)', async () => {
    const user = userEvent.setup();
    renderSelection([makeShow('show-1', 'Summer Classic'), makeShow('show-2', 'Old', 'completed')]);

    await user.click(within(bulkBar()).getByRole('button', { name: /mark cancelled/i }));
    const dlg = await screen.findByRole('dialog');
    expect(dlg).toHaveTextContent('Mark Cancelled for 1 show?');
    expect(dlg).toHaveTextContent(`1 closed show will be left as it is. ${REOPEN}`);
    await user.click(within(dlg).getByRole('button', { name: /mark cancelled/i }));

    await waitFor(() => expect(updateShow).toHaveBeenCalledWith('show-1', { status: 'cancelled' }));
    expect(updateShow).not.toHaveBeenCalledWith('show-2', expect.anything());
    expect(updateShow).toHaveBeenCalledTimes(1);
    expect(notifications.info).toHaveBeenCalledWith(`1 closed show was left as it is. ${REOPEN}`);
    expect(onBulkComplete).toHaveBeenCalledTimes(1);
  });

  it('words several closed shows in the plural, future in the dialog and past in the toast', async () => {
    const user = userEvent.setup();
    renderSelection([
      makeShow('show-1', 'A'),
      makeShow('show-2', 'B'),
      makeShow('show-3', 'C'),
      makeShow('show-4', 'Old 1', 'completed'),
      makeShow('show-5', 'Old 2', 'completed'),
    ]);

    await user.click(within(bulkBar()).getByRole('button', { name: /mark cancelled/i }));
    const dlg = await screen.findByRole('dialog');
    expect(dlg).toHaveTextContent('Mark Cancelled for 3 shows?');
    expect(dlg).toHaveTextContent(`2 closed shows will be left as they are. ${REOPEN}`);
    await user.click(within(dlg).getByRole('button', { name: /mark cancelled/i }));

    await waitFor(() =>
      expect(notifications.info).toHaveBeenCalledWith(
        `2 closed shows were left as they are. ${REOPEN}`
      )
    );
  });

  it('tells her about both a partial failure and the skipped closed show', async () => {
    vi.mocked(updateShow).mockImplementation(
      async id =>
        (id === 'show-2'
          ? { data: null, error: new Error('RLS rejected') }
          : { data: {}, error: null }) as Awaited<ReturnType<typeof updateShow>>
    );
    const user = userEvent.setup();
    renderSelection([
      makeShow('show-1', 'A'),
      makeShow('show-2', 'B'),
      makeShow('show-3', 'Old', 'completed'),
    ]);

    await user.click(within(bulkBar()).getByRole('button', { name: /mark cancelled/i }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /mark cancelled/i })
    );

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        "We couldn't change 1 of 2 shows.",
        expect.objectContaining({ description: expect.stringContaining('The other shows') })
      )
    );
    expect(notifications.info).toHaveBeenCalledWith(`1 closed show was left as it is. ${REOPEN}`);
    expect(updateShow).not.toHaveBeenCalledWith('show-3', expect.anything());
    expect(onBulkComplete).toHaveBeenCalledTimes(1);
  });

  it('opens no confirm when every selected show is closed (MYK9-2526)', async () => {
    const user = userEvent.setup();
    renderSelection([makeShow('show-2', 'Old', 'completed')]);

    await user.click(within(bulkBar()).getByRole('button', { name: /mark cancelled/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(notifications.info).toHaveBeenCalledWith(`1 closed show was left as it is. ${REOPEN}`);
    expect(updateShow).not.toHaveBeenCalled();
  });

  it('closes the dialog with the closed-show note, not an error, if the selection turns all-closed', async () => {
    const user = userEvent.setup();
    const view = renderSelection([makeShow('show-1', 'A')]);

    await user.click(within(bulkBar()).getByRole('button', { name: /mark cancelled/i }));
    const dlg = await screen.findByRole('dialog');
    view.rerender(
      <ShowBulkActionsBar
        selectedShows={[makeShow('show-1', 'A', 'completed')]}
        onClearSelection={onClearSelection}
        onBulkComplete={onBulkComplete}
      />
    );
    await user.click(within(dlg).getByRole('button', { name: /mark cancelled/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(updateShow).not.toHaveBeenCalled();
    expect(notifications.info).toHaveBeenCalledWith(`1 closed show was left as it is. ${REOPEN}`);
    expect(screen.queryByText(/couldn't change/i)).not.toBeInTheDocument();
  });

  it('offers no way to mark shows completed: only the Close step does (MYK9-1945)', () => {
    renderBar();

    expect(within(bulkBar()).queryByRole('button', { name: /complete/i })).not.toBeInTheDocument();
    expect(updateShow).not.toHaveBeenCalled();
  });

  it('bulk delete soft-deletes every selected show', async () => {
    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    await waitFor(() => {
      expect(deleteShow).toHaveBeenCalledWith('show-1', undefined, { override: false });
      expect(deleteShow).toHaveBeenCalledWith('show-2', undefined, { override: false });
    });
    await waitFor(() => expect(onBulkComplete).toHaveBeenCalledTimes(1));
  });

  it('drops every deleted show from the local copy, closes the dialog and refreshes', async () => {
    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    // The server soft-deleted them; the replica never delivers that, so each
    // must be purged locally or it stays in the list until a full sync.
    await waitFor(() => expect(showStoreState.current.shows).toEqual([]));
    const purgedIds = deleteRowsIfClean.mock.calls.flatMap(([ids]) => [...ids]);
    expect(purgedIds.sort()).toEqual(['show-1', 'show-2']);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText(/failed to delete/i)).not.toBeInTheDocument();
    expect(onBulkComplete).toHaveBeenCalledTimes(1);
  });

  it('closes the dialog and purges the show when the server reports it already deleted', async () => {
    // writes.deleteShow reports "Show not found" as a success (see its test).
    vi.mocked(deleteShow).mockResolvedValue({
      data: { id: 'show-1' },
      error: null,
      alreadyDeleted: true,
    } as unknown as Awaited<ReturnType<typeof deleteShow>>);

    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    await waitFor(() =>
      expect(showStoreState.current.shows.map(show => show.id)).not.toContain('show-1')
    );
    expect(deleteRowsIfClean.mock.calls.flatMap(([ids]) => [...ids])).toContain('show-1');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText(/failed to delete/i)).not.toBeInTheDocument();
    expect(onBulkComplete).toHaveBeenCalledTimes(1);
  });

  it('names the shows the user may not delete and keeps them listed on Permission denied', async () => {
    vi.mocked(deleteShow).mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Permission denied'), { code: '42501' }),
    } as unknown as Awaited<ReturnType<typeof deleteShow>>);

    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      "Summer Classic: You don't have permission to delete this show."
    );
    expect(deleteRowsIfClean).not.toHaveBeenCalled();
    expect(showStoreState.current.shows).toHaveLength(2);
    expect(onBulkComplete).not.toHaveBeenCalled();
  });

  it('tells the user a show with unsynced work is still saving, and keeps it listed', async () => {
    vi.mocked(deleteShow).mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Show is still saving'), { code: 'SHOW_STILL_SAVING' }),
    } as unknown as Awaited<ReturnType<typeof deleteShow>>);

    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      "Summer Classic: Finish saving first: this device has changes that haven't uploaded yet."
    );
    expect(deleteRowsIfClean).not.toHaveBeenCalled();
    expect(showStoreState.current.shows).toHaveLength(2);
    expect(onBulkComplete).not.toHaveBeenCalled();
  });

  it('surfaces partial failures as a toast and refreshes so retries cannot re-hit succeeded shows', async () => {
    vi.mocked(deleteShow).mockImplementation(async id =>
      id === 'show-2'
        ? ({ data: null, error: new Error('RLS rejected') } as unknown as Awaited<
            ReturnType<typeof deleteShow>
          >)
        : ({ data: {}, error: null } as Awaited<ReturnType<typeof deleteShow>>)
    );

    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    await waitFor(() => {
      expect(notifications.error).toHaveBeenCalledWith(
        '1 of 2 shows could not be deleted. The others were deleted.',
        expect.objectContaining({ description: "We couldn't delete this show. Please try again." })
      );
    });
    // Refresh + clear selection so the succeeded subset reflects immediately
    // and a retry doesn't re-delete already-deleted shows.
    expect(onBulkComplete).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog open with an inline error when every show fails', async () => {
    vi.mocked(deleteShow).mockResolvedValue({
      data: null,
      error: new Error('RLS rejected'),
    } as unknown as Awaited<ReturnType<typeof deleteShow>>);

    const user = userEvent.setup();
    renderBar();

    await confirmBulkDelete(user);

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      "Summer Classic: We couldn't delete this show. Please try again."
    );
    expect(onBulkComplete).not.toHaveBeenCalled();
  });
});
