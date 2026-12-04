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
 * Result states that settle an entry without a score. Deliberately narrow: anything scored
 * carries `is_scored`, and `result_status` defaults to `'pending'`.
 */
export const ACCOUNTED_RESULT_STATUSES: ReadonlySet<string> = new Set([
  'absent',
  'excused',
  'disqualified',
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
