/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// Offline support for the app shell. Network first, so a new version is
// picked up when online; the cache answers when the network does not.
// Every path is relative to the service worker's own folder, so the app works
// at the root of a site and under a sub-path such as /meridian/.

const VERSION = "0.2.0";
const CACHE = `meridian-${VERSION}`;
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icon.svg",
  "src/app.js",
  "src/effects.js",
  "src/styles.css",
  "src/version.js",
  "src/core/time.js",
  "src/core/planner.js",
  "src/core/format.js",
  "src/core/ics.js",
  "src/core/store.js",
  "src/core/zones.js",
  "src/data/zones.js",
  "fonts/libre-bodoni-latin-400-normal.woff2",
  "fonts/libre-bodoni-latin-400-italic.woff2",
  "fonts/libre-bodoni-latin-600-normal.woff2",
  "fonts/public-sans-latin-400-normal.woff2",
  "fonts/public-sans-latin-600-normal.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((p) => new URL(p, self.registration.scope).href)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("meridian-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === "navigate") {
          const shell = await caches.match(new URL("index.html", self.registration.scope).href);
          if (shell) return shell;
        }
        return new Response("Offline, and this page isn't saved on this device.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }),
  );
});
