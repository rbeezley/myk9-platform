import { formatResultsAvailableEmail } from '../_shared/resultsAvailableEmail.ts';
import { myShowsEntriesUrl } from './lifecycle-email-shared.ts';

/**
 * The "results available" email (MYK9-2076 producer, sent automatically since MYK9-2426):
 * rendered when it is SENT. It links each exhibitor to their own show on My Shows and lists
 * nobody's results, so the privacy rule in docs/INTENT.md (Exhibitor) holds.
 */

/**
 * A results email still goes once the secretary marks the show completed in the quiet
 * minutes: the producer's any-row guard queues no replacement, so skipping it would lose
 * the email for good.
 */
const RESULTS_SHOW_STATUSES = ['published', 'upcoming', 'in_progress', 'completed'];

export function showHearsResults(show: {
  status: string | null;
  deleted_at?: string | null;
}): boolean {
  if (show.deleted_at) return false;
  return RESULTS_SHOW_STATUSES.includes((show.status ?? '').toLowerCase());
}

export function renderResultsAvailableEmail(args: {
  showId: string;
  showName: string | null;
  recipientName: string | null;
}): { subject: string; body: string } {
  return formatResultsAvailableEmail({
    showName: args.showName,
    recipientName: args.recipientName,
    resultsUrl: myShowsEntriesUrl(args.showId),
  });
}
