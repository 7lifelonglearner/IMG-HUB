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
      if (!(f instanceof File) || !/^(image|video)\//.test(f.type)) continue;
      await d.add('shared', { name: f.name, type: f.type, modified: f.lastModified, data: await f.arrayBuffer() });
    }
    return Response.redirect(new URL('./#/photographier', self.registration.scope).href, 303);
  },
  'POST',
);

registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

self.addEventListener('push', (e) => {
  const m = (e.data?.json() ?? {}) as { title?: string; body?: string; url?: string; tag?: string };
  // Toujours afficher quelque chose : iOS retire l'autorisation aux applis qui reçoivent en silence
  e.waitUntil(self.registration.showNotification(m.title ?? 'IMG-HUB', {
    body: m.body ?? 'Du nouveau dans ta classe.', tag: m.tag, data: m.url ?? '#/', icon: 'icon-192.png', badge: 'icon-192.png', lang: 'fr',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = String(e.notification.data ?? '#/');
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return void (await self.clients.openWindow(new URL(`./${url}`, self.registration.scope).href));
    open.postMessage({ ouvrir: url });
    await open.focus();
  })());
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data === 'installer') void self.skipWaiting();
});
