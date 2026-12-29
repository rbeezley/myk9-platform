import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import AdminDashboard from './AdminDashboard';

const nowIso = new Date(Date.now() - 60_000).toISOString();

type QueryState = { data?: unknown; error: unknown; isLoading: boolean };
const tickets: { state: QueryState } = { state: { data: [], error: null, isLoading: false } };
const roleRequests: { state: QueryState } = { state: { data: [], error: null, isLoading: false } };

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ firstName: 'Pat' }) }));
vi.mock('@/features/admin-system-health/useSystemHealthSnapshots', () => ({
  useSystemHealthSnapshots: () => ({
    isLoading: false,
    error: null,
    data: {
      latest: {
        id: 'snap',
        createdAt: nowIso,
        source: 'daily-health-check',
        overallStatus: 'ok',
        runDurationMs: 100,
        checks: [],
      },
      history: [],
    },
  }),
}));
vi.mock('@/features/admin-system-health/useOpenRefundIds', () => ({
  useOpenRefundIds: () => null,
}));
vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: () => ({ isLoading: false, error: null, data: [] }),
}));
vi.mock('@/features/admin-overview/useAdminOverview', () => ({
  useAdminOverview: () => ({ data: undefined, error: null, isLoading: false }),
}));
vi.mock('@/features/admin-overview/useSentryDashboardMetrics', () => ({
  useSentryDashboardMetrics: () => ({ data: undefined, error: null, isLoading: false }),
}));
vi.mock('@/features/support/useSupportTickets', () => ({
  useSupportTickets: () => tickets.state,
}));
vi.mock('@/features/admin-overview/useAdminRoleRequests', () => ({
  useAdminRoleRequests: () => roleRequests.state,
}));
vi.mock('./useWaitingClubs', () => ({
  useWaitingClubs: () => ({ count: 0, rows: [], isPending: false, isError: false }),
}));

const ticket = {
  id: 't1',
  ownerId: 'u1',
  ownerName: 'Pat Exhibitor',
  subject: 'Cannot see my entries',
  status: 'open',
  isShowDayPriority: false,
  diagnostics: {},
  showId: null,
  createdAt: nowIso,
  updatedAt: nowIso,
};
const request = {
  id: 'r1',
  requestedRole: 'secretary',
  clubName: 'Lone Star Club',
  status: 'pending',
  requesterName: 'Sam Secretary',
  createdAt: nowIso,
};

describe('AdminDashboard tickets and role requests', () => {
  beforeEach(() => {
    tickets.state = { data: [], error: null, isLoading: false };
    roleRequests.state = { data: [], error: null, isLoading: false };
  });

  it('lists an open ticket and a pending request with their deep links', () => {
    tickets.state = { data: [ticket], error: null, isLoading: false };
    roleRequests.state = { data: [request], error: null, isLoading: false };
    render(<AdminDashboard />);

    expect(screen.getByText('Cannot see my entries')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open ticket' })).toHaveAttribute(
      'href',
      '/admin/support?ticketId=t1'
    );
    expect(screen.getByRole('link', { name: 'Review request' })).toHaveAttribute(
      'href',
      '/admin/role-requests?request=r1'
    );
    expect(screen.getByRole('link', { name: /waiting on their reply/i })).toHaveAttribute(
      'href',
      '/admin/support?status=waiting'
    );
  });

  it('shows a could-not-be-read row, not an all-clear, when a query fails', () => {
    tickets.state = { data: undefined, error: new Error('boom'), isLoading: false };
    render(<AdminDashboard />);
    expect(screen.getByText('Support tickets could not be read')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is waiting on you.')).not.toBeInTheDocument();
  });

  it.each([
    ['tickets', () => (tickets.state = { data: undefined, error: null, isLoading: true })],
    [
      'role requests',
      () => (roleRequests.state = { data: undefined, error: null, isLoading: true }),
    ],
  ])('never claims nothing is waiting while %s load', (_name, load) => {
    load();
    render(<AdminDashboard />);
    expect(screen.queryByText('Nothing is waiting on you.')).not.toBeInTheDocument();
  });
});
