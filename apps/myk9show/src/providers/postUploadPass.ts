/**
 * The scoped pass after this device's own ringside upload (MYK9-3338).
 *
 * The same commit also reaches this device as a change broadcast. Waiting a
 * moment lets the two requests meet: whichever runs second is dropped, because
 * the first one's read already holds the score (`scopedReadLedger`). The score
 * itself is already on this screen, saved locally.
 */
import type { UploadSyncTarget } from './ringsideUploadSyncTargets';

export const POST_UPLOAD_SETTLE_MS = 1_000;

export function createPostUploadPass(run: (targets: UploadSyncTarget[]) => unknown) {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  return {
    schedule(targets: UploadSyncTarget[], uploadedAt: number): void {
      const timer = setTimeout(() => {
        timers.delete(timer);
        void run(targets.map(target => ({ ...target, needsReadAfter: uploadedAt })));
      }, POST_UPLOAD_SETTLE_MS);
      timers.add(timer);
    },
    dispose(): void {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
  };
}
