import { toast } from 'sonner';
import { ON_DEMAND_CHUNK_UNAVAILABLE } from '@/swOnDemandChunks';
import { refreshApp } from '@/services/pwa/refreshApp';
import { PAGE_SCOPED_TOAST_ID_PREFIX } from '@/components/layout/toastScope';
import {
  NOT_DOWNLOADED_YET_DESCRIPTION,
  NOT_DOWNLOADED_YET_TITLE,
  RESTART_THE_APP_LABEL,
} from '@/lib/offlineCopy';

// Page-scoped (toastScope.ts): the toast and its Restart button go when the person leaves the
// screen where loading failed, so Restart can never reload a different screen mid-task.
const TOAST_ID = `${PAGE_SCOPED_TOAST_ID_PREFIX}on-demand-chunk-unavailable`;

/** True for the worker's "this chunk is not cached and the network failed" message. */
function isChunkUnavailableMessage(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === ON_DEMAND_CHUNK_UNAVAILABLE
  );
}

/**
 * Show one plain message when the service worker could not supply a part of the app that is
 * cached on first use (the PDF libraries, MYK9-2585), for a device that has not used it online.
 * Returns the function that removes the listener.
 */
export function installOnDemandChunkNotice(
  target:
    | Pick<ServiceWorkerContainer, 'addEventListener' | 'removeEventListener'>
    | undefined = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
): () => void {
  if (!target) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    if (!isChunkUnavailableMessage(event.data)) return;
    toast.error(NOT_DOWNLOADED_YET_TITLE, {
      id: TOAST_ID,
      description: NOT_DOWNLOADED_YET_DESCRIPTION,
      duration: Infinity,
      // A module that failed once stays failed for this page even after the signal returns.
      action: { label: RESTART_THE_APP_LABEL, onClick: () => void refreshApp() },
    });
  };
  target.addEventListener('message', onMessage);
  return () => target.removeEventListener('message', onMessage);
}
