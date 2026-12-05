import { useEffect, useRef } from 'react';

import { getTrialTimezone } from '@/features/registries';
import { usePremiumRequirements } from '@/features/premium/usePremiumRequirements';
import { PremiumRequirementsNotice } from '@/features/premium/PremiumRequirementsNotice';
import { ShowPublishBlockers } from '@/features/publishing/ShowPublishBlockers';
import { usePublishBlockers } from '@/features/publishing/usePublishBlockers';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowWithLiveUses } from '@/features/show-workbench/useShowWithLiveUses';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';
import type { ShowMapClassInput, ShowMapTrialInput } from '../showMapTypes';

import { calendarDateInTimeZone } from '@/utils/calendarDate';

import { usePublishListFoldStore } from './publishListFoldStore';
import { daysUntilShowStart, isReadyForShowDayWindow } from './readyForShowDay';

interface BeforeYouCanPublishSectionProps {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  now: Date;
  /** The show's judge roster, so judge requirements are listed; absent leaves them unchecked. */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
}

type ContentProps = Omit<BeforeYouCanPublishSectionProps, 'now'> & {
  /** From the start date on the list is folded away until the header's note opens it. */
  folded: boolean;
};

function BeforeYouCanPublishContent({
  show: routeShow,
  trials,
  classes,
  judges,
  folded,
}: ContentProps) {
  const show = useShowWithLiveUses(routeShow);
  const premiumRequirements = usePremiumRequirements(
    show,
    trials,
    classes,
    judges ?? null,
    !resolveShowUses(show).publishesOwnPremium
  );
  // The same read ShowPublishBlockers makes (one query key, so one request); asked here only to
  // know whether there is anything to show.
  const blockers = usePublishBlockers(show.id, show.status === 'draft');

  const hasItems = premiumRequirements.items.length > 0;
  // A check still running has not found anything yet; do not flash an empty card for it.
  const hasBlockerContent =
    blockers.state === 'offline' || blockers.state === 'failed' || blockers.blockers.length > 0;
  const hasContent = hasItems || hasBlockerContent;
  const setFolded = usePublishListFoldStore(state => state.setFolded);
  const opened = usePublishListFoldStore(state => state.openShowId === show.id);
  const listRef = useRef<HTMLDivElement>(null);
  // Only a list with something in it is folded, so the note never opens an empty list.
  useEffect(() => {
    if (!folded || !hasContent) return undefined;
    setFolded(show.id, true);
    return () => setFolded(show.id, false);
  }, [folded, hasContent, setFolded, show.id]);
  useEffect(() => {
    if (folded && opened) listRef.current?.scrollIntoView?.({ block: 'start' });
  }, [folded, opened]);

  if (!hasContent || (folded && !opened)) return null;

  return (
    // No heading of its own: each list carries its label ("Before you can publish", "Before you
    // publish, <registry> still needs").
    <div
      ref={listRef}
      data-testid="before-you-can-publish"
      className="scroll-mt-20 space-y-3 rounded-xl border bg-card px-4 py-4"
    >
      <PremiumRequirementsNotice
        items={premiumRequirements.items}
        registry={premiumRequirements.registry}
      />
      <ShowPublishBlockers showId={show.id} clubId={show.clubId} status={show.status} />
    </div>
  );
}

/**
 * MYK9-2643: weeks before the show, outside the Ready for show day window, the registry's
 * missing facts and the publish blockers still need ONE home. Manager-only (the caller gates
 * it); nothing renders inside the window, where the same two lists sit under their checklist
 * lines, or when nothing is missing. From the start date on it is folded (MYK9-2775).
 */
export function BeforeYouCanPublishSection({ now, ...rest }: BeforeYouCanPublishSectionProps) {
  const timeZone = getTrialTimezone(rest.trials[0]);
  const { startDate } = rest.show;
  if (isReadyForShowDayWindow({ startDate, now, timeZone })) return null;
  // From the start date on the secretary is running the show: the list folds away so the class
  // entries stay above the fold, and the header's premium note opens it (MYK9-2775, MYK9-1989).
  const days = startDate
    ? daysUntilShowStart(startDate, calendarDateInTimeZone(now, timeZone))
    : null;
  const folded = days !== null && days <= 0;
  return <BeforeYouCanPublishContent key={rest.show.id} {...rest} folded={folded} />;
}
