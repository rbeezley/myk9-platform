import { vi } from 'vitest';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { ShowActivitySection } from './ShowActivitySection';
import { getShowActivity } from './api';
import type { ShowActivityRow } from './types';

const online = vi.hoisted(() => ({ value: true }));
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => online.value,
}));
vi.mock('./api', () => ({ getShowActivity: vi.fn() }));

const rows: ShowActivityRow[] = [
  {
    occurredAt: '2026-12-07T01:30:00Z',
    kind: 'registry_sent',
    actorName: 'Richard Beezley',
    dogName: null,
    className: null,
    entryId: null,
    classId: null,
    trialId: null,
    detail: { organization: 'AKC' },
  },
];

describe('ShowActivitySection (MYK9-1948)', () => {
  beforeEach(() => {
    online.value = true;
    onlineManager.setOnline(true);
    vi.mocked(getShowActivity).mockReset();
    vi.mocked(getShowActivity).mockResolvedValue(rows);
  });

  it('reads nothing until it is opened', () => {
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    expect(getShowActivity).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Show activity/ })).toBeInTheDocument();
  });

  const openMore = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /^More$/ }));
    return screen.findByRole('menuitem', { name: /Print activity/ });
  };

  it('reads the show once opened and lists it in a table in the show time zone', async () => {
    const user = userEvent.setup();
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    expect(getShowActivity).toHaveBeenCalledWith('s1');
    const table = await screen.findByRole('table', { name: /Show activity/ });
    expect(
      within(table).getByRole('columnheader', { name: 'Date & time (CT)' })
    ).toBeInTheDocument();
    expect(within(table).getByText('Results file sent to AKC')).toBeInTheDocument();
    expect(within(table).getByText('Dec 6, 7:30 PM')).toBeInTheDocument();
    expect(within(table).getByText('Richard Beezley')).toBeInTheDocument();
    // Print lives under More and prints a hidden frame built from the same lines.
    const print = await openMore(user);
    expect(print).not.toHaveAttribute('aria-disabled', 'true');
    const frame = screen.getByTitle('Show activity printout');
    expect(frame).toHaveAttribute('aria-hidden', 'true');
    expect(frame.getAttribute('srcdoc') ?? '').toContain('Results file sent to AKC');
  });

  it('says "Not recorded" when no actor was stored, and never fills one in', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockResolvedValue([
      { ...rows[0], kind: 'email', actorName: null, detail: { email_type: 'confirmation' } },
    ]);
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    const table = await screen.findByRole('table', { name: /Show activity/ });
    expect(within(table).getByText('Not recorded')).toBeInTheDocument();
  });

  it('searches what a line shows (dog, class, who, what happened) and prints the same lines', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockResolvedValue([
      rows[0],
      {
        ...rows[0],
        occurredAt: '2026-12-06T15:00:00Z',
        kind: 'status_change',
        actorName: 'Pat Smith',
        dogName: 'Willow',
        className: 'Container Novice',
        detail: { previous: 'pending', new: 'accepted' },
      },
    ]);
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    const table = await screen.findByRole('table', { name: /Show activity/ });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Search activity'), { target: { value: 'willow' } });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(
      within(table).getByText(/Willow in Container Novice: Pending to Accepted/)
    ).toBeInTheDocument();
    expect(screen.getByTitle('Show activity printout').getAttribute('srcdoc') ?? '').not.toContain(
      'Results file sent to AKC'
    );
    fireEvent.change(screen.getByLabelText('Search activity'), {
      target: { value: 'nobody here' },
    });
    expect(screen.getByText('No activity matches this search or filter.')).toBeInTheDocument();
  });

  it('says the list may be cut off at the server cap', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockResolvedValue(Array.from({ length: 1000 }, () => rows[0]));
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    expect(
      await screen.findByText('Showing the newest 1,000 events. Older matches may exist.')
    ).toBeInTheDocument();
  });

  it('shows no table, no printout and a retry when the read fails, then recovers', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockRejectedValueOnce(new Error('offline'));
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load/);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Show activity printout')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('table', { name: /Show activity/ })).toBeInTheDocument();
    expect(screen.getByTitle('Show activity printout')).toBeInTheDocument();
  });

  it('after a collapse, reopening offline shows the connection message and nothing to print, then only the new read', async () => {
    const user = userEvent.setup();
    const second: ShowActivityRow[] = [{ ...rows[0], detail: { organization: 'UKC' } }];
    vi.mocked(getShowActivity).mockResolvedValueOnce(rows).mockResolvedValueOnce(second);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />,
      { queryClient }
    );
    const trigger = screen.getByRole('button', { name: /Show activity/ });
    await user.click(trigger);
    expect(await screen.findByRole('table', { name: /Show activity/ })).toBeInTheDocument();
    await user.click(trigger);

    online.value = false;
    onlineManager.setOnline(false);
    rerender(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />
    );
    await user.click(trigger);
    expect(await screen.findByRole('status')).toHaveTextContent(/needs a connection/);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^More$/ })).not.toBeInTheDocument();

    online.value = true;
    onlineManager.setOnline(true);
    rerender(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />
    );
    const table = await screen.findByRole('table', { name: /Show activity/ });
    expect(within(table).getByText('Results file sent to UKC')).toBeInTheDocument();
    expect(within(table).queryByText('Results file sent to AKC')).not.toBeInTheDocument();
    expect(getShowActivity).toHaveBeenCalledTimes(2);
  });
});
