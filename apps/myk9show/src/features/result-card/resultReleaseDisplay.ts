/**
 * MYK9-263's rule, in one place: placement is withheld until the class is
 * posted (`results_released_at`). MYK9-2709: a result stays preliminary until it is posted AND
 * the judge has initialled (`judge_signed_off_at`), as the printed sheet does.
 *
 * `MyShowClassRow` had this check inline and correct. `PastResultsSection`
 * (dog Career → Past Results) and the show page's "My run schedule" restated
 * it themselves — one dropped the release check entirely, the other omitted
 * it — and each surface drifted from the rule in its own way (MYK9-805). All
 * three now read from this one gate.
 *
 * @module features/result-card/resultReleaseDisplay
 */

import { isResultFinal } from '@myk9/core';

export interface ResultReleaseDisplayInput {
  resultsReleasedAt: string | null | undefined;
  /** `classes.judge_signed_off_at`. Required so no caller can forget it and read final. */
  judgeSignedOffAt: string | null | undefined;
  resultStatus: string | null | undefined;
  finalPlacement: number | null | undefined;
}

export interface ResultReleaseDisplay {
  /** Whether the class has been released. */
  isReleased: boolean;
  /** The placement to render, or `undefined` when withheld, absent, or the un-ranked 0 default. */
  placement: number | undefined;
  /** True until the class is posted and the judge has initialled; surfaces say "preliminary". */
  isPreliminary: boolean;
}

export function deriveResultReleaseDisplay({
  resultsReleasedAt,
  judgeSignedOffAt,
  resultStatus,
  finalPlacement,
}: ResultReleaseDisplayInput): ResultReleaseDisplay {
  const isReleased = !!resultsReleasedAt;
  const placement =
    isReleased && resultStatus === 'qualified' && finalPlacement != null && finalPlacement >= 1
      ? finalPlacement
      : undefined;

  return {
    isReleased,
    placement,
    isPreliminary: !isResultFinal(resultsReleasedAt, judgeSignedOffAt),
  };
}
