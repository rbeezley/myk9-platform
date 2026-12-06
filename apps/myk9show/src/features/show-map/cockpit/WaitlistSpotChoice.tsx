import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { InlineChoiceCard, type InlineChoice } from '@/components/common/InlineChoiceCard';
import { getEntryListHref } from '@/components/entries/management/entryManagementViews';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { logger } from '@/services/LoggingService';
import { resolveOfferWindowHours } from '@/lib/format/offerDeadline';
import { offerWaitlistSpot } from '@/features/waiting-for-you';
import { WAITLIST_COPY } from '@/pages/secretary/WaitlistManagementPage/waitlistErrorCopy';
import type { WaitlistWaiting } from '@/features/waiting-for-you/waitlistWaiting';
import { offerConfirmLine } from './waitlistOfferWording';
import { useWaitlistSpotDismissalStore, waitlistSpotKey } from './waitlistSpotDismissalStore';

type OpenSpot = WaitlistWaiting['openSpots'][number];

/** The last offer sent from this card: the spot is gone once it is offered, so the card keeps it. */
interface SentOffer {
  dogName: string;
  className: string;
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
  /** The reason offers are blocked on a closed show; null when they are not. */
  closedBlock,
}: {
  showId: string;
  waitlist: WaitlistWaiting | null;
  timeZone: string | null;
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

  const [confirmingAt, setConfirmingAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState<SentOffer | null>(null);

  const answerable = (waitlist?.openSpots ?? []).filter(
    spot =>
      spot.nextEntryId !== null && !dismissed.has(waitlistSpotKey(spot.classId, spot.nextEntryId))
  );
  const spot: OpenSpot | undefined = answerable[0];
  const waitlistHref = getEntryListHref(showId, 'waitlist');

  if (!spot || spot.nextEntryId === null) {
    if (!sent) return null;
    return (
      <InlineChoiceCard
        testId="waitlist-spot-sent"
        heading={`Offer sent to ${sent.dogName}`}
        detail={`${sent.className}. The exhibitor was emailed. Withdraw the offer from the Waitlist if plans change.`}
        choices={[{ id: 'open', label: 'Open waitlist', href: waitlistHref }]}
        onDismiss={() => setSent(null)}
        dismissLabel="Done"
      />
    );
  }

  const nextEntryId = spot.nextEntryId;
  const dogName = spot.nextDogName ?? 'the next dog';
  const heading = `A spot opened in ${spot.className}. Next in line: ${dogName}`;
  const place = answerable.length > 1 ? `1 of ${answerable.length} classes with a spot` : null;

  const send = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await offerWaitlistSpot({
        showId,
        waitlistEntryId: nextEntryId,
        joinedVia: spot.nextJoinedVia,
      });
      setSent({ dogName, className: spot.className });
      setConfirmingAt(null);
      void queryClient.invalidateQueries({ queryKey: ['waitlist', showId] });
      void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
    } catch (err) {
      // 22023 is the database refusing on purpose (a trial that has already taken place).
      const refusal = err as { code?: string; message?: string };
      setFailed(
        refusal.code === '22023' && refusal.message ? refusal.message : WAITLIST_COPY.offerFailed
      );
      setConfirmingAt(null);
      logger.error('Error offering spot from Show Desk:', 'secretary', {}, err as Error);
    } finally {
      setBusy(false);
    }
  };

  if (confirmingAt) {
    const choices: InlineChoice[] = [
      { id: 'send', label: busy ? 'Sending...' : 'Send offer', disabled: busy, onSelect: send },
      { id: 'cancel', label: 'Cancel', disabled: busy, onSelect: () => setConfirmingAt(null) },
    ];
    return (
      <InlineChoiceCard
        testId="waitlist-spot-confirm"
        heading={heading}
        detail={offerConfirmLine({
          dogName,
          joinedVia: spot.nextJoinedVia,
          windowHours,
          timeZone,
          now: confirmingAt,
        })}
        choices={choices}
      />
    );
  }

  const blocked = !online || closedBlock !== null || busy;
  const reason = closedBlock ?? (online ? null : "You're offline. Offers need a connection.");
  return (
    <InlineChoiceCard
      testId="waitlist-spot-card"
      heading={heading}
      detail={[place, failed, reason].filter(Boolean).join(' · ') || undefined}
      choices={[
        {
          id: 'offer',
          label: `Offer to ${dogName}`,
          disabled: blocked,
          onSelect: () => setConfirmingAt(new Date()),
        },
        { id: 'open', label: 'Open waitlist', href: waitlistHref },
      ]}
      onDismiss={() => dismiss(waitlistSpotKey(spot.classId, nextEntryId))}
    />
  );
}
