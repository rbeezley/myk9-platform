/**
 * Spacing for realtime change nudges (MYK9-1304).
 *
 * One broadcast per score would otherwise make every device in the show sync on
 * every score. Per show, scoped passes are at least SHOW_NUDGE_MIN_GAP_MS apart:
 * nudges inside the gap coalesce into ONE trailing fire carrying the union of the
 * changed tables. Per device, a jitter drawn once per module load is added to
 * every scheduled fire so the devices in one show do not stampede together.
 *
 * All timing is on the monotonic clock (`performance.now()`): a wall-clock step
 * or a server timestamp must never stretch or collapse the gap. Nothing here
 * accumulates while a tab is hidden: pending state is one set per show, so a tab
 * hidden for an hour fires once when its timer lands, not a burst.
 */

import type { ShowChangeTable } from './showChangeSignal';

export const SHOW_NUDGE_MIN_GAP_MS = 5_000;
export const SHOW_NUDGE_MAX_JITTER_MS = 3_000;
/** Exhibitor phones are the big crowd and nobody waits on them, so they spread over more (MYK9-3265). */
export const SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS = 10_000;

/**
 * The classes a coalesced classes change named (MYK9-3204), so a fire syncs only their trials.
 * `null` means a classes change could not be named (legacy or unscoped), and every trial is synced.
 */
export type ShowNudgeScope = {
  classIds: ReadonlySet<string> | null;
  /** MYK9-3338: when the newest signal this fire answers arrived (`performance.now()`). */
  signalledAt: number;
};

export type ShowNudgeFire = (tables: ReadonlySet<ShowChangeTable>, scope: ShowNudgeScope) => void;

interface ShowGateState {
  lastFireAt: number | null;
  timer: ReturnType<typeof setTimeout> | null;
  pending: Set<ShowChangeTable>;
  pendingClassIds: Set<string>;
  /** A classes change since the last fire that named no class. */
  pendingUnscopedClasses: boolean;
  signalledAt: number;
  fire: ShowNudgeFire | null;
}

const shows = new Map<string, ShowGateState>();
let random: () => number = Math.random;
/** This device's place in the spread, a fraction drawn once per module load. */
let deviceJitterUnit: number | null = null;
let maxJitterMs = SHOW_NUDGE_MAX_JITTER_MS;

function jitter(): number {
  deviceJitterUnit ??= random();
  return Math.floor(deviceJitterUnit * maxJitterMs);
}

/**
 * This device's spread delay in ms for a given role (MYK9-3334), for readers that hear the show
 * channel directly and must not all fire at one instant. It reads the role it is handed and never
 * the shared width `setShowNudgeSpread` sets, so two callers cannot overwrite each other.
 */
export function showNudgeJitterMs(role: string | undefined): number {
  deviceJitterUnit ??= random();
  const width =
    role === 'exhibitor' ? SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS : SHOW_NUDGE_MAX_JITTER_MS;
  return Math.floor(deviceJitterUnit * width);
}

/**
 * Widen the spread for exhibitor phones (MYK9-3265); staff keep the tight default so a secretary or
 * judge sees a score land fast. The device keeps the same place in the spread, only its width changes.
 */
export function setShowNudgeSpread(role: string | undefined): void {
  maxJitterMs =
    role === 'exhibitor' ? SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS : SHOW_NUDGE_MAX_JITTER_MS;
}

/** Test seam: inject the RNG that draws the device jitter. */
export function setShowNudgeRandom(next: () => number): void {
  random = next;
}

/** Test seam: forget every show's gap and the drawn jitter. */
export function resetShowNudgeGate(): void {
  for (const state of shows.values()) if (state.timer) clearTimeout(state.timer);
  shows.clear();
  deviceJitterUnit = null;
  maxJitterMs = SHOW_NUDGE_MAX_JITTER_MS;
  random = Math.random;
}

/**
 * Ask for a scoped pass for `tables` of `showId`. State is per show and shared
 * by every mount for that show, so there is deliberately no per-caller cancel.
 */
export function scheduleShowNudge(
  showId: string,
  tables: ReadonlySet<ShowChangeTable>,
  fire: ShowNudgeFire,
  classIds?: readonly string[],
  receivedAt: number = performance.now()
): void {
  let state = shows.get(showId);
  if (!state) {
    state = {
      lastFireAt: null,
      timer: null,
      pending: new Set(),
      pendingClassIds: new Set(),
      pendingUnscopedClasses: false,
      signalledAt: receivedAt,
      fire: null,
    };
    shows.set(showId, state);
  }
  const gate = state;
  for (const table of tables) gate.pending.add(table);
  if (tables.has('classes')) {
    if (classIds?.length) for (const classId of classIds) gate.pendingClassIds.add(classId);
    else gate.pendingUnscopedClasses = true;
  }
  gate.fire = fire;
  gate.signalledAt = Math.max(gate.signalledAt, receivedAt);

  if (!gate.timer) {
    const sinceLast = gate.lastFireAt === null ? Infinity : performance.now() - gate.lastFireAt;
    // A negative elapsed time (clock anomaly) is treated as "just fired".
    const gapLeft = Math.min(SHOW_NUDGE_MIN_GAP_MS, Math.max(0, SHOW_NUDGE_MIN_GAP_MS - sinceLast));
    gate.timer = setTimeout(() => {
      gate.timer = null;
      const due = gate.pending;
      const run = gate.fire;
      const scope: ShowNudgeScope = {
        classIds: gate.pendingUnscopedClasses ? null : gate.pendingClassIds,
        signalledAt: gate.signalledAt,
      };
      gate.pending = new Set();
      gate.pendingClassIds = new Set();
      gate.pendingUnscopedClasses = false;
      gate.fire = null;
      gate.lastFireAt = performance.now();
      run?.(due, scope);
    }, gapLeft + jitter());
  }
}
