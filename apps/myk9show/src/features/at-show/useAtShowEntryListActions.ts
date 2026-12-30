/**
 * Phase 1a — myK9Show host implementation of ringside's `EntryListActions`
 * (the 8-method entry-mutation bag the ringside EntryList page consumes).
 *
 * Modeled on myK9Q's `useEntryListActions` (pattern, not copy). myK9Show
 * carries the show-day flow in the dedicated `check_in_status` column, so all
 * status mutations write through the shared replicated check-in status writer
 * — offline-first, queued for sync.
 *
 * Real vs stub (per the Phase 1a service-layer audit + DB checks):
 *  - status change / toggle in-ring / mark in-ring / mark completed / batch →
 *    REAL (write check-in status).
 *  - reset score → REAL: clears the score fields (and a `completed` check-in
 *    status) in one replicated write, routed through `ringside_update_entry`.
 */

import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CHECK_IN_NOT_SAVED_MESSAGE } from '@/services/show-day/checkInCopy';
import type { EntryListActions, EntryStatusCheckIn } from '@myk9/ringside';
import type { EntryStatus } from '@myk9/core';
import { logger } from '@/utils/logger';
import { SelfCheckinRefusedError, isSelfCheckinRefusal } from './entryStatusAccess';
import { useUnsentWork } from '@/hooks/useUnsentWork';
import {
  isStaleCheckIn,
  updateReplicatedCheckInStatus,
  updateSelfCheckInStatus,
  type CheckInWriter,
} from '@/services/show-day/checkInStatus';
import { clearEntryScore } from './clearEntryScore';

export interface UseAtShowEntryListActionsDeps {
  /** Refresh callback from the data hook; awaited after a successful mutation. */
  refresh: (forceSync?: boolean) => Promise<void>;
  /**
   * Which authorization path check-in writes take. Staff (admin / judge /
   * steward) use the `'replicated'` writer (`ringside_update_entry`, authorized
   * by staff role). An exhibitor-role account — including an admin who entered
   * an exhibitor passcode — must use `'self-checkin-rpc'` (`self_checkin_entry`,
   * authorized by dog ownership), because the replicated path's RLS admits only
   * managers/judges/stewards and would silently reject an exhibitor's write on
   * sync. Defaults to `'replicated'` to preserve staff behavior.
   */
  writer?: CheckInWriter | undefined;
}

/**
 * Write a check-in status to an entry through the writer that matches the
 * caller's authority. Exhibitor self-check-in is online-only by design (the
 * `self_checkin_entry` RPC has no offline queue), consistent with every other
 * exhibitor self-check-in surface.
 *
 * Coupling note: the `'self-checkin-rpc'` path only accepts the ownership-
 * allowed statuses (`checked-in | conflict | pulled | at-gate | no-status`).
 * The `in-ring` / `completed` statuses emitted by handleMark{InRing,Completed}
 * are staff-only — `self_checkin_entry` RAISEs on them.
 * That's unreachable for exhibitors today (`canScore=false` hides those
 * affordances), and if it ever leaks the RPC fails loud → `hasError`, never a
 * silent stuck optimistic update (the exact regression this writer-branch fixed).
 */
async function writeCheckInStatus(
  entryId: string,
  status: EntryStatus,
  writer: CheckInWriter
): Promise<number | undefined> {
  if (writer === 'self-checkin-rpc') {
    try {
      return await updateSelfCheckInStatus(entryId, status);
    } catch (error) {
      // Only the write's own refusal is an answer; any other error is a failed save.
      throw isSelfCheckinRefusal(error) ? new SelfCheckinRefusedError(error) : error;
    }
  }
  await updateReplicatedCheckInStatus(entryId, status);
  return undefined;
}

export function useAtShowEntryListActions(deps: UseAtShowEntryListActionsDeps): EntryListActions & {
  writer: CheckInWriter;
  handleUndoPull: (
    entryId: string,
    prior: EntryStatusCheckIn,
    pullVersion?: number
  ) => Promise<void>;
  /** The `entries.version` the exhibitor's latest write to this entry produced, if any. */
  lastWriteVersion: (entryId: string) => number | undefined;
} {
  const { refresh } = deps;
  const writer: CheckInWriter = deps.writer ?? 'replicated';
  const [isSyncing, setIsSyncing] = useState(false);
  const [hasError, setHasError] = useState(false);
  // Real count of unsent work, waiting or refused, in scores (MYK9-2011): powers the
  // header's "Not sent yet" signal so a judge can tell whether it's safe to close the iPad.
  const pendingCount = useUnsentWork().total;
  // Tracks concurrent in-flight mutations so `isSyncing` only clears when the
  // last one settles (useState lags within a sync burst).
  const inFlight = useRef(0);
  // The version each exhibitor write produced, so a Pull's Undo can name the Pull it undoes.
  const writeVersions = useRef(new Map<string, number>());

  const runMutation = useCallback(async (fn: () => Promise<void>): Promise<void> => {
    inFlight.current += 1;
    setIsSyncing(true);
    try {
      await fn();
      setHasError(false);
    } catch (error) {
      // A refusal by `self_checkin_entry` is an answer, not a failure to send: the change is not
      // queued and nothing is waiting to sync, so it must not light the "could not be sent" pill.
      // The caller words the refusal for the exhibitor (MYK9-1807).
      // A stale Undo refused by its own version (MYK9-1911) is the same kind of answer.
      if (!(error instanceof SelfCheckinRefusedError) && !isStaleCheckIn(error)) setHasError(true);
      logger.error('[at-show] entry mutation failed', 'at-show', { error: String(error) });
      throw error;
    } finally {
      inFlight.current -= 1;
      if (inFlight.current === 0) setIsSyncing(false);
    }
  }, []);

  // The write is stored by now: a failed re-read must not reject the mutation, or the screen
  // puts the old status back (MYK9-3792).
  const rereadAfterSave = useCallback(async (): Promise<void> => {
    try {
      await refresh();
    } catch (error) {
      logger.warn('[at-show] refresh after a saved change failed', 'at-show', {
        error: String(error),
      });
    }
  }, [refresh]);

  const handleStatusChange = useCallback<EntryListActions['handleStatusChange']>(
    async (entryId, newStatus) => {
      await runMutation(async () => {
        let version: number | undefined;
        try {
          version = await writeCheckInStatus(entryId, newStatus, writer);
        } catch (error) {
          // A refusal is an answer the caller words; anything else is a save that did not happen.
          if (!(error instanceof SelfCheckinRefusedError)) toast.error(CHECK_IN_NOT_SAVED_MESSAGE);
          throw error;
        }
        if (version === undefined) writeVersions.current.delete(entryId);
        else writeVersions.current.set(entryId, version);
        await rereadAfterSave();
      });
    },
    [runMutation, rereadAfterSave, writer]
  );
  const lastWriteVersion = useCallback((entryId: string) => writeVersions.current.get(entryId), []);

  // MYK9-1911: an exhibitor's Pull Undo expects the dog to still be pulled by the exhibitor, so a
  // replay after a newer status refuses instead of overwriting it. Staff Undo (replicated writer)
  // is guarded client-side and goes through the ordinary path. A refusal rethrows; the status-change
  // handler owns showing the server's newer status (rollback, then a forced sync).
  const handleUndoPull = useCallback(
    async (entryId: string, prior: EntryStatusCheckIn, pullVersion?: number): Promise<void> => {
      if (writer !== 'self-checkin-rpc') return handleStatusChange(entryId, prior);
      await runMutation(async () => {
        try {
          await updateSelfCheckInStatus(entryId, prior, {
            status: 'pulled',
            pullSource: 'exhibitor',
            ...(pullVersion !== undefined && { version: pullVersion }),
          });
        } catch (error) {
          // The write's own answers (stale, or not allowed) are not send failures; keep the stale
          // error itself so the handler's Undo notice still recognises it.
          if (isStaleCheckIn(error)) throw error;
          if (isSelfCheckinRefusal(error)) throw new SelfCheckinRefusedError(error);
          toast.error(CHECK_IN_NOT_SAVED_MESSAGE);
          throw error;
        }
        await rereadAfterSave();
      });
    },
    [writer, handleStatusChange, runMutation, rereadAfterSave]
  );

  const handleMarkInRing = useCallback<EntryListActions['handleMarkInRing']>(
    async entryId => {
      await runMutation(async () => {
        await writeCheckInStatus(entryId, 'in-ring', writer);
        await rereadAfterSave();
      });
    },
    [runMutation, rereadAfterSave, writer]
  );

  const handleMarkCompleted = useCallback<EntryListActions['handleMarkCompleted']>(
    async entryId => {
      await runMutation(async () => {
        await writeCheckInStatus(entryId, 'completed', writer);
        await rereadAfterSave();
      });
    },
    [runMutation, rereadAfterSave, writer]
  );

  const handleResetScore = useCallback<EntryListActions['handleResetScore']>(
    async entryId => {
      // The same clear Show Desk's Undo of Mark absent uses (clearEntryScore).
      await runMutation(async () => {
        await clearEntryScore(entryId);
        await rereadAfterSave();
      });
    },
    [runMutation, rereadAfterSave]
  );

  return {
    handleStatusChange,
    handleUndoPull,
    lastWriteVersion,
    handleResetScore,
    handleMarkInRing,
    handleMarkCompleted,
    isSyncing,
    hasError,
    pendingCount,
    // Lets a caller tell which authority wrote, e.g. whether Undo can restore a staff-set status.
    writer,
  };
}
