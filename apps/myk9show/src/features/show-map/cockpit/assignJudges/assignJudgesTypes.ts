/** What a screen asks the Assign judges panel to open with. */
export interface AssignJudgesRequest {
  /** Classes already ticked. */
  classIds?: readonly string[] | undefined;
  /** Start on the classes with no judge. */
  filter?: 'all' | 'unassigned' | undefined;
  /** Judges ticked in Edit show and not saved yet, so they are listed too. */
  extraJudges?: ReadonlyArray<{ judgeId: string; judgeName: string }> | undefined;
}
