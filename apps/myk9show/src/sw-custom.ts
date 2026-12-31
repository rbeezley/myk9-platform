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
  assertChunkResponse,
  splitManifest,
  isScriptChunkRequest,
  notifyChunkUnavailable,
} from './swOnDemandChunks';
import { OFFLINE_SHELL_ALLOWLIST, loadRingsideNavigation } from './ringsideNavigation';
import { VENUE_DISPLAY_HELD_TAG, presentPush } from './swVenueDisplay';
import { FORM_TEMPLATE_CACHE, isFormPdf } from './features/offline-readiness/formTemplateCache';
import { APP_FONT_CACHE, cacheableFontResponse, isAppFontRequest } from './swFonts';

type ChunkCachePlugin = NonNullable<
  NonNullable<ConstructorParameters<typeof CacheFirst>[0]>['plugins']
>[number];

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Workbox precaching — vite-plugin-pwa injects the manifest here. The on-demand chunks (the PDF
// pages, MYK9-2585) are in the manifest but are not downloaded on a first visit.
const { precache: precacheManifest } = splitManifest(self.__WB_MANIFEST, __ON_DEMAND_CHUNKS__);
precacheAndRoute(precacheManifest);

// Registry form PDFs (/assets/pdf/*) are NOT precached. Secretaries download
// them on demand, so a ~3.4 MB install cost for every exhibitor and judge on
// venue wifi is the wrong trade. CacheFirst keeps the offline guarantee for
// anyone who has opened a form, or whose "Save for show day" stored them
// (officialFormStore.ts): the first fetch is stored, later ones are
// served from cache with no network (MYK9-1356).
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/pdf/'),
  new CacheFirst({
    cacheName: FORM_TEMPLATE_CACHE,
    plugins: [{ cacheWillUpdate: async ({ response }) => (isFormPdf(response) ? response : null) }],
  })
);

// The sample pictures of the premium styles are not precached either: stored once shown (MYK9-3405).
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/style-previews/'),
  new CacheFirst({ cacheName: 'premium-style-previews' })
);

// The body font is precached. The app's other fonts (numbers, headings, accented letters) are stored
// on first use, so a page a device has shown before looks the same with no signal (MYK9-3450).
registerRoute(
  ({ url, sameOrigin }) => isAppFontRequest(url, sameOrigin),
  new CacheFirst({
    cacheName: APP_FONT_CACHE,
    plugins: [{ cacheWillUpdate: async ({ response }) => cacheableFontResponse(response) }],
  })
);

// Script chunks that are not precached (the site-admin pages, MYK9-2585) are stored the first time a
// page loads them. Precached chunks never reach this route: the precache route above answers them
// first. Site admins work online; a device that has no signal and never loaded one gets a plain
// message from the page (onDemandChunkNotice.ts).
registerRoute(
  ({ url, sameOrigin, request }) => isScriptChunkRequest(url, sameOrigin, request.destination),
  new CacheFirst({
    cacheName: ON_DEMAND_CHUNK_CACHE,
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

// A first visit loads before any worker exists, so that page is served by none until it reloads: a
// screen it had not opened yet failed with no signal although its file was already on the device
// (MYK9-3852). Claiming on activation puts the open page under the worker as soon as the download
// ends. An update still waits for "Update the app": claiming never makes a new worker activate.
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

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

    // A visible venue display (the TV board) never shows the push: it waits in
    // the owner's inbox instead (MYK9-3306).
    event.waitUntil(
      presentPush(title, options, {
        matchWindowClients: () =>
          self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        showNotification: (t, o) => self.registration.showNotification(t, o),
        getNotifications: () => self.registration.getNotifications(),
        userAgent: self.navigator.userAgent,
      })
    );
  } catch {
    // Non-JSON push data — ignore
  }
});

// Handle notification click — focus existing window and navigate, or open new window
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  // The neutral notice shown over a venue display only closes: following it
  // would open a personal page on the public screen (MYK9-3306).
  if (event.notification.tag === VENUE_DISPLAY_HELD_TAG) return;

  const targetUrl = getNotificationActionUrl(event.notification.data, self.location.origin);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clients => {
      return routeNotificationClick(clients, targetUrl, url => self.clients.openWindow(url));
    })
  );
});
