import { toast } from 'sonner';
import { ON_DEMAND_CHUNK_UNAVAILABLE } from '@/swOnDemandChunks';
import { NOT_DOWNLOADED_YET_DESCRIPTION, NOT_DOWNLOADED_YET_TITLE } from '@/lib/offlineCopy';

const TOAST_ID = 'on-demand-chunk-unavailable';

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
    });
  };
  target.addEventListener('message', onMessage);
  return () => target.removeEventListener('message', onMessage);
}
