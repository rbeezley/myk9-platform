/**
 * One status line per show card (MYK9-3294, phase 2): "Paid · 2 accepted · 1 pending review",
 * "Waiting on payment · $60.00 in entry fees due", "Pay $60.00 at show", then the show's one entry
 * window line ("Change entries through Jan 28, 2027" or "Entries closed").
 *
 * It replaces the money word in the header meta and the tinted balance strip (owner decision
 * 2026-12-20: one plain status line, the Finish paying button lives once in Needs your
 * attention). It decides WORDS only: every amount and link comes from `deriveShowMoneyState`,
 * and the settled words from `settledOrderFacts`, both over the show's FULL order set, so a
 * Dog or Status filter cannot make this line disagree with Needs your attention.
 *
 * @module MyEntriesPage/modules/ShowStatusLine
 */

import { Link } from 'react-router-dom';
import { Fragment } from 'react';
import { Check } from 'lucide-react';
import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import type { MyEntry } from './my-entries-types';
import { formatDogEntriesSubject } from './myShowHeaderFormat';
import { balanceDueWhereToPay } from './needsAttention';
import { settledOrderFacts } from './settledMoneyWord';
import type { ShowMoneyState } from './showMoneyState';
import { countShowReview } from './showReviewCounts';

/**
 * Between two facts. The no-break space ties the dot to the fact before it, so a wrapped line can
 * end on a dot but never start with one.
 */
const FACT_SEPARATOR = '\u00a0· ';

export interface ShowStatusLineProps {
  money: ShowMoneyState;
  /** The show's FULL, unfiltered order set (the same one `money` was derived from). */
  orders: readonly MyEntry[];
  showId: string;
  isPastShow: boolean;
  /** "Change entries through ..." or "Entries closed"; null when neither applies. */
  entryWindowText: string | null;
  /** Off My Shows (the show page), where the Finish paying button is not on this page. */
  awayFromMyShows?: boolean | undefined;
}

/**
 * The settled facts with the review counts after "Paid": paid never stands in for accepted. The
 * dog card already says which entry the secretary is reviewing, so this line only counts.
 */
function settledFacts(orders: readonly MyEntry[], isPastShow: boolean): string[] {
  const facts = settledOrderFacts(orders);
  if (!facts.includes('Paid') || isPastShow) return facts;
  const review = countShowReview(orders);
  const counts = [
    ...(review.accepted > 0 ? [`${review.accepted} accepted`] : []),
    ...(review.pendingReview > 0 ? [`${review.pendingReview} pending review`] : []),
  ];
  const paidAt = facts.indexOf('Paid');
  return [...facts.slice(0, paidAt + 1), ...counts, ...facts.slice(paidAt + 1)];
}

export function ShowStatusLine({
  money,
  orders,
  showId,
  isPastShow,
  entryWindowText,
  awayFromMyShows = false,
}: ShowStatusLineProps) {
  if (money.kind === 'balance-due') {
    // INTENT: a show's balance due is always visible on its own card, never collapsed behind a
    // disclosure. Owner decision 2026-12-20 (MYK9-3294): the Finish paying button lives once, in
    // Needs your attention at the top of My Shows; the card keeps the balance as text. The
    // all-shows total that used to sit above the cards was removed on the owner's decision of
    // 2026-11-14 (MYK9-2030) because two totals on one page disagreed; do not add it back.
    return (
      <div className="myk9-entries-show-status" data-testid="show-balance-due">
        <p className="myk9-entries-show-status-facts">
          <span className="font-semibold text-warning">Waiting on payment</span>
          {FACT_SEPARATOR}
          <span>{formatPaymentCents(money.amountCents, 'USD')} in entry fees due</span>
        </p>
        <p className="myk9-entries-show-status-note">
          {formatDogEntriesSubject(money.dueDogNames)} {money.dueDogNames.length > 1 ? 'are' : 'is'}{' '}
          waiting on payment.{' '}
          {awayFromMyShows && money.paymentHref ? (
            <Link
              to="/exhibitor/entries"
              className="inline-flex min-h-[44px] items-center font-medium text-primary underline-offset-4 hover:underline"
            >
              Finish paying on My Shows
            </Link>
          ) : (
            balanceDueWhereToPay(money.paymentHref, showId)
          )}
        </p>
        {entryWindowText && <p className="myk9-entries-show-status-note">{entryWindowText}</p>}
      </div>
    );
  }

  const facts =
    money.kind === 'settled'
      ? settledFacts(orders, isPastShow)
      : money.kind === 'pay-at-show'
        ? [`Pay ${formatPaymentCents(money.amountCents, 'USD')} at show`]
        : [];
  if (facts.length === 0 && !entryWindowText) return null;

  return (
    <div className="myk9-entries-show-status" data-testid="show-status">
      {facts.length > 0 && (
        <p className="myk9-entries-show-status-facts">
          {facts.map((fact, index) => (
            <Fragment key={fact}>
              {index > 0 && FACT_SEPARATOR}
              {fact === 'Paid' ? (
                <span className="inline-flex items-center gap-1 font-semibold text-success">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Paid
                </span>
              ) : (
                <span>{fact}</span>
              )}
            </Fragment>
          ))}
        </p>
      )}
      {entryWindowText && <p className="myk9-entries-show-status-note">{entryWindowText}</p>}
    </div>
  );
}
