import { fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { act } from "../test/act.ts";
import { App } from "./App.tsx";
import { loadTimetable } from "./data/timetable.ts";
import { startState } from "./state.ts";
import { writeRecents } from "./storage.ts";
import { itemAt } from "./itemAt.ts";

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

let stop: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
});

/** Opens the app at an address, with the fixture timetable loaded. */
async function open(search = ""): Promise<void> {
  history.replaceState(null, "", `/${search}`);
  mockFetch(ready);
  await act(() => loadTimetable());
  stop = startState();
  render(<App />);
}

test("shows the heading, the scheduled-times-only disclaimer and the data attribution", () => {
  render(<App />);
  expect(screen.getByRole("heading", { level: 1, name: "vtime" })).toBeDefined();
  const footer = screen.getByRole("contentinfo");
  expect(footer.textContent).toContain(
    "Timetable data © State of Victoria (Department of Transport and Planning), adapted from its GTFS Schedule feed, CC BY 4.0.",
  );
  const licence = screen.getByRole("link", { name: "CC BY 4.0" });
  expect(licence.getAttribute("href")).toBe("https://creativecommons.org/licenses/by/4.0/");
  const source = screen.getByRole("link", { name: "GTFS Schedule feed" });
  expect(source.getAttribute("href")).toBe("https://opendata.transport.vic.gov.au/");
  for (const link of [licence, source]) {
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  }
  expect(footer.textContent).toContain(
    "Scheduled times only. No platforms, delays or cancellations. Check vline.com.au before you travel.",
  );
  const vline = screen.getByRole("link", { name: "vline.com.au" });
  expect(vline.getAttribute("href")).toBe("https://www.vline.com.au/");
  // It opens in a new tab, without giving V/Line's page a handle on this one.
  expect(vline.getAttribute("target")).toBe("_blank");
  expect(vline.getAttribute("rel")).toBe("noopener noreferrer");
});

test("is busy with a loading skeleton until the timetable is ready", async () => {
  mockFetch(ready);
  const loaded = loadTimetable();
  render(<App />);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
  expect(screen.getByRole("status").textContent).toBe("Loading the timetable…");
  await act(() => loaded);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("false");
  // Only the empty status region for address problems is left.
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("offers to retry after a network error, and loads on retry", async () => {
  // The first load tries the server, then a saved copy, and neither answers.
  const fetch = mockFetch(offline, offline, ready);
  await act(() => loadTimetable());
  render(<App />);
  expect(screen.getByRole("alert").textContent).toContain(
    "Couldn't load the timetable. Check your connection and try again.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  // Neither the error nor the loading status shows once the timetable is ready.
  await vi.waitFor(() => {
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
  });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("false");
});

test("opens the saved timetable when offline, saying when it was saved", async () => {
  history.replaceState(null, "", "/?from=SSS&to=LRA");
  // Sent at 9:00 on Monday 30 November in Melbourne.
  const saved = () =>
    new Response(JSON.stringify(realJson), {
      headers: { "content-type": "application/json", date: "Sun, 29 Nov 2026 22:00:00 GMT" },
    });
  mockFetch(offline, saved);
  await act(() => loadTimetable());
  stop = startState();
  render(<App />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect([...document.querySelectorAll(".warning")].map((banner) => banner.textContent)).toEqual([
    "Offline: showing the timetable saved on Mon 30 Nov.",
  ]);
  expect(document.querySelector(".journey")).not.toBeNull();
});

test("offers to retry after an unexpected error, and loads on retry", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetch = mockFetch(
    () => ({ ok: true, status: 200, headers: null }) as unknown as Response,
    ready,
  );
  await act(() => loadTimetable());
  render(<App />);
  expect(screen.getByRole("alert").textContent).toContain(
    "Something went wrong loading the timetable. Please try again.",
  );
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => {
    expect(screen.queryByRole("alert")).toBeNull();
  });
  expect(fetch).toHaveBeenCalledTimes(2);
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

describe("once the timetable is ready", () => {
  const picker = (name: string) => screen.getByRole<HTMLInputElement>("combobox", { name });

  test("fills the pickers from the address", async () => {
    await open("?from=SSS&to=LRA");
    expect(picker("From").value).toBe("Southern Cross");
    expect(picker("To").value).toBe("Lara");
  });

  test("starts with empty pickers and a hint the first time", async () => {
    await open();
    expect(picker("From").value).toBe("");
    expect(picker("To").value).toBe("");
    expect(screen.getByText("Choose where you're travelling from and to.")).toBeDefined();
  });

  test("changes the search when a station is picked", async () => {
    await open("?from=SSS");
    fireEvent.input(picker("To"), { target: { value: "geelong" } });
    fireEvent.keyDown(picker("To"), { key: "Enter" });
    expect(location.search).toBe("?from=SSS&to=GEL");
    expect(picker("To").value).toBe("Geelong");
    expect(screen.queryByText("Choose where you're travelling from and to.")).toBeNull();
  });

  test("won't let To be the From station, and clears To when From takes its station", async () => {
    await open("?from=SSS&to=LRA");
    fireEvent.input(picker("To"), { target: { value: "southern" } });
    const same = itemAt(screen.getAllByRole("option"), 0);
    expect(same.getAttribute("aria-disabled")).toBe("true");
    expect(same.textContent).toContain("same as From");
    fireEvent.keyDown(picker("To"), { key: "Escape" });
    fireEvent.input(picker("From"), { target: { value: "lara" } });
    fireEvent.keyDown(picker("From"), { key: "Enter" });
    expect(location.search).toBe("?from=LRA");
    expect(picker("To").value).toBe("");
  });

  test("lists stations from recent searches first in an empty picker", async () => {
    writeRecents([{ from: "GEL", to: "SSS" }]);
    await open();
    fireEvent.keyDown(picker("From"), { key: "ArrowDown" });
    const recent = screen.getByRole("group", { name: "Recent" });
    expect(recent.textContent).toContain("Geelong");
    expect(recent.textContent).toContain("Southern Cross");
  });

  test("swaps the stations and keeps focus on the swap button", async () => {
    await open("?from=SSS&to=LRA");
    const swap = screen.getByRole("button", { name: "Swap from and to" });
    swap.focus();
    fireEvent.click(swap);
    expect(picker("From").value).toBe("Lara");
    expect(picker("To").value).toBe("Southern Cross");
    expect(location.search).toBe("?from=LRA&to=SSS");
    expect(document.activeElement).toBe(swap);
  });

  test("offers recent pairs while a station is missing, and picks or forgets them", async () => {
    writeRecents([
      { from: "SSS", to: "LRA" },
      { from: "GEL", to: "SSS" },
      { from: "SSS", to: "GONE" },
    ]);
    await open();
    const recent = screen.getByRole("region", { name: "Recent" });
    // The pair with a station the timetable doesn't have is left out.
    expect(recent.querySelectorAll("li")).toHaveLength(2);
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Geelong → Southern Cross from recent searches" }),
    );
    expect(recent.querySelectorAll("li")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Southern Cross → Lara" }));
    expect(picker("From").value).toBe("Southern Cross");
    expect(picker("To").value).toBe("Lara");
    expect(screen.queryByRole("region", { name: "Recent" })).toBeNull();
  });

  test("says which station in the address it doesn't know, until dismissed", async () => {
    await open("?from=XYZ&to=LRA");
    expect(screen.getByRole("status").textContent).toContain("Unknown station 'XYZ'");
    expect(picker("From").value).toBe("");
    expect(picker("To").value).toBe("Lara");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  test("has the notice's status region in the page, empty, before the notice goes into it", async () => {
    await open("?from=SSS&to=LRA");
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    act(() => {
      history.pushState(null, "", "/?from=XYZ&to=LRA");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toContain("Unknown station 'XYZ'");
  });

  test("has the warnings' live region in the page, empty, before a warning goes into it", async () => {
    await open("?to=LRA&at=2026-12-02T08:00");
    const region = document.querySelector(".warnings");
    expect(region?.getAttribute("aria-live")).toBe("polite");
    expect(region?.textContent).toBe("");
    fireEvent.input(picker("From"), { target: { value: "southern" } });
    fireEvent.keyDown(picker("From"), { key: "Enter" });
    expect(document.querySelector(".warnings")).toBe(region);
    expect(region?.textContent).toBe("No timetable data after Tue 1 Dec 2026.");
  });

  test("switches between the Trains and Board tabs by click and arrow key", async () => {
    await open("?from=SSS");
    const trains = screen.getByRole("tab", { name: "Trains" });
    const board = screen.getByRole("tab", { name: "Board" });
    expect(trains.getAttribute("aria-selected")).toBe("true");
    expect(board.tabIndex).toBe(-1);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(trains.id);
    fireEvent.click(board);
    expect(board.getAttribute("aria-selected")).toBe("true");
    expect(location.search).toBe("?from=SSS&view=board");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(board.id);
    fireEvent.keyDown(board, { key: "ArrowRight" });
    expect(trains.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(trains);
    fireEvent.keyDown(trains, { key: "End" });
    expect(board.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(board);
  });
});
