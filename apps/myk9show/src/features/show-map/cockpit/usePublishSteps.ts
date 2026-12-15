import { usePremiumRequirements } from '@/features/premium/usePremiumRequirements';
import { usePublishBlockers } from '@/features/publishing/usePublishBlockers';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowWithLiveUses } from '@/features/show-workbench/useShowWithLiveUses';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';
import type { ShowMapClassInput, ShowMapTrialInput } from '../showMapTypes';
import type { PublishStepsState } from './entryStatusCardModel';

/**
 * How many things still stand between a draft and publishing, counted from the same two reads the
 * "Before you publish" list shows (the server's blockers and the premium requirements), so the
 * Entry status card and that list can never disagree (MYK9-3058). A public show has none.
 */
export function usePublishSteps(
  routeShow: Show,
  trials: ShowMapTrialInput[],
  classes: ShowMapClassInput[],
  judges: ReadonlyArray<ShowJudgeAssignment> | undefined
): { steps: PublishStepsState; retry: () => void } {
  const show = useShowWithLiveUses(routeShow);
  const isDraft = show.status === 'draft';
  const premium = usePremiumRequirements(
    show,
    trials,
    classes,
    judges ?? null,
    !resolveShowUses(show).publishesOwnPremium
  );
  const blockers = usePublishBlockers(show.id, isDraft);
  if (!isDraft) return { steps: { state: 'ready', count: 0 }, retry: () => undefined };
  if (blockers.state === 'offline') {
    return { steps: { state: 'unavailable', offline: true }, retry: () => undefined };
  }
  if (blockers.state === 'failed') {
    return { steps: { state: 'unavailable', offline: false }, retry: blockers.retry };
  }
  if (blockers.state === 'checking' || premium.loading) {
    return { steps: { state: 'checking' }, retry: () => undefined };
  }
  return {
    steps: { state: 'ready', count: blockers.blockers.length + premium.items.length },
    retry: () => undefined,
  };
}
