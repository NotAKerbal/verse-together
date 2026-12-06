const CACHE_VERSION = "v1";
const CACHE_PREFIX = "vt-";
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`;
const PAGE_CACHE = `${CACHE_PREFIX}pages-${CACHE_VERSION}`;
const BUILD_CACHE = `${CACHE_PREFIX}build-${CACHE_VERSION}`;
const MEDIA_CACHE = `${CACHE_PREFIX}media-${CACHE_VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, PAGE_CACHE, BUILD_CACHE, MEDIA_CACHE];

const OFFLINE_PATH = "/offline.html";
const START_PATH = "/browse";
const SHELL_URLS = [OFFLINE_PATH, "/manifest.webmanifest", "/brand/icons/light/icon-192.png", "/brand/icons/dark/icon-192.png"];

const PAGE_LIMIT = 60;
const BUILD_LIMIT = 800;
const MEDIA_LIMIT = 200;
const PAGE_REFRESH_MS = 10 * 60 * 1000;
const STORED_AT_HEADER = "x-vt-stored-at";
const BUILD_FILES_HEADER = "x-vt-build-files";

const OFFLINE_PAGE_PATTERNS = [
  /^\/browse(?:\/[^/]+){0,3}\/?$/,
  /^\/come-follow-me(?:\/[^/]+)?\/?$/,
  /^\/notes(?:\/library)?\/?$/,
];
const OFFLINE_PAGE_QUERY_KEYS = ["translation", "compare"];
const BUILD_ASSET_PATTERN = /(?:\/_next\/)?static\/(?:chunks|css|media)\/[A-Za-z0-9._~\-/]+\.(?:js|css|woff2?|png|jpe?g|svg|webp|avif)/g;
const MEDIA_PATTERN = /\.(?:png|jpe?g|webp|avif|gif|svg|ico|woff2?)$/i;
const UNHANDLED_PATH_PREFIXES = ["/api/", "/sw.js"];

let cacheWork = Promise.resolve();

function queueCacheWork(task) {
  const run = cacheWork.then(task);
  cacheWork = run.catch(() => undefined);
  return run;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && !CURRENT_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      );
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "cache-page" || typeof data.url !== "string") return;
  let url;
  try {
    url = new URL(data.url, self.location.origin);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  const key = offlinePageKey(url);
  if (key) event.waitUntil(refreshPage(key).catch(() => undefined));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (UNHANDLED_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(event, url));
    return;
  }
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(buildAsset(event, url));
    return;
  }
  if (url.pathname.startsWith("/_next/image") || MEDIA_PATTERN.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(event, MEDIA_CACHE, MEDIA_LIMIT));
  }
});

function startKey() {
  return new URL(START_PATH, self.location.origin).href;
}

function offlinePageKey(url) {
  if (!OFFLINE_PAGE_PATTERNS.some((pattern) => pattern.test(url.pathname))) return null;
  const key = new URL(url.pathname, url.origin);
  for (const name of OFFLINE_PAGE_QUERY_KEYS) {
    for (const value of url.searchParams.getAll(name)) key.searchParams.append(name, value);
  }
  return key.href;
}

function buildAssetKey(url) {
  return new URL(url.pathname, self.location.origin).href;
}

function isStorablePage(response) {
  return (
    response.ok &&
    response.type === "basic" &&
    !response.redirected &&
    (response.headers.get("Content-Type") || "").includes("text/html")
  );
}

function buildAssetUrls(html) {
  const urls = new Set();
  for (const match of html.matchAll(BUILD_ASSET_PATTERN)) {
    const path = match[0].startsWith("/_next/") ? match[0] : `/_next/${match[0]}`;
    urls.add(new URL(path, self.location.origin).href);
  }
  return [...urls];
}

function storedPageResponse(html, status, buildFiles) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      [STORED_AT_HEADER]: String(Date.now()),
      [BUILD_FILES_HEADER]: buildFiles.map((url) => new URL(url).pathname).join(" "),
    },
  });
}

async function storedPage(key) {
  return caches.match(key, { cacheName: PAGE_CACHE });
}

function storePage(key, response) {
  return queueCacheWork(async () => {
    const html = await response.text();
    const buildFiles = buildAssetUrls(html);
    if (!(await storeBuildAssets(buildFiles))) return;
    const pages = await caches.open(PAGE_CACHE);
    await pages.put(key, storedPageResponse(html, response.status, buildFiles));
    await trimPages(pages);
    await trimBuildCache();
  });
}

async function storeBuildAssets(urls) {
  const cache = await caches.open(BUILD_CACHE);
  const stored = await Promise.all(
    urls.map(async (url) => {
      try {
        if (await cache.match(url)) return true;
        const response = await fetch(url);
        if (!response.ok) return false;
        await cache.put(url, response);
        return true;
      } catch {
        return false;
      }
    }),
  );
  return stored.every(Boolean);
}

async function trimPages(pages) {
  const start = startKey();
  const keys = (await pages.keys()).filter((request) => request.url !== start);
  const excess = keys.length - PAGE_LIMIT;
  if (excess > 0) {
    await Promise.all(keys.slice(0, excess).map((key) => pages.delete(key)));
  }
}

async function trimBuildCache() {
  const build = await caches.open(BUILD_CACHE);
  const keys = await build.keys();
  if (keys.length <= BUILD_LIMIT) return;
  const pages = await caches.open(PAGE_CACHE);
  const needed = new Set();
  for (const request of await pages.keys()) {
    const page = await pages.match(request);
    for (const path of (page?.headers.get(BUILD_FILES_HEADER) ?? "").split(" ")) {
      if (path) needed.add(new URL(path, self.location.origin).href);
    }
  }
  const removable = keys.filter((request) => !needed.has(request.url));
  const excess = Math.min(removable.length, keys.length - BUILD_LIMIT);
  await Promise.all(removable.slice(0, excess).map((request) => build.delete(request)));
}

async function refreshPage(key) {
  const cached = await storedPage(key);
  const storedAt = Number(cached?.headers.get(STORED_AT_HEADER) ?? 0);
  if (cached && Date.now() - storedAt < PAGE_REFRESH_MS) return;
  const response = await fetch(key, { credentials: "same-origin", headers: { Accept: "text/html" } });
  if (isStorablePage(response)) await storePage(key, response);
}

function offlineReturnPath(url, key) {
  if (!key) return url.pathname;
  const keyUrl = new URL(key);
  return `${keyUrl.pathname}${keyUrl.search}`;
}

async function networkFirstPage(event, url) {
  const key = offlinePageKey(url);
  try {
    const preloaded = await event.preloadResponse;
    const response = preloaded ?? (await fetch(event.request));
    if (key && isStorablePage(response)) {
      const store = key === url.href ? storePage(key, response.clone()) : refreshPage(key);
      event.waitUntil(store.catch(() => undefined));
    }
    return response;
  } catch {
    if (key) {
      const page = await storedPage(key);
      if (page) return page;
    }
    if (url.pathname === OFFLINE_PATH) {
      const offline = await caches.match(OFFLINE_PATH, { cacheName: SHELL_CACHE, ignoreSearch: true });
      return offline ?? Response.error();
    }
    const offlineUrl = new URL(OFFLINE_PATH, self.location.origin);
    offlineUrl.searchParams.set("from", offlineReturnPath(url, key));
    return Response.redirect(offlineUrl.href, 302);
  }
}

async function buildAsset(event, url) {
  const key = buildAssetKey(url);
  const cached = await caches.match(key, { cacheName: BUILD_CACHE });
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(BUILD_CACHE)
        .then((cache) => cache.put(key, copy))
        .then(() => queueCacheWork(trimBuildCache))
        .catch(() => undefined),
    );
  }
  return response;
}

async function staleWhileRevalidate(event, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);
  const update = fetch(event.request).then((response) => {
    if (response.ok) {
      event.waitUntil(putLimited(cacheName, event.request, response.clone(), limit));
    }
    return response;
  });
  if (cached) {
    event.waitUntil(update.catch(() => undefined));
    return cached;
  }
  return update;
}

async function putLimited(cacheName, request, response, limit) {
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
  await trimCache(cache, limit);
}

async function trimCache(cache, limit) {
  const keys = await cache.keys();
  const excess = keys.length - limit;
  if (excess > 0) {
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
  }
}
