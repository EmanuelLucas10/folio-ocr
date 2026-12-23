// Uso offline e isolamento de origem (necessário para o motor usar vários núcleos no GitHub Pages).
const C = 'folio-app-1';
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('folio-app-') && k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
const wrap = (r) => {
  if (r.status === 0 || r.type === 'opaque') return r;
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin || !q.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(C), fixed = /\/(assets|ort|tess|fonts|pdfjs)\//.test(u.pathname);
    const hit = await c.match(q, { ignoreSearch: true, ignoreVary: true });
    if (hit && fixed) return wrap(hit);
    try {
      const r = await fetch(q);
      if (r.ok && r.status === 200) e.waitUntil(c.put(q, r.clone()).catch(() => {}));
      return wrap(r);
    } catch (err) {
      const f = hit || (q.mode === 'navigate' && (await c.match(self.registration.scope)));
      if (f) return wrap(f);
      throw err;
    }
  })());
});
