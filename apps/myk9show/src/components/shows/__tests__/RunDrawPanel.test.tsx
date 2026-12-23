import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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

import { RunDrawPanel } from '../RunDrawPanel';

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order', 'limit', 'gt', 'range', 'is']) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve(result);
  c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return c;
}

const waiting = (n: number, via = 'mail_in') =>
  Array.from({ length: n }, (_, i) => ({
    id: `q${i}`,
    class_id: 'c1',
    dog_id: 'd1',
    joined_via: via,
  }));

function mockState(count: number, run: unknown, unplaced: unknown[] = [], requests?: unknown[]) {
  fromMock.mockImplementation((table: string) => {
    if (table === 'entry_draw_requests') {
      const rows = requests ?? (unplaced.length > 0 ? unplaced : waiting(count));
      return chain({ count, data: rows, error: null });
    }
    if (table === 'classes') {
      return chain({
        data: [{ id: 'c1', name: 'Interior Novice A', trials: { name: 'Saturday' } }],
        error: null,
      });
    }
    if (table === 'dogs') {
      return chain({
        data: [
          {
            id: 'd1',
            call_name: 'Uno',
            name: 'Uno Dog',
            owner: { first_name: 'Pat', last_name: 'Moore' },
          },
        ],
        error: null,
      });
    }
    return chain({ data: run, error: null });
  });
}

describe('RunDrawPanel', () => {
  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ error: null });
  });

  it('runs the draw only after the secretary confirms', async () => {
    mockState(12, null);
    rpcMock.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'entry_draw_undo_status'
          ? { data: { blocker: 'not run', until: null, undone: null }, error: null }
          : { error: null }
      )
    );
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);

    expect(await screen.findByText(/12 entries are waiting for the draw\./)).toBeVisible();
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    expect(rpcMock).not.toHaveBeenCalledWith('run_entry_draw', expect.anything());
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('You can undo it once');
    await user.click(screen.getAllByRole('button', { name: 'Run the draw' }).at(-1)!);
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('run_entry_draw', {
        p_show_id: 'show-1',
        p_expected_request_ids: Array.from({ length: 12 }, (_, i) => `q${i}`),
      })
    );
  });

  it('still lets an empty draw be run to close it', async () => {
    mockState(0, null);
    render(<RunDrawPanel showId="show-1" />);
    expect(await screen.findByText(/No draw entries yet/)).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run the draw' })).toBeEnabled());
  });

  it('says so and offers a retry when the draw state cannot be read', async () => {
    fromMock.mockImplementation(() => chain({ count: null, data: null, error: new Error('down') }));
    render(<RunDrawPanel showId="show-1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('load the draw');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('shows the server refusal when entries are still open', async () => {
    mockState(3, null);
    rpcMock.mockResolvedValue({
      error: { code: '55000', message: 'Entries are still open for this show' },
    });
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    await user.click(screen.getAllByRole('button', { name: 'Run the draw' }).at(-1)!);
    expect(await screen.findByRole('alert')).toHaveTextContent('Entries are still open');
  });

  it('names each dog the full waitlist could not hold, and flags a mailed entry', async () => {
    mockState(
      0,
      {
        run_at: '2026-12-20T15:00:00Z',
        seed: 'abc',
        request_count: 5,
        drawn_in_count: 2,
        waitlisted_count: 2,
        void_count: 0,
        unplaced_count: 1,
      },
      [{ id: 'r1', class_id: 'c1', dog_id: 'd1', joined_via: 'mail_in', draw_position: 7 }]
    );
    render(<RunDrawPanel showId="show-1" />);
    const list = await screen.findByTestId('unplaced-requests');
    await waitFor(() =>
      expect(list).toHaveTextContent(
        'Uno (Uno Dog), Interior Novice A (Saturday), draw #7, mailed entry: check its payment against the classes drawn in'
      )
    );
  });

  it('offers Load more when a full page of unplaced dogs came back', async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({
      id: `r${i}`,
      class_id: 'c1',
      dog_id: 'd1',
      joined_via: 'online',
      draw_position: i + 1,
    }));
    mockState(
      0,
      {
        run_at: '2026-12-20T15:00:00Z',
        seed: 'abc',
        request_count: 80,
        drawn_in_count: 10,
        waitlisted_count: 10,
        void_count: 0,
        unplaced_count: 60,
      },
      page
    );
    render(<RunDrawPanel showId="show-1" />);
    expect(await screen.findByRole('button', { name: 'Load more' })).toBeVisible();
    expect(screen.getByTestId('unplaced-requests')).toHaveTextContent('60 not drawn in');
  });

  it('offers no Load more when the total is an exact page and all of it is shown', async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({
      id: `r${i}`,
      class_id: 'c1',
      dog_id: 'd1',
      joined_via: 'online',
      draw_position: i + 1,
    }));
    mockState(
      0,
      {
        run_at: '2026-12-20T15:00:00Z',
        seed: 'abc',
        request_count: 60,
        drawn_in_count: 5,
        waitlisted_count: 5,
        void_count: 0,
        unplaced_count: 50,
      },
      page
    );
    render(<RunDrawPanel showId="show-1" />);
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(50));
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('states the result and offers no second run once the draw has run', async () => {
    mockState(0, {
      run_at: '2026-12-20T15:00:00Z',
      seed: 'abc',
      request_count: 12,
      drawn_in_count: 8,
      waitlisted_count: 3,
      void_count: 1,
      unplaced_count: 2,
    });
    render(<RunDrawPanel showId="show-1" />);
    expect(
      await screen.findByText(/12 requests: 8 drawn in, 3 waiting, 1 not eligible/)
    ).toBeVisible();
    expect(screen.getByText(/2 could not join the waitlist because it was full/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Run the draw' })).not.toBeInTheDocument();
  });

  it("drops this device's old confirmation and asks the server again when it loads", async () => {
    window.localStorage.setItem(
      'myk9.showEntryPhase.v2.show-1',
      JSON.stringify({ phase: 'first_received', confirmedAt: '2026-12-15T10:00:00Z' })
    );
    rpcMock.mockResolvedValue({ data: null, error: new Error('offline') });
    mockState(3, null);
    render(<RunDrawPanel showId="show-1" />);
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('show_entry_phase', { p_show_id: 'show-1' })
    );
    expect(window.localStorage.getItem('myk9.showEntryPhase.v2.show-1')).toBeNull();
  });

  it('asks the server for the phase again each time the draw state reads successfully', async () => {
    mockState(3, null);
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);
    const phaseCalls = () => rpcMock.mock.calls.filter(c => c[0] === 'show_entry_phase').length;
    await waitFor(() => expect(phaseCalls()).toBeGreaterThan(0));
    const first = phaseCalls();
    await user.click(await screen.findByRole('button', { name: 'Refresh list' }));
    await waitFor(() => expect(phaseCalls()).toBeGreaterThan(first));
  });

  it('lists each waiting entry and will not run until the secretary ticks that it is complete', async () => {
    mockState(2, null, [], [...waiting(1), { ...waiting(1, 'online')[0], id: 'q9' }]);
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);

    const listed = await screen.findByTestId('draw-entries');
    expect(listed).toHaveTextContent('Interior Novice A (Saturday)');
    expect(listed).toHaveTextContent('UnoPat MooreMailed');
    expect(listed).toHaveTextContent('UnoPat MooreOnline');
    expect(screen.getByText(/1 mailed, 1 online/)).toBeVisible();
    // Only the mailed entry is the secretary's to remove.
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Run the draw' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('button', { name: 'Run the draw' })).toBeEnabled();
  });

  it('removes a mailed entry after the secretary confirms', async () => {
    mockState(1, null);
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);

    await user.click(await screen.findByRole('button', { name: /^Remove Uno from/ }));
    expect(rpcMock).not.toHaveBeenCalledWith('withdraw_entry_draw_request', expect.anything());
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('withdraw_entry_draw_request', { p_request_id: 'q0' })
    );
  });

  it('clears the tick and does not run when an entry arrived after she checked', async () => {
    mockState(1, null);
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);

    await user.click(await screen.findByRole('checkbox'));
    mockState(2, null);
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeChecked());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run the draw' })).toBeDisabled();
  });

  it('closes the confirmation when the list changes behind it', async () => {
    mockState(1, null);
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RunDrawPanel showId="show-1" />
      </QueryClientProvider>
    );

    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    await screen.findByRole('alertdialog');
    // A refetch (focus, reconnect) brings in an entry keyed on another device.
    mockState(2, null);
    await client.invalidateQueries();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByText(/The list changed/)).toBeVisible();
    expect(rpcMock).not.toHaveBeenCalledWith('run_entry_draw', expect.anything());
  });

  it('says which dog was not removed when the server refuses', async () => {
    mockState(1, null);
    rpcMock.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'withdraw_entry_draw_request' ? { error: { code: 'P0002' } } : { error: null }
      )
    );
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);

    await user.click(await screen.findByRole('button', { name: /^Remove Uno from/ }));
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Uno (Interior Novice A) was not removed. Only this show’s secretary'
    );
  });

  it('promises no undo while it cannot tell whether one is left', async () => {
    mockState(2, null);
    rpcMock.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'entry_draw_undo_status' ? { error: new Error('down') } : { error: null }
      )
    );
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent("It can't be run again.");
    expect(dialog).not.toHaveTextContent('You can undo it');
  });
});
