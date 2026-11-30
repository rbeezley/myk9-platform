import { getShowHomeTrialHref } from '@/features/show-map/cockpit/cockpitRoutes';
import type { SupportTicket } from '@/features/support/supportTickets';

export interface SupportInvestigationAction {
  id: string;
  label: string;
  description: string;
  href: string;
}

export interface SupportNextCheck {
  id: string;
  label: string;
  href: string;
}

export interface SupportInvestigationModel {
  actions: SupportInvestigationAction[];
  nextChecks: SupportNextCheck[];
  escalationText: string;
}

function encodeId(id: string): string {
  return encodeURIComponent(id);
}

function addUnique<T extends { id: string }>(items: T[], item: T): void {
  if (!items.some(existing => existing.id === item.id)) {
    items.push(item);
  }
}

function isSafeInternalRoute(route: string | null): route is string {
  if (!route) return false;
  return route.startsWith('/') && !route.startsWith('//') && !route.includes('javascript:');
}

function isRetiredRoute(route: string): boolean {
  return route === '/admin/sync';
}

function hasSyncIssue(ticket: SupportTicket): boolean {
  const replication = ticket.diagnostics.connectivity.replication;
  return (
    ticket.diagnostics.connectivity.online === false ||
    Boolean(
      replication.status && replication.status !== 'idle' && replication.status !== 'synced'
    ) ||
    (replication.queueSize ?? 0) > 0 ||
    (replication.conflictCount ?? 0) > 0 ||
    (replication.errorCount ?? 0) > 0
  );
}

function hasAccessClue(ticket: SupportTicket): boolean {
  const role = ticket.diagnostics.user.role?.toLowerCase() ?? '';
  const searchable = [
    ticket.subject,
    ticket.diagnostics.route ?? '',
    role,
    ...ticket.diagnostics.clientErrors.map(error => `${error.message} ${error.source ?? ''}`),
  ]
    .join(' ')
    .toLowerCase();

  return (
    Boolean(ticket.diagnostics.user.authUserId || ticket.diagnostics.user.databaseUserId) &&
    /access|permission|role|unauthorized|forbidden|rbac/.test(searchable)
  );
}

function hasRecoveryClue(ticket: SupportTicket): boolean {
  const searchable = [
    ticket.subject,
    ticket.diagnostics.route ?? '',
    ...ticket.diagnostics.clientErrors.map(error => `${error.message} ${error.source ?? ''}`),
  ]
    .join(' ')
    .toLowerCase();
  return /deleted|missing|not found|restore|recovery/.test(searchable);
}

export function buildSupportInvestigationModel(ticket: SupportTicket): SupportInvestigationModel {
  const actions: SupportInvestigationAction[] = [];
  const nextChecks: SupportNextCheck[] = [];
  const diagnostics = ticket.diagnostics;
  const showId = diagnostics.context.showId ?? ticket.showId;
  const trialId = diagnostics.context.trialId;
  const entryId = diagnostics.context.entryId;
  const userId = diagnostics.user.databaseUserId ?? diagnostics.user.authUserId;

  if (isSafeInternalRoute(diagnostics.route) && !isRetiredRoute(diagnostics.route)) {
    addUnique(actions, {
      id: 'reported-route',
      label: 'Open reported page',
      description: diagnostics.route,
      href: diagnostics.route,
    });
    addUnique(nextChecks, {
      id: 'reported-route',
      label: 'Open reported route',
      href: diagnostics.route,
    });
    addUnique(nextChecks, { id: 'health', label: 'Check system health', href: '/admin/health' });
  } else if (diagnostics.route && isRetiredRoute(diagnostics.route)) {
    addUnique(nextChecks, { id: 'health', label: 'Check system health', href: '/admin/health' });
  }

  if (showId) {
    addUnique(actions, {
      id: 'show-workbench',
      label: 'Open show desk',
      description: showId,
      href: `/shows/${encodeId(showId)}`,
    });
  }

  if (showId && trialId) {
    addUnique(actions, {
      id: 'trial-detail',
      label: 'Open trial',
      description: trialId,
      href: getShowHomeTrialHref(showId, { id: trialId }),
    });
  }

  if (showId && entryId) {
    addUnique(actions, {
      id: 'entry-management',
      label: 'Open entries',
      description: entryId,
      href: `/shows/${encodeId(showId)}/entries`,
    });
  }

  if (hasSyncIssue(ticket)) {
    addUnique(nextChecks, { id: 'health', label: 'Check system health', href: '/admin/health' });
  }

  // Diagnostics are client-supplied, so the name and the destination must come
  // from the same verified person: the ticket owner's people.id (the roster deep
  // link takes a people.id or an auth id). Without a person record, fall back to
  // the diagnostics user and do not name the owner on it.
  const accessUserId = ticket.ownerPersonId ?? userId;
  const ownerName = ticket.ownerPersonId ? ticket.ownerName : undefined;
  if (hasAccessClue(ticket) || accessUserId) {
    const accessHref = accessUserId
      ? `/admin/users?userId=${encodeId(accessUserId)}`
      : '/admin/users';
    addUnique(actions, {
      id: 'user-roles',
      label: ownerName ? `Open user access for ${ownerName}` : 'Open user access',
      description: ownerName
        ? 'Review user-role assignments.'
        : (accessUserId ?? 'Review user-role assignments.'),
      href: accessHref,
    });
    addUnique(nextChecks, {
      id: 'permissions-users',
      label: 'Review user roles',
      href: accessHref,
    });
  }

  if (hasRecoveryClue(ticket)) {
    addUnique(actions, {
      id: 'deleted-items',
      label: 'Open deleted items',
      description: 'Check whether missing data can be restored.',
      href: '/admin/deleted-items',
    });
    if (showId) {
      addUnique(nextChecks, {
        id: 'show-workbench',
        label: 'Review the show',
        href: `/shows/${encodeId(showId)}`,
      });
    }
    addUnique(nextChecks, {
      id: 'deleted-items',
      label: 'Check Deleted Items',
      href: '/admin/deleted-items',
    });
  }

  if (actions.length === 0) {
    addUnique(nextChecks, {
      id: 'copy-ticket',
      label: 'Copy ticket link',
      href: `/admin/support?ticketId=${encodeId(ticket.id)}`,
    });
  }

  return {
    actions,
    nextChecks,
    escalationText: buildSupportEscalationText(ticket),
  };
}

export function buildSupportEscalationText(ticket: SupportTicket): string {
  return JSON.stringify(
    {
      ticketId: ticket.id,
      ownerId: ticket.ownerId,
      status: ticket.status,
      showDayPriority: ticket.isShowDayPriority,
      showId: ticket.showId,
      diagnostics: ticket.diagnostics,
    },
    null,
    2
  );
}
