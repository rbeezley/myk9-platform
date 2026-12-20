import { usePublishBlockers } from '@/features/publishing/usePublishBlockers';
import type { Show } from '@/types/show-types';
import type { PublishStepsState } from './entryStatusCardModel';

const NO_RETRY = () => undefined;

/**
 * What still stops a draft from publishing, for the Entry status card: the server's publish
 * blockers only. MYK9-3285: the registry's premium requirements are warnings (they never stop
 * publishing or entries), so they are counted on Needs Attention, not here, and never turn
 * "Publish" into "Finish steps". A public show has none.
 */
export function usePublishSteps(show: Show): { steps: PublishStepsState; retry: () => void } {
  const isDraft = show.status === 'draft';
  const required = usePublishBlockers(show.id, isDraft);
  if (!isDraft) return { steps: { state: 'ready', count: 0 }, retry: NO_RETRY };
  if (required.state === 'offline') {
    return { steps: { state: 'unavailable', offline: true }, retry: NO_RETRY };
  }
  if (required.state === 'failed') {
    return { steps: { state: 'unavailable', offline: false }, retry: required.retry };
  }
  if (required.state === 'checking') return { steps: { state: 'checking' }, retry: NO_RETRY };
  return { steps: { state: 'ready', count: required.blockers.length }, retry: NO_RETRY };
}
