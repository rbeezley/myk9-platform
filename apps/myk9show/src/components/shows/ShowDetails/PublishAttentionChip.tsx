import React, { useEffect } from 'react';
import { usePremiumPublishControl } from '@/features/premium/usePremiumPublishControl';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowStore } from '@/store/showStore';
import { PREMIUM_CARD_ANCHOR } from '@/features/show-workbench/publishReadiness';
import { usePublishListFoldStore } from '@/features/show-map/cockpit/publishListFoldStore';

const PREMIUM_NOTE = 'premium list not yet published';

interface PublishAttentionChipProps {
  showId: string;
  canManageShow: boolean;
  /** Opens the Details tab, where the publishing cards are, on the card (anchor id) that fixes it. */
  onOpen: (anchor: string) => void;
}

/**
 * The publishing nudge, as the tail of the header's status line (MYK9-1282): "Published ·
 * premium list not yet published". Plain amber text, not a second chip beside a status pill.
 *
 * The publishing cards live on the Details tab, so the header carries the task: while the premium
 * list or the landing page is unpublished, it says so and opens Details on that card on click. Once both
 * are published it renders nothing. It reads the same publish state the cards do.
 *
 * From the start date on, Show Desk folds its "Before you publish" list away behind the premium
 * note (MYK9-2775): while that list is folded and closed, the premium note's click opens it.
 */
export const PublishAttentionChip: React.FC<PublishAttentionChipProps> = ({
  showId,
  canManageShow,
  onOpen,
}) => {
  const { infoState, hasPublishedPremium, landingUnpublished } = usePremiumPublishControl(
    showId,
    true,
    canManageShow
  );
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  const listFolded = usePublishListFoldStore(state => state.foldedShowId === showId);
  const listOpen = usePublishListFoldStore(state => state.openShowId === showId);
  const setPremiumNote = usePublishListFoldStore(state => state.setPremiumNote);
  const openList = usePublishListFoldStore(state => state.open);
  const uses = resolveShowUses(show);
  const ready = canManageShow && infoState === 'ready';
  // MYK9-2054: reminders follow "We publish our own premium list". A club that does has no
  // nudge at all; every other club hears about a premium or its public page that is not up.
  const landingNudge = !uses.publishesOwnPremium && hasPublishedPremium && landingUnpublished;
  // "Publish landing page" lives on the premium card, not the landing card (INTENT: readiness
  // links land on the fix).
  const target =
    !hasPublishedPremium && !uses.publishesOwnPremium
      ? { label: PREMIUM_NOTE, anchor: PREMIUM_CARD_ANCHOR }
      : landingNudge
        ? { label: 'landing page not yet published', anchor: PREMIUM_CARD_ANCHOR }
        : null;
  // Only the premium note opens Show Desk's folded list; the landing note keeps its card.
  const premiumNote = ready && target?.label === PREMIUM_NOTE;
  useEffect(() => {
    if (!premiumNote) return undefined;
    setPremiumNote(showId, true);
    return () => setPremiumNote(showId, false);
  }, [premiumNote, setPremiumNote, showId]);
  if (!ready || !target) return null;
  // While the folded list is closed, the first click opens it; after that the note goes to the
  // premium card as always.
  const opensList = premiumNote && listFolded && !listOpen;
  return (
    <>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={() => (opensList ? openList(showId) : onOpen(target.anchor))}
        // Small to sit in the line under the name; the pseudo-element stretches the target to 44px
        // (docs/INTENT.md) without taking any layout space.
        className="relative inline-flex items-center font-medium text-warning underline-offset-2 before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {target.label}
      </button>
    </>
  );
};
