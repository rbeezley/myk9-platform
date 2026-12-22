/**
 * The dialog cluster My Shows can open: check-in, edit, receipt, and the Add
 * Dog wizard — their state and the transitions that close them.
 *
 * Extracted from `index.tsx` (MYK9-217). This hook owns state only; where the
 * dialogs are RENDERED is a separate constraint the page still carries (they
 * must stay siblings of the page body — see `MyEntriesDialogGroup`).
 *
 * @module MyEntriesPage/modules/useMyEntriesDialogs
 */

import { isStaleCheckIn, type ExpectedCheckIn } from '@/services/show-day/checkInStatus';
import { OFFLINE_CHECK_IN } from './myShowsCopy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { showUndoToast } from '@/lib/undoToast';

import type { CheckInStatus } from '@/types/check-in-types';

import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import type {
  CheckInDialogState,
  EditDialogState,
  EntryClass,
  LeaveClassDialogState,
  LeaveClassTarget,
  MyEntry,
  ReceiptDialogState,
} from './my-entries-types';
import { SELF_RESTORABLE } from '@/features/at-show/offerPullUndo';
import { registerPull, undoPullIfCurrent } from '@/features/at-show/pullUndoGuard';
import type { ShowMoneyKind } from './showMoneyState';

const CLOSED_CHECK_IN: CheckInDialogState = { open: false, entry: null, classEntry: null };
const CLOSED_EDIT: EditDialogState = { open: false, entry: null };
const CLOSED_RECEIPT: ReceiptDialogState = { open: false, entry: null };
const CLOSED_LEAVE_CLASS: LeaveClassDialogState = { open: false, target: null };

export interface UseMyEntriesDialogsOptions {
  updateEntryCheckIn: (
    entryId: string,
    classId: string,
    status: CheckInStatus,
    notes?: string,
    expected?: ExpectedCheckIn
  ) => Promise<number | undefined | void>;
  refreshEntries: () => Promise<void>;
}

export interface UseMyEntriesDialogsResult {
  checkInDialog: CheckInDialogState;
  editDialog: EditDialogState;
  receiptDialog: ReceiptDialogState;
  leaveClassDialog: LeaveClassDialogState;
  addDogOpen: boolean;
  /** Card handlers — stable identities, so the memoized card list does not
   *  re-render every card when an unrelated dialog opens. */
  openCheckIn: (entry: MyEntry, classEntry: EntryClass) => void;
  /**
   * The dog card's day-gated batch check-in: one `updateEntryCheckIn` per
   * target class, sequentially, stopping at the first failure. Resolves true when every class
   * went through, so the Today panel can say how far a half-finished batch got.
   */
  checkInClassesForDay: (dog: MyShowDog, classes: MyShowClass[]) => Promise<boolean>;
  /**
   * Edit one order. A show with several editable orders passes them all and
   * the dialog opens on a picker first (design D9); an array of one behaves
   * exactly like the single order it holds.
   */
  openEdit: (target: MyEntry | MyEntry[]) => void;
  /** Same two shapes as `openEdit`: one order opens its receipt directly. */
  openReceipt: (target: MyEntry | MyEntry[], moneyKind: ShowMoneyKind) => void;
  /**
   * Leave ONE class, from the row that owns it (MYK9-631 AC3). Takes the class
   * itself, not an order: routing this through an order is what put the order
   * picker in front of a withdrawal.
   */
  openLeaveClass: (target: LeaveClassTarget) => void;
  openAddDog: () => void;
  closeCheckIn: () => void;
  closeEdit: () => void;
  closeReceipt: () => void;
  closeLeaveClass: () => void;
  closeAddDog: () => void;
  submitCheckInStatus: (status: CheckInStatus, notes?: string) => Promise<void>;
  entryUpdated: () => Promise<void>;
}

/**
 * One resolution rule for both order-scoped dialogs, so "a list of one is just
 * that one" can never be true of receipts and false of edit. An empty list
 * opens nothing: there is no order to act on, and an empty picker would be a
 * dead end.
 */
function applyOpen<T extends { open: boolean; entry: MyEntry | null; orders?: MyEntry[] }>(
  target: MyEntry | MyEntry[],
  setState: (next: T) => void,
  // Extra state this dialog carries beyond the shared shape (the receipt
  // dialog's money kind). Typed loosely because `T`'s own fields are what the
  // caller's `setState` validates.
  extra?: Record<string, unknown>
): void {
  if (!Array.isArray(target)) {
    setState({ open: true, entry: target, ...extra } as T);
    return;
  }
  if (target.length === 0) return;
  if (target.length === 1) {
    setState({ open: true, entry: target[0], ...extra } as T);
    return;
  }
  setState({ open: true, entry: null, orders: target, ...extra } as T);
}

export function useMyEntriesDialogs({
  updateEntryCheckIn,
  refreshEntries,
}: UseMyEntriesDialogsOptions): UseMyEntriesDialogsResult {
  const [checkInDialog, setCheckInDialog] = useState<CheckInDialogState>(CLOSED_CHECK_IN);
  const [editDialog, setEditDialog] = useState<EditDialogState>(CLOSED_EDIT);
  const [receiptDialog, setReceiptDialog] = useState<ReceiptDialogState>(CLOSED_RECEIPT);
  const [leaveClassDialog, setLeaveClassDialog] =
    useState<LeaveClassDialogState>(CLOSED_LEAVE_CLASS);
  const [addDogOpen, setAddDogOpen] = useState(false);

  // Undo runs after the dialog and its snapshot are gone, so it reads the current updater.
  const updateEntryCheckInRef = useRef(updateEntryCheckIn);
  useEffect(() => {
    updateEntryCheckInRef.current = updateEntryCheckIn;
  }, [updateEntryCheckIn]);

  const openCheckIn = useCallback((entry: MyEntry, classEntry: EntryClass) => {
    setCheckInDialog({ open: true, entry, classEntry });
  }, []);
  const openEdit = useCallback(
    (target: MyEntry | MyEntry[]) => applyOpen(target, setEditDialog),
    []
  );
  const openReceipt = useCallback(
    (target: MyEntry | MyEntry[], moneyKind: ShowMoneyKind) =>
      applyOpen(target, setReceiptDialog, { moneyKind }),
    []
  );
  const openLeaveClass = useCallback(
    (target: LeaveClassTarget) => setLeaveClassDialog({ open: true, target }),
    []
  );
  const openAddDog = useCallback(() => setAddDogOpen(true), []);

  const closeCheckIn = useCallback(() => setCheckInDialog(CLOSED_CHECK_IN), []);
  const closeEdit = useCallback(() => setEditDialog(CLOSED_EDIT), []);
  const closeReceipt = useCallback(() => setReceiptDialog(CLOSED_RECEIPT), []);
  const closeLeaveClass = useCallback(() => setLeaveClassDialog(CLOSED_LEAVE_CLASS), []);
  const closeAddDog = useCallback(() => setAddDogOpen(false), []);

  // INTENT: a rejection here must reach CheckInStatusDialog. The dialog awaits
  // this handler and treats "resolved" as "saved" — it closes itself and only
  // renders its error Alert when the promise rejects. Swallowing the throw made
  // a failed check-in indistinguishable from a successful one: the dialog shut
  // cleanly while `updateEntryCheckIn` reverted the optimistic status, so an
  // exhibitor walked away believing their dog was checked in. Do not reintroduce
  // a catch here; the hook logs and rethrows precisely so this caller can let
  // the failure surface where the exhibitor took the action.
  const submitCheckInStatus = useCallback(
    async (status: CheckInStatus, notes?: string) => {
      const { entry, classEntry } = checkInDialog;
      if (!entry || !classEntry) return;

      // Captured before the write, so Undo can put back exactly what the dog had.
      const priorStatus: CheckInStatus = classEntry.checkInStatus || 'no-status';
      // The version this Pull produced: its Undo is refused if anything wrote the entry since.
      const pullVersion = await updateEntryCheckIn(entry.id, classEntry.id, status, notes);
      setCheckInDialog(CLOSED_CHECK_IN);
      // `self_checkin_entry` refuses staff-set statuses (come-to-gate, in-ring, completed),
      // so Undo is offered only when the exhibitor's write path can restore the prior one.
      if (status === 'pulled' && SELF_RESTORABLE.has(priorStatus)) {
        const token = registerPull(classEntry.id);
        showUndoToast({
          message: `${entry.dogName} pulled from ${classEntry.name}`,
          onUndo: () => {
            // Same write path as the Pulled itself, and only while this Pull is still current.
            void undoPullIfCurrent({
              entryId: classEntry.id,
              token,
              callName: entry.dogName,
              replicaMayLag: true,
              restore: () =>
                updateEntryCheckInRef
                  .current(entry.id, classEntry.id, priorStatus, undefined, {
                    status: 'pulled',
                    pullSource: 'exhibitor',
                    ...(typeof pullVersion === 'number' && { version: pullVersion }),
                  })
                  .catch(async error => {
                    // A superseded Undo gets the guard's own notice, not a retry prompt. The
                    // failed write rolled the card back to Pulled; re-read so it shows the
                    // status that actually superseded the Pull.
                    if (isStaleCheckIn(error)) {
                      await refreshEntries().catch(() => undefined);
                      throw error;
                    }
                    toast.error(`We could not undo that. Please try again.`);
                  }),
            });
          },
        });
      }
    },
    [checkInDialog, updateEntryCheckIn, refreshEntries]
  );

  // INTENT: single write path. This is a LOOP over the same
  // `updateEntryCheckIn` the per-class dialog calls — never a bulk RPC and
  // never a second optimistic-update implementation. Sequential, not
  // `Promise.all`, so each class's optimistic update and its revert behave
  // exactly as the single-class path does. A failure STOPS the loop: the
  // classes already written stay checked in and show their own real state, so
  // the exhibitor can simply tap again and the re-derived targets skip them.
  // `updateEntryCheckIn` logs and reverts but does not tell anyone, and the
  // batch has no dialog to surface the rejection in, so the toast lives here.
  const checkInClassesForDay = useCallback(
    async (dog: MyShowDog, classes: MyShowClass[]) => {
      try {
        for (const cls of classes) {
          await updateEntryCheckIn(cls.orderId, cls.id, 'checked-in');
        }
        return true;
      } catch (error) {
        toast.error(
          error instanceof Error && error.message === OFFLINE_CHECK_IN
            ? OFFLINE_CHECK_IN
            : `We could not check ${dog.dogName} in. Please try again.`
        );
        return false;
      }
    },
    [updateEntryCheckIn]
  );

  // Closes BOTH order-scoped writers: the sheet, and the card row's leave
  // dialog. A row that has just been withdrawn must not still have a dialog
  // open over the list it just changed.
  const entryUpdated = useCallback(async () => {
    await refreshEntries();
    setEditDialog(CLOSED_EDIT);
    setLeaveClassDialog(CLOSED_LEAVE_CLASS);
  }, [refreshEntries]);

  return {
    checkInDialog,
    editDialog,
    receiptDialog,
    leaveClassDialog,
    addDogOpen,
    openCheckIn,
    checkInClassesForDay,
    openEdit,
    openReceipt,
    openLeaveClass,
    openAddDog,
    closeCheckIn,
    closeEdit,
    closeReceipt,
    closeLeaveClass,
    closeAddDog,
    submitCheckInStatus,
    entryUpdated,
  };
}
