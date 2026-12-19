/**
 * Online-only withdraw and remove-from-class: eligibility and the withdraw_own_entry
 * server function, never queued (MYK9-2423 split from ReplicatedEntriesTable.ts).
 */
import { databaseManager, REPLICATION_STORES } from '@myk9/replication';
import { logger } from '@myk9/core';
import { supabaseScreen as supabase } from './supabaseBackground';
import { rowToEntry, type EntryRow, type ReplicatedEntry } from './ReplicatedEntriesTable.mapper';
import {
  COLD_ELIGIBILITY_ROW_SELECT,
  COLD_ENTRY_ROW_SELECT,
} from './ReplicatedEntriesTable.coldReadColumns';
import {
  WITHDRAW_MISSING,
  WithdrawConflictError,
  WithdrawNotAllowedError,
  WithdrawNotFoundError,
  WithdrawUnavailableError,
  type RemoveFromClassEligibility,
  type WithdrawEligibility,
} from '@/services/database/entries/withdrawEligibility';
import type {
  RemoveFromClassKind,
  WithdrawalReasonCode,
} from '@/features/registries/withdrawalPolicy';
import { WITHDRAW_OWN_ENTRY_RPC, withdrawEligibilityOf } from './ReplicatedEntriesTable.support';
import { ReplicatedEntriesWrites } from './ReplicatedEntriesTable.writes';

export abstract class ReplicatedEntriesWithdraw extends ReplicatedEntriesWrites {
  /**
   * The owner-tier guards, evaluated against the replicated row. Used by the
   * Pull affordance and by `withdrawOwnEntry` itself so the two cannot drift.
   *
   * MYK9-573: goes through the NON-CACHING read. This runs on open for every
   * class row in `EntryEditDialog`, which is mounted on the account-level
   * `/my-entries`; the previous `getOrHydrateEntryForWrite` seeded one row per class
   * into an otherwise-empty show-scoped store before Pull was ever clicked.
   */
  async getWithdrawEligibility(entryId: string): Promise<WithdrawEligibility> {
    const batch = await this.getWithdrawEligibilityForEntries([entryId]);
    return batch[entryId] ?? WITHDRAW_MISSING;
  }

  /**
   * The same guards for MANY entries in ONE round trip.
   *
   * The dialog runs this on every open, for every class row, and cards group by
   * `registration_id` — a multi-dog order is routinely 20-40 rows. Once the
   * eligibility read stopped seeding the replica (MYK9-573) the per-id version
   * became N parallel PostgREST reads on each open, where previously the first
   * open seeded and every later one was free. One `in('id', ids)` restores that.
   *
   * Still writes NOTHING to the store. Cached rows are answered locally and only
   * the misses are fetched. Per-id semantics are preserved: an id missing from
   * the batch result is 'missing'; a failed batch leaves every uncached id
   * absent from the map so the caller applies its own lookup-failed refusal.
   */
  async getWithdrawEligibilityForEntries(
    entryIds: string[]
  ): Promise<Record<string, WithdrawEligibility>> {
    const both = await this.getRemoveFromClassEligibilityForEntries(entryIds);
    return Object.fromEntries(
      Object.entries(both).map(([entryId, pair]) => [entryId, pair.withdraw])
    );
  }

  /**
   * MYK9-632: BOTH verdicts for each row, from the same single round trip.
   *
   * The exhibitor is offered two acts and they diverge on exactly one guard (a
   * paid entry may be pulled but not withdrawn), so one verdict cannot drive the
   * dialog: a paid row must grey Withdraw out, with its reason, while Pull stays
   * live. Evaluating twice over the same row costs nothing and keeps the two
   * answers from ever disagreeing about the row they describe.
   */
  async getRemoveFromClassEligibilityForEntries(
    entryIds: string[]
  ): Promise<Record<string, RemoveFromClassEligibility>> {
    const unique = [...new Set(entryIds.filter(Boolean))];
    const result: Record<string, RemoveFromClassEligibility> = {};
    const misses: string[] = [];

    const bothOf = (entry: ReplicatedEntry): RemoveFromClassEligibility => ({
      withdraw: withdrawEligibilityOf(entry, 'withdraw'),
      pull: withdrawEligibilityOf(entry, 'pull'),
    });
    const missingPair: RemoveFromClassEligibility = {
      withdraw: WITHDRAW_MISSING,
      pull: WITHDRAW_MISSING,
    };

    for (const entryId of unique) {
      const cached = await this.get(entryId);
      if (cached) result[entryId] = bothOf(cached);
      else if (this._deletedIds.has(entryId)) result[entryId] = missingPair;
      else misses.push(entryId);
    }

    if (misses.length === 0) return result;

    let rows: unknown[];
    try {
      const { data, error } = await supabase
        .from('view_authenticated_entry_results')
        .select(COLD_ELIGIBILITY_ROW_SELECT)
        .in('id', misses);
      // A failed batch leaves every miss out of the map — the caller decides
      // what an unanswered id means, and its default is a refusal.
      if (error || !data) return result;
      rows = data as unknown[];
    } catch {
      return result;
    }

    const byId = new Map<string, unknown>();
    for (const row of rows) {
      const id = (row as { id?: string }).id;
      if (id) byId.set(id, row);
    }
    for (const entryId of misses) {
      const row = byId.get(entryId);
      result[entryId] = row ? bothOf(rowToEntry(row as EntryRow)) : missingPair;
    }
    return result;
  }

  /**
   * Withdraw an entry the caller owns — MYK9-535. Online-only (see the note on
   * WITHDRAW_OWN_ENTRY_RPC): awaits the server, then stores the confirmed row.
   *
   * Every failure leaves the local row untouched and arrives as a typed error so
   * the dialog can say something true: `WithdrawNotAllowedError` (a refusal the
   * client saw coming), `WithdrawNotFoundError` (the row is gone),
   * `WithdrawUnavailableError` (no connection), `WithdrawConflictError` (someone
   * else changed it), or the raw Postgres error for anything unclassified.
   */
  async withdrawOwnEntry(
    entryId: string,
    options: { kind?: RemoveFromClassKind; reason?: WithdrawalReasonCode | null } = {}
  ): Promise<{ from: string | undefined; to: string }> {
    const kind: RemoveFromClassKind = options.kind ?? 'withdraw';
    const reason = kind === 'withdraw' ? (options.reason ?? null) : null;
    // MYK9-632: the two acts write DIFFERENT statuses. 'scratched' is the
    // platform's stored word for a pull — the secretary's pull-reconciliation
    // surface keys on it — and the user-facing word is "Pull" everywhere.
    const targetStatus = kind === 'pull' ? 'scratched' : 'withdrawn';

    if (kind === 'withdraw' && reason == null) {
      throw new WithdrawNotAllowedError(
        {
          allowed: false,
          code: 'status',
          reason: 'Choose a withdrawal reason before withdrawing this entry.',
        },
        kind
      );
    }

    const { entry, wasCached, coldVersion } = await this.readEntryForWithdrawal(entryId, kind);

    const eligibility = withdrawEligibilityOf(entry, kind);
    if (!eligibility.allowed) throw new WithdrawNotAllowedError(eligibility, kind);

    // A cached row's OCC token lives in the replica; a cold row's came back with
    // the read that answered the guards.
    const expectedVersion = wasCached ? await this.getServerVersion(entryId) : coldVersion;
    const version = await this.callWithdrawRpc(entryId, expectedVersion, kind, reason);

    // MYK9-573: `wasCached` is probed BEFORE the RPC and is the primary gate —
    // a row that was absent then is never written, even if a sync lands during
    // the call. The write additionally re-checks the store for the OPPOSITE
    // race (present then, evicted during the call).
    await this.hydrateConfirmedRow(entryId, wasCached, version, targetStatus);

    logger.log(
      `[${this.getTableName()}] ${kind === 'pull' ? 'Pulled' : 'Withdrew'} entry ${entryId} via ${WITHDRAW_OWN_ENTRY_RPC}`
    );
    return { from: entry.entryStatus ?? entry.entry_status, to: targetStatus };
  }

  /**
   * The row the guards run against.
   *
   * `getOrHydrateEntryForWrite` throws the same "not found" for a row that is ABSENT and
   * for a read that FAILED, and those need different sentences, so the cold-cache
   * case is resolved here: a read error means "no connection", an empty result
   * means "this entry is gone".
   *
   * NEVER WRITES TO THE STORE (MYK9-573) — unlike `getOrHydrateEntryForWrite`, which
   * seeds a clean row on a cache miss because the secretary check-in/scratch
   * path needs an OCC token to write against. Both withdrawal-path readers (the
   * Pull affordance's eligibility check and the withdrawal itself) come through
   * here, so a cold row is read for the guards and discarded. That is what keeps
   * "the row is in the store" meaning "the show-scoped sync put it there".
   *
   * `wasCached` is reported for logging and intent; the write gate itself is a
   * FRESH `get` at the moment of writing (see `hydrateConfirmedRow`).
   */
  private async readEntryForWithdrawal(
    entryId: string,
    // MYK9-632: carried only so an "offline" refusal names the act the exhibitor
    // actually chose.
    kind: RemoveFromClassKind = 'withdraw'
  ): Promise<{ entry: ReplicatedEntry; wasCached: boolean; coldVersion: number | null }> {
    const cached = await this.get(entryId);
    if (cached) return { entry: cached, wasCached: true, coldVersion: null };

    // An entry deleted locally this session is gone as far as this caller is
    // concerned; the server copy must not resurrect it into a withdrawal.
    if (this._deletedIds.has(entryId)) throw new WithdrawNotFoundError();

    let result: { data: unknown; error: unknown };
    try {
      result = await supabase
        .from('view_authenticated_entry_results_replication')
        .select(COLD_ENTRY_ROW_SELECT)
        .eq('id', entryId)
        .maybeSingle();
    } catch {
      throw new WithdrawUnavailableError(kind);
    }
    if (result.error) throw new WithdrawUnavailableError(kind);
    if (!result.data) throw new WithdrawNotFoundError();
    const row = result.data as unknown as EntryRow;
    // Carried out so the RPC still gets an OCC precondition on a cold row. The
    // replica has no `serverVersion` for a row it never stored, and without this
    // the account-level path would send `p_expected_version: null` — which makes
    // the retry-once-on-40001 contract unreachable exactly where it is needed.
    const version = (row as unknown as Record<string, unknown>).version;
    return {
      entry: rowToEntry(row),
      wasCached: false,
      coldVersion: typeof version === 'number' ? version : null,
    };
  }

  /**
   * Call the RPC, retrying ONCE on a version conflict.
   *
   * A 40001 is otherwise a dead end: the retry would re-read the same stale
   * `serverVersion` out of IndexedDB and conflict forever. The RPC puts the
   * authoritative version in DETAIL (the same contract `ringside_update_entry`
   * uses), so the retry uses that. A second conflict is a real race with another
   * writer and becomes an error the exhibitor can act on.
   *
   * Typed, not cast (MYK9-583). `p_expected_version` is `number | null` because
   * NULL means "no OCC precondition" in the SQL; the generated type says
   * `number` only because `pg_proc` records no argument nullability, and
   * `src/types/database-overrides.ts` corrects it. Never coalesce the null to 0
   * to satisfy the generated type — 0 is a real version.
   */
  private async callWithdrawRpc(
    entryId: string,
    expectedVersion: number | null,
    kind: RemoveFromClassKind = 'withdraw',
    reason: WithdrawalReasonCode | null = null
  ): Promise<number | undefined> {
    const targetStatus = kind === 'pull' ? 'scratched' : 'withdrawn';
    const attempt = async (version: number | null) =>
      supabase.rpc(WITHDRAW_OWN_ENTRY_RPC, {
        p_entry_id: entryId,
        p_fields: { entry_status: targetStatus },
        p_expected_version: version,
        p_kind: kind,
        p_reason: reason,
      } as never);

    let { data, error } = await attempt(expectedVersion);

    if (error && (error as { code?: string }).code === '40001') {
      // `Number(null)` and `Number('')` are both 0, which is a perfectly valid
      // version — so an EMPTY detail must be rejected before the conversion,
      // not after it, or a conflict with no version retries at version 0.
      const detail = (error as { details?: string | null }).details;
      const serverVersion = detail == null || detail === '' ? Number.NaN : Number(detail);
      if (!Number.isFinite(serverVersion)) throw new WithdrawConflictError();
      logger.warn(
        `[${this.getTableName()}] Withdrawal of ${entryId} hit a version conflict; retrying at ${serverVersion}`
      );
      ({ data, error } = await attempt(serverVersion));
      if (error && (error as { code?: string }).code === '40001') {
        throw new WithdrawConflictError();
      }
    }

    if (error) throw this.classifyWithdrawTransportError(error, kind);
    return typeof data === 'number' ? data : undefined;
  }

  /**
   * A fetch that never reached Postgres carries no SQLSTATE. Report that as
   * "you appear to be offline" rather than leaking a transport string into the
   * dialog — a warm cached row reaches the RPC without ever touching the
   * cold-cache path that would otherwise have caught this.
   */
  private classifyWithdrawTransportError(
    error: unknown,
    kind: RemoveFromClassKind = 'withdraw'
  ): unknown {
    const code = (error as { code?: string } | null)?.code;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline || !code) return new WithdrawUnavailableError(kind);
    return error;
  }

  /**
   * The OCC token for this row, or null when it has never been synced. Read the
   * same way `ReplicatedTable.queueMutation` reads it, so the version sent to
   * the RPC is the one the queue path would have sent.
   *
   * Unlike `queueMutation` this does NOT gate on `isConflictSurfacingEnabled()`:
   * that kill-switch exists to keep last-write-wins behaviour for QUEUED writes
   * whose conflicts surface asynchronously. This is a direct call that can
   * report a conflict to the caller immediately, so it always sends the token.
   */
  protected async getServerVersion(entryId: string): Promise<number | null> {
    try {
      const db = await databaseManager.getDatabase(this.getTableName());
      const row = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, [
        this.getTableName(),
        String(entryId),
      ])) as { serverVersion?: number } | undefined;
      return row?.serverVersion ?? null;
    } catch {
      // No OCC token is safe here: the RPC treats null as "no precondition".
      return null;
    }
  }
}
