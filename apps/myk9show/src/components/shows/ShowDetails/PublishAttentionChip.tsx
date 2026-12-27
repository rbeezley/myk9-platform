import React from 'react';
import { usePremiumPublishControl } from '@/features/premium/usePremiumPublishControl';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowStore } from '@/store/showStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PREMIUM_CARD_ANCHOR } from '@/features/show-workbench/publishReadiness';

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
  const uses = resolveShowUses(show);
  const isPhone = useMediaQuery('(max-width: 639px)');
  if (!canManageShow || infoState !== 'ready') return null;
  // MYK9-2054: reminders follow "We publish our own premium list". A club that does has no
  // nudge at all; every other club hears about a premium or its public page that is not up.
  const landingNudge = !uses.publishesOwnPremium && hasPublishedPremium && landingUnpublished;
  // "Publish landing page" lives on the premium card, not the landing card (INTENT: readiness
  // links land on the fix).
  const target =
    !hasPublishedPremium && !uses.publishesOwnPremium
      ? {
          label: 'premium list not yet published',
          phoneLabel: 'Publish premium',
          anchor: PREMIUM_CARD_ANCHOR,
        }
      : landingNudge
        ? {
            label: 'landing page not yet published',
            phoneLabel: 'Publish landing page',
            anchor: PREMIUM_CARD_ANCHOR,
          }
        : null;
  if (!target) return null;
  return (
    <>
      {/* Hidden on a phone, where the nudge wraps under the status button and a dot would hang. */}
      <span aria-hidden="true" className="max-sm:hidden">
        ·
      </span>
      <button
        type="button"
        onClick={() => onOpen(target.anchor)}
        // A real 44px-tall target (docs/INTENT.md); a pseudo-element hit area measures 20px.
        className="inline-flex min-h-11 items-center font-medium text-warning underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:text-[13px]"
      >
        {/* A phone's row is shared with "Save for show day", so it names the action (MYK9-3276). */}
        {isPhone ? target.phoneLabel : target.label}
      </button>
    </>
  );
};
