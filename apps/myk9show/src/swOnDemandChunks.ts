/**
 * Runtime caching for the script chunks the service worker does not precache (MYK9-2585:
 * the PDF libraries and the site-admin pages, listed in `ON_DEMAND_CHUNKS`). Kept out of
 * sw-custom.ts so it can be tested without a service worker.
 */

/** The message the worker posts to open pages when an on-demand chunk is neither cached nor reachable. */
export const ON_DEMAND_CHUNK_UNAVAILABLE = 'myk9:on-demand-chunk-unavailable';

export const ON_DEMAND_CHUNK_CACHE = 'on-demand-chunks';

/** More than the chunks listed today (about 20), so an old version's entries age out instead of piling up. */
export const ON_DEMAND_CHUNK_MAX_ENTRIES = 60;

/** A built script under /assets/scripts/. Precached ones are answered by the precache route first. */
export function isScriptChunkRequest(url: URL, sameOrigin: boolean, destination: string): boolean {
  return (
    sameOrigin && destination === 'script' && /^\/assets\/scripts\/[^/]+\.js$/.test(url.pathname)
  );
}

/**
 * Store only real JavaScript. On Vercel a chunk that no longer exists answers with index.html and
 * status 200 (MYK9-1188); `CacheFirst` would keep that page as the chunk for good.
 */
export function cacheableChunkResponse(response: Response | null): Response | null {
  if (!response || response.status !== 200) return null;
  const type = response.headers.get('content-type') ?? '';
  return /javascript|ecmascript/i.test(type) ? response : null;
}

export type ChunkNoticeClients = {
  matchAll: (options: {
    type: 'window';
    includeUncontrolled: boolean;
  }) => Promise<ReadonlyArray<{ postMessage: (message: unknown) => void }>>;
};

/** Tell every open page that this chunk could not be loaded, so one plain message can be shown. */
export async function notifyChunkUnavailable(clients: ChunkNoticeClients, url: string) {
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage({ type: ON_DEMAND_CHUNK_UNAVAILABLE, url });
}
