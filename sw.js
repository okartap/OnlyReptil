// Service Worker de OnlyReptil — 17/12/2026 (Patry): SOLO AVISOS EN EL MÓVIL.
// A propósito NO guarda copias de la app (no tiene "fetch"): la app se sigue cargando
// siempre de internet como hasta ahora, así cada versión nueva se ve al momento.
// Cuando llega un aviso (lo manda la tarea programada de GitHub) se enseña en la
// pantalla de bloqueo; al tocarlo se abre la app en la pantalla del aviso.
// En el iPhone es obligatorio enseñar siempre el aviso que llega.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  var d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'OnlyReptil', {
    body: d.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: d.tag || undefined,
    data: { url: d.url || './OnlyReptil.html', nav: d.nav || null }
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var d = event.notification.data || {};
  var url = d.url || './OnlyReptil.html';
  // Tocar el aviso hace de "Gestionar": si la app ya está abierta se le pasa el aviso;
  // si no, se abre con ?av=… y la app va a esa pantalla al entrar.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (lista) {
      for (var i = 0; i < lista.length; i++) {
        if ('focus' in lista[i]) { if (d.nav) lista[i].postMessage({ tipo: 'onlyreptil-aviso', nav: d.nav }); return lista[i].focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});
