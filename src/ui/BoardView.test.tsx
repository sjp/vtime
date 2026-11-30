import { fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import type { BoardRow } from "../core/board.ts";
import { act } from "../test/act.ts";
import { App } from "./App.tsx";
import { BoardDeparture } from "./BoardView.tsx";
import { loadTimetable } from "./data/timetable.ts";
import { recents, startState, to } from "./state.ts";
import { itemAt } from "./itemAt.ts";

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

/** Each row as "time terminal mark detail", e.g. "19:25 Warrnambool ✗ doesn't stop at Lara". */
function described(): string[] {
  return rows().map((row) =>
    [".journey-time", ".journey-terminal", ".journey-mark", ".journey-detail"]
      .map((part) => row.querySelector(part)?.textContent)
      .filter((text) => text !== undefined)
      .join(" "),
  );
}

describe("the board", () => {
  test("lists every train leaving From, each marked against To", async () => {
    await open("?from=SSS&to=LRA&view=board");
    expect(described().slice(0, 8)).toEqual([
      "18:12 Waurn Ponds ✓ arr Lara 18:55",
      "18:15 Wyndham Vale ✗ doesn't stop at Lara",
      "18:31 Waurn Ponds ✓ arr Lara 19:14",
      "18:34 Wyndham Vale ✗ doesn't stop at Lara",
      "18:58 Waurn Ponds ✓ arr Lara 19:43",
      "19:01 Wyndham Vale ✗ doesn't stop at Lara",
      "19:25 Warrnambool ✗ doesn't stop at Lara",
      "19:33 Waurn Ponds ✓ arr Lara 20:24",
    ]);
    expect(rows()).toHaveLength(12);
    expect(screen.getByText("12 trains").getAttribute("aria-live")).toBe("polite");
    const warrnambool = itemAt(rows(), 6);
    expect(warrnambool.querySelector(".journey")?.classList.contains("dimmed")).toBe(true);
    expect(warrnambool.querySelector(".journey-train")?.textContent).toBe("#8869");
    expect(itemAt(rows(), 7).querySelector(".journey")?.classList.contains("dimmed")).toBe(false);
    expect(itemAt(rows(), 0).querySelector(".journey-countdown")?.textContent).toBe("in 12 min");
  });

  test("works with only From, showing each train's line instead of marks", async () => {
    await open("?from=SSS&view=board");
    expect(described()[1]).toBe("18:15 Wyndham Vale Geelong line");
    expect(document.querySelector(".journey-mark")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Only trains/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Departing: Now" })).toBeDefined();
  });

  test("drops the marks when To is cleared", async () => {
    await open("?from=SSS&to=LRA&view=board");
    expect(document.querySelectorAll(".journey-mark")).toHaveLength(12);
    act(() => {
      to.value = undefined;
    });
    expect(document.querySelector(".journey-mark")).toBeNull();
    expect(described()[0]).toBe("18:12 Waurn Ponds Geelong line");
  });

  test("lists only the trains to To while the filter is on", async () => {
    await open("?from=SSS&to=LRA&view=board");
    const filter = screen.getByRole("button", { name: "Only trains to Lara" });
    expect(filter.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(filter);
    expect(filter.getAttribute("aria-pressed")).toBe("true");
    expect(rows()).toHaveLength(12);
    expect(described().every((row) => row.includes("✓"))).toBe(true);
    expect(rows().some((row) => row.textContent.includes("#8869"))).toBe(false);
    expect(described()[3]).toBe("19:33 Waurn Ponds ✓ arr Lara 20:24");
    fireEvent.click(filter);
    expect(rows().some((row) => row.textContent.includes("#8869"))).toBe(true);
  });

  test("marks trains running away from To as going the other way", async () => {
    await open("?from=GEL&to=SSS&view=board");
    const down = rows().find((row) => row.textContent.includes("Waurn Ponds"));
    expect(down?.querySelector(".journey-detail")?.textContent).toBe("goes the other way");
  });

  test("keeps a departed train for two minutes, as the Trains view does", async () => {
    await open("?from=SSS&to=LRA&view=board");
    act(() => {
      vi.advanceTimersByTime(13 * MINUTE);
    });
    expect(itemAt(rows(), 0).querySelector(".journey-countdown")?.textContent).toBe("departed");
    act(() => {
      vi.advanceTimersByTime(2 * MINUTE);
    });
    expect(described()[0]).toBe("18:15 Wyndham Vale ✗ doesn't stop at Lara");
    expect(rows()).toHaveLength(12);
  });

  test("lists earlier and later trains", async () => {
    await open("?from=SSS&to=LRA&view=board");
    fireEvent.click(screen.getByRole("button", { name: "Earlier trains" }));
    expect(rows()).toHaveLength(16);
    fireEvent.click(screen.getByRole("button", { name: "Later trains" }));
    expect(rows()).toHaveLength(28);
    expect(screen.getByRole("heading", { name: "Tue 1 Dec" })).toBeDefined();
  });

  test("doesn't add the pair to the recent searches", async () => {
    await open("?from=SSS&to=LRA&view=board");
    expect(rows().length).toBeGreaterThan(0);
    expect(recents.value).toEqual([]);
  });

  test("asks for a station until From is chosen", async () => {
    await open("?to=LRA&view=board");
    expect(screen.getByText("Choose a station to see every train leaving it.")).toBeDefined();
  });
});

describe("a board row", () => {
  const NOW = Date.UTC(2026, 10, 30, 7, 0);
  const row = (match: BoardRow["match"]): BoardRow => ({
    dep: NOW + 25 * MINUTE,
    depDayOffset: 0,
    terminal: "Warrnambool",
    trainNo: "8869",
    tripIdx: 0,
    serviceDate: "20261130",
    boardIdx: 0,
    match,
  });
  const show = (match: BoardRow["match"], toName: string | undefined = "Lara") => {
    const { container, unmount } = render(
      <BoardDeparture
        row={row(match)}
        toName={toName}
        lineName="Geelong line"
        now={NOW}
        showCountdown
      />,
    );
    const journey = container.querySelector(".journey");
    const shown = {
      mark: container.querySelector(".journey-mark")?.textContent ?? null,
      detail: container.querySelector(".journey-detail")?.textContent ?? null,
      dimmed: journey?.classList.contains("dimmed") ?? false,
    };
    unmount();
    return shown;
  };

  test("ticks a train that goes there, with its arrival", () => {
    const arr = NOW + 24 * 60 * MINUTE;
    expect(show({ kind: "yes", arr, arrDayOffset: 1, alightIdx: 3 })).toEqual({
      mark: "✓",
      detail: "arr Lara 18:00+1 day",
      dimmed: false,
    });
  });

  test("crosses and dims a train that doesn't stop there", () => {
    expect(show({ kind: "no-stop" })).toEqual({
      mark: "✗",
      detail: "doesn't stop at Lara",
      dimmed: true,
    });
  });

  test("crosses and dims a train that stops there only to pick up", () => {
    expect(show({ kind: "set-down-restricted" })).toEqual({
      mark: "✗",
      detail: "doesn't let passengers off at Lara",
      dimmed: true,
    });
  });

  test("crosses and dims a train going the other way", () => {
    expect(show({ kind: "wrong-way" })).toEqual({
      mark: "✗",
      detail: "goes the other way",
      dimmed: true,
    });
  });

  test("shows the line, with no mark, when no destination is chosen", () => {
    expect(show({ kind: "none" }, undefined)).toEqual({
      mark: null,
      detail: "Geelong line",
      dimmed: false,
    });
  });
});
