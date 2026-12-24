import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { getUserById } from '@/services/database/users';
import { notifications } from '@/lib/notifications';
import { usePanelPerson } from '../usePanelPerson';
import type { User } from '@/types/user-types';

vi.mock('@/services/database/users', () => ({ getUserById: vi.fn() }));

vi.mock('@/lib/notifications', () => ({
  notifications: { loading: vi.fn(() => 'toast-1'), dismissById: vi.fn(), warning: vi.fn() },
}));

const ROW = { id: 'person-1', firstName: 'Mariana', lastName: 'Rivera', roles: [] } as User;
const read = vi.mocked(getUserById);

describe('usePanelPerson (MYK9-3507)', () => {
  // Braced: a function returned from beforeEach runs as teardown, which would call the mock.
  beforeEach(() => {
    read.mockReset();
    vi.clearAllMocks();
  });

  it('holds the panel until the stored address is on the roster row', async () => {
    read.mockResolvedValue({
      data: { street_address: '1 Main St', city: 'Springfield', state: 'IL', zip_code: '62701' },
      error: null,
    } as never);
    const { result } = renderHook(() => usePanelPerson(null, ROW, true));

    expect(result.current.ready).toBe(false);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(read).toHaveBeenCalledWith('person-1');
    expect(result.current.person).toMatchObject({
      firstName: 'Mariana',
      address: '1 Main St',
      city: 'Springfield',
      state: 'IL',
      zipCode: '62701',
    });
  });

  it('still opens when the read fails, with no address to send back', async () => {
    // The real read resolves with an error rather than rejecting.
    read.mockResolvedValue({ data: null, error: { message: 'offline' } } as never);
    const { result } = renderHook(() => usePanelPerson(null, ROW, true));

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.person).not.toHaveProperty('address');
    expect(notifications.warning).toHaveBeenCalledWith(expect.stringContaining('stored address'));
  });

  it('says a slow read is under way, and takes it down when the read lands', async () => {
    let finish: (value: unknown) => void = () => {};
    read.mockImplementation(() => new Promise(resolve => (finish = resolve)) as never);
    renderHook(() => usePanelPerson(null, ROW, true));

    await waitFor(() => expect(notifications.loading).toHaveBeenCalled());
    await act(async () => finish({ data: {}, error: null }));
    expect(notifications.dismissById).toHaveBeenCalledWith('toast-1');
  });

  it('takes the notice down, with no warning, when closed mid-read', async () => {
    read.mockImplementation(() => new Promise(() => {}) as never);
    const { unmount } = renderHook(() => usePanelPerson(null, ROW, true));

    await waitFor(() => expect(notifications.loading).toHaveBeenCalled());
    unmount();
    expect(notifications.dismissById).toHaveBeenCalledWith('toast-1');
    expect(notifications.warning).not.toHaveBeenCalled();
  });

  it('reads nothing while the panel is closed, and reads again on reopening', async () => {
    read.mockResolvedValue({ data: { city: 'Springfield' }, error: null } as never);
    const { result, rerender } = renderHook(({ open }) => usePanelPerson(null, ROW, open), {
      initialProps: { open: false },
    });
    expect(read).not.toHaveBeenCalled();

    rerender({ open: true });
    await waitFor(() => expect(result.current.ready).toBe(true));
    rerender({ open: false });
    expect(result.current.person).toHaveProperty('city', 'Springfield');
    rerender({ open: true });
    expect(result.current.ready).toBe(false);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("never puts one person's address on another when the row changes mid-read", async () => {
    let finishFirst: (value: unknown) => void = () => {};
    read.mockImplementationOnce(() => new Promise(resolve => (finishFirst = resolve)) as never);
    read.mockResolvedValue({ data: { city: 'Omaha' }, error: null } as never);
    const other = { ...ROW, id: 'person-2' };
    const { result, rerender } = renderHook(({ row }) => usePanelPerson(null, row, true), {
      initialProps: { row: ROW },
    });

    rerender({ row: other });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => finishFirst({ data: { city: 'Springfield' }, error: null }));
    expect(result.current.person).toMatchObject({ id: 'person-2', city: 'Omaha' });
  });

  it('shows the saved row, not the earlier read, while closing after a save', async () => {
    read.mockResolvedValue({ data: { city: 'Springfield' }, error: null } as never);
    const { result, rerender } = renderHook(({ row, open }) => usePanelPerson(null, row, open), {
      initialProps: { row: ROW, open: true },
    });
    await waitFor(() => expect(result.current.ready).toBe(true));

    rerender({ row: { ...ROW, city: 'Lincoln', updatedAt: new Date(2000) }, open: false });
    expect(result.current.person).toHaveProperty('city', 'Lincoln');
  });
});
