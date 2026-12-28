import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useEffectiveWithdrawalPolicy } from '@/features/payments/useEffectiveWithdrawalPolicy';
import {
  SERVICE_FEE_SENTENCE,
  type WithdrawalPolicyTextSource,
} from '@/features/payments/withdrawalPolicyText';
import { DETAILS_LINK, DETAILS_SUBHEADING } from './detailsStyles';
import { useDetailsAnchorNavigation } from './useDetailsAnchorNavigation';

/** A link to `#details-withdrawal-policy` opens the policy in full (MYK9-3253). */
export const WITHDRAWAL_POLICY_ANCHOR = 'details-withdrawal-policy';

const POLICY_SOURCE_NOTE: Record<WithdrawalPolicyTextSource, string> = {
  show: 'This show’s own text.',
  club: 'The club’s text, used by every show that sets none of its own.',
  default: 'The default text, built from the policy fields and the show’s registry.',
};

/**
 * MYK9-1976: the policy text exhibitors read, exactly as they read it (the show's text, else the
 * club's, else the default), and which of the three it is. MYK9-3253: it opens as a two-line
 * preview of that same text, cut by the layout and never summarised, with "Read full policy" for
 * every word. The service-fee sentence always shows: the club's text never replaces it.
 */
export function ShowAboutWithdrawal({ showId }: { showId: string }) {
  const policy = useEffectiveWithdrawalPolicy(showId);
  const { hash, navigationKey: key } = useDetailsAnchorNavigation();
  const linked = hash === `#${WITHDRAWAL_POLICY_ANCHOR}`;
  // The reader's own toggle holds for this navigation only, so a new link to the policy (a new
  // `key`) opens it again after "Show less".
  const [toggled, setToggled] = useState<{ key: string; open: boolean } | null>(null);
  const open = toggled?.key === key ? toggled.open : linked;
  const textId = useId();

  return (
    <section
      id={WITHDRAWAL_POLICY_ANCHOR}
      aria-label="Withdrawal policy"
      className="scroll-mt-20 space-y-1 p-4"
    >
      <h3 className={DETAILS_SUBHEADING}>Withdrawal &amp; refund policy</h3>
      {policy.isLoading ? (
        <Skeleton className="h-5 w-56" aria-label="Loading withdrawal policy" />
      ) : !policy.data ? (
        <p className="text-sm">The withdrawal policy is unavailable right now.</p>
      ) : (
        <>
          <p
            id={textId}
            // Closed, line breaks collapse so the two clamped lines are words, not a blank line and a
            // lone ellipsis; open, the club's own paragraphs show as written.
            className={cn('text-sm', open ? 'whitespace-pre-line' : 'line-clamp-2')}
            data-testid="withdrawal-policy-text"
          >
            {policy.data.text}
          </p>
          <p className="text-sm">{SERVICE_FEE_SENTENCE}</p>
          {open && (
            <p className="text-xs text-muted-foreground">
              {POLICY_SOURCE_NOTE[policy.data.textSource]}
            </p>
          )}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={textId}
            onClick={() => setToggled({ key, open: !open })}
            className={DETAILS_LINK}
          >
            {open ? 'Show less' : 'Read full policy'}
          </button>
        </>
      )}
      <div>
        <Link to="?edit=true&editTab=venue" className={DETAILS_LINK}>
          Change in Venue, rules &amp; features
        </Link>
      </div>
    </section>
  );
}
