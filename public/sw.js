// Shows alerts when the app is closed. It keeps no pages or figures on the phone.
addEventListener('install', () => skipWaiting()); addEventListener('activate', (e) => e.waitUntil(clients.claim()));
addEventListener('push', (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* an empty message still shows */ }
  e.waitUntil(registration.showNotification(m.title || 'Raajply', { body: m.body || 'Something new', icon: '/factory/img/icon-192.png', badge: '/factory/img/icon-192.png', data: m.go || '' }));
});
addEventListener('notificationclick', (e) => {
  e.notification.close(); const go = e.notification.data;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l.find((x) => new URL(x.url).pathname.startsWith('/app')); if (!c) return clients.openWindow(`/app#/go/${go}`); c.postMessage({ go }); return c.focus(); }));
});
