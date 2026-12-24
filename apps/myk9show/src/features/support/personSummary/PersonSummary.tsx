/**
 * MYK9-2400: one person's dogs, entries, waitlist places (MYK9-2399), payments,
 * emails, tickets and errors, for the site admin answering "where is my entry?" or "was I
 * charged?". Each section is a short summary with a link to the page that owns it; nothing here
 * edits, and no section re-implements its page. Rendered only for a site admin: the Support tab
 * in UserEditPanel, and the ticket in the Support Inbox (MYK9-2399).
 */
import { Link } from 'react-router-dom';
import { formatCurrency } from '@/lib/utils';
import { formatShortCalendarDate, formatShortDate } from '@/lib/format/dates';
import type { SupportTicketStatus } from '../supportTickets';
import { SummarySection } from './SummarySection';
import { PersonWaitlist } from './PersonWaitlist';
import {
  SUMMARY_ROW_CAP,
  usePersonDogs,
  usePersonEmails,
  usePersonEntries,
  usePersonMoney,
  usePersonTickets,
  type PersonSummaryTarget,
} from './usePersonSummary';
import { SUMMARY_SHOW_LIMIT } from './personSummaryModel';

const LIST = 'space-y-1 text-sm';
const MUTED = 'text-muted-foreground';
const PREVIEW = 5;
/** MYK9-3501: the status in words that say who is waiting on whom. */
const TICKET_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Open',
  waiting: 'Waiting on their reply',
  resolved: 'Resolved',
};

function more(total: number, shown: number): string | null {
  return total > shown ? `and ${total - shown} more` : null;
}

export function PersonSummary({ personId, email }: PersonSummaryTarget) {
  const dogs = usePersonDogs(personId);
  const dogIds = dogs.data?.dogs.map(dog => dog.id);
  const entries = usePersonEntries(personId, dogIds);
  const groups = entries.data?.groups;
  const money = usePersonMoney(personId, groups);
  const emails = usePersonEmails(personId, email, groups);
  const tickets = usePersonTickets(personId);

  const entriesBlocked = dogs.isError;
  // Money, emails and entries all start from the dog list, then the entries: retry whichever
  // of those failed first, so the retry clears the error the section is showing.
  /** Retries the failed prerequisite and says whether there was one. */
  const retryPrerequisite = (): boolean => {
    if (dogs.isError) void dogs.refetch();
    else if (entries.isError) void entries.refetch();
    else return false;
    return true;
  };
  const omittedNote = (omitted: number) =>
    omitted > 0 ? (
      <p className={`mt-2 text-xs ${MUTED}`}>
        Shows the {SUMMARY_SHOW_LIMIT} most recent shows; {omitted} older{' '}
        {omitted === 1 ? 'show is' : 'shows are'} not included. Open the show to see them.
      </p>
    ) : null;

  return (
    <div className="space-y-4" data-testid="person-summary">
      <SummarySection
        title="Dogs"
        link={{ href: `/people/${personId}`, label: 'Open person record' }}
        isPending={dogs.isPending}
        error={dogs.error}
        onRetry={() => void dogs.refetch()}
      >
        {dogs.data && dogs.data.dogs.length === 0 && (
          <p className={`text-sm ${MUTED}`}>No dogs on file.</p>
        )}
        {dogs.data && dogs.data.dogs.length > 0 && (
          <ul className={LIST}>
            {dogs.data.dogs.slice(0, PREVIEW).map(dog => (
              <li key={dog.id}>
                {dog.name}
                {dog.breed && <span className={MUTED}> · {dog.breed}</span>}
              </li>
            ))}
            {more(dogs.data.dogs.length, PREVIEW) && (
              <li className={MUTED}>
                {dogs.data.capped
                  ? `${SUMMARY_ROW_CAP}+ dogs in all`
                  : more(dogs.data.dogs.length, PREVIEW)}
              </li>
            )}
          </ul>
        )}
      </SummarySection>

      <SummarySection
        title="Entries"
        isPending={entries.isPending && !entriesBlocked}
        error={entries.error ?? (entriesBlocked ? dogs.error : null)}
        onRetry={() => void (retryPrerequisite() || entries.refetch())}
      >
        {entries.data && entries.data.groups.length === 0 && (
          <p className={`text-sm ${MUTED}`}>No entries yet.</p>
        )}
        {entries.data && entries.data.groups.length > 0 && (
          <ul className={LIST}>
            {entries.data.groups.slice(0, PREVIEW).map(group => (
              <li
                key={group.show.id}
                className="flex flex-wrap items-baseline justify-between gap-2"
              >
                <span>
                  {group.show.name}
                  {group.show.startDate && (
                    <span className={MUTED}>
                      {' '}
                      · {formatShortCalendarDate(group.show.startDate)}
                    </span>
                  )}
                  <span className={MUTED}>
                    {' '}
                    · {group.entryCount} {group.entryCount === 1 ? 'entry' : 'entries'} (
                    {group.statusCounts.map(item => `${item.count} ${item.status}`).join(', ')})
                  </span>
                </span>
                <Link
                  to={`/shows/${group.show.id}/entries`}
                  className="text-primary hover:underline"
                >
                  Open entries
                </Link>
              </li>
            ))}
            {more(entries.data.groups.length, PREVIEW) && (
              <li className={MUTED}>{more(entries.data.groups.length, PREVIEW)} shows</li>
            )}
          </ul>
        )}
        {entries.data?.capped && (
          <p className={`mt-2 text-xs ${MUTED}`}>
            Only the first {SUMMARY_ROW_CAP} entries were read.
          </p>
        )}
      </SummarySection>

      <PersonWaitlist
        personId={personId}
        dogIds={dogIds}
        dogsError={dogs.error}
        onRetryDogs={() => void dogs.refetch()}
      />

      <SummarySection
        title="Payments and refunds"
        isPending={money.isPending && !entries.isError && !entriesBlocked}
        error={money.error ?? entries.error ?? (entriesBlocked ? dogs.error : null)}
        onRetry={() => void (retryPrerequisite() || money.refetch())}
        notice={
          entries.data && entries.data.groups.length === 0
            ? 'No entries, so no payments.'
            : undefined
        }
      >
        {money.data && (
          <>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
              <div>
                <dt className={MUTED}>Collected</dt>
                <dd>{formatCurrency(money.data.collected)}</dd>
              </div>
              <div>
                <dt className={MUTED}>Refunded</dt>
                <dd>{formatCurrency(money.data.refunded)}</dd>
              </div>
              <div>
                <dt className={MUTED}>Net</dt>
                <dd>{formatCurrency(money.data.net)}</dd>
              </div>
              <div>
                <dt className={MUTED}>Still owed</dt>
                <dd>{formatCurrency(money.data.outstanding)}</dd>
              </div>
            </dl>
            <p className={`mt-2 text-xs ${MUTED}`}>
              Across {money.data.forms} entry {money.data.forms === 1 ? 'form' : 'forms'}, from the
              same figures as each show&apos;s Financial Report. Per-show detail is in{' '}
              {groups && groups[0] ? (
                <Link
                  to={`/shows/${groups[0].show.id}/reports`}
                  className="text-primary hover:underline"
                >
                  the latest show&apos;s reports
                </Link>
              ) : (
                'the show reports'
              )}
              .
            </p>
            {omittedNote(money.omitted)}
          </>
        )}
      </SummarySection>

      <SummarySection
        title="Emails sent"
        link={
          groups?.[0]
            ? {
                href: `/secretary/messages?showId=${groups[0].show.id}&view=email`,
                label: 'Open email delivery',
              }
            : undefined
        }
        isPending={emails.isPending && emails.hasEmail && !entriesBlocked && !entries.isError}
        error={emails.error ?? entries.error ?? (entriesBlocked ? dogs.error : null)}
        onRetry={() => void (retryPrerequisite() || emails.refetch())}
        notice={
          !emails.hasEmail
            ? 'No email address on file, so no emails were sent.'
            : entries.data && entries.data.groups.length === 0
              ? 'No entries, so no show emails.'
              : undefined
        }
      >
        {emails.data && emails.data.length === 0 && (
          <p className={`text-sm ${MUTED}`}>No show emails sent to this address.</p>
        )}
        {emails.data && emails.data.length > 0 && (
          <ul className={LIST}>
            {emails.data.slice(0, PREVIEW).map(row => (
              <li key={row.id}>
                {row.typeLabel}
                <span className={MUTED}>
                  {' '}
                  · {row.showName} · {formatShortDate(row.attemptedAt)} ·{' '}
                </span>
                <span>{row.statusLabel}</span>
              </li>
            ))}
          </ul>
        )}
        {emails.data && omittedNote(emails.omitted)}
      </SummarySection>

      <SummarySection
        title="Support tickets"
        link={{ href: '/admin/support', label: 'Open Support Inbox' }}
        isPending={tickets.isPending}
        error={tickets.error}
        onRetry={() => void tickets.refetch()}
        notice={
          tickets.data?.hasAccount !== false ? undefined : 'No sign-in account, so no tickets.'
        }
      >
        {tickets.data && tickets.data.tickets.length === 0 && (
          <p className={`text-sm ${MUTED}`}>No tickets.</p>
        )}
        {tickets.data && tickets.data.tickets.length > 0 && (
          <ul className={LIST}>
            {tickets.data.tickets.slice(0, PREVIEW).map(ticket => (
              <li key={ticket.id}>
                <Link
                  to={`/admin/support?ticketId=${ticket.id}`}
                  className="text-primary hover:underline"
                >
                  {ticket.subject}
                </Link>
                <span className={MUTED}>
                  {' '}
                  · {TICKET_STATUS_LABELS[ticket.status]} · {formatShortDate(ticket.createdAt)}
                </span>
              </li>
            ))}
            {more(tickets.data.tickets.length, PREVIEW) && (
              <li className={MUTED}>{more(tickets.data.tickets.length, PREVIEW)} tickets</li>
            )}
          </ul>
        )}
      </SummarySection>

      <SummarySection
        title="Recent errors"
        isPending={tickets.isPending}
        error={tickets.error}
        onRetry={() => void tickets.refetch()}
        notice={
          tickets.data?.hasAccount !== false
            ? undefined
            : 'No sign-in account, so no captured errors.'
        }
      >
        {tickets.data && tickets.data.errors.length === 0 && (
          <p className={`text-sm ${MUTED}`}>No errors captured with their tickets.</p>
        )}
        {tickets.data && tickets.data.errors.length > 0 && (
          <ul className={LIST}>
            {tickets.data.errors.slice(0, PREVIEW).map(error => (
              <li key={`${error.ticketId}-${error.timestamp}-${error.message}`}>
                <Link
                  to={`/admin/support?ticketId=${error.ticketId}`}
                  className="text-primary hover:underline"
                >
                  {error.message}
                </Link>
                <span className={MUTED}>
                  {' '}
                  · {formatShortDate(error.timestamp)}
                  {error.source ? ` · ${error.source}` : ''}
                </span>
              </li>
            ))}
            {more(tickets.data.errors.length, PREVIEW) && (
              <li className={MUTED}>{more(tickets.data.errors.length, PREVIEW)} errors</li>
            )}
          </ul>
        )}
      </SummarySection>
    </div>
  );
}
