import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import syntheticJson from "../../scripts/fixtures/gtfs-synthetic/timetable.json" with { type: "json" };
import { searchBoard, type BoardRow } from "./board.ts";
import { searchJourneys, type SearchOptions } from "./search.ts";
import { buildIndex } from "./stationIndex.ts";
import { formatClock, parseLocalDateTime } from "./time.ts";
import { parseTimetable, type Timetable } from "./timetable.ts";

const real = parseTimetable(realJson);
const synthetic = parseTimetable(syntheticJson);

function at(text: string): number {
  const instant = parseLocalDateTime(text);
  if (instant === undefined) {
    throw new Error(`Bad test time ${text}`);
  }
  return instant;
}

function station(timetable: Timetable, code: string): number {
  const index = timetable.stations.findIndex((s) => s.code === code);
  if (index < 0) {
    throw new Error(`No station ${code}`);
  }
  return index;
}

function board(
  timetable: Timetable,
  from: string,
  to: string | undefined,
  start: number,
  options: SearchOptions,
  onlyTo = false,
) {
  return searchBoard(
    timetable,
    buildIndex(timetable).stationTrips,
    station(timetable, from),
    to === undefined ? undefined : station(timetable, to),
    start,
    options,
    onlyTo,
  );
}

/** A row as the board shows it, e.g. "19:25 Warrnambool 8869 no-stop". */
function describeRow(row: BoardRow): string {
  return `${formatClock(row.dep)} ${row.terminal} ${row.trainNo} ${row.match.kind}`;
}

describe("searchBoard on the real feed published 2026-11-27", () => {
  test("Southern Cross towards Lara from 19:00 marks the Warrnambool train as not stopping", () => {
    const start = at("2026-11-30T19:00");
    const { later } = board(real, "SSS", "LRA", start, { after: 30, before: 0 });
    const before8pm = later.filter((row) => row.dep < at("2026-11-30T20:00"));
    expect(before8pm.map((row) => describeRow(row))).toContain("19:25 Warrnambool 8869 no-stop");
    expect(before8pm.find((row) => row.trainNo === "8799")?.match.kind).toBe("yes");
    expect(before8pm.find((row) => row.trainNo === "8803")?.match.kind).toBe("yes");

    // Every train the board says goes to Lara is one the journey search finds, at the
    // same times.
    const journeys = searchJourneys(
      real,
      buildIndex(real).stationTrips,
      station(real, "SSS"),
      station(real, "LRA"),
      start,
      { after: 30, before: 0 },
    ).later;
    const yes = later.flatMap((row) =>
      row.match.kind === "yes"
        ? [
            {
              trainNo: row.trainNo,
              dep: row.dep,
              arr: row.match.arr,
              alightIdx: row.match.alightIdx,
            },
          ]
        : [],
    );
    expect(yes).toEqual(
      journeys
        .filter((journey) => journey.dep <= later[later.length - 1].dep)
        .map(({ trainNo, dep, arr, alightIdx }) => ({ trainNo, dep, arr, alightIdx })),
    );
    expect(yes.find((row) => row.trainNo === "8799")?.arr).toBe(at("2026-11-30T20:24"));
    expect(yes.find((row) => row.trainNo === "8803")?.arr).toBe(at("2026-11-30T20:45"));
  });

  test("Southern Cross with no destination lists every departure with no match", () => {
    const { earlier, later } = board(real, "SSS", undefined, at("2026-11-30T19:00"), {
      after: 40,
      before: 10,
    });
    const rows = [...earlier, ...later];
    expect(rows).toHaveLength(50);
    for (const row of rows) {
      expect(row.match).toEqual({ kind: "none" });
      expect(row.terminal).toBe(real.trips[row.tripIdx][3]);
      expect(real.stations[real.trips[row.tripIdx][5][row.boardIdx][0]].code).toBe("SSS");
    }
  });

  test("no train terminating at the station appears as a departure", () => {
    const { later } = board(real, "SSS", undefined, at("2026-11-30T06:00"), {
      after: 200,
      before: 0,
    });
    expect(later.length).toBeGreaterThan(0);
    for (const row of later) {
      expect(row.boardIdx).toBeLessThan(real.trips[row.tripIdx][5].length - 1);
      expect(row.terminal).not.toBe("Southern Cross");
    }
  });

  test("rows are in departure order, then train number", () => {
    const { earlier, later } = board(real, "GEL", undefined, at("2026-11-30T19:00"), {
      after: 40,
      before: 40,
    });
    const rows = [...earlier, ...later];
    const sorted = rows.toSorted(
      (a, b) => a.dep - b.dep || a.trainNo.localeCompare(b.trainNo, "en", { numeric: true }),
    );
    expect(rows).toEqual(sorted);
  });

  test("Geelong towards Southern Cross marks a train to Waurn Ponds as wrong-way", () => {
    const { later } = board(real, "GEL", "SSS", at("2026-11-30T19:00"), {
      after: 20,
      before: 0,
    });
    const down = later.filter((row) => row.terminal === "Waurn Ponds");
    const up = later.filter((row) => row.terminal === "Southern Cross");
    expect(down.length).toBeGreaterThan(0);
    expect(up.length).toBeGreaterThan(0);
    expect(down.every((row) => row.match.kind === "wrong-way")).toBe(true);
    expect(up.every((row) => row.match.kind === "yes")).toBe(true);
  });

  test("Geelong towards Lara marks a train to Warrnambool as wrong-way, by direction", () => {
    // The Warrnambool train never calls at Lara at all, but it runs away from Melbourne
    // while every train from Geelong to Lara runs towards it.
    const { later } = board(real, "GEL", "LRA", at("2026-11-30T19:00"), {
      after: 40,
      before: 0,
    });
    const warrnambool = later.filter((row) => row.terminal === "Warrnambool");
    expect(warrnambool.length).toBeGreaterThan(0);
    expect(warrnambool.every((row) => row.match.kind === "wrong-way")).toBe(true);
  });

  test("with onlyTo, lists exactly the trains the journey search finds, as many as asked for", () => {
    const start = at("2026-11-30T19:00");
    const options = { after: 10, before: 6 };
    const { earlier, later } = board(real, "SSS", "LRA", start, options, true);
    const journeys = searchJourneys(
      real,
      buildIndex(real).stationTrips,
      station(real, "SSS"),
      station(real, "LRA"),
      start,
      options,
    );
    const key = (row: { trainNo: string; dep: number; serviceDate: string }) =>
      `${row.serviceDate} ${row.trainNo} ${String(row.dep)}`;
    expect(earlier.map((row) => key(row))).toEqual(journeys.earlier.map((row) => key(row)));
    expect(later.map((row) => key(row))).toEqual(journeys.later.map((row) => key(row)));
    expect(later).toHaveLength(10);
    expect(earlier).toHaveLength(6);
    expect([...earlier, ...later].every((row) => row.match.kind === "yes")).toBe(true);
  });

  test("flows past midnight with day offsets", () => {
    const { later } = board(real, "SSS", "LRA", at("2026-11-30T23:00"), {
      after: 3,
      before: 0,
    });
    expect(later.map((row) => row.depDayOffset)).toEqual([0, 1, 1]);
    const last = later[2].match;
    expect(last.kind === "yes" && last.arrDayOffset).toBe(1);
  });
});

describe("searchBoard on the synthetic feed", () => {
  test("a train that only picks up at the destination is set-down-restricted", () => {
    const { later } = board(synthetic, "NTH", "MID", at("2027-03-30T00:00"), {
      after: 50,
      before: 0,
    });
    const today = later.filter((row) => row.serviceDate === "20270330");
    expect(today.find((row) => row.trainNo === "9004")?.match.kind).toBe("set-down-restricted");
    expect(today.find((row) => row.trainNo === "9001")?.match.kind).toBe("yes");
  });
});
