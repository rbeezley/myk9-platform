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

import { RunDrawPanel } from '../RunDrawPanel';

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq']) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve(result);
  c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return c;
}

function mockState(count: number, run: unknown) {
  fromMock.mockImplementation((table: string) =>
    table === 'entry_draw_requests'
      ? chain({ count, data: null, error: null })
      : chain({ data: run, error: null })
  );
}

describe('RunDrawPanel', () => {
  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ error: null });
  });

  it('runs the draw only after the secretary confirms', async () => {
    mockState(12, null);
    const user = userEvent.setup();
    render(<RunDrawPanel showId="show-1" />);

    expect(await screen.findByText('12 entries are waiting for the draw.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    expect(rpcMock).not.toHaveBeenCalledWith('run_entry_draw', expect.anything());
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent("It can't be run again");
    await user.click(screen.getAllByRole('button', { name: 'Run the draw' }).at(-1)!);
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('run_entry_draw', { p_show_id: 'show-1' })
    );
  });

  it('still lets an empty draw be run to close it', async () => {
    mockState(0, null);
    render(<RunDrawPanel showId="show-1" />);
    expect(await screen.findByText(/No draw entries yet/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Run the draw' })).toBeEnabled();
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
    await screen.findByText('3 entries are waiting for the draw.');
    await user.click(screen.getByRole('button', { name: 'Run the draw' }));
    await user.click(screen.getAllByRole('button', { name: 'Run the draw' }).at(-1)!);
    expect(await screen.findByRole('alert')).toHaveTextContent('Entries are still open');
  });

  it('states the result and offers no second run once the draw has run', async () => {
    mockState(0, {
      run_at: '2026-12-20T15:00:00Z',
      seed: 'abc',
      request_count: 12,
      drawn_in_count: 8,
      waitlisted_count: 3,
      void_count: 1,
    });
    render(<RunDrawPanel showId="show-1" />);
    expect(
      await screen.findByText(/12 requests: 8 drawn in, 3 waiting, 1 not eligible/)
    ).toBeVisible();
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
    await user.click(await screen.findByRole('button', { name: 'Refresh count' }));
    await waitFor(() => expect(phaseCalls()).toBeGreaterThan(first));
  });
});
