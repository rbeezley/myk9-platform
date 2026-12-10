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
  carryForwardPrecachedChunks,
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

// Workbox precaching — vite-plugin-pwa injects the manifest here
precacheAndRoute(self.__WB_MANIFEST);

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
    plugins: [
      { cacheWillUpdate: async ({ response }) => cacheableChunkResponse(response) },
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

// The first visit's page is not controlled by the worker until it claims it, so a chunk that page
// loads would skip the cache above. Claim it once the worker is active.
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

// Earlier versions kept these chunks in the precache and the upgrade deletes them there: copy
// them across first so a device that has printed before still prints offline.
self.addEventListener('install', event => {
  event.waitUntil(carryForwardPrecachedChunks(caches, __ON_DEMAND_CHUNKS__).catch(() => undefined));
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
