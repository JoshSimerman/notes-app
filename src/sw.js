// Keeps the app's own files on the device so it opens without a connection.
// The build adds VERSION and FILES above this line (see vite.config.ts).
// Notes are not handled here: /api requests always go to the network, and
// src/offline.ts stores the notes.
const PREFIX = "keep.app.";
const CACHE = PREFIX + VERSION;

// Every file must be the real one before this version replaces the installed
// one. An expired Access session redirects to its login page, and while a
// deployment rolls out a missing file is answered with the page itself.
async function install() {
  const cache = await caches.open(CACHE);
  // Stored as each one arrives: an unread response holds its connection open,
  // and waiting for them all would use up the few a browser allows.
  await Promise.all(
    FILES.map(async (file) => {
      const response = await fetch(file, {
        cache: "reload",
        redirect: "error",
      });
      const type = response.headers.get("Content-Type") ?? "";
      if (!response.ok || type.startsWith("text/html") !== (file === "/"))
        throw new Error(`Unexpected response for ${file}`);
      await cache.put(file, response);
    }),
  );
  const page = await (await cache.match("/")).text();
  for (const [asset] of page.matchAll(/\/assets\/[^"]+/g))
    if (!FILES.includes(asset)) throw new Error("The page is out of date");
  await self.skipWaiting();
}
async function activate() {
  for (const name of await caches.keys())
    if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
}
async function respond(request, path) {
  // Unlike caches.open, this doesn't recreate a cache removed by signing out.
  const saved = await caches.match(path, {
    cacheName: CACHE,
    ignoreVary: true,
  });
  return saved ?? fetch(request);
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
// The saved copy is used even when online: a weak connection can hang for
// minutes, and the app must open anyway. /signin is left to the network.
self.addEventListener("fetch", (event) => {
  const { pathname, origin } = new URL(event.request.url);
  if (
    event.request.method === "GET" &&
    origin === location.origin &&
    FILES.includes(pathname)
  )
    event.respondWith(respond(event.request, pathname));
});
