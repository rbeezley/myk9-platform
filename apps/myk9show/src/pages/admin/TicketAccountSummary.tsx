/**
 * MYK9-2399: the ticket owner's account summary, on the ticket, so answering "where is my
 * entry?" needs no screenshot. It is the user record's Support tab summary (MYK9-2400), not a
 * second one. It opens on request: the summary reads each show's Financial Report, which is too
 * much to run on every ticket click.
 */
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PersonSummary } from '@/features/support/personSummary/PersonSummary';
import type { SupportTicket } from '@/features/support/supportTickets';

export function TicketAccountSummary({ ticket }: { ticket: SupportTicket }) {
  const [open, setOpen] = useState(false);
  const personId = ticket.ownerPersonId;
  const Icon = open ? ChevronDown : ChevronRight;

  return (
    <section className="rounded-md border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">Account summary</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Their entries, waitlist places, carts, payments and emails. Read-only.
          </p>
        </div>
        {personId && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-expanded={open}
            onClick={() => setOpen(value => !value)}
          >
            <Icon className="mr-2 h-4 w-4" />
            {open ? 'Hide account summary' : 'Show account summary'}
          </Button>
        )}
      </div>
      {!personId && (
        <p className="mt-3 text-sm text-muted-foreground">
          This account has no person record yet, so there is nothing to summarize.
        </p>
      )}
      {personId && open && (
        <div className="mt-4">
          <PersonSummary personId={personId} email={ticket.ownerEmail ?? null} />
        </div>
      )}
    </section>
  );
}
