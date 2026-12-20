import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeltaReadPlan } from './loadVirtualUserChangeProbe';
import type { EnrichmentCache } from './loadVirtualUserEnrichmentCache';

/**
 * What one virtual-reader pass shares across its table queries: the client, the
 * abort signal, the per-user watermarks and the request recorder.
 *
 * Nothing here may import application code. The harness is loaded by Playwright
 * under Node, where `import.meta.env` does not exist, and every app module that
 * reaches `supabaseClient` reads it. The queries are restated in
 * `loadVirtualUserTables.ts`; `loadVirtualUser.fidelity.test.ts` is what keeps the
 * restatement honest.
 */

export interface VirtualUserRequestSample {
  readonly table: string;
  readonly durationMs: number;
  readonly ok: boolean;
  /** HTTP status; 0 for a transport failure that never produced a response. */
  readonly status: number;
  /** PostgREST/Postgres error code (PGRST003, 57014) when the server sent one. */
  readonly code?: string;
}

/** A PostgREST builder's result, structurally: builders are thenables, not Promises. */
interface PostgrestResult {
  readonly data: unknown;
  readonly count?: number | null;
  readonly status?: number;
  readonly error: { readonly message: string; readonly code?: string } | null;
}

export interface RequestOutcome<T> {
  /** False when the request failed OR was cancelled by the workload boundary. */
  readonly ok: boolean;
  readonly rows: T[];
  readonly count: number | null;
  /** The response body as sent, for an RPC whose answer is an object, not rows. */
  readonly data?: unknown;
}

export interface ReaderContext {
  readonly client: SupabaseClient;
  readonly signal: AbortSignal;
  /** Column list for the classes delta, mirroring the application's own. */
  readonly classColumnSelect: string;
  /** ISO lower bound for a table's delta: its watermark less the table's overlap buffer. */
  sinceIso(table: string, bufferMs: number): string;
  /** Move a table's watermark to the newest server `updated_at` in `rows`. */
  advance(table: string, rows: readonly { updated_at?: string }[]): void;
  /**
   * The engine's count cadence for `table` (the package's own `decideRemoteCount`
   * and `recordRemoteCountPass`, MYK9-1301). `count` says whether this pass sends
   * the HEAD. After the table's pass SUCCEEDS call `record` with whether the HEAD
   * succeeded and how many rows the delta returned; a failed pass records nothing.
   */
  countGate(table: string): {
    readonly count: boolean;
    record(counted: boolean, fetchedRows: number, remoteCount?: number): void;
  };
  /**
   * The app's id-scan cadence for `table` (`services/replication/idScanCadence.ts`,
   * MYK9-1302): the dogs, dog_registrations and clubs id reads run on the first
   * pass and then hourly. `scan` says whether this pass sends them; call `record`
   * after a scan COMPLETED (a failed or truncated read leaves the debt). An
   * empty replica scans every pass, as the app does after the full sync the
   * engine forces for it; the count-mismatch and 24 h full-sync branches are not
   * modelled.
   */
  idScanGate(table: string): {
    readonly scan: boolean;
    record(): void;
  };
  /**
   * What this device has learned about the server's row limit (MYK9-3019,
   * `services/replication/pagerServerLimit.ts`, mirrored here because the harness
   * imports no application code): call once per non-empty page; true when that page
   * is provably the last one, so the app skips the empty confirmation request.
   */
  pageEndsRead(previousPageLength: number, pageLength: number, requestedSize: number): boolean;
  /** An id scan reports a page that followed a non-empty page (MYK9-3234): the same learning, no verdict. */
  observeFollowedPage(previousPageLength: number, requestedSize: number): void;
  /** What the app remembers between classes deltas, so an unchanged class costs no follow-up. */
  readonly enrichmentCache: EnrichmentCache;
  /**
   * The shows an exhibitor-only device attends (MYK9-3018, `attendedShowsFilter`): its armband reads
   * ask for these shows only. Null for staff, which the app never filters.
   */
  readonly attendedShowIds: readonly string[] | null;
  /**
   * MYK9-3244: whether this device's trials and classes have yet to finish one download through
   * the class bundle (`done` marks it). Absent when the bundle is off.
   */
  readonly classBundle?: { readonly due: boolean; done(): void };
  /** MYK9-3017: whether this pass's change probe lets `table`'s delta read be skipped. */
  deltaPlan(table: string, bufferMs: number): DeltaReadPlan;
  /** MYK9-3017: send the pass's one change probe (nothing when cold or with the flag off). */
  probeChanges(): Promise<void>;
  /** Count rows a pass downloaded, for the pass result. */
  tally(rows: number): void;
  /** Issue one request, record a sample for it, and never throw. */
  request<T>(label: string, run: () => PromiseLike<PostgrestResult>): Promise<RequestOutcome<T>>;
}

/** One device's learned server row limit: the harness twin of the app's `createPagerServerLimit`. */
export interface DevicePageLimit {
  pageEndsRead: ReaderContext['pageEndsRead'];
  observeFollowedPage: ReaderContext['observeFollowedPage'];
}

/** The hosted Max rows floor the app seeds (MYK9-3234): a short page ends a read from the start. */
const HOSTED_MAX_ROWS_FLOOR = 1000;

export function createDevicePageLimit(): DevicePageLimit {
  let floor = HOSTED_MAX_ROWS_FLOOR;
  const observeFollowedPage: DevicePageLimit['observeFollowedPage'] = (previous, requested) => {
    if (previous <= 0) return;
    // A short page that more rows followed was capped by the server exactly there.
    if (previous < requested) floor = previous;
    else if (previous > floor) floor = previous;
  };
  return {
    observeFollowedPage,
    pageEndsRead(previousPageLength, pageLength, requestedSize) {
      observeFollowedPage(previousPageLength, requestedSize);
      return pageLength > 0 && pageLength < Math.min(floor, requestedSize);
    },
  };
}

const failed = <T>(): RequestOutcome<T> => ({ ok: false, rows: [], count: null });

export class PassRecorder {
  readonly samples: VirtualUserRequestSample[] = [];
  rows = 0;

  constructor(private readonly signal: AbortSignal) {}

  async request<T>(
    label: string,
    run: () => PromiseLike<PostgrestResult>
  ): Promise<RequestOutcome<T>> {
    // A pass aborted mid-flight must not issue its remaining requests: those are
    // precisely the ones that would reach shared staging after the window.
    // No sample at all: a request the harness cancelled is not an observation of
    // the system. Recording it as a failure invents failures the target never
    // produced; with a 60s cadence over 600s the last tick commonly straddles the
    // boundary, which across the fleet is enough to push availability under its
    // target on a healthy run.
    if (this.signal.aborted) return failed();
    const startedAt = Date.now();
    try {
      const { data, count, error, status } = await run();
      const durationMs = Date.now() - startedAt;
      if (error) {
        // supabase-js converts a rejected fetch into an `error` result rather
        // than throwing, so the abort arrives here rather than in the catch.
        if (this.signal.aborted) return failed();
        this.samples.push({
          table: label,
          durationMs,
          ok: false,
          status: status ?? 0,
          ...(error.code ? { code: error.code } : {}),
        });
        return failed();
      }
      this.samples.push({ table: label, durationMs, ok: true, status: 200 });
      return { ok: true, rows: (data ?? []) as T[], count: count ?? null, data };
    } catch (error) {
      // Same reasoning for a request aborted mid-flight rather than before it began.
      if (this.signal.aborted || (error as { name?: string })?.name === 'AbortError') {
        return failed();
      }
      this.samples.push({ table: label, durationMs: Date.now() - startedAt, ok: false, status: 0 });
      return failed();
    }
  }
}
