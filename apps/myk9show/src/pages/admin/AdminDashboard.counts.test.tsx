import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import AdminDashboard from './AdminDashboard';

const nowIso = new Date(Date.now() - 60_000).toISOString();

const check = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  label: key,
  status: 'ok',
  detail: 'fine',
  checkedAt: nowIso,
  verification: 'proven',
  ...over,
});

const liveRefundAlert = {
  id: 'a1',
  createdAt: nowIso,
  source: 'stripe-webhook',
  severity: 'error',
  title: 'Refund awaiting approval',
  detail: {
    amount_cents: 3500,
    checkout_session_id: 'cs_1',
    html: '<p>$35.00 USD is owed on <code>pi_1</code></p>',
    kind: 'entry_payment_link',
    payment_intent_id: 'pi_1',
    refund_request_id: 'rr-1',
  },
  dedupeKey: 'refund-request-rr-1',
  resolvedAt: null,
  resolvedBy: null,
};
const otherAlert = {
  ...liveRefundAlert,
  id: 'a3',
  title: 'Password reset email bounced',
  detail: { failure_category: 'hard_bounce' },
  dedupeKey: 'other-3',
};
const resolvedAlert = { ...liveRefundAlert, id: 'a2', resolvedAt: nowIso, dedupeKey: 'other' };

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
        overallStatus: 'warn',
        runDurationMs: 100,
        checks: checkState.allUnprovable
          ? [
              check('payout_cron', { status: 'warn', verification: 'unprovable' }),
              check('background_jobs', { status: 'warn', verification: 'unprovable' }),
            ]
          : [
              check('background_jobs'),
              check('payout_ledger'),
              check('payout_cron', { status: 'warn', verification: 'unprovable' }),
            ],
      },
      history: [],
    },
  }),
}));
const openRefundIds = vi.hoisted(() => ({
  value: null as { ids: ReadonlySet<string>; readAt: number } | null,
}));
const checkState = vi.hoisted(() => ({ allUnprovable: false, extraAlert: false }));
vi.mock('@/features/admin-system-health/useOpenRefundIds', () => ({
  useOpenRefundIds: () => openRefundIds.value,
}));
vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: () => ({
    isLoading: false,
    error: null,
    data: checkState.extraAlert
      ? [liveRefundAlert, resolvedAlert, otherAlert]
      : [liveRefundAlert, resolvedAlert],
  }),
}));
vi.mock('@/features/admin-overview/useAdminOverview', () => ({
  useAdminOverview: () => ({ data: undefined, error: null, isLoading: false }),
}));
vi.mock('@/features/admin-overview/useSentryDashboardMetrics', () => ({
  useSentryDashboardMetrics: () => ({ data: undefined, error: null, isLoading: false }),
}));
vi.mock('@/features/support/useSupportTickets', () => ({
  useSupportTickets: () => ({ data: [], error: null, isLoading: false }),
}));
vi.mock('@/features/admin-overview/useAdminRoleRequests', () => ({
  useAdminRoleRequests: () => ({ data: [], error: null, isLoading: false }),
}));
vi.mock('./useWaitingClubs', () => ({
  useWaitingClubs: () => ({ count: 0, rows: [], isPending: false, isError: false }),
}));

describe('AdminDashboard counts and alert wording (MYK9-2538 PR 2b)', () => {
  beforeEach(() => {
    openRefundIds.value = null;
    checkState.allUnprovable = false;
    checkState.extraAlert = false;
  });

  it('prints a dash, not 0/0, when every check is unprovable, and keeps the note', () => {
    checkState.allUnprovable = true;
    render(<AdminDashboard />);
    expect(screen.queryByText('0/0')).not.toBeInTheDocument();
    expect(screen.getByText(/2 checks cannot be verified from here/)).toBeInTheDocument();
  });

  it('still counts and words a refund alert whose request is open in the queue', () => {
    openRefundIds.value = { ids: new Set(['rr-1']), readAt: Date.now() };
    render(<AdminDashboard />);
    expect(screen.getByText('all open alerts, warnings included')).toBeInTheDocument();
    expect(
      screen.getAllByText('Payment-link entries that could not be honored · Amount: $35.00')
    ).toHaveLength(1);
  });

  it('counts the refund alert in Open alerts even though System health leaves it out', () => {
    checkState.extraAlert = true;
    openRefundIds.value = { ids: new Set(['rr-1']), readAt: Date.now() };
    render(<AdminDashboard />);
    // System health would list one alert here (the refund alert is the open refund request).
    const tile = screen.getByText('Open alerts').closest('a');
    expect(tile).not.toBeNull();
    expect(within(tile as HTMLElement).getByText('2')).toBeInTheDocument();
  });

  it('leaves a check that cannot be verified out of Checks passing and says so', () => {
    render(<AdminDashboard />);
    // payout_cron is unprovable and the other two pass: 2/2, not 2/3.
    expect(screen.getByText('2/2')).toBeInTheDocument();
    expect(screen.queryByText('2/3')).not.toBeInTheDocument();
    expect(screen.getByText(/1 check cannot be verified from here/)).toBeInTheDocument();
  });

  it('counts only unresolved alerts and says what Open alerts counts', () => {
    render(<AdminDashboard />);
    expect(screen.getByText('all open alerts, warnings included')).toBeInTheDocument();
    expect(
      screen.getAllByText('Payment-link entries that could not be honored · Amount: $35.00')
    ).toHaveLength(1);
  });

  it('reads the alert in plain words in Needs a look', () => {
    render(<AdminDashboard />);
    const row = screen.getByText('Payment-link entries that could not be honored · Amount: $35.00');
    expect(row).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/kind:|amount_cents|entry_payment_link/);
  });

  it('says what Needs a look counts', () => {
    render(<AdminDashboard />);
    expect(
      screen.getByText(/Failing or unverified checks, unresolved alerts, open support tickets/)
    ).toBeInTheDocument();
  });
});
