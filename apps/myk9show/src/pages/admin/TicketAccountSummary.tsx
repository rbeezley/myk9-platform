/**
 * MYK9-2399: the ticket owner's account summary, on the ticket, so answering "where is my
 * entry?" needs no screenshot. It is the user record's Support tab summary (MYK9-2400), not a
 * second one. It opens on request: the summary reads each show's Financial Report, which is too
 * much to run on every ticket click.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { PersonSummary } from '@/features/support/personSummary/PersonSummary';
import { FRESH } from '@/features/support/personSummary/usePersonSummary';
import type { SupportTicket } from '@/features/support/supportTickets';

/**
 * The owner's person record, read here rather than taken from the inbox list: the list drops its
 * owner details when that lookup fails, and a failed lookup is not "no person record".
 */
function useTicketOwnerPerson(ownerId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['support-ticket-owner-person', ownerId],
    enabled,
    // Read afresh on every opening, like the summary itself.
    ...FRESH,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('people')
        .select('id, email')
        .eq('auth_user_id', ownerId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? { id: data.id as string, email: (data.email as string | null) ?? null } : null;
    },
  });
}

export function TicketAccountSummary({ ticket }: { ticket: SupportTicket }) {
  const [open, setOpen] = useState(false);
  const owner = useTicketOwnerPerson(ticket.ownerId, open);
  const Icon = open ? ChevronDown : ChevronRight;

  return (
    <section className="rounded-md border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">Account summary</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Their entries, waitlist places, payments and emails. Read-only.
          </p>
        </div>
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
      </div>
      {open && (
        <div className="mt-4">
          {owner.isPending && (
            <p role="status" className="text-sm text-muted-foreground">
              Finding their account…
            </p>
          )}
          {owner.isError && (
            <div role="alert" className="flex items-center justify-between gap-3 text-sm">
              <span className="text-destructive">
                Couldn&apos;t look up their account. This is not the same as having none.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void owner.refetch()}
              >
                Try again
              </Button>
            </div>
          )}
          {owner.isSuccess && !owner.data && (
            <p className="text-sm text-muted-foreground">
              This account has no person record yet, so there is nothing to summarize.
            </p>
          )}
          {/* Only a successful read: a failed refetch keeps the last data, which may be stale. */}
          {owner.isSuccess && owner.data && (
            <PersonSummary
              personId={owner.data.id}
              email={owner.data.email ?? ticket.ownerEmail ?? null}
            />
          )}
        </div>
      )}
    </section>
  );
}
