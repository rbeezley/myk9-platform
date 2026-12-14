import { logger } from '@myk9/core';
import type { ChangeProbeAnswer } from '@myk9/replication';
import { features } from '@/config/features';
import { supabase } from '@/services/database/supabaseClient';

export const REPLICATION_CHANGES_SINCE_RPC = 'replication_changes_since';

/**
 * MYK9-3017: the tables an untargeted pass may skip, and which metadata slot holds each one's
 * watermark: `scoped` tables pass `{ value: syncScopeId }` to the engine, the others `{}`. The
 * engine compares the probe's watermark with its own before it skips anything, so a slot named
 * wrongly here only costs the saving, never a missed row. `paperwork_prints` (scoped passes only),
 * `entries` (its own per-show probe) and `people` (local only) are not here.
 */
export const CHANGE_PROBE_TABLES: Readonly<Record<string, { scoped: boolean }>> = {
  shows: { scoped: true },
  trials: { scoped: true },
  classes: { scoped: true },
  dogs: { scoped: true },
  dog_registrations: { scoped: false },
  clubs: { scoped: false },
  judge_assignments: { scoped: false },
  armbands: { scoped: false },
  waitlist_entries: { scoped: false },
};

interface WatermarkSource {
  getSyncMetadata(scopeValue?: string): Promise<{ lastIncrementalSyncAt?: number } | null>;
}

let warned = false;

/**
 * One probe for the pass. Returns each asked table's answer, or an empty map when the flag is off,
 * no table has a watermark yet, there is no signed-in account, or the probe failed or answered
 * something unexpected: every table then reads as before.
 */
export async function probeTableChanges(
  tables: ReadonlyArray<{ name: string; table: Partial<WatermarkSource> }>,
  syncScopeId: string,
  signal?: AbortSignal
): Promise<Map<string, ChangeProbeAnswer>> {
  const answers = new Map<string, ChangeProbeAnswer>();
  if (!features.replicationChangeProbe) return answers;
  try {
    const watermarks = await readWatermarks(tables, syncScopeId);
    if (watermarks.size === 0) return answers;
    const account = (await supabase.auth.getSession()).data.session?.user.id;
    if (!account) return answers;
    let call = supabase.rpc(REPLICATION_CHANGES_SINCE_RPC, {
      p_watermarks: Object.fromEntries(
        [...watermarks].map(([name, ms]) => [name, new Date(ms).toISOString()])
      ),
    });
    if (signal) call = call.abortSignal(signal);
    const { data, error } = await call;
    const parsed = error ? null : parseAnswer(data);
    if (!parsed) {
      warnOnce(error?.message ?? 'unexpected answer');
      return answers;
    }
    for (const [name, watermark] of watermarks) {
      const changed = parsed.changed[name];
      // A table the server left out, or answered with a non-boolean, reads.
      if (typeof changed !== 'boolean') continue;
      answers.set(name, { watermark, changed, serverNow: parsed.serverNow, account });
    }
    return answers;
  } catch (error) {
    // Unknown is never a skip: every table reads.
    if (!signal?.aborted) warnOnce(error instanceof Error ? error.message : String(error));
    return new Map();
  }
}

/** Each probe table's watermark, from the metadata slot its own sync reads. */
async function readWatermarks(
  tables: ReadonlyArray<{ name: string; table: Partial<WatermarkSource> }>,
  syncScopeId: string
): Promise<Map<string, number>> {
  const watermarks = new Map<string, number>();
  for (const { name, table } of tables) {
    const config = CHANGE_PROBE_TABLES[name];
    if (!config || typeof table.getSyncMetadata !== 'function') continue;
    const metadata = await table.getSyncMetadata(config.scoped ? syncScopeId : undefined);
    const watermark = metadata?.lastIncrementalSyncAt;
    if (typeof watermark === 'number' && Number.isFinite(watermark) && watermark > 0) {
      watermarks.set(name, watermark);
    }
  }
  return watermarks;
}

/** Strict parse of `{server_now: timestamp, changed: {[table]: boolean}}`; anything else is null. */
export function parseAnswer(
  data: unknown
): { serverNow: number; changed: Record<string, unknown> } | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { server_now: serverNow, changed } = data as Record<string, unknown>;
  if (typeof serverNow !== 'string') return null;
  if (typeof changed !== 'object' || changed === null || Array.isArray(changed)) return null;
  const serverMs = Date.parse(serverNow);
  if (!Number.isFinite(serverMs)) return null;
  return { serverNow: serverMs, changed: changed as Record<string, unknown> };
}

function warnOnce(message: string): void {
  if (warned) return;
  warned = true;
  logger.warn('Change probe unavailable; reading every table', 'replication', { message });
}

/** Test seam: re-arm the once-per-session warning. */
export function resetChangeProbeWarning(): void {
  warned = false;
}
