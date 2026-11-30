import { fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { act } from "../test/act.ts";
import { App } from "./App.tsx";
import { loadTimetable } from "./data/timetable.ts";
import { notice, startState, trip } from "./state.ts";
import { itemAt } from "./itemAt.ts";

let stopState: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  stopState?.();
  stopState = undefined;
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
  stopState = startState();
  render(<App />);
}

function dialog(): HTMLElement {
  return screen.getByRole("dialog");
}

/** Each stop on the open dialog's timeline, as its time, name and note. */
function stops(): string[] {
  return [...dialog().querySelectorAll(".stop")].map((stop) =>
    [...stop.children].map((part) => part.textContent).join(" "),
  );
}

/** The stop named `name` on the open dialog's timeline. */
function stopAt(name: string): Element {
  const found = [...dialog().querySelectorAll(".stop")].find(
    (stop) => stop.querySelector(".stop-name")?.textContent === name,
  );
  if (found === undefined) {
    throw new Error(`No stop at ${name}`);
  }
  return found;
}

describe("opening a train from the list", () => {
  test("shows its stops, boarding at From and leaving at To, and puts it in the address", async () => {
    await open("?from=SSS&to=LRA&at=2026-11-30T20:30");
    expect(screen.queryByRole("dialog")).toBeNull();
    const row = within(itemAt(screen.getAllByRole("listitem"), 0)).getByRole("button");
    expect(row.textContent).toContain("20:35");
    fireEvent.click(row);
    expect(trip.value).toEqual({ date: "20261130", trainNo: "8807" });
    expect(location.search).toBe("?from=SSS&to=LRA&at=2026-11-30T20:30&trip=20261130.8807");
    expect(within(dialog()).getByRole("heading").textContent).toBe("20:35 Waurn Ponds");
    expect(dialog().querySelector(".stops-meta")?.textContent).toBe(
      "Train 8807 · Geelong line · Mon 30 Nov",
    );
    expect(stopAt("Southern Cross").textContent).toContain("Board here");
    expect(stopAt("Lara").textContent).toBe("21:25LaraGet off here");
    expect(dialog().querySelectorAll(".stop-ride")).toHaveLength(2);
  });

  test("closes, dropping the train from the address and returning focus to its row", async () => {
    await open("?from=SSS&to=LRA&at=2026-11-30T20:30");
    const row = within(itemAt(screen.getAllByRole("listitem"), 0)).getByRole("button");
    fireEvent.click(row);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(location.search).toBe("?from=SSS&to=LRA&at=2026-11-30T20:30");
    expect(document.activeElement).toBe(row);
  });

  test("closes on Back, staying on the same search and returning focus to its row", async () => {
    await open("?from=SSS&to=LRA&at=2026-11-30T20:30");
    const row = within(itemAt(screen.getAllByRole("listitem"), 0)).getByRole("button");
    fireEvent.click(row);
    expect(dialog()).toBeTruthy();
    await act(async () => {
      const popped = new Promise((resolve) => {
        addEventListener("popstate", resolve, { once: true });
      });
      history.back();
      await popped;
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(location.search).toBe("?from=SSS&to=LRA&at=2026-11-30T20:30");
    expect(document.activeElement).toBe(row);
  });

  test("opens from the board too", async () => {
    await open("?from=SSS&view=board&at=2026-11-30T20:30");
    fireEvent.click(within(itemAt(screen.getAllByRole("listitem"), 0)).getByRole("button"));
    expect(stopAt("Southern Cross").textContent).toContain("Board here");
    expect(dialog().querySelectorAll(".stop-ride")).toHaveLength(1);
  });
});

describe("the timeline", () => {
  test("labels the stops that only pick up or only set down, but not the ends", async () => {
    await open("?from=SSS&to=LRA&trip=20261130.8807");
    expect(stops()).toEqual([
      "20:35 Southern Cross Board here",
      "20:43 Footscray pick up only",
      "20:48 Sunshine pick up only",
      "20:53 Deer Park",
      "21:02 Tarneit",
      "21:05 West Tarneit",
      "21:11 Wyndham Vale",
      "21:19 Little River",
      "21:25 Lara Get off here",
      "21:29 Corio",
      "21:32 North Shore",
      "21:36 North Geelong",
      "21:42 Geelong",
      "21:45 South Geelong",
      "21:50 Marshall",
      "21:57 Waurn Ponds",
    ]);
  });

  test("labels the stops that only set down on the way into Melbourne", async () => {
    await open("?from=GEL&to=SSS&trip=20261130.8802");
    expect(stops().slice(-4)).toEqual([
      "19:21 Deer Park",
      "19:28 Sunshine set down only",
      "19:34 Footscray set down only",
      "19:44 Southern Cross Get off here",
    ]);
  });

  test("mutes the stops after the one you leave at", async () => {
    await open("?from=SSS&to=LRA&trip=20261130.8807");
    expect(stopAt("Lara").classList.contains("stop-beyond")).toBe(false);
    expect(stopAt("Corio").classList.contains("stop-beyond")).toBe(true);
    expect(stopAt("Waurn Ponds").classList.contains("stop-beyond")).toBe(true);
  });

  test("folds away the stops before the one you board at", async () => {
    await open("?from=GEL&to=WPP&trip=20261130.8807");
    expect(within(dialog()).getByRole("heading").textContent).toBe("21:42 Waurn Ponds");
    const earlier = dialog().querySelector("details");
    expect(earlier?.open).toBe(false);
    expect(earlier?.querySelector("summary")?.textContent).toBe("12 earlier stops");
    expect(earlier?.querySelectorAll(".stop")).toHaveLength(12);
    const shown = dialog().querySelectorAll(":scope > .timeline > .stop");
    expect([...shown].map((s) => s.querySelector(".stop-name")?.textContent)).toEqual([
      "Geelong",
      "South Geelong",
      "Marshall",
      "Waurn Ponds",
    ]);
    expect(stopAt("Geelong").textContent).toContain("Board here");
    expect(stopAt("Waurn Ponds").textContent).toContain("Get off here");
  });

  test("marks the times after midnight with the day", async () => {
    await open("?from=SSS&to=LRA&trip=20261130.8817");
    expect(within(dialog()).getByRole("heading").textContent).toBe("23:30 Waurn Ponds");
    expect(stopAt("Southern Cross").textContent).toBe("23:30Southern CrossBoard here");
    expect(stopAt("Lara").textContent).toBe("00:20+1 dayLaraGet off here");
  });
});

describe("a train in the address", () => {
  test("opens its stops", async () => {
    await open("?from=SSS&to=LRA&trip=20261130.8807");
    expect(dialog().querySelector(".stops-meta")?.textContent).toBe(
      "Train 8807 · Geelong line · Mon 30 Nov",
    );
  });

  test("that isn't in the timetable shows a notice instead, and leaves the address", async () => {
    await open("?from=SSS&to=LRA&trip=20261130.1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notice.value).toBe("Train 1 isn't in the timetable for Mon 30 Nov");
    expect(screen.getByRole("status").textContent).toContain("Train 1 isn't in the timetable");
    expect(location.search).toBe("?from=SSS&to=LRA");
  });

  test("on a day the timetable doesn't cover shows a notice", async () => {
    await open("?from=SSS&to=LRA&trip=20270601.8807");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notice.value).toBe("Train 8807 isn't in the timetable for Tue 1 Jun");
  });
});
