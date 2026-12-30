import {
  routeTarget,
  type RemediationTarget,
} from '@/features/admin-system-health/remediationTarget';
/**
 * "Needs a look" — the admin dashboard's triage queue.
 *
 * INTENT: this is DERIVED, read-only, and owns no storage. It is assembled from
 * four things that already exist: failing/unverified health checks, unresolved
 * operator alerts, support tickets with status Open, and pending role requests.
 * The widening from two sources to four is owner decision 3 (2026-11-28, MYK9-2557,
 * "In Needs a look"); it does not change the rule that the list is derived. The
 * alternative is a ticketing system, and this platform has exactly one
 * administrator (docs/plan-admin-dashboard-data-contract.md § Triage queue).
 * A ticket or request that leaves its open state leaves this list on its own;
 * there is no Resolve button here, resolution happens on the Support and Role
 * Requests pages.
 *
 * There is deliberately NO owner field and NO stored severity. Both were in the
 * design; both are backend concepts that do not exist yet, and inventing them
 * here would mean the dashboard asserting facts nothing can back up. Severity is
 * mapped from what the source already says. If a second admin ever arrives,
 * assignment is a real feature — build it then, not now.
 *
 * Side-effect free and `now`-injected, like the health selectors.
 */
import { describeAlertDetail } from '@/features/admin-system-health/alertDetailText';
import { unresolvedAlerts } from '@/features/admin-system-health/operatorAlertsSelectors';
import { alertOpener, type OpenRefundIds } from '@/features/admin-system-health/alertDestination';
import {
  staleReminderReason,
  type ReminderPayouts,
} from '@/features/admin-system-health/payoutReminder';
import { getHealthCheckRemediation } from '@/features/admin-system-health/systemHealthSelectors';
import { healthAlertHref } from '@/features/admin-system-health/useLinkedAlert';
import type { HealthCheck } from '@/features/admin-system-health/systemHealthTypes';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import type { SupportTicket } from '@/features/support/supportTickets';
import type { RoleRequest } from '@/services/database/role-requests';

/** Ordered worst-first; the index is the sort key. */
export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export type TriageSeverity = (typeof SEVERITIES)[number];

/**
 * Grouped by why you would act, not by which system emitted it. An admin
 * triaging at 7am is asking "is money stuck, is service degraded, is a deadline
 * passing" — not "was this pg_cron or PostgREST".
 */
export type TriageCategory = 'money' | 'service' | 'deadline' | 'requests';

export interface TriageItem {
  id: string;
  severity: TriageSeverity;
  category: TriageCategory;
  title: string;
  /** One line of context — what was actually seen. */
  detail: string;
  openedAt: string | null;
  action: { label: string; target: RemediationTarget };
}

const MONEY = /payout|payment|stripe|refund|invoice|money|ledger/i;
const DEADLINE = /deadline|entry.close|closing|waitlist|expir/i;

/** Category from the source's own words. Service is the honest default: most
 * platform faults degrade service, and mislabelling one as money is worse than
 * a correct generic. */
export function categorize(text: string): TriageCategory {
  if (MONEY.test(text)) return 'money';
  if (DEADLINE.test(text)) return 'deadline';
  return 'service';
}

function checkSeverity(check: HealthCheck, category: TriageCategory): TriageSeverity {
  if (check.status === 'fail') return category === 'money' ? 'Critical' : 'High';
  // Amber. "Cannot prove" is a coverage gap, not an incident.
  return check.verification === 'unprovable' ? 'Low' : 'Medium';
}

const ALERT_SEVERITY: Record<OperatorAlert['severity'], TriageSeverity> = {
  error: 'High',
  warn: 'Medium',
  info: 'Low',
};

/** Alert `detail` is arbitrary JSON. It reads in plain words, through the same
 * mapping System health uses (`describeAlertDetail`); this keeps no wording of its own. */
export function summarizeAlertDetail(detail: Record<string, unknown> | null): string {
  return describeAlertDetail(detail) || 'No further detail recorded.';
}

function ageMs(openedAt: string | null, now: number): number {
  if (!openedAt) return 0;
  const parsed = Date.parse(openedAt);
  return Number.isNaN(parsed) ? 0 : now - parsed;
}

/**
 * Build the queue. Checks that pass are excluded; everything else earns a row.
 * Sort is severity, then oldest first — never alphabetical, because the top of
 * this list is meant to be the next thing you do.
 */
export interface TriageSources {
  /** True when no snapshot exists at all. */
  healthMissing?: boolean;
  /** True when the newest snapshot is older than the staleness window. */
  healthStale?: boolean;
  /** The health query itself failed — its checks are unknown, not passing. */
  healthUnavailable?: boolean;
  /** The alerts query failed — the alert set is unknown, not empty. */
  alertsUnavailable?: boolean;
  /** Newest snapshot time, for the age column on a staleness row. */
  lastRunAt?: string | null;
  /** Support tickets; only those with status `open` earn a row. */
  tickets?: SupportTicket[];
  /** The tickets query failed: the ticket set is unknown, not empty. */
  ticketsUnavailable?: boolean;
  /** Role requests; only those still `pending` earn a row. */
  roleRequests?: RoleRequest[];
  /** The role requests query failed: the request set is unknown, not empty. */
  roleRequestsUnavailable?: boolean;
  /**
   * Ids of the refund requests still waiting in the open queue; absent when the
   * queue was not read. A refund alert opens the Waiting for you block unless
   * its request is known to be gone, in which case it is a stale record and
   * keeps the System health target, where it can be resolved.
   */
  openRefundIds?: OpenRefundIds;
  /** The payouts the reminders are about; absent when they were not read. */
  reminderPayouts?: ReminderPayouts;
}

const ROLE_REQUEST_ROLE_LABEL: Record<RoleRequest['requestedRole'], string> = {
  club_admin: 'club admin',
  secretary: 'show secretary',
};

export function deriveTriage(
  checks: HealthCheck[],
  alerts: OperatorAlert[],
  now: number,
  sources: TriageSources = {}
): TriageItem[] {
  const items: TriageItem[] = [];

  // A missing, stale or unreadable health run is itself the finding. Without
  // these rows the queue iterates an empty `checks` array and reports "nothing
  // is waiting on you" at the exact moment the platform cannot say whether
  // anything is wrong — the failure mode this whole redesign exists to remove.
  if (sources.healthUnavailable) {
    items.push({
      id: 'source:health-unavailable',
      severity: 'Critical',
      category: 'service',
      title: 'System health could not be read',
      detail:
        'The snapshot query failed, so no check below is known to be passing. This is not an all-clear.',
      openedAt: null,
      action: { label: 'Open system health', target: routeTarget('/admin/health') },
    });
  } else if (sources.healthMissing) {
    items.push({
      id: 'source:health-missing',
      severity: 'Critical',
      category: 'service',
      title: 'No health run has ever been recorded',
      detail: 'The nightly runner has never written a snapshot.',
      openedAt: null,
      action: { label: 'Open system health', target: routeTarget('/admin/health') },
    });
  } else if (sources.healthStale) {
    items.push({
      id: 'source:health-stale',
      severity: 'High',
      category: 'service',
      title: 'Health results are too old to trust',
      detail:
        'The last run is older than the window it covers, so a failure since then would not appear here.',
      openedAt: sources.lastRunAt ?? null,
      action: { label: 'Open system health', target: routeTarget('/admin/health') },
    });
  }

  if (sources.alertsUnavailable) {
    items.push({
      id: 'source:alerts-unavailable',
      severity: 'High',
      category: 'service',
      title: 'Unresolved alerts could not be read',
      detail: 'The alerts query failed. An empty alert list here would be a guess, not a fact.',
      openedAt: null,
      action: { label: 'Open system health', target: routeTarget('/admin/health') },
    });
  }

  for (const check of checks) {
    if (check.status === 'ok') continue;
    const category = categorize(`${check.key} ${check.label} ${check.detail}`);
    const remediation = getHealthCheckRemediation(check);
    items.push({
      id: `check:${check.key}`,
      severity: checkSeverity(check, category),
      category,
      title: check.label,
      detail: check.detail || 'The runner recorded no detail for this check.',
      openedAt: check.checkedAt,
      action: { label: remediation.actionLabel, target: remediation.target },
    });
  }

  const reminderPayouts = sources.reminderPayouts ?? null;
  for (const alert of unresolvedAlerts(alerts)) {
    const opener = alertOpener(alert, sources.openRefundIds ?? null, reminderPayouts);
    const stale = staleReminderReason(alert, reminderPayouts);
    items.push({
      id: `alert:${alert.id}`,
      severity: ALERT_SEVERITY[alert.severity] ?? 'Medium',
      category: categorize(`${alert.source} ${alert.title}`),
      title: alert.title,
      detail: stale ? `${stale} Resolve it on System health.` : summarizeAlertDetail(alert.detail),
      openedAt: alert.createdAt,
      action: opener ?? {
        label: 'Open system health',
        target: routeTarget(healthAlertHref(alert.id)),
      },
    });
  }

  if (sources.ticketsUnavailable) {
    items.push({
      id: 'source:tickets-unavailable',
      severity: 'High',
      category: 'requests',
      title: 'Support tickets could not be read',
      detail: 'The tickets query failed. An empty list here would be a guess, not a fact.',
      openedAt: null,
      action: { label: 'Open support', target: routeTarget('/admin/support') },
    });
  }

  if (sources.roleRequestsUnavailable) {
    items.push({
      id: 'source:role-requests-unavailable',
      severity: 'High',
      category: 'requests',
      title: 'Role requests could not be read',
      detail: 'The role requests query failed. An empty list here would be a guess, not a fact.',
      openedAt: null,
      action: { label: 'Open role requests', target: routeTarget('/admin/role-requests') },
    });
  }

  // Severity is only what the ticket says about itself: show-day or not. Show-day
  // is High and an ordinary ticket Medium, so the severity sort puts every
  // show-day ticket above every other ticket.
  for (const ticket of sources.tickets ?? []) {
    if (ticket.status !== 'open') continue;
    const showDay = ticket.isShowDayPriority;
    const owner = ticket.ownerName || ticket.ownerEmail;
    items.push({
      id: `ticket:${ticket.id}`,
      severity: showDay ? 'High' : 'Medium',
      category: 'requests',
      title: showDay ? `Show day: ${ticket.subject}` : ticket.subject,
      detail: owner ? `Support ticket from ${owner}` : 'Support ticket',
      openedAt: ticket.createdAt,
      action: {
        label: 'Open ticket',
        target: routeTarget(`/admin/support?ticketId=${encodeURIComponent(ticket.id)}`),
      },
    });
  }

  for (const request of sources.roleRequests ?? []) {
    if (request.status !== 'pending') continue;
    const role = ROLE_REQUEST_ROLE_LABEL[request.requestedRole] ?? request.requestedRole;
    items.push({
      id: `role-request:${request.id}`,
      severity: 'Medium',
      category: 'requests',
      title: `${request.requesterName} asked for ${role} access`,
      detail: request.clubName ? `Role request for ${request.clubName}` : 'Role request',
      openedAt: request.createdAt,
      action: {
        label: 'Review request',
        target: routeTarget(`/admin/role-requests?request=${encodeURIComponent(request.id)}`),
      },
    });
  }

  return items.sort((a, b) => {
    const bySeverity = SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity);
    if (bySeverity !== 0) return bySeverity;
    return ageMs(b.openedAt, now) - ageMs(a.openedAt, now);
  });
}

export interface TriageSummary {
  money: number;
  service: number;
  deadline: number;
  requests: number;
  total: number;
}

/** One source for the rail badge, the section badge, the tab labels and the
 * footer. Production showed 12, 10 and 3 for the same queue; that is the bug
 * this redesign exists to prevent, so there is exactly one counter. */
export function summarizeTriage(items: TriageItem[]): TriageSummary {
  return {
    money: items.filter(i => i.category === 'money').length,
    service: items.filter(i => i.category === 'service').length,
    deadline: items.filter(i => i.category === 'deadline').length,
    requests: items.filter(i => i.category === 'requests').length,
    total: items.length,
  };
}

export function filterTriage(items: TriageItem[], category: TriageCategory | 'all'): TriageItem[] {
  return category === 'all' ? items : items.filter(i => i.category === category);
}
