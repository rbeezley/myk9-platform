import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UndoDraw } from '../UndoDraw';

const allowed = { blocker: null, until: '2026-12-22T15:00:00Z', undone: null };

async function confirmUndo(user: ReturnType<typeof userEvent.setup>, reason: string) {
  await user.click(screen.getByRole('button', { name: 'Undo the draw' }));
  await screen.findByRole('alertdialog');
  await user.type(screen.getByLabelText('Why are you undoing it?'), reason);
  await user.click(screen.getAllByRole('button', { name: 'Undo the draw' }).at(-1)!);
}

describe('UndoDraw', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ error: null });
  });

  it('undoes with the reason she typed', async () => {
    const user = userEvent.setup();
    render(<UndoDraw showId="show-1" status={allowed} />);
    await confirmUndo(user, '  A mailed entry was missed ');
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('undo_entry_draw', {
        p_show_id: 'show-1',
        p_reason: 'A mailed entry was missed',
      })
    );
  });

  it('will not confirm without a reason', async () => {
    const user = userEvent.setup();
    render(<UndoDraw showId="show-1" status={allowed} />);
    await user.click(screen.getByRole('button', { name: 'Undo the draw' }));
    await screen.findByRole('alertdialog');
    expect(screen.getAllByRole('button', { name: 'Undo the draw' }).at(-1)).toBeDisabled();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('says why there is no undo, and offers none', () => {
    render(
      <UndoDraw
        showId="show-1"
        status={{
          ...allowed,
          blocker: 'This draw included online entries, so it cannot be undone.',
        }}
      />
    );
    expect(screen.getByText(/included online entries/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Undo the draw' })).not.toBeInTheDocument();
  });

  it("shows the server's refusal when something changed in the meantime", async () => {
    rpcMock.mockResolvedValue({
      error: { code: '55000', message: 'Money has been recorded for this show.' },
    });
    const user = userEvent.setup();
    render(<UndoDraw showId="show-1" status={allowed} />);
    await confirmUndo(user, 'Missed one');
    expect(await screen.findByRole('alert')).toHaveTextContent('Money has been recorded');
  });

  it("drops the first draw's unplaced list, so a second draw never shows it", async () => {
    const client = new QueryClient();
    client.setQueryData(['entry-draw-unplaced', 'show-1'], { pages: [] });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={client}>
        <UndoDraw showId="show-1" status={allowed} />
      </QueryClientProvider>
    );
    await confirmUndo(user, 'Missed one');
    await waitFor(() =>
      expect(client.getQueryData(['entry-draw-unplaced', 'show-1'])).toBeUndefined()
    );
  });
});
