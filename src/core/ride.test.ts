import { describe, expect, test } from "vitest";
import syntheticJson from "../../scripts/fixtures/gtfs-synthetic/timetable.json" with { type: "json" };
import { searchBoard } from "./board.ts";
import { alightIndex, boardIndex } from "./ride.ts";
import { searchJourneys } from "./search.ts";
import { buildIndex } from "./stationIndex.ts";
import { findTrip, rideOn, stoppingPattern } from "./stops.ts";
import { parseLocalDateTime } from "./time.ts";
import { NO_DROPOFF, NO_PICKUP, parseTimetable, type StopTuple } from "./timetable.ts";

/** A stop at `station` with the given flags; the times don't matter here. */
const stop = (station: number, flags = 0): StopTuple => [station, 0, 0, flags];

describe("boardIndex", () => {
  test("boards at the first stop at the station that picks up", () => {
    expect(boardIndex([stop(0), stop(1), stop(2), stop(1)], 1)).toBe(1);
  });

  test("skips a stop that only sets down", () => {
    expect(boardIndex([stop(0), stop(1, NO_PICKUP), stop(2), stop(1)], 1)).toBe(3);
    expect(boardIndex([stop(0), stop(1, NO_PICKUP)], 1)).toBe(-1);
  });

  test("finds nothing at a station the trip doesn't call at", () => {
    expect(boardIndex([stop(0), stop(1)], 2)).toBe(-1);
  });
});

describe("alightIndex", () => {
  test("leaves at the last stop at the station after boarding, on a loop", () => {
    expect(alightIndex([stop(0), stop(1), stop(2), stop(1)], 1, 0)).toBe(3);
  });

  test("skips a stop that only picks up", () => {
    expect(alightIndex([stop(0), stop(1), stop(2), stop(1, NO_DROPOFF)], 1, 0)).toBe(1);
    expect(alightIndex([stop(0), stop(1, NO_DROPOFF)], 1, 0)).toBe(-1);
  });

  test("never leaves at or before the stop you board at", () => {
    expect(alightIndex([stop(1), stop(0), stop(2)], 1, 1)).toBe(-1);
    expect(alightIndex([stop(0), stop(1), stop(2), stop(1)], 1, 3)).toBe(-1);
  });
});

describe("a loop trip on the synthetic feed", () => {
  // Train 9010 runs Southport, Easton, Midvale, then back to Easton.
  const synthetic = parseTimetable(syntheticJson);
  const { stationTrips } = buildIndex(synthetic);
  const station = (code: string) => synthetic.stations.findIndex((s) => s.code === code);
  const southport = station("STH");
  const easton = station("EST");
  const start = parseLocalDateTime("2027-04-03T09:00") ?? 0;
  const options = { after: 1, before: 0 };
  const tripIdx = findTrip(synthetic, "20270403", "9010") ?? -1;

  test("search, board and stops all ride to the second call at Easton", () => {
    const [journey] = searchJourneys(
      synthetic,
      stationTrips,
      southport,
      easton,
      start,
      options,
    ).later;
    expect(journey).toMatchObject({ trainNo: "9010", tripIdx, boardIdx: 0, alightIdx: 3 });

    const [row] = searchBoard(synthetic, stationTrips, southport, easton, start, options).later;
    expect(row).toMatchObject({ trainNo: "9010", tripIdx, boardIdx: 0 });
    expect(row.match).toMatchObject({ kind: "yes", alightIdx: 3, arr: journey.arr });

    expect(rideOn(synthetic, tripIdx, southport, easton)).toEqual({ boardIdx: 0, alightIdx: 3 });
    const pattern = stoppingPattern(synthetic, tripIdx, "20270403", 0, { alightIdx: 3 });
    expect(pattern.stops.map((s) => s.isAlight)).toEqual([false, false, false, true]);
    expect(pattern.stops[3].arr).toBe(journey.arr);
  });

  test("boarding at the first call at Easton rides on to Midvale", () => {
    expect(rideOn(synthetic, tripIdx, easton, station("MID"))).toEqual({
      boardIdx: 1,
      alightIdx: 2,
    });
  });
});
