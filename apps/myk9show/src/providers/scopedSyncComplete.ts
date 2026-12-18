/**
 * MYK9-3204: a scoped sync pass tells the page that asked for nothing, so a surface that only
 * needs the downloaded rows (an at-show list) re-reads its local replica instead of downloading
 * the same tables a second time.
 */
export const SCOPED_SYNC_COMPLETE_EVENT = 'replication:scoped-sync-complete';

export interface ScopedSyncCompleteDetail {
  /** The tables a scoped pass downloaded successfully, with their scope ids. */
  tables: ReadonlyArray<{ name: string; scope?: string | undefined }>;
  /** True for an untargeted full pass that downloaded every table it selected. */
  full?: boolean;
}

export function announceScopedSyncComplete(detail: ScopedSyncCompleteDetail): void {
  window.dispatchEvent(
    new CustomEvent<ScopedSyncCompleteDetail>(SCOPED_SYNC_COMPLETE_EVENT, { detail })
  );
}
