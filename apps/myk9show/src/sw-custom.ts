/// <reference lib="webworker" />
import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { installSkipWaitingHandler } from '@myk9/pwa-update/sw';
import { getNotificationActionUrl, routeNotificationClick } from './swClickNavigation';
import {
  ON_DEMAND_CHUNK_CACHE,
  ON_DEMAND_CHUNK_MAX_ENTRIES,
  cacheableChunkResponse,
  ON_DEMAND_WARM_REQUEST,
  assertChunkResponse,
  splitManifest,
  warmOnDemandChunks,
  isOnDemandChunkUrl,
  isScriptChunkRequest,
  notifyChunkUnavailable,
} from './swOnDemandChunks';
import { OFFLINE_SHELL_ALLOWLIST, loadRingsideNavigation } from './ringsideNavigation';

type ChunkCachePlugin = NonNullable<
  NonNullable<ConstructorParameters<typeof CacheFirst>[0]>['plugins']
>[number];

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Workbox precaching — vite-plugin-pwa injects the manifest here. The on-demand chunks (the PDF
// libraries and site-admin pages, MYK9-2585) are in the manifest so this build knows their hashed
// names, but are not downloaded on a first visit.
const isWarmChunkUrl = (url: string) =>
  isOnDemandChunkUrl(new URL(url).pathname, __ON_DEMAND_PDF_CHUNKS__);

const { precache: precacheManifest, onDemand: onDemandManifest } = splitManifest(
  self.__WB_MANIFEST,
  __ON_DEMAND_CHUNKS__
);
precacheAndRoute(precacheManifest);

// Registry form PDFs (/assets/pdf/*) are NOT precached. Secretaries download
// them on demand, so a ~3.4 MB install cost for every exhibitor and judge on
// venue wifi is the wrong trade. CacheFirst keeps the offline guarantee for
// anyone who has opened a form: the first fetch is stored, later ones are
// served from cache with no network (MYK9-1356).
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/pdf/'),
  new CacheFirst({ cacheName: 'registry-form-pdfs' })
);

// Script chunks that are not precached (the PDF libraries and site-admin pages, MYK9-2585) are
// stored the first time a page loads them. Precached chunks never reach this route: the precache
// route above answers them first. A device that never loaded one and has no signal gets a plain
// message from the page (onDemandChunkNotice.ts).
registerRoute(
  ({ url, sameOrigin, request }) => isScriptChunkRequest(url, sameOrigin, request.destination),
  new CacheFirst({
    cacheName: ON_DEMAND_CHUNK_CACHE,
    // Module scripts are CORS requests that send an Origin header, and the host answers with
    // `Vary: Origin`. Chunks stored by the warm-up (a plain fetch, no Origin) would never match.
    matchOptions: { ignoreVary: true },
    plugins: [
      { cacheWillUpdate: async ({ response }) => cacheableChunkResponse(response) },
      // A 503, or the index.html Vercel returns for a removed chunk, must fail here so the page is
      // told, instead of reaching the page as a module that then fails silently.
      { fetchDidSucceed: async ({ response }) => assertChunkResponse(response) },
      // workbox-expiration's typings omit `undefined` from optional hooks, which
      // exactOptionalPropertyTypes rejects; the plugin itself is fine.
      new ExpirationPlugin({ maxEntries: ON_DEMAND_CHUNK_MAX_ENTRIES }) as ChunkCachePlugin,
      {
        handlerDidError: async ({ request, event }) => {
          const clientId = event instanceof FetchEvent ? event.clientId : undefined;
          await notifyChunkUnavailable(self.clients, request.url, clientId);
          return undefined;
        },
      },
    ],
  })
);

// A signed-in secretary, judge or site admin's page asks for the PDF code while online (on every
// start, so it also follows an update). Done here, not when a page first prints, so it works for
// a page the worker does not control yet and for a chunk whose hash changed in this build.
self.addEventListener('message', event => {
  if (event.data?.type !== ON_DEMAND_WARM_REQUEST) return;
  const urls = onDemandManifest
    .map(entry => new URL(entry.url, self.location.origin).href)
    .filter(url => isWarmChunkUrl(url));
  event.waitUntil(
    caches.open(ON_DEMAND_CHUNK_CACHE).then(cache => warmOnDemandChunks(cache, urls))
  );
});

// A full reload requests the deep-link document, not /index.html. The handler
// bounds the network wait and rejects non-app responses before using the
// precached shell. NavigationRoute ignores API and asset requests; the
// allowlist keeps other app paths untouched.
const precachedShell = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(
    options => loadRingsideNavigation(options.request, () => precachedShell(options)),
    { allowlist: OFFLINE_SHELL_ALLOWLIST }
  )
);

// Activate the new SW immediately when the page asks (prompt-then-skip-waiting pattern).
installSkipWaitingHandler(self);

// Handle push notifications when app is in background
self.addEventListener('push', (event: PushEvent) => {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const title = payload.title || 'myK9Show';
    const options: NotificationOptions = {
      body: payload.body || '',
      icon: '/pwa-192x192.png',
      badge: '/notification-badge-96.png',
      tag: payload.data?.announcementId || payload.data?.messageId || payload.type || 'default',
      data: payload,
    };

    event.waitUntil(self.registration.showNotification(title, options));
  } catch {
    // Non-JSON push data — ignore
  }
});

// Handle notification click — focus existing window and navigate, or open new window
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const targetUrl = getNotificationActionUrl(event.notification.data, self.location.origin);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clients => {
      return routeNotificationClick(clients, targetUrl, url => self.clients.openWindow(url));
    })
  );
});
