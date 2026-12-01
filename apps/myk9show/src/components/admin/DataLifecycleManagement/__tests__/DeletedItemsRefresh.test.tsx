import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DeletedEntitiesTab } from '../DeletedEntitiesTab';

const { mockGetDeletedEntries, mockRestoreClass, mockFrom, mockRpc } = vi.hoisted(() => ({
  mockGetDeletedEntries: vi.fn(),
  mockRestoreClass: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
}));

vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: vi.fn().mockReturnValue({ user: { id: 'admin-1' } }),
}));
vi.mock('@/services/LoggingService', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

vi.mock('@/services/database/shows', () => ({
  getDeletedShows: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreShow: vi.fn(),
  hardDeleteShow: vi.fn(),
}));
vi.mock('@/services/database/trials', () => ({
  getDeletedTrials: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreTrial: vi.fn(),
  hardDeleteTrial: vi.fn(),
}));
vi.mock('@/services/database/classes', () => ({
  getDeletedClasses: vi.fn().mockResolvedValue({
    data: [{ id: 'class-1', name: 'Buried Master', deleted_at: '2026-11-02' }],
    error: null,
  }),
  restoreClass: mockRestoreClass,
  hardDeleteClass: vi.fn(),
}));
vi.mock('@/services/database/entries', () => ({
  getDeletedEntries: mockGetDeletedEntries,
  restoreEntry: vi.fn(),
  hardDeleteEntry: vi.fn(),
}));
vi.mock('@/services/database/dogs', () => ({
  getDeletedDogs: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreDog: vi.fn(),
  hardDeleteDog: vi.fn(),
}));
vi.mock('@/services/database/clubs', () => ({
  getDeletedClubs: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreClub: vi.fn(),
  hardDeleteClub: vi.fn(),
}));
vi.mock('@/services/database/users', () => ({
  getDeletedUsers: vi.fn().mockResolvedValue({ data: [], error: null }),
  restoreUser: vi.fn(),
  permanentDeleteUser: vi.fn(),
}));

describe('Deleted Items refresh after a restore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRestoreClass.mockResolvedValue({ error: null });
    mockGetDeletedEntries.mockResolvedValue({ data: [], error: null });
    // Direct reads (counts, lookups) find nothing; the class RPC counts one deleted class.
    mockFrom.mockImplementation(() => ({
      select: () => ({
        not: () => Promise.resolve({ count: 0, error: null }),
        in: () => Promise.resolve({ data: [], error: null }),
      }),
    }));
    mockRpc.mockImplementation((fn: string) =>
      Promise.resolve({
        data: fn === 'get_deleted_classes' ? [{ id: 'class-1' }] : [],
        error: null,
      })
    );
  });

  it('refetches every loaded group, not just the restored type', async () => {
    const { user } = render(<DeletedEntitiesTab />, { initialRoute: '/admin/deleted-items' });

    // Searching opens and loads every group, entries included.
    await user.type(await screen.findByPlaceholderText(/search by name, club or show/i), 'Buried');
    await screen.findByText('Buried Master');
    await waitFor(() => expect(mockGetDeletedEntries).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: /^restore$/i }));
    // The confirm dialog's button is the last "Restore" on the page.
    await screen.findByText('Restore Class?');
    await user.click(screen.getAllByRole('button', { name: /^restore$/i }).at(-1)!);

    await waitFor(() => expect(mockRestoreClass).toHaveBeenCalledWith('class-1', 'admin-1'));
    await waitFor(() => expect(mockGetDeletedEntries).toHaveBeenCalledTimes(2));
  });

  it('re-reads every count after a restore, with the page kept on screen', async () => {
    const countReads = () => mockRpc.mock.calls.filter(([fn]) => fn === 'get_deleted_dogs').length;
    const { user } = render(<DeletedEntitiesTab />, { initialRoute: '/admin/deleted-items' });
    await user.type(await screen.findByPlaceholderText(/search by name, club or show/i), 'Buried');
    await screen.findByText('Buried Master');
    const afterLoad = countReads();

    await user.click(screen.getByRole('button', { name: /^restore$/i }));
    await screen.findByText('Restore Class?');
    await user.click(screen.getAllByRole('button', { name: /^restore$/i }).at(-1)!);

    await waitFor(() => expect(countReads()).toBeGreaterThan(afterLoad));
    expect(screen.queryByText('Loading trash...')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/search by name, club or show/i)).toBeInTheDocument();
  });

  it('an older list read that lands last does not bring back a restored row', async () => {
    let releaseFirst: (value: unknown) => void = () => undefined;
    mockGetDeletedEntries
      .mockImplementationOnce(() => new Promise(resolve => (releaseFirst = resolve)))
      .mockResolvedValue({ data: [], error: null });
    const { user } = render(<DeletedEntitiesTab />, { initialRoute: '/admin/deleted-items' });
    await user.type(await screen.findByPlaceholderText(/search by name, club or show/i), 'Buried');
    await screen.findByText('Buried Master');

    // The entries group is still on its first read when the restore lands.
    await user.click(screen.getByRole('button', { name: /^restore$/i }));
    await screen.findByText('Restore Class?');
    await user.click(screen.getAllByRole('button', { name: /^restore$/i }).at(-1)!);
    await waitFor(() => expect(mockGetDeletedEntries).toHaveBeenCalledTimes(2));

    releaseFirst({
      data: [
        {
          id: 'e-1',
          class_id: 'class-1',
          class: { name: 'Buried Master' },
          dog: { call_name: 'Cooper' },
          deleted_at: '2026-11-02',
        },
      ],
      error: null,
    });
    // Let the late read and its name lookups settle before looking.
    await act(() => new Promise(resolve => setTimeout(resolve, 50)));
    expect(screen.queryByText(/Cooper/)).not.toBeInTheDocument();
  });
});
