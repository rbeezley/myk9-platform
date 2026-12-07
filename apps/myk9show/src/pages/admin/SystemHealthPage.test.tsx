import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { useLocation } from 'react-router-dom';
import SystemHealthPage from './SystemHealthPage';
import type { SystemHealthSnapshot } from '@/features/admin-system-health/systemHealthTypes';
import type { SystemHealthData } from '@/features/admin-system-health/useSystemHealthSnapshots';
import {
  useRunSystemHealthCheck,
  useSystemHealthSnapshots,
} from '@/features/admin-system-health/useSystemHealthSnapshots';
import {
  useOperatorAlerts,
  useResolveOperatorAlert,
} from '@/features/admin-system-health/useOperatorAlerts';
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';

vi.mock('@/features/admin-system-health/useSystemHealthSnapshots', () => ({
  useSystemHealthSnapshots: vi.fn(),
  useRunSystemHealthCheck: vi.fn(),
  HISTORY_LIMIT: 7,
}));

// The unresolved-alerts section (OperatorAlertsSection) is mounted on this
// page but has its own dedicated test coverage — mock it out here so these
// tests stay isolated to the snapshot board and never issue a real
// operator_alerts read.
vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: vi.fn(),
  useResolveOperatorAlert: vi.fn(),
  OPERATOR_ALERTS_QUERY_KEY: ['admin', 'system-health', 'operator-alerts'],
}));

// The refund queue (MYK9-876). Since MYK9-2538 this page shows only its count,
// as a link to the "Waiting for you" block on /admin/payouts.
vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: vi.fn(() => ({ data: [], isLoading: false, error: null })),
  useApproveRefundRequest: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

/** The count line, a link to the block; never the refund section itself. */
function expectWaitingCountLink(text: RegExp | string) {
  const link = screen.getByRole('link', { name: text });
  expect(link).toHaveAttribute('href', '/admin/payouts#waiting-for-you');
  expect(screen.queryByText('Refunds awaiting approval')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Approve refund/ })).not.toBeInTheDocument();
}

const mockedHook = vi.mocked(useSystemHealthSnapshots);
const mockedRunHealthCheck = vi.mocked(useRunSystemHealthCheck);
const mockedOperatorAlertsHook = vi.mocked(useOperatorAlerts);
const mockedResolveOperatorAlertHook = vi.mocked(useResolveOperatorAlert);

type HookResult = ReturnType<typeof useSystemHealthSnapshots>;

function hookState(partial: {
  data?: SystemHealthData;
  isLoading?: boolean;
  error?: unknown;
}): HookResult {
  return {
    data: partial.data,
    isLoading: partial.isLoading ?? false,
    error: partial.error ?? null,
  } as unknown as HookResult;
}

function freshSnapshot(overrides: Partial<SystemHealthSnapshot> = {}): SystemHealthSnapshot {
  const nowIso = new Date(Date.now() - 60_000).toISOString();
  return {
    id: 'snap-fresh',
    createdAt: nowIso,
    source: 'daily-health-check',
    overallStatus: 'ok',
    checks: [
      {
        key: 'migrations',
        label: 'Migration parity',
        status: 'ok',
        detail: 'local and remote agree',
        checkedAt: nowIso,
        verification: 'proven' as const,
      },
      {
        key: 'edge-fns',
        label: 'Edge-function parity',
        status: 'warn',
        detail: 'one function drifted',
        checkedAt: nowIso,
        verification: 'proven' as const,
      },
    ],
    runDurationMs: 1500,
    ...overrides,
  };
}

function UrlProbe() {
  return <output data-testid="url-search">{useLocation().search}</output>;
}

describe('SystemHealthPage', () => {
  beforeEach(() => {
    mockedHook.mockReset();
    mockedRunHealthCheck.mockReset();
    mockedOperatorAlertsHook.mockReset();
    mockedResolveOperatorAlertHook.mockReset();
    // The page, the alert list and the count card all read the refund queue.
    vi.mocked(useRefundRequests).mockReset();
    vi.mocked(useRefundRequests).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useRefundRequests>);
    mockedOperatorAlertsHook.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useOperatorAlerts>);
    mockedResolveOperatorAlertHook.mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof useResolveOperatorAlert>);
    mockedRunHealthCheck.mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
      error: null,
      data: undefined,
    } as unknown as ReturnType<typeof useRunSystemHealthCheck>);
  });

  it('renders per-check rows for a fresh snapshot', () => {
    const latest = freshSnapshot();
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    // The verdict leads with a plain-language answer, not a status word.
    expect(screen.getByText(/nothing is failing/i)).toBeInTheDocument();
    expect(screen.getByText('Migration parity')).toBeInTheDocument();
    expect(screen.getByText('local and remote agree')).toBeInTheDocument();
    expect(screen.getByText('Edge-function parity')).toBeInTheDocument();
    // run duration is surfaced on the freshness band (fixture is 1500ms)
    expect(screen.getByText(/last run took 1\.5s/)).toBeInTheDocument();
  });

  async function pickView(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
    await user.click(screen.getByRole('combobox', { name: /view: filter checks by status/i }));
    await user.click(await screen.findByRole('option', { name }));
  }

  it('offers a real Run now action without discarding the selected filter', async () => {
    const latest = freshSnapshot();
    const mutateAsync = vi.fn().mockResolvedValue({ completed: true });
    mockedRunHealthCheck.mockReturnValue({
      mutateAsync,
      isPending: false,
      error: null,
      data: undefined,
    } as unknown as ReturnType<typeof useRunSystemHealthCheck>);
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    const { user } = render(<SystemHealthPage />);
    await pickView(user, /^Failing \(0\)$/);
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }));

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/nothing in this bucket/i)).toBeInTheDocument();
  });

  it('derives every count from one array, so no two badges can disagree', async () => {
    const latest = freshSnapshot(); // one ok + one warn
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    const { user } = render(<SystemHealthPage />);

    // Verdict chips and the view select read the same summary.
    await user.click(screen.getByRole('combobox', { name: /view: filter checks by status/i }));
    expect(await screen.findByRole('option', { name: 'All (2)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Failing (0)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Unverified (1)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Passing (1)' })).toBeInTheDocument();
  });

  it('filters the list to the view the admin picked and can show all again', async () => {
    const latest = freshSnapshot();
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    const { user } = render(<SystemHealthPage />);
    await pickView(user, /^Failing \(0\)$/);

    expect(screen.queryByText('Migration parity')).not.toBeInTheDocument();
    expect(screen.getByText(/nothing in this bucket/i)).toBeInTheDocument();
    expect(screen.getByText('Showing 0 of 2 checks.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all checks' }));
    expect(screen.getByText('Migration parity')).toBeInTheDocument();
    expect(screen.getByText('Showing all 2 checks.')).toBeInTheDocument();
  });

  it('applies the status view from the URL on mount and keeps unrelated params', async () => {
    const latest = freshSnapshot();
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    const { user } = render(
      <>
        <SystemHealthPage />
        <UrlProbe />
      </>,
      { initialRoute: '/admin/health?status=fail&keep=1' }
    );

    expect(screen.getByText('Showing 0 of 2 checks.')).toBeInTheDocument();
    await pickView(user, /^Passing \(1\)$/);
    const params = new URLSearchParams(screen.getByTestId('url-search').textContent ?? '');
    expect(params.get('status')).toBe('ok');
    expect(params.get('keep')).toBe('1');
  });

  it('shows a stale warning when the latest run is older than the threshold', () => {
    const staleIso = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(); // 30h
    const latest = freshSnapshot({ id: 'snap-stale', createdAt: staleIso, overallStatus: 'ok' });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    // Staleness is a first-class band, and it outranks the stored 'ok'.
    expect(screen.getByRole('alert')).toHaveTextContent(/too old to answer/i);
    expect(screen.getByRole('heading', { name: /too old to answer/i })).toBeInTheDocument();
  });

  it('shows an empty state when no snapshot exists', () => {
    mockedHook.mockReturnValue(hookState({ data: { latest: null, history: [] } }));

    render(<SystemHealthPage />);

    expect(screen.getByText('No health run has ever been recorded')).toBeInTheDocument();
    expect(screen.getByText(/never written a snapshot/i)).toBeInTheDocument();
    // An empty board must not render counts that read as "all clear".
    expect(screen.queryByText('passing')).not.toBeInTheDocument();
  });

  it('shows an error state when the query fails', () => {
    mockedHook.mockReturnValue(hookState({ error: new Error('boom') }));

    render(<SystemHealthPage />);

    expect(screen.getByText(/system health didn.t load/i)).toBeInTheDocument();
  });

  it('still renders OperatorAlertsSection when the snapshot query errors — money-path alerts must not hide behind an unrelated snapshots outage', () => {
    mockedHook.mockReturnValue(hookState({ error: new Error('boom') }));

    render(<SystemHealthPage />);

    expect(screen.getByText(/system health didn.t load/i)).toBeInTheDocument();
    expect(screen.getByText('Unresolved alerts')).toBeInTheDocument();
    expectWaitingCountLink('0 open refund requests');
  });

  it('renders a loading state while fetching', () => {
    mockedHook.mockReturnValue(hookState({ isLoading: true }));

    render(<SystemHealthPage />);

    expect(screen.getByRole('status', { name: 'Loading system health' })).toBeInTheDocument();
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(screen.queryByText(/loading the latest health snapshot/i)).not.toBeInTheDocument();
  });

  it('still renders OperatorAlertsSection while the snapshot query is loading', () => {
    mockedHook.mockReturnValue(hookState({ isLoading: true }));

    render(<SystemHealthPage />);

    expect(screen.getByText('Unresolved alerts')).toBeInTheDocument();
    expectWaitingCountLink('0 open refund requests');
  });

  it('shows the waiting count as a link to the block once the board loads', () => {
    vi.mocked(useRefundRequests).mockReturnValue({
      data: [{ id: 'rr-1' }],
      error: null,
    } as unknown as ReturnType<typeof useRefundRequests>);
    const latest = freshSnapshot();
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    expectWaitingCountLink('1 open refund request');
  });

  it('counts an approval Stripe has not confirmed as open, never as "with Stripe"', () => {
    vi.mocked(useRefundRequests).mockReturnValue({
      data: [
        { id: 'rr-1', status: 'pending' },
        { id: 'rr-2', status: 'awaiting_stripe' },
      ],
      error: null,
    } as unknown as ReturnType<typeof useRefundRequests>);
    const latest = freshSnapshot();
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    expectWaitingCountLink('2 open refund requests');
    expect(screen.queryByText(/with Stripe/)).not.toBeInTheDocument();
  });

  it('never says 0 waiting when the refund read failed', () => {
    vi.mocked(useRefundRequests).mockReturnValue({
      data: undefined,
      error: new Error('denied'),
    } as unknown as ReturnType<typeof useRefundRequests>);
    const latest = freshSnapshot();
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    expectWaitingCountLink(/Couldn.t check open refund requests/);
    expect(screen.queryByText(/0 refunds/)).not.toBeInTheDocument();
  });

  it('renders a per-check history strip, oldest run first', () => {
    const older = freshSnapshot({
      id: 'older',
      createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
      checks: [
        {
          key: 'migrations',
          label: 'Migration parity',
          status: 'fail',
          detail: 'drifted',
          checkedAt: null,
          verification: 'proven' as const,
        },
      ],
    });
    const latest = freshSnapshot({ id: 'newer' });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest, older] } }));

    render(<SystemHealthPage />);

    // The strip belongs to the check, not the page, and reads oldest -> newest
    // so its right-hand bar is the same run the row's badge describes.
    expect(
      screen.getByRole('img', { name: /Migration parity: last 2 runs, oldest first/i })
    ).toHaveAccessibleName(/fail, ok/i);
  });

  it('renders degraded health checks with owner actions', () => {
    const latest = freshSnapshot({
      checks: [
        {
          key: 'replication_queue',
          label: 'Replication queue',
          status: 'warn',
          detail: 'Queue is stale',
          checkedAt: new Date().toISOString(),
          verification: 'proven' as const,
        },
      ],
    });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    // Owner and next step live in the expanded detail — the row is a summary
    // until the admin drills in.
    expect(screen.queryByText('Sync Monitoring')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Replication queue/i }));

    expect(screen.getByText('Support Inbox')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Support/i })).toHaveAttribute(
      'href',
      '/admin/support'
    );
    expect(screen.getByText(/Review the affected diagnostics/i)).toBeInTheDocument();
  });

  it('renders coverage incomplete as a distinct state with a next action', async () => {
    const latest = freshSnapshot({
      checks: [
        {
          key: 'manual_check',
          label: 'Manual check',
          status: 'unknown',
          detail: 'Coverage incomplete: not checked here',
          checkedAt: null,
          verification: 'proven' as const,
        },
      ],
    });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    const { user } = render(<SystemHealthPage />);

    // A check whose own coverage is incomplete cannot report success, so it is
    // counted in the amber Unverified view rather than as a pass.
    await user.click(screen.getByRole('combobox', { name: /view: filter checks by status/i }));
    expect(await screen.findByRole('option', { name: 'Unverified (1)' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    fireEvent.click(screen.getByRole('button', { name: /Manual check/i }));
    expect(screen.getByText('Operations Runbook')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Health Check Runbook/i })).toHaveAttribute(
      'href',
      'https://github.com/rbeezley/myk9-platform/blob/main/docs/operations/health-check-runbooks.md#probe'
    );
  });

  it('names the unprovable checks on the Coverage card', () => {
    const latest = freshSnapshot({
      checks: [
        {
          key: 'payout_cron',
          label: 'Nightly payout schedule',
          status: 'warn',
          detail:
            'last run sent the payout request, but this check cannot confirm the payout run started',
          checkedAt: new Date().toISOString(),
          verification: 'unprovable' as const,
        },
      ],
    });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    // Named on the row and again on the Coverage card — the card exists to say
    // what the checks can't prove, so repeating the label there is the point.
    expect(screen.getAllByText(/Nightly payout schedule/).length).toBeGreaterThanOrEqual(2);
    // Once, on the row: the Coverage registry now says the run records its own
    // start (MYK9-2845), so only an unreadable record reaches this wording.
    expect(screen.getAllByText(/cannot confirm the payout run started/i)).toHaveLength(1);
    expect(
      screen.getByText(/Background schedules — scheduled web requests are sent/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Sign-in email failures — delivery failures raise alerts/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Other email delivery — no check/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Sync backlog — waiting changes stay on each device; no central check/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Site uptime — no outside availability check/i)).toBeInTheDocument();
    expect(screen.getByText(/3 of 17 surfaces unmonitored/i)).toBeInTheDocument();
  });

  it('uses neutral coverage wording for non-payout unverified checks', () => {
    const latest = freshSnapshot({
      checks: [
        {
          key: 'probe',
          label: 'Health probe',
          status: 'warn',
          detail: 'probe response incomplete',
          checkedAt: new Date().toISOString(),
          verification: 'unprovable' as const,
        },
      ],
    });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    expect(
      screen.getByText(/Health probe — this page does not have enough evidence to confirm success/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/scheduled request was sent/i)).not.toBeInTheDocument();
  });

  it('names a registered full check when the current run did not verify it', () => {
    const latest = freshSnapshot({
      checks: [
        {
          key: 'anon_grants',
          label: 'Public access grants',
          status: 'warn',
          detail: 'Not evaluated in this continuous run',
          checkedAt: new Date().toISOString(),
          verification: 'unprovable' as const,
        },
      ],
    });
    mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));

    render(<SystemHealthPage />);

    expect(
      screen.getByText(
        /Public access grants — this run did not collect enough evidence to confirm success/i
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/3 of 17 surfaces unmonitored/i)).toBeInTheDocument();
  });
  // The board carried two status systems that never referenced each other:
  // "Everything's running" rendered beside ten unresolved Error alerts.
  describe('unresolved operator alerts in the verdict', () => {
    function allPassingSnapshot(): SystemHealthSnapshot {
      const snap = freshSnapshot();
      return { ...snap, checks: snap.checks.map(c => ({ ...c, status: 'ok' as const })) };
    }

    function withAlerts(severities: Array<'info' | 'warn' | 'error'>) {
      mockedOperatorAlertsHook.mockReturnValue({
        data: severities.map((severity, i) => ({
          id: `alert-${i}`,
          createdAt: new Date(Date.now() - 60_000).toISOString(),
          source: 'stripe-webhook',
          severity,
          title: `Alert ${i}`,
          detail: null,
          dedupeKey: null,
          resolvedAt: null,
          resolvedBy: null,
        })),
        isLoading: false,
        error: null,
      } as unknown as ReturnType<typeof useOperatorAlerts>);
    }

    it('withholds the all-clear while error alerts are unresolved', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      withAlerts(['error', 'error']);

      render(<SystemHealthPage />);

      expect(
        screen.getByText('Nothing is failing, but 2 error alerts need review')
      ).toBeInTheDocument();
      expect(screen.queryByText("Everything's running")).not.toBeInTheDocument();
      expect(screen.getByText(/2 operator alerts are unresolved/)).toBeInTheDocument();
    });

    // MYK9-2538: a waiting refund is one item, not two. Its alert is not listed
    // and not counted; the "open refund requests" count stands for it.
    it('does not list or count an alert for a refund that is waiting', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      vi.mocked(useRefundRequests).mockReturnValue({
        data: [{ id: 'rr-1' }],
        error: null,
      } as unknown as ReturnType<typeof useRefundRequests>);
      mockedOperatorAlertsHook.mockReturnValue({
        data: [
          {
            id: 'alert-refund',
            createdAt: new Date(Date.now() - 60_000).toISOString(),
            source: 'stripe-webhook',
            severity: 'error',
            title: 'Refund awaiting approval',
            detail: { refund_request_id: 'rr-1' },
            dedupeKey: 'refund-request-rr-1',
            resolvedAt: null,
            resolvedBy: null,
          },
          {
            id: 'alert-other',
            createdAt: new Date(Date.now() - 60_000).toISOString(),
            source: 'resend-webhook',
            severity: 'error',
            title: 'Password reset email bounced',
            detail: null,
            dedupeKey: null,
            resolvedAt: null,
            resolvedBy: null,
          },
        ],
        isLoading: false,
        error: null,
      } as unknown as ReturnType<typeof useOperatorAlerts>);

      render(<SystemHealthPage />);

      expect(screen.queryByText('Refund awaiting approval')).not.toBeInTheDocument();
      expect(screen.getByText('Password reset email bounced')).toBeInTheDocument();
      expect(
        screen.getByText('Nothing is failing, but 1 error alert needs review')
      ).toBeInTheDocument();
      expectWaitingCountLink('1 open refund request');
      // The dashboard's Open alerts counts both; this page says why it shows one fewer.
      expect(screen.getByTestId('health-verdict-explanation')).toHaveTextContent(
        '1 operator alert is unresolved, not counting 1 shown as an open refund request.'
      );
      expect(screen.getByTestId('alerts-count-line')).toHaveTextContent(
        '1 operator alert is unresolved, not counting 1 shown as an open refund request.'
      );
    });

    it('drops the green verdict stripe with the all-clear it would contradict', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      withAlerts(['error']);

      const { container } = render(<SystemHealthPage />);

      const verdict = container.querySelector('.border-l-\\[3px\\]');
      expect(verdict).toHaveClass('border-l-warning');
      expect(verdict).not.toHaveClass('border-l-success');
    });

    // Codex review: React Query keeps the last successful data through a failed
    // background refetch, so a cached empty list must not keep asserting an
    // all-clear while the alerts card reports it couldn't load.
    it('stops trusting cached alert data once a refetch has failed', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      mockedOperatorAlertsHook.mockReturnValue({
        data: [],
        isLoading: false,
        error: new Error('refetch failed'),
      } as unknown as ReturnType<typeof useOperatorAlerts>);

      render(<SystemHealthPage />);

      expect(screen.queryByText(/operator alert/)).not.toBeInTheDocument();
      // Second Codex round: dropping the alert TEXT is not enough. Reading the
      // unknown state as zero also dropped the verdict back to an all-clear, so
      // a failed refetch downgraded the board from warning to green — the exact
      // false green this change exists to prevent, reachable by a network blip.
      expect(screen.queryByText("Everything's running")).not.toBeInTheDocument();
    });

    // The regression in full: error alerts are on screen, then a refetch fails.
    // The board must not improve. This is the transition an admin misreads as
    // "the alerts got resolved".
    it('does not downgrade a standing alert warning to green when a refetch fails', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      mockedOperatorAlertsHook.mockReturnValue({
        // React Query still serves the last good payload through a failed refetch.
        data: [{ id: 'a1', severity: 'error' }],
        isLoading: false,
        error: new Error('refetch failed'),
      } as unknown as ReturnType<typeof useOperatorAlerts>);

      const { container } = render(<SystemHealthPage />);

      expect(screen.queryByText("Everything's running")).not.toBeInTheDocument();
      const verdict = container.querySelector('.border-l-\\[3px\\]');
      expect(verdict).not.toHaveClass('border-l-success');
    });

    it('keeps the all-clear for warn-only alerts but still names them', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      withAlerts(['warn', 'info']);

      render(<SystemHealthPage />);

      expect(screen.getByText("Everything's running")).toBeInTheDocument();
      expect(screen.getByText(/2 operator alerts are unresolved/)).toBeInTheDocument();
    });

    it('claims nothing about alerts when their query has not answered', () => {
      const latest = allPassingSnapshot();
      mockedHook.mockReturnValue(hookState({ data: { latest, history: [latest] } }));
      mockedOperatorAlertsHook.mockReturnValue({
        data: undefined,
        isLoading: false,
        error: new Error('boom'),
      } as unknown as ReturnType<typeof useOperatorAlerts>);

      render(<SystemHealthPage />);

      expect(screen.queryByText("Everything's running")).not.toBeInTheDocument();
      expect(
        screen.getByText('Nothing is failing, but the alerts list is unavailable')
      ).toBeInTheDocument();
      expect(screen.queryByText(/operator alert/)).not.toBeInTheDocument();
    });
  });
});
