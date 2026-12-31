/**
 * The checkout's fee lines (MYK9-229, MYK9-3108).
 *
 * The service fee is shown as TWO plain top-level lines, "myK9Show fee" and
 * "Card processing", that add up exactly to what the charge adds on top of the
 * entry fees. There is no combined "Service fee (N%)" line above them: a single
 * bigger number first, explained second, read as more expensive at a glance.
 *
 * Owner decision (2026-12-15, MYK9-3108): both lines are EXACT amounts with no
 * "about". They are the exact split of the fee we charge; card processing is set
 * at Stripe's standard rate, and any gap from Stripe's real cost is myK9Show's
 * to absorb. The split still comes only from `splitPlatformFee`, whose total is
 * `calculatePlatformFeeCents`, so there is no second fee formula.
 *
 * Kept OUT of CartSummary so the file that owns checkout gating does not also
 * own fee copy. The wizard's Payment step (desktop panel and phone bar share one
 * totals block) shows the longer explanation; the cart links to /fees.
 */

import { useId } from 'react';
import { Link } from 'react-router-dom';
import { formatCartCurrency, type PlatformFeeRates } from '@/store/cartStore.helpers';
import {
  CARD_PROCESSING_TAKES_WHOLE_FEE_NOTE,
  formatCardRateLabel,
  splitPlatformFee,
} from './platformFeeSplit';

interface PlatformFeeSplitLinesProps {
  /** Subtotal the fee is charged on, in cents. */
  subtotalCents: number;
  /** The live rates — the same ones stripe-checkout prices the charge with. */
  rates: PlatformFeeRates;
  /** The wizard explains each line; the cart stays concise and links to /fees. */
  showExplanation?: boolean;
  /** False when the caller places `PlatformFeeNotes` itself. */
  showNotes?: boolean;
}

/**
 * What the two lines mean, and the refund rule. Separate so the wizard can print them under
 * the total, which then stays in view on a phone (MYK9-3886).
 */
export function PlatformFeeNotes({
  subtotalCents,
  rates,
  showExplanation = true,
}: Omit<PlatformFeeSplitLinesProps, 'showNotes'>) {
  const split = splitPlatformFee(subtotalCents, rates);
  if (split.feeCents <= 0) return null;

  return (
    <div className="space-y-1">
      {/* Never says "on an order this small": the flag measures the
          arithmetic, not the size, and below ~3% it binds at every size. */}
      {split.cardProcessingCoversWholeFee && (
        <p className="text-xs text-muted-foreground">{CARD_PROCESSING_TAKES_WHOLE_FEE_NOTE}</p>
      )}
      {showExplanation && (
        <p className="text-xs text-muted-foreground">
          {/* When capped, the amount is NOT the standard rate (the note above
              says why), so the rate is named only when it is the rate charged. */}
          {split.cardProcessingCoversWholeFee
            ? 'Card processing pays for taking your card.'
            : `Card processing pays for taking your card, at Stripe’s standard rate (${formatCardRateLabel()}).`}{' '}
          The myK9Show fee is what myK9Show keeps. The club receives 100% of the entry fees.
        </p>
      )}
      {/* MYK9-3179 (C16): the refund rule at body size, not fine print. */}
      <p className="text-sm text-foreground">
        A refund returns entry fees, not these two fees, except in the cases explained in{' '}
        <Link
          to="/fees"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-foreground"
        >
          How our fees work
        </Link>
        .
      </p>
    </div>
  );
}

export function PlatformFeeSplitLines({
  subtotalCents,
  rates,
  showExplanation = true,
  showNotes = true,
}: PlatformFeeSplitLinesProps) {
  const headingId = useId();
  const split = splitPlatformFee(subtotalCents, rates);
  if (split.feeCents <= 0) return null;

  return (
    <div className="space-y-1" data-testid="platform-fee-lines">
      {/* MYK9-3179 (C16): the show page and the entries panel call this the online service
          fee, so the two exact lines say they are that fee. A label only, never a combined
          amount above them (MYK9-3108). */}
      <p className="text-sm text-muted-foreground" id={headingId}>
        Online service fee:
      </p>
      <div role="group" aria-labelledby={headingId} className="space-y-1 pl-3">
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-muted-foreground">myK9Show fee</span>
          <span className="tabular-nums">{formatCartCurrency(split.platformShareCents)}</span>
        </div>
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Card processing</span>
          <span className="tabular-nums">{formatCartCurrency(split.cardProcessingCents)}</span>
        </div>
      </div>

      {showNotes && (
        <PlatformFeeNotes
          subtotalCents={subtotalCents}
          rates={rates}
          showExplanation={showExplanation}
        />
      )}
    </div>
  );
}

export default PlatformFeeSplitLines;
