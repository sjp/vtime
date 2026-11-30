import { fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { act } from "../test/act.ts";
import { App } from "./App.tsx";
import { loadTimetable } from "./data/timetable.ts";

/** Answers each fetch with the next response in turn. */
function mockFetch(...responses: (() => Response)[]) {
  const fetch = vi.fn<() => Promise<Response>>(() => {
    const respond = responses.shift();
    if (respond === undefined) {
      return Promise.reject(new Error("Unexpected fetch"));
    }
    try {
      return Promise.resolve(respond());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const ready = () =>
  new Response(JSON.stringify(realJson), { headers: { "content-type": "application/json" } });
const offline = () => {
  throw new TypeError("Failed to fetch");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

test("shows the heading and the timetable data attribution", () => {
  render(<App />);
  expect(screen.getByRole("heading", { level: 1, name: "vtime" })).toBeDefined();
  const footer = screen.getByRole("contentinfo");
  expect(footer.textContent).toContain(
    "Timetable data © State of Victoria (Department of Transport and Planning), CC BY 4.0",
  );
  expect(screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(
    "https://opendata.transport.vic.gov.au/",
  );
});

test("is busy with a loading skeleton until the timetable is ready", async () => {
  mockFetch(ready);
  const loaded = loadTimetable();
  render(<App />);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
  expect(screen.getByRole("status").textContent).toBe("Loading the timetable…");
  await act(() => loaded);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("false");
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("offers to retry after a network error, and loads on retry", async () => {
  const fetch = mockFetch(offline, ready);
  await act(() => loadTimetable());
  render(<App />);
  expect(screen.getByRole("alert").textContent).toContain(
    "Couldn't load the timetable. Check your connection and try again.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  // Neither the error nor the loading status shows once the timetable is ready.
  await vi.waitFor(() => {
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("false");
});

test("says when the timetable is missing", async () => {
  mockFetch(() => new Response("Not found", { status: 404 }));
  await act(() => loadTimetable());
  render(<App />);
  expect(screen.getByRole("alert").textContent).toContain(
    "The timetable isn't available right now.",
  );
});

test("asks for a reload when the timetable is newer than the app", async () => {
  mockFetch(
    () =>
      new Response(JSON.stringify({ ...realJson, version: 2 }), {
        headers: { "content-type": "application/json" },
      }),
  );
  await act(() => loadTimetable());
  const reload = vi.fn<() => void>();
  vi.stubGlobal("location", { reload });
  render(<App />);
  expect(screen.getByRole("alert").textContent).toContain(
    "This page is out of date, please reload.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(reload).toHaveBeenCalledOnce();
});
