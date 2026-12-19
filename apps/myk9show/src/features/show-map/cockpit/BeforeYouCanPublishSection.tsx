import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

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

export const PUBLISH_STEPS_ANCHOR = 'before-you-can-publish';

interface BeforeYouCanPublishSectionProps {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  now: Date;
  /** The show's judge roster, so judge requirements are listed; absent leaves them unchecked. */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
}

type ContentProps = Omit<BeforeYouCanPublishSectionProps, 'now'>;

function BeforeYouCanPublishContent({ show: routeShow, trials, classes, judges }: ContentProps) {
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

  // MYK9-3246: the Entry Forms status card links here with this hash, opened and in view.
  const wantedByLink = useLocation().hash === `#${PUBLISH_STEPS_ANCHOR}`;
  const [open, setOpen] = useState(wantedByLink);
  const listRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (wantedByLink) listRef.current?.scrollIntoView?.({ block: 'center' });
  }, [wantedByLink, hasContent]);

  if (!hasContent) return null;

  const lists = (
    <>
      <PremiumRequirementsNotice
        items={premiumRequirements.items}
        registry={premiumRequirements.registry}
        published={show.status !== 'draft'}
      />
      <ShowPublishBlockers showId={show.id} clubId={show.clubId} status={show.status} />
    </>
  );

  // One amber line that opens the lists and closes them again (MYK9-2968; on show day since
  // MYK9-2775), so the class work keeps the window. Without known items it only says the check
  // could not run, quietly (docs/INTENT.md, Offline Is Normal).
  return (
    <details
      ref={listRef}
      data-testid="before-you-can-publish"
      data-collapsed={open ? 'false' : 'true'}
      open={open}
      onToggle={event => setOpen(event.currentTarget.open)}
      className="group px-1"
    >
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden ${
          hasKnownItems ? 'text-warning' : 'text-muted-foreground'
        }`}
      >
        <ChevronRight
          className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        {hasKnownItems
          ? show.status === 'draft'
            ? 'Before you publish: items to fix'
            : 'Items to fix'
          : blockers.state === 'offline'
            ? 'Publishing check waits for a connection'
            : 'Publishing check could not run'}
      </summary>
      <div className="space-y-3 pb-4">{lists}</div>
    </details>
  );
}

/**
 * MYK9-2643: weeks before the show, outside the Ready for show day window, the registry's
 * missing facts and the publish blockers still need ONE home. Manager-only (the caller gates
 * it); nothing renders inside the window, where the same two lists sit under their checklist
 * lines, or when nothing is missing. It is one collapsed line (MYK9-2775 on show day, every day
 * since MYK9-2968); from the start date on Show Desk moves it below the class work.
 */
export function BeforeYouCanPublishSection({ now, ...rest }: BeforeYouCanPublishSectionProps) {
  const timeZone = getTrialTimezone(rest.trials[0]);
  if (isReadyForShowDayWindow({ startDate: rest.show.startDate, now, timeZone })) return null;
  return <BeforeYouCanPublishContent key={rest.show.id} {...rest} />;
}
