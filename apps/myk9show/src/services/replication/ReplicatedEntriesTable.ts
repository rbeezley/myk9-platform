/**
 * ReplicatedEntriesTable - Offline-first entry data replication for myK9Show
 *
 * Manages entry/registration data with offline support using @myk9/replication.
 * Entries represent a dog+handler registered for a specific class.
 *
 * Conflict Resolution:
 * - Last-write-wins for most fields
 * - Check-in status: local takes precedence (offline check-ins are authoritative)
 */

import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { rowToEntry, type ReplicatedEntry } from './ReplicatedEntriesTable.mapper';
import {
  classifyMoveUpRpcError,
  MoveUpRpcError,
  MOVE_BACK_FAILED,
  MOVE_UP_ENTRY_RPC,
  MOVE_UP_FAILED,
  REVERSE_MOVE_UP_ENTRY_RPC,
} from './moveUpEntryRpc';
import {
  JumpHeightConflictError,
  JumpHeightNotFoundError,
  JumpHeightUnavailableError,
  UPDATE_OWN_ENTRY_JUMP_HEIGHT_RPC,
} from '@/services/database/entries/jumpHeightErrors';
import {
  WITHDRAW_OWN_ENTRY_RPC,
  type MoveUpRpcArgs,
  type MoveUpRpcName,
  type MoveUpRpcReturns,
} from './ReplicatedEntriesTable.support';
import { ReplicatedEntriesWithdraw } from './ReplicatedEntriesTable.withdraw';
import { buildQueuedMoveUpDestination } from './moveUpQueuedDestination';
import type { ReplicatedClass } from './replicatedClassRow';

export { rowToEntry };
export type { ReplicatedEntry };
export { WITHDRAW_OWN_ENTRY_RPC };

export class ReplicatedEntriesTable extends ReplicatedEntriesWithdraw {
  constructor() {
    super('entries', { logger });
  }

  /**
   * Re-read the authoritative row after a confirmed server write and UPDATE it
   * in the replica, clean. Falls back to a local status patch when the read-back
   * fails, so a successful withdrawal is never displayed as still entered.
   *
   * NEVER INSERTS (MYK9-573). The invariant: this table is SHOW-SCOPED, and an
   * account-scope read treats a non-empty store as complete —
   * `readWithReplicationFallback` falls through to PostgREST only while the
   * local result is empty, and an unscoped `getAll()` returns whatever the store
   * holds. Seeding one row into an otherwise empty replica made
   * /exhibitor/entries report that single row as the user's entire entry list,
   * across reloads, until the row was deleted by hand.
   *
   * BOTH withdrawal-path readers must therefore be non-caching — the Pull
   * affordance's `getWithdrawEligibility` (which runs for every class row when
   * the dialog opens, on the account-level page) and the withdrawal's own
   * `readEntryForWithdrawal`. Otherwise the eligibility check seeds the rows and
   * the gate below sees its own writes.
   *
   * TWO gates, in opposite directions, and BOTH must hold:
   *  - `wasCached`, probed BEFORE the RPC — a row that was absent then is never
   *    written, even if a sync lands mid-call. The ordering matters: probing
   *    afterwards would let exactly that sync re-open the seeding hole.
   *  - a FRESH `get` immediately before each write — a sign-out, scope change or
   *    store clear during the RPC (or its retry) would otherwise let the
   *    read-back INSERT the row straight back.
   *
   * A clean write also lands only while the row is not locally dirty — `setOnce`
   * refuses to overwrite a dirty row with a clean value. Withdrawal itself no
   * longer dirties it, and no other edit path in this dialog dirties a row that
   * is still ELIGIBLE to withdraw; if one is ever added, this write would be
   * skipped and the entry would keep showing its pre-withdrawal status.
   */
  /**
   * Move an entry up a class, as ONE server transaction (MYK9-639/MYK9-640).
   *
   * The ONLINE path: NOT queued through the MutationManager, for exactly the
   * reason `withdrawOwnEntry` above is not, and the reason is worth restating
   * because the obvious alternative has already been tried and failed here:
   *
   *   an optimistic local write cannot be reverted. `setOnce` refuses to
   *   overwrite a locally-DIRTY row with a clean value — the guard that protects
   *   offline scoring — so the revert that would undo a rejected move-up can
   *   never fire, and the source stays `moved` on that device forever while the
   *   dog is really still in its old class. MYK9-535 hit this exact wall and
   *   the conclusion was "the fix is not a better revert: it is not writing
   *   optimistically at all."
   *
   * So the call awaits the server and then stores the CONFIRMED rows clean.
   * That is a real loss — a move-up now needs connectivity, where before it
   * queued — and it is the trade this operation has to make: the previous
   * queued shape is what let a source be marked `moved` with no destination
   * anywhere, which is the worse show-day failure by a wide margin. The RPC is
   * atomic, so the server state is always one or the other, never half.
   *
   * @returns the destination entry id the server committed.
   */
  async moveUpEntryViaRpc(input: {
    sourceEntryId: string;
    targetClassId: string;
    newEntryId: string;
    /** The trial of the class the dog is leaving; the server compares the new class's trial with it. */
    sourceTrialId?: string | undefined;
    reason?: string | undefined;
  }): Promise<string> {
    const sourceWasCached = Boolean(await this.get(input.sourceEntryId));

    const { data, error } = await this.callMoveUpRpc(MOVE_UP_ENTRY_RPC, {
      p_entry_id: input.sourceEntryId,
      p_target_class_id: input.targetClassId,
      p_new_entry_id: input.newEntryId,
      p_reason: input.reason ?? null,
    });
    if (error) throw classifyMoveUpRpcError(error, MOVE_UP_FAILED);

    const destinationId = data ? data : input.newEntryId;
    await this.hydrateMovedPair([input.sourceEntryId, destinationId], sourceWasCached);
    logger.log(
      `[${this.getTableName()}] Moved entry ${input.sourceEntryId} -> ${destinationId} via ${MOVE_UP_ENTRY_RPC}`
    );
    return destinationId;
  }

  /**
   * Move an entry up a class with NO connection (MYK9-3139): save the change on this device and
   * send it when the connection returns.
   *
   * This reverses the "online-only" decision above, for the offline case only, because the thing
   * that decision could not do now exists. It ruled out an optimistic write since a refused one
   * "could never be reverted" (MYK9-535). Discard on the failed-changes notice now puts a refused
   * row back (`revertsOnDiscard`, MYK9-1076), so a refusal has a way home.
   *
   * TWO queued writes, each carrying the SAME `move_up_entry` call: the destination's INSERT
   * (a local-only row, so a sync keeps it and later work on the dog queues after it) and the
   * source's UPDATE to `moved` (so Discard has a base to restore). The server does the move
   * once, as the single transaction the RPC is, and applies every rule on arrival; the second
   * call finds the destination id already there and succeeds without doing anything
   * (migration 20261216213700). That same rule makes a resend after a lost answer harmless.
   *
   * A refusal dead-letters both writes (`RPC_PERMANENT_CODES`); Discard restores the source,
   * removes the destination (`settleDiscardedMoveUp` for work queued on it meanwhile).
   *
   * @returns the destination entry id the move will create.
   */
  async queueMoveUpEntry(input: {
    sourceEntryId: string;
    targetClass: ReplicatedClass;
    newEntryId: string;
    /** Trial of the class the dog leaves; the server compares the new class's trial with it. */
    sourceTrialId?: string | undefined;
    reason?: string | undefined;
  }): Promise<string> {
    const source = await this.get(input.sourceEntryId);
    if (!source) {
      throw new MoveUpRpcError(
        'not-found',
        'This entry is not saved on this device yet, so its class cannot be changed without a connection.'
      );
    }
    const sourceClassId = source.classId ?? source.class_id ?? '';
    const reason = input.reason?.trim();
    const note = `Moved up from class ${sourceClassId}${reason ? `: ${reason}` : ''}`;
    const rpc = {
      name: MOVE_UP_ENTRY_RPC,
      args: {
        p_entry_id: input.sourceEntryId,
        p_target_class_id: input.targetClass.id,
        p_new_entry_id: input.newEntryId,
        p_reason: input.reason ?? null,
      },
    };

    const destination = buildQueuedMoveUpDestination(source, {
      newEntryId: input.newEntryId,
      targetClass: input.targetClass,
      sourceTrialId: input.sourceTrialId ?? source.trialId ?? source.trial_id,
      note,
    });
    const created = await this.writeAndQueue(
      input.newEntryId,
      destination,
      {
        operation: 'INSERT',
        payload: { id: input.newEntryId },
        rpc: { ...rpc, expectRowId: true },
      },
      { options: { allowColdInsert: 'a class change saved on this device, in a show it holds' } }
    );
    this.reportSetResult(input.newEntryId, created.result);
    if (!created.mutationId) throw new MoveUpRpcError('unavailable', MOVE_UP_FAILED);

    const movedSource: ReplicatedEntry = {
      ...source,
      status: 'moved',
      entryStatus: 'moved',
      entry_status: 'moved',
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };
    try {
      const moved = await this.writeAndQueue(input.sourceEntryId, movedSource, {
        operation: 'UPDATE',
        payload: {
          id: input.sourceEntryId,
          entry_status: 'moved',
          updated_at: new Date().toISOString(),
        },
        rpc,
      });
      this.reportSetResult(input.sourceEntryId, moved.result);
      if (!moved.mutationId) throw new MoveUpRpcError('unavailable', MOVE_UP_FAILED);
    } catch (error) {
      // Half a change must not go out: take the destination's write back before telling her.
      await this.mutationManager
        ?.discardPendingMutationsForRow(this.getTableName(), input.newEntryId)
        .catch(() => undefined);
      await this.delete(input.newEntryId).catch(() => undefined);
      throw error;
    }
    logger.log(
      `[${this.getTableName()}] Queued move-up ${input.sourceEntryId} -> ${input.newEntryId} via ${MOVE_UP_ENTRY_RPC}`
    );
    return input.newEntryId;
  }

  /**
   * After a refused class change is discarded: drop the work queued on the destination
   * meanwhile (a check-in, a score), and the row itself. Those writes belong to a row the
   * server never held, so they can only fail; the dog is back in its old class.
   * Leaves everything alone while the destination's own write is still queued or failed.
   *
   * @returns whether the destination was removed.
   */
  async settleDiscardedMoveUp(discardedRowId: string): Promise<boolean> {
    const manager = this.mutationManager;
    if (!manager) return false;
    const isMoveUpDestination = (row: ReplicatedEntry | null | undefined): row is ReplicatedEntry =>
      Boolean(row?._localOnly && (row.movedFromEntryId ?? row.moved_from_entry_id));
    const row = await this.get(discardedRowId);
    // Discard of the refused source: the move is cancelled, so its destination (found by the
    // link back to the source) goes with it, whatever else was saved on it meanwhile.
    // Discard of the destination alone settles only once nothing of the move is left to send.
    const sourceCancelled = !isMoveUpDestination(row);
    const destinations = sourceCancelled
      ? (await this.getAllOrThrow()).filter(
          candidate =>
            isMoveUpDestination(candidate) &&
            (candidate.movedFromEntryId ?? candidate.moved_from_entry_id) === discardedRowId
        )
      : [row];
    let settled = false;
    for (const destination of destinations) {
      if (!destination) continue;
      const destinationId = destination.id;
      if (!sourceCancelled) {
        const pending = await manager.getPendingMutationsForRow(this.getTableName(), destinationId);
        if (pending.some(mutation => mutation.operation === 'INSERT')) continue;
        const failed = await manager.getFailedMutations();
        if (failed.some(mutation => String(mutation.rowId) === destinationId)) continue;
      }
      await manager.discardPendingMutationsForRow(this.getTableName(), destinationId);
      await this.delete(destinationId);
      settled = true;
    }
    return settled;
  }

  /**
   * A queued class change reached the server: store the server's source and destination rows
   * now, so counts and lists match without waiting for the next pull. Best effort; the pull
   * that follows an upload brings them anyway. `entryId` is either row of the move.
   */
  async settleUploadedMoveUp(entryId: string): Promise<void> {
    const row = await this.get(entryId);
    if (!row?.showId) return;
    const from = row.movedFromEntryId ?? row.moved_from_entry_id;
    await this.hydrateMovedPair(from ? [from, entryId] : [entryId], true);
  }

  /**
   * Put the dog back in the class they were moved out of — the same shape in
   * reverse, and online-only for the same reason.
   *
   * @returns the restored source entry id.
   */
  async reverseMoveUpEntryViaRpc(destinationEntryId: string): Promise<string> {
    const destinationWasCached = Boolean(await this.get(destinationEntryId));

    const { data, error } = await this.callMoveUpRpc(REVERSE_MOVE_UP_ENTRY_RPC, {
      p_destination_entry_id: destinationEntryId,
    });
    if (error) throw classifyMoveUpRpcError(error, MOVE_BACK_FAILED);

    const sourceId = data ? data : null;

    // Drop the destination from the LOCAL store before the read-back, because
    // the read-back structurally cannot deliver its removal:
    // `view_authenticated_entry_results` admits a soft-deleted row only for its
    // own exhibitor (`deleted_at IS NULL OR is_own_entry`), so for a secretary
    // the row is simply not returned and the stale clean copy would sit here
    // forever — the dog showing live in BOTH classes on the very device that
    // pressed Move back, with no sync able to remove it (this table sets no
    // `shouldCleanupStaleRows`, and an incremental fetch can never emit a row
    // the view hides). `origin/main`'s undo wrote a tombstone through
    // `updateEntry`; the RPC rewrite dropped it and replaced it with a read-back
    // that cannot see the row it needs.
    //
    // A local `delete` rather than a tombstone `set`, because
    // `getEntriesByClass` and `getEntriesByShow` filter nothing — a row left in
    // the store with `deleted_at` set would still be counted by the move-up
    // capacity guard. The server row keeps its tombstone; this store is a cache.
    if (destinationWasCached) {
      try {
        await this.delete(destinationEntryId);
      } catch (tombstoneError) {
        logger.warn(
          `[${this.getTableName()}] Local removal of the reversed move-up entry ${destinationEntryId} failed`,
          tombstoneError
        );
      }
    }

    // The SOURCE only. Asking the read-back to carry the destination's removal
    // was the bug twice over: the view hides a soft-deleted row from a
    // secretary (so nothing came back and the stale copy stayed), and RETURNS
    // it to a manager who owns or handles the dog (so the row this method had
    // just deleted locally went straight back in, live, with its `confirmed`
    // status intact and counting toward the target class's capacity).
    //
    // The destination is gone from this store by design; there is nothing to
    // hydrate. The server keeps its tombstone.
    await this.hydrateMovedPair(sourceId ? [sourceId] : [], destinationWasCached);
    logger.log(
      `[${this.getTableName()}] Reversed move-up ${destinationEntryId} via ${REVERSE_MOVE_UP_ENTRY_RPC}`
    );
    return sourceId ?? destinationEntryId;
  }

  /**
   * `supabase.rpc` with the try/catch the jump-height path documents: an rpc that
   * THROWS (a fetch that never reached Postgres) would otherwise skip SQLSTATE
   * classification and leak a transport string into the dialog.
   *
   * Both functions are in the generated types since migration 20260918193300,
   * so the name and the `Args` are checked against `pg_proc` here — including
   * `move_up_entry`'s `p_reason`, widened to accept NULL in
   * `src/types/database-overrides.ts`. `Returns` is the uuid the server
   * committed; it is `string | null` here because the catch below has no row
   * to report.
   */
  private async callMoveUpRpc<Fn extends MoveUpRpcName>(
    fn: Fn,
    args: MoveUpRpcArgs<Fn>
  ): Promise<{ data: MoveUpRpcReturns<Fn> | null; error: unknown }> {
    try {
      return await supabase.rpc(fn, args);
    } catch (thrown) {
      return { data: null, error: thrown ?? {} };
    }
  }

  /**
   * MYK9-561: change the jump height on an entry the caller owns.
   *
   * ONLINE-ONLY and NOT queued through the MutationManager, for the same reason
   * `withdrawOwnEntry` is not: the write is denied by `entries_update` for an
   * exhibitor, so an optimistic local write would display a height the server
   * refused and `setOnce` could never revert a locally-dirty row. The call
   * awaits the server, then patches the CONFIRMED value into the replica.
   *
   * The replica is SHOW-SCOPED (MYK9-573): a row that was not already cached is
   * never written back, so an account-scope read still falls through to
   * PostgREST instead of treating one seeded row as the user's whole entry list.
   */
  async updateOwnEntryJumpHeight(entryId: string, jumpHeight: string): Promise<void> {
    const cached = await this.get(entryId);
    // A cached row's OCC token lives in the replica; a cold row's has to be READ,
    // exactly as `readEntryForWithdrawal` does. The account-scoped
    // /exhibitor/entries surface — the exhibitor's PRIMARY one for this edit —
    // has no show-scoped replica, so without the cold read every save from it
    // would send `p_expected_version: null` (no precondition, last-write-wins):
    // a secretary's concurrent height change would be silently overwritten and
    // the retry-once-on-40001 contract would be unreachable precisely where it
    // is needed.
    const expectedVersion = cached
      ? await this.getServerVersion(entryId)
      : await this.readColdEntryVersion(entryId);
    const version = await this.callUpdateOwnEntryRpc(entryId, jumpHeight, expectedVersion);

    // Re-read at the moment of writing: a sign-out, scope change or store clear
    // during the RPC must not let this INSERT the row back.
    const stillCached = cached ? await this.get(entryId) : null;
    if (stillCached) {
      this.reportSetResult(
        entryId,
        await this.set(entryId, { ...stillCached, jumpHeight }, false, undefined, version)
      );
    }

    logger.log(
      `[${this.getTableName()}] Updated jump height for ${entryId} via ${UPDATE_OWN_ENTRY_JUMP_HEIGHT_RPC}`
    );
  }

  /**
   * The authoritative `version` for a row the show-scoped replica does not hold.
   *
   * Reads `view_authenticated_entry_results`, the same view the withdrawal path
   * reads its cold row from, and NEVER writes to the store (MYK9-573) — seeding
   * one row into an otherwise empty replica makes an account-scope read report
   * that single row as the user's whole entry list.
   *
   * Returns null only when the version is genuinely UNKNOWN: the read failed
   * (offline), the row is gone, or the view returned no `version` column. The
   * RPC treats null as "no precondition", so in those cases the save is
   * last-write-wins — but the two of those that are real (offline, deleted row)
   * are about to fail inside the RPC anyway.
   */
  private async readColdEntryVersion(entryId: string): Promise<number | null> {
    try {
      const { data, error } = await supabase
        .from('view_authenticated_entry_results')
        .select('id, version')
        .eq('id', entryId)
        .maybeSingle();
      if (error || !data) return null;
      const version = (data as unknown as Record<string, unknown>).version;
      return typeof version === 'number' ? version : null;
    } catch {
      return null;
    }
  }

  /**
   * The RPC call itself, with the retry-once-on-40001 contract the server's
   * `detail` payload exists for.
   *
   * Deliberately a SIBLING of `callWithdrawRpc` rather than a shared helper: its
   * argument shape is jsonb, not a scalar column. Typed, not cast (MYK9-611):
   * `src/types/database-overrides.ts` widens `p_expected_version` to
   * `number | null`, because `null` means "no precondition" and is never
   * coalesced to 0, which is a real version.
   */
  private async callUpdateOwnEntryRpc(
    entryId: string,
    jumpHeight: string,
    expectedVersion: number | null
  ): Promise<number | undefined> {
    // The try/catch matters: an `rpc` that THROWS (a fetch that never reached
    // Postgres) would otherwise skip the SQLSTATE classification below and leak
    // a transport string into the dialog. `callWithdrawRpc` has the same gap —
    // it is not shared code, so it is left to MYK9-535's owner rather than
    // edited from here.
    const attempt = async (version: number | null) => {
      try {
        return await supabase.rpc(UPDATE_OWN_ENTRY_JUMP_HEIGHT_RPC, {
          p_entry_id: entryId,
          p_jump_height: jumpHeight,
          p_expected_version: version,
        });
      } catch (thrown) {
        return { data: null, error: (thrown ?? {}) as { code?: string } };
      }
    };

    let { data, error } = await attempt(expectedVersion);

    if (error && (error as { code?: string }).code === '40001') {
      // `Number(null)` and `Number('')` are both 0, which is a perfectly valid
      // version — an EMPTY detail must be rejected BEFORE the conversion, or a
      // conflict with no version retries at version 0 forever.
      const detail = (error as { details?: string | null }).details;
      const serverVersion = detail == null || detail === '' ? Number.NaN : Number(detail);
      if (!Number.isFinite(serverVersion)) throw new JumpHeightConflictError();
      logger.warn(
        `[${this.getTableName()}] Jump-height save for ${entryId} hit a version conflict; retrying at ${serverVersion}`
      );
      ({ data, error } = await attempt(serverVersion));
      if (error && (error as { code?: string }).code === '40001') {
        throw new JumpHeightConflictError();
      }
    }

    if (error) {
      const code = (error as { code?: string } | null)?.code;
      // A fetch that never reached Postgres carries no SQLSTATE — report that as
      // "you appear to be offline" rather than leaking a transport string.
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offline || !code) throw new JumpHeightUnavailableError();
      if (code === 'P0002') throw new JumpHeightNotFoundError();
      throw error;
    }
    return typeof data === 'number' ? data : undefined;
  }
}

// Singleton export
export const replicatedEntriesTable = new ReplicatedEntriesTable();
