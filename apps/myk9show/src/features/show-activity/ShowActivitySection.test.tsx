import { vi } from 'vitest';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import { printIframe } from '@/pages/secretary/ReportsPage/reportPreviewUtils';
import { ShowActivitySection } from './ShowActivitySection';
import { getShowActivity } from './api';
import type { ShowActivityRow } from './types';

const online = vi.hoisted(() => ({ value: true }));
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => online.value,
}));
vi.mock('./api', () => ({ getShowActivity: vi.fn() }));
vi.mock('@/pages/secretary/ReportsPage/reportPreviewUtils', () => ({
  printIframe: vi.fn(() => 'printed'),
}));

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

const willow: ShowActivityRow = {
  ...rows[0]!,
  occurredAt: '2026-12-06T15:00:00Z',
  kind: 'status_change',
  actorName: 'Pat Smith',
  dogName: 'Willow',
  className: 'Container Novice',
  detail: { previous: 'pending', new: 'accepted' },
};

type User = ReturnType<typeof userEvent.setup>;

const renderSection = (queryClient?: QueryClient) =>
  render(
    <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />,
    queryClient ? { queryClient } : undefined
  );

const openSection = (user: User) =>
  user.click(screen.getByRole('button', { name: /Show activity/ }));
const activityList = () => screen.findByRole('list', { name: /Show activity/ });

async function printItem(user: User) {
  await user.click(screen.getByRole('button', { name: /^More$/ }));
  return screen.findByRole('menuitem', { name: /Print activity/ });
}

const printout = () => screen.queryByTitle('Show activity printout');

describe('ShowActivitySection (MYK9-1948)', () => {
  beforeEach(() => {
    online.value = true;
    onlineManager.setOnline(true);
    vi.mocked(getShowActivity).mockReset();
    vi.mocked(getShowActivity).mockResolvedValue(rows);
    vi.mocked(printIframe).mockClear();
  });

  it('reads nothing until it is opened', () => {
    renderSection();
    expect(getShowActivity).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Show activity/ })).toBeInTheDocument();
  });

  it('on a wide screen, lists the show in a table in the show time zone (MYK9-3253)', async () => {
    mockViewportWidth(1280);
    const user = userEvent.setup();
    renderSection();
    await openSection(user);
    expect(getShowActivity).toHaveBeenCalledWith('s1');
    const table = await screen.findByRole('table', { name: /Show activity/ });
    expect(
      within(table).getByRole('columnheader', { name: 'Date & time (CT)' })
    ).toBeInTheDocument();
    expect(within(table).getByText('Results file sent to AKC')).toBeInTheDocument();
    expect(within(table).getByText('Dec 6, 7:30 PM')).toBeInTheDocument();
    expect(within(table).getByText('Richard Beezley')).toBeInTheDocument();
    // Only one layout is built.
    expect(screen.queryByRole('list', { name: /Show activity/ })).not.toBeInTheDocument();
  });

  it('on a phone, lists each event as one stacked line and builds no table', async () => {
    const user = userEvent.setup();
    renderSection();
    await openSection(user);
    const list = await activityList();
    expect(within(list).getByText('Results file sent to AKC')).toBeInTheDocument();
    expect(within(list).getByText('Dec 6, 7:30 PM CT')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('builds the printout only when Print is chosen, from the shown lines, and prints it once', async () => {
    const user = userEvent.setup();
    renderSection();
    await openSection(user);
    await activityList();
    expect(printout()).not.toBeInTheDocument();

    await user.click(await printItem(user));
    const frame = printout()!;
    expect(frame).toHaveAttribute('aria-hidden', 'true');
    expect(frame.getAttribute('srcdoc') ?? '').toContain('Results file sent to AKC');
    fireEvent.load(frame);
    fireEvent.load(frame);
    expect(printIframe).toHaveBeenCalledTimes(1);
  });

  it('says "Not recorded" when no actor was stored, and never fills one in', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockResolvedValue([
      { ...rows[0]!, kind: 'email', actorName: null, detail: { email_type: 'confirmation' } },
    ]);
    renderSection();
    await openSection(user);
    expect(within(await activityList()).getByText(/Not recorded/)).toBeInTheDocument();
  });

  it('searches what a line shows (dog, class, who, what happened) and prints the same lines', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockResolvedValue([rows[0]!, willow]);
    renderSection();
    await openSection(user);
    const list = await activityList();
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    fireEvent.change(screen.getByLabelText('Search activity'), { target: { value: 'willow' } });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    expect(
      within(list).getByText('Willow in Container Novice: Pending to Accepted')
    ).toBeInTheDocument();

    await user.click(await printItem(user));
    const markup = printout()!.getAttribute('srcdoc') ?? '';
    expect(markup).toContain('Willow in Container Novice: Pending to Accepted');
    expect(markup).toContain('matching &quot;willow&quot;');
    expect(markup).not.toContain('Results file sent to AKC');

    fireEvent.change(screen.getByLabelText('Search activity'), {
      target: { value: 'nobody here' },
    });
    expect(
      await screen.findByText('No activity matches this search or filter.')
    ).toBeInTheDocument();
  });

  it('says the list may be cut off at the server cap', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockResolvedValue(Array.from({ length: 1000 }, () => rows[0]!));
    renderSection();
    await openSection(user);
    expect(
      await screen.findByText('Showing the newest 1,000 events. Older matches may exist.')
    ).toBeInTheDocument();
  });

  it('shows no list, cannot print, and offers a retry when the read fails, then recovers', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockRejectedValueOnce(new Error('offline'));
    renderSection();
    await openSection(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load/);
    expect(screen.queryByRole('list', { name: /Show activity/ })).not.toBeInTheDocument();
    const disabledPrint = await printItem(user);
    expect(disabledPrint).toHaveAttribute('aria-disabled', 'true');
    await user.click(disabledPrint);
    expect(printout()).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: /Try again/ }));
    await activityList();
    const print = await printItem(user);
    expect(print).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(print);
    expect(printout()).toBeInTheDocument();
  });

  it('after a collapse, reopening offline shows the connection message and nothing to print, then prints only the new read', async () => {
    const user = userEvent.setup();
    const second: ShowActivityRow[] = [{ ...rows[0]!, detail: { organization: 'UKC' } }];
    vi.mocked(getShowActivity).mockResolvedValueOnce(rows).mockResolvedValueOnce(second);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = renderSection(queryClient);
    const trigger = screen.getByRole('button', { name: /Show activity/ });
    await user.click(trigger);
    await activityList();
    await user.click(await printItem(user));
    expect(printout()).toBeInTheDocument();
    await user.click(trigger);

    online.value = false;
    onlineManager.setOnline(false);
    rerender(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />
    );
    await user.click(trigger);
    expect(await screen.findByRole('status')).toHaveTextContent(/needs a connection/);
    expect(screen.queryByRole('list', { name: /Show activity/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^More$/ })).not.toBeInTheDocument();
    expect(printout()).not.toBeInTheDocument();

    online.value = true;
    onlineManager.setOnline(true);
    rerender(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />
    );
    const list = await activityList();
    expect(within(list).getByText('Results file sent to UKC')).toBeInTheDocument();
    expect(within(list).queryByText('Results file sent to AKC')).not.toBeInTheDocument();
    // The printout built from the first read is gone; a new one holds only the new read.
    expect(printout()).not.toBeInTheDocument();
    await user.click(await printItem(user));
    const markup = printout()!.getAttribute('srcdoc') ?? '';
    expect(markup).toContain('Results file sent to UKC');
    expect(markup).not.toContain('Results file sent to AKC');
    expect(getShowActivity).toHaveBeenCalledTimes(2);
  });
});
