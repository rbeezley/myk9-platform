import { useCallback, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { toast } from 'sonner';
import type { EntryStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { CheckInStatus } from '@myk9/core';
import { getClosedShowStatusBlock } from '@/features/show-map/closedShowEntryBlock';
import { changeSecretaryEntryStatus } from '@/services/secretary/entry-workflow';
import {
  executeStatusUndo,
  executeBulkStatusUndo,
  buildStatusUndoToastMessage,
  buildBulkStatusUndoToastMessage,
  type StatusUndoAdapters,
  type BulkStatusUndoItem,
} from '@/services/database/entries/statusUndo';

interface UseEntryStatusUndoProps {
  /** Freshest local entries snapshot — supersession reads through this, not a captured render. */
  entriesRef: MutableRefObject<EntryManagementEntry[]>;
  setEntries: React.Dispatch<React.SetStateAction<EntryManagementEntry[]>>;
  userId?: string | undefined;
  /** The show is closed (MYK9-2622): an undo that puts a dog back to expected is refused with the reason. */
  isShowClosed?: boolean | undefined;
}

interface UseEntryStatusUndoResult {
  /** Revert a single entry's status change, with a supersession guard + honest toast. */
  runSingleUndo: (
    entryId: string,
    priorStatus: EntryStatus,
    producedStatus: EntryStatus,
    priorCheckInStatus?: CheckInStatus
  ) => Promise<void>;
  /** Revert a succeeded bulk subset item-by-item, each with its own supersession guard. */
  runBulkUndo: (
    succeeded: EntryManagementEntry[],
    priorById: Map<string, EntryStatus>,
    producedStatus: EntryStatus
  ) => Promise<void>;
}

/**
 * Undo wiring for secretary entry-status changes (design.md decision D6). Kept in
 * its own hook so the forward-change orchestration in useEntryManagementActions
 * stays readable — this owns only the adapters and the result-toast dispatch.
 */
export function useEntryStatusUndo({
  entriesRef,
  setEntries,
  userId,
  isShowClosed,
}: UseEntryStatusUndoProps): UseEntryStatusUndoResult {
  // A ref, not a dependency: an Undo toast created before the close still reads the live flag.
  const isShowClosedRef = useRef(isShowClosed);
  useEffect(() => {
    isShowClosedRef.current = isShowClosed;
  }, [isShowClosed]);

  const adapters = useMemo<StatusUndoAdapters>(
    () => ({
      getCurrentEntry: entryId => entriesRef.current.find(e => e.id === entryId),
      isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
      changeSecretaryStatus: changeSecretaryEntryStatus,
      patchEntries: setEntries,
      ...(userId ? { userId } : {}),
    }),
    [entriesRef, setEntries, userId]
  );

  const runSingleUndo = useCallback(
    async (
      entryId: string,
      priorStatus: EntryStatus,
      producedStatus: EntryStatus,
      priorCheckInStatus?: CheckInStatus
    ) => {
      const block = getClosedShowStatusBlock(isShowClosedRef.current, priorStatus);
      if (block) {
        toast.error(`${block} Not undone.`);
        return;
      }
      const outcome = await executeStatusUndo(
        { entryId, priorStatus, producedStatus, priorCheckInStatus },
        adapters
      );
      const { kind, message } = buildStatusUndoToastMessage(outcome);
      toast[kind](message);
    },
    [adapters]
  );

  const runBulkUndo = useCallback(
    async (
      succeeded: EntryManagementEntry[],
      priorById: Map<string, EntryStatus>,
      producedStatus: EntryStatus
    ) => {
      const reasons = new Set<string>();
      let refused = 0;
      const items = succeeded.reduce<BulkStatusUndoItem[]>((acc, entry) => {
        const priorStatus = priorById.get(entry.id);
        if (priorStatus === undefined) return acc;
        const block = getClosedShowStatusBlock(isShowClosedRef.current, priorStatus);
        if (block) {
          refused++;
          reasons.add(block);
        } else acc.push({ entryId: entry.id, priorStatus });
        return acc;
      }, []);
      // One toast with the count; both reasons when both kinds were refused (MYK9-2622).
      const refusedNote = `${refused} not undone: ${[...reasons].join(' ')}`;
      if (items.length === 0) {
        if (refused > 0) toast.error(refusedNote);
        return;
      }
      const result = await executeBulkStatusUndo(items, producedStatus, adapters);
      const { kind, message } = buildBulkStatusUndoToastMessage(result);
      if (refused > 0) toast.error(`${message}. ${refusedNote}`);
      else toast[kind](message);
    },
    [adapters]
  );

  return { runSingleUndo, runBulkUndo };
}
