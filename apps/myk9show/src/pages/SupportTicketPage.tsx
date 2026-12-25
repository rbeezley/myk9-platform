import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, LifeBuoy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/ErrorState';
import { PageHeader } from '@/components/common/PageHeader';
import { PageShell } from '@/components/common/PageShell';
import { useAuthContext } from '@/hooks/useAuthContext';
import { formatShortDate } from '@/lib/format/dates';
import { SupportTicketThread } from '@/features/support/SupportTicketThread';
import { useSupportTickets } from '@/features/support/useSupportTickets';

export default function SupportTicketPage() {
  const { user } = useAuthContext();
  const [searchParams] = useSearchParams();
  const ticketId = searchParams.get('ticketId');
  const tickets = useSupportTickets();
  const ticket = tickets.data?.find(item => item.id === ticketId) ?? null;
  // "Not found" is a claim about the account, so only a read that succeeded may make it,
  // and not one saved before the link was followed: a newer ticket is missing from that.
  const [recheckedId, setRecheckedId] = useState<string | null>(null);
  const needsRecheck = !ticket && !!ticketId && tickets.isSuccess && recheckedId !== ticketId;
  const { refetch } = tickets;
  useEffect(() => {
    if (needsRecheck) void refetch().finally(() => setRecheckedId(ticketId));
  }, [needsRecheck, refetch, ticketId]);
  const isReading = !ticket && !tickets.isPaused && (tickets.isFetching || needsRecheck);
  const readFailed = !ticket && !isReading && (!tickets.isSuccess || tickets.isPaused);

  return (
    <PageShell maxWidth="max-w-4xl">
      <PageHeader
        breadcrumbs={[
          { label: 'Account', href: '/account' },
          { label: 'Support', href: '/support' },
        ]}
        title="Support"
        actions={
          <Button variant="outline" asChild>
            <Link to="/account">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Link>
          </Button>
        }
      />

      <section className="rounded-md border border-border bg-card p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <LifeBuoy className="h-5 w-5 text-primary" />
              <h2 className="text-2xl font-semibold">Support</h2>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Replies from myK9Show support appear here.
            </p>
          </div>
          {ticket && <StatusBadge status={ticket.status} />}
        </div>

        {isReading && (
          <div className="mt-6 space-y-2 animate-pulse">
            <div className="h-12 rounded-md bg-muted" />
            <div className="h-32 rounded-md bg-muted" />
          </div>
        )}

        {readFailed && (
          <ErrorState
            className="mt-6 py-6"
            message="We couldn't load your ticket."
            onRetry={() => void refetch()}
          />
        )}

        {!ticket && !isReading && !readFailed && (
          <div className="mt-6 rounded-md border border-border bg-background p-6 text-center">
            <h3 className="text-base font-semibold">Ticket not found</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              The ticket may have been closed or may belong to another account.
            </p>
          </div>
        )}

        {ticket && user && (
          <div className="mt-6 space-y-4">
            <div className="rounded-md border border-border bg-background p-4">
              <h3 className="text-base font-semibold">{ticket.subject}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Opened {formatShortDate(ticket.createdAt)}
              </p>
            </div>
            <SupportTicketThread ticketId={ticket.id} currentUserId={user.id} />
          </div>
        )}
      </section>
    </PageShell>
  );
}

const SUPPORT_STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  waiting: 'Waiting on you',
  resolved: 'Resolved',
};

function StatusBadge({ status }: { status: string }) {
  const label = SUPPORT_STATUS_LABELS[status] ?? status;
  return (
    <span className="inline-flex rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium capitalize text-muted-foreground">
      {label}
    </span>
  );
}
