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

import { PUBLISH_LISTS_ANCHOR, useScrollToPublishLists } from './publishListsAnchor';
import { isReadyForShowDayWindow } from './readyForShowDay';

interface BeforeYouCanPublishSectionProps {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  now: Date;
  /** The show's judge roster, so judge requirements are listed; absent leaves them unchecked. */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
}

function BeforeYouCanPublishContent({
  show: routeShow,
  trials,
  classes,
  judges,
}: Omit<BeforeYouCanPublishSectionProps, 'now'>) {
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
  useScrollToPublishLists();

  const hasItems = premiumRequirements.items.length > 0;
  // A check still running has not found anything yet; do not flash an empty card for it.
  const hasBlockerContent =
    blockers.state === 'offline' || blockers.state === 'failed' || blockers.blockers.length > 0;
  if (!hasItems && !hasBlockerContent) return null;

  return (
    // No heading of its own: each list carries its label ("Before you can publish", "Before you
    // publish, <registry> still needs").
    <div
      id={PUBLISH_LISTS_ANCHOR}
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
 * lines, or when nothing is missing.
 */
export function BeforeYouCanPublishSection({ now, ...rest }: BeforeYouCanPublishSectionProps) {
  const timeZone = getTrialTimezone(rest.trials[0]);
  if (isReadyForShowDayWindow({ startDate: rest.show.startDate, now, timeZone })) return null;
  return <BeforeYouCanPublishContent key={rest.show.id} {...rest} />;
}
