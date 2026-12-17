/**
 * The notice rows pinned inside the entry list header's sticky block (MYK9-2012): the saved score
 * line, scores not sent, and (MYK9-2013) the one-tap mark-class-complete offer. One copy for the
 * single and the combined list.
 */
import { SavedScoreLine } from './SavedScoreLine';
import { ClassScoresNotSentLine } from './ClassScoresNotSentLine';
import { MarkClassCompleteOffer, type MarkClassCompleteOfferProps } from './MarkClassCompleteOffer';

export function ClassHeaderBanner({
  showId,
  ...offer
}: MarkClassCompleteOfferProps & { showId: string | undefined }) {
  return (
    <>
      <SavedScoreLine />
      <ClassScoresNotSentLine showId={showId} classIds={offer.classIds} />
      <MarkClassCompleteOffer {...offer} />
    </>
  );
}
