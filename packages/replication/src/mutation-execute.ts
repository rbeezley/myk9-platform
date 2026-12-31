import type { SupabaseClient } from '@supabase/supabase-js';
import type { Logger } from './dependencies';
import {
  classifyEmptyUpdateResult,
  ContainmentError,
  getConflictServerVersion,
  getReturnedServerVersion,
  isContainmentError,
  isVersionConflictError,
  OccRejectionError,
  parseContainmentRetryAfterMs,
} from './mutation-occ';
import { TIMEOUT_PRESETS, withHttpStatus, withTimeout } from './mutation-utils';
import { withQueuedAge } from './mutation-queued-age';
import type { PendingMutation } from './types';

const POSTGRES_UNIQUE_VIOLATION = '23505';

export interface MutationExecutionResult {
  newServerVersion?: number;
  remappedRowId?: string;
}

export function isPrimaryKeyDuplicateError(
  error: unknown,
  tableName: string,
  rowId: string
): boolean {
  const candidate = error as { code?: unknown; message?: unknown; details?: unknown } | null;
  if (candidate?.code !== POSTGRES_UNIQUE_VIOLATION) return false;

  const haystack = [candidate.message, candidate.details]
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .toLowerCase();
  const tablePrimaryKey = `${tableName.toLowerCase()}_pkey`;
  const normalizedRowId = rowId.toLowerCase();

  return (
    haystack.includes(tablePrimaryKey) ||
    (haystack.includes('key (id)=') && haystack.includes(`(${normalizedRowId})`))
  );
}

/**
 * Columns the app no longer writes, per table. A mutation queued by an older client (an offline
 * show creation, or a tab not yet reloaded after a deploy) still carries them, and PostgREST
 * would reject the whole write once the column is dropped. Stripped before sending so the rest of the
 * write still lands. MYK9-2054 retired shows.uses_landing_page; MYK9-2281 dropped the column, and the
 * entry stays to strip it from writes queued by an older tab.
 */
const RETIRED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  shows: ['uses_landing_page'],
};

export function withoutRetiredColumns<T extends Record<string, unknown>>(
  tableName: string,
  data: T
): T {
  const retired = RETIRED_COLUMNS[tableName];
  if (!retired || !retired.some(column => column in data)) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => !retired.includes(key))) as T;
}

const RINGSIDE_UPDATE_ENTRY_RPC = 'ringside_update_entry';

/**
 * Default argument shape for an RPC-routed UPDATE. Only `ringside_update_entry`
 * takes `p_client_saved_at` (the device save time, for the score audit trail);
 * any other RPC would reject an unknown named argument. `mutation.timestamp`
 * is stamped once at queue time and never rewritten, so it is the first save.
 */
function defaultRpcArgs(
  mutation: PendingMutation,
  rpc: NonNullable<PendingMutation['rpc']>
): Record<string, unknown> {
  const args: Record<string, unknown> = {
    [rpc.idParam ?? 'p_entry_id']: mutation.rowId,
    p_fields: rpc.fields ?? {},
    p_expected_version: mutation.serverVersion ?? null,
  };
  const savedAt = new Date(mutation.timestamp);
  if (rpc.name === RINGSIDE_UPDATE_ENTRY_RPC && !Number.isNaN(savedAt.getTime())) {
    args.p_client_saved_at = savedAt.toISOString();
  }
  return args;
}

/**
 * Execute a single mutation on the server with timeout protection.
 *
 * Uses `select()` after upsert/delete to get the returned rows,
 * which lets us detect RLS silent rejections (0 rows affected = RLS blocked).
 */
export async function executeMutation(
  supabase: SupabaseClient,
  logger: Logger,
  mutation: PendingMutation,
  signal?: AbortSignal
): Promise<MutationExecutionResult> {
  const { tableName, operation, data } = mutation;

  switch (operation) {
    case 'INSERT': {
      if (mutation.rpc) {
        const {
          data: returned,
          error,
          status,
        } = await withTimeout(
          withQueuedAge(supabase.rpc(mutation.rpc.name, mutation.rpc.args ?? data), mutation),
          TIMEOUT_PRESETS.standard,
          `${tableName} rpc ${mutation.rpc.name}`,
          signal
        );
        if (error) {
          // An RPC INSERT can commit before its response reaches the client.
          // Replaying the same client-generated payload then raises a unique
          // violation even though the desired server state already exists.
          // Treat only INSERT RPC duplicates as idempotent success; UPDATE RPC
          // duplicates remain real constraint failures.
          if (isPrimaryKeyDuplicateError(error, tableName, mutation.rowId)) {
            logger.log(
              `[MutationManager] 23505 on INSERT ${tableName}/${mutation.rowId} RPC — prior attempt committed, treating as success`
            );
            return {};
          }
          throw withHttpStatus(error, status);
        }
        if (mutation.rpc.expectRowId && typeof returned === 'string') {
          if (returned !== mutation.rowId) {
            return { remappedRowId: returned };
          }
        }
        return {};
      }

      const {
        data: rows,
        error,
        status,
      } = await withTimeout(
        withQueuedAge(
          supabase.from(tableName).insert(withoutRetiredColumns(tableName, data)).select('id'),
          mutation
        ),
        TIMEOUT_PRESETS.standard,
        `${tableName} insert`,
        signal
      );
      if (isPrimaryKeyDuplicateError(error, tableName, mutation.rowId)) {
        // Row already exists — retry hit a duplicate-key on a client-generated UUID.
        // The INSERT succeeded on a prior attempt; treat this as success.
        // INVARIANT: all offline-INSERT entities use client-generated UUIDs (verified Plan 006).
        logger.log(
          `[MutationManager] 23505 on INSERT ${tableName}/${mutation.rowId} — prior attempt committed, treating as success`
        );
        return {};
      }
      if (error) throw withHttpStatus(error, status);
      if (!rows || rows.length === 0) {
        throw new Error(
          `RLS policy blocked INSERT on ${tableName} for row ${mutation.rowId}. ` +
            `Check that the authenticated user has the required role.`
        );
      }
      return {};
    }

    case 'UPDATE': {
      // RPC-routed UPDATE: apply through a SECURITY DEFINER function instead of
      // a direct table UPDATE. Used when the caller's role is denied by the
      // table's UPDATE RLS policy but admitted by the function's own per-row
      // authorization (e.g. at-show ringside writes by an assigned judge). The
      // function returns the authoritative post-trigger version.
      if (mutation.rpc) {
        const {
          data: returned,
          error,
          status,
        } = await withTimeout(
          withQueuedAge(
            supabase.rpc(
              mutation.rpc.name,
              mutation.rpc.args ?? defaultRpcArgs(mutation, mutation.rpc)
            ),
            mutation
          ),
          TIMEOUT_PRESETS.standard,
          `${tableName} rpc ${mutation.rpc.name}`,
          signal
        );
        if (error) {
          // A version-conflict raise (`40001`) would otherwise dead-letter,
          // leaving the local OCC token stale so the app regenerates the same
          // conflicting write forever (CPU storm). The RPC surfaces the current
          // server version in the error DETAIL (error.details) — read it from
          // there rather than a direct entries re-read, which the ringside
          // caller's role (assigned judge / steward / passcode) may be denied.
          // Re-throw as an OccRejectionError so the conflict handler advances
          // the token and backs off.
          // MYK9-115: containment is checked BEFORE the conflict path. RS429
          // means the server is shedding load and has asked us to stop; it
          // carries the authoritative version in DETAIL just like 40001, so the
          // token still advances — but the upload runner must pause rather than
          // retry, or the client hammers the breaker that exists to stop it.
          if (isContainmentError(error)) {
            throw new ContainmentError(
              tableName,
              mutation.rowId,
              getConflictServerVersion(error),
              parseContainmentRetryAfterMs(error)
            );
          }
          if (isVersionConflictError(error)) {
            const fresh = getConflictServerVersion(error);
            throw new OccRejectionError(
              tableName,
              mutation.rowId,
              mutation.serverVersion ?? fresh ?? 0,
              fresh
            );
          }
          throw withHttpStatus(error, status);
        }
        // The RPC returns the new integer version (or null if the function
        // signals a no-op). Surface it so the local row's OCC token stays fresh.
        const newServerVersion = typeof returned === 'number' ? returned : undefined;
        return { newServerVersion };
      }

      // Build the query: add OCC precondition when serverVersion is set so a
      // concurrent server write (trigger bumped version) causes 0-row rejection
      // rather than silently overwriting with last-write-wins.
      // Legacy queued entry edits can still contain deleted_at: null. Strip it
      // before sending so an upload racing a secretary soft-delete cannot
      // restore the row. A non-null tombstone remains an explicit write.
      const updateData = withoutRetiredColumns(
        tableName,
        tableName === 'entries' && data.deleted_at === null
          ? Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'deleted_at'))
          : data
      );
      // Address the row by the queued rowId, not payload.id: write-protected tables send
      // only the columns they may write and omit `id` (MYK9-1132).
      let updateQuery = supabase.from(tableName).update(updateData).eq('id', mutation.rowId);
      if (mutation.serverVersion !== undefined) {
        updateQuery = updateQuery.eq('version', mutation.serverVersion);
      }
      const {
        data: rows,
        error,
        status,
      } = await withTimeout(
        withQueuedAge(updateQuery.select('id, version'), mutation),
        TIMEOUT_PRESETS.standard,
        `${tableName} update`,
        signal
      );
      if (error) throw withHttpStatus(error, status);
      if (!rows || rows.length === 0) {
        let serverCheck: { version?: number } | null | undefined;
        let serverCheckError: unknown;
        if (mutation.serverVersion !== undefined) {
          // Disambiguate: OCC rejection (version advanced) vs RLS denial (version unchanged)
          // vs row deleted. One bounded re-check avoids silent permanent queue stall.
          const { data: check, error: checkError } = await withTimeout(
            supabase.from(tableName).select('version').eq('id', mutation.rowId).maybeSingle(),
            TIMEOUT_PRESETS.standard,
            `${tableName} occ-check`,
            signal
          );
          serverCheck = check as { version?: number } | null | undefined;
          serverCheckError = checkError;
        }
        throw classifyEmptyUpdateResult({
          tableName,
          rowId: mutation.rowId,
          serverVersion: mutation.serverVersion,
          serverCheck,
          serverCheckError,
        });
      }
      const newServerVersion = getReturnedServerVersion(rows as Array<{ version?: number }>);
      return { newServerVersion };
    }

    case 'DELETE': {
      const {
        data: rows,
        error,
        status,
      } = await withTimeout(
        withQueuedAge(
          supabase.from(tableName).delete().eq('id', mutation.rowId).select('id'),
          mutation
        ),
        TIMEOUT_PRESETS.standard,
        `${tableName} delete`,
        signal
      );
      if (error) throw withHttpStatus(error, status);
      // 0 rows affected means either the row was already deleted (OK,
      // idempotent) or RLS silently rejected the DELETE. We can't
      // distinguish the two, so we log a warning and let the next sync
      // determine whether the row still exists.
      if (!rows || rows.length === 0) {
        logger.warn(
          `[MutationManager] DELETE on ${tableName} for row ${mutation.rowId} affected 0 rows. ` +
            `Row may have already been deleted, or RLS policy blocked the operation.`
        );
      }
      return {};
    }

    default:
      throw new Error(`Unknown operation: ${operation}`);
  }
}
