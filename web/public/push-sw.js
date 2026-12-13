// Wird vom generierten Service Worker geladen (vite.config.js, importScripts).
// Push-Nachrichten kommen ohne Inhalt, der Text steht hier.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Krümel hat Hunger 🐹', {
      body: 'Heute ist noch nichts eingetragen. Was gab’s zum Mittag?',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'bissen-reminder',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => 'focus' in c);
      return open ? open.focus() : self.clients.openWindow('/');
    })
  );
});
