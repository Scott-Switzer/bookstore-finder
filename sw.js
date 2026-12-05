// Cache only the shell allowlist. Map tiles, Leaflet, future /v1 API responses
// and anything under /api/ or /data/ stay network-only: a stale map or a stale
// personalized response is worse than no offline view. The shell is
// network-first, with the cache as the offline fallback.
const CACHE = "bookloop-shell-v2";
const SHELL = [
  "./",
  "./index.html",
  "./events.html",
  "./styles.css",
  "./app.js",
  "./events.js",
  "./prototype-data.js",
  "./pwa.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];
const INDEX = new URL("./index.html", self.location.href).href;
const SHELL_PATHS = new Set(
  SHELL.map((path) => new URL(path, self.location.href).pathname),
);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/v1/") ||
    url.pathname.startsWith("/data/")
  ) {
    return;
  }
  if (!SHELL_PATHS.has(url.pathname)) return;

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
        }
        return response;
      } catch {
        return (
          (await caches.match(request)) ||
          (request.mode === "navigate" ? await caches.match(INDEX) : null) ||
          new Response("Offline", {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8" },
          })
        );
      }
    })(),
  );
});
