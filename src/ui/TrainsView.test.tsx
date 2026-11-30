import { fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import type { Journey } from "../core/search.ts";
import * as core from "../core/search.ts";
import { act } from "../test/act.ts";
import { App } from "./App.tsx";
import { loadTimetable } from "./data/timetable.ts";
import { JourneyRow } from "./JourneyRow.tsx";
import { at, recents, startState } from "./state.ts";
import { itemAt } from "./itemAt.ts";

vi.mock(import("../core/search.ts"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, searchJourneys: vi.fn<typeof actual.searchJourneys>(actual.searchJourneys) };
});

const MINUTE = 60_000;

let stop: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
});

/** Opens the app at an address, with the fixture timetable loaded. */
async function open(search: string): Promise<void> {
  history.replaceState(null, "", `/${search}`);
  vi.stubGlobal(
    "fetch",
    vi.fn<() => Promise<Response>>(() =>
      Promise.resolve(
        new Response(JSON.stringify(realJson), {
          headers: { "content-type": "application/json" },
        }),
      ),
    ),
  );
  await act(() => loadTimetable());
  stop = startState();
  render(<App />);
}

function rows(): HTMLElement[] {
  return screen.getAllByRole("listitem").filter((item) => item.querySelector(".journey"));
}

function times(): string[] {
  return rows().map((row) => row.querySelector(".journey-time")?.textContent ?? "");
}

/** Moves the clock on, letting it tick as it goes. */
function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("with both stations chosen", () => {
  test("lists the next 8 trains like a departure board, and says how many", async () => {
    await open("?from=SSS&to=LRA");
    expect(times()).toEqual([
      "18:12",
      "18:31",
      "18:58",
      "19:33",
      "19:55",
      "20:35",
      "21:15",
      "22:00",
    ]);
    const first = itemAt(rows(), 0);
    expect(first.querySelector(".journey-terminal")?.textContent).toBe("Waurn Ponds");
    expect(first.querySelector(".journey-countdown")?.textContent).toBe("in 12 min");
    expect(first.querySelector(".journey-detail")?.textContent).toBe("arr Lara 18:55 · 43 min");
    expect(first.querySelector(".journey-train")?.textContent).toBe("#8791");
    expect(screen.getByText("8 trains").getAttribute("aria-live")).toBe("polite");
  });

  test("leaves the countdown off trains more than three hours away", async () => {
    await open("?from=SSS&to=LRA");
    const countdowns = rows().map(
      (row) => row.querySelector(".journey-countdown")?.textContent ?? null,
    );
    expect(countdowns.slice(4, 8)).toEqual(["in 1 h 55", "in 2 h 35", null, null]);
  });

  test("loads later trains past midnight under the next day's heading", async () => {
    await open("?from=SSS&to=LRA");
    fireEvent.click(screen.getByRole("button", { name: "Later trains" }));
    expect(rows()).toHaveLength(16);
    const lastToday = rows().find((row) => row.textContent.startsWith("23:30"));
    expect(lastToday?.querySelector(".journey-detail")?.textContent).toBe(
      "arr Lara 00:20+1 day · 50 min",
    );
    const heading = screen.getByRole("heading", { name: "Tue 1 Dec" });
    const nextDay = within(heading.parentElement ?? document.body);
    const after = nextDay
      .getAllByRole("listitem")
      .map((row) => row.querySelector(".journey-time")?.textContent);
    expect(after.slice(0, 2)).toEqual(["00:15", "01:15"]);
    // A departure after midnight gets the heading, not a +1.
    expect(after[0]).not.toContain("+");
    expect(screen.getByText("16 trains")).toBeDefined();
  });

  test("loads up to 4 earlier trains at the top, marked departed", async () => {
    await open("?from=SSS&to=LRA");
    fireEvent.click(screen.getByRole("button", { name: "Earlier trains" }));
    expect(times().slice(0, 5)).toEqual(["17:12", "17:29", "17:45", "17:52", "18:12"]);
    expect(itemAt(rows(), 0).querySelector(".journey")?.classList.contains("departed")).toBe(true);
    expect(itemAt(rows(), 0).querySelector(".journey-countdown")?.textContent).toBe("departed");
    expect(itemAt(rows(), 4).querySelector(".journey")?.classList.contains("departed")).toBe(false);
  });

  test("marks a train departed once it leaves, and drops it two minutes later", async () => {
    await open("?from=SSS&to=LRA");
    advance(13 * MINUTE);
    const first = itemAt(rows(), 0);
    expect(first.querySelector(".journey-time")?.textContent).toBe("18:12");
    expect(first.querySelector(".journey")?.classList.contains("departed")).toBe(true);
    expect(first.querySelector(".journey-countdown")?.textContent).toBe("departed");
    advance(2 * MINUTE);
    expect(times()[0]).toBe("18:31");
    expect(rows()).toHaveLength(8);
  });

  test("searches again when the search changes, not when the clock ticks", async () => {
    const searchJourneys = vi.mocked(core.searchJourneys);
    await open("?from=SSS&to=LRA");
    const calls = searchJourneys.mock.calls.length;
    advance(5 * MINUTE);
    expect(searchJourneys.mock.calls.length).toBe(calls);
    fireEvent.click(screen.getByRole("button", { name: "Later trains" }));
    expect(searchJourneys.mock.calls.length).toBe(calls + 1);
  });

  test("lists trains from a chosen date and time, without countdowns", async () => {
    await open("?from=SSS&to=LRA&at=2026-12-01T07:00");
    expect(times()[0]).toBe("07:05");
    expect(document.querySelector(".journey-countdown")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Tue 1 Dec" })).toBeNull();
  });

  test("heads earlier trains from the day before with their date", async () => {
    await open("?from=SSS&to=LRA&at=2026-12-01T00:30");
    fireEvent.click(screen.getByRole("button", { name: "Earlier trains" }));
    expect(screen.getByRole("heading", { name: "Mon 30 Nov" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Tue 1 Dec" })).toBeDefined();
    expect(times().slice(2, 5)).toEqual(["23:30", "00:15", "01:15"]);
  });

  test("moves focus to the first train when Earlier trains runs out and goes", async () => {
    await open("?from=SSS&to=LRA&at=2026-11-29T00:30");
    const earlier = screen.getByRole("button", { name: "Earlier trains" });
    earlier.focus();
    fireEvent.click(earlier);
    expect(screen.queryByRole("button", { name: "Earlier trains" })).toBeNull();
    expect(document.activeElement).toBe(within(itemAt(rows(), 0)).getByRole("button"));
  });

  test("adds the pair to the recent searches once it has trains", async () => {
    await open("?from=SSS&to=LRA");
    expect(recents.value).toEqual([{ from: "SSS", to: "LRA" }]);
  });
});

describe("the departure time", () => {
  test("opens a Melbourne date and time field, and goes back to now", async () => {
    await open("?from=SSS&to=LRA");
    const toggle = screen.getByRole("button", { name: "Departing: Now" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const field = screen.getByLabelText<HTMLInputElement>(/^Depart after/);
    expect(field.value).toBe("2026-11-30T18:00");
    expect(field.min).toBe("2026-11-29T00:00");
    expect(field.max).toBe("2026-12-01T23:59");
    fireEvent.input(field, { target: { value: "2026-12-01T07:00" } });
    expect(location.search).toBe("?from=SSS&to=LRA&at=2026-12-01T07:00");
    expect(times()[0]).toBe("07:05");
    expect(screen.getByRole("button", { name: "Departing: Tue 1 Dec 07:00" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Now" }));
    expect(at.value).toBeUndefined();
    expect(times()[0]).toBe("18:12");
  });

  test("ignores a time outside the timetable, and says why", async () => {
    await open("?from=SSS&to=LRA");
    fireEvent.click(screen.getByRole("button", { name: "Departing: Now" }));
    const field = screen.getByLabelText(/^Depart after/);
    fireEvent.input(field, { target: { value: "2026-12-05T07:00" } });
    expect(at.value).toBeUndefined();
    const note = () => document.getElementById(field.getAttribute("aria-describedby") ?? "");
    expect(note()?.textContent).toBe("No timetable data after Tue 1 Dec 2026.");
    fireEvent.input(field, { target: { value: "2026-11-28T07:00" } });
    expect(note()?.textContent).toBe("No timetable data before Sun 29 Nov 2026.");
    fireEvent.input(field, { target: { value: "2026-12-01T07:00" } });
    expect(at.value).toBeDefined();
    expect(note()?.textContent).toBe("");
  });
});

describe("empty states", () => {
  test("asks for both stations", async () => {
    await open("?from=SSS");
    expect(screen.getByText("Choose where you're travelling from and to.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Departing: Now" })).toBeNull();
  });

  test("says when no direct trains run between the stations, and doesn't remember them", async () => {
    await open("?from=LRA&to=WBL");
    expect(
      screen.getByText(
        "No direct V/Line trains between Lara and Warrnambool. You may need to change trains.",
      ),
    ).toBeDefined();
    expect(recents.value).toEqual([]);
  });
});

describe("a row", () => {
  const NOW = Date.UTC(2026, 10, 30, 7, 0);
  const journey = (dep: number): Journey => ({
    dep,
    arr: dep + 50 * MINUTE,
    depDayOffset: 0,
    arrDayOffset: 0,
    terminal: "Waurn Ponds",
    trainNo: "8807",
    tripIdx: 0,
    serviceDate: "20261130",
    boardIdx: 0,
    alightIdx: 1,
    durationMin: 50,
  });
  const countdown = (dep: number, showCountdown = true) => {
    const { container, unmount } = render(
      <JourneyRow journey={journey(dep)} toName="Lara" now={NOW} showCountdown={showCountdown} />,
    );
    const text = container.querySelector(".journey-countdown")?.textContent ?? null;
    unmount();
    return text;
  };

  test("counts down to the departure, up to three hours ahead", () => {
    expect(countdown(NOW - 1)).toBe("departed");
    expect(countdown(NOW)).toBe("now");
    expect(countdown(NOW + MINUTE - 1)).toBe("now");
    expect(countdown(NOW + MINUTE)).toBe("in 1 min");
    expect(countdown(NOW + 59 * MINUTE)).toBe("in 59 min");
    expect(countdown(NOW + 65 * MINUTE)).toBe("in 1 h 05");
    expect(countdown(NOW + 180 * MINUTE)).toBe("in 3 h 00");
    expect(countdown(NOW + 180 * MINUTE + 1)).toBeNull();
  });

  test("leaves the countdown and departed mark off when told to", () => {
    expect(countdown(NOW + 10 * MINUTE, false)).toBeNull();
    expect(countdown(NOW - MINUTE, false)).toBeNull();
  });

  test("writes a long ride in hours and minutes", () => {
    const long = { ...journey(NOW), durationMin: 125 };
    const { container } = render(
      <JourneyRow journey={long} toName="Warrnambool" now={NOW} showCountdown />,
    );
    expect(container.querySelector(".journey-detail")?.textContent).toContain("· 2 h 05");
  });
});
