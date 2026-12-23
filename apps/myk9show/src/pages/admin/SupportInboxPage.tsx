import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Inbox, LifeBuoy, WifiOff } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { PageShell } from '@/components/common/PageShell';
import { useAuthContext } from '@/hooks/useAuthContext';
import { formatShortDate } from '@/lib/format/dates';
import { SupportQuestionTagSelect } from '@/features/support/SupportQuestionTagSelect';
import { SupportTicketThread } from '@/features/support/SupportTicketThread';
import {
  useSupportTickets,
  useUpdateSupportTicketQuestionTag,
  useUpdateSupportTicketStatus,
} from '@/features/support/useSupportTickets';
import type { SupportTicket, SupportTicketStatus } from '@/features/support/supportTickets';
import { ListResultLine, ListViewTabs } from '@/components/list-toolkit';
import { useListUrlParams } from '@/hooks/useListUrlParams';
import { buildSupportInvestigationModel } from './supportDiagnosticActions';
import { TicketAccountSummary } from './TicketAccountSummary';
import {
  buildSupportViews,
  DEFAULT_SUPPORT_FILTER,
  filterTickets,
  SUPPORT_FILTERS,
  SUPPORT_STATUS_LABELS as STATUS_LABELS,
  SUPPORT_TICKET_NOUN,
  type SupportTicketFilter,
} from './supportInboxViews';

export default function SupportInboxPage() {
  const { user } = useAuthContext();
  const { searchParams, patch, readOneOf } = useListUrlParams();
  const filter = readOneOf('status', SUPPORT_FILTERS) ?? DEFAULT_SUPPORT_FILTER;
  const selectedTicketId = searchParams.get('ticketId');
  const tickets = useSupportTickets(undefined, { resolveOwners: true });
  const hasTicketQueryError = tickets.error !== null && tickets.error !== undefined;
  const ticketDataAvailable = !tickets.isLoading && !hasTicketQueryError;
  const availableTickets = useMemo(
    () => (ticketDataAvailable ? (tickets.data ?? []) : []),
    [ticketDataAvailable, tickets.data]
  );
  const filteredTickets = useMemo(
    () => filterTickets(availableTickets, filter),
    [availableTickets, filter]
  );
  const selectedTicket =
    availableTickets.find(ticket => ticket.id === selectedTicketId) ?? filteredTickets[0] ?? null;
  const statusMutation = useUpdateSupportTicketStatus(selectedTicket?.id ?? '');
  const tagMutation = useUpdateSupportTicketQuestionTag(selectedTicket?.id ?? '');
  const views = useMemo(
    () => buildSupportViews(ticketDataAvailable ? availableTickets : null),
    [ticketDataAvailable, availableTickets]
  );

  const selectFilter = (nextFilter: SupportTicketFilter) =>
    patch({ status: nextFilter === DEFAULT_SUPPORT_FILTER ? null : nextFilter, ticketId: null });

  const selectTicket = (ticketId: string) => patch({ ticketId });

  const setStatus = (status: SupportTicketStatus) => {
    if (!selectedTicket || selectedTicket.status === status) return;
    statusMutation.mutate(status);
  };

  return (
    <PageShell maxWidth="max-w-8xl">
      <PageHeader
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Support', href: '/admin/support' },
        ]}
        title="Support Inbox"
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Inbox className="h-6 w-6 text-primary" />
            <h2 className="text-2xl font-semibold text-foreground">Support Inbox</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Prioritize show-day tickets, review diagnostics, and reply from one queue.
          </p>
        </div>
        <ListViewTabs
          label="Support tickets"
          views={views}
          activeId={filter}
          onSelect={id => selectFilter(id as SupportTicketFilter)}
        />
      </div>

      <ListResultLine
        ready={ticketDataAvailable}
        shown={filteredTickets.length}
        total={availableTickets.length}
        noun={SUPPORT_TICKET_NOUN}
        filtered={filter !== 'all'}
        onShowAll={() => patch({ status: 'all', ticketId: null })}
      />

      {hasTicketQueryError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{getTicketQueryErrorMessage(tickets.error)}</span>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 shrink-0"
              disabled={tickets.isFetching}
              onClick={() => void tickets.refetch()}
            >
              {tickets.isFetching ? 'Trying again…' : 'Try again'}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid min-h-[640px] grid-cols-1 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <aside className="rounded-md border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold">Tickets</h3>
            </div>
            <div className="divide-y divide-border">
              {tickets.isLoading ? (
                <div role="status" className="space-y-2 p-4 animate-pulse">
                  <span className="sr-only">Loading support tickets</span>
                  <div className="h-16 rounded-md bg-muted" />
                  <div className="h-16 rounded-md bg-muted" />
                  <div className="h-16 rounded-md bg-muted" />
                </div>
              ) : filteredTickets.length === 0 ? (
                <div className="p-8 text-center">
                  <LifeBuoy className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                  <p className="text-sm font-medium">
                    No {STATUS_LABELS[filter].toLowerCase()} tickets
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    New support requests will appear here.
                  </p>
                </div>
              ) : (
                filteredTickets.map(ticket => (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => selectTicket(ticket.id)}
                    className={`block w-full px-4 py-3 text-left transition-colors hover:bg-muted/70 ${
                      selectedTicket?.id === ticket.id ? 'bg-muted' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="line-clamp-1 text-sm font-semibold">{ticket.subject}</span>
                      {ticket.isShowDayPriority && (
                        <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
                          Show day
                        </span>
                      )}
                      {ticket.diagnostics?.kind === 'mock-test' && (
                        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                          Mock test
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{formatShortDate(ticket.createdAt)}</span>
                      <span className="capitalize">{ticket.status}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </aside>

          <section className="rounded-md border border-border bg-card p-5">
            {!selectedTicket && !tickets.isLoading && (
              <div className="flex h-full min-h-[360px] items-center justify-center text-center">
                <div>
                  <Inbox className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                  <h3 className="text-base font-semibold">No ticket selected</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Choose a ticket to review diagnostics and reply.
                  </p>
                </div>
              </div>
            )}

            {selectedTicket && user && (
              <div className="space-y-5">
                <div className="flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-start md:justify-between">
                  <div className="select-text">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xl font-semibold">{selectedTicket.subject}</h3>
                      <StatusBadge status={selectedTicket.status} />
                      {selectedTicket.isShowDayPriority && (
                        <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive">
                          Show-day priority
                        </span>
                      )}
                      {selectedTicket.diagnostics?.kind === 'mock-test' && (
                        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                          Mock test
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Owner <TicketOwner ticket={selectedTicket} />
                      {selectedTicket.ownerEmail && ` · ${selectedTicket.ownerEmail}`} · Updated{' '}
                      {formatShortDate(selectedTicket.updatedAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['open', 'waiting', 'resolved'] as SupportTicketStatus[]).map(status => (
                      <Button
                        key={status}
                        type="button"
                        className="min-h-11"
                        variant={selectedTicket.status === status ? 'default' : 'outline'}
                        disabled={statusMutation.isPending}
                        onClick={() => setStatus(status)}
                      >
                        {STATUS_LABELS[status]}
                      </Button>
                    ))}
                  </div>
                </div>

                <SupportQuestionTagSelect
                  value={selectedTicket.questionTag}
                  disabled={tagMutation.isPending}
                  onChange={tag => tagMutation.mutate(tag)}
                />

                {tagMutation.error && (
                  <Alert variant="destructive">
                    <AlertDescription>
                      {tagMutation.error instanceof Error
                        ? tagMutation.error.message
                        : 'Could not tag the ticket.'}
                    </AlertDescription>
                  </Alert>
                )}

                {statusMutation.error && (
                  <Alert variant="destructive">
                    <AlertDescription>
                      {statusMutation.error instanceof Error
                        ? statusMutation.error.message
                        : 'Could not update ticket status.'}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                  <SupportTicketThread
                    key={selectedTicket.id}
                    ticketId={selectedTicket.id}
                    currentUserId={user.id}
                    isOperator
                  />
                  <DiagnosticsPanel ticket={selectedTicket} />
                </div>

                <TicketAccountSummary key={selectedTicket.id} ticket={selectedTicket} />
              </div>
            )}
          </section>
        </div>
      )}
    </PageShell>
  );
}

function getTicketQueryErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "We couldn't load support tickets. Ticket availability is unknown.";
}

function TicketOwner({ ticket }: { ticket: SupportTicket }) {
  const label = ticket.ownerName ?? ticket.ownerId.slice(0, 8);
  if (!ticket.ownerPersonId) return <>{label}</>;
  return (
    <Link
      to={`/people/${encodeURIComponent(ticket.ownerPersonId)}`}
      className="font-medium text-foreground underline underline-offset-2"
    >
      {label}
    </Link>
  );
}

function StatusBadge({ status }: { status: SupportTicketStatus }) {
  return (
    <span className="inline-flex rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium capitalize text-muted-foreground">
      {status}
    </span>
  );
}

function DiagnosticsPanel({ ticket }: { ticket: SupportTicket }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const diagnostics = ticket.diagnostics;
  const replication = diagnostics.connectivity.replication;
  const investigation = buildSupportInvestigationModel(ticket);

  const copyDiagnostics = async () => {
    try {
      await navigator.clipboard.writeText(investigation.escalationText);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <aside className="space-y-4 rounded-md border border-border bg-background p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">Diagnostics</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Actions use existing owner surfaces; raw values stay copyable for escalation.
          </p>
        </div>
        <Button type="button" variant="outline" className="min-h-11" onClick={copyDiagnostics}>
          <Copy className="mr-2 h-3.5 w-3.5" />
          {copyState === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>

      {copyState === 'failed' && (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Copy failed. The diagnostic values below can still be selected manually.
        </p>
      )}

      <InvestigationActions actions={investigation.actions} />
      <NextChecks checks={investigation.nextChecks} ticketId={ticket.id} />

      <dl className="mt-3 space-y-3 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Online</dt>
          <dd className="font-medium">
            {diagnostics.connectivity.online === false ? (
              <span className="inline-flex items-center gap-1 text-destructive">
                <WifiOff className="h-3.5 w-3.5" />
                Offline
              </span>
            ) : (
              String(diagnostics.connectivity.online ?? 'unknown')
            )}
          </dd>
        </div>
        <DiagnosticRow label="Route" value={diagnostics.route} />
        <DiagnosticRow label="Show" value={diagnostics.context.showId} />
        <DiagnosticRow label="Trial" value={diagnostics.context.trialId} />
        <DiagnosticRow label="Entry" value={diagnostics.context.entryId} />
        <DiagnosticRow label="Saved data" value={replication.status} />
        <DiagnosticRow label="Queue" value={replication.queueSize} />
        <DiagnosticRow label="Conflicts" value={replication.conflictCount} />
        <DiagnosticRow label="Errors" value={replication.errorCount} />
      </dl>
      {diagnostics.clientErrors.length > 0 && (
        <div className="mt-4">
          <h5 className="text-xs font-semibold uppercase text-muted-foreground">Client errors</h5>
          <div className="mt-2 space-y-2">
            {diagnostics.clientErrors.map(error => (
              <div key={`${error.timestamp}-${error.message}`} className="rounded-md bg-muted p-2">
                <p className="text-xs font-medium">{error.message}</p>
                <p className="mt-1 text-xs text-muted-foreground">{error.source}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

function InvestigationActions({
  actions,
}: {
  actions: ReturnType<typeof buildSupportInvestigationModel>['actions'];
}) {
  if (actions.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border p-3">
        <h5 className="text-xs font-semibold uppercase text-muted-foreground">
          Investigation actions
        </h5>
        <p className="mt-2 text-sm text-muted-foreground">
          No direct route was captured. Copy diagnostics for escalation.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h5 className="text-xs font-semibold uppercase text-muted-foreground">
        Investigation actions
      </h5>
      <div className="mt-2 space-y-2">
        {actions.map(action => (
          <Button
            key={action.id}
            variant="outline"
            className="min-h-11 w-full justify-start"
            asChild
          >
            <Link to={action.href} aria-label={action.label}>
              {action.label}
              <span className="ml-2 truncate text-xs font-normal text-muted-foreground">
                {action.description}
              </span>
            </Link>
          </Button>
        ))}
      </div>
    </div>
  );
}

function NextChecks({
  checks,
  ticketId,
}: {
  checks: ReturnType<typeof buildSupportInvestigationModel>['nextChecks'];
  ticketId: string;
}) {
  const visibleChecks =
    checks.length > 0
      ? checks
      : [
          {
            id: 'copy-ticket',
            label: 'Copy ticket link',
            href: `/admin/support?ticketId=${ticketId}`,
          },
        ];

  return (
    <div>
      <h5 className="text-xs font-semibold uppercase text-muted-foreground">Next checks</h5>
      <div className="mt-2 flex flex-wrap gap-2">
        {visibleChecks.map(check => (
          <Button key={check.id} variant="secondary" className="min-h-11" asChild>
            <Link to={check.href}>{check.label}</Link>
          </Button>
        ))}
      </div>
    </div>
  );
}

function DiagnosticRow({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="max-w-[180px] break-words text-right font-medium">
        {String(value ?? 'none')}
      </dd>
    </div>
  );
}
