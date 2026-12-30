export interface ClassData {
  id: string;
  trialId: string;
  trial: string;
  trialDate: string;
  trialNumber: string;
  classOrder: string;
  /** `classes.revised_expected_start` (timestamptz) when the class was re-timed. */
  revisedExpectedStart?: string | null | undefined;
  /** `classes.ring` (MYK9-3294): where the class runs ("Ring 2", "Gym"); null until posted. */
  ring?: string | null | undefined;
  /** `classes.estimated_duration`: the class's own judging time, seconds a dog (MYK9-3769). */
  estimatedDuration?: number | null | undefined;
  /** `classes.scores_on_paper` (MYK9-1969): true = judged on paper, null = follows the show. */
  scoresOnPaper?: boolean | null | undefined;
  /** `classes.time_limit_seconds` and the area 2/3 limits; unset until the judge sets them. */
  timeLimitSeconds?: number | null | undefined;
  timeLimitArea2Seconds?: number | null | undefined;
  timeLimitArea3Seconds?: number | null | undefined;
  /** `classes.num_areas`; null when the class has not said. */
  numAreas?: number | null | undefined;
  status: 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled' | 'Upcoming';
  is_scoring_finalized?: boolean | null | undefined;
  scored_count?: number | null | undefined;
  reopened_after_closeout_at?: string | null | undefined;
  judge: string;
  judgeId?: string | undefined;
  // More flexible class properties to support different organizations
  className?: string | undefined; // Generated class name
  classNumber?: string | undefined; // Class number for the trial
  element?: string | undefined; // Interior, Exterior, Container, etc.
  level?: string | undefined; // Novice, Advanced, Excellent, Masters, etc.
  section?: string | undefined; // A, B, C, etc.
  // Fee structure
  preEntryFee?: number | undefined;
  dayOfShowFee?: number | undefined;
  entryFee?: number | undefined; // Keep for backward compatibility
  /** The class's own entry limit (`classes.max_entries`); null/absent means no class limit. */
  maxEntries?: number | null | undefined;
  /**
   * `classes.allow_waitlist`, this class's own wait-list exception: null follows the show's
   * "Allow wait lists" (MYK9-1019), true/false overrides it. Online reads take the server's effective `allow_waitlist`.
   */
  allowsWaitlist?: boolean | null | undefined;
  // Time management
  estimatedJudgingTime?: string | undefined;
  timeLimit1?: string | undefined;
  timeLimit2?: string | undefined;
  timeLimit3?: string | undefined;
  // Officials
  gateSteward?: string | undefined;
  tableSteward?: string | undefined;
  timerSteward?: string | undefined;
  ringSteward1?: string | undefined;
  ringSteward2?: string | undefined;
  ringSteward3?: string | undefined;
  // Requirements (Scent work specific)
  hidesUsed?: string | undefined;
  distractionsUsed?: string | undefined;
  itemsUsed?: string | undefined;
  requiresJumpHeight?: boolean | undefined;
  startTime?: string | undefined;
  endTime?: string | undefined;
  photoUrl?: string | undefined;
  // Custom fields for different show types
  customFields?: Record<string, string> | undefined;
  // Template reference
  templateId?: string | undefined;
  // Secretary-controlled display order within a trial (maps to classes.display_order)
  displayOrder?: number | undefined;
  // Results release timestamp (for manual_release visibility timing)
  results_released_at?: string | null | undefined;
  // When the judge initialled the class; a posted result reads preliminary until then (MYK9-2709)
  judge_signed_off_at?: string | null | undefined;
}

export interface CompetitionResult {
  id: string;
  armband: string;
  handler: string;
  dog: string;
  status:
    | 'Qualified'
    | 'Not Qualified'
    | 'Absent'
    | 'Excused'
    | 'Disqualified'
    | 'Withdrawn'
    | 'Eliminated';
  qualificationReason?: string | undefined; // Reason for NQ, Excused, or Withdrawn
  score: string;
  time: string;
  placement: string;
  classId: string;
  // Reference to original registration
  registrationEntryId?: string | undefined;
}

// Keep old name for backward compatibility during transition
export type EntryData = CompetitionResult;

/** Build display name from element/level/section fields */
export function getClassName(cls: {
  element?: string | undefined;
  level?: string | undefined;
  section?: string | undefined;
  className?: string | undefined;
}): string {
  const parts = [cls.element, cls.level, cls.section].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : cls.className || 'Unnamed Class';
}
