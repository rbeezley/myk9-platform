import {
  promptTokenOf,
  type ConflictPromptToken,
  type ReplicatedTable,
  type ReplicationConflictEventDetail,
} from '@myk9/replication';
import { toast } from 'sonner';
import { CONFLICT_SETTLED_EVENT } from '@/features/replication-conflicts/conflictEvents';
import { entryConflictCopy } from '@/lib/entryConflictCopy';
import {
  CONFLICT_CHANGED_WHILE_CHOOSING,
  CONFLICT_KEEP_LOCAL_LABEL,
  CONFLICT_TAKE_REMOTE_LABEL,
  CONFLICT_TOAST_DESCRIPTION,
  CONFLICT_TOAST_TITLE,
} from '@/lib/offlineCopy';
import { logger } from '@/services/LoggingService';
import { keepMyChange, keepOtherChange, type ConflictChoiceQueue } from './conflictChoices';
import { runChoice } from './noticeBusy';
import { ToastButton } from './ToastButton';

type ConflictTable = Pick<
  ReplicatedTable<{ id: string }>,
  'resolveReplicationConflict' | 'getConflictedRows'
>;

export interface ConflictNoticeDeps {
  tableFor: (tableName: string) => ConflictTable | undefined;
  queue: ConflictChoiceQueue;
}

// The header's count of held conflicts re-reads after the saved choice, not before it lands.
const announceConflictSettled = () => window.dispatchEvent(new CustomEvent(CONFLICT_SETTLED_EVENT));

/** The prompt each open notice shows, so a choice closes only the notice it answered. */
const shownPrompts = new Map<string, ConflictPromptToken>();

const sameToken = (a: ConflictPromptToken | undefined, b: ConflictPromptToken) =>
  a !== undefined &&
  a.localVersion === b.localVersion &&
  a.detectedAt === b.detectedAt &&
  a.remoteServerVersion === b.remoteServerVersion;

function closeNotice(noticeId: string) {
  shownPrompts.delete(noticeId);
  toast.dismiss(noticeId);
}

function copyFor(detail: ReplicationConflictEventDetail) {
  // MYK9-2010: a dog's conflict names the dog and shows both scores on the notice and buttons.
  if (detail.tableName === 'entries') {
    return entryConflictCopy(
      (detail.localData ?? {}) as Record<string, unknown>,
      (detail.remoteData ?? {}) as Record<string, unknown>,
      detail.fields
    );
  }
  return {
    title: CONFLICT_TOAST_TITLE,
    description: CONFLICT_TOAST_DESCRIPTION,
    takeRemoteLabel: CONFLICT_TAKE_REMOTE_LABEL,
    keepLocalLabel: CONFLICT_KEEP_LOCAL_LABEL,
  };
}

/**
 * Show (or update in place) the one notice for a row in conflict (MYK9-1995, MYK9-2357). The
 * notice is keyed by table and row, so every raise for a row, the sync's, the sign-in replay's
 * or a local edit's, lands on the same notice. It stays open while a choice runs (both buttons
 * off), and closes only when the choice was saved for the prompt it showed. A refused choice
 * (the row changed while the person chose) shows the row's current prompt instead.
 */
export function showConflictNotice(
  detail: ReplicationConflictEventDetail,
  deps: ConflictNoticeDeps
): void {
  const noticeId = `conflict:${detail.tableName}:${detail.rowId}`;
  const shown = promptTokenOf(detail);
  shownPrompts.set(noticeId, shown);
  const table = deps.tableFor(detail.tableName);

  const showCurrent = async () => {
    const current = table
      ? (await table.getConflictedRows()).find(prompt => prompt.rowId === detail.rowId)
      : undefined;
    if (current) showConflictNotice(current, deps);
    else closeNotice(noticeId);
  };

  const choose = (decide: (resolvingTable: ConflictTable) => Promise<boolean>) =>
    void runChoice(noticeId, async () => {
      try {
        // A table this app does not replicate has no choice to save.
        if (!table || (await decide(table))) {
          // A newer prompt for this row that arrived meanwhile stays open.
          if (sameToken(shownPrompts.get(noticeId), shown)) closeNotice(noticeId);
          return;
        }
        toast.info(CONFLICT_CHANGED_WHILE_CHOOSING, { id: `${noticeId}:changed` });
        await showCurrent();
      } catch (err) {
        // Nothing was saved: the choice is one transaction. Ask again from what is stored now.
        logger.warn('Saving the conflict choice failed', 'replication', { err });
        await showCurrent().catch(() => undefined);
      } finally {
        announceConflictSettled();
      }
    });

  logger.warn('Replication conflict detected', 'replication', {
    tableName: detail.tableName,
    rowId: detail.rowId,
    fields: detail.fields,
  });

  const copy = copyFor(detail);
  toast.warning(copy.title, {
    id: noticeId,
    // INTENT: Conflict toasts persist until the user makes an explicit choice.
    // See docs/plan-show-presence.md §7 conflict-state lifecycle.
    duration: Infinity,
    description: copy.description,
    action: (
      <ToastButton
        kind="action"
        noticeId={noticeId}
        onClick={() => choose(t => keepOtherChange(t, detail.rowId, shown))}
      >
        {copy.takeRemoteLabel}
      </ToastButton>
    ),
    cancel: (
      <ToastButton
        kind="cancel"
        noticeId={noticeId}
        onClick={() =>
          choose(t => keepMyChange(t, deps.queue, detail.tableName, detail.rowId, shown))
        }
      >
        {copy.keepLocalLabel}
      </ToastButton>
    ),
  });
}
