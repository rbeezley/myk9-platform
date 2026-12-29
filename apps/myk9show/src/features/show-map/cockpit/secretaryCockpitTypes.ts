import type { HeldClassEntry, SecretaryCockpitClassEntry } from './cockpitClassEntries';
import type { ScheduleCardStatus } from './scheduleCardStatus';

export type EvidenceKind = 'recorded' | 'computed' | 'staff-confirmed' | 'unknown';

export interface EvidenceValue<T> {
  evidence: EvidenceKind;
  value: T | null;
}

/** One status the schedule can be narrowed to; ticking several shows a class matching any (MYK9-1727). */
export type CockpitLifecycle = 'not-started' | 'in-progress' | 'complete' | 'cancelled';
export type CockpitStatus = CockpitLifecycle | 'needs-attention' | 'needs-closeout';
export type CockpitCloseoutState = 'none' | 'needs-closeout' | 'closed';
export type CockpitAttentionKind =
  'blocker' | 'active-work' | 'preparation' | 'closeout' | 'administrative';
export type PaperworkState = 'current' | 'stale' | 'unconfirmed' | 'unknown';

export type CockpitDestination =
  { kind: 'href'; href: string } | { kind: 'command'; commandId: string };

export interface SecretaryCockpitAttention {
  id: string;
  dedupeKey?: string;
  classId?: string;
  kind: CockpitAttentionKind;
  label: string;
  reason: string;
  destination: CockpitDestination | null;
  /** Page the destination opens, added to the pill's accessible name (MYK9-1618). */
  destinationName?: string;
  /** A judge-initials item: the judge's day it belongs to, so a day's classes read as one row. */
  judgeDayKey?: string;
  /** A row that stands for several classes (a judge's day): every class it counts. */
  classIds?: readonly string[];
}

export interface SecretaryCockpitAction {
  id: string;
  label: string;
  destination: CockpitDestination;
  group: 'paperwork';
}

export interface SecretaryCockpitPaperwork {
  reportId: string;
  label: string;
  state: PaperworkState;
  printHref?: string;
  /**
   * Armband labels only: the dog-day labels with no current print, by subject key (MYK9-2075).
   * Absent when the print history cannot be read.
   */
  labelsToPrint?: { notPrinted: readonly string[]; changed: readonly string[] };
  /** The current print record, so a row can offer to mark it not printed. */
  recordId?: string;
  printedAt?: string;
  printedBy?: string;
  coveredByScope?: 'show' | 'trial' | 'class';
  confirmation?: {
    scope: ReportScope;
    coverage: Record<string, unknown>;
    fingerprint: string;
  };
  history?: readonly {
    id: string;
    printedAt: string;
    printedBy: string;
    voidedAt?: string | undefined;
  }[];
}

export interface SecretaryCockpitTrial {
  id: string;
  date: string;
  number: string;
  name?: string;
  order: number;
  /** The trials.planned_start_time column; with `displayOrder` it settles the day's trial order. */
  plannedStartTime?: string | null;
  /** The trials.display_order column as stored (no fallback), for the shared trial order. */
  displayOrder?: string | null;
  /** The trials.trial_number column as stored (no fallback), for the shared trial order. */
  storedNumber?: string | null;
}

/**
 * One entry inside a focused class, with the operational actions that have no other
 * home in the app.
 *
 * F29b: `ShowMapRowActionsMenu` is the only renderer of the entry action set, and it
 * mounts only inside `ShowMapTab` -- the public show page, read-only by intent (#291).
 * The cockpit's own action surface never read the entry action set, so `ShowDeskPanel`'s
 * move-up dialog could never open. These
 * rows are what emit the commandId `runCommand` already knows how to resolve.
 *
 * Deliberately narrow: check-in and edit-score are in the entries table (Check-in cell, row menu); scratch and
 * message-handler already have working homes (Entry Management -> Exceptions, the Messages panel),
 * and re-homing them here would duplicate live surfaces. See
 * docs/plan-f29b-operational-actions-home.md.
 */
/**
 * Run-order auto-sort controls, threaded from `useShowMapWorkbenchState`'s
 * `runOrderAutoSort` (F29b phase 2a). Structural rather than an import of the hook's
 * return type so the cockpit layer does not depend on the workbench hook.
 */
export interface SecretaryCockpitRunOrderControls {
  onAutoSort: (input: { classId: string; kind: ShowMapAutoSortKind; classLabel: string }) => void;
  isAutoSorting: boolean;
  /** Hand placement (MYK9-972): put one dog in a chosen slot of the run list. */
  onPlaceEntry: (input: ShowMapHandPlaceInput) => void;
  /** The last run-order change (preset or hand), while its Undo is on offer. */
  lastChange: { classId: string; summary: string } | null;
  onUndo: () => void;
}

export interface SecretaryCockpitEntryAction {
  id: string;
  /** `${action.id}:${action.nodeId}` -- the shape ShowDeskPanel's runCommand resolves. */
  commandId: string;
  label: string;
  why: string;
  /** One plain line shown under the label while the item is enabled (Change class on a started class). */
  note?: string | undefined;
}

export interface SecretaryCockpitEntryRow {
  nodeId: string;
  label: string;
  subtitle?: string | undefined;
  actions: readonly SecretaryCockpitEntryAction[];
}

export interface SecretaryCockpitClass {
  id: string;
  /** The class's trial registry (class nodes carry it), for registry-specific wording. */
  registryId?: string | null;
  /** Entries of this class carrying stranded operational actions (F29b). */
  entryRows: readonly SecretaryCockpitEntryRow[];
  /** Every entry in run order with its run status; absent in a snapshot built without the tree. */
  entries?: readonly SecretaryCockpitClassEntry[] | undefined;
  /** Entries the tree left out (its preview cap); the entries table says so rather than truncate. */
  entriesHidden?: number | undefined;
  /** Entries held for a registration number: counted in the class's entries, off the run list. */
  entriesHeld?: number | undefined;
  /** Those entries, so the class panel can name them (MYK9-3732). */
  heldEntries?: readonly HeldClassEntry[] | undefined;
  /** Entry rows off the run list (moved out, not accepted): in the tree, never counted. */
  entriesFiltered?: number | undefined;
  trialId: string;
  name: string;
  /** Registry element/level/section (MYK9-825) — the label is composed from these, not `name` alone. */
  element?: string | null;
  level?: string | null;
  section?: string | null;
  classOrder: number;
  scheduledStart?: string | null;
  revisedExpectedStart?: string | null;
  lifecycle?: CockpitLifecycle | null;
  /** The class row's raw status, which Select classes' bulk Change status reads (MYK9-1324). */
  status?: string | null;
  actualStart?: string | null;
  actualFinish?: string | null;
  entryCount?: number | null;
  scoredCount?: number | null;
  runListCount?: number | null;
  /** Entries that count against the judge's daily limit, pending included (MYK9-3662). */
  seatCount?: number | null;
  closeout?: CockpitCloseoutState | null;
  /** The tree's wrap-up value; `closeout` folds signed and unsigned together, the checklist cannot. */
  wrapUpStatus?: string | null;
  /** `classes.results_released_at`; with the initials it decides Preliminary vs final wording (MYK9-2763). */
  resultsReleasedAt?: string | null;
  /** `classes.judge_signed_off_at`: null until the judge's initials are recorded, and after Undo. */
  judgeSignedOffAt?: string | null;
  judgeName?: string | null;
  /** The assigned judge's person id, for the class panel's judge picker (MYK9-1323). */
  judgeId?: string | null;
  /** `classes.scores_on_paper`: true = paper, false = phone, null = follows the show (MYK9-1971). */
  scoresOnPaper?: boolean | null;
  attention: readonly SecretaryCockpitAttention[];
  actions: readonly SecretaryCockpitAction[];
  paperwork: readonly SecretaryCockpitPaperwork[];
}

export interface SecretaryCockpitSnapshot {
  showId: string;
  timeZone: string;
  /** The show's sanctioning registry (MYK9-825) — drives level-progression order on the schedule. */
  registryId: RegistryId;
  now: Date;
  /**
   * Any sheet on the show was printed from the app or recorded as printed (MYK9-1620), or the
   * print records could not be read. False hides "Not confirmed printed" and "Prepare" chips.
   */
  printTrackingInUse: boolean;
  /** `printTrackingInUse` or a judge sign-off is recorded. False gives a complete class no checklist next step on its schedule card. */
  checklistInUse: boolean;
  trials: readonly SecretaryCockpitTrial[];
  classes: readonly SecretaryCockpitClass[];
  administrativeAttention?: readonly SecretaryCockpitAttention[];
}

/**
 * The schedule's ticked filters (MYK9-1785). Empty or absent means every class; several ticks in
 * one group show a class matching ANY of them, and groups combine with AND.
 */
export interface CockpitClassFilters {
  statuses?: readonly CockpitStatus[] | undefined;
  /** Judge ids (the name when a judge has no id), or the "Unassigned" sentinel. */
  judges?: readonly string[] | undefined;
  elements?: readonly string[] | undefined;
  levels?: readonly string[] | undefined;
  /**
   * MYK9-2693: an explicit set of classes (`class=`), from a Finish line that counted them. Not a
   * menu filter: it is set by the link and cleared by "Show all classes".
   */
  classIds?: readonly string[] | undefined;
}

export interface SecretaryCockpitState extends CockpitClassFilters {
  /** The ticked show days; empty or absent means every day (MYK9-1719). */
  selectedDays?: readonly string[] | undefined;
  focusedClassId?: string | undefined;
  /** The URL's anchor; when it names a trial, that trial opens whatever the day (MYK9-1320). */
  anchor?: string | undefined;
}

export interface CockpitFilterFacts {
  lifecycle: CockpitLifecycle | null;
  closeout: CockpitCloseoutState;
  judge: { value: string; label: string };
  element: string | null;
  level: string | null;
  classId?: string | undefined;
}

export interface ScheduledClassModel {
  id: string;
  trialId: string;
  name: string;
  timeLabel: string;
  scheduledStart: string | null;
  expectedStart: string | null;
  /** The recorded start, once the class has started; null before, or when none was recorded. */
  startedLabel: string | null;
  /** The recorded finish, once the class has started; null before, or when none was recorded. */
  finishedLabel: string | null;
  lifecycle: EvidenceValue<CockpitLifecycle>;
  progress: EvidenceValue<{ completed: number; total: number }>;
  judgeName: string | null;
  /** What the Filter menu matches on (MYK9-1785), so its counts read the rows, not the names. */
  filterFacts: CockpitFilterFacts;
  attentionCount: number;
  /** What needs attention, most urgent first; set on the schedule rows. */
  attentionLabels?: readonly string[];
  closeout: CockpitCloseoutState;
  /** What the schedule card says under the name: count, ring, next step (MYK9-2143). */
  cardStatus: ScheduleCardStatus;
}

export interface NextTrialNote {
  text: string;
  linkLabel: string;
  href: string;
  /** The new day's armband labels, when some still need printing: they print from a class. */
  labels?: { linkLabel: string; href: string } | undefined;
}

export interface TrialScheduleGroupModel {
  trialId: string;
  number: string;
  date: string;
  label: string;
  classes: readonly ScheduledClassModel[];
  nowMarkerIndex: number | null;
  /** Whether the group starts expanded. */
  defaultOpen: boolean;
  /** The trial before this one finished and this trial's paperwork is not current (MYK9-2075). */
  nextTrialNote: NextTrialNote | null;
  summary: {
    classCount: number;
    inProgressCount: number;
    completeCount: number;
    attentionCount: number;
  };
}

// The focused class is never filtered, so it carries no filter facts.
export interface FocusedClassModel extends Omit<ScheduledClassModel, 'filterFacts'> {
  /** From the snapshot (MYK9-1620): false hides "Not confirmed printed" on paperwork rows. */
  printTrackingInUse: boolean;
  entryRows: readonly SecretaryCockpitEntryRow[];
  /** Every entry in run order with its run status (the entries table). */
  entries: readonly SecretaryCockpitClassEntry[];
  entriesHidden: number;
  entriesHeld: number;
  heldEntries?: readonly HeldClassEntry[] | undefined;
  entriesFiltered: number;
  actualStart: EvidenceValue<string>;
  actualFinish: EvidenceValue<string>;
  paperwork: readonly (SecretaryCockpitPaperwork & { evidence: EvidenceKind })[];
}

export interface SecretaryCockpitModel {
  day: {
    /**
     * The one ticked day; otherwise (several ticked, or every day) the default day whose trials
     * start open, or the earliest ticked day when the default is out of scope.
     */
    selected: string | null;
    /** The ticked days that exist on this show, sorted. Empty means every day. */
    days: readonly string[];
    /** No day is ticked, or the ticks cover every show day. */
    allDays: boolean;
    available: readonly string[];
    isToday: boolean;
  };
  attention: {
    items: readonly SecretaryCockpitAttention[];
    all: readonly SecretaryCockpitAttention[];
    overflowCount: number;
  };
  /** Every Class scheduled today, unfiltered by `state.statuses` (MYK9-812). */
  daySchedule: readonly ScheduledClassModel[];
  trialGroups: readonly TrialScheduleGroupModel[];
  focusedClass: FocusedClassModel | null;
  /** The URL names a class this schedule cannot show: nothing is focused, and the page says so (MYK9-1996). */
  focusUnavailable: { id: string; name: string | null } | null;
}
import type { ReportScope } from '@/lib/reports/types';
import type { RegistryId } from '@/features/registries';
import type { ShowMapAutoSortKind } from '../showMapRunOrderAutoSort';
import type { ShowMapHandPlaceInput } from '../useShowMapRunOrderAutoSort';
