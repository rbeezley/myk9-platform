import type { MutationManager } from '@myk9/replication';
import { toast } from 'sonner';
import { announceUnsentChanged } from '@/hooks/useUnsentWork';
import { SyncFailureReason } from './SyncFailureReason';
import { ToastButton } from './ToastButton';
import { noticeDiscardCount, runNoticeAction } from './noticeBusy';
import {
  discardFailedWrites,
  settleFailedWriteNotice,
  tryAgainFailedWrites,
} from './failedWriteActions';
import {
  formatSyncFailureReason,
  formatSyncFailureToast,
  hasPermanentScoreAuthorizationFailure,
  type SyncFailedEventDetail,
} from './replicationSyncFormatters';

/**
 * The "could not be sent" notice for one group of failed writes (MYK9-2359). It closes only after
 * the chosen action worked for every write in the group. When an action worked for some of them,
 * the same notice (same toast id) is shown again for only the writes still failed, so its count
 * and both buttons describe and act on what is actually left.
 */
export function showFailedWriteNotice({
  detail,
  toastId,
  queue,
  clearToastId,
  trackToastId,
}: {
  detail: SyncFailedEventDetail;
  toastId: string;
  queue: Pick<MutationManager, 'retryFailedMutation' | 'discardFailedMutation'>;
  /** Stop tracking a notice and dismiss it. */
  clearToastId: (toastId: string) => void;
  /** Start tracking a notice, so the provider's cap and dedupe see it. */
  trackToastId: (toastId: string) => void;
}): void {
  const ids = detail.mutations.map(m => m.id).filter(Boolean);
  const narrowNotice = (remainingIds: string[]) => {
    const mutations = detail.mutations.filter(m => remainingIds.includes(m.id));
    // The notice is keyed by its first write. If that write is the one that got resolved, a later
    // failure of it must not land on (and replace) this notice, so re-key to a write still in it.
    const narrowedToastId = remainingIds[0] ? `sync-failed:${remainingIds[0]}` : toastId;
    if (narrowedToastId !== toastId) {
      clearToastId(toastId);
      trackToastId(narrowedToastId);
    }
    showFailedWriteNotice({
      detail: { ...detail, count: mutations.length, mutations },
      toastId: narrowedToastId,
      queue,
      clearToastId,
      trackToastId,
    });
  };
  const reason = formatSyncFailureReason(detail);
  toast.error(formatSyncFailureToast(detail), {
    id: toastId,
    ...(reason && { description: <SyncFailureReason reason={reason} /> }),
    // INTENT: Failure toasts persist until the user makes an explicit
    // choice. The underlying mutations survive in IDB either way, so a
    // dismissed-by-reload toast re-surfaces on the next sign-in.
    duration: Infinity,
    // The notice closes only after the action worked; a failure keeps it open, which sonner's
    // own `cancel` button cannot do, so both buttons are ours.
    action: (
      <ToastButton
        kind="action"
        noticeId={toastId}
        onClick={() =>
          void runNoticeAction(toastId, 'action', () => {
            const discardsBefore = noticeDiscardCount(toastId);
            return tryAgainFailedWrites(queue, ids).then(outcome => {
              // A Discard chosen while this waited on a dead connection owns the notice now, so a
              // late answer must not close, narrow or re-say anything.
              if (noticeDiscardCount(toastId) !== discardsBefore) return;
              settleFailedWriteNotice(outcome, () => clearToastId(toastId), toastId, narrowNotice);
            });
          })
        }
      >
        {hasPermanentScoreAuthorizationFailure(detail)
          ? 'Try again after access is fixed'
          : 'Try again'}
      </ToastButton>
    ),
    cancel: (
      <ToastButton
        kind="cancel"
        noticeId={toastId}
        onClick={() =>
          void runNoticeAction(toastId, 'cancel', () =>
            discardFailedWrites(queue, ids).then(outcome => {
              announceUnsentChanged();
              settleFailedWriteNotice(outcome, () => clearToastId(toastId), toastId, narrowNotice);
            })
          )
        }
      >
        Discard
      </ToastButton>
    ),
  });
}
