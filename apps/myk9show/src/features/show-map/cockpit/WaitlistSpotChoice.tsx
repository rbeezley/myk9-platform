import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { InlineChoiceCard, type InlineChoice } from '@/components/common/InlineChoiceCard';
import { getEntryListHref } from '@/components/entries/management/entryManagementViews';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { logger } from '@/services/LoggingService';
import { formatOfferDeadline, resolveOfferWindowHours } from '@/lib/format/offerDeadline';
import { offerWaitlistSpot, retryWaitlistPaymentLink } from '@/features/waiting-for-you';
import { WAITLIST_COPY } from '@/pages/secretary/WaitlistManagementPage/waitlistErrorCopy';
import type { WaitlistWaiting } from '@/features/waiting-for-you/waitlistWaiting';
import { offerConfirmLine } from './waitlistOfferWording';
import { answerableSpots, type OpenSpot } from './waitlistSpotAnswerable';
import { useWaitlistSpotDismissalStore, waitlistSpotKey } from './waitlistSpotDismissalStore';

/** The last offer sent from this card: the spot is gone once it is offered, so the card keeps it. */
interface SentOffer {
  dogName: string;
  className: string;
  /** Set when the payment link failed: the spot is held but the exhibitor has no way to pay yet. */
  linkFailed?: { waitlistEntryId: string; promotedEntryId: string; until: string | null };
}

/**
 * Show Desk's answer to "A spot opened in <class>" (MYK9-2834): offer it to the dog next in line,
 * open the Waitlist, or put the question away. The card exists only where the pill does: the show
 * offers spots by hand and a dog is waiting. Offering is the Waitlist tab's own path
 * (`offerWaitlistSpot`); it is not undoable, so it asks once, in one line that names the email and
 * the payment window. The card never offers on its own and adds no waitlist rule.
 */
export function WaitlistSpotChoice({
  showId,
  waitlist,
  timeZone,
  trialLabelById,
  /** The reason offers are blocked on a closed show; null when they are not. */
  closedBlock,
}: {
  showId: string;
  waitlist: WaitlistWaiting | null;
  timeZone: string | null;
  /** Trial label by trial id: a show repeats a class across trials, so the card names which. */
  trialLabelById: ReadonlyMap<string, string>;
  closedBlock: string | null;
}) {
  const online = useIsOnline();
  const queryClient = useQueryClient();
  const dismissed = useWaitlistSpotDismissalStore(state => state.dismissed);
  const dismiss = useWaitlistSpotDismissalStore(state => state.dismiss);
  const settings = useQuery({
    ...waitListSettingsQueryOptions(showId),
    enabled: Boolean(waitlist),
  });
  const windowHours = resolveOfferWindowHours(settings.data?.config.waitlistPaymentDeadlineHours);

  // The confirmation belongs to the dog it was opened for; if the queue moves to another dog it
  // stops applying, so a send can never go to someone the secretary did not see.
  const [confirming, setConfirming] = useState<{ at: Date; entryId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState<SentOffer | null>(null);

  const answerable = answerableSpots(waitlist, dismissed);
  const spot: OpenSpot | undefined = answerable[0];
  const waitlistHref = getEntryListHref(showId, 'waitlist');

  const retryLink = async () => {
    const failure = sent?.linkFailed;
    if (!failure || !sent) return;
    setBusy(true);
    setFailed(null);
    const problem = await retryWaitlistPaymentLink({
      showId,
      waitlistEntryId: failure.waitlistEntryId,
      promotedEntryId: failure.promotedEntryId,
    });
    setBusy(false);
    if (problem) {
      setFailed(problem);
      return;
    }
    setSent({ dogName: sent.dogName, className: sent.className });
  };

  const sentCard = sent?.linkFailed ? (
    <InlineChoiceCard
      quiet
      testId="waitlist-spot-link-failed"
      heading={`Spot held for ${sent.dogName}, payment link failed`}
      detail={[
        sent.className,
        `${sent.dogName}'s exhibitor has no payment link yet${
          sent.linkFailed.until ? `, and the offer ends ${sent.linkFailed.until}` : ''
        }.`,
        failed,
      ]
        .filter(Boolean)
        .join('. ')}
      choices={[
        {
          id: 'retry',
          label: busy ? 'Trying...' : 'Try payment link again',
          disabled: busy || !online,
          onSelect: retryLink,
        },
        { id: 'open', label: 'Open waitlist', href: waitlistHref },
      ]}
    />
  ) : sent ? (
    <InlineChoiceCard
      quiet
      testId="waitlist-spot-sent"
      heading={`Offer sent to ${sent.dogName}`}
      detail={`${sent.className}. The exhibitor was emailed. Withdraw the offer from the Waitlist if plans change.`}
      choices={[{ id: 'open', label: 'Open waitlist', href: waitlistHref }]}
      onDismiss={() => setSent(null)}
      dismissLabel="Done"
    />
  ) : null;

  if (!spot || spot.nextEntryId === null) return sentCard;

  const nextEntryId = spot.nextEntryId;
  const dogName = spot.nextDogName ?? 'the next dog';
  const trialLabel = spot.trialId ? trialLabelById.get(spot.trialId) : undefined;
  const where = trialLabel ? `${spot.className} (${trialLabel})` : spot.className;
  const heading = `A spot opened in ${where}. Next in line: ${dogName}`;
  const place = answerable.length > 1 ? `1 of ${answerable.length} classes with a spot` : null;

  // Offers need a connection and an open show at the moment of sending, not only when the question
  // was first asked: the state can change while the confirmation is on screen.
  const unavailable = !online || closedBlock !== null;
  const reason = closedBlock ?? (online ? null : "You're offline. Offers need a connection.");

  const send = async () => {
    if (unavailable) return;
    setBusy(true);
    setFailed(null);
    try {
      const outcome = await offerWaitlistSpot({
        showId,
        waitlistEntryId: nextEntryId,
        joinedVia: spot.nextJoinedVia,
      });
      setSent({
        dogName,
        className: where,
        ...(outcome.paymentLink === 'failed' && {
          linkFailed: {
            waitlistEntryId: nextEntryId,
            promotedEntryId: outcome.promotedEntryId,
            until: formatOfferDeadline(new Date(Date.now() + windowHours * 3_600_000), timeZone),
          },
        }),
      });
      setConfirming(null);
      void queryClient.invalidateQueries({ queryKey: ['waitlist', showId] });
      void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
    } catch (err) {
      // 22023 is the database refusing on purpose (a trial that has already taken place).
      const refusal = err as { code?: string; message?: string };
      setFailed(
        refusal.code === '22023' && refusal.message ? refusal.message : WAITLIST_COPY.offerFailed
      );
      setConfirming(null);
      logger.error('Error offering spot from Show Desk:', 'secretary', {}, err as Error);
    } finally {
      setBusy(false);
    }
  };

  if (confirming?.entryId === nextEntryId) {
    const choices: InlineChoice[] = [
      {
        id: 'send',
        label: busy ? 'Sending...' : 'Send offer',
        disabled: busy || unavailable,
        onSelect: send,
      },
      { id: 'cancel', label: 'Cancel', disabled: busy, onSelect: () => setConfirming(null) },
    ];
    return (
      <>
        {sentCard}
        <InlineChoiceCard
          quiet
          testId="waitlist-spot-confirm"
          heading={heading}
          detail={[
            offerConfirmLine({
              dogName,
              joinedVia: spot.nextJoinedVia,
              windowHours,
              timeZone,
              now: confirming.at,
            }),
            reason,
          ]
            .filter(Boolean)
            .join(' · ')}
          choices={choices}
        />
      </>
    );
  }

  const blocked = unavailable || busy;
  return (
    <>
      {sentCard}
      <InlineChoiceCard
        quiet
        testId="waitlist-spot-card"
        heading={heading}
        detail={[place, failed, reason].filter(Boolean).join(' · ') || undefined}
        choices={[
          {
            id: 'offer',
            label: `Offer to ${dogName}`,
            disabled: blocked,
            onSelect: () => setConfirming({ at: new Date(), entryId: nextEntryId }),
          },
          { id: 'open', label: 'Open waitlist', href: waitlistHref },
        ]}
        onDismiss={() => dismiss(waitlistSpotKey(spot.classId, nextEntryId))}
      />
    </>
  );
}
