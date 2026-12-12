const CACHE = "lumen-pwa-v17";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=9",
  "./config.js?v=4",
  "./offline-store.js?v=1",
  "./app.js?v=14",
  "./manifest.json",
  "./assets/PixelifySans-Regular.ttf",
  "./assets/PixelifySans-Bold.ttf",
  "./icons/Icon-192.png",
  "./icons/Icon-512.png",
  "./icons/Icon-maskable-192.png",
  "./icons/Icon-maskable-512.png"
];
const CACHE_FIRST_DESTINATIONS = new Set(["font", "image"]);
const STALE_WHILE_REVALIDATE_DESTINATIONS = new Set(["script", "style"]);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("lumen-pwa-") && key !== CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    const shell = await caches.match("./index.html");
    if (shell) return shell;
    throw error;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const update = fetch(request).then(response => {
    if (response.ok) return cache.put(request, response.clone()).then(() => response);
    return response;
  });
  event.waitUntil(update.catch(error => {
    console.warn("No se pudo actualizar un recurso estático en caché.", error);
  }));
  if (cached) {
    return cached;
  }
  return update;
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
  } else if (CACHE_FIRST_DESTINATIONS.has(request.destination)) {
    event.respondWith(cacheFirst(request));
  } else if (
    STALE_WHILE_REVALIDATE_DESTINATIONS.has(request.destination) ||
    url.pathname.endsWith("/config.js")
  ) {
    event.respondWith(staleWhileRevalidate(event));
  }
});

self.addEventListener("sync", event => {
  if (event.tag !== "lumen-offline-sync") return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
    clients.forEach(client => client.postMessage({ type: "SYNC_OFFLINE_QUEUE" }));
  }));
});

self.addEventListener("push", event => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }
  const title = payload.title || "LUMEN";
  const options = {
    body: payload.body || "Tu partida se ha actualizado.",
    icon: "./icons/Icon-192.png",
    badge: "./icons/Icon-192.png",
    data: { url: payload.url || "./#home" },
    tag: payload.tag || "lumen-game-update"
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./#home", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => client.url.startsWith(self.location.origin));
    if (existing) return existing.navigate(target).then(() => existing.focus());
    return self.clients.openWindow(target);
  }));
});
