import {
  requestPastShowRetry,
  type PastShowLoadState,
} from '@/services/replication/pastShowLoader';

/**
 * MYK9-2913: a completed show is loaded when opened. Offline with nothing cached, say so plainly
 * instead of showing a show with no classes; a failed load says it will retry.
 */
export function PastShowNotDownloadedNotice({ state }: { state: PastShowLoadState | 'loading' }) {
  if (state !== 'not-downloaded' && state !== 'failed') return null;
  return (
    <div
      role="status"
      className="mx-auto mb-3 max-w-3xl rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      {state === 'not-downloaded'
        ? 'This show is finished, so it is not saved on this device. Connect to the internet to load its classes and results.'
        : 'This finished show did not load. We will try again when you are back online.'}
      {state === 'failed' && (
        <button type="button" className="ml-2 font-medium underline" onClick={requestPastShowRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
