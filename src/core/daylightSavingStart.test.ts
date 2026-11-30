// The night daylight saving starts in Melbourne, Saturday 2026-10-03 into Sunday: at
// 02:00 AEST the clocks jump to 03:00 AEDT. Trip times count from each service day's noon
// minus 12 hours, so a Saturday trip timed past 26:00 runs after the jump, and Sunday's
// times count from 23:00 AEST on the Saturday.

import { describe, expect, test } from "vitest";
import json from "../../scripts/fixtures/gtfs-synthetic-dst-start/timetable.json" with { type: "json" };
import { searchBoard } from "./board.ts";
import { searchJourneys, type Journey } from "./search.ts";
import { buildIndex } from "./stationIndex.ts";
import { findTrip } from "./stops.ts";
import { formatClock, formatCountdown, parseLocalDateTime, serviceInstant } from "./time.ts";
import { parseTimetable } from "./timetable.ts";

const timetable = parseTimetable(json);
const { stationTrips, stationByCode } = buildIndex(timetable);

function station(code: string): number {
  const index = stationByCode.get(code);
  if (index === undefined) {
    throw new Error(`No station ${code}`);
  }
  return index;
}

function at(text: string): number {
  const instant = parseLocalDateTime(text);
  if (instant === undefined) {
    throw new Error(`Bad test time ${text}`);
  }
  return instant;
}

/** Saturday 2026-10-03 23:50 AEST, before the change. */
const SATURDAY_NIGHT = at("2026-10-03T23:50");

function describeJourney(journey: Journey): string {
  const day = (offset: number) => (offset > 0 ? `+${String(offset)}` : "");
  return `${formatClock(journey.dep)}${day(journey.depDayOffset)} → ${formatClock(journey.arr)}${day(journey.arrDayOffset)} ${journey.trainNo} ${String(journey.durationMin)} min`;
}

describe("the start of daylight saving, Sunday 2026-10-04", () => {
  test("the clocks jump from 02:00 AEST to 03:00 AEDT", () => {
    expect(SATURDAY_NIGHT).toBe(Date.UTC(2026, 9, 3, 13, 50));
    expect(at("2026-10-04T01:59")).toBe(Date.UTC(2026, 9, 3, 15, 59));
    expect(at("2026-10-04T03:00")).toBe(Date.UTC(2026, 9, 3, 16, 0));
  });

  describe("serviceInstant", () => {
    test("counts Saturday's times from midnight AEST, so 26:00 is the jump itself", () => {
      expect(serviceInstant("20261003", 0)).toBe(Date.UTC(2026, 9, 2, 14, 0));
      expect(formatClock(serviceInstant("20261003", 25 * 60 + 30))).toBe("01:30");
      expect(serviceInstant("20261003", 26 * 60)).toBe(Date.UTC(2026, 9, 3, 16, 0));
      expect(formatClock(serviceInstant("20261003", 26 * 60))).toBe("03:00");
      expect(formatClock(serviceInstant("20261003", 26 * 60 + 30))).toBe("03:30");
      expect(formatClock(serviceInstant("20261003", 27 * 60))).toBe("04:00");
    });

    test("counts Sunday's times from 23:00 AEST on the Saturday", () => {
      expect(serviceInstant("20261004", 0)).toBe(Date.UTC(2026, 9, 3, 13, 0));
      expect(formatClock(serviceInstant("20261004", 0))).toBe("23:00");
      expect(formatClock(serviceInstant("20261004", 60))).toBe("00:00");
      expect(formatClock(serviceInstant("20261004", 6 * 60))).toBe("06:00");
    });
  });

  describe("searchJourneys", () => {
    test("a Saturday 25:30 trip runs 90 minutes through the jump", () => {
      const { earlier, later } = searchJourneys(
        timetable,
        stationTrips,
        station("NTH"),
        station("STH"),
        SATURDAY_NIGHT,
        { after: 5, before: 5 },
      );
      expect(earlier.map((journey) => describeJourney(journey))).toEqual([
        "22:00 → 23:30 9101 90 min",
      ]);
      expect(later.map((journey) => describeJourney(journey))).toEqual([
        "00:00+1 → 01:00+1 9105 60 min",
        "01:30+1 → 04:00+1 9102 90 min",
        "06:00+1 → 07:30+1 9103 90 min",
      ]);
      expect(later.map((journey) => journey.serviceDate)).toEqual([
        "20261004",
        "20261003",
        "20261004",
      ]);
    });

    test("finds a Sunday trip that leaves before Saturday's after-midnight trip", () => {
      // Saturday's 9102 alone would fill the search, but Sunday's service day starts at
      // 23:00 AEST on the Saturday, so Sunday's 9105 can still leave first.
      const { later } = searchJourneys(
        timetable,
        stationTrips,
        station("NTH"),
        station("STH"),
        SATURDAY_NIGHT,
        { after: 1, before: 0 },
      );
      expect(later.map((journey) => describeJourney(journey))).toEqual([
        "00:00+1 → 01:00+1 9105 60 min",
      ]);
    });

    test("boarding at the stop timed at the jump gives a 60-minute ride", () => {
      const { later } = searchJourneys(
        timetable,
        stationTrips,
        station("MID"),
        station("STH"),
        at("2026-10-04T01:00"),
        { after: 1, before: 0 },
      );
      expect(later.map((journey) => describeJourney(journey))).toEqual([
        "03:00 → 04:00 9102 60 min",
      ]);
    });

    test("a start time the clocks skip, 02:30, searches from 03:30 AEDT", () => {
      const { earlier, later } = searchJourneys(
        timetable,
        stationTrips,
        station("MID"),
        station("EST"),
        at("2026-10-04T02:30"),
        { after: 1, before: 1 },
      );
      expect(earlier.map((journey) => describeJourney(journey))).toEqual([
        "03:00 → 03:30 9102 30 min",
      ]);
      expect(later.map((journey) => describeJourney(journey))).toEqual([
        "06:30 → 07:00 9103 30 min",
      ]);
    });
  });

  test("the board lists Saturday's after-midnight trip among Sunday morning's departures", () => {
    const { later } = searchBoard(
      timetable,
      stationTrips,
      station("NTH"),
      undefined,
      at("2026-10-04T00:00"),
      { after: 5, before: 0 },
    );
    expect(later.map((row) => `${formatClock(row.dep)} ${row.trainNo} ${row.serviceDate}`)).toEqual(
      ["00:00 9105 20261004", "01:30 9102 20261003", "06:00 9103 20261004"],
    );
    expect(later.map((row) => row.depDayOffset)).toEqual([0, 0, 0]);
  });

  test("the countdown counts real time, an hour less than the clocks show", () => {
    const { later } = searchJourneys(
      timetable,
      stationTrips,
      station("NTH"),
      station("STH"),
      SATURDAY_NIGHT,
      { after: 3, before: 0 },
    );
    expect(later.map((journey) => formatCountdown(journey.dep - SATURDAY_NIGHT))).toEqual([
      "in 10 min",
      "in 1 h 40",
      // 23:50 to 06:00 is 6 h 10 by the clock.
      "in 5 h 10",
    ]);
  });

  test("a trip link names Saturday's service day for the after-midnight trip", () => {
    const tripIdx = findTrip(timetable, "20261003", "9102");
    expect(tripIdx).toBeDefined();
    expect(findTrip(timetable, "20261004", "9102")).toBeUndefined();
  });
});
