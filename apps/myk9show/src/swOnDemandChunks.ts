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

export type ChunkNoticeClient = { postMessage: (message: unknown) => void };

export type ChunkNoticeClients = {
  matchAll: (options: {
    type: 'window';
    includeUncontrolled: boolean;
  }) => Promise<ReadonlyArray<ChunkNoticeClient>>;
  get: (id: string) => Promise<ChunkNoticeClient | undefined>;
};

/**
 * Tell the tab that asked for the chunk that it could not be loaded, so one plain message can be
 * shown there. A request with no client id (or a tab that has since closed) falls back to every
 * open window.
 */
export async function notifyChunkUnavailable(
  clients: ChunkNoticeClients,
  url: string,
  clientId?: string
) {
  const message = { type: ON_DEMAND_CHUNK_UNAVAILABLE, url };
  const requester = clientId ? await clients.get(clientId) : undefined;
  if (requester) {
    requester.postMessage(message);
    return;
  }
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage(message);
}

/**
 * Chunk URLs that earlier versions of the app kept in the precache but this one leaves out
 * (`names` is ON_DEMAND_CHUNKS). The upgrade would delete them, so they are copied into the
 * on-demand cache first: a secretary who printed before the update can still print offline.
 */
export async function carryForwardPrecachedChunks(
  cacheStorage: Pick<CacheStorage, 'keys' | 'open'>,
  names: readonly string[]
): Promise<void> {
  const escaped = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`^/assets/scripts/(?:${escaped.join('|')})-[A-Za-z0-9_-]{8}\\.js$`);
  const target = await cacheStorage.open(ON_DEMAND_CHUNK_CACHE);
  for (const cacheName of await cacheStorage.keys()) {
    if (!cacheName.startsWith('workbox-precache')) continue;
    const source = await cacheStorage.open(cacheName);
    for (const request of await source.keys()) {
      if (!pattern.test(new URL(request.url).pathname)) continue;
      if (await target.match(request)) continue;
      const response = await source.match(request);
      if (response) await target.put(request, response.clone());
    }
  }
}
