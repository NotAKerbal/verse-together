// @vitest-environment node
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import manifest from "../src/app/manifest";
import { isAppleTouchDevice } from "../src/lib/installPrompt";

const ROOT = join(import.meta.dirname, "..");
const ORIGIN = "https://versetogether.test";

function pngSize(path: string) {
  const bytes = readFileSync(path);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("web app manifest", () => {
  const app = manifest();

  test("opens as a standalone app on the library", () => {
    expect(app.display).toBe("standalone");
    expect(app.start_url).toBe("/browse");
    expect(app.scope).toBe("/");
    expect(app.id).toBe("/");
    expect(app.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(app.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  test("every icon exists at the size it claims, with a 512px maskable icon", () => {
    const icons = [...(app.icons ?? []), ...(app.shortcuts ?? []).flatMap((shortcut) => shortcut.icons ?? [])];
    for (const icon of icons) {
      const path = join(ROOT, "public", icon.src);
      expect(existsSync(path), icon.src).toBe(true);
      const { width, height } = pngSize(path);
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
    expect(app.icons?.some((icon) => icon.purpose === "maskable" && icon.sizes === "512x512")).toBe(true);
    expect(app.icons?.some((icon) => icon.purpose === "any" && icon.sizes === "192x192")).toBe(true);
  });
});

test("Apple touch devices are recognised, including iPads that report a Mac", () => {
  expect(isAppleTouchDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(true);
  expect(isAppleTouchDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
  expect(isAppleTouchDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
  expect(isAppleTouchDevice("Mozilla/5.0 (Linux; Android 15; Pixel 9)", 5)).toBe(false);
});

type Listener = (event: unknown) => void;

const failingWrites = new Set<string>();

class FakeCache {
  entries = new Map<string, Response>();

  async match(request: Request | string, options?: { ignoreSearch?: boolean }) {
    const url = new URL(typeof request === "string" ? request : request.url, ORIGIN);
    const key = options?.ignoreSearch ? `${url.origin}${url.pathname}` : url.href;
    for (const [stored, response] of this.entries) {
      const storedUrl = new URL(stored);
      const storedKey = options?.ignoreSearch ? `${storedUrl.origin}${storedUrl.pathname}` : storedUrl.href;
      if (storedKey === key) return response.clone();
    }
    return undefined;
  }

  async put(request: Request | string, response: Response) {
    const url = new URL(typeof request === "string" ? request : request.url, ORIGIN).href;
    if (failingWrites.has(new URL(url).pathname)) throw new DOMException("Quota exceeded", "QuotaExceededError");
    this.entries.delete(url);
    this.entries.set(url, response);
  }

  async add(request: string) {
    const response = await this.fetcher(new Request(new URL(request, ORIGIN)));
    await this.put(request, response);
  }

  async addAll(requests: string[]) {
    await Promise.all(requests.map((request) => this.add(request)));
  }

  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url));
  }

  async delete(request: Request | string) {
    return this.entries.delete(new URL(typeof request === "string" ? request : request.url, ORIGIN).href);
  }

  constructor(private fetcher: (request: Request) => Promise<Response>) {}
}

function loadServiceWorker(network: (request: Request) => Promise<Response>) {
  const listeners = new Map<string, Listener>();
  const stores = new Map<string, FakeCache>();
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new FakeCache(network));
      return stores.get(name)!;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
    async match(request: Request | string, options?: { cacheName?: string; ignoreSearch?: boolean }) {
      const names = options?.cacheName ? [options.cacheName] : [...stores.keys()];
      for (const name of names) {
        const found = await stores.get(name)?.match(request, options);
        if (found) return found;
      }
      return undefined;
    },
  };
  const self = {
    location: new URL(ORIGIN),
    registration: { navigationPreload: { enable: async () => undefined } },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
  };
  runInNewContext(readFileSync(join(ROOT, "public/sw.js"), "utf8"), {
    self,
    caches,
    fetch: (input: Request | string, init?: RequestInit) =>
      network(typeof input === "string" ? new Request(new URL(input, ORIGIN), init) : input),
    URL,
    Request,
    Response,
    Promise,
  });

  async function lifecycle(type: "install" | "activate") {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)!({ waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  }

  async function dispatch(request: Request) {
    let responded: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    listeners.get("fetch")!({
      request,
      preloadResponse: Promise.resolve(undefined),
      respondWith: (response: Promise<Response>) => {
        responded = response;
      },
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    });
    const response = responded ? await responded : undefined;
    await Promise.all(pending);
    return response;
  }

  async function message(data: unknown) {
    const pending: Promise<unknown>[] = [];
    listeners.get("message")!({ data, waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  }

  async function pageKeys() {
    const store = stores.get("vt-pages-v1");
    return store ? [...store.entries.keys()].map((url) => url.replace(ORIGIN, "")) : [];
  }

  return { lifecycle, dispatch, message, pageKeys, stores };
}

function cacheKeys(worker: ReturnType<typeof loadServiceWorker>, name: string) {
  return [...(worker.stores.get(name)?.entries.keys() ?? [])].map((url) => url.replace(ORIGIN, ""));
}

function navigation(path: string) {
  const request = new Request(new URL(path, ORIGIN));
  Object.defineProperty(request, "mode", { value: "navigate" });
  return request;
}

function htmlResponse(body: string) {
  return new Response(body, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

function pageServer(state: { online: boolean; requests: string[] }) {
  return async (request: Request) => {
    const url = new URL(request.url);
    state.requests.push(`${url.pathname}${url.search}`);
    if (!state.online) throw new TypeError("offline");
    if (url.pathname.startsWith("/_next/static/")) return basic(new Response(`asset ${url.pathname}`));
    return basic(
      htmlResponse(
        `page ${url.pathname}${url.search}<script src="/_next/static/chunks/main.js"></script>` +
          `<script>self.__next_f.push([1,"I[1,[\\"static/chunks/route.js\\"]]"])</script>`,
      ),
    );
  };
}

function basic(response: Response) {
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
}

describe("service worker", () => {
  test("leaves API, auth, cross-origin, non-GET and router payload requests to the network", async () => {
    const worker = loadServiceWorker(pageServer({ online: true, requests: [] }));
    expect(await worker.dispatch(navigation("/api/auth/callback/google"))).toBeUndefined();
    expect(await worker.dispatch(new Request(`${ORIGIN}/api/feedback`, { method: "POST", body: "x" }))).toBeUndefined();
    expect(await worker.dispatch(new Request("https://example.convex.cloud/api/query"))).toBeUndefined();
    expect(await worker.dispatch(new Request(`${ORIGIN}/browse`, { headers: { RSC: "1" } }))).toBeUndefined();
  });

  test("keeps reader pages, with the build files they need, and shows them again offline", async () => {
    const state = { online: true, requests: [] as string[] };
    const worker = loadServiceWorker(pageServer(state));
    await worker.lifecycle("install");
    await worker.lifecycle("activate");

    const fresh = await worker.dispatch(navigation("/browse/bookofmormon/alma/32"));
    expect(await fresh!.text()).toContain("page /browse/bookofmormon/alma/32");
    expect(await worker.pageKeys()).toEqual(["/browse/bookofmormon/alma/32"]);
    expect(cacheKeys(worker, "vt-build-v1")).toEqual(["/_next/static/chunks/main.js", "/_next/static/chunks/route.js"]);

    state.online = false;
    const cached = await worker.dispatch(navigation("/browse/bookofmormon/alma/32?v=21"));
    expect(await cached!.text()).toContain("page /browse/bookofmormon/alma/32");
    const chunk = await worker.dispatch(new Request(`${ORIGIN}/_next/static/chunks/route.js?dpl=dpl_123`));
    expect(await chunk!.text()).toBe("asset /_next/static/chunks/route.js");
  });

  test("the start page and the build files of every kept page are never pushed out", async () => {
    const state = { online: true, requests: [] as string[] };
    const worker = loadServiceWorker(pageServer(state));
    await worker.lifecycle("install");
    expect(await worker.pageKeys()).toEqual([]);
    await worker.message({ type: "cache-page", url: `${ORIGIN}/browse` });
    expect(await worker.pageKeys()).toEqual(["/browse"]);
    const build = worker.stores.get("vt-build-v1")!;
    for (let index = 0; index < 805; index += 1) {
      build.entries.set(`${ORIGIN}/_next/static/chunks/old-${index}.js`, new Response("old"));
    }
    for (let chapter = 1; chapter <= 62; chapter += 1) {
      await worker.dispatch(navigation(`/browse/oldtestament/psalms/${chapter}`));
    }
    const pages = await worker.pageKeys();
    expect(pages).toHaveLength(61);
    expect(pages).toContain("/browse");
    expect(cacheKeys(worker, "vt-build-v1")).toHaveLength(800);
    expect(cacheKeys(worker, "vt-build-v1")).toEqual(
      expect.arrayContaining(["/_next/static/chunks/main.js", "/_next/static/chunks/route.js"]),
    );

    state.online = false;
    const start = await worker.dispatch(navigation("/browse"));
    expect(await start!.text()).toContain("page /browse");
    const chunk = await worker.dispatch(new Request(`${ORIGIN}/_next/static/chunks/main.js`));
    expect(await chunk!.text()).toBe("asset /_next/static/chunks/main.js");
  });

  test("a trim started by an asset request never removes a file a page being stored needs", async () => {
    const state = { online: true, requests: [] as string[] };
    const server = pageServer(state);
    const worker = loadServiceWorker(server);
    const build = new FakeCache(server);
    const pages = new FakeCache(server);
    worker.stores.set("vt-build-v1", build);
    worker.stores.set("vt-pages-v1", pages);
    for (const name of ["main", "route"]) {
      build.entries.set(`${ORIGIN}/_next/static/chunks/${name}.js`, new Response(`asset /_next/static/chunks/${name}.js`));
    }
    for (let index = 0; index < 805; index += 1) {
      build.entries.set(`${ORIGIN}/_next/static/chunks/old-${index}.js`, new Response("old"));
    }
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let firstRead = true;
    const readKeys = pages.keys.bind(pages);
    pages.keys = async () => {
      const snapshot = await readKeys();
      if (firstRead) {
        firstRead = false;
        await gate;
      }
      return snapshot;
    };

    const asset = worker.dispatch(new Request(`${ORIGIN}/_next/static/chunks/other.js`));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const chapter = worker.dispatch(navigation("/browse/newtestament/john/4"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    await Promise.all([asset, chapter]);

    expect(await worker.pageKeys()).toEqual(["/browse/newtestament/john/4"]);
    expect(cacheKeys(worker, "vt-build-v1")).toEqual(
      expect.arrayContaining(["/_next/static/chunks/main.js", "/_next/static/chunks/route.js"]),
    );
  });

  test("a page refresh that can't be written keeps the previous copy and its build files", async () => {
    const state = { online: true, requests: [] as string[], version: "one" };
    const server = pageServer(state);
    const worker = loadServiceWorker(async (request) => {
      const response = await server(request);
      if (new URL(request.url).pathname !== "/browse") return response;
      const html = (await response.text()).replace("main.js", `main-${state.version}.js`);
      return basic(htmlResponse(html));
    });
    await worker.message({ type: "cache-page", url: `${ORIGIN}/browse` });

    state.version = "two";
    failingWrites.add("/_next/static/chunks/main-two.js");
    try {
      await worker.dispatch(navigation("/browse"));
    } finally {
      failingWrites.clear();
    }

    state.online = false;
    const start = await worker.dispatch(navigation("/browse"));
    expect(await start!.text()).toContain("main-one.js");
    const chunk = await worker.dispatch(new Request(`${ORIGIN}/_next/static/chunks/main-one.js`));
    expect(await chunk!.text()).toBe("asset /_next/static/chunks/main-one.js");

    state.online = true;
    await worker.dispatch(navigation("/browse"));
    state.online = false;
    const refreshed = await worker.dispatch(navigation("/browse"));
    expect(await refreshed!.text()).toContain("main-two.js");
  });

  test("a page whose build files didn't all download isn't kept, so the next visit tries again", async () => {
    const state = { online: true, requests: [] as string[] };
    const server = pageServer(state);
    let chunkAvailable = false;
    const worker = loadServiceWorker(async (request) => {
      if (new URL(request.url).pathname === "/_next/static/chunks/route.js" && !chunkAvailable) {
        throw new TypeError("network blip");
      }
      return server(request);
    });
    await worker.message({ type: "cache-page", url: `${ORIGIN}/browse/newtestament/john/4` });
    expect(await worker.pageKeys()).toEqual([]);

    chunkAvailable = true;
    await worker.message({ type: "cache-page", url: `${ORIGIN}/browse/newtestament/john/4` });
    expect(await worker.pageKeys()).toEqual(["/browse/newtestament/john/4"]);
    expect(cacheKeys(worker, "vt-build-v1")).toContain("/_next/static/chunks/route.js");
  });

  test("stores a chapter from its own clean address, so other query values never reach the cache", async () => {
    const state = { online: true, requests: [] as string[] };
    const worker = loadServiceWorker(pageServer(state));
    await worker.dispatch(navigation("/browse/newtestament/john/3?translation=BSB&compare=KJV&utm_source=marker"));
    expect(await worker.pageKeys()).toEqual(["/browse/newtestament/john/3?translation=BSB&compare=KJV"]);
    const stored = await worker.stores
      .get("vt-pages-v1")!
      .match(`${ORIGIN}/browse/newtestament/john/3?translation=BSB&compare=KJV`);
    const html = await stored!.text();
    expect(html).toContain("page /browse/newtestament/john/3?translation=BSB&compare=KJV");
    expect(html).not.toContain("marker");
  });

  test("never keeps account, sign-in, reset or other private pages", async () => {
    const worker = loadServiceWorker(pageServer({ online: true, requests: [] }));
    for (const path of ["/reset-password?token=secret", "/sign-in", "/account", "/resources/manage", "/search?q=faith", "/insights/abc"]) {
      await worker.dispatch(navigation(path));
      await worker.message({ type: "cache-page", url: `${ORIGIN}${path}` });
    }
    expect(await worker.pageKeys()).toEqual([]);
  });

  test("keeps a page opened by in-app navigation when the app reports it", async () => {
    const state = { online: true, requests: [] as string[] };
    const worker = loadServiceWorker(pageServer(state));
    await worker.message({ type: "cache-page", url: `${ORIGIN}/browse/newtestament/john/4` });
    await worker.message({ type: "cache-page", url: `${ORIGIN}/browse/newtestament/john/4` });
    await worker.message({ type: "cache-page", url: "https://elsewhere.example/browse/newtestament/john/5" });
    expect(await worker.pageKeys()).toEqual(["/browse/newtestament/john/4"]);
    expect(state.requests.filter((path) => path === "/browse/newtestament/john/4")).toHaveLength(1);

    state.online = false;
    const cached = await worker.dispatch(navigation("/browse/newtestament/john/4"));
    expect(await cached!.text()).toContain("page /browse/newtestament/john/4");
  });

  test("sends a page it never kept to the offline page, which remembers where to return", async () => {
    const state = { online: true, requests: [] as string[] };
    const worker = loadServiceWorker(pageServer(state));
    await worker.lifecycle("install");
    state.online = false;

    const redirect = await worker.dispatch(navigation("/browse/newtestament/john/9?translation=BSB&utm_source=x"));
    expect(redirect!.status).toBe(302);
    expect(redirect!.headers.get("Location")).toBe(
      `${ORIGIN}/offline.html?from=${encodeURIComponent("/browse/newtestament/john/9?translation=BSB")}`,
    );
    const reset = await worker.dispatch(navigation("/reset-password?token=secret"));
    expect(reset!.headers.get("Location")).toBe(`${ORIGIN}/offline.html?from=${encodeURIComponent("/reset-password")}`);

    const offline = await worker.dispatch(navigation("/offline.html?from=%2Fnotes"));
    expect(await offline!.text()).toContain("page /offline.html");
  });

  test("serves built assets from the cache once fetched", async () => {
    const state = { online: true, requests: [] as string[] };
    const worker = loadServiceWorker(pageServer(state));
    const chunk = `${ORIGIN}/_next/static/chunks/app.js`;
    await worker.dispatch(new Request(chunk));
    const again = await worker.dispatch(new Request(chunk));
    expect(await again!.text()).toBe("asset /_next/static/chunks/app.js");
    expect(state.requests.filter((path) => path === "/_next/static/chunks/app.js")).toHaveLength(1);
  });

  test("activation removes only this app's outdated caches", async () => {
    const worker = loadServiceWorker(pageServer({ online: true, requests: [] }));
    for (const name of ["vt-pages-v0", "other-app-cache"]) {
      worker.stores.set(name, new FakeCache(pageServer({ online: true, requests: [] })));
    }
    await worker.lifecycle("activate");
    expect(worker.stores.has("vt-pages-v0")).toBe(false);
    expect(worker.stores.has("other-app-cache")).toBe(true);
  });
});

function offlineReturnTarget(search: string) {
  const html = readFileSync(join(ROOT, "public/offline.html"), "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
  let assigned = "";
  const handlers: Record<string, () => void> = {};
  const location = new URL(`${ORIGIN}/offline.html${search}`);
  runInNewContext(script, {
    URL,
    URLSearchParams,
    document: { getElementById: () => ({ addEventListener: (_: string, handler: () => void) => (handlers.click = handler) }) },
    window: {
      location: { search: location.search, origin: location.origin, assign: (target: string) => (assigned = target) },
      addEventListener: () => undefined,
    },
  });
  handlers.click();
  return assigned;
}

test("the offline page returns only to a page on this site", () => {
  expect(offlineReturnTarget(`?from=${encodeURIComponent("/browse/newtestament/john/3?translation=BSB")}`)).toBe(
    `${ORIGIN}/browse/newtestament/john/3?translation=BSB`,
  );
  expect(new URL(offlineReturnTarget(`?from=${encodeURIComponent("/.//evil.example/x")}`)).origin).toBe(ORIGIN);
  expect(new URL(offlineReturnTarget(`?from=${encodeURIComponent("/..//evil.example")}`)).origin).toBe(ORIGIN);
  expect(offlineReturnTarget(`?from=${encodeURIComponent("//evil.example")}`)).toBe("/browse");
  expect(offlineReturnTarget(`?from=${encodeURIComponent("https://evil.example/")}`)).toBe("/browse");
  expect(offlineReturnTarget("")).toBe("/browse");
});
