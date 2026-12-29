/** What a screen asks the Assign judges panel to open with. */
export interface AssignJudgesRequest {
  /** Classes already ticked. */
  classIds?: readonly string[] | undefined;
  /** Start on the classes with no judge. */
  filter?: 'all' | 'unassigned' | undefined;
  /** Judges ticked in Edit show and not saved yet: listed, and saved to the show on Assign. */
  extraJudges?: ReadonlyArray<{ judgeId: string; judgeName: string }> | undefined;
  /** Told of a judge the panel saved to the show, so the screen underneath lists them too. */
  onJudgeAdded?: ((judge: { judgeId: string; judgeName: string }) => void) | undefined;
}
