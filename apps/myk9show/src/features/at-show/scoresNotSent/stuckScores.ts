import type { UnsentWork } from '@/services/replication/unsentWork';
import { SCORE_STUCK_AFTER_MS } from '@/services/observability/showDayProblem';

/**
 * The shows with a score that has sat unsent on this device for more than 10 minutes
 * (MYK9-2402). Waiting and refused scores both count; a superseded one is only awaiting
 * removal and is not a score that failed to save. A score with no show stamp cannot be
 * attributed, so it is left out: the RPC needs a show it can check the caller against.
 */
export function showsWithStuckScores(work: UnsentWork, now: number): Set<string> {
  const shows = new Set<string>();
  for (const score of work.scores) {
    if (score.state === 'superseded' || !score.showId) continue;
    if (now - score.mutation.timestamp > SCORE_STUCK_AFTER_MS) shows.add(score.showId);
  }
  return shows;
}
