import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient } from '@tanstack/react-query';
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
  useExhibitorProfile: () => ({ profile: { id: 'ex-1' } }),
}));

import { DrawRequestsCard } from './DrawRequestsCard';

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
    window.localStorage.clear();
    fromMock.mockReset();
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ error: null });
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

  it('says the draw entries could not load, with a retry, when this device knows of some', async () => {
    window.localStorage.setItem('myk9.hasDrawRequests.ex-1', '1');
    fromMock.mockImplementation(() => chain({ data: null, error: new Error('offline') }));
    const user = userEvent.setup();
    render(<DrawRequestsCard />);

    expect(await screen.findByText(/couldn't load your draw entries/)).toBeVisible();
    mockTables([{ id: 'r1', status: 'requested', class_id: 'c1', dog_id: 'd1' }]);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Juno: Interior Novice/)).toBeVisible();
  });

  it('stays hidden on a failed read for an exhibitor with no known draw entries', async () => {
    fromMock.mockImplementation(() => chain({ data: null, error: new Error('offline') }));
    render(<DrawRequestsCard />);
    await waitFor(() => expect(fromMock).toHaveBeenCalled());
    expect(screen.queryByTestId('draw-requests-card')).not.toBeInTheDocument();
  });

  it('forgets the draw entries once a read finds none', async () => {
    window.localStorage.setItem('myk9.hasDrawRequests.ex-1', '1');
    mockTables([]);
    render(<DrawRequestsCard />);
    await waitFor(() =>
      expect(window.localStorage.getItem('myk9.hasDrawRequests.ex-1')).toBeNull()
    );
  });

  it('does not trust a cached empty list after a request was filed', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(['entry-draw-requests', 'ex-1'], []);
    window.localStorage.setItem('myk9.hasDrawRequests.ex-1', '1');
    fromMock.mockImplementation(() => chain({ data: null, error: new Error('offline') }));
    render(<DrawRequestsCard />, { queryClient });

    expect(await screen.findByText(/couldn't load your draw entries/)).toBeVisible();
    expect(window.localStorage.getItem('myk9.hasDrawRequests.ex-1')).toBe('1');
  });

  it('says the entries could not load when the read waits offline', async () => {
    window.localStorage.setItem('myk9.hasDrawRequests.ex-1', '1');
    onlineManager.setOnline(false);
    try {
      render(<DrawRequestsCard />);
      expect(await screen.findByText(/couldn't load your draw entries/)).toBeVisible();
      expect(fromMock).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
