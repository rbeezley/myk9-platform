/**
 * AdminDashboard — the site admin's home.
 *
 * INTENT: serves the Site Admin — "The platform is healthy" role (docs/INTENT.md
 * §2): oversight, not micromanagement. It answers "is anything wrong, and what
 * do I do about it?" in one screen, and every number on it is measured rather
 * than estimated.
 *
 * Three things are deliberately ABSENT, and each was a design element that had
 * no source (docs/plan-admin-dashboard-data-contract.md):
 *
 *  - No uptime tile. Sentry Cron check-ins measure job reliability, not site
 *    reachability, so an uptime tile would mislabel its source.
 *  - No traffic chart. Nothing collects requests per minute, and its second
 *    series was myK9Q — an app deleted from this monorepo.
 *  - No separate event log. Its only populated source is operator_alerts, which
 *    already drives "Needs a look" below; rendering the same rows twice on one
 *    screen is the duplication this phase exists to remove.
 *
 * If you are about to add one of these back, the question to answer first is
 * "what reads the number", not "where does the block go".
 */

import { useListUrlParams } from '@/hooks/useListUrlParams';
import { useMemo } from 'react';
import { useNow } from '@/hooks/useNow';
import { Link } from 'react-router-dom';
import { LifeBuoy, Settings, Users } from 'lucide-react';
import { TodayCounts } from './AdminDashboard/TodayCounts';
import { useWaitingClubs } from './useWaitingClubs';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuthContext } from '@/hooks/useAuthContext';
import { DashboardGreeting } from '@/components/ui/DashboardGreeting';
import { useSystemHealthSnapshots } from '@/features/admin-system-health/useSystemHealthSnapshots';
import { useOperatorAlerts } from '@/features/admin-system-health/useOperatorAlerts';
import {
  deriveEffectiveStatus,
  formatCheckedAgo,
} from '@/features/admin-system-health/systemHealthSelectors';
import {
  summarizeCheckFraction,
  statusLabel,
} from '@/features/admin-system-health/checkHistorySelectors';
import { unresolvedAlerts } from '@/features/admin-system-health/operatorAlertsSelectors';
import { ALERTS_SECTION_ID } from '@/features/admin-system-health/useLinkedAlert';
import { useSupportTickets } from '@/features/support/useSupportTickets';
import { useAdminRoleRequests } from '@/features/admin-overview/useAdminRoleRequests';
import { useAdminOverview } from '@/features/admin-overview/useAdminOverview';
import { useSentryDashboardMetrics } from '@/features/admin-overview/useSentryDashboardMetrics';
import { getSentryMetricTileState } from '@/features/admin-overview/sentryDashboardMetrics';
import { useOpenRefundIds } from '@/features/admin-system-health/useOpenRefundIds';
import { deriveTriage, type TriageCategory } from '@/features/admin-overview/triageSelectors';
import { useReminderPayouts } from '@/features/admin-system-health/useReminderPayouts';
import { BoardCard, BoardSkeleton, Eyebrow, StatusDot } from './SystemHealth/HealthBoardPrimitives';
import { NeedsALookSection } from './AdminDashboard/NeedsALookSection';

/**
 * `href` is optional on purpose. A tile that navigates somewhere unrelated to
 * its number is worse than a tile that does not navigate. The Sentry tiles
 * (Error rate, Client p95) have no in-app surface that explains their figure,
 * so they stay inert rather than sending the admin somewhere that cannot.
 */
function StatTile({
  label,
  value,
  context,
  href,
  isError,
  isStale,
}: {
  label: string;
  value: string | number;
  context: string;
  href?: string;
  isError?: boolean;
  isStale?: boolean;
}) {
  const body = (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <p className="mt-1.5 font-mono text-[25px] font-semibold leading-none tabular-nums text-foreground">
        {value}
      </p>
      <p
        className={cn(
          'mt-1.5 text-xs',
          isError ? 'text-destructive' : isStale ? 'text-warning' : 'text-muted-foreground'
        )}
      >
        {context}
      </p>
    </>
  );

  const shell = 'rounded-[13px] border border-border bg-card px-4 py-3.5';
  if (!href) return <div className={shell}>{body}</div>;

  return (
    <Link
      to={href}
      className={cn(
        shell,
        'transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0'
      )}
    >
      {body}
    </Link>
  );
}

/** What the fraction leaves out, in words: it is not a shortfall. */
function cannotVerifyNote(n: number): string {
  if (n === 0) return '';
  return `; ${n} ${n === 1 ? 'check cannot' : 'checks cannot'} be verified from here`;
}

const PHONE_SHORTCUT =
  'max-md:h-auto max-md:min-h-14 max-md:flex-col max-md:gap-1 max-md:whitespace-normal max-md:px-1 max-md:py-2 max-md:text-center max-md:text-xs';

const TRIAGE_FILTERS: readonly (TriageCategory | 'all')[] = [
  'all',
  'money',
  'service',
  'deadline',
  'requests',
];

export default function AdminDashboard() {
  const { firstName } = useAuthContext();
  // Ticks with the queries (60s). Frozen-at-mount `now` meant staleness could
  // never trip after load and "checked X ago" never aged on a long-lived tab.
  const now = useNow(60_000);
  // Namespaced (`triage`) so it cannot collide with other dashboard params.
  const { patch, readOneOf } = useListUrlParams();
  const triageFilter = readOneOf('triage', TRIAGE_FILTERS) ?? 'all';
  const setTriageFilter = (next: TriageCategory | 'all') =>
    patch({ triage: next === 'all' ? null : next });

  const health = useSystemHealthSnapshots();
  const alerts = useOperatorAlerts();
  // Same query as the Waiting for you block: no second read.
  const openRefundIds = useOpenRefundIds();
  const overview = useAdminOverview(now);
  // Same query key as the Support inbox, so opening a ticket from here reuses this read.
  const ticketsQuery = useSupportTickets(undefined, {
    resolveOwners: true,
    refetchIntervalMs: 60_000,
  });
  const roleRequestsQuery = useAdminRoleRequests();
  // Same 60 s as the overview counts: the app refetches nothing on window focus.
  const clubsWaiting = useWaitingClubs({ refetchIntervalMs: 60_000 });
  const sentry = useSentryDashboardMetrics();
  const latest = health.data?.latest ?? null;
  const checks = useMemo(() => latest?.checks ?? [], [latest]);
  const checkFraction = useMemo(() => summarizeCheckFraction(checks), [checks]);
  const effective = deriveEffectiveStatus(latest, now);
  const openAlerts = useMemo(() => unresolvedAlerts(alerts.data ?? []), [alerts.data]);
  const reminderPayouts = useReminderPayouts(openAlerts);

  // A failed source is UNKNOWN, not empty. `?? []` above is a rendering
  // convenience; without these flags the queue would iterate the empty array and
  // announce "nothing is waiting on you" at the moment the platform has no idea
  // whether anything is wrong.
  const healthUnavailable = Boolean(health.error);
  const alertsUnavailable = Boolean(alerts.error);

  const ticketsUnavailable = Boolean(ticketsQuery.error);
  const roleRequestsUnavailable = Boolean(roleRequestsQuery.error);
  const tickets = ticketsQuery.data;
  const roleRequests = roleRequestsQuery.data;

  const triage = useMemo(
    () =>
      deriveTriage(checks, openAlerts, now, {
        healthUnavailable,
        alertsUnavailable,
        ticketsUnavailable,
        roleRequestsUnavailable,
        openRefundIds,
        reminderPayouts,
        ...(tickets ? { tickets } : {}),
        ...(roleRequests ? { roleRequests } : {}),
        healthMissing: !healthUnavailable && effective.isEmpty,
        healthStale: !healthUnavailable && effective.isStale,
        lastRunAt: latest?.createdAt ?? null,
      }),
    [
      checks,
      openAlerts,
      now,
      healthUnavailable,
      alertsUnavailable,
      ticketsUnavailable,
      roleRequestsUnavailable,
      openRefundIds,
      reminderPayouts,
      tickets,
      roleRequests,
      effective.isEmpty,
      effective.isStale,
      latest?.createdAt,
    ]
  );

  const counts = overview.data;
  // An errored count must never render as a zero. Each tile says so in its own
  // context line; the raw query message is not something an operator can act on.
  const countsError = overview.error != null;
  const checksLabel =
    effective.isEmpty || effective.isStale || checkFraction.total === 0
      ? '—'
      : `${checkFraction.passing}/${checkFraction.total}`;
  const errorRateTile = getSentryMetricTileState(
    sentry.data?.errorRate,
    'Error rate',
    sentry.isLoading,
    sentry.error
  );
  const apiP95Tile = getSentryMetricTileState(
    sentry.data?.apiP95,
    'Client p95',
    sentry.isLoading,
    sentry.error
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto max-w-6xl px-6 pb-10 pt-8">
        <header className="mb-[22px] flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <DashboardGreeting
            as="h1"
            firstName={firstName}
            subtitle="Platform oversight. All times are Eastern."
            className="text-[25px] tracking-[-0.018em]"
          />
          {/* One row on phones: stacked, these pushed the first thing to do off screen. */}
          <div className="grid grid-cols-3 gap-2 md:flex md:flex-wrap">
            <Button variant="outline" asChild className={PHONE_SHORTCUT}>
              <Link to="/admin/users">
                <Users className="h-4 w-4 md:mr-2" />
                Manage users
              </Link>
            </Button>
            <Button variant="outline" asChild className={PHONE_SHORTCUT}>
              <Link to="/admin/support?status=waiting">
                <LifeBuoy className="h-4 w-4 md:mr-2" />
                Waiting on their reply
              </Link>
            </Button>
            <Button asChild className={PHONE_SHORTCUT}>
              <Link to="/admin/permissions">
                <Settings className="h-4 w-4 md:mr-2" />
                Permissions
              </Link>
            </Button>
          </div>
        </header>

        {/* Wait for ALL four sources: rendering on health alone let the queue
            announce "nothing is waiting on you" while alerts were still
            in flight. */}
        {health.isLoading ||
        alerts.isLoading ||
        ticketsQuery.isLoading ||
        roleRequestsQuery.isLoading ? (
          <BoardSkeleton rows={4} />
        ) : (
          <div className="flex flex-col gap-[18px]">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile
                label="Checks passing"
                value={healthUnavailable ? '—' : checksLabel}
                isError={healthUnavailable}
                context={
                  healthUnavailable
                    ? "couldn't read the snapshot; will retry"
                    : effective.isEmpty
                      ? 'no run recorded'
                      : effective.isStale
                        ? 'last run is stale'
                        : `checked ${formatCheckedAgo(latest?.createdAt ?? null, now)}${cannotVerifyNote(checkFraction.cannotVerify)}`
                }
                href="/admin/health"
              />
              <StatTile
                label="Open alerts"
                value={alertsUnavailable ? '—' : openAlerts.length}
                isError={alertsUnavailable}
                context={
                  alertsUnavailable
                    ? "couldn't read alerts; will retry"
                    : openAlerts.length === 0
                      ? 'nothing unresolved'
                      : 'all open alerts, warnings included'
                }
                href={`/admin/health#${ALERTS_SECTION_ID}`}
              />
              {/* Live shows and Entries today live in "Today at a glance" only —
                  rendering the same number twice on one screen is the duplication
                  this page's header comment exists to prevent. */}
              <StatTile
                label="Error rate"
                value={errorRateTile.value}
                context={errorRateTile.context}
                isError={errorRateTile.isError}
                isStale={errorRateTile.isStale}
              />
              <StatTile
                label="Client p95"
                value={apiP95Tile.value}
                context={apiP95Tile.context}
                isError={apiP95Tile.isError}
                isStale={apiP95Tile.isStale}
              />
            </div>

            <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0">
                <NeedsALookSection
                  items={triage}
                  filter={triageFilter}
                  onFilterChange={setTriageFilter}
                  now={now}
                />
              </div>

              <aside className="flex flex-col gap-[18px]">
                <BoardCard>
                  <Eyebrow as="h2">Today at a glance</Eyebrow>
                  <TodayCounts counts={counts} clubsWaiting={clubsWaiting.count} now={now} />
                  {/* Fees processed is the fourth number the design asks for. It
                      has no clean source — money lives in Stripe and there is no
                      payments table — so it is left out rather than approximated. */}
                  <p className="mt-3 border-t border-border pt-2.5 text-xs text-muted-foreground">
                    {countsError ? (
                      <span className="text-destructive">
                        Today&apos;s counts didn&apos;t load; they retry automatically.
                      </span>
                    ) : (
                      'Day boundary is Eastern, matching show schedules.'
                    )}
                  </p>
                </BoardCard>

                <BoardCard>
                  <Eyebrow as="h2">Services</Eyebrow>
                  {/* Derived from the SAME snapshot /admin/health reads. Querying
                      this twice with different logic is how two pages start
                      disagreeing about whether the platform is up. */}
                  <ul className="mt-2.5 space-y-2">
                    {checks.length === 0 ? (
                      <li className="text-xs text-muted-foreground">No checks in the last run.</li>
                    ) : (
                      checks.map(check => (
                        <li key={check.key} className="flex items-center gap-2">
                          <StatusDot status={check.status} />
                          <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                            {check.label}
                          </span>
                          <span className="shrink-0 font-mono text-xs text-muted-foreground">
                            {statusLabel(check.status, check.verification)}
                          </span>
                        </li>
                      ))
                    )}
                  </ul>
                  <Link
                    to="/admin/health"
                    className="mt-3 inline-flex min-h-11 items-center border-t border-border pt-2.5 text-xs font-medium text-foreground hover:underline"
                  >
                    Open system health <span aria-hidden>→</span>
                  </Link>
                </BoardCard>
              </aside>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
