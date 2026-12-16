/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { db } from './lib/db';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };

// L'appli entière est gardée sur l'appareil : elle s'ouvre sans réseau.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Android : « Partager » depuis WhatsApp ou la galerie vers IMG-HUB.
registerRoute(
  ({ url }) => url.pathname.endsWith('/partage'),
  async ({ request }) => {
    const form = await request.formData();
    const d = await db();
    for (const f of form.getAll('photos')) {
      if (!(f instanceof File) || !f.type.startsWith('image/')) continue;
      await d.add('shared', { name: f.name, type: f.type, modified: f.lastModified, data: await f.arrayBuffer() });
    }
    return Response.redirect(new URL('./#/photographier', self.registration.scope).href, 303);
  },
  'POST',
);

registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data === 'installer') void self.skipWaiting();
});
