/**
 * Run order: which dogs are running in a class, and in what order (MYK9-2630, Rule 1 of
 * `docs/plan-one-rule-one-place.md`).
 *
 * The ONE place the status sets, the held test, the not-running precedence and the run-order
 * comparator live. Ringside's run queue, the app's entry accounting, Show Desk's class panel, the
 * printed sheets and packet, the reports and the TV board all import this file, so they cannot
 * disagree about a dog. `apps/myk9show/src/test/ci/runOrderStatusLists.test.ts` fails when a
 * status list is spelled again in one of those surfaces.
 *
 * Deno-safe on purpose: no imports, no DOM, no app code (the `registrySelectors.ts` pattern). The
 * three SQL readers (`emergency_packet_input`, `entry_queue_places_for_classes`,
 * `tv_board_entries`) cannot import TypeScript; MYK9-2631 pins them to this file with a test.
 */

// ---------------------------------------------------------------------------
// Status sets
// ---------------------------------------------------------------------------

/**
 * Statuses that mean "still to run": an ALLOWLIST (MYK9-992, MYK9-996). A denylist grew one
 * review finding at a time, so membership is decided here and anything unlisted, including a
 * status added tomorrow, is OUT of the queue until someone chooses to add it.
 *
 * The run queue's `status` is fed from two axes: the check-in axis (`CHECKIN_STATUSES` in
 * @myk9/core) and the registration lifecycle (`ENTRY_LIFECYCLE_STATUS_VALUES`). `in-ring` and
 * `competing` stay listed because the in-ring dog is a queue row that the queue drops separately.
 */
export const WAITING_STATUSES: ReadonlySet<string> = new Set([
  // check-in axis
  'no-status',
  'checked-in',
  'at-gate',
  'come-to-gate',
  'conflict',
  'in-ring',
  // lifecycle axis (pre-show rows stay; the host's run-list predicate decides whether they are on
  // the class at all)
  'draft',
  'submitted',
  'paid',
  'confirmed',
  'scheduled',
  'pending-payment',
  'promotion-expired',
  'move-up-requested',
  'competing',
]);

/** Statuses that read "Pulled": the secretary or exhibitor took the dog out (MYK9-1940). */
export const PULLED_STATUSES: ReadonlySet<string> = new Set(['pulled', 'scratched']);

/** Lifecycle states that mean this entry will not run. */
export const NON_RUNNING_ENTRY_STATUSES: ReadonlySet<string> = new Set([
  'withdrawn',
  'scratched',
  'absent',
]);

/**
 * Lifecycle states where the entry is not a dog of THIS class at all: a move-up leaves the source
 * row behind as `moved`, and a declined entry is `not_accepted` (MYK9-330, MYK9-2705).
 */
export const SETTLED_ELSEWHERE_ENTRY_STATUSES: ReadonlySet<string> = new Set([
  'moved',
  'not_accepted',
]);

/** Every lifecycle state the expected set leaves out (MYK9-582). */
export const EXCLUDED_ENTRY_STATUSES: ReadonlySet<string> = new Set([
  ...NON_RUNNING_ENTRY_STATUSES,
  ...SETTLED_ELSEWHERE_ENTRY_STATUSES,
]);

/**
 * Holding or waiting for a wait-list spot, not yet in the class (MYK9-3733, MYK9-3748): an offer
 * not paid for, open or expired, or a wait-listed entry nobody has accepted. The judge's list
 * leaves it out and the class does not wait for it. Accepting it moves it to `confirmed`. The
 * server's class rollup spells the same words.
 */
export const NOT_YET_IN_CLASS_STATUSES: ReadonlySet<string> = new Set([
  'pending-payment',
  'promotion-expired',
  'waitlisted',
]);

/**
 * Result states that settle an entry without a score. Deliberately narrow: anything scored
 * carries `is_scored`, and `result_status` defaults to `'pending'`. A recorded `withdrawn` result
 * settles the dog like `absent` does (owner decision, MYK9-2770): out of the running line and the
 * outstanding count, with no separate entry-status change.
 */
export const ACCOUNTED_RESULT_STATUSES: ReadonlySet<string> = new Set([
  'absent',
  'excused',
  'disqualified',
  'withdrawn',
]);

/** Lifecycle spellings of "withdrawn" (`cancelled` is a legacy alias the sheets have read). */
export const WITHDRAWN_ENTRY_STATUSES: ReadonlySet<string> = new Set(['withdrawn', 'cancelled']);

/** Lifecycle spellings of a declined entry: never listed on a class. */
export const NOT_ACCEPTED_ENTRY_STATUSES: ReadonlySet<string> = new Set([
  'not_accepted',
  'rejected',
]);

/**
 * Lifecycle states that are not yet accepted (Pending, MYK9-2376). `paid` and `promotion-expired`
 * stay pending by owner decision. The app's `isPendingEntryStatus` classifies the same values;
 * `apps/myk9show/src/lib/reports/sheetEntryRule.test.ts` fails when they drift.
 */
export const PENDING_ENTRY_STATUSES: ReadonlySet<string> = new Set([
  'submitted',
  'pending',
  'draft',
  'no-status',
  'pending-payment',
  'paid',
  'promotion-expired',
  // The secretary's Waitlist decision (MYK9-2846): listed, not in line until accepted.
  'waitlisted',
]);

function norm(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

// ---------------------------------------------------------------------------
// Held
// ---------------------------------------------------------------------------

/** The server's held verdict, as an entry row carries it (either casing). */
export interface HeldFlagFields {
  awaitingRegistrationNumber?: boolean | null | undefined;
  awaiting_registration_number?: boolean | null | undefined;
}

/**
 * The server says this entry awaits a registration number (MYK9-1162). The server decides, never
 * the device; a row with no flag is not held, so a class is never emptied on a guess. Whether the
 * entry is on the run list at all is the caller's question (`isHeldEntry` app-side).
 */
export function hasHeldFlag(entry: HeldFlagFields): boolean {
  return (entry.awaitingRegistrationNumber ?? entry.awaiting_registration_number) === true;
}

// ---------------------------------------------------------------------------
// Finished
// ---------------------------------------------------------------------------

/** The server's finished verdict, as an entry row carries it (either casing). */
export interface FinishedFlagFields {
  isFinished?: boolean | null | undefined;
  is_finished?: boolean | null | undefined;
}

/**
 * The server says this dog is done in its class (`is_finished`, MYK9-2786): scored, or a recorded
 * result in ACCOUNTED_RESULT_STATUSES (the view spells the same set; keep them in step). It never says which outcome, so the views
 * leave it unmasked and an exhibitor's row carries it while `result_status` is still withheld. A
 * row with no flag is not known to be finished (today's behaviour).
 */
export function hasFinishedFlag(entry: FinishedFlagFields): boolean {
  return (entry.isFinished ?? entry.is_finished) === true;
}

/** A row's result fields, either casing, as the withheld test reads them. */
export interface ResultStatusFields {
  resultStatus?: string | null | undefined;
  result_status?: string | null | undefined;
}

/**
 * THE finished test (MYK9-2786): is this dog done in its class? Scored, or a visible result in
 * ACCOUNTED_RESULT_STATUSES, or (only for a row that carries no result, i.e. one whose result is
 * withheld) the server's finished flag. A row with its result decides from it, so a flag synced
 * before an offline score reset (result back to 'pending') never keeps the dog out of line, and
 * a released absent / excused / disqualified result keeps it out. `toRunOrderRow` and every
 * exhibitor surface ask this one function.
 */
export function isFinishedEntry(
  entry: FinishedFlagFields &
    ResultStatusFields & {
      isScored?: boolean | null | undefined;
      is_scored?: boolean | null | undefined;
    }
): boolean {
  const result = norm(entry.resultStatus ?? entry.result_status);
  if ((entry.isScored ?? entry.is_scored) === true) return true;
  if (ACCOUNTED_RESULT_STATUSES.has(result)) return true;
  return result === '' && hasFinishedFlag(entry);
}

// ---------------------------------------------------------------------------
// Not-running precedence (owner decision R1-a, MYK9-2629, 2026-12-01)
// ---------------------------------------------------------------------------

/** Why a listed dog will not run, in precedence order. */
export type NotRunningState = 'withdrawn' | 'absent' | 'pulled' | 'pending';

export interface NotRunningInput {
  entryStatus?: string | null | undefined;
  checkInStatus?: string | null | undefined;
  /** The recorded result (`result_status`); leave it out for a lifecycle-only answer. */
  resultStatus?: string | null | undefined;
}

/**
 * The one precedence for a dog with more than one reason not to run: withdrawn, then absent, then
 * pulled, then Pending (the printed sheets' order, R1-a). A recorded result of withdrawn or absent
 * counts as the lifecycle word, and a lifecycle withdrawn or absent beats a check-in pull. Null
 * means none of these: the dog runs, or is off the class entirely (moved, declined), which the
 * caller decides.
 */
export function notRunningStateOf(input: NotRunningInput): NotRunningState | null {
  const status = norm(input.entryStatus);
  const checkIn = norm(input.checkInStatus);
  const result = norm(input.resultStatus);
  if (WITHDRAWN_ENTRY_STATUSES.has(status) || result === 'withdrawn') return 'withdrawn';
  if (status === 'absent' || result === 'absent') return 'absent';
  if (status === 'scratched' || checkIn === 'pulled') return 'pulled';
  if (PENDING_ENTRY_STATUSES.has(status)) return 'pending';
  return null;
}

// ---------------------------------------------------------------------------
// Comparator
// ---------------------------------------------------------------------------

/** What an entry must expose to be put in run order. */
export interface RunOrderSortable {
  id: string;
  runOrder?: number | null | undefined;
  /** As issued: text (`12`, `12A`), or a number from an older read path. */
  armband?: string | number | null | undefined;
}

/**
 * Leading digits of an armband, for ordering only; null when there is none. `12A` sorts as 12,
 * beside `12`. A number 0 was the old "unassigned" sentinel and reads as none (MYK9-243). Bounded
 * to 9 digits so a long run of digits cannot overflow and collapse distinct armbands.
 */
export function armbandOrderKey(armband: string | number | null | undefined): number | null {
  if (armband == null) return null;
  if (typeof armband === 'number') {
    return Number.isFinite(armband) && armband !== 0 ? armband : null;
  }
  const match = /^\s*(\d{1,9})/.exec(armband);
  return match ? Number(match[1]) : null;
}

function compareKeys(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

/**
 * THE run-order comparator. The key is the run order; a missing (or 0) run order uses the armband
 * in its place. Equal keys break by armband, then by the armband's full label (`12` before
 * `12A`), then by id, so two dogs sharing a run order (nothing makes it unique) sort the same on
 * every device (MYK9-995). A dog with neither run order nor armband sorts LAST, never at the head
 * of the line (MYK9-243).
 */
export function compareRunOrder(a: RunOrderSortable, b: RunOrderSortable): number {
  const armbandA = armbandOrderKey(a.armband);
  const armbandB = armbandOrderKey(b.armband);
  const byKey = compareKeys(a.runOrder || armbandA, b.runOrder || armbandB);
  if (byKey !== 0) return byKey;
  const byArmband = compareKeys(armbandA, armbandB);
  if (byArmband !== 0) return byArmband;
  const byLabel = String(a.armband ?? '').localeCompare(String(b.armband ?? ''));
  if (byLabel !== 0) return byLabel;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// ---------------------------------------------------------------------------
// The one queue row (MYK9-2630, restructure after Codex round 2)
// ---------------------------------------------------------------------------

/** An entry's facts, as any surface reads them. Each adapter maps its own field names to these. */
export interface RunOrderFacts {
  id: string;
  runOrder?: number | null | undefined;
  /** The armband as issued (`12`, `12A`), or a number from an older read path. */
  armband?: string | number | null | undefined;
  entryStatus?: string | null | undefined;
  checkInStatus?: string | null | undefined;
  resultStatus?: string | null | undefined;
  isScored?: boolean | null | undefined;
  /** The boolean in-ring flag, where the row carries one. */
  isInRing?: boolean | null | undefined;
  deleted?: boolean | null | undefined;
  /** The server's held verdict (`awaiting_registration_number`, MYK9-1162). */
  held?: boolean | null | undefined;
  /**
   * The server's finished verdict (`is_finished`, MYK9-2786): scored, or a result in
   * ACCOUNTED_RESULT_STATUSES. Read only when the row carries no result (it was withheld); a row
   * with its result decides from that, so visibility never flips a dog and a local score reset
   * wins over a flag synced before it.
   */
  finished?: boolean | null | undefined;
}

/**
 * One entry as every run queue reads it. Structurally a Ringside `RunQueueEntry`, so the shared
 * queue helpers take it as it is.
 */
export interface RunOrderRow {
  id: string;
  exhibitorOrder: number | null;
  /** Leading digits of the armband (ordering only); null when there is none. */
  armband: number | null;
  /** The armband as issued, which the comparator orders by. */
  armbandLabel: string | null;
  isScored: boolean;
  /**
   * The queue status: the check-in (or lifecycle) status while the dog is in line, otherwise the
   * reason it is not (`withdrawn`, `absent`, `pulled`, `moved`, `not_accepted`, `completed`,
   * `held`, `deleted`), none of which the queue's waiting allowlist admits.
   */
  status: string | undefined;
  /** Not yet approved: listed, holding no place in line (MYK9-2391). */
  awaitingApproval: boolean;
  /** In the running line: waiting or in the ring, Pending left out. */
  inLine: boolean;
  /** In the ring: in line, and flagged or checked in as in the ring. */
  inRing: boolean;
  /** The word for a dog that will not run, as the queue and Show Desk read it; null when it runs. */
  notRunning: NotRunningState | null;
  held: boolean;
}

/**
 * THE builder of a run-queue row (MYK9-2630). Every surface that puts dogs in line (Show Desk,
 * Ringside's replicated queue, the exhibitor's entry store, queue notifications) maps its fields
 * to `RunOrderFacts` and calls this, so membership, the held test, the armband label and the
 * not-running word are decided once.
 *
 * A recorded `withdrawn` RESULT reads as the sheets print it: the dog is Withdrawn, out of line and
 * out of the outstanding count (owner decision, MYK9-2770).
 */
export function toRunOrderRow(facts: RunOrderFacts): RunOrderRow {
  const lifecycle = norm(facts.entryStatus);
  const checkIn = norm(facts.checkInStatus);
  const result = norm(facts.resultStatus);
  const isScored = facts.isScored === true;
  const held = facts.held === true;
  const notRunning = notRunningStateOf({
    entryStatus: lifecycle,
    checkInStatus: checkIn,
    resultStatus: result,
  });
  const awaitingApproval = lifecycle !== '' && PENDING_ENTRY_STATUSES.has(lifecycle);
  // The finished flag is the server's spelling of this same test (scored, or a result in
  // ACCOUNTED_RESULT_STATUSES). It speaks only for a row that carries no result: a row with its
  // result (staff, or a score reset offline to 'pending') decides from that, so a flag synced
  // before a local reset cannot keep the dog out of line (MYK9-2786, Codex round 3).
  const accounted = isFinishedEntry({ isScored, isFinished: facts.finished, resultStatus: result });

  let status: string | undefined;
  if (facts.deleted) status = 'deleted';
  else if (SETTLED_ELSEWHERE_ENTRY_STATUSES.has(lifecycle)) status = lifecycle;
  else if (NOT_ACCEPTED_ENTRY_STATUSES.has(lifecycle)) status = lifecycle;
  else if (notRunning && notRunning !== 'pending') status = notRunning;
  else if (accounted) status = 'completed';
  else if (held) status = 'held';
  // No check-in at all (NULL): the lifecycle speaks, so a `completed` dog is not waiting. A recorded
  // `no-status` is a check-in, as on the server (`coalesce(check_in_status, 'no-status')`, MYK9-995
  // parity fixture); the replicated mapper and the notification read both default NULL to it.
  else status = checkIn || lifecycleWaitingWord(lifecycle);

  // The queue's own rule (`isInQueue`): no status yet, or one on the waiting allowlist.
  const inLine = !awaitingApproval && (status === undefined || WAITING_STATUSES.has(status));
  return {
    id: facts.id,
    exhibitorOrder: facts.runOrder ?? null,
    armband: armbandOrderKey(facts.armband),
    armbandLabel: issuedArmband(facts.armband),
    isScored,
    status,
    awaitingApproval,
    inLine,
    // One verdict from the effective queue status, so a lifecycle-only `in-ring` row is in the ring.
    inRing: inLine && (facts.isInRing === true || status === 'in-ring' || status === 'competing'),
    notRunning,
    held,
  };
}

/**
 * The queue word for a lifecycle with no check-in. `accepted` is the one runnable word the waiting
 * allowlist does not name ("no status yet"); every other lifecycle speaks for itself, so a
 * `completed` dog is not waiting and an `in-ring` / `competing` (synonyms) dog is in the ring.
 */
function lifecycleWaitingWord(lifecycle: string): string | undefined {
  return lifecycle === 'accepted' || lifecycle === '' ? undefined : lifecycle;
}

/** The armband as issued, or null: blank text, and the old numeric 0 sentinel, are none. */
function issuedArmband(armband: string | number | null | undefined): string | null {
  if (armband == null) return null;
  if (typeof armband === 'number') {
    return Number.isFinite(armband) && armband !== 0 ? String(armband) : null;
  }
  return armband.trim() || null;
}
