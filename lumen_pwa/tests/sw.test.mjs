import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import test from "node:test";

const projectDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const serviceWorkerSource = readFileSync(join(projectDirectory, "sw.js"), "utf8");

function createWorker({ fetchError } = {}) {
  const handlers = new Map();
  const cacheEntries = new Map();
  const fetchCalls = [];
  const keyFor = request => new URL(
    typeof request === "string" ? request : request.url,
    "https://lumen.example"
  ).href;
  const cache = {
    async match(request) {
      return cacheEntries.get(keyFor(request));
    },
    async put(request, response) {
      cacheEntries.set(keyFor(request), response);
    }
  };
  const caches = {
    open: async () => cache,
    match: request => cache.match(request)
  };
  const self = {
    location: { origin: "https://lumen.example" },
    addEventListener: (type, listener) => handlers.set(type, listener)
  };
  const fetch = async request => {
    fetchCalls.push(request);
    if (fetchError) throw fetchError;
    return { ok: true, body: "network", clone() { return this; } };
  };

  runInNewContext(serviceWorkerSource, { self, caches, fetch, URL, console });
  return { cacheEntries, fetchCalls, handlers, self };
}

function fetchEvent(request) {
  let response;
  const pending = [];
  return {
    request,
    respondWith(value) { response = value; },
    waitUntil(value) { pending.push(value); },
    async response() { return response; },
    async settle() { await Promise.all(pending); }
  };
}

test("Service Worker uses Cache First for images and fonts", async () => {
  const worker = createWorker();
  const cached = { body: "cached" };
  const request = {
    method: "GET",
    mode: "no-cors",
    destination: "image",
    url: "https://lumen.example/icons/icon.png"
  };
  worker.cacheEntries.set(request.url, cached);
  const hit = fetchEvent(request);
  worker.handlers.get("fetch")(hit);

  assert.equal(await hit.response(), cached);
  assert.equal(worker.fetchCalls.length, 0);

  const miss = fetchEvent({ ...request, url: "https://lumen.example/icons/new.png" });
  worker.handlers.get("fetch")(miss);
  const response = await miss.response();
  assert.equal(response.body, "network");
  assert.equal(worker.fetchCalls.length, 1);
  assert.equal(worker.cacheEntries.get("https://lumen.example/icons/new.png"), response);
});

test("Service Worker refreshes scripts and styles in the background", async () => {
  const worker = createWorker();
  const url = "https://lumen.example/styles.css";
  const cached = { body: "cached" };
  worker.cacheEntries.set(url, cached);
  const event = fetchEvent({
    method: "GET",
    mode: "no-cors",
    destination: "style",
    url
  });
  worker.handlers.get("fetch")(event);

  assert.equal(await event.response(), cached);
  await event.settle();
  assert.equal(worker.fetchCalls.length, 1);
  assert.equal(worker.cacheEntries.get(url).body, "network");
});

test("Service Worker serves the App Shell when navigation is offline", async () => {
  const worker = createWorker({ fetchError: new TypeError("offline") });
  const shell = { body: "app shell" };
  worker.cacheEntries.set("https://lumen.example/index.html", shell);
  const event = fetchEvent({
    method: "GET",
    mode: "navigate",
    destination: "document",
    url: "https://lumen.example/"
  });
  worker.handlers.get("fetch")(event);

  assert.equal(await event.response(), shell);
});
