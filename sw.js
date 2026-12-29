/* Kurama Pickleball Scorer service worker: app shell offline, CDN libs + fonts cached on first use. */
const VERSION = 'aopb-v262';
const SHELL = [
  './', './index.html', './book.html', './venue.html', './play.html', './js/play.js', './css/play.css', './coach.html', './js/coach.js', './css/coach.css', './vendor/supabase.js', './vendor/591.supabase.js', './vendor/peerjs.min.js', './vendor/qrcode.js', './vendor/jsQR.js', './sounds/airhorn.webm', './sounds/airhorn.mp3', './sounds/ding.webm', './sounds/ding.mp3', './sounds/pop.webm', './sounds/pop.mp3', './sounds/bed.webm', './sounds/bed.mp3', './board.html', './js/board.js', './css/board.css', './js/book.js', './js/venue.js', './js/media.js', './css/book.css', './css/venue.css', './openplay.html', './js/opmatch.js', './js/openplay.js', './css/openplay.css', './js/rank.js', './css/rank.css', './css/remote-fit.css', './icons/courts/yepjo.webp', './icons/dupr.webp', './icons/dk-badge.webp', './display.html', './remote.html',
  './admin.html', './live.html', './obs.html', './js/live.js', './js/strip.js', './js/tour.js', './css/live.css', './css/strip.css', './owner/', './owner/index.html', './css/app.css', './css/social.css', './js/social.js', './js/config.js', './js/auth.js', './js/gate.js', './js/admin.js', './js/common.js', './js/engine.js', './js/dupr.js', './dupr.html', './js/link.js', './js/display.js', './js/voice.js', './js/remote.js', './basketball.html', './bb-login.html', './bb-remote.html', './bb-obs.html', './bb-board.html', './js/bb-core.js', './js/bb-remote.js', './js/bb-obs.js', './js/bb-portal.js', './css/bb.css',
  './manifest.webmanifest', './owner/manifest.webmanifest', './icons/admin-192.png', './icons/admin-512.png', './privacy.html', './terms.html',
  './icons/kurama-mark.png', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon.png', './icons/instapay-qr.png', './icons/dinkykong-logo.png', './icons/dk-anim.webm', './icons/dk-anim.webp', './icons/av/av1.webp', './icons/av/av2.webp', './icons/av/av3.webp', './icons/av/av4.webp', './icons/av/av5.webp', './icons/av/av6.webp', './icons/av/av7.webp', './icons/av/av8.webp', './icons/av/av9.webp', './icons/av/av10.webp', './icons/av/av11.webp', './icons/av/av12.webp', './icons/av/av13.webp', './icons/av/av14.webp', './icons/av/av15.webp'
];
const VOICE = Array.from({ length: 31 }, (_, n) => 'n' + n).concat(['g2', 'g3', 'g4', 'g5', 'sideout', 'second', 'game', 'match', 'winsgame', 'winsmatch', 'teama', 'teamb', 'servesfirst', 'pfs', 'wg_a', 'wg_b', 'wm_a', 'wm_b', 'sf_a', 'sf_b', 'timeout', 'timein', 'toss', 'to_a', 'to_b', 'gp', 'mp', 'call_out', 'call_point', 'call_kitchen']).map((k) => './sounds/voice/' + k + '.mp3');
// The PeerJS library (phone link) is kept too, so a scoreboard opened offline can still pair over a local hotspot later
// + QR maker and QR reader, so the offline hotspot link (QR handshake) works with no internet at all
const LIBS = ['https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js', 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'];
const RUNTIME_HOSTS = ['cdnjs.cloudflare.com', 'unpkg.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL).then(() => Promise.all(VOICE.concat(LIBS).map((u) => c.add(u).catch(() => {})))))  // voice + libs: best effort
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Same-origin: network first (so updates land), fall back to cache offline.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res.ok && res.status !== 206) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {}); }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match(url.pathname.startsWith('/book') ? './book.html' : './index.html')))
    );
    return;
  }

  // Libraries & fonts: cache first.
  if (RUNTIME_HOSTS.includes(url.hostname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }))
    );
  }
  // Everything else (PeerJS signalling) goes straight to the network.
});

// Owner donation alerts: show a notification and put the pending count on the app icon.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'New donation', body: e.data ? e.data.text() : '' }; }
  const tasks = [self.registration.showNotification(d.title || 'New donation', {
    body: d.body || 'A player sent a donation reference. Tap to check and approve.',
    icon: 'icons/admin-192.png', badge: 'icons/admin-192.png',
    tag: d.tag || 'donation', renotify: true, requireInteraction: true, vibrate: [120, 60, 120],
    data: { url: d.url || '/owner/' }
  })];
  if (self.navigator && 'setAppBadge' in self.navigator) tasks.push(self.navigator.setAppBadge(d.count || 1).catch(() => {}));
  tasks.push(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => cs.forEach((c) => c.postMessage({ t: 'donation', d }))));
  e.waitUntil(Promise.all(tasks));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/owner/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const path = new URL(url).pathname.replace(/index\.html$/, '');
    const c = cs.find((w) => new URL(w.url).pathname.replace(/index\.html$/, '') === path) || cs.find((w) => w.url.includes(path.split('/')[1] || '/owner'));
    if (c) { c.focus(); return c.navigate ? c.navigate(url).catch(() => {}) : null; }
    return self.clients.openWindow(url);
  }));
});
