// Keeps the app and its guidance available offline (stories R3.1, R3.3).
const C = "periodease-v20";
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.add("/"))));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  // Never cache anything that belongs to a signed-in person (backup, account) or the admin page.
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/admin") || url.pathname.startsWith("/api/me")
      || e.request.headers.has("Authorization")) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
