import { MOCK_TEST_SUBJECT_PREFIX } from '@/features/mockShow/mockShowTickets';
import type { SupportTicket } from '@/features/support/supportTickets';
import { formatShortDate } from '@/lib/format/dates';
import { cn } from '@/lib/utils';
import { SUPPORT_STATUS_LABELS } from './supportInboxViews';

interface SupportTicketListRowProps {
  ticket: SupportTicket;
  selected: boolean;
  onSelect: (ticketId: string) => void;
}

export function SupportTicketListRow({ ticket, selected, onSelect }: SupportTicketListRowProps) {
  const isMockTest = ticket.diagnostics?.kind === 'mock-test';
  // The badge already says "Mock test", so the visible subject starts at the part
  // that tells tickets apart. Screen readers still hear the whole subject.
  const hasPrefix = isMockTest && ticket.subject.startsWith(MOCK_TEST_SUBJECT_PREFIX);

  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(ticket.id)}
      className={cn(
        'block w-full border-l-4 py-3 pl-3 pr-4 text-left transition-colors hover:bg-muted/70',
        selected ? 'border-l-primary bg-muted' : 'border-l-transparent'
      )}
    >
      <span className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">
        {hasPrefix ? (
          <>
            <span className="sr-only">{MOCK_TEST_SUBJECT_PREFIX}</span>
            {ticket.subject.slice(MOCK_TEST_SUBJECT_PREFIX.length)}
          </>
        ) : (
          ticket.subject
        )}
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>{formatShortDate(ticket.createdAt)}</span>
        <span>{SUPPORT_STATUS_LABELS[ticket.status]}</span>
        {ticket.isShowDayPriority && (
          <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
            Show day
          </span>
        )}
        {isMockTest && (
          <span
            aria-hidden={hasPrefix || undefined}
            className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
          >
            Mock test
          </span>
        )}
      </span>
    </button>
  );
}
