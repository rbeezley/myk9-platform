/**
 * The ONE delete confirmation for clubs, shows, trials, classes, entries, dogs
 * and people (CRUD standard Phase 2, docs/archive/plan-crud-standard.md).
 *
 * It always asks first, says what goes with the item (counts from the server),
 * refuses up front when the server would refuse (paid or scored work, a club
 * with shows, a person who owns dogs) and points at the allowed path, and keeps
 * Delete off while the counts are unknown. On Delete it runs the one delete
 * service (`deleteRecords`), drops the item from this device, and offers Undo
 * to the person who deleted.
 *
 * INTENT: no surface deletes without this dialog. A caller only decides WHEN to
 * open it and what to do after (navigate away, clear a selection).
 */
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ensureError } from '@myk9/core';
import { logger } from '@/services/LoggingService';
import { notifications } from '@/lib/notifications';
import { errorHelpUrl, helpLinkAction } from '@/utils/errorHelp';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { ForceDeleteOverride } from '@/components/dogs/common/ForceDeleteOverride';
import {
  alreadyDeletedToast,
  partialFailureMessage,
  UNSAVED_WORK_CHECK_FAILED,
  unsavedWorkNotice,
} from './deleteObjectCopy';
import {
  deleteRecords,
  invalidateAfterDelete,
  reconcileGoneTargets,
  type DeleteRecordsResult,
} from './deleteRecords';
import { offerUndoToast } from './deleteUndoToast';
import { DeleteObjectDialogView } from './DeleteObjectDialogView';
import { DeleteOverrideControl } from './DeleteOverrideControl';
import {
  EMPTY_OVERRIDE_INPUTS,
  overrideArmedBy,
  supportsAdminOverride,
  trimmedReason,
  type OverrideInputs,
} from './deleteOverride';
import { blockedActionFor } from './deleteBlockedAction';
import { useDeletePreview } from './useDeletePreview';
import { useUnsavedWork, type UnsavedWorkState } from './useUnsavedWork';
import type { DeleteObjectKind, DeleteTarget } from './deleteTypes';
import { deleteGuardMessage } from './deleteErrors';

export interface DeleteObjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: DeleteObjectKind;
  targets: readonly DeleteTarget[];
  /**
   * After the delete: at least one item is gone (deleted now, or already
   * deleted elsewhere). Navigate away or clear a selection here.
   */
  onDeleted?: ((result: DeleteRecordsResult) => void) | undefined;
  /** After Undo brought items back. */
  onRestored?: ((restored: DeleteTarget[]) => void) | undefined;
  /** Delete was pressed and the server call is starting. */
  onDeleteStart?: (() => void) | undefined;
  /** Nothing was deleted (refused or failed); the dialog stays open with the reason. */
  onDeleteFailed?: (() => void) | undefined;
  /** A caller with an enclosing panel can close it after the recovery link is used. */
  onBlockedAction?: (() => void) | undefined;
}

export function DeleteObjectDialog({
  open,
  onOpenChange,
  kind,
  targets,
  onDeleted,
  onRestored,
  onDeleteStart,
  onDeleteFailed,
  onBlockedAction,
}: DeleteObjectDialogProps) {
  const queryClient = useQueryClient();
  const { hasRole } = useAuthContext();
  const ids = targets.map(target => target.id);
  const { state, perItem, goneIds, retry } = useDeletePreview(kind, ids, open);
  const unsaved = useUnsavedWork(open);
  // An item the preview found already gone (P0002) is shown as such and left out
  // of the counts and the delete. Opening the dialog changes nothing: it is
  // reconciled on this device only when the user confirms.
  const goneSet = new Set(goneIds);
  const liveTargets = targets.filter(target => !goneSet.has(target.id));
  const goneTargets = targets.filter(target => goneSet.has(target.id));
  const livePerItem = perItem.filter((_, index) => !goneSet.has(ids[index] ?? ''));
  // In flight from the click, through the unsaved-work recheck, to the server
  // answer. The ref is the synchronous latch (a second click cannot start another
  // run before state commits); the state drives Keep it / Delete / dismissal off.
  const [isDeleting, setIsDeleting] = useState(false);
  const inFlightRef = useRef(false);
  // True only while mounted AND open; false once the dialog is gone or closed.
  const mountedRef = useRef(open);
  useEffect(() => {
    mountedRef.current = open;
    return () => {
      mountedRef.current = false;
    };
  }, [open]);
  // One value, so a help link can never outlive the sentence it explains.
  const [refusal, setRefusal] = useState<{ message: string; helpUrl: string | null } | null>(null);
  // Re-arms by mounting: callers render this only while open, so every open
  // starts unticked (same rule as DeleteDogDialog, MYK9-600).
  const [overrideArmed, setOverrideArmed] = useState(false);

  // The dog keeps its checkbox override (force_delete_dog, MYK9-596). A show,
  // trial or class offers a typed-confirmation override (MYK9-1596), only to a
  // site admin, for ONE object, and only once the server says it is blocked.
  // Entries and everything else point at Withdraw / Pull instead.
  const [overrideInputs, setOverrideInputs] = useState<OverrideInputs>(EMPTY_OVERRIDE_INPUTS);
  const overrideTarget = liveTargets.length === 1 ? liveTargets[0] : undefined;
  const blockedPreview =
    state.status === 'ready' && state.preview.blocking > 0 ? state.preview : undefined;
  // The role is read only where an override could appear, as before MYK9-1596.
  const allowDogOverride = kind === 'dog' && hasRole(UserRole.SITE_ADMIN);
  const adminOverride =
    supportsAdminOverride(kind) && overrideTarget && blockedPreview && hasRole(UserRole.SITE_ADMIN)
      ? { target: overrideTarget, preview: blockedPreview }
      : undefined;
  const adminOverrideArmed =
    adminOverride !== undefined &&
    overrideArmedBy(overrideInputs, adminOverride.target.name, adminOverride.preview);
  const armed = allowDogOverride ? overrideArmed : adminOverrideArmed;

  const close = () => {
    setRefusal(null);
    onOpenChange(false);
  };

  const unsavedMessage = (current: UnsavedWorkState): string | null =>
    current.status === 'unsaved'
      ? unsavedWorkNotice(current.total, current.failed)
      : current.status === 'error'
        ? UNSAVED_WORK_CHECK_FAILED
        : null;

  const handleConfirm = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsDeleting(true);
    setRefusal(null);
    // Looked at again now, not trusted from when the dialog opened: work may
    // have been queued since, and a delete would purge it.
    const fresh = await unsaved.recheck();
    // Closed or unmounted while looking: nothing the user can still see asked for this.
    if (!mountedRef.current) {
      inFlightRef.current = false;
      return;
    }
    const blockedMessage = unsavedMessage(fresh);
    if (blockedMessage) {
      inFlightRef.current = false;
      setIsDeleting(false);
      setRefusal({ message: blockedMessage, helpUrl: null });
      onDeleteFailed?.();
      return;
    }
    onDeleteStart?.();
    let result: DeleteRecordsResult;
    try {
      result = await deleteRecords(
        kind,
        liveTargets,
        adminOverride && adminOverrideArmed
          ? { override: true, reason: trimmedReason(overrideInputs.reason) }
          : { override: allowDogOverride && overrideArmed }
      );
      // The preview's already-gone items leave this device now, unless they are
      // still saving (then they are refused like any other delete, not purged).
      const reconciled = await reconcileGoneTargets(kind, goneTargets);
      result = {
        ...result,
        alreadyGone: [...reconciled.reconciled, ...result.alreadyGone],
        failed: [...result.failed, ...reconciled.failed],
      };
    } catch (error) {
      // deleteRecords maps every failure itself; this is only a guard.
      inFlightRef.current = false;
      setIsDeleting(false);
      logger.error(
        'Delete guard caught an unmapped failure',
        'delete',
        { kind, count: targets.length, code: (error as { code?: unknown } | null)?.code },
        ensureError(error)
      );
      setRefusal({
        message: deleteGuardMessage(kind, targets.length, error),
        helpUrl: targets.length > 1 ? null : (errorHelpUrl(error) ?? null),
      });
      onDeleteFailed?.();
      return;
    }
    inFlightRef.current = false;
    setIsDeleting(false);
    invalidateAfterDelete(queryClient, kind);

    const gone = result.deleted.length + result.alreadyGone.length;
    if (gone === 0) {
      // Nothing went: stay open and say why, where the user is looking. In a bulk
      // delete, name the item the reason is about.
      const first = result.failed[0];
      setRefusal(
        first
          ? {
              message:
                targets.length > 1 ? `${first.target.name}: ${first.message}` : first.message,
              helpUrl: first.helpUrl ?? null,
            }
          : null
      );
      onDeleteFailed?.();
      return;
    }

    if (result.deleted.length === 0)
      notifications.info(alreadyDeletedToast(kind, result.alreadyGone));
    offerUndoToast({
      kind,
      deleted: result.deleted,
      deletedAt: result.deletedAt,
      queryClient,
      onRestored,
    });
    if (result.failed.length > 0) {
      notifications.error(partialFailureMessage(kind, result.failed.length, targets.length), {
        description: result.failed[0]?.message,
        ...(result.failed[0]?.helpUrl ? { action: helpLinkAction(result.failed[0].helpUrl) } : {}),
      });
    }
    close();
    onDeleted?.(result);
  };

  return (
    <DeleteObjectDialogView
      open={open}
      onCancel={close}
      onConfirm={() => void handleConfirm()}
      kind={kind}
      targets={liveTargets.length === 0 ? targets : liveTargets}
      alreadyGoneTargets={goneTargets}
      previewState={state}
      perItem={livePerItem}
      onRetry={retry}
      unsavedWork={unsaved.state}
      onRecheckUnsaved={() => void unsaved.recheck()}
      isDeleting={isDeleting}
      errorMessage={refusal?.message ?? null}
      errorHelpUrl={refusal?.helpUrl ?? null}
      blockedAction={blockedActionFor(kind, liveTargets, blockedPreview)}
      onBlockedAction={onBlockedAction}
      overrideArmed={armed}
      {...(allowDogOverride
        ? {
            overrideControl: (
              <ForceDeleteOverride
                checked={overrideArmed}
                onCheckedChange={setOverrideArmed}
                disabled={isDeleting}
              />
            ),
          }
        : adminOverride
          ? {
              overrideControl: (
                <DeleteOverrideControl
                  kind={kind}
                  targetName={adminOverride.target.name}
                  preview={adminOverride.preview}
                  inputs={overrideInputs}
                  onChange={setOverrideInputs}
                  disabled={isDeleting}
                />
              ),
            }
          : {})}
    />
  );
}

export default DeleteObjectDialog;
