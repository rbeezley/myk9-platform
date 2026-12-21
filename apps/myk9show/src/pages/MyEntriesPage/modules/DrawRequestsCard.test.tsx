import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';

const { fromMock, rpcMock } = vi.hoisted(() => ({ fromMock: vi.fn(), rpcMock: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: fromMock,
    rpc: rpcMock,
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: { id: 'ex-1' }, isLoading: false, refetch: vi.fn() }),
}));

vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'auth-1',
}));

import { DrawRequestsCard as Card } from './DrawRequestsCard';
import { useDrawRequests } from './useDrawRequests';
import { readHasDrawRequestsFlag } from './useDrawRequests';

function DrawRequestsCard() {
  return <Card draw={useDrawRequests()} />;
}

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order']) c[m] = () => c;
  c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return c;
}

function mockTables(requests: unknown[]) {
  fromMock.mockImplementation((table: string) => {
    if (table === 'entry_draw_requests') return chain({ data: requests, error: null });
    if (table === 'classes')
      return chain({
        data: [
          {
            id: 'c1',
            name: 'Interior Novice',
            trials: { name: 'Sat', shows: { name: 'Spring Trial' } },
          },
        ],
        error: null,
      });
    return chain({ data: [{ id: 'd1', call_name: 'Juno', name: 'Juniper' }], error: null });
  });
}

describe('DrawRequestsCard', () => {
  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ error: null });
    window.localStorage.clear();
  });

  it('renders nothing when the exhibitor has no draw requests', async () => {
    mockTables([]);
    render(<DrawRequestsCard />);
    await waitFor(() => expect(fromMock).toHaveBeenCalled());
    expect(screen.queryByTestId('draw-requests-card')).not.toBeInTheDocument();
  });

  it('lists a request and withdraws it', async () => {
    mockTables([{ id: 'r1', status: 'requested', class_id: 'c1', dog_id: 'd1' }]);
    const user = userEvent.setup();
    render(<DrawRequestsCard />);

    expect(await screen.findByText(/Juno: Interior Novice/)).toBeVisible();
    expect(screen.getByText(/Nothing is charged unless you are drawn in/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('withdraw_entry_draw_request', { p_request_id: 'r1' })
    );
  });

  it('offers no withdraw once the draw has run', async () => {
    mockTables([{ id: 'r1', status: 'waitlisted', class_id: 'c1', dog_id: 'd1' }]);
    render(<DrawRequestsCard />);
    expect(await screen.findByText(/You are on the waitlist/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('says less, never "the show" or "A class", when the class cannot be read', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'entry_draw_requests')
        return chain({
          data: [{ id: 'r1', status: 'waitlisted', class_id: 'gone', dog_id: 'd1' }],
          error: null,
        });
      if (table === 'classes') return chain({ data: [], error: null });
      return chain({ data: [{ id: 'd1', call_name: 'Juno', name: 'Juniper' }], error: null });
    });
    render(<DrawRequestsCard />);
    const body = await screen.findByText('Not drawn in. You are on the waitlist, in drawn order.');
    expect(body).toBeVisible();
    expect(screen.getByText('Juno')).toBeVisible();
    expect(screen.queryByText(/the show|A class/)).not.toBeInTheDocument();
  });

  it('remembers on this device that requests exist, and clears it only on a fresh empty read', async () => {
    mockTables([{ id: 'r1', status: 'requested', class_id: 'c1', dog_id: 'd1' }]);
    const first = render(<DrawRequestsCard />);
    await screen.findByText(/Juno: Interior Novice/);
    expect(readHasDrawRequestsFlag()).toBe(true);
    first.unmount();

    mockTables([]);
    render(<DrawRequestsCard />);
    await waitFor(() => expect(readHasDrawRequestsFlag()).toBe(false));
  });

  it('says it could not load, and retries, when the read fails for an exhibitor who has requests', async () => {
    window.localStorage.setItem('myk9:has-draw-requests:auth-1', '1');
    fromMock.mockImplementation(() => chain({ data: null, error: { message: 'boom' } }));
    const user = userEvent.setup();
    render(<DrawRequestsCard />);

    expect(await screen.findByTestId('draw-requests-unavailable')).toBeVisible();
    expect(screen.getByText(/could not load your draw entries/)).toBeVisible();
    // A failed read never clears what the device remembers.
    expect(readHasDrawRequestsFlag()).toBe(true);

    mockTables([{ id: 'r1', status: 'requested', class_id: 'c1', dog_id: 'd1' }]);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Juno: Interior Novice/)).toBeVisible();
    expect(screen.queryByTestId('draw-requests-unavailable')).not.toBeInTheDocument();
  });

  it('stays hidden when the read fails and the device has no sign of any requests', async () => {
    fromMock.mockImplementation(() => chain({ data: null, error: { message: 'boom' } }));
    render(<DrawRequestsCard />);
    await waitFor(() => expect(fromMock).toHaveBeenCalled());
    expect(screen.queryByTestId('draw-requests-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('draw-requests-card')).not.toBeInTheDocument();
  });
});
