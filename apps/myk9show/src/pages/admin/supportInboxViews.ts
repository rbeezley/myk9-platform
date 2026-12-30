/**
 * Support inbox views: the status pills, as list-toolkit views. A `null` count
 * means the ticket query has not produced data (loading or failed), so the
 * picker shows "—" instead of a "0" that would read as an empty inbox.
 */
import type { ListView } from '@/components/list-toolkit';
import {
  SUPPORT_TICKET_STATUS_LABELS,
  type SupportTicket,
  type SupportTicketStatus,
} from '@/features/support/supportTickets';

export type SupportTicketFilter = SupportTicketStatus | 'all' | 'mock-test';

export const SUPPORT_FILTERS: readonly SupportTicketFilter[] = [
  'open',
  'waiting',
  'resolved',
  'all',
  'mock-test',
];
export const DEFAULT_SUPPORT_FILTER: SupportTicketFilter = 'open';

export const SUPPORT_STATUS_LABELS: Record<SupportTicketFilter, string> = {
  ...SUPPORT_TICKET_STATUS_LABELS,
  all: 'All',
  'mock-test': 'Mock test',
};

export const SUPPORT_EMPTY_MESSAGES: Record<SupportTicketFilter, string> = {
  open: 'No tickets need your reply',
  waiting: 'No tickets are waiting on their reply',
  resolved: 'No resolved tickets',
  all: 'No tickets',
  'mock-test': 'No mock test tickets',
};

export const SUPPORT_TICKET_NOUN = ['ticket', 'tickets'] as const;

export function filterTickets(
  tickets: SupportTicket[],
  filter: SupportTicketFilter
): SupportTicket[] {
  if (filter === 'all') return tickets;
  // MYK9-2022: mock-test feedback in any status, so the owner reads it in one list.
  if (filter === 'mock-test')
    return tickets.filter(ticket => ticket.diagnostics?.kind === 'mock-test');
  return tickets.filter(ticket => ticket.status === filter);
}

/** `tickets` is null while the data is unavailable; every count is then unknown. */
export function buildSupportViews(tickets: SupportTicket[] | null): ListView[] {
  return SUPPORT_FILTERS.map(filter => ({
    id: filter,
    label: SUPPORT_STATUS_LABELS[filter],
    count: tickets === null ? null : filterTickets(tickets, filter).length,
  }));
}
