/**
 * MYK9-2709: the one rule for when a posted result stops being preliminary. Results show from
 * posting (`classes.results_released_at`); they are final only once the judge has also initialled
 * (`classes.judge_signed_off_at`). Every surface that displays a result marks it "preliminary"
 * until this returns true; `resultFinalityGuard.test.ts` keeps new surfaces from forgetting.
 */
export function isResultFinal(
  resultsReleasedAt: string | boolean | null | undefined,
  judgeSignedOffAt: string | boolean | null | undefined
): boolean {
  return Boolean(resultsReleasedAt && judgeSignedOffAt);
}
