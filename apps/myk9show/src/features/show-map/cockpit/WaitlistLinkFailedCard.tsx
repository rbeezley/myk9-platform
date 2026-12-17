import { useState } from 'react';
import { InlineChoiceCard } from '@/components/common/InlineChoiceCard';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { retryWaitlistPaymentLink } from '@/features/waiting-for-you';

/** A spot that was offered but whose payment link could not be made (MYK9-3190, S5). */
export interface LinkFailure {
  showId: string;
  waitlistEntryId: string;
  promotedEntryId: string;
  dogName: string;
  className: string;
  until: string | null;
}

/**
 * Keeps "Spot held, payment link failed" on Show Desk until the link is made. It owns its own
 * retry and error state, so several held spots, or an offer for another class, never share or
 * overwrite it. The exhibitor has no way to pay until this clears.
 */
export function WaitlistLinkFailedCard({
  failure,
  waitlistHref,
  onResolved,
}: {
  failure: LinkFailure;
  waitlistHref: string;
  onResolved: (failure: LinkFailure) => void;
}) {
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const retry = async () => {
    setBusy(true);
    setProblem(null);
    const result = await retryWaitlistPaymentLink({
      showId: failure.showId,
      waitlistEntryId: failure.waitlistEntryId,
      promotedEntryId: failure.promotedEntryId,
    });
    setBusy(false);
    if (result) setProblem(result);
    else onResolved(failure);
  };

  return (
    <InlineChoiceCard
      quiet
      testId="waitlist-spot-link-failed"
      heading={`Spot held for ${failure.dogName}, payment link failed`}
      detail={[
        failure.className,
        `${failure.dogName}'s exhibitor has no payment link yet${
          failure.until ? `, and the offer ends ${failure.until}` : ''
        }.`,
        problem,
      ]
        .filter(Boolean)
        .join('. ')}
      choices={[
        {
          id: 'retry',
          label: busy ? 'Trying...' : 'Try payment link again',
          disabled: busy || !online,
          onSelect: retry,
        },
        { id: 'open', label: 'Open waitlist', href: waitlistHref },
      ]}
    />
  );
}
