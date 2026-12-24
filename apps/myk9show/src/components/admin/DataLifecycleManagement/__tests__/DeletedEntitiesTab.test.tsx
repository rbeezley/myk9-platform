import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DeletedEntitiesTab } from '../DeletedEntitiesTab';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const {
  mockNot,
  mockFrom,
  mockRpc,
  mockHardDeleteShow,
  mockHardDeleteUser,
  mockNotifyError,
  mockNotifySuccess,
  mockNotifyWarning,
  mockRestoreShow,
} = vi.hoisted(() => {
  const mockNot = vi.fn();
  const mockFrom = vi.fn().mockReturnValue({ select: () => ({ not: mockNot }) });
  const mockRpc = vi.fn();
  const mockHardDeleteShow = vi.fn().mockResolvedValue({ error: null });
  const mockHardDeleteUser = vi.fn().mockResolvedValue({ error: null });
  const mockNotifyError = vi.fn();
  const mockNotifySuccess = vi.fn();
  const mockNotifyWarning = vi.fn();
  const mockRestoreShow = vi.fn().mockResolvedValue({ error: null });
  return {
    mockNot,
    mockFrom,
    mockRpc,
    mockHardDeleteShow,
    mockHardDeleteUser,
    mockNotifyError,
    mockNotifySuccess,
    mockNotifyWarning,
    mockRestoreShow,
  };
});

const flags = vi.hoisted(() => ({ allowDelete: false }));
vi.mock('../deletedItemsFlags', () => ({
  get ALLOW_PERMANENT_DELETE() {
    return flags.allowDelete;
  },
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: mockNotifyError,
    warning: mockNotifyWarning,
    success: mockNotifySuccess,
    info: vi.fn(),
  },
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

// dogs/shows/classes/people counts come from admin RPCs, not direct selects.
const RPC_TABLE: Record<string, string> = {
  get_deleted_dogs: 'dogs',
  get_deleted_shows: 'shows',
  get_deleted_classes: 'classes',
  get_deleted_people: 'people',
};

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: vi.fn().mockReturnValue({ user: { id: 'test-user-id' } }),
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/services/database/shows', () => ({
  getDeletedShows: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreShow: mockRestoreShow,
  hardDeleteShow: mockHardDeleteShow,
}));

vi.mock('@/services/database/trials', () => ({
  getDeletedTrials: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreTrial: vi.fn().mockResolvedValue({ error: null }),
  hardDeleteTrial: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock('@/services/database/classes', () => ({
  getDeletedClasses: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreClass: vi.fn().mockResolvedValue({ error: null }),
  hardDeleteClass: vi.fn().mockResolvedValue({ error: null }),
  getDeletedEntries: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreEntry: vi.fn().mockResolvedValue({ error: null }),
  hardDeleteEntry: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock('@/services/database/dogs', () => ({
  getDeletedDogs: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreDog: vi.fn().mockResolvedValue({ error: null }),
  hardDeleteDog: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock('@/services/database/clubs', () => ({
  getDeletedClubs: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreClub: vi.fn().mockResolvedValue({ error: null }),
  hardDeleteClub: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock('@/services/database/users', () => ({
  getDeletedUsers: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreUser: vi.fn().mockResolvedValue({ error: null }),
  permanentDeleteUser: mockHardDeleteUser,
}));

// Mock the child component to simplify testing
vi.mock('../DeletedEntitySection', () => ({
  DeletedEntitySection: ({
    config,
    count,
    query,
    onVisibleCount,
    onRestore,
    onDelete,
  }: {
    config: { type: string; label: string };
    count: number;
    query?: string;
    onVisibleCount?: (type: string, count: number | null) => void;
    onRestore: (id: string, name: string, type: string) => void;
    onDelete: (id: string, name: string, type: string) => void;
  }) => {
    // Stand-in for the real section: while searching, it reports that nothing matches.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useEffect(() => {
      onVisibleCount?.(config.type, query ? 0 : null);
    }, [onVisibleCount, config.type, query]);
    return (
      <div data-testid={`section-${config.type}`} data-count={count}>
        <span>{config.label}</span>
        <button onClick={() => onRestore('test-id', 'Test Name', config.type)}>
          Restore {config.label}
        </button>
        <button onClick={() => onDelete('test-id', 'Test Name', config.type)}>
          Delete {config.label}
        </button>
      </div>
    );
  },
}));

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Configure mockNot to resolve with specified counts per table name */
function setCountsPerTable(countsMap: Record<string, number>) {
  mockFrom.mockImplementation((table: string) => ({
    select: () => ({
      not: () => Promise.resolve({ count: countsMap[table] ?? 0, error: null }),
    }),
  }));
  // RPC-counted types resolve to an array whose length is the configured count.
  mockRpc.mockImplementation((fn: string) => {
    const table = RPC_TABLE[fn];
    const n = table ? (countsMap[table] ?? 0) : 0;
    return Promise.resolve({
      data: Array.from({ length: n }, (_, i) => ({ id: `${table}-${i}` })),
      error: null,
    });
  });
}

/** All counts zero */
function setAllCountsZero() {
  setCountsPerTable({});
}

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('DeletedEntitiesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flags.allowDelete = false;
    // Default: all counts resolve to 0
    mockNot.mockResolvedValue({ count: 0, error: null });
    mockRpc.mockResolvedValue({ data: [], error: null });
    mockHardDeleteShow.mockResolvedValue({ error: null });
    mockRestoreShow.mockResolvedValue({ error: null });
  });

  it('shows loading state initially', () => {
    // Make the count query never resolve so we stay in loading state
    mockNot.mockReturnValue(new Promise(() => {}));

    render(<DeletedEntitiesTab />);

    expect(screen.getByText('Loading trash...')).toBeInTheDocument();
  });

  it('shows empty state when all counts are 0', async () => {
    setAllCountsZero();

    render(<DeletedEntitiesTab />);

    await waitFor(() => {
      expect(screen.getByText('Trash is empty')).toBeInTheDocument();
    });

    expect(screen.getByText('Deleted items will appear here for review.')).toBeInTheDocument();
  });

  it('renders sections for entities with non-zero counts', async () => {
    setCountsPerTable({ shows: 3 });

    render(<DeletedEntitiesTab />);

    await waitFor(() => {
      expect(screen.getByTestId('section-show')).toBeInTheDocument();
    });

    // The shows section should have count=3
    expect(screen.getByTestId('section-show').getAttribute('data-count')).toBe('3');

    // Other sections should still render (all with count=0)
    expect(screen.getByTestId('section-trial')).toBeInTheDocument();
    expect(screen.getByTestId('section-class')).toBeInTheDocument();
    expect(screen.getByTestId('section-entry')).toBeInTheDocument();
    expect(screen.getByTestId('section-dog')).toBeInTheDocument();
    expect(screen.getByTestId('section-club')).toBeInTheDocument();
    expect(screen.getByTestId('section-person')).toBeInTheDocument();
  });

  it('offers one view per type with its count, and narrows to the picked type', async () => {
    setCountsPerTable({ shows: 3, dogs: 2 });

    const { user } = render(<DeletedEntitiesTab />);
    await screen.findByTestId('section-show');
    expect(screen.getByText('Showing all 5 deleted items.')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: /view: filter deleted items by type/i }));
    // Types with nothing in the trash do not get a view.
    expect(await screen.findByRole('option', { name: 'All (5)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Shows (3)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dogs (2)' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /^Clubs/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Dogs (2)' }));

    expect(screen.getByTestId('section-dog')).toBeInTheDocument();
    expect(screen.queryByTestId('section-show')).not.toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 5 deleted items.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all deleted items' }));
    expect(screen.getByTestId('section-show')).toBeInTheDocument();
    expect(screen.getByTestId('section-dog')).toBeInTheDocument();
  });

  it('opens on the type named in the URL', async () => {
    setCountsPerTable({ shows: 3, dogs: 2 });

    render(<DeletedEntitiesTab />, { initialRoute: '/admin/deleted-items?type=show' });

    await screen.findByTestId('section-show');
    expect(screen.queryByTestId('section-dog')).not.toBeInTheDocument();
    expect(screen.getByText('Showing 3 of 5 deleted items.')).toBeInTheDocument();
  });

  it('shows restore dialog when Restore clicked', async () => {
    setCountsPerTable({ shows: 1 });

    render(<DeletedEntitiesTab />);

    await waitFor(() => {
      expect(screen.getByTestId('section-show')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Restore Shows'));

    await waitFor(() => {
      expect(screen.getByText('Restore Show?')).toBeInTheDocument();
    });

    expect(screen.getByText(/restore "Test Name"/i)).toBeInTheDocument();
  });

  it('shows delete dialog when Delete clicked (switch on)', async () => {
    flags.allowDelete = true;
    setCountsPerTable({ shows: 1 });

    render(<DeletedEntitiesTab />);

    await waitFor(() => {
      expect(screen.getByTestId('section-show')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Delete Shows'));

    await waitFor(() => {
      expect(screen.getByText('Permanently Delete Show?')).toBeInTheDocument();
    });

    expect(screen.getByText(/permanently delete "Test Name"/i)).toBeInTheDocument();
  });

  // MYK9-527: the ledger guard's refusal is not transient, so "Please try
  // again" is the wrong advice. Its own message must reach the admin.
  // MYK9-1472: hard_delete_show refuses a show that is not unused with MK615
  // and a sentence saying why; a lock conflict rolls back whole.
  it.each([
    [
      'a Stripe order',
      {
        code: 'MK615',
        message:
          'This show has 3 Stripe order(s); refunds and reconciliation still reference them. Permanent deletion is refused. Resolve or reassign those orders first.',
      },
      'This show has 3 Stripe order(s); refunds and reconciliation still reference them. Permanent deletion is refused. Resolve or reassign those orders first.',
    ],
    [
      'records that must be kept',
      {
        code: 'MK615',
        message:
          'This show has records in public.show_payouts that must be kept for history and reconciliation, so it cannot be permanently deleted. Permanent deletion is limited to unused shows.',
      },
      'This show has records in public.show_payouts that must be kept for history and reconciliation, so it cannot be permanently deleted. Permanent deletion is limited to unused shows.',
    ],
    [
      'a lock conflict',
      { code: '55P03', message: 'The show could not be deleted because the database was busy' },
      'The database was busy, so nothing was deleted. Try again in a quiet moment.',
    ],
  ])(
    'renders the show refusal for %s instead of the generic retry advice',
    async (_label, error, expected) => {
      flags.allowDelete = true;
      mockHardDeleteShow.mockResolvedValue({ error });
      setCountsPerTable({ shows: 1 });

      render(<DeletedEntitiesTab />);

      await waitFor(() => {
        expect(screen.getByTestId('section-show')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Delete Shows'));
      await waitFor(() => {
        expect(screen.getByText('Permanently Delete Show?')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Delete Forever' }));

      await waitFor(() => {
        expect(mockNotifyError).toHaveBeenCalledWith(expected);
      });
      expect(mockNotifyError).not.toHaveBeenCalledWith(
        "Couldn't permanently delete Show. Please try again."
      );
    }
  );

  it('still shows the generic retry advice for an unrelated delete failure', async () => {
    flags.allowDelete = true;
    mockHardDeleteShow.mockResolvedValue({
      error: { code: 'PGRST000', message: 'Could not connect to the database' },
    });
    setCountsPerTable({ shows: 1 });

    render(<DeletedEntitiesTab />);

    await waitFor(() => {
      expect(screen.getByTestId('section-show')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Delete Shows'));
    await waitFor(() => {
      expect(screen.getByText('Permanently Delete Show?')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete Forever' }));

    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledWith(
        "Couldn't permanently delete Show. Please try again."
      );
    });
  });
  // MYK9-750 (#2261 review): a person delete refused by a guard is not a
  // transient failure either. Say what blocks it instead of "try again".
  it.each([
    [
      'the owns-dogs guard',
      { code: 'MK001', message: 'This person still owns 2 live dog(s). Delete those dogs first.' },
      'This person still owns 2 live dog(s). Delete those dogs first.',
    ],
    [
      'a Stripe ledger foreign key',
      {
        code: '23503',
        message:
          'update or delete on table "enrollments" violates foreign key constraint "stripe_orders_enrollment_id_fkey" on table "stripe_orders"',
      },
      'This record has Stripe orders that refunds and reconciliation still reference, so it cannot be permanently deleted. Resolve or reassign those orders first.',
    ],
  ])('renders the person-delete refusal from %s', async (_label, error, expected) => {
    flags.allowDelete = true;
    mockHardDeleteUser.mockResolvedValue({ error });
    setCountsPerTable({ people: 1 });

    render(<DeletedEntitiesTab />);
    await waitFor(() => {
      expect(screen.getByTestId('section-person')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Delete People'));
    await waitFor(() => {
      expect(screen.getByText('Permanently Delete Person?')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Forever' }));

    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledWith(expected);
    });
    expect(mockNotifyError).not.toHaveBeenCalledWith(expect.stringContaining('Please try again'));
  });

  it('warns, not celebrates, when the sign-in could not be removed (MYK9-3469)', async () => {
    flags.allowDelete = true;
    mockHardDeleteUser.mockResolvedValue({ data: { warning: 'may still work' }, error: null });
    setCountsPerTable({ people: 1 });

    render(<DeletedEntitiesTab />);
    await screen.findByTestId('section-person');
    fireEvent.click(screen.getByText('Delete People'));
    await screen.findByText('Permanently Delete Person?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Forever' }));

    await waitFor(() => {
      expect(mockNotifyWarning).toHaveBeenCalledWith('may still work', { duration: 30000 });
    });
  });

  it('restores only with the switch off: no Delete control, dialog or explainer', async () => {
    setCountsPerTable({ shows: 1 });
    render(<DeletedEntitiesTab />);
    await screen.findByTestId('section-show');

    expect(screen.queryByText(/Delete Forever/)).not.toBeInTheDocument();
    expect(screen.getByText(/Restores a soft-deleted entity/)).toBeInTheDocument();
  });

  it('names a group whose count failed, with Try again, and shows no total', async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({ not: () => Promise.resolve({ count: 2, error: null }) }),
    }));
    mockRpc.mockImplementation((fn: string) =>
      fn === 'get_deleted_shows'
        ? Promise.resolve({ data: null, error: { message: 'refused' } })
        : Promise.resolve({ data: [{ id: 'x' }], error: null })
    );

    const { user } = render(<DeletedEntitiesTab />);

    expect(await screen.findByText(/Could not read deleted shows/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Deleted Items' })).toBeInTheDocument();
    expect(screen.queryByText(/Showing all/)).not.toBeInTheDocument();
    expect(screen.queryByText('Trash is empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('section-show')).not.toBeInTheDocument();

    // Try again re-reads, and a good read brings the total back.
    setCountsPerTable({ shows: 1 });
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await screen.findByTestId('section-show');
    expect(screen.queryByText(/Could not read deleted/)).not.toBeInTheDocument();
  });

  it('never says Trash is empty when every count failed', async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({ not: () => Promise.resolve({ count: null, error: { message: 'x' } }) }),
    }));
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });

    render(<DeletedEntitiesTab />);

    expect(await screen.findByText(/Could not read deleted shows, trials/)).toBeInTheDocument();
    expect(screen.queryByText('Trash is empty')).not.toBeInTheDocument();
  });

  it('says nothing matches when a search hides every section', async () => {
    setCountsPerTable({ shows: 3, dogs: 2 });
    const { user } = render(<DeletedEntitiesTab />);
    await screen.findByTestId('section-show');

    await user.type(screen.getByPlaceholderText('Search by name, club or show'), 'zzz');

    expect(await screen.findByText(/No deleted items match/)).toBeInTheDocument();
    expect(screen.getByText('Showing 0 of 5 deleted items.')).toBeInTheDocument();
    expect(screen.queryByText('Showing all 5 deleted items.')).not.toBeInTheDocument();
  });

  it('shows a failed restore as an error, never as a success', async () => {
    mockRestoreShow.mockResolvedValue({ error: { code: 'XX000', message: 'boom' } });
    setCountsPerTable({ shows: 1 });
    render(<DeletedEntitiesTab />);
    await screen.findByTestId('section-show');

    fireEvent.click(screen.getByText('Restore Shows'));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledWith("Couldn't restore Show. Please try again.");
    });
    expect(mockNotifySuccess).not.toHaveBeenCalled();
  });

  it('gives the refusal reason, not "try again", when a parent is still deleted (MK013)', async () => {
    const reason =
      'This trial cannot be restored while its show is deleted. Restore the show first.';
    mockRestoreShow.mockResolvedValue({ error: { code: 'MK013', message: reason } });
    setCountsPerTable({ shows: 1 });
    render(<DeletedEntitiesTab />);
    await screen.findByTestId('section-show');

    fireEvent.click(screen.getByText('Restore Shows'));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(mockNotifyError).toHaveBeenCalledWith(reason));
    expect(mockNotifyError).not.toHaveBeenCalledWith(expect.stringContaining('try again'));
    expect(mockNotifySuccess).not.toHaveBeenCalled();
  });
});
