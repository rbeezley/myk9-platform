import type { SupabaseClient } from '@supabase/supabase-js';
import type { RequestOutcome } from './loadVirtualUserContext';

/**
 * MYK9-3017, the harness twin of `services/replication/changeProbe.ts` (the provider's one probe
 * per untargeted pass) and `packages/replication/src/changeProbeSkip.ts` (the engine's skip rule).
 * Restated, not imported: the harness loads no application code (see loadVirtualUserContext.ts).
 * `loadVirtualUser.fidelity.test.ts` runs both sides and requires the same requests.
 *
 * The rule: skip a table's delta read only when this pass's probe said nothing moved after the
 * table's watermark W AND this reader's last completed read of the table asked for the same W and
 * started, in server time (the probe's `server_now`), at or after W + buffer. Anything uncertain
 * (no probe, a failed probe, a table the server left out, no settled read) reads.
 */

/** The probe's tables, in the provider's order (`REPLICATED_TABLES`). */
export const CHANGE_PROBE_TABLES: readonly string[] = [
  'shows',
  'trials',
  'dogs',
  'dog_registrations',
  'clubs',
  'armbands',
  'waitlist_entries',
];

export const REPLICATION_CHANGES_SINCE_RPC = 'replication_changes_since';

export interface DeltaReadPlan {
  readonly skip: boolean;
  /** Call once the read completed; never on failure or skip. */
  record(): void;
}

const READ: DeltaReadPlan = { skip: false, record: () => {} };

interface ProbeAnswer {
  readonly watermark: number;
  readonly changed: boolean;
  readonly serverNow: number;
}

type ProbeRequest = (
  label: string,
  run: () => PromiseLike<{ data: unknown; error: { message: string } | null }>
) => Promise<RequestOutcome<unknown>>;

/** One reader's probe state: this pass's answers, and every table's last completed read. */
export class ChangeProbeState {
  private answers = new Map<string, ProbeAnswer>();
  private readonly lastRead = new Map<string, { watermark: number; serverReadAt: number }>();

  /**
   * The pass's one probe. Sends nothing when `enabled` is off or no probe table has a watermark
   * yet (a cold reader), as the provider does.
   */
  async probe(
    enabled: boolean,
    client: SupabaseClient,
    signal: AbortSignal,
    request: ProbeRequest,
    watermarkOf: (table: string) => number
  ): Promise<void> {
    this.answers = new Map();
    if (!enabled) return;
    const watermarks = CHANGE_PROBE_TABLES.map(
      table => [table, watermarkOf(table)] as const
    ).filter(([, ms]) => Number.isFinite(ms) && ms > 0);
    if (watermarks.length === 0) return;
    const out = await request(REPLICATION_CHANGES_SINCE_RPC, () =>
      client
        .rpc(REPLICATION_CHANGES_SINCE_RPC, {
          p_watermarks: Object.fromEntries(
            watermarks.map(([table, ms]) => [table, new Date(ms).toISOString()])
          ),
        })
        .abortSignal(signal)
    );
    const parsed = out.ok ? parseAnswer(out.data) : null;
    if (!parsed) return;
    for (const [table, watermark] of watermarks) {
      const changed = parsed.changed[table];
      if (typeof changed !== 'boolean') continue;
      this.answers.set(table, { watermark, changed, serverNow: parsed.serverNow });
    }
  }

  /** The engine's `planDeltaReadFrom` for one table's delta, at the watermark it reads from. */
  plan(table: string, watermark: number, bufferMs: number): DeltaReadPlan {
    const probe = this.answers.get(table);
    if (!probe || !(watermark > bufferMs) || probe.watermark !== watermark) return READ;
    const last = this.lastRead.get(table);
    const settled =
      last !== undefined &&
      last.watermark === watermark &&
      last.serverReadAt >= watermark + bufferMs;
    if (!probe.changed && settled) return { skip: true, record: () => {} };
    return {
      skip: false,
      record: () => {
        this.lastRead.set(table, { watermark, serverReadAt: probe.serverNow });
      },
    };
  }
}

/** Strict parse of `{server_now, changed}`, as the app's `parseAnswer`; anything else is null. */
function parseAnswer(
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
