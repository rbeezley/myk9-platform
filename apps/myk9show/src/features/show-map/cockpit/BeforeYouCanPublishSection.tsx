import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

import { SHOW_STICKY_SCROLL_MARGIN_CLASS } from '@/components/shows/ShowDetails/showStickyLayout';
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

import { isReadyForShowDayWindow } from './readyForShowDay';
import {
  isPublishListCollapsed,
  SEE_PUBLISH_BLOCKERS_STATE,
  type SeePublishBlockersState,
} from './publishList';

interface BeforeYouCanPublishSectionProps {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  now: Date;
  /** The show's judge roster, so judge requirements are listed; absent leaves them unchecked. */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
}

type ContentProps = Omit<BeforeYouCanPublishSectionProps, 'now'> & {
  /** From the start date on, the list is a collapsed section until it is opened (MYK9-2775). */
  collapsible: boolean;
};

function BeforeYouCanPublishContent({
  show: routeShow,
  trials,
  classes,
  judges,
  collapsible,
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
  // Known things to fix, as opposed to a check that could not run.
  const hasKnownItems = hasItems || blockers.blockers.length > 0;
  // A check still running has not found anything yet; do not flash an empty card for it.
  const hasContent = hasKnownItems || blockers.state === 'offline' || blockers.state === 'failed';

  const [open, setOpen] = useState(false);
  const summaryRef = useRef<HTMLElement>(null);
  // "See what blocks publishing" in the status pill lands here with a fresh request: open the
  // section and put focus on it, so the next keystroke reaches the fixes.
  const location = useLocation();
  const navigate = useNavigate();
  const locationState = location.state as SeePublishBlockersState | null;
  const request = locationState?.[SEE_PUBLISH_BLOCKERS_STATE];
  // Each request opens the list once, as soon as there is a list to open (adjusted while
  // rendering, so no effect sets state); the effect then brings it into view and focuses it.
  const [seenRequest, setSeenRequest] = useState<number | undefined>(undefined);
  if (collapsible && hasContent && request !== undefined && request !== seenRequest) {
    setSeenRequest(request);
    setOpen(true);
  }
  useEffect(() => {
    if (seenRequest === undefined) return;
    summaryRef.current?.scrollIntoView?.({ block: 'start' });
    summaryRef.current?.focus({ preventScroll: true });
  }, [seenRequest]);
  // Consume the request in the history entry, so a reload or a remount does not open the list
  // again; a fresh click on the pill carries a new one.
  useEffect(() => {
    if (seenRequest === undefined || request !== seenRequest) return;
    navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: { ...locationState, [SEE_PUBLISH_BLOCKERS_STATE]: undefined } }
    );
  }, [
    seenRequest,
    request,
    navigate,
    location.pathname,
    location.search,
    location.hash,
    locationState,
  ]);

  if (!hasContent) return null;

  const lists = (
    <>
      <PremiumRequirementsNotice
        items={premiumRequirements.items}
        registry={premiumRequirements.registry}
      />
      <ShowPublishBlockers showId={show.id} clubId={show.clubId} status={show.status} />
    </>
  );

  if (collapsible) {
    // On show day the class entries come first (MYK9-1989): one line that opens the lists and
    // closes them again. Without known items it only says the check could not run, quietly
    // (docs/INTENT.md, Offline Is Normal).
    return (
      <details
        data-testid="before-you-can-publish"
        data-collapsed={open ? 'false' : 'true'}
        open={open}
        onToggle={event => setOpen(event.currentTarget.open)}
        className="group rounded-xl border bg-card px-4"
      >
        <summary
          ref={summaryRef}
          className={`${SHOW_STICKY_SCROLL_MARGIN_CLASS} flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden ${
            hasKnownItems ? 'text-warning' : 'text-muted-foreground'
          }`}
        >
          <ChevronRight
            className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90"
            aria-hidden="true"
          />
          {hasKnownItems
            ? 'Before you publish: items to fix'
            : blockers.state === 'offline'
              ? 'Publishing check waits for a connection'
              : 'Publishing check could not run'}
        </summary>
        <div className="space-y-3 pb-4">{lists}</div>
      </details>
    );
  }

  return (
    // No heading of its own: each list carries its label ("Before you can publish", "Before you
    // publish, <registry> still needs").
    <div
      data-testid="before-you-can-publish"
      className="space-y-3 rounded-xl border bg-card px-4 py-4"
    >
      {lists}
    </div>
  );
}

/**
 * MYK9-2643: weeks before the show, outside the Ready for show day window, the registry's
 * missing facts and the publish blockers still need ONE home. Manager-only (the caller gates
 * it); nothing renders inside the window, where the same two lists sit under their checklist
 * lines, or when nothing is missing. From the start date on it is a collapsed section
 * (MYK9-2775).
 */
export function BeforeYouCanPublishSection({ now, ...rest }: BeforeYouCanPublishSectionProps) {
  const timeZone = getTrialTimezone(rest.trials[0]);
  if (isReadyForShowDayWindow({ startDate: rest.show.startDate, now, timeZone })) return null;
  return (
    <BeforeYouCanPublishContent
      key={rest.show.id}
      {...rest}
      collapsible={isPublishListCollapsed(rest.show, rest.trials, now)}
    />
  );
}
