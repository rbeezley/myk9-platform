import { vi } from 'vitest';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@/test/utils/testUtils';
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

  it('reads the show once opened and puts the report, in the show time zone, in a frame', async () => {
    const user = userEvent.setup();
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    expect(getShowActivity).toHaveBeenCalledWith('s1');
    const frame = await waitFor(() => {
      const el = screen.getByTitle('Show activity');
      expect(el).toBeInTheDocument();
      return el as HTMLIFrameElement;
    });
    const markup = frame.getAttribute('srcdoc') ?? '';
    expect(markup).toContain('Results file sent to AKC');
    expect(markup).toContain('7:30 PM');
    expect(markup).toContain('Richard Beezley');
    expect(screen.getByRole('button', { name: /Print/ })).toBeEnabled();
  });

  it('shows no frame and a retry when the read fails, then recovers', async () => {
    const user = userEvent.setup();
    vi.mocked(getShowActivity).mockRejectedValueOnce(new Error('offline'));
    render(<ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />);
    await user.click(screen.getByRole('button', { name: /Show activity/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load/);
    expect(screen.queryByTitle('Show activity')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Print/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByTitle('Show activity')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Print/ })).toBeEnabled();
  });

  it('after a collapse, reopening offline shows the connection message and no printable frame, then only the new read', async () => {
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
    expect(await screen.findByTitle('Show activity')).toBeInTheDocument();
    await user.click(trigger);

    online.value = false;
    onlineManager.setOnline(false);
    rerender(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />
    );
    await user.click(trigger);
    expect(await screen.findByRole('status')).toHaveTextContent(/needs a connection/);
    expect(screen.queryByTitle('Show activity')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print/ })).not.toBeInTheDocument();

    online.value = true;
    onlineManager.setOnline(true);
    rerender(
      <ShowActivitySection showId="s1" showName="Winter Trial" timeZone="America/Chicago" />
    );
    const frame = (await screen.findByTitle('Show activity')) as HTMLIFrameElement;
    const markup = frame.getAttribute('srcdoc') ?? '';
    expect(markup).toContain('Results file sent to UKC');
    expect(markup).not.toContain('Results file sent to AKC');
    expect(getShowActivity).toHaveBeenCalledTimes(2);
  });
});
