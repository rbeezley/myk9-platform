import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@/test/utils/testUtils';
import { UrlProbe, readUrlParams } from '@/test/utils/UrlProbe';
import { render } from '@/test/utils/testUtils';
import SupportInboxPage from '../SupportInboxPage';
import { SUPPORT_EMPTY_MESSAGES } from '../supportInboxViews';
import type { SupportTicket } from '@/features/support/supportTickets';

const mockMutate = vi.fn();
const mockTagMutate = vi.fn();
const mockRefetch = vi.fn();

const hookState = vi.hoisted(() => ({
  tickets: [] as SupportTicket[],
  isLoading: false,
  isFetching: false,
  error: null as unknown,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'admin-1' } }),
}));

vi.mock('@/features/support/useSupportTickets', () => ({
  useSupportTickets: () => ({
    data: hookState.tickets,
    isLoading: hookState.isLoading,
    isFetching: hookState.isFetching,
    error: hookState.error,
    refetch: mockRefetch,
  }),
  useUpdateSupportTicketQuestionTag: () => ({
    mutate: mockTagMutate,
    isPending: false,
    error: null,
  }),
  useUpdateSupportTicketStatus: () => ({
    mutate: mockMutate,
    isPending: false,
    error: null,
  }),
}));

vi.mock('@/features/support/SupportTicketThread', () => ({
  SupportTicketThread: ({ ticketId, isOperator }: { ticketId: string; isOperator?: boolean }) => (
    <div data-testid="support-thread">
      {ticketId}:{String(isOperator)}
    </div>
  ),
}));

function viewPicker() {
  return screen.getByRole('combobox', { name: 'View: Support tickets' });
}

function makeTicket(overrides: Partial<SupportTicket> = {}): SupportTicket {
  return {
    id: 'ticket-1',
    ownerId: 'owner-1',
    subject: 'Ring gate is blocked',
    status: 'open',
    isShowDayPriority: true,
    showId: 'show-1',
    createdAt: '2026-07-05T12:00:00.000Z',
    updatedAt: '2026-07-05T12:05:00.000Z',
    diagnostics: {
      user: { authUserId: 'owner-1', databaseUserId: null, role: 'secretary' },
      route: '/at-show/show-1',
      context: { showId: null, trialId: null, entryId: null },
      app: { version: '1.0.0', capturedAt: '2026-07-05T12:00:00.000Z' },
      connectivity: {
        online: false,
        replication: {
          status: 'stalled',
          lastSyncAt: null,
          queueSize: 3,
          conflictCount: 1,
          errorCount: 2,
          watermark: null,
        },
      },
      clientErrors: [{ message: 'Sync failed', source: 'replication', timestamp: 'now' }],
    },
    ...overrides,
  };
}

describe('SupportInboxPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hookState.isLoading = false;
    hookState.isFetching = false;
    hookState.error = null;
    hookState.tickets = [
      makeTicket(),
      makeTicket({
        id: 'ticket-2',
        subject: 'Payment receipt question',
        status: 'waiting',
        isShowDayPriority: false,
      }),
    ];
  });

  it('renders the selected ticket thread and diagnostics for site admins', () => {
    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-2' });

    expect(screen.getAllByRole('heading', { name: 'Support Inbox' })).toHaveLength(2);
    expect(screen.getAllByText('Payment receipt question').length).toBeGreaterThan(0);
    expect(screen.getByTestId('support-thread')).toHaveTextContent('ticket-2:true');
    expect(screen.getByText('Diagnostics')).toBeInTheDocument();
    expect(screen.getAllByText('/at-show/show-1').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Open reported page/i })).toHaveAttribute(
      'href',
      '/at-show/show-1'
    );
    expect(screen.queryByRole('link', { name: /Open sync monitoring/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open user access/i })).toHaveAttribute(
      'href',
      '/admin/users?userId=owner-1'
    );
    expect(screen.getByText('Next checks')).toBeInTheDocument();
  });

  it('links the sender to her person record and names her on the access action', () => {
    hookState.tickets = [
      makeTicket({
        ownerName: 'Jane Exhibitor',
        ownerPersonId: 'person-9',
        ownerEmail: 'j@x.test',
      }),
    ];
    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    expect(screen.getByRole('link', { name: 'Jane Exhibitor' })).toHaveAttribute(
      'href',
      '/people/person-9'
    );
    expect(
      screen.getByRole('link', { name: /Open user access for Jane Exhibitor/i })
    ).toHaveAttribute('href', '/admin/users?userId=person-9');
  });

  it('underlines the sender link without hovering so it reads as a link', () => {
    hookState.tickets = [makeTicket({ ownerName: 'Jane Exhibitor', ownerPersonId: 'person-9' })];
    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    expect(screen.getByRole('link', { name: 'Jane Exhibitor' })).toHaveClass('underline');
  });

  it('keeps the sender as plain text when she has no person record', () => {
    hookState.tickets = [makeTicket({ ownerName: 'Jane Exhibitor' })];
    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    expect(screen.getByText(/Owner Jane Exhibitor/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Jane Exhibitor' })).not.toBeInTheDocument();
  });

  it('gives every detail action the 44px floor and triage text the 14px floor (MYK9-1534, MYK9-1535)', () => {
    hookState.tickets = [makeTicket({ isShowDayPriority: true })];
    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    for (const name of [/^Needs my reply$/, /^Waiting on their reply$/, /^Resolved$/]) {
      expect(screen.getByRole('button', { name })).toHaveClass('min-h-11');
    }
    expect(screen.getByRole('button', { name: /copy/i })).toHaveClass('min-h-11');
    for (const name of [/Open reported page/i, /Open user access/i, /Check system health/i]) {
      expect(screen.getByRole('link', { name })).toHaveClass('min-h-11');
    }
    expect(screen.getByText('Show day')).toHaveClass('text-xs');
  });

  it('defaults to Needs my reply, counts every status, and says what it is showing', () => {
    hookState.tickets = [
      makeTicket({ id: 't-open-1' }),
      makeTicket({ id: 't-open-2', subject: 'Second open' }),
      makeTicket({ id: 't-wait', subject: 'Waiting one', status: 'waiting' }),
      makeTicket({ id: 't-done', subject: 'Done one', status: 'resolved' }),
    ];

    render(<SupportInboxPage />, { initialRoute: '/admin/support' });

    expect(viewPicker()).toHaveTextContent('Needs my reply (2)');
    expect(screen.getByText('Showing 2 of 4 tickets.')).toBeInTheDocument();
    expect(screen.getByText('Second open')).toBeInTheDocument();
    expect(screen.queryByText('Waiting one')).not.toBeInTheDocument();
    expect(screen.queryByText('Done one')).not.toBeInTheDocument();
  });

  it('applies the URL status on mount and ignores an unknown value', () => {
    hookState.tickets = [
      makeTicket({ id: 't-open', subject: 'Open one' }),
      makeTicket({ id: 't-wait', subject: 'Waiting one', status: 'waiting' }),
    ];

    const { unmount } = render(<SupportInboxPage />, {
      initialRoute: '/admin/support?status=waiting',
    });
    expect(viewPicker()).toHaveTextContent('Waiting on their reply (1)');
    expect(screen.getAllByText('Waiting one').length).toBeGreaterThan(0);
    expect(screen.queryByText('Open one')).not.toBeInTheDocument();
    unmount();

    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=bogus' });
    expect(viewPicker()).toHaveTextContent('Needs my reply (1)');
  });

  it('writes the picked view to the URL, drops the ticket, and keeps unrelated params', async () => {
    hookState.tickets = [
      makeTicket({ id: 't-open', subject: 'Open one' }),
      makeTicket({ id: 't-wait', subject: 'Waiting one', status: 'waiting' }),
    ];
    const { user } = render(
      <>
        <SupportInboxPage />
        <UrlProbe />
      </>,
      { initialRoute: '/admin/support?ticketId=t-open&tab=keep' }
    );

    await user.click(viewPicker());
    await user.click(await screen.findByRole('option', { name: 'Waiting on their reply (1)' }));

    const params = readUrlParams(screen.getByTestId('url-search').textContent);
    expect(params.get('status')).toBe('waiting');
    expect(params.get('ticketId')).toBeNull();
    expect(params.get('tab')).toBe('keep');
    expect(screen.getAllByText('Waiting one').length).toBeGreaterThan(0);

    // Back to the default view clears the param instead of writing status=open.
    await user.click(viewPicker());
    await user.click(await screen.findByRole('option', { name: 'Needs my reply (1)' }));
    const back = readUrlParams(screen.getByTestId('url-search').textContent);
    expect(back.get('status')).toBeNull();
    expect(back.get('tab')).toBe('keep');
  });

  it('"Show all tickets" widens to All in one URL update', async () => {
    hookState.tickets = [
      makeTicket({ id: 't-open', subject: 'Open one' }),
      makeTicket({ id: 't-wait', subject: 'Waiting one', status: 'waiting' }),
    ];
    const { user } = render(
      <>
        <SupportInboxPage />
        <UrlProbe />
      </>,
      { initialRoute: '/admin/support?ticketId=t-open&tab=keep' }
    );

    await user.click(screen.getByRole('button', { name: 'Show all tickets' }));

    const params = readUrlParams(screen.getByTestId('url-search').textContent);
    expect(params.get('status')).toBe('all');
    expect(params.get('ticketId')).toBeNull();
    expect(params.get('tab')).toBe('keep');
    expect(screen.getByText('Showing all 2 tickets.')).toBeInTheDocument();
    expect(screen.getAllByText('Waiting one').length).toBeGreaterThan(0);
  });

  it('renders a resolved owner identity', () => {
    hookState.tickets = [
      makeTicket({ ownerName: 'Jane Exhibitor', ownerEmail: 'jane@example.com' }),
    ];

    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    expect(screen.getByText(/Owner Jane Exhibitor · jane@example.com/)).toBeInTheDocument();
  });

  it('keeps the UUID fallback for an unresolved owner', () => {
    hookState.tickets = [makeTicket({ id: 'ticket-2', ownerId: 'unresolved-owner' })];

    render(<SupportInboxPage />, {
      initialRoute: '/admin/support?status=all&ticketId=ticket-2',
    });

    expect(screen.getByText(/Owner unresolv/)).toBeInTheDocument();
  });

  it('updates status from the detail controls', async () => {
    const { user } = render(<SupportInboxPage />, {
      initialRoute: '/admin/support?status=all&ticketId=ticket-1',
    });

    await user.click(screen.getByRole('button', { name: /^Resolved$/ }));

    expect(mockMutate).toHaveBeenCalledWith('resolved');
  });

  it('tags the selected ticket with one choice from the question bank (MYK9-2398)', async () => {
    const { user } = render(<SupportInboxPage />, {
      initialRoute: '/admin/support?status=all&ticketId=ticket-1',
    });

    await user.click(screen.getByRole('combobox', { name: 'Question' }));
    await user.click(await screen.findByRole('option', { name: /^S-06:/ }));

    expect(mockTagMutate).toHaveBeenCalledWith('S-06');
  });

  it('shows a diagnostics empty state and copy action when no direct route exists', () => {
    hookState.tickets = [
      makeTicket({
        diagnostics: {
          ...makeTicket().diagnostics,
          route: null,
          context: { showId: null, trialId: null, entryId: null },
          user: { authUserId: null, databaseUserId: null, role: null },
          connectivity: {
            online: true,
            replication: {
              status: null,
              lastSyncAt: null,
              queueSize: null,
              conflictCount: null,
              errorCount: null,
              watermark: null,
            },
          },
          clientErrors: [],
        },
        showId: null,
        subject: 'General question',
      }),
    ];

    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    // MYK9-2400: even with no captured route, the sender's summary is one tap away.
    expect(screen.getByRole('link', { name: /sender summary/i })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/admin\/users\?userId=.+&panel=summary$/)
    );
    expect(screen.getByRole('link', { name: /Copy ticket link/i })).toHaveAttribute(
      'href',
      '/admin/support?ticketId=ticket-1'
    );
  });

  it('renders a populated ticket-query failure as unavailable without success claims', () => {
    hookState.error = new Error('Support service timed out.');

    render(<SupportInboxPage />, { initialRoute: '/admin/support?status=all&ticketId=ticket-1' });

    expect(screen.getByRole('alert')).toHaveTextContent('Support service timed out.');
    expect(viewPicker()).toHaveTextContent('All (—)');
    expect(viewPicker()).not.toHaveTextContent('(0)');
    expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.queryByText('Ring gate is blocked')).not.toBeInTheDocument();
    expect(screen.queryByText(SUPPORT_EMPTY_MESSAGES.all)).not.toBeInTheDocument();
    expect(screen.queryByText('No ticket selected')).not.toBeInTheDocument();
    expect(screen.queryByText('Diagnostics')).not.toBeInTheDocument();
  });

  it.each([new Error(''), new Error('   '), 'request failed'])(
    'uses meaningful fallback copy for a failure without a usable message: %p',
    error => {
      hookState.error = error;

      render(<SupportInboxPage />, { initialRoute: '/admin/support' });

      expect(screen.getByRole('alert')).toHaveTextContent(
        "We couldn't load support tickets. Ticket availability is unknown."
      );
      expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
      expect(screen.queryByText(SUPPORT_EMPTY_MESSAGES.open)).not.toBeInTheDocument();
    }
  );

  it('keeps counts unavailable and success states hidden during initial loading', () => {
    hookState.tickets = [];
    hookState.isLoading = true;
    hookState.isFetching = true;

    render(<SupportInboxPage />, { initialRoute: '/admin/support' });

    expect(screen.getByRole('status')).toHaveTextContent('Loading support tickets');
    expect(viewPicker()).toHaveTextContent('Needs my reply (—)');
    expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(SUPPORT_EMPTY_MESSAGES.open)).not.toBeInTheDocument();
    expect(screen.queryByText('No ticket selected')).not.toBeInTheDocument();
    expect(screen.queryByText('Ring gate is blocked')).not.toBeInTheDocument();
  });

  it('reissues the query from the keyboard and recovers to current ticket data', async () => {
    hookState.tickets = [];
    hookState.error = new Error('Temporary failure');
    const { user, rerender } = render(<SupportInboxPage />, {
      initialRoute: '/admin/support?status=all',
    });

    screen.getByRole('button', { name: 'Try again' }).focus();
    await user.keyboard('{Enter}');

    expect(mockRefetch).toHaveBeenCalledTimes(1);

    hookState.error = null;
    hookState.tickets = [makeTicket()];
    rerender(<SupportInboxPage />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(viewPicker()).toHaveTextContent('All (1)');
    expect(screen.getByRole('heading', { name: 'Ring gate is blocked' })).toBeInTheDocument();
    expect(screen.getByTestId('support-thread')).toHaveTextContent('ticket-1:true');
  });

  it('recovers from a query failure to a genuine empty result', async () => {
    hookState.tickets = [];
    hookState.error = new Error('Temporary failure');
    const { user, rerender } = render(<SupportInboxPage />, {
      initialRoute: '/admin/support',
    });

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    hookState.error = null;
    rerender(<SupportInboxPage />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(viewPicker()).toHaveTextContent('Needs my reply (0)');
    expect(screen.getByText('No tickets need your reply')).toBeInTheDocument();
    expect(screen.getByText('No ticket selected')).toBeInTheDocument();
  });

  it('prevents stacked retries while the ticket query is fetching', () => {
    hookState.tickets = [];
    hookState.error = new Error('Temporary failure');
    hookState.isFetching = true;

    render(<SupportInboxPage />, { initialRoute: '/admin/support' });

    expect(screen.getByRole('button', { name: 'Trying again…' })).toBeDisabled();
  });
});

describe('SupportInboxPage queue rows (MYK9-3744)', () => {
  const question = (id: string, text: string) =>
    makeTicket({
      id,
      subject: `Mock test · Closing question ${text}`,
      isShowDayPriority: false,
      diagnostics: { ...makeTicket().diagnostics, kind: 'mock-test' },
    });

  beforeEach(() => {
    vi.clearAllMocks();
    hookState.isLoading = false;
    hookState.error = null;
    hookState.tickets = [question('ticket-1', '1'), question('ticket-2', '2')];
  });

  it('shows the part of a mock-test subject that differs, keeping the full name accessible', () => {
    render(<SupportInboxPage />, { initialRoute: '/admin/support?ticketId=ticket-2' });

    const row = screen.getByRole('button', { name: /Mock test ·\s*Closing question 2/ });
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(within(row).getByText('Closing question 2')).toBeInTheDocument();
    expect(within(row).getByText('Needs my reply')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Mock test ·\s*Closing question 1/ })
    ).not.toHaveAttribute('aria-current');
  });

  it('names who is waiting on whom on the status buttons and the empty queue', () => {
    hookState.tickets = [makeTicket({ status: 'resolved' })];
    render(<SupportInboxPage />, { initialRoute: '/admin/support?ticketId=ticket-1' });

    expect(screen.getByText('No tickets need your reply')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Needs my reply' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Waiting on their reply' })).toBeInTheDocument();
  });
});
