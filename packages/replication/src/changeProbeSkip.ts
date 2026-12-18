/**
 * MYK9-3017: skip a table's delta read when one "what changed?" probe for the whole pass said
 * nothing the caller can read moved after this table's watermark.
 *
 * The probe (`replication_changes_since`, SECURITY INVOKER) answers per table whether a row the
 * caller can read has `updated_at` after the watermark W the device sent. The engine reads
 * `updated_at > W - buffer` to catch rows that commit late with an older timestamp, so "nothing
 * after W" alone is not enough to skip. The rule is MYK9-1369's, per table: skip only when the
 * last COMPLETED read of this table and scope asked for the same W and started, in SERVER time
 * (the probe's `server_now`, taken before that read), at or after W + buffer. Then the buffered
 * window was read after any commit lag within the buffer had settled, and the probe has just
 * answered the only question left. The device clock is never consulted.
 *
 * Anything uncertain reads: no probe, a probe for another watermark, a full sync, a table with no
 * completed read on record, or an adapter that still owes work (`mustReadDespiteChangeProbe`).
 *
 * MYK9-3198: the record of completed reads can be kept across page loads
 * (`configureChangeProbeReadStore`). A returning device's first pass then skips the same quiet
 * tables its last pass would have, instead of re-reading every table once per page load. The
 * record holds server clock values only, is keyed by account, and a missing or unreadable record
 * reads as "never read", the safe direction. A replica that lost its rows or its watermark never
 * reaches the skip: an empty replica is a forced full sync and a missing watermark has no probe.
 */

/** One table's share of the pass's probe answer. */
export interface ChangeProbeAnswer {
  /** The watermark (epoch ms) the probe was asked about: the table's lastIncrementalSyncAt. */
  watermark: number;
  /** True when a row the caller can read moved after `watermark` (or the server could not tell). */
  changed: boolean;
  /** The server's clock when it answered (epoch ms). */
  serverNow: number;
  /** The signed-in account the probe ran as: a read recorded for one account never skips another's. */
  account: string;
  /**
   * `getChangeProbeEpoch()` taken BEFORE the probe bound `account`. A table can reach its read long
   * after the probe (it queues behind other downloads), so the guard against recording a departed
   * account's read must count resets since the probe, not since the table's own read began.
   */
  epoch?: number;
}

export interface DeltaReadPlan {
  /** True only when the delta read can be skipped; the sync then proceeds with no rows. */
  skip: boolean;
  /** Call once the sync that read completed successfully; never on error, abort or skip. */
  recordCompleted: () => void;
}

interface PlanSource {
  getTableName(): string;
}

/** The engine's call: reads the inputs from the sync it is planning. */
export async function planDeltaRead(
  table: PlanSource,
  scope: { value?: string },
  metadata: { lastIncrementalSyncAt?: number } | null | undefined,
  forceFullSync: boolean,
  options: { changeProbe?: ChangeProbeAnswer; incrementalBufferMs?: number },
  adapter: { mustReadDespiteChangeProbe?(): boolean | Promise<boolean> }
): Promise<DeltaReadPlan> {
  return planDeltaReadFrom({
    readKey: `${table.getTableName()}|${scope.value ?? ''}`,
    probe: options.changeProbe,
    watermark: metadata?.lastIncrementalSyncAt,
    forceFullSync,
    bufferMs: options.incrementalBufferMs ?? 0,
    mustRead: () => adapter.mustReadDespiteChangeProbe?.() ?? false,
  });
}

interface PlanInput {
  /** Table name and scope; the probe's account is added here. */
  readKey: string;
  probe: ChangeProbeAnswer | undefined;
  /** The table's persisted watermark for this scope (metadata.lastIncrementalSyncAt). */
  watermark: number | undefined;
  forceFullSync: boolean;
  bufferMs: number;
  mustRead?: () => boolean | Promise<boolean>;
}

interface CompletedRead {
  watermark: number;
  serverReadAt: number;
}

/** Where completed reads outlive the page; `read` and `write` must never throw. */
export interface ChangeProbeReadStore {
  read(): Record<string, unknown> | null;
  write(entries: Record<string, CompletedRead>): void;
}

const lastCompletedRead = new Map<string, CompletedRead>();
let readStore: ChangeProbeReadStore | null = null;
let hydrated = false;
// Bumped by every reset: a read that began under the previous account must not record into the next.
let resetEpoch = 0;

/** Count of resets so far; a probe stamps it into its answers (`ChangeProbeAnswer.epoch`). */
export function getChangeProbeEpoch(): number {
  return resetEpoch;
}

/** Keep completed reads across page loads (`null` turns it off). */
export function configureChangeProbeReadStore(store: ChangeProbeReadStore | null): void {
  readStore = store;
  hydrated = false;
}

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  let saved: Record<string, unknown> | null = null;
  try {
    saved = readStore?.read() ?? null;
  } catch {
    saved = null;
  }
  if (!saved || typeof saved !== 'object') return;
  for (const [key, value] of Object.entries(saved)) {
    const entry = value as Partial<CompletedRead> | null;
    if (
      entry &&
      typeof entry.watermark === 'number' &&
      Number.isFinite(entry.watermark) &&
      typeof entry.serverReadAt === 'number' &&
      Number.isFinite(entry.serverReadAt) &&
      !lastCompletedRead.has(key)
    ) {
      lastCompletedRead.set(key, { watermark: entry.watermark, serverReadAt: entry.serverReadAt });
    }
  }
}

function persist(): void {
  try {
    readStore?.write(Object.fromEntries(lastCompletedRead));
  } catch {
    // Best effort: a lost record only costs one extra read.
  }
}

const READ: DeltaReadPlan = { skip: false, recordCompleted: () => {} };

export async function planDeltaReadFrom(input: PlanInput): Promise<DeltaReadPlan> {
  const { readKey, probe, watermark, forceFullSync, bufferMs, mustRead } = input;
  // A probe asked about another watermark (a pass that moved it in between) answers nothing here.
  if (
    !probe ||
    forceFullSync ||
    typeof watermark !== 'number' ||
    !(watermark > bufferMs) ||
    probe.watermark !== watermark
  ) {
    return READ;
  }
  hydrate();
  const startedEpoch = probe.epoch ?? resetEpoch;
  const key = `${readKey}|${probe.account}`;
  const last = lastCompletedRead.get(key);
  const settled =
    last !== undefined && last.watermark === watermark && last.serverReadAt >= watermark + bufferMs;
  if (!probe.changed && settled && !(await mustRead?.())) {
    return { skip: true, recordCompleted: () => {} };
  }
  return {
    skip: false,
    recordCompleted: () => {
      // An account boundary since this read began: its record belongs to the departed account.
      if (startedEpoch !== resetEpoch) return;
      const previous = lastCompletedRead.get(key);
      lastCompletedRead.set(key, { watermark, serverReadAt: probe.serverNow });
      // Persist only a change that matters: a new watermark, or a read that first settles it.
      if (
        !previous ||
        previous.watermark !== watermark ||
        previous.serverReadAt < watermark + bufferMs
      ) {
        persist();
      }
    },
  };
}

/** Test seam: forget every recorded read. */
export function resetChangeProbeReads(): void {
  resetEpoch++;
  lastCompletedRead.clear();
  hydrated = false;
  persist();
}
