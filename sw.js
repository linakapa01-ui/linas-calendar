const CACHE = "linas-calendar-v6";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./fonts/fraunces.woff2",
  "./fonts/fraunces-italic.woff2",
  "./fonts/outfit.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(ASSETS.map((url) => store(cache, url)))));
  self.skipWaiting();
});

async function store(cache, url) {
  const res = await fetch(new Request(url, { cache: "reload" }));
  if (!res.ok) throw new Error(url);
  const headers = new Headers(res.headers);
  await cache.put(url, new Response(await res.arrayBuffer(), { status: 200, headers }));
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  event.respondWith(stale(event, req));
});

async function stale(event, req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req);
  const network = fetch(req).then(async (res) => {
    if (res && res.ok) {
      const headers = new Headers(res.headers);
      await cache.put(req, new Response(await res.clone().arrayBuffer(), { status: 200, headers }));
    }
    return res;
  }).catch(() => null);
  event.waitUntil(network.then(() => {}));
  if (cached) return cached;
  const fresh = await network;
  if (fresh) return fresh;
  if (req.mode === "navigate") {
    const home = (await cache.match("./index.html")) || (await cache.match("./"));
    if (home) return home;
  }
  return new Response("offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
