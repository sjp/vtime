import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { searchJourneys } from "./search.ts";
import { buildIndex } from "./stationIndex.ts";
import { findTrip, rideOn, stoppingPattern } from "./stops.ts";
import { formatClock, parseLocalDateTime } from "./time.ts";
import { parseTimetable } from "./timetable.ts";

const real = parseTimetable(realJson);

function at(text: string): number {
  const instant = parseLocalDateTime(text);
  if (instant === undefined) {
    throw new Error(`Bad test time ${text}`);
  }
  return instant;
}

const code = (station: number) => real.stations[station].code;

describe("stoppingPattern on the real feed published 2026-11-27", () => {
  // Monday's 20:35 from Southern Cross to Waurn Ponds, as the journey search finds it.
  const [journey] = searchJourneys(
    real,
    buildIndex(real).stationTrips,
    real.stations.findIndex((s) => s.code === "SSS"),
    real.stations.findIndex((s) => s.code === "LRA"),
    at("2026-11-30T20:35"),
    { after: 1, before: 0 },
  ).later;

  test("train 8807 from Southern Cross calls at Lara at 21:25", () => {
    expect(journey.trainNo).toBe("8807");
    const pattern = stoppingPattern(real, journey.tripIdx, journey.serviceDate, journey.boardIdx, {
      alightIdx: journey.alightIdx,
    });
    expect(pattern).toMatchObject({
      terminal: "Waurn Ponds",
      trainNo: "8807",
      routeName: real.routes[real.trips[journey.tripIdx][1]].name,
      line: "Geelong",
    });
    const lara = pattern.stops.find((stop) => code(stop.station) === "LRA");
    expect(lara && formatClock(lara.arr)).toBe("21:25");
    expect(lara).toMatchObject({ isAlight: true, isBoard: false, dayOffset: 0 });
    expect(pattern.stops[0]).toMatchObject({ isBoard: true, passed: false });
    expect(pattern.stops.filter((stop) => stop.isBoard)).toHaveLength(1);
    expect(pattern.stops.filter((stop) => stop.isAlight)).toHaveLength(1);
  });

  test("carries the pickup and drop-off restrictions from the feed", () => {
    const pattern = stoppingPattern(real, journey.tripIdx, journey.serviceDate);
    // In the feed, Footscray and Sunshine only pick up on the way out of Melbourne, and
    // Waurn Ponds, the terminus, only sets down.
    expect(
      pattern.stops.map(
        (stop) =>
          `${code(stop.station)} ${formatClock(stop.dep)}${stop.pickup ? "" : " set-down-only"}${stop.dropOff ? "" : " pick-up-only"}`,
      ),
    ).toEqual([
      "SSS 20:35",
      "FSY 20:43 pick-up-only",
      "SUN 20:48 pick-up-only",
      "DEK 20:53",
      "TNT 21:02",
      "WET 21:05",
      "WVL 21:11",
      "LRR 21:19",
      "LRA 21:25",
      "COR 21:29",
      "NSH 21:32",
      "NGL 21:36",
      "GEL 21:42",
      "SOG 21:45",
      "MAS 21:50",
      "WPP 21:57 set-down-only",
    ]);
  });

  test("marks the stops before the boarding stop as passed", () => {
    const geelong = real.trips[journey.tripIdx][5].findIndex(([s]) => code(s) === "GEL");
    const pattern = stoppingPattern(real, journey.tripIdx, journey.serviceDate, geelong);
    expect(pattern.stops.filter((stop) => stop.passed)).toHaveLength(geelong);
    expect(pattern.stops[geelong]).toMatchObject({ isBoard: true, passed: false });
    expect(pattern.stops.slice(geelong + 1).every((stop) => !stop.passed)).toBe(true);
    expect(pattern.stops.some((stop) => stop.isAlight)).toBe(false);
  });

  test("counts day offsets from the date given", () => {
    const pattern = stoppingPattern(real, journey.tripIdx, journey.serviceDate, 0, {
      relativeToDate: "20261201",
    });
    expect(pattern.stops.every((stop) => stop.dayOffset === -1)).toBe(true);
  });
});

describe("findTrip on the real feed published 2026-11-27", () => {
  test("finds a train by its service date and number", () => {
    const tripIdx = findTrip(real, "20261130", "8807");
    expect(tripIdx).toBeDefined();
    const trip = real.trips[tripIdx ?? 0];
    expect(trip[4]).toBe("8807");
    expect(trip[3]).toBe("Waurn Ponds");
  });

  test("finds nothing for a number that doesn't run that day, or a date outside the feed", () => {
    expect(findTrip(real, "20261130", "1")).toBeUndefined();
    expect(findTrip(real, "20270601", "8807")).toBeUndefined();
  });
});

describe("rideOn on the real feed published 2026-11-27", () => {
  const station = (stationCode: string) => real.stations.findIndex((s) => s.code === stationCode);
  const tripIdx = findTrip(real, "20261130", "8807") ?? -1;
  const stops = real.trips[tripIdx][5];
  const indexOf = (stationCode: string) => stops.findIndex(([s]) => s === station(stationCode));

  test("boards at From and leaves at To", () => {
    expect(rideOn(real, tripIdx, station("SSS"), station("LRA"))).toEqual({
      boardIdx: 0,
      alightIdx: indexOf("LRA"),
    });
  });

  test("doesn't leave where the train only picks up, or before boarding", () => {
    // Footscray only picks up on the way out of Melbourne.
    expect(rideOn(real, tripIdx, station("SSS"), station("FSY"))).toEqual({ boardIdx: 0 });
    expect(rideOn(real, tripIdx, station("LRA"), station("SSS"))).toEqual({
      boardIdx: indexOf("LRA"),
    });
  });

  test("doesn't board where the train only sets down, or at a station it skips", () => {
    // Waurn Ponds, the terminus, only sets down.
    expect(rideOn(real, tripIdx, station("WPP"), undefined)).toEqual({ boardIdx: -1 });
    // Without a stop to board at there's no ride, so nowhere to leave either.
    expect(rideOn(real, tripIdx, station("WBL"), station("LRA"))).toEqual({ boardIdx: -1 });
  });
});
