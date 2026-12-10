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
 * shown there. A tab that has since closed is not replaced by the others: the message is dropped.
 * Only a request that names no tab at all goes to every open window.
 */
export async function notifyChunkUnavailable(
  clients: ChunkNoticeClients,
  url: string,
  clientId?: string
) {
  const message = { type: ON_DEMAND_CHUNK_UNAVAILABLE, url };
  if (clientId) {
    const requester = await clients.get(clientId);
    requester?.postMessage(message);
    return;
  }
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage(message);
}

/** The page asks the worker to download the PDF code now, while the device is online. */
export const ON_DEMAND_WARM_REQUEST = 'myk9:warm-on-demand-chunks';

export type ManifestEntry = { url: string; revision: string | null };

const escapeForRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True for `assets/scripts/<name>-<8-character hash>.js` where `<name>` is one of `names`. */
export function isOnDemandChunkUrl(url: string, names: readonly string[]): boolean {
  if (names.length === 0) return false;
  const pattern = new RegExp(
    `^/?assets/scripts/(?:${names.map(escapeForRegExp).join('|')})-[A-Za-z0-9_-]{8}\\.js$`
  );
  return pattern.test(url);
}

/**
 * Split the build's manifest: the entries a first visit downloads, and the on-demand chunks of
 * this exact build (their hashed URLs are only known here, which is how a warm-up fetches the
 * current ones after an update).
 */
export function splitManifest(manifest: readonly ManifestEntry[], names: readonly string[]) {
  const precache: ManifestEntry[] = [];
  const onDemand: ManifestEntry[] = [];
  for (const entry of manifest) {
    (isOnDemandChunkUrl(entry.url, names) ? onDemand : precache).push(entry);
  }
  return { precache, onDemand };
}

/**
 * Throws unless the network answered with JavaScript. Used so a 503, or the index.html that
 * Vercel returns for a removed chunk, takes the failure path (and shows the notice) instead of
 * being handed to the page as a module.
 */
export function assertChunkResponse(response: Response): Response {
  if (!cacheableChunkResponse(response)) {
    throw new Error(`Chunk answered ${response.status} ${response.headers.get('content-type')}`);
  }
  return response;
}

/**
 * Download chunks that are not in the cache yet, one at a time. A failure (offline, a bad
 * answer) skips that chunk; the page asks again the next time the app starts.
 */
export async function warmOnDemandChunks(
  cache: Pick<Cache, 'match' | 'put'>,
  urls: readonly string[],
  fetchChunk: (url: string) => Promise<Response> = url => fetch(url)
): Promise<number> {
  let stored = 0;
  for (const url of urls) {
    try {
      if (await cache.match(url)) continue;
      const response = cacheableChunkResponse(await fetchChunk(url));
      if (!response) continue;
      await cache.put(url, response);
      stored += 1;
    } catch {
      // Offline or refused: leave it for the next start.
    }
  }
  return stored;
}
