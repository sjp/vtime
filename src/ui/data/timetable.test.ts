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
function mockFetch(respond: () => Response | Promise<Response>) {
  const fetch = vi.fn<() => Promise<Response>>(() => {
    try {
      return Promise.resolve(respond());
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
  expect(fetch).toHaveBeenCalledWith("./timetable.json", { cache: "no-cache" });
  const state = timetableState.value;
  if (state.status !== "ready") {
    throw new Error(`Expected ready, got ${JSON.stringify(state)}`);
  }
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
