const V = 'eb-v4';
const SHELL = ['/', '/style.css', '/app.js', '/swoosh.js', '/config.js', '/assets/logo.png', '/assets/emblem.png', '/assets/logo-eficacia-sm.png', '/assets/logo-eficacia.png', '/assets/rm-gestao.png', '/manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request; const u = new URL(r.url);
  if (r.method !== 'GET' || u.pathname.startsWith('/admin') || u.pathname.startsWith('/api/admin')) return;
  if (u.pathname.startsWith('/api/')) {            // API: rede primeiro, cache como reserva offline
    e.respondWith(fetch(r).then(res => { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); return res; }).catch(() => caches.match(r)));
    return;
  }
  if (r.mode === 'navigate') {                      // páginas: rede primeiro
    e.respondWith(fetch(r).catch(() => caches.match('/')));
    return;
  }
  if (/\.(js|css|webmanifest)$/.test(u.pathname)) {   // código e estilos: rede primeiro (nunca preso a versão velha), cache só offline
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); } return res; }).catch(() => caches.match(r)));
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
    if (res.ok && u.origin === location.origin) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); }
    return res;
  })));
});
