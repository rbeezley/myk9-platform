import type { Show } from '@/types/show-types';
import type { SyncableTrial } from '@/store/trial-store-types';

export type ShowMapNodeType =
  'show' | 'all-exhibitors' | 'trial' | 'class' | 'dog' | 'entry' | 'dog-entry' | 'more';

export type ShowMapStatusKind = 'neutral' | 'active' | 'complete' | 'muted' | 'attention';

export type ShowMapCompletionScope = 'active' | 'completed';

export interface ShowMapProgress {
  completed: number;
  total: number;
  label: string;
}

export interface ShowMapDisplayStatus {
  value: string;
  label: string;
  kind: ShowMapStatusKind;
}

export const SHOW_MAP_WRAP_UP_STATUS = {
  NEEDS_JUDGE_SIGNATURE: 'needs-judge-signature',
  /** MYK9-1030: complete, and its judge still has classes to run that day. Neutral. */
  JUDGE_SIGN_OFF_AT_END_OF_DAY: 'judge-sign-off-at-end-of-day',
  SIGNED_BY_JUDGE: 'signed-by-judge',
  CLASS_READY_FOR_WRAP_UP: 'class-ready-for-wrap-up',
  SUBMITTED_TO_REGISTRY: 'submitted-to-registry',
  NEEDS_WRAP_UP: 'needs-wrap-up',
  TRIAL_READY_TO_SUBMIT: 'trial-ready-to-submit',
} as const;

export type ShowMapWrapUpStatusValue =
  (typeof SHOW_MAP_WRAP_UP_STATUS)[keyof typeof SHOW_MAP_WRAP_UP_STATUS];

export interface ShowMapTrialInput extends SyncableTrial {
  resultSubmittedAt?: string | null | undefined;
}

export interface ShowMapNode {
  id: string;
  type: ShowMapNodeType;
  label: string;
  subtitle?: string | undefined;
  count?: number | undefined;
  status?: ShowMapDisplayStatus | undefined;
  wrapUpStatus?: ShowMapDisplayStatus | undefined;
  /** MYK9-3738: class nodes only; see `isResultsCloseoutDone`. */
  resultsCloseoutDone?: boolean | undefined;
  checkInStatus?: ShowMapDisplayStatus | undefined;
  progress?: ShowMapProgress | undefined;
  attentionCount?: number | undefined;
  href?: string | undefined;
  scoreHref?: string | undefined;
  trialDate?: string | undefined;
  timezone?: string | null | undefined;
  ringLabel?: string | undefined;
  judgeName?: string | undefined;
  startTime?: string | undefined;
  entryDisplay?: ShowMapEntryDisplay | undefined;
  dogEntryDisplay?: ShowMapDogEntryDisplay | undefined;
  parentId?: string | undefined;
  /** Class-only: the confirmed judge's `people.id`, and the judge's day (MYK9-1030). */
  judgeId?: string | undefined;
  judgeDayKey?: string | undefined;
  /** Trial and class nodes: the show's resolved registry id, for registry-specific wording. */
  registryId?: string | undefined;
  childrenCount: number;
  isSynthetic?: boolean | undefined;
  /** Class-only: non-null when a late expected entry reopened this class
   * after closeout. Drives class-level attention (see showMapActions.ts). */
  reopenedAfterCloseoutAt?: string | null | undefined;
}

export interface ShowMapEntryDisplay {
  /** Raw `entries.entry_status`, so an action can gate on acceptance. */
  entryStatus?: string | undefined;
  armband?: string | undefined;
  dogName: string;
  dogId?: string | undefined;
  breed?: string | undefined;
  handler?: string | undefined;
  handlerId?: string | undefined;
  dogHref?: string | undefined;
  handlerHref?: string | undefined;
  /** Raw `entries.result_status` (qualified, nq, ...), for the Show Desk entries table. */
  resultStatus?: string | undefined;
  /** Raw `check_in_status`, `is_scored`, `run_order` and `deleted_at`: the fields the shared
   * entry-accounting and run-queue rules read, for the Show Desk entries table. */
  checkInStatus?: string | undefined;
  isScored?: boolean | undefined;
  /** The `is_in_ring` flag (either spelling): the run queue treats it as in the ring even when
   * check-in is not `in-ring`. */
  isInRing?: boolean | undefined;
  runOrder?: number | undefined;
  deletedAt?: string | undefined;
  /** The server's held verdict (MYK9-1162): the dog awaits a registration number and does not run. */
  awaitingRegistrationNumber?: boolean | undefined;
  /** The stored run facts (`search_time_seconds`, `element_time_seconds`, `total_faults`,
   * `final_placement`), read from the same replicated entry the class run sheet reads. */
  searchTimeSeconds?: number | undefined;
  elementTimeSeconds?: number | undefined;
  totalFaults?: number | undefined;
  finalPlacement?: number | undefined;
  /** `placement_tie`: `'unresolved'` while a ribbon tie has no recorded coin flip (MYK9-2803). */
  placementTie?: string | undefined;
}

export interface ShowMapDogEntryDisplay {
  entryId: string;
  classId?: string | undefined;
  classLabel: string;
  trialId?: string | undefined;
  trialLabel?: string | undefined;
  trialDate?: string | undefined;
  ringLabel?: string | undefined;
  judgeName?: string | undefined;
  startTime?: string | undefined;
}

export interface ShowMapTree {
  root: ShowMapNode;
  nodesById: Record<string, ShowMapNode>;
  childIdsByParentId: Record<string, string[]>;
}

export interface ShowMapClassInput {
  id: string;
  /** The trial's registry id, for registry-specific wording where there is no tree (Change class note). */
  registryId?: string | undefined;
  trialId: string;
  name: string;
  element?: string | undefined;
  level?: string | undefined;
  section?: string | undefined;
  judgeName?: string | undefined;
  /** The confirmed judge's `people.id`; with the trial date it keys the judge's day (MYK9-1030). */
  judgeId?: string | undefined;
  /** MYK9-1030: when the judge's end-of-day sign-off was recorded for this class. */
  judgeSignedOffAt?: string | null | undefined;
  /** `classes.results_released_at`: when the class was posted (MYK9-2763). */
  resultsReleasedAt?: string | null | undefined;
  /** `classes.results_verified_at`: the check against the paper; the server clears it on a change. */
  resultsVerifiedAt?: string | null | undefined;
  /** `classes.scores_on_paper` (MYK9-1969): true = paper, false = phone, null = follows the show. */
  scoresOnPaper?: boolean | null | undefined;
  time?: string | undefined;
  revisedExpectedStart?: string | null | undefined;
  actualStartTime?: string | undefined;
  actualFinishTime?: string | undefined;
  displayOrder?: number | undefined;
  status?: string | undefined;
  /** `null` = the entries read did not succeed, so the count is unknown.
   *  `showMapStatus` already gates on `typeof === 'number'`, so an unknown
   *  count yields no progress line rather than a fabricated "0 of 0". */
  entryCount?: number | null | undefined;
  scoredCount?: number | null | undefined;
  /** Rows on the run list, pending included; Run order hides below 2. */
  runListCount?: number | null | undefined;
  /** Entries that count against the judge's daily limit, pending included (MYK9-3662). */
  seatCount?: number | null | undefined;
  ring?: string | number | null | undefined;
  ringName?: string | undefined;
  trialDate?: string | undefined;
  trialNumber?: string | undefined;
  trialName?: string | undefined;
  /** Non-null when a late expected entry reopened this class after closeout;
   * surfaced as class-level attention (see showMapActions.ts). */
  reopenedAfterCloseoutAt?: string | null | undefined;
}

export type ShowMapEntryInput = Record<string, unknown>;

export interface BuildShowMapTreeInput {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  entries: ShowMapEntryInput[];
  entryPreviewLimit?: number;
}
