import type { ClassStatusValue } from '@myk9/core';

export interface Trial {
  id: string;
  showId: string;
  showName: string;
  trialDate: string;
  trialNumber: string;
  status: ClassStatusValue;
  image?: string | undefined;
  plannedStartTime?: string | undefined;
  timeStarted?: string | undefined;
  timeEnded?: string | undefined;
  eventNumber?: string | undefined;
  type?: string | undefined;
  order?: string | undefined;
  name?: string | undefined;
  trialType?: string | undefined;
  pipelineStage?: number | undefined;
  // Heritage / registry columns (migration 192)
  /** Sanctioning body, e.g. 'AKC' | 'UKC' | 'ASCA'. Read via getTrialRegistry(); drives
   *  registry-aware license/agreement copy and the scent-work class structure. */
  registryId?: string | null;
  entryCloseDate?: string | null;
  timezone?: string | null;
  /** MYK9-1514: false turns the judge's stale-class prompt off; unset means enabled. */
  autoCompleteStaleClasses?: boolean | null;
  maxTotalEntries?: number | null;
  judge?: string | null;
  confirmationDate?: string | null;
}

export interface TrialClass {
  id: string;
  /**
   * The class's stored name, when the source carried one.
   *
   * Optional because several producers only ever knew element/level/section.
   * It exists so a surface can tell two classes apart when those three are
   * identical — the registration wizard reads it through
   * `buildClassDisambiguator` (MYK9-489). Do NOT synthesise it from
   * element+level+section: a derived name carries no information those fields
   * do not already have, and silently defeats the disambiguation.
   */
  name?: string | undefined;
  element: string;
  level: string;
  section: string;
  judgeId: string;
  judgeName?: string | undefined;
  startTime: string;
  revisedExpectedStart?: string | null | undefined;
  actualStartTime?: string | undefined;
  actualFinishTime?: string | undefined;
  status: ClassStatusValue;
  entries: number;
  completedEntries?: number;
  /** Server-stamped timestamp set when a class is reopened after secretary closeout.
   *  Drives the show-map class-level attention signal (getClassAttention). */
  reopenedAfterCloseoutAt?: string | null;
  /** `classes.results_released_at`: when the class's results were released publicly (null = withheld). */
  resultsReleasedAt?: string | null | undefined;
  /** MYK9-1030: `classes.judge_signed_off_at` / `_by` — the judge's end-of-day sign-off. */
  judgeSignedOffAt?: string | null | undefined;
  resultsVerifiedAt?: string | null | undefined;
  judgeSignedOffBy?: string | null | undefined;
  /** `classes.scores_on_paper` (MYK9-1969): true = paper, false = phone, null/absent = follows the show. */
  scoresOnPaper?: boolean | null | undefined;
  // Pipeline workflow flags (secretary review/publish flow)
  isScoringFinalized?: boolean | undefined;
  isResultsReviewed?: boolean | undefined;
  /** Secretary-controlled sort order within the trial (for Kanban reorder) */
  displayOrder?: number | undefined;
  /**
   * `classes.max_entries` / `classes.allow_waitlist`, carried so Edit class can show and keep
   * them. `allowsWaitlist === undefined` means the source did not load them (the editor then
   * hides the controls and never sends them); a loaded null `maxEntries` means no class limit,
   * a loaded null `allowsWaitlist` means the class follows the show's setting (MYK9-1019).
   */
  maxEntries?: number | null | undefined;
  allowsWaitlist?: boolean | null | undefined;
  /**
   * `classes.entry_fee`, the class's own fee (MYK9-1931), carried so Edit class can show it.
   * 0 = no fee of its own (the show's fee is charged), as `mapDatabaseToClass` maps NULL;
   * undefined = the source did not load it (the editor then shows no fee field).
   */
  entryFee?: number | undefined;
  /**
   * `classes.ring` (MYK9-3294): where the class runs, such as "Ring 2". null = not posted;
   * undefined = the source did not load it (the editor then shows no ring field).
   */
  ring?: string | null | undefined;
  /** `classes.estimated_duration`: the class's own judging time, seconds a dog (MYK9-3769). */
  estimatedDuration?: number | null | undefined;
  /** The class's run-order position (`classes.class_order`), shown on Setup → Classes. */
  runOrder?: number | undefined;
  // Optional fields for enhanced class cards
  lastResultAt?: string | undefined;
  timeLimits?: string[] | undefined;
  checkInMode?: 'self' | 'table' | undefined;
  isOfflineScoring?: boolean | undefined;
}

export interface TrialFormData extends Omit<Trial, 'id' | 'image'> {
  tempImage?: string | undefined;
}
