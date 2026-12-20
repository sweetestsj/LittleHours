const CACHE_NAME = "littlehours-shell-v3";
const BASE_PATH = new URL(self.registration.scope).pathname.replace(/\/+$/, "");
const withBase = (p) => `${BASE_PATH}${p.startsWith("/") ? p : `/${p}`}`;

const PRECACHE_URLS = [
  withBase("/offline"),
  withBase("/icons/icon-192.png"),
  withBase("/icons/icon-512.png"),
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  // Only handle same-origin requests and never intercept API routes
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith(withBase("/api/")) ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }

  // Never intercept Next.js dev chunks on localhost/127.0.0.1
  const isLocalhost =
    url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (isLocalhost && url.pathname.startsWith(withBase("/_next/"))) {
    return;
  }

  // Navigation requests: network-first with fallback to /offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match(withBase("/offline"));
        if (cachedOffline) {
          return cachedOffline;
        }
        return new Response("You are offline.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
    );
    return;
  }

  // Static assets: stale-while-revalidate
  if (
    url.pathname.startsWith(withBase("/icons/")) ||
    (!isLocalhost && url.pathname.startsWith(withBase("/_next/static/")))
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    );
  }
});
