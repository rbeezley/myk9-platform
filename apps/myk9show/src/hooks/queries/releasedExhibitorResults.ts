import type { ResultStatus } from '@/components/common/ResultBadge';
import type { ExhibitorResult } from './useExhibitorResults';

/** A posted result whose status the viewer can read: the only kind title legs and statistics count. */
export type PostedExhibitorResult = ExhibitorResult & { resultStatus: ResultStatus };

function isPostedResult(r: ExhibitorResult): r is PostedExhibitorResult {
  return !!r.resultsReleasedAt && r.resultStatus != null;
}

/**
 * MYK9-1178: a class's results can still change until the secretary posts it,
 * so title legs and statistics count POSTED rows only. Past Results keeps the
 * full list and shows the rest as "Results not posted yet" (MYK9-2766). A
 * posted row whose status the view still withholds is not counted either: it
 * would otherwise read as an NQ. Both derived hooks read through this one gate.
 */
export function onlyReleasedResults(results: ExhibitorResult[]): PostedExhibitorResult[] {
  return results.filter(isPostedResult);
}

/** How many of these rows `onlyReleasedResults` drops: the results still waiting on posting. */
export function countUnreleased(results: ExhibitorResult[]): number {
  return results.length - onlyReleasedResults(results).length;
}
