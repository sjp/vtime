import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  delete window.vtimeTimetable;
});

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function run(): Promise<ReturnType<typeof vi.fn<Fetch>>> {
  const fetch = vi.fn<Fetch>(() => Promise.resolve(new Response("{}")));
  vi.stubGlobal("fetch", fetch);
  await import("./earlyTimetable.ts");
  return fetch;
}

test("starts the app's first timetable request and leaves it for the app", async () => {
  const fetch = await run();
  // The same request the app makes first when the page hasn't started one.
  expect(fetch).toHaveBeenCalledExactlyOnceWith("./timetable.json", {
    cache: "no-cache",
    signal: expect.any(AbortSignal) as unknown,
  });
  const early = window.vtimeTimetable;
  if (typeof early !== "object") {
    throw new TypeError("No request was left for the app");
  }
  expect(await early.response).toBeInstanceOf(Response);
});

test("starts nothing when the app has already made its own request", async () => {
  window.vtimeTimetable = "taken";
  const fetch = await run();
  expect(fetch).not.toHaveBeenCalled();
  expect(window.vtimeTimetable).toBe("taken");
});

// Vitest fails the run on an unhandled rejection, so this fails if the request isn't
// handled until the app takes it.
test("doesn't leave a failed request unhandled before the app takes it", async () => {
  vi.useRealTimers();
  // A plain function: a mock would handle the rejection itself by recording it.
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  await import("./earlyTimetable.ts");
  await new Promise((resolve) => {
    setTimeout(resolve, 10);
  });
  expect(window.vtimeTimetable).toMatchObject({ response: expect.any(Promise) as unknown });
});
