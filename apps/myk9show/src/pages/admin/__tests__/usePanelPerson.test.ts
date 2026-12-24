import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { getUserById } from '@/services/database/users';
import { usePanelPerson } from '../usePanelPerson';
import type { User } from '@/types/user-types';

vi.mock('@/services/database/users', () => ({ getUserById: vi.fn() }));

const ROW = { id: 'person-1', firstName: 'Mariana', lastName: 'Rivera', roles: [] } as User;
const read = vi.mocked(getUserById);

describe('usePanelPerson (MYK9-3507)', () => {
  // Braced: a function returned from beforeEach runs as teardown, which would call the mock.
  beforeEach(() => {
    read.mockReset();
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
    read.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => usePanelPerson(null, ROW, true));

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.person).not.toHaveProperty('address');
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
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });
});
