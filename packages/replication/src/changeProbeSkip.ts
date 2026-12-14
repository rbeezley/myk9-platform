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
 * Anything uncertain reads: no probe, a probe for another watermark, a full sync, a table never
 * read since this page loaded, or an adapter that still owes work (`mustReadDespiteChangeProbe`).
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

const lastCompletedRead = new Map<string, { watermark: number; serverReadAt: number }>();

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
      lastCompletedRead.set(key, { watermark, serverReadAt: probe.serverNow });
    },
  };
}

/** Test seam: forget every recorded read. */
export function resetChangeProbeReads(): void {
  lastCompletedRead.clear();
}
