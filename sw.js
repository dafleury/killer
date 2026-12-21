// Killer — réception des notifications
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { titre: 'Killer', corps: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titre || 'Killer', {
    body: d.corps || '', icon: 'icone-180.png', badge: 'icone-180.png', tag: d.tag || 'killer', renotify: true, vibrate: [300, 120, 300]
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(c => c.url.includes('/killer/') && !c.url.includes('tele') && !c.url.includes('admin'));
    return w ? w.focus() : self.clients.openWindow('./');
  }));
});
