import { usePublishAttention } from '@/features/publishing/usePublishAttention';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';
import type { ShowMapClassInput, ShowMapTrialInput } from '../showMapTypes';
import type { PublishStepsState } from './entryStatusCardModel';

const NO_RETRY = () => undefined;

/**
 * How many things still stand between a draft and publishing. MYK9-3285: counted by the one
 * publish model Needs Attention lists and Show Desk's tab counts (usePublishAttention), so the
 * Entry status card can never disagree with either. A public show has none.
 */
export function usePublishSteps(
  routeShow: Show,
  trials: ShowMapTrialInput[],
  classes: ShowMapClassInput[],
  judges: ReadonlyArray<ShowJudgeAssignment> | undefined
): { steps: PublishStepsState; retry: () => void } {
  const publish = usePublishAttention({ show: routeShow, trials, classes, judges, enabled: true });
  const { required } = publish;
  if (!publish.isDraft) return { steps: { state: 'ready', count: 0 }, retry: NO_RETRY };
  if (required.state === 'offline') {
    return { steps: { state: 'unavailable', offline: true }, retry: NO_RETRY };
  }
  if (required.state === 'failed') {
    return { steps: { state: 'unavailable', offline: false }, retry: required.retry };
  }
  if (required.state === 'checking' || publish.registryChecking) {
    return { steps: { state: 'checking' }, retry: NO_RETRY };
  }
  return {
    steps: { state: 'ready', count: publish.count, partial: publish.unread },
    retry: NO_RETRY,
  };
}
