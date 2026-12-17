// Keeps the app and its guidance available offline (stories R3.1, R3.3).
const C = "periodease-v4";
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.add("/"))));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/admin")) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
