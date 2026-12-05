import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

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
  /** From the start date on, the list is folded until it is asked for (MYK9-2775). */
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
  const noteShowing = usePublishListFoldStore(state => state.premiumNoteShowId === show.id);
  const setFolded = usePublishListFoldStore(state => state.setFolded);
  const openedFromNote = usePublishListFoldStore(state => state.openShowId === show.id);
  const [openedHere, setOpenedHere] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  // Folded away behind the header's note only while that note is there to open it, and only with
  // something in the list, so nothing is ever hidden without a way back to it.
  const behindNote = folded && hasContent && noteShowing;
  useEffect(() => {
    if (!behindNote) return undefined;
    setFolded(show.id, true);
    return () => setFolded(show.id, false);
  }, [behindNote, setFolded, show.id]);
  useEffect(() => {
    if (behindNote && openedFromNote) listRef.current?.scrollIntoView?.({ block: 'start' });
  }, [behindNote, openedFromNote]);

  if (!hasContent) return null;
  if (behindNote && !openedFromNote) return null;
  if (folded && !behindNote && !openedHere) {
    // No header note to open it (a club that publishes its own premium, or both pages live):
    // one line of its own, so the list stays reachable without taking the entries' room.
    return (
      <div
        data-testid="before-you-can-publish"
        data-collapsed="true"
        className="flex flex-wrap items-center gap-x-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-1 text-sm"
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <span className="font-medium text-warning">Publishing still has items to fix.</span>
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setOpenedHere(true)}
          className="min-h-11 font-medium text-primary underline-offset-4 hover:underline"
        >
          See what&rsquo;s needed
        </button>
      </div>
    );
  }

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
