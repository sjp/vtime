// The search window checked against a brute-force search: every trip on every service
// day within a week either side of the start date, sorted and cut. The window searches
// far fewer days, stopping as soon as no further day can change its results, so any
// mistake in when it stops shows up as a difference here.

import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import dstStartJson from "../../scripts/fixtures/gtfs-synthetic-dst-start/timetable.json" with { type: "json" };
import syntheticJson from "../../scripts/fixtures/gtfs-synthetic/timetable.json" with { type: "json" };
import { searchBoard } from "./board.ts";
import { activeServices } from "./calendar.ts";
import { searchJourneys } from "./search.ts";
import { buildIndex } from "./stationIndex.ts";
import { addDays, melbourneParts, parseLocalDateTime, serviceInstant } from "./time.ts";
import { NO_DROPOFF, NO_PICKUP, parseTimetable, type Timetable } from "./timetable.ts";

const MINUTE = 60_000;
/** How many service days either side of the start date the search may look at. */
const MAX_DAYS = 7;

/** One brute-force result: a trip on a service day, and where you board and leave it. */
interface Found {
  dep: number;
  trainNo: string;
  tripIdx: number;
  serviceDate: string;
  boardIdx: number;
  /** -1 when the trip doesn't take you to the destination, or there is none. */
  alightIdx: number;
}

const trainOrder = new Intl.Collator("en", { numeric: true });

/**
 * Every departure from `from` on every service day within MAX_DAYS of start's Melbourne
 * date, the way searchBoard defines one (the first stop at `from` that picks up, unless it
 * is the trip's last), with where it sets down at `to` (the last such stop after
 * boarding). With `onlyTo`, only the trips that take you to `to`.
 */
function bruteForce(
  timetable: Timetable,
  from: number,
  to: number | undefined,
  start: number,
  options: { before: number; after: number },
  onlyTo: boolean,
): { earlier: Found[]; later: Found[] } {
  const startDate = melbourneParts(start).date;
  const all: Found[] = [];
  for (let day = -MAX_DAYS; day <= MAX_DAYS; day++) {
    const serviceDate = addDays(startDate, day);
    const services = activeServices(timetable, serviceDate);
    timetable.trips.forEach(([serviceId, , , , trainNo, stops], tripIdx) => {
      if (!services.has(serviceId)) {
        return;
      }
      const boardIdx = stops.findIndex(
        ([station, , , flags]) => station === from && (flags & NO_PICKUP) === 0,
      );
      if (boardIdx < 0 || boardIdx === stops.length - 1) {
        return;
      }
      let alightIdx = -1;
      stops.forEach(([station, , , flags], j) => {
        if (j > boardIdx && station === to && (flags & NO_DROPOFF) === 0) {
          alightIdx = j;
        }
      });
      if (onlyTo && alightIdx < 0) {
        return;
      }
      const dep = serviceInstant(serviceDate, 0) + stops[boardIdx][2] * MINUTE;
      all.push({ dep, trainNo, tripIdx, serviceDate, boardIdx, alightIdx });
    });
  }
  all.sort(
    (a, b) => a.dep - b.dep || trainOrder.compare(a.trainNo, b.trainNo) || a.tripIdx - b.tripIdx,
  );
  const earlier = all.filter((found) => found.dep < start);
  return {
    earlier: options.before > 0 ? earlier.slice(-options.before) : [],
    later: all.filter((found) => found.dep >= start).slice(0, options.after),
  };
}

/** A result as "train#trip@service date: board→alight at departure", enough to tell any two apart. */
function key(found: {
  dep: number;
  trainNo: string;
  serviceDate: string;
  tripIdx: number;
  boardIdx: number;
  alightIdx: number;
}): string {
  return `${found.trainNo}#${String(found.tripIdx)}@${found.serviceDate}:${String(found.boardIdx)}→${String(found.alightIdx)} at ${new Date(found.dep).toISOString()}`;
}

/** A small seeded pseudo-random generator (mulberry32), so every run checks the same cases. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIXTURES: [name: string, json: unknown, cases: number][] = [
  ["the real feed published 2026-11-27", realJson, 300],
  ["the synthetic feed", syntheticJson, 300],
  ["the synthetic feed for the start of daylight saving", dstStartJson, 100],
];

describe.each(FIXTURES)("searchJourneys and searchBoard on %s", (_name, json, cases) => {
  const timetable = parseTimetable(json);
  const { stationTrips } = buildIndex(timetable);
  const stations = timetable.stations.length;
  // From two days before the calendar starts to two days after it ends.
  const first = serviceInstant(addDays(timetable.validFrom, -2), 0);
  const last = serviceInstant(addDays(timetable.validTo, 3), 0);

  test(`match a brute-force search in ${String(cases)} random cases`, () => {
    const next = random(cases * stations);
    const pick = (n: number) => Math.floor(next() * n);
    for (let i = 0; i < cases; i++) {
      const from = pick(stations);
      const to = pick(stations);
      const start = first + pick((last - first) / MINUTE) * MINUTE;
      const options = { before: pick(16), after: pick(24) };
      const label = `case ${String(i)}: ${String(from)} → ${String(to)} at ${new Date(start).toISOString()}, ${JSON.stringify(options)}`;

      const journeys = searchJourneys(timetable, stationTrips, from, to, start, options);
      const expected =
        from === to
          ? { earlier: [], later: [] }
          : bruteForce(timetable, from, to, start, options, true);

      // Half the boards have a destination, half don't.
      const boardTo = i % 2 === 0 ? to : undefined;
      const board = searchBoard(timetable, stationTrips, from, boardTo, start, options);
      const expectedBoard = bruteForce(timetable, from, boardTo, start, options, false);
      const rowKey = (row: (typeof board.later)[number]) =>
        key({ ...row, alightIdx: row.match.kind === "yes" ? row.match.alightIdx : -1 });

      const rows = [...board.earlier, ...board.later];
      // The case is part of the compared value, so a failure says which case it was.
      expect({
        label,
        journeys: [
          journeys.earlier.map((found) => key(found)),
          journeys.later.map((found) => key(found)),
        ],
        board: [board.earlier.map((row) => rowKey(row)), board.later.map((row) => rowKey(row))],
        // Rows have no destination to match exactly when the board has none.
        unmatched: rows.filter((row) => row.match.kind === "none").length,
      }).toEqual({
        label,
        journeys: [
          expected.earlier.map((found) => key(found)),
          expected.later.map((found) => key(found)),
        ],
        board: [
          expectedBoard.earlier.map((found) => key(found)),
          expectedBoard.later.map((found) => key(found)),
        ],
        unmatched: boardTo === undefined ? rows.length : 0,
      });
    }
  });
});

describe("the search window's limits, on the synthetic feed", () => {
  const timetable = parseTimetable(syntheticJson);
  const { stationTrips, stationByCode } = buildIndex(timetable);
  const station = (code: string) => stationByCode.get(code) ?? -1;
  const at = (text: string) => parseLocalDateTime(text) ?? Number.NaN;
  const journeys = (from: string, to: string, start: number, before: number, after: number) =>
    searchJourneys(timetable, stationTrips, station(from), station(to), start, { before, after });

  test("paging earlier crosses several previous service days", () => {
    // From Tuesday 2027-04-06 08:00, the twelve trains before it reach back across the
    // weekend, when few trains run, to Thursday 2027-04-01's service day.
    const { earlier } = journeys("NTH", "EST", at("2027-04-06T08:00"), 12, 0);
    expect(new Set(earlier.map((journey) => journey.serviceDate)).size).toBeGreaterThan(2);
    expect(earlier.map((journey) => journey.serviceDate).toSorted()[0]).toBe("20270401");
    expect(earlier.map((journey) => journey.dep)).toEqual(
      earlier.map((journey) => journey.dep).toSorted((a, b) => a - b),
    );
  });

  test("looks back no more than seven service days", () => {
    // From the last day, asking for far more trips than a week holds.
    const start = at("2027-04-11T23:59");
    const { earlier } = journeys("NTH", "MID", start, 1000, 0);
    const days = earlier.map((journey) => journey.serviceDate);
    expect(days.toSorted()[0]).toBe("20270404");
    // The feed has trips before then, which the cap leaves out.
    expect(journeys("NTH", "MID", at("2027-04-04T00:00"), 1, 0).earlier).toHaveLength(1);
  });

  test("looks ahead no more than seven service days", () => {
    const { later } = journeys("NTH", "MID", at("2027-03-29T00:00"), 0, 1000);
    const days = later.map((journey) => journey.serviceDate);
    expect(days.toSorted().at(-1)).toBe("20270405");
  });

  test("stops paging earlier at the start of the calendar", () => {
    const { earlier } = journeys("NTH", "MID", at("2027-03-31T12:00"), 1000, 0);
    expect(earlier.map((journey) => journey.serviceDate).toSorted()[0]).toBe("20270329");
    expect(journeys("NTH", "MID", at("2027-03-29T08:00"), 5, 0).earlier).toEqual([]);
  });

  test("finds the first trains from a start before the calendar begins", () => {
    const { later } = journeys("NTH", "MID", at("2027-03-27T12:00"), 0, 1);
    expect(later.map((journey) => `${journey.trainNo} ${journey.serviceDate}`)).toEqual([
      "9001 20270329",
    ]);
  });
});
