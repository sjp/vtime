import { afterEach, expect, test, vi } from "vitest";
import realJson from "../../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { loadTimetable, timetableState } from "./timetable.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Answers every fetch with `respond`'s response, or fails it with what `respond` throws. */
function mockFetch(respond: (init: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>((_url, init) => {
    try {
      return Promise.resolve(respond(init));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("loads, checks and indexes the timetable", async () => {
  const fetch = mockFetch(() => jsonResponse(realJson));
  const loading = loadTimetable();
  expect(timetableState.value).toEqual({ status: "loading" });
  await loading;
  expect(fetch).toHaveBeenCalledWith("./timetable.json", requestWith("no-cache"));
  const state = timetableState.value;
  if (state.status !== "ready") {
    throw new Error(`Expected ready, got ${JSON.stringify(state)}`);
  }
  expect(state.unchecked).toBe(false);
  expect(state.timetable.stations).toHaveLength(realJson.stations.length);
  const sss = state.index.stationByCode.get("SSS") ?? -1;
  expect(state.timetable.stations[sss]?.code).toBe("SSS");
  expect(state.index.stationTrips[sss]?.length).toBeGreaterThan(0);
});

test("reports a missing timetable", async () => {
  mockFetch(() => new Response("Not found", { status: 404 }));
  await loadTimetable();
  expect(timetableState.value).toMatchObject({ status: "error", kind: "missing" });
});

test("treats an HTML page served in place of the timetable as missing", async () => {
  mockFetch(
    () =>
      new Response("<!doctype html><title>vtime</title>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
  );
  await loadTimetable();
  expect(timetableState.value).toMatchObject({ status: "error", kind: "missing" });
});

test("reports a failed request as a network error", async () => {
  mockFetch(() => {
    throw new TypeError("Failed to fetch");
  });
  await loadTimetable();
  expect(timetableState.value).toEqual({
    status: "error",
    kind: "network",
    message: "Failed to fetch",
  });
});

test("reports a server error as a network error", async () => {
  mockFetch(() => new Response("Oops", { status: 503 }));
  await loadTimetable();
  expect(timetableState.value).toEqual({ status: "error", kind: "network", message: "HTTP 503" });
});

test("reports a timetable in another format version as a format error", async () => {
  mockFetch(() => jsonResponse({ ...realJson, version: 2 }));
  await loadTimetable();
  expect(timetableState.value).toEqual({
    status: "error",
    kind: "format",
    message: "Invalid timetable at version: expected format version 1, got 2",
  });
});

test("reports a file that isn't JSON as a format error", async () => {
  mockFetch(() => new Response("{", { headers: { "content-type": "application/json" } }));
  await loadTimetable();
  expect(timetableState.value).toMatchObject({ status: "error", kind: "format" });
});

test("loads on retry after a failure", async () => {
  mockFetch(() => {
    throw new TypeError("Failed to fetch");
  });
  await loadTimetable();
  expect(timetableState.value.status).toBe("error");
  mockFetch(() => jsonResponse(realJson));
  await loadTimetable();
  expect(timetableState.value.status).toBe("ready");
});

test("keeps the latest load's result when an earlier one finishes last", async () => {
  const answers: ((response: Response) => void)[] = [];
  mockFetch(
    () =>
      new Promise<Response>((resolve) => {
        answers.push(resolve);
      }),
  );
  const first = loadTimetable();
  mockFetch(() => jsonResponse(realJson));
  await loadTimetable();
  answers[0]?.(new Response("Not found", { status: 404 }));
  await first;
  expect(timetableState.value.status).toBe("ready");
});

/** A request that never gets an answer, failing only when its signal aborts it. */
function stalled(init: RequestInit): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      reject(abortReason(init));
    });
  });
}

/** Why a request's signal aborted it, as the error fetch would fail with. */
function abortReason(init: RequestInit): Error {
  const reason: unknown = init.signal?.reason;
  return reason instanceof Error ? reason : new Error(String(reason));
}

/** The init a fetch is expected to be made with: a cache mode and an abort signal. */
function requestWith(cache: RequestCache) {
  return { cache, signal: expect.any(AbortSignal) as unknown };
}

test("gives up on a request that never answers within 20 s, and offers to retry", async () => {
  const fetch = mockFetch(stalled);
  const loading = loadTimetable();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(timetableState.value).toEqual({ status: "loading" });
  // The fallback to a saved copy has no answer either.
  expect(fetch).toHaveBeenLastCalledWith("./timetable.json", requestWith("force-cache"));
  await vi.advanceTimersByTimeAsync(5_000);
  await loading;
  expect(timetableState.value).toEqual({
    status: "error",
    kind: "network",
    message: "The timetable didn't arrive within 15 s",
  });
});

test("gives up on a download that stalls partway", async () => {
  mockFetch((init) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"version":'));
        init.signal?.addEventListener("abort", () => {
          controller.error(abortReason(init));
        });
      },
    });
    return new Response(body, { headers: { "content-type": "application/json" } });
  });
  const loading = loadTimetable();
  await vi.advanceTimersByTimeAsync(20_000);
  await loading;
  expect(timetableState.value).toMatchObject({ status: "error", kind: "network" });
});

test("uses the browser's saved copy when the server can't be reached, and says so", async () => {
  const fetch = mockFetch((init) => {
    if (init.cache === "force-cache") {
      return jsonResponse(realJson);
    }
    throw new TypeError("Failed to fetch");
  });
  await loadTimetable();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(timetableState.value).toMatchObject({ status: "ready", unchecked: true });
});

test("uses the saved copy when the server stalls", async () => {
  mockFetch((init) => (init.cache === "force-cache" ? jsonResponse(realJson) : stalled(init)));
  const loading = loadTimetable();
  await vi.advanceTimersByTimeAsync(15_000);
  await loading;
  expect(timetableState.value).toMatchObject({ status: "ready", unchecked: true });
});

test("doesn't fall back to a saved copy when the server answers with an error", async () => {
  const fetch = mockFetch(() => new Response("Oops", { status: 503 }));
  await loadTimetable();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(timetableState.value).toMatchObject({ status: "error", kind: "network" });
});

test("shows an error with Retry, and logs it, when loading fails unexpectedly", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  // A response the app can't read at all, standing in for a bug in the load path.
  mockFetch(() => ({ ok: true, status: 200, headers: null }) as unknown as Response);
  await loadTimetable();
  expect(timetableState.value).toMatchObject({ status: "error", kind: "unexpected" });
  expect(log).toHaveBeenCalledWith(expect.any(TypeError));
  log.mockRestore();
});

/** Stands in for the request the page starts before the app runs. */
function earlyRequest(respond: (signal: AbortSignal) => Promise<Response>): AbortController {
  const controller = new AbortController();
  window.vtimeTimetable = { response: respond(controller.signal), controller };
  return controller;
}

test("takes over the request the page started, and makes its own on retry", async () => {
  earlyRequest(() => Promise.resolve(jsonResponse(realJson)));
  const fetch = mockFetch(() => jsonResponse(realJson));
  await loadTimetable();
  expect(fetch).not.toHaveBeenCalled();
  expect(timetableState.value).toMatchObject({ status: "ready", unchecked: false });
  expect(window.vtimeTimetable).toBe("taken");
  await loadTimetable();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("./timetable.json", requestWith("no-cache"));
});

test("gives up on the page's request when it stalls, and falls back to a saved copy", async () => {
  const early = earlyRequest((signal) => stalled({ signal }));
  const fetch = mockFetch(() => jsonResponse(realJson));
  const loading = loadTimetable();
  await vi.advanceTimersByTimeAsync(15_000);
  await loading;
  expect(early.signal.reason).toMatchObject({ name: "TimeoutError" });
  expect(fetch).toHaveBeenCalledExactlyOnceWith("./timetable.json", requestWith("force-cache"));
  expect(timetableState.value).toMatchObject({ status: "ready", unchecked: true });
});

test("marks the page's request taken when there is none yet, so none starts later", async () => {
  delete window.vtimeTimetable;
  mockFetch(() => jsonResponse(realJson));
  await loadTimetable();
  expect(window.vtimeTimetable).toBe("taken");
});

test("keeps when the server sent the timetable, from its Date header", async () => {
  mockFetch(
    () =>
      new Response(JSON.stringify(realJson), {
        headers: { "content-type": "application/json", date: "Sun, 29 Nov 2026 22:00:00 GMT" },
      }),
  );
  await loadTimetable();
  expect(timetableState.value).toMatchObject({
    status: "ready",
    savedAt: Date.UTC(2026, 10, 29, 22),
  });
});

/** Stands in for a service worker controlling the page, which answers `checked`. */
function controlledBy(checked: boolean): void {
  const controller = {
    postMessage: (message: unknown, [port]: MessagePort[]) => {
      expect(message).toBe("timetable-checked");
      port?.postMessage(checked);
    },
  };
  vi.stubGlobal("navigator", { serviceWorker: { controller } });
}

test("says the timetable is a saved copy when the service worker couldn't check it", async () => {
  controlledBy(false);
  mockFetch(() => jsonResponse(realJson));
  await loadTimetable();
  expect(timetableState.value).toMatchObject({ status: "ready", unchecked: false });
  await vi.waitFor(() => {
    expect(timetableState.value).toMatchObject({ status: "ready", unchecked: true });
  });
});

test("doesn't when the service worker checked the timetable with the server", async () => {
  controlledBy(true);
  mockFetch(() => jsonResponse(realJson));
  await loadTimetable();
  await vi.advanceTimersByTimeAsync(100);
  expect(timetableState.value).toMatchObject({ status: "ready", unchecked: false });
});
