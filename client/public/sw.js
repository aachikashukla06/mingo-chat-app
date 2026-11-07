const CACHE_NAME = "mingo-app-shell-v1";
const APP_SHELL = ["/", "/index.html"];
const STATIC_ASSET = /\.(?:css|js|svg|png|jpg|jpeg|webp|woff2?)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("mingo-app-shell-") && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Keep user data and API calls network-only. Cache only the public app shell and hashed assets.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const controller = new AbortController();
      let timer;
      try {
        const response = await Promise.race([
          fetch(request, { signal: controller.signal }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("App server is waking")), 1800); }),
        ]);
        if (response.ok) await cache.put("/", response.clone());
        return response;
      } catch {
        controller.abort();
        return (await cache.match("/") || await cache.match("/index.html") || Response.error());
      } finally { clearTimeout(timer); }
    })());
    return;
  }

  if (STATIC_ASSET.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const saved = await cache.match(request);
      if (saved) return saved;
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch { return Response.error(); }
    })());
  }
});
