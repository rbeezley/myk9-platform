// Unresolved-operator-alerts section of the /admin/health board (MP-08,
// MP-12). Extends the existing System Health page rather than adding a new
// admin page — the operator's "is anything wrong?" question already lives
// here (design.md decision 1, money-path-hardening-remainder).
//
// INTENT: same Site Admin "problems surfaced automatically" contract as the
// rest of this board — an unresolved alert must be visible with enough
// context to act, and resolving it must be a single, explicit action.

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '@myk9/ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import { BoardCard, Eyebrow } from './SystemHealth/HealthBoardPrimitives';
import { friendlyDbError } from '@/utils/friendlyDbError';
import { formatCheckedAgo } from '@/features/admin-system-health/systemHealthSelectors';
import {
  groupOperatorAlerts,
  severityToBadgeVariant,
  type AlertGroup,
} from '@/features/admin-system-health/operatorAlertsSelectors';
import { cn } from '@/lib/utils';
import {
  alertOpener,
  isLiveAlert,
  countedRefundAlertCount,
  withoutCountedRefundAlerts,
  type OpenRefundIds,
} from '@/features/admin-system-health/alertDestination';
import {
  staleReminderReason,
  type ReminderPayouts,
} from '@/features/admin-system-health/payoutReminder';
import { useReminderPayouts } from '@/features/admin-system-health/useReminderPayouts';
import { unresolvedNotCounting } from '@/features/admin-system-health/checkHistorySelectors';
import { useOpenRefundIds } from '@/features/admin-system-health/useOpenRefundIds';
import { RemediationLink } from '@/features/admin-system-health/RemediationLink';
import {
  useOperatorAlerts,
  useResolveOperatorAlert,
} from '@/features/admin-system-health/useOperatorAlerts';
import {
  ALERTS_SECTION_ID,
  useLinkedAlert,
  type LinkedAlertState,
  type RevealLog,
} from '@/features/admin-system-health/useLinkedAlert';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import { OperatorAlertDetail } from './OperatorAlertDetail';
import { OperatorAlertPageLine } from './SystemHealth/OperatorAlertPageLine';

const SEVERITY_LABEL: Record<OperatorAlert['severity'], string> = {
  info: 'Info',
  warn: 'Warning',
  error: 'Error',
};

/** Stable empty list, so the reminder read is not rebuilt every render. */
const NO_ALERTS: OperatorAlert[] = [];

/**
 * Alert TYPES shown before the list collapses behind "Show all". Grouping
 * already folds an incident's repeats into one row, so this caps distinct types
 * rather than occurrences - the case it guards is many unrelated things being
 * wrong at once, not one thing being wrong repeatedly.
 */
const VISIBLE_GROUPS_CAP = 5;

function useResolve(alert: OperatorAlert, linked: LinkTarget) {
  const { mutateAsync, isPending } = useResolveOperatorAlert();
  const [resolving, setResolving] = useState(false);

  async function handleResolve() {
    setResolving(true);
    // Before the write: its refetch can drop the row before the call returns.
    if (alert.id === linked.id) linked.setResolvedHereId(alert.id);
    try {
      await mutateAsync(alert.id);
    } catch (err) {
      if (alert.id === linked.id) linked.setResolvedHereId(null);
      toast.error(friendlyDbError(err, 'Failed to resolve alert. Please try again.'));
    } finally {
      setResolving(false);
    }
  }

  return { handleResolve, disabled: isPending || resolving };
}

/**
 * Age and the action, on their own full-width line.
 *
 * Deliberately NOT a `md:flex-row` split: this card lives in a 340px aside, so
 * a viewport-keyed horizontal layout left the title a ~120px column wrapping
 * one word per line. The narrow column is the only column that matters here.
 */
function AlertActions({
  alert,
  now,
  openRefundIds,
  reminderPayouts,
  linked,
}: {
  alert: OperatorAlert;
  now: number;
  openRefundIds: OpenRefundIds;
  reminderPayouts: ReminderPayouts;
  linked: LinkTarget;
}) {
  const { handleResolve, disabled } = useResolve(alert, linked);
  // MYK9-2538: an alert about something still live has no Resolve. It opens the
  // thing and leaves the list when the thing is settled. A live alert with
  // nothing to open keeps Resolve, so it can never be stuck on the list.
  const stale = staleReminderReason(alert, reminderPayouts);
  const opener = isLiveAlert(alert, openRefundIds, reminderPayouts)
    ? alertOpener(alert, openRefundIds, reminderPayouts)
    : null;
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
      {stale && <p className="w-full text-sm text-muted-foreground">{stale}</p>}
      <span className="text-xs text-muted-foreground">
        {formatCheckedAgo(alert.createdAt, now)}
      </span>
      {opener ? (
        <RemediationLink
          target={opener.target}
          className="inline-flex min-h-10 shrink-0 items-center rounded-[9px] border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {opener.label}
        </RemediationLink>
      ) : (
        /* Default size (40px), not sm (32px): resolving a money-path alert is
           a real action and gets at least the sanctioned touch floor. */
        <Button variant="outline" onClick={handleResolve} disabled={disabled}>
          Resolve
        </Button>
      )}
    </div>
  );
}

function AlertIdentity({ alert }: { alert: OperatorAlert }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge
        variant={severityToBadgeVariant(alert.severity)}
        size="sm"
        label={SEVERITY_LABEL[alert.severity]}
      />
      <span className="text-xs text-muted-foreground">{alert.source}</span>
    </div>
  );
}

interface LinkTarget {
  id: string | null;
  reveal: (element: HTMLElement | null) => void;
  setResolvedHereId: (id: string | null) => void;
}

/** Props that make one alert the place a dashboard link lands. */
function linkedProps(alertId: string, linked: LinkTarget) {
  if (alertId !== linked.id) return {};
  return { ref: linked.reveal, tabIndex: -1, 'aria-current': true as const };
}

const LINKED_CLASS =
  'scroll-mt-20 focus:outline-none aria-[current=true]:rounded-[9px] aria-[current=true]:bg-muted aria-[current=true]:px-2 aria-[current=true]:ring-2 aria-[current=true]:ring-ring';

const LINK_NOTICE: Partial<Record<LinkedAlertState, string>> = {
  cleared: 'The alert you opened has already been cleared.',
  'waiting-for-you': 'The alert you opened is a refund listed under Waiting for you.',
};

/** A type that occurred once: no occurrence count or grouping expander. */
function AlertRow({
  alert,
  now,
  openRefundIds,
  reminderPayouts,
  linked,
}: {
  alert: OperatorAlert;
  now: number;
  openRefundIds: OpenRefundIds;
  reminderPayouts: ReminderPayouts;
  linked: LinkTarget;
}) {
  return (
    <div
      className={cn('border-b border-border py-3 last:border-b-0', LINKED_CLASS)}
      {...linkedProps(alert.id, linked)}
    >
      <AlertIdentity alert={alert} />
      <p className="mt-1 font-medium">{alert.title}</p>
      <OperatorAlertDetail detail={alert.detail} />
      <OperatorAlertPageLine page={alert.page} now={now} />
      <AlertActions
        alert={alert}
        now={now}
        openRefundIds={openRefundIds}
        reminderPayouts={reminderPayouts}
        linked={linked}
      />
    </div>
  );
}

/**
 * One occurrence inside an opened group. The identity line is omitted - the
 * group header already carries it - so the detail, which holds the refund or
 * session id, is what distinguishes this row from its siblings. The linked one
 * repeats it: the jump can leave the header above the screen.
 */
function OccurrenceRow({
  alert,
  now,
  openRefundIds,
  reminderPayouts,
  linked,
}: {
  alert: OperatorAlert;
  now: number;
  openRefundIds: OpenRefundIds;
  reminderPayouts: ReminderPayouts;
  linked: LinkTarget;
}) {
  return (
    <div
      className={cn('border-t border-border py-2.5 pl-3', LINKED_CLASS)}
      {...linkedProps(alert.id, linked)}
    >
      {alert.id === linked.id && (
        <div className="mb-1">
          <AlertIdentity alert={alert} />
          <p className="mt-1 font-medium">{alert.title}</p>
        </div>
      )}
      <OperatorAlertDetail detail={alert.detail} />
      <OperatorAlertPageLine page={alert.page} now={now} />
      <AlertActions
        alert={alert}
        now={now}
        openRefundIds={openRefundIds}
        reminderPayouts={reminderPayouts}
        linked={linked}
      />
    </div>
  );
}

/**
 * A repeated type, collapsed. Every occurrence is a distinct event - four of
 * these are four different refunds - so there is deliberately NO bulk resolve:
 * the section's INTENT is that resolving stays a single, explicit action, and
 * one click must never acknowledge four financial events at once.
 */
function AlertGroupRow({
  group,
  now,
  openRefundIds,
  reminderPayouts,
  linked,
}: {
  group: AlertGroup;
  now: number;
  openRefundIds: OpenRefundIds;
  reminderPayouts: ReminderPayouts;
  linked: LinkTarget;
}) {
  const holdsLinked = group.alerts.some(alert => alert.id === linked.id);
  const linkedId = linked.id;
  const [isOpen, setIsOpen] = useState(holdsLinked);
  // The link can resolve after the group is already on screen.
  const [openedFor, setOpenedFor] = useState(holdsLinked ? linkedId : null);
  if (holdsLinked && openedFor !== linkedId) {
    setOpenedFor(linkedId);
    setIsOpen(true);
  }
  const count = group.alerts.length;
  const panelId = `alert-group-${group.key.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  const newest = group.alerts[0];

  return (
    <div className="border-b border-border py-3 last:border-b-0">
      <AlertIdentity alert={newest} />
      <div className="mt-1 flex items-start justify-between gap-2">
        <p className="min-w-0 font-medium">{group.title}</p>
        <span
          className="shrink-0 rounded-full bg-muted px-2 py-0.5 font-mono text-xs tabular-nums text-foreground"
          aria-label={`${count} occurrences`}
        >
          {count}
        </span>
      </div>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Newest {formatCheckedAgo(group.newestAt, now)} - oldest{' '}
        {formatCheckedAgo(group.oldestAt, now)}
      </p>
      <button
        type="button"
        onClick={() => setIsOpen(open => !open)}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-[9px] px-2 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown
          aria-hidden
          className={cn('size-4 transition-transform', isOpen && 'rotate-180')}
        />
        {isOpen ? `Hide ${count} occurrences` : `Show ${count} occurrences`}
      </button>
      {isOpen && (
        <div id={panelId} className="mt-1">
          {group.alerts.map(alert => (
            <OccurrenceRow
              key={alert.id}
              alert={alert}
              now={now}
              openRefundIds={openRefundIds}
              reminderPayouts={reminderPayouts}
              linked={linked}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function OperatorAlertsSection({
  revealLog,
  pageSettled = true,
}: {
  revealLog?: RevealLog | undefined;
  pageSettled?: boolean | undefined;
} = {}) {
  const { data, isLoading, isFetching, error } = useOperatorAlerts();
  // Ticks like the main board's clock: frozen-at-mount ages read "10 min ago"
  // an hour later, silently wrong next to rows that do advance.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(clock);
  }, []);
  const [showAll, setShowAll] = useState(false);
  // A waiting refund is one item, not two: the "open refund requests" count
  // stands for it, so its alert is not listed here too (MYK9-2538).
  const openRefundIds = useOpenRefundIds();
  const reminderPayouts = useReminderPayouts(data ?? NO_ALERTS);
  const groups = useMemo(
    () => groupOperatorAlerts(withoutCountedRefundAlerts(data ?? [], openRefundIds)),
    [data, openRefundIds]
  );
  const leftOut = useMemo(
    () => countedRefundAlertCount(data ?? [], openRefundIds),
    [data, openRefundIds]
  );
  const listedCount = useMemo(
    () => groups.reduce((total, group) => total + group.alerts.length, 0),
    [groups]
  );
  // Destructured: passing one member to `ref=` must not make the lint read the rest as refs.
  const {
    alertId,
    groupIndex,
    state: linkState,
    revealSection,
    reveal,
    setResolvedHereId,
  } = useLinkedAlert({
    alerts: data,
    groups,
    isFetching,
    isError: Boolean(error),
    isLoading,
    revealLog,
    pageSettled,
  });
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (groupIndex >= VISIBLE_GROUPS_CAP && shownFor !== alertId) {
    setShownFor(alertId);
    setShowAll(true);
  }
  const visibleGroups = showAll ? groups : groups.slice(0, VISIBLE_GROUPS_CAP);
  const linked = { id: linkState === 'listed' ? alertId : null, reveal, setResolvedHereId };
  const notice = LINK_NOTICE[linkState];

  return (
    <div
      id={ALERTS_SECTION_ID}
      ref={revealSection ? reveal : undefined}
      tabIndex={-1}
      className="scroll-mt-20 focus:outline-none"
    >
      <BoardCard>
        <Eyebrow as="h2">Unresolved alerts</Eyebrow>
        {notice && (
          <p
            ref={reveal}
            tabIndex={-1}
            role="status"
            className="mt-2 scroll-mt-20 rounded-[9px] bg-muted px-3 py-2 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {notice}
          </p>
        )}
        {!isLoading && !error && leftOut > 0 && (
          <p className="mt-1 text-xs text-muted-foreground" data-testid="alerts-count-line">
            {unresolvedNotCounting(listedCount, leftOut)}.
          </p>
        )}
        <div className="mt-2">
          {isLoading ? (
            <div role="status" aria-label="Loading unresolved alerts" className="space-y-2">
              <Skeleton className="h-12 rounded-md" />
              <Skeleton className="h-12 rounded-md" />
            </div>
          ) : error ? (
            <Alert variant="destructive" className="bg-destructive/10">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              <AlertTitle>Couldn&rsquo;t load alerts</AlertTitle>
              <AlertDescription>
                The alerts read failed. Confirm you have site-admin access and try again.
              </AlertDescription>
            </Alert>
          ) : groups.length > 0 ? (
            <div>
              {visibleGroups.map(group =>
                group.alerts.length === 1 ? (
                  <AlertRow
                    key={group.key}
                    alert={group.alerts[0]}
                    now={now}
                    openRefundIds={openRefundIds}
                    reminderPayouts={reminderPayouts}
                    linked={linked}
                  />
                ) : (
                  <AlertGroupRow
                    key={group.key}
                    group={group}
                    now={now}
                    openRefundIds={openRefundIds}
                    reminderPayouts={reminderPayouts}
                    linked={linked}
                  />
                )
              )}
              {groups.length > VISIBLE_GROUPS_CAP && (
                <Button
                  variant="ghost"
                  className="mt-2 w-full"
                  onClick={() => setShowAll(current => !current)}
                >
                  {showAll ? 'Show fewer' : `Show all ${groups.length} alert types`}
                </Button>
              )}
            </div>
          ) : (
            <p className="flex items-center gap-2 py-6 text-center text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
              No unresolved alerts.
            </p>
          )}
        </div>
      </BoardCard>
    </div>
  );
}
