// The service worker, which lets the app open and search with no network once it has been
// visited online. It runs as a classic script, so it imports nothing.
//
// - The page and the build's files are saved when the worker installs, and served from
//   that copy, so the app opens at once on a poor connection.
// - The timetable is served stale-while-revalidate: the saved copy at once, while a fresh
//   one is fetched and saved for next time. The page asks whether the server answered, and
//   says it's offline if not.
// - A new deploy brings a new worker, which installs and waits. The next time the page
//   loads, it gets the new deploy's page and files, and the new worker takes over if no
//   other tab still runs the old version. A running page never changes version under it.

declare const self: ServiceWorkerGlobalScope;

/** Changes whenever any saved file does. Filled in when the app is built. */
const VERSION = "__VTIME_VERSION__";
/** The page and the build's files, relative to this script. Filled in when the app is built. */
const FILES: readonly string[] = ["__VTIME_FILES__"];

/**
 * Every version saves into a cache of its own. Pages for other projects on the same origin
 * share its Cache Storage, so the prefix also marks which caches are this app's.
 */
const PREFIX = "vtime-";
const CACHE = `${PREFIX}${VERSION}`;
const PAGE = new URL("index.html", self.registration.scope).href;
const TIMETABLE = new URL("timetable.json", self.registration.scope).href;

/** As long as the page waits for the timetable before trying a saved copy. */
const TIMEOUT = 15_000;

/** Whether the server answered the latest timetable request, for the page to ask. */
let lastCheck = Promise.resolve(true);

/** The newest saved copy of `request` in any of this app's caches. */
async function match(request: Request | string): Promise<Response | undefined> {
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX)).toReversed();
  for (const name of names) {
    const cache = await caches.open(name);
    const response = await cache.match(request, { ignoreVary: true });
    if (response !== undefined) {
      return response;
    }
  }
  return undefined;
}

/** The newest of this app's caches: a new version's while it waits to take over. */
async function newestCache(): Promise<Cache> {
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX));
  return caches.open(names.at(-1) ?? CACHE);
}

/** Fetches the timetable from the server, saving a good copy, which `save` waits for. */
async function fetchTimetable(save: (saving: Promise<unknown>) => void): Promise<Response> {
  const response = await fetch(TIMETABLE, {
    cache: "no-cache",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (response.ok) {
    const copy = response.clone();
    save(newestCache().then((cache) => cache.put(TIMETABLE, copy)));
  }
  return response;
}

async function timetable(event: FetchEvent): Promise<Response> {
  const saved = await match(TIMETABLE);
  const fresh = fetchTimetable((saving) => {
    event.waitUntil(saving.catch(() => undefined));
  });
  lastCheck = fresh.then(
    () => true,
    () => false,
  );
  if (saved === undefined) {
    return fresh;
  }
  event.waitUntil(lastCheck);
  return saved;
}

async function page(): Promise<Response> {
  // A new version waiting to take over does so now, before this page has any of the old
  // version's files, unless another tab still runs the old version. It takes over once
  // this request is done, so this page gets the new version's copy straight away.
  const waiting = self.registration.waiting;
  if (waiting !== null && (await self.clients.matchAll({ type: "window" })).length <= 1) {
    waiting.postMessage("take-over", []);
  }
  return (await match(PAGE)) ?? fetch(PAGE);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(FILES.map((file) => new Request(file, { cache: "no-cache" })));
      // So the app works offline after a single visit, whose own request for the timetable
      // came before there was a worker to save it. Without it, the app works once online.
      await cache
        .add(new Request(TIMETABLE, { cache: "no-cache", signal: AbortSignal.timeout(TIMEOUT) }))
        .catch(() => undefined);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== CACHE) {
          await caches.delete(name);
        }
      }
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "take-over") {
    event.waitUntil(self.skipWaiting());
  } else if (event.data === "timetable-checked") {
    const port = event.ports[0];
    event.waitUntil(lastCheck.then((answered) => port?.postMessage(answered)));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  url.search = "";
  if (url.href === TIMETABLE) {
    event.respondWith(timetable(event));
  } else if (
    request.mode === "navigate" &&
    (url.href === PAGE || url.href === self.registration.scope)
  ) {
    event.respondWith(page());
  } else {
    event.respondWith(match(request).then((saved) => saved ?? fetch(request)));
  }
});
