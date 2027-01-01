/**
 * MYK9-2400: pure helpers for the site admin's person summary (the Support tab of the
 * person panel on Admin > User Management). No I/O here: every figure is read by an
 * existing source and only grouped, filtered or summed on the way to the screen.
 */
import { buildFormMoneySummary, type FormMoneyRow } from '@/features/financial/formMoney';
import type { SupportClientError } from '../supportDiagnostics';
import type { SupportTicket } from '../supportTickets';

/** Shows read for money and email: the most recent few. The rest stay one link away. */
export const SUMMARY_SHOW_LIMIT = 6;

export interface PersonSummaryShow {
  id: string;
  name: string;
  startDate: string | null;
}

export interface PersonSummaryEntry {
  id: string;
  showId: string;
  entryStatus: string | null;
  paymentStatus: string | null;
}

export interface ShowEntryGroup {
  show: PersonSummaryShow;
  entryCount: number;
  statusCounts: Array<{ status: string; count: number }>;
}

/** Newest show first; a show with no date goes last. */
function newestFirst(a: PersonSummaryShow, b: PersonSummaryShow): number {
  if (a.startDate === b.startDate) return a.name.localeCompare(b.name);
  if (!a.startDate) return 1;
  if (!b.startDate) return -1;
  return a.startDate < b.startDate ? 1 : -1;
}

/** Entries grouped by show, newest show first, with a count per entry status. */
export function groupEntriesByShow(
  entries: readonly PersonSummaryEntry[],
  shows: readonly PersonSummaryShow[],
  /** Shows to list even with no active entry (an enrollment remains). */
  extraShowIds: readonly string[] = []
): ShowEntryGroup[] {
  const byId = new Map(shows.map(show => [show.id, show]));
  const groups = new Map<string, ShowEntryGroup>();
  for (const entry of entries) {
    const show = byId.get(entry.showId) ?? {
      id: entry.showId,
      name: 'Unknown show',
      startDate: null,
    };
    const group = groups.get(show.id) ?? { show, entryCount: 0, statusCounts: [] };
    group.entryCount += 1;
    const status = entry.entryStatus ?? 'unknown';
    const existing = group.statusCounts.find(item => item.status === status);
    if (existing) existing.count += 1;
    else group.statusCounts.push({ status, count: 1 });
    groups.set(show.id, group);
  }
  for (const showId of extraShowIds) {
    const show = byId.get(showId);
    if (show && !groups.has(show.id))
      groups.set(show.id, { show, entryCount: 0, statusCounts: [] });
  }
  return [...groups.values()].sort((a, b) => newestFirst(a.show, b.show));
}

export interface PersonMoneySummary {
  forms: number;
  collected: number;
  /** Every refund, whoever paid it: by card, at the desk, or by the club after its payout. */
  refunded: number;
  net: number;
  outstanding: number;
}

/**
 * What this person paid, was refunded and still owes across the shows read: the Financial
 * Report's own per-form arithmetic (`buildFormMoneySummary`) over the forms they pay for.
 */
export function summarizePersonMoney(
  rowsByShow: readonly (readonly FormMoneyRow[])[],
  personId: string
): PersonMoneySummary {
  const total = { forms: 0, collectedCents: 0, refundedCents: 0, outstandingCents: 0 };
  for (const rows of rowsByShow) {
    const summary = buildFormMoneySummary(rows.filter(row => row.payerId === personId));
    total.forms += summary.forms;
    total.collectedCents += Math.round(summary.collected * 100);
    total.refundedCents += Math.round((summary.refunded + summary.clubRefunded) * 100);
    total.outstandingCents += Math.round(summary.outstanding * 100);
  }
  return {
    forms: total.forms,
    collected: total.collectedCents / 100,
    refunded: total.refundedCents / 100,
    net: (total.collectedCents - total.refundedCents) / 100,
    outstanding: total.outstandingCents / 100,
  };
}

export interface PersonClientError extends SupportClientError {
  ticketId: string;
}

/** The client errors their tickets captured, newest first. */
export function collectClientErrors(tickets: readonly SupportTicket[]): PersonClientError[] {
  return tickets
    .flatMap(ticket =>
      (ticket.diagnostics.clientErrors ?? []).map(error => ({ ...error, ticketId: ticket.id }))
    )
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0));
}

/** Shows to read money and email for: the newest few, and how many are left out. */
export function limitShows(groups: readonly ShowEntryGroup[]): {
  shows: PersonSummaryShow[];
  omitted: number;
} {
  return {
    shows: groups.slice(0, SUMMARY_SHOW_LIMIT).map(group => group.show),
    omitted: Math.max(0, groups.length - SUMMARY_SHOW_LIMIT),
  };
}
