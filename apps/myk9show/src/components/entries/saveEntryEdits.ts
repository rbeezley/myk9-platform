/**
 * The Edit Entry dialog's Save Changes body, extracted from
 * `EntryEditDialog.tsx` (MYK9-561) so that file stays under the 500-line limit
 * and so the two "did this actually change?" comparisons can be tested without
 * rendering the dialog.
 *
 * BOTH writes go through an RPC because `entries` has one UPDATE policy,
 * `entries_update`, admitting only `can_manage_show(show_id)`: the handler
 * through `update_entry_handler_for_entry_management`, the jump height through
 * `update_own_entry_jump_height` (MYK9-561). Each RPC carries its own manager
 * tier, so this is shared by the exhibitor and the secretary with no role
 * branch.
 */
import { updateEntryDetails, updateEntryHandler } from '@/services/database/entries';
import { replicatedEntriesTable } from '@/services/replication';
import { jumpHeightErrorMessage } from '@/services/database/entries/jumpHeightErrors';
import { isRemovedEntryEditStatus } from './entryEditRemoval';

/** The subset of the dialog's `EntryClass` this needs; satisfied structurally. */
export interface SavableEntryClass {
  id: string;
  jumpHeight?: string | undefined;
  handler?: string | undefined;
}

export interface EntryClassEdits {
  handler?: string | undefined;
  clearHandlerId?: boolean | undefined;
  jumpHeight?: string | undefined;
  status?: string | undefined;
}

export interface SaveEntryEditsParams {
  classes: SavableEntryClass[];
  classEdits: Record<string, EntryClassEdits>;
  /** The card-level handler, used when a class row carries none of its own. */
  fallbackHandler?: string | undefined;
  /**
   * MYK9-3139: no connection. A handler change is saved on this device and sent when the
   * connection returns. A jump height change still needs one, and says so before anything is saved.
   */
  queueWhenOffline?: boolean | undefined;
}

/**
 * Applies every changed field, row by row, and stops at the first failure.
 *
 * Returns the sentence to show, or null on success. Stopping early can leave an
 * earlier row written — hence the UNCHANGED guards below: a write that was never
 * needed must not be the one that fails.
 */
export async function saveEntryEdits(
  params: SaveEntryEditsParams
): Promise<{ error: string | null }> {
  const { classes, classEdits, fallbackHandler, queueWhenOffline } = params;

  if (queueWhenOffline) {
    const needsConnection = classes.some(classEntry => {
      const height = classEdits[classEntry.id]?.jumpHeight;
      return Boolean(height) && height !== (classEntry.jumpHeight ?? '');
    });
    if (needsConnection) return { error: 'Changing a jump height needs a connection.' };
  }

  // A grouped dog card can contain multiple entry rows, and each row may need a
  // different handler.
  for (const classEntry of classes) {
    const editedHandler = classEdits[classEntry.id]?.handler;
    const originalHandler = classEntry.handler ?? fallbackHandler ?? '';
    const clearHandlerId = classEdits[classEntry.id]?.clearHandlerId ?? false;
    if ((editedHandler !== undefined && editedHandler !== originalHandler) || clearHandlerId) {
      // MYK9-665: text corrections preserve the load-bearing handler_id link.
      //
      // Round 1 of that issue's review made it unconditional on the theory that
      // a rename should drop the now-wrong person link. Round 2 showed the
      // reasoning rested on a false premise — `entries.handler_id` is NOT
      // incidental. It is keyed by the exhibitor's own self check-in
      // (`useClassCheckInData` filters `.eq('handler_id', userId)` with no
      // owner/co-owner fallback), the at-show exhibitor queue view,
      // `entry_results_caller_context`'s "is this my entry?" predicate,
      // recoverable show access codes, the announcement push path and the
      // show-registrations read. Nulling it on a text correction would take an
      // exhibitor's own check-in page away from them.
      //
      // So the stale-link problem is solved on the READ side instead, where it
      // costs nothing: `resolveHandlerPerson` refuses to derive junior status or
      // print a registry number unless the person behind `handler_id` bears the
      // name being printed. The manager-only clear control is the explicit path
      // for removing the identity link; legacy clear requests remain safe.
      const handlerChange = {
        entryId: classEntry.id,
        handler: editedHandler ?? originalHandler,
        handlerId: null,
        clearHandlerId,
      };
      if (queueWhenOffline) {
        try {
          await replicatedEntriesTable.queueHandlerChange(handlerChange);
        } catch {
          return { error: "We couldn't save the handler on this device. Try again." };
        }
        continue;
      }
      const { error } = await updateEntryHandler(handlerChange);
      if (error) return { error: "We couldn't update the handler. Try again." };
    }
  }

  for (const classEntry of classes) {
    const edits = classEdits[classEntry.id];
    if (!edits) continue;
    // MYK9-561: compared against the ROW's height, the way the handler loop
    // compares against `originalHandler`. Re-picking the same value still
    // writes `classEdits[id].jumpHeight`, and a handler edit alone satisfies
    // the dialog's `hasChanges()`, so without this the RPC fired for a height
    // nobody changed — and on a checked-in entry that raised 42501 AFTER the
    // handler write had committed, reporting a half-saved dialog as a failure.
    //
    // MYK9-652: a row Withdrawn OR Pulled in this session has left the class,
    // so a height edited before that is not written.
    if (
      edits.jumpHeight &&
      edits.jumpHeight !== (classEntry.jumpHeight ?? '') &&
      !isRemovedEntryEditStatus(edits.status)
    ) {
      const { error } = await updateEntryDetails({
        entryId: classEntry.id,
        jumpHeight: edits.jumpHeight,
      });
      // Say WHY. The RPC's owner-tier refusals arrive as SQLSTATEs carrying the
      // row UUID — right for the log, wrong for a person to read.
      if (error) return { error: jumpHeightErrorMessage(error) };
    }
  }

  return { error: null };
}
