import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { parseLocalDateTime } from "./time.ts";
import { parseTimetable, type Service, type Timetable, type Trip } from "./timetable.ts";
import {
  effectiveLastDate,
  medianTripsByWeekday,
  outsideDataText,
  warningsFor,
} from "./warnings.ts";

const real = parseTimetable(realJson);

function at(localTime: string): number {
  const instant = parseLocalDateTime(localTime);
  if (instant === undefined) {
    throw new Error(`Not a Melbourne date and time: ${localTime}`);
  }
  return instant;
}

/**
 * A timetable covering four weeks from Monday 2027-03-01, from a feed published and built
 * just after midnight Melbourne time on its first day: `weekday` trips every weekday and `weekend` trips at
 * weekends, with the weekday service removed on `removed` and `extra` trips running in
 * its place.
 */
function quietDayTimetable({
  weekday,
  weekend,
  extra,
  removed,
}: {
  weekday: number;
  weekend: number;
  extra: number;
  removed: string;
}): Timetable {
  const service = (days: string, remove: string[], add: string[]): Service => ({
    days,
    start: "20270301",
    end: "20270328",
    add,
    remove,
  });
  const trips = (serviceId: string, count: number): Trip[] =>
    Array.from({ length: count }, (_, n) => [serviceId, 0, 0, "Somewhere", String(n), []]);
  return {
    ...real,
    generated: "2027-02-28T13:30:00.000Z",
    feed: { etag: "", lastModified: "Sun, 28 Feb 2027 13:30:00 GMT" },
    validFrom: "20270301",
    validTo: "20270328",
    services: {
      WK: service("1111100", [removed], []),
      WE: service("0000011", [], []),
      SUB: service("0000000", [], [removed]),
    },
    trips: [...trips("WK", weekday), ...trips("WE", weekend), ...trips("SUB", extra)],
  };
}

describe("warningsFor on the real feed published 2026-11-27", () => {
  test("warns of nothing on a covered date two days after the build", () => {
    expect(warningsFor(real, "20261130", at("2026-11-30T18:00"))).toEqual([]);
  });

  test("says there's no data after the last covered date", () => {
    expect(warningsFor(real, "20261202", at("2026-11-30T18:00"))).toEqual([
      { kind: "after-data", lastDate: "20261201" },
    ]);
  });

  test("says there's no data before the first covered date", () => {
    expect(warningsFor(real, "20261128", at("2026-11-28T18:00"))).toEqual([
      { kind: "before-data", validFrom: "20261129" },
    ]);
  });

  test("doesn't call the data stale at exactly 21 days after the feed changed", () => {
    const built = Date.parse(real.feed.lastModified);
    expect(warningsFor(real, "20261130", built + 21 * 24 * 3600_000)).toEqual([]);
  });

  test("calls the data stale once the feed is over 21 days old, counting whole days", () => {
    const built = Date.parse(real.feed.lastModified);
    expect(warningsFor(real, "20261130", built + 21 * 24 * 3600_000 + 1)).toEqual([
      { kind: "stale", days: 21 },
    ]);
    expect(warningsFor(real, "20261130", built + 23.5 * 24 * 3600_000)).toEqual([
      { kind: "stale", days: 23 },
    ]);
  });

  test("puts a date outside the data before stale data", () => {
    expect(warningsFor(real, "20261223", at("2026-12-23T08:00"))).toEqual([
      { kind: "after-data", lastDate: "20261201" },
      { kind: "stale", days: 24 },
    ]);
  });
});

describe("warningsFor a date with fewer trains than usual", () => {
  test("takes the median of each weekday across the dates covered", () => {
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 1, removed: "20270309" });
    // Tuesdays run 10, 1, 10 and 10 trips, so their median is 10.
    expect(medianTripsByWeekday(timetable)).toEqual([10, 10, 10, 10, 10, 4, 4]);
  });

  test("warns when a date has under 60% of its weekday's median", () => {
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 5, removed: "20270309" });
    expect(warningsFor(timetable, "20270309", at("2027-03-09T08:00"))).toEqual([
      { kind: "few-trains", date: "20270309" },
    ]);
  });

  test("doesn't warn at exactly 60% of the median", () => {
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 6, removed: "20270309" });
    expect(warningsFor(timetable, "20270309", at("2027-03-09T08:00"))).toEqual([]);
  });

  test("compares a date only with the same weekday", () => {
    // A weekend day's 4 trips are well under a weekday's 10, but usual for a weekend.
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 5, removed: "20270309" });
    expect(warningsFor(timetable, "20270313", at("2027-03-13T08:00"))).toEqual([]);
    expect(warningsFor(timetable, "20270310", at("2027-03-10T08:00"))).toEqual([]);
  });

  test("puts stale data before fewer trains than usual", () => {
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 0, removed: "20270322" });
    expect(warningsFor(timetable, "20270322", at("2027-03-22T08:00"))).toEqual([
      { kind: "stale", days: 21 },
      { kind: "few-trains", date: "20270322" },
    ]);
  });

  test("doesn't also warn of few trains on a date outside the data", () => {
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 5, removed: "20270309" });
    expect(warningsFor(timetable, "20270329", at("2027-03-09T08:00"))).toEqual([
      { kind: "after-data", lastDate: "20270328" },
    ]);
  });
});

/**
 * A timetable whose main services run 12 weeks from Monday 2027-01-04 to Sunday
 * 2027-03-28, 10 trips each weekday and 4 each weekend day, with the weekday service
 * removed on Tuesday 2027-01-26. One more service runs a single trip every day until
 * 2027-12-31, so the data nominally covers the whole year. The feed was published and
 * built on Sunday 2027-01-03.
 */
function longRunningTimetable(): Timetable {
  const service = (days: string, end: string, remove: string[]): Service => ({
    days,
    start: "20270104",
    end,
    add: [],
    remove,
  });
  const trips = (serviceId: string, count: number): Trip[] =>
    Array.from({ length: count }, (_, n) => [serviceId, 0, 0, "Somewhere", String(n), []]);
  return {
    ...real,
    generated: "2027-01-03T13:30:00.000Z",
    feed: { etag: "", lastModified: "Sun, 03 Jan 2027 13:30:00 GMT" },
    validFrom: "20270104",
    validTo: "20271231",
    services: {
      WK: service("1111100", "20270328", ["20270126"]),
      WE: service("0000011", "20270328", []),
      LONG: service("1111111", "20271231", []),
    },
    trips: [...trips("WK", 10), ...trips("WE", 4), ...trips("LONG", 1)],
  };
}

describe("warningsFor with one service running long after the rest", () => {
  test("takes the medians over the first eight weeks", () => {
    expect(medianTripsByWeekday(longRunningTimetable())).toEqual([11, 11, 11, 11, 11, 5, 5]);
  });

  test("leaves near-empty dates out of the medians", () => {
    // The main services end after four weeks, so the second half of the eight-week window
    // has a single trip a day, under a tenth of the busiest date's 11.
    const timetable = longRunningTimetable();
    timetable.services.WK = { ...timetable.services.WK, end: "20270131" };
    timetable.services.WE = { ...timetable.services.WE, end: "20270131" };
    expect(medianTripsByWeekday(timetable)).toEqual([11, 11, 11, 11, 11, 5, 5]);
    expect(effectiveLastDate(timetable)).toBe("20270131");
  });

  test("still flags a holiday with fewer trains than usual", () => {
    expect(warningsFor(longRunningTimetable(), "20270126", at("2027-01-20T08:00"))).toEqual([
      { kind: "few-trains", date: "20270126" },
    ]);
  });

  test("says there's no data after the main services end", () => {
    const timetable = longRunningTimetable();
    expect(effectiveLastDate(timetable)).toBe("20270328");
    expect(warningsFor(timetable, "20270328", at("2027-01-20T08:00"))).toEqual([]);
    expect(warningsFor(timetable, "20270329", at("2027-01-20T08:00"))).toEqual([
      { kind: "after-data", lastDate: "20270328" },
    ]);
  });

  test("keeps the nominal last date for the date picker", () => {
    const timetable = longRunningTimetable();
    expect(outsideDataText(timetable, "20270329")).toBeUndefined();
    expect(outsideDataText(timetable, "20280101")).toBe("No timetable data after Fri 31 Dec 2027.");
  });
});

describe("effectiveLastDate", () => {
  test("is the last covered date when every service ends together", () => {
    expect(effectiveLastDate(real)).toBe(real.validTo);
    const timetable = quietDayTimetable({ weekday: 10, weekend: 4, extra: 5, removed: "20270309" });
    expect(effectiveLastDate(timetable)).toBe("20270328");
  });
});

describe("outsideDataText", () => {
  test.each([
    ["after the last date", "20261202", "No timetable data after Tue 1 Dec 2026."],
    ["before the first date", "20261128", "No timetable data before Sun 29 Nov 2026."],
    ["on a covered date", "20261201", undefined],
  ])("%s", (_label, date, expected) => {
    expect(outsideDataText(real, date)).toBe(expected);
  });
});

describe("warningsFor an old feed", () => {
  test("doesn't call an unchanged feed out of date while the data covers the next two weeks", () => {
    // The feed is over nine weeks old, but the data runs to 2027-03-28.
    expect(warningsFor(longRunningTimetable(), "20270314", at("2027-03-14T23:59"))).toEqual([]);
  });

  test("calls an old feed out of date once the data ends within two weeks", () => {
    expect(warningsFor(longRunningTimetable(), "20270315", at("2027-03-15T08:00"))).toEqual([
      { kind: "stale", days: 70 },
    ]);
  });

  test("goes by when the feed last changed, not when the data was built", () => {
    const rebuilt = { ...real, generated: "2026-12-20T00:00:00.000Z" };
    expect(warningsFor(rebuilt, "20261130", at("2026-12-21T08:00"))).toEqual([
      { kind: "stale", days: 22 },
    ]);
    const republished = {
      ...real,
      feed: { ...real.feed, lastModified: "Sun, 20 Dec 2026 00:00:00 GMT" },
    };
    expect(warningsFor(republished, "20261130", at("2026-12-21T08:00"))).toEqual([]);
  });

  test("goes by the build time when the feed sent no Last-Modified", () => {
    const unknown = {
      ...real,
      generated: "2026-11-25T00:00:00.000Z",
      feed: { ...real.feed, lastModified: "" },
    };
    expect(warningsFor(unknown, "20261130", at("2026-12-21T08:00"))).toEqual([
      { kind: "stale", days: 25 },
    ]);
  });
});
