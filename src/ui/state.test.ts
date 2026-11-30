import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { act } from "../test/act.ts";
import { loadTimetable } from "./data/timetable.ts";
import {
  at,
  closeTrip,
  dismissNotice,
  from,
  notice,
  now,
  recents,
  rememberPair,
  removeRecent,
  setPair,
  startState,
  swap,
  to,
  trip,
  view,
} from "./state.ts";
import { readRecents, writeLast, writeRecents, writeView } from "./storage.ts";

let stop: (() => void) | undefined;

function start(search = ""): void {
  history.replaceState(null, "", `/${search}`);
  stop = startState();
}

async function loadFixture(): Promise<void> {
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
}

/** Goes back to an earlier address, the way the browser's Back button does. */
function goBackTo(search: string): void {
  history.replaceState(null, "", `/${search}`);
  dispatchEvent(new PopStateEvent("popstate"));
}

beforeEach(async () => {
  localStorage.clear();
  await loadFixture();
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
});

describe("on startup", () => {
  test("reads the search from the address", () => {
    start("?from=sss&to=LRA&at=2026-12-01T07:00&view=board");
    expect(from.value).toBe("SSS");
    expect(to.value).toBe("LRA");
    expect(at.value).toBe(Date.UTC(2026, 10, 30, 20, 0));
    expect(view.value).toBe("board");
    expect(location.search).toBe("?from=SSS&to=LRA&at=2026-12-01T07:00&view=board");
  });

  test("prefers the address to the stored pair and view", () => {
    writeLast({ from: "GEL", to: "SSS" });
    writeView("board");
    start("?from=SSS&view=trains");
    expect(from.value).toBe("SSS");
    expect(to.value).toBeUndefined();
    expect(view.value).toBe("trains");
  });

  test("restores the stored pair and view, replacing the address", () => {
    writeLast({ from: "SSS", to: "LRA" });
    writeView("board");
    const entries = history.length;
    start();
    expect(from.value).toBe("SSS");
    expect(to.value).toBe("LRA");
    expect(view.value).toBe("board");
    expect(location.search).toBe("?from=SSS&to=LRA&view=board");
    expect(history.length).toBe(entries);
  });

  test("starts empty on the Trains view the first time", () => {
    start();
    expect(from.value).toBeUndefined();
    expect(to.value).toBeUndefined();
    expect(at.value).toBeUndefined();
    expect(view.value).toBe("trains");
    expect(location.search).toBe("");
  });
});

describe("unknown stations", () => {
  test("are dropped with a notice, keeping the rest of the search", () => {
    const entries = history.length;
    start("?from=XYZ&to=LRA");
    expect(from.value).toBeUndefined();
    expect(to.value).toBe("LRA");
    expect(notice.value).toBe("Unknown station 'XYZ'");
    expect(location.search).toBe("?to=LRA");
    expect(history.length).toBe(entries);
    dismissNotice();
    expect(notice.value).toBeUndefined();
  });

  test("are checked once the timetable loads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<() => Promise<Response>>(() => new Promise(() => {})),
    );
    void loadTimetable();
    start("?from=XYZ&to=ABC");
    expect(from.value).toBe("XYZ");
    expect(notice.value).toBeUndefined();
    await loadFixture();
    expect(from.value).toBeUndefined();
    expect(to.value).toBeUndefined();
    expect(notice.value).toBe("Unknown stations 'XYZ' and 'ABC'");
  });

  test("in the stored pair are dropped without a notice", () => {
    writeLast({ from: "XYZ", to: "LRA" });
    const entries = history.length;
    start();
    expect(from.value).toBeUndefined();
    expect(to.value).toBe("LRA");
    expect(notice.value).toBeUndefined();
    expect(location.search).toBe("?to=LRA");
    expect(history.length).toBe(entries);
  });

  test("in the stored pair are dropped without a notice once the timetable loads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<() => Promise<Response>>(() => new Promise(() => {})),
    );
    void loadTimetable();
    writeLast({ from: "XYZ", to: "ABC" });
    start();
    expect(from.value).toBe("XYZ");
    await loadFixture();
    expect(from.value).toBeUndefined();
    expect(to.value).toBeUndefined();
    expect(notice.value).toBeUndefined();
  });

  test("from the address after a stored pair still get a notice on Back", () => {
    writeLast({ from: "SSS", to: "LRA" });
    start();
    goBackTo("?from=XYZ&to=LRA");
    expect(from.value).toBeUndefined();
    expect(notice.value).toBe("Unknown station 'XYZ'");
  });
});

describe("the same station as From and To", () => {
  test("from the address keeps From and drops To", () => {
    const entries = history.length;
    start("?from=SSS&to=SSS");
    expect(from.value).toBe("SSS");
    expect(to.value).toBeUndefined();
    expect(notice.value).toBeUndefined();
    expect(location.search).toBe("?from=SSS");
    expect(history.length).toBe(entries);
  });

  test("from storage keeps From and drops To", () => {
    writeLast({ from: "SSS", to: "SSS" });
    start();
    expect(from.value).toBe("SSS");
    expect(to.value).toBeUndefined();
    expect(location.search).toBe("?from=SSS");
  });

  test("after going back to such an address keeps From and drops To", () => {
    start("?from=SSS&to=LRA");
    goBackTo("?from=LRA&to=LRA");
    expect(from.value).toBe("LRA");
    expect(to.value).toBeUndefined();
  });
});

describe("the address", () => {
  test("gets a history entry when the pair changes, so Back returns to it", () => {
    start("?from=SSS&to=LRA");
    const entries = history.length;
    to.value = "GEL";
    expect(location.search).toBe("?from=SSS&to=GEL");
    expect(history.length).toBe(entries + 1);
    goBackTo("?from=SSS&to=LRA");
    expect(to.value).toBe("LRA");
    expect(location.search).toBe("?from=SSS&to=LRA");
    expect(history.length).toBe(entries + 1);
  });

  test("is replaced when only the view or time changes", () => {
    start("?from=SSS&to=LRA");
    const entries = history.length;
    view.value = "board";
    at.value = Date.UTC(2026, 10, 30, 7, 0);
    expect(location.search).toBe("?from=SSS&to=LRA&at=2026-11-30T18:00&view=board");
    expect(history.length).toBe(entries);
  });

  test("shows the Trains view after going back to an address without a view", () => {
    start("?from=SSS&to=LRA&view=board");
    goBackTo("?from=SSS");
    expect(view.value).toBe("trains");
    expect(to.value).toBeUndefined();
  });

  test("swaps from and to as one history entry", () => {
    start("?from=SSS&to=LRA");
    const entries = history.length;
    swap();
    expect(from.value).toBe("LRA");
    expect(to.value).toBe("SSS");
    expect(location.search).toBe("?from=LRA&to=SSS");
    expect(history.length).toBe(entries + 1);
  });
});

describe("a train's stops in the address", () => {
  test("get a history entry when they open, which closing them goes back from", () => {
    start("?from=SSS&to=LRA");
    const entries = history.length;
    trip.value = { date: "20261130", trainNo: "8807" };
    expect(location.search).toBe("?from=SSS&to=LRA&trip=20261130.8807");
    expect(history.length).toBe(entries + 1);
    closeTrip();
    expect(trip.value).toBeUndefined();
    expect(location.search).toBe("?from=SSS&to=LRA");
  });

  test("are replaced when another train's stops take their place", () => {
    start("?from=SSS&to=LRA");
    trip.value = { date: "20261130", trainNo: "8807" };
    const entries = history.length;
    trip.value = { date: "20261130", trainNo: "8817" };
    expect(location.search).toBe("?from=SSS&to=LRA&trip=20261130.8817");
    expect(history.length).toBe(entries);
  });

  test("close Back's way, staying on the same search", () => {
    start("?from=SSS&to=LRA");
    trip.value = { date: "20261130", trainNo: "8807" };
    goBackTo("?from=SSS&to=LRA");
    expect(trip.value).toBeUndefined();
    expect(from.value).toBe("SSS");
    expect(to.value).toBe("LRA");
  });

  test("from a link close by replacing the address, without going back", () => {
    start("?from=SSS&to=LRA&trip=20261130.8807");
    const entries = history.length;
    const back = vi.spyOn(history, "back");
    closeTrip();
    expect(back).not.toHaveBeenCalled();
    expect(trip.value).toBeUndefined();
    expect(location.search).toBe("?from=SSS&to=LRA");
    expect(history.length).toBe(entries);
  });
});

describe("storage", () => {
  test("remembers the last pair, including one station on its own", () => {
    start();
    from.value = "SSS";
    expect(JSON.parse(localStorage.getItem("vtime:last") ?? "")).toEqual({ v: 1, from: "SSS" });
    to.value = "LRA";
    expect(JSON.parse(localStorage.getItem("vtime:last") ?? "")).toEqual({
      v: 1,
      from: "SSS",
      to: "LRA",
    });
  });

  test("remembers the view chosen, but not one opened from a link", () => {
    start("?view=board");
    expect(localStorage.getItem("vtime:view")).toBeNull();
    view.value = "trains";
    expect(JSON.parse(localStorage.getItem("vtime:view") ?? "")).toEqual({ v: 1, view: "trains" });
  });

  test("puts a remembered pair first in the recents, and forgets one", () => {
    writeRecents([{ from: "SSS", to: "LRA" }]);
    start();
    rememberPair({ from: "SSS", to: "GEL" });
    expect(recents.value).toEqual([
      { from: "SSS", to: "GEL" },
      { from: "SSS", to: "LRA" },
    ]);
    expect(readRecents()).toEqual(recents.value);
    removeRecent({ from: "SSS", to: "LRA" });
    expect(recents.value).toEqual([{ from: "SSS", to: "GEL" }]);
    expect(readRecents()).toEqual(recents.value);
  });

  test("doesn't add a pair to the recents just for being chosen", () => {
    start();
    setPair({ from: "SSS", to: "GEL" });
    expect(recents.value).toEqual([]);
  });
});

describe("the clock", () => {
  test("ticks just after each whole minute, however far into a minute it starts", () => {
    // 18:00:40 in Melbourne, then 18:01:00, 18:02:00 and so on.
    const start40 = Date.UTC(2026, 10, 30, 7, 0, 40);
    vi.setSystemTime(start40);
    start();
    expect(now.value).toBe(start40);
    vi.advanceTimersByTime(19_999);
    expect(now.value).toBe(start40);
    for (const minute of [1, 2, 3].map((n) => Date.UTC(2026, 10, 30, 7, n, 0))) {
      vi.advanceTimersByTime(minute + 1_000 - Date.now());
      expect(now.value).toBeGreaterThanOrEqual(minute);
      expect(now.value).toBeLessThan(minute + 1_000);
      const ticked = now.value;
      vi.advanceTimersByTime(58_000);
      expect(now.value).toBe(ticked);
    }
  });

  test("ticks when the page becomes visible again", () => {
    start();
    const startTime = now.value;
    vi.setSystemTime(startTime + 5 * 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(now.value).toBe(startTime + 5 * 60_000);
  });

  test("ticks when the page is restored from the back/forward cache", () => {
    start();
    const startTime = now.value;
    vi.setSystemTime(startTime + 5 * 60_000);
    dispatchEvent(new Event("pageshow"));
    expect(now.value).toBe(startTime + 5 * 60_000);
  });

  test("stops when the state stops", () => {
    start();
    const startTime = now.value;
    stop?.();
    stop = undefined;
    vi.advanceTimersByTime(60_000);
    expect(now.value).toBe(startTime);
  });
});
