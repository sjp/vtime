import { describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import syntheticJson from "../../scripts/fixtures/gtfs-synthetic/timetable.json" with { type: "json" };
import { searchJourneys, type Journey, type SearchOptions } from "./search.ts";
import { buildIndex } from "./stationIndex.ts";
import { formatClock, parseLocalDateTime } from "./time.ts";
import { parseTimetable, type Timetable, type Trip } from "./timetable.ts";

const real = parseTimetable(realJson);
const synthetic = parseTimetable(syntheticJson);

function at(text: string): number {
  const instant = parseLocalDateTime(text);
  if (instant === undefined) {
    throw new Error(`Bad test time ${text}`);
  }
  return instant;
}

/** Monday 2026-11-30 18:00 AEDT, where the fake clock starts. */
const MONDAY_6PM = at("2026-11-30T18:00");

function search(
  timetable: Timetable,
  from: string,
  to: string,
  start: number,
  options: SearchOptions,
) {
  const station = (code: string) => timetable.stations.findIndex((s) => s.code === code);
  return searchJourneys(
    timetable,
    buildIndex(timetable).stationTrips,
    station(from),
    station(to),
    start,
    options,
  );
}

/** A journey as a departure board shows it, e.g. "23:30 → 00:20+1 Waurn Ponds 8817". */
function describeJourney(journey: Journey): string {
  const day = (offset: number) =>
    offset > 0 ? `+${String(offset)}` : offset < 0 ? String(offset) : "";
  const dep = `${formatClock(journey.dep)}${day(journey.depDayOffset)}`;
  const arr = `${formatClock(journey.arr)}${day(journey.arrDayOffset)}`;
  return `${dep} → ${arr} ${journey.terminal} ${journey.trainNo}`;
}

describe("searchJourneys on the real feed published 2026-11-27", () => {
  test("the fake clock starts at Monday 2026-11-30 18:00 in Melbourne", () => {
    expect(Date.now()).toBe(MONDAY_6PM);
  });

  test("Southern Cross to Lara from 18:00 flows past midnight", () => {
    const { later } = search(real, "SSS", "LRA", MONDAY_6PM, { after: 12, before: 0 });
    expect(later.map((journey) => describeJourney(journey))).toEqual([
      "18:12 → 18:55 Waurn Ponds 8791",
      "18:31 → 19:14 Waurn Ponds 8795",
      "18:58 → 19:43 Waurn Ponds 8797",
      "19:33 → 20:24 Waurn Ponds 8799",
      "19:55 → 20:45 Waurn Ponds 8803",
      "20:35 → 21:25 Waurn Ponds 8807",
      "21:15 → 22:05 Waurn Ponds 8811",
      "22:00 → 22:50 Waurn Ponds 8813",
      "22:45 → 23:35 Waurn Ponds 8815",
      "23:30 → 00:20+1 Waurn Ponds 8817",
      "00:15+1 → 01:05+1 Waurn Ponds 8819",
      "01:15+1 → 02:05+1 Waurn Ponds 8821",
    ]);
    // The trains after midnight still belong to Monday's service day.
    expect(new Set(later.map((journey) => journey.serviceDate))).toEqual(new Set(["20261130"]));
  });

  test("each journey points at its trip and stops", () => {
    const { later } = search(real, "SSS", "LRA", MONDAY_6PM, { after: 1, before: 0 });
    const [journey] = later;
    const trip: Trip = real.trips[journey.tripIdx];
    expect(trip[4]).toBe("8791");
    expect(real.stations[trip[5][journey.boardIdx][0]].code).toBe("SSS");
    expect(real.stations[trip[5][journey.alightIdx][0]].code).toBe("LRA");
    expect(journey.dep).toBe(at("2026-11-30T18:12"));
    expect(journey.arr).toBe(at("2026-11-30T18:55"));
    expect(journey.durationMin).toBe(43);
  });

  test("Southern Cross to Geelong from 19:00 includes the Warrnambool train", () => {
    const { later } = search(real, "SSS", "GEL", at("2026-11-30T19:00"), {
      after: 10,
      before: 0,
    });
    const before8pm = later.filter((journey) => journey.dep < at("2026-11-30T20:00"));
    expect(before8pm.map((journey) => describeJourney(journey))).toEqual([
      "19:25 → 20:15 Warrnambool 8869",
      "19:33 → 20:40 Waurn Ponds 8799",
      "19:55 → 21:00 Waurn Ponds 8803",
    ]);
  });

  test("Southern Cross to Lara never offers the Warrnambool train, which skips Lara", () => {
    const { earlier, later } = search(real, "SSS", "LRA", MONDAY_6PM, {
      after: 50,
      before: 50,
    });
    expect([...earlier, ...later].map((journey) => journey.trainNo)).not.toContain("8869");
  });

  test("Lara to Southern Cross returns only trains towards Melbourne", () => {
    const { earlier, later } = search(real, "LRA", "SSS", MONDAY_6PM, {
      after: 20,
      before: 20,
    });
    const journeys = [...earlier, ...later];
    expect(journeys).toHaveLength(40);
    for (const journey of journeys) {
      expect(real.trips[journey.tripIdx][2]).toBe(1);
      expect(journey.terminal).toBe("Southern Cross");
    }
    expect(later.slice(0, 2).map((journey) => describeJourney(journey))).toEqual([
      "18:04 → 18:56 Southern Cross 8796",
      "18:21 → 19:15 Southern Cross 8800",
    ]);
  });

  test("earlier returns the departures before the start, the most recent last", () => {
    const { earlier } = search(real, "SSS", "LRA", MONDAY_6PM, { after: 0, before: 3 });
    expect(earlier.map((journey) => describeJourney(journey))).toEqual([
      "17:29 → 18:11 Waurn Ponds 8783",
      "17:45 → 18:31 Waurn Ponds 8787",
      "17:52 → 18:40 Waurn Ponds 8789",
    ]);
  });

  test("results are in departure order across the service days searched", () => {
    const { earlier, later } = search(real, "SSS", "GEL", at("2026-12-01T00:30"), {
      after: 40,
      before: 40,
    });
    const deps = [...earlier, ...later].map((journey) => journey.dep);
    expect(deps).toEqual(deps.toSorted((a, b) => a - b));
    expect(new Set(earlier.map((journey) => journey.serviceDate))).toEqual(new Set(["20261130"]));
  });

  test("a station to itself finds nothing", () => {
    expect(search(real, "SSS", "SSS", MONDAY_6PM, { after: 10, before: 10 })).toEqual({
      earlier: [],
      later: [],
    });
  });

  test("stops at the end of the feed", () => {
    const { later } = search(real, "SSS", "GEL", at("2026-12-01T23:00"), {
      after: 100,
      before: 0,
    });
    expect(later.length).toBeGreaterThan(0);
    expect(later.length).toBeLessThan(100);
    expect(later.every((journey) => journey.serviceDate === "20261201")).toBe(true);
  });

  test("finds nothing on dates the feed doesn't cover", () => {
    expect(search(real, "SSS", "GEL", at("2027-06-01T12:00"), { after: 10, before: 10 })).toEqual({
      earlier: [],
      later: [],
    });
  });
});

describe("searchJourneys on the synthetic feed", () => {
  const trains = (journeys: Journey[], serviceDate?: string) =>
    journeys
      .filter((journey) => serviceDate === undefined || journey.serviceDate === serviceDate)
      .map((journey) => journey.trainNo);

  test("doesn't let you alight where a trip only picks up", () => {
    const { later } = search(synthetic, "NTH", "MID", at("2027-03-30T00:00"), {
      after: 50,
      before: 0,
    });
    expect(trains(later, "20270330")).toEqual(["9001", "9002", "9003"]);
    expect(trains(later)).not.toContain("9004");
  });

  test("doesn't let you board where a trip only sets down", () => {
    const { later } = search(synthetic, "EST", "STH", at("2027-03-30T00:00"), {
      after: 50,
      before: 0,
    });
    expect(trains(later, "20270330")).toEqual(["9001", "9002", "9003"]);
    expect(trains(later)).not.toContain("9004");
  });

  test("finds nothing towards the city from a set-down-only stop", () => {
    const result = search(synthetic, "MID", "NTH", at("2027-03-30T00:00"), {
      after: 10,
      before: 10,
    });
    expect(result).toEqual({ earlier: [], later: [] });
  });

  test("allows a ride between the trap stops", () => {
    const { later } = search(synthetic, "MID", "EST", at("2027-03-30T00:00"), {
      after: 50,
      before: 0,
    });
    expect(trains(later, "20270330")).toEqual(["9001", "9004", "9002", "9003"]);
  });

  test("a trip timed 25:10 on the previous service day appears after midnight", () => {
    const { earlier, later } = search(synthetic, "NTH", "MID", at("2027-03-31T00:30"), {
      after: 1,
      before: 1,
    });
    expect(later.map((journey) => describeJourney(journey))).toEqual([
      "01:10 → 01:35 Southport 9003",
    ]);
    expect(later[0]).toMatchObject({
      serviceDate: "20270330",
      depDayOffset: 0,
      dep: at("2027-03-31T01:10"),
    });
    expect(earlier.map((journey) => describeJourney(journey))).toEqual([
      "23:40-1 → 00:05 Southport 9002",
    ]);
    expect(earlier[0]).toMatchObject({ depDayOffset: -1, arrDayOffset: 0 });
  });

  test("a removed service is absent and an added one present", () => {
    const { later } = search(synthetic, "NTH", "STH", at("2027-04-05T00:00"), {
      after: 50,
      before: 0,
    });
    expect(trains(later, "20270405")).toEqual(["9007"]);
  });

  test("the Thursday-only service runs only on Thursday", () => {
    const thursday = search(synthetic, "NTH", "EST", at("2027-04-01T00:00"), {
      after: 50,
      before: 0,
    });
    expect(trains(thursday.later, "20270401")).toEqual(["9001", "9006", "9004", "9002", "9003"]);
    const friday = search(synthetic, "NTH", "EST", at("2027-04-02T00:00"), {
      after: 50,
      before: 0,
    });
    expect(trains(friday.later, "20270402")).toEqual(["9001", "9004", "9002", "9003"]);
  });

  test("times a trip through the end of daylight saving correctly", () => {
    const { later } = search(synthetic, "NTH", "STH", at("2027-04-04T00:00"), {
      after: 3,
      before: 0,
    });
    // GTFS times count from noon minus 12 hours, which on Sunday 2027-04-04 is 01:00 AEDT
    // (UTC+11), so 01:30 is 02:30 AEDT. The clocks go back from 03:00 AEDT to 02:00 AEST
    // (UTC+10), so 03:30 is 03:30 AEST and the ride takes two hours, not three.
    const sunday9008 = later.find((j) => j.trainNo === "9008" && j.serviceDate === "20270404");
    expect(sunday9008).toMatchObject({
      dep: Date.UTC(2027, 3, 3, 15, 30),
      arr: Date.UTC(2027, 3, 3, 17, 30),
      durationMin: 120,
    });
    expect(sunday9008 && describeJourney(sunday9008)).toBe("02:30 → 03:30 Southport 9008");
    // Saturday's 25:10 departure is 01:10 AEDT on Sunday, before 9008, and its 27:00
    // arrival is the instant the clocks go back.
    expect(later.map((j) => `${j.trainNo} ${j.serviceDate}`)).toEqual([
      "9009 20270403",
      "9008 20270404",
      "9009 20270404",
    ]);
    expect(later[0]).toMatchObject({
      dep: Date.UTC(2027, 3, 3, 14, 10),
      arr: Date.UTC(2027, 3, 3, 16, 0),
    });
  });
});

describe("searchJourneys speed", () => {
  /**
   * A timetable the size of the full V/Line feed, about 10,000 trips, made by repeating
   * the real fixture's trips. Every copy calls at Southern Cross, so a search from there
   * reads more trips than it would in the real feed.
   */
  function fullSize(): Timetable {
    const trips: Trip[] = [];
    while (trips.length < 10_000) {
      trips.push(...real.trips);
    }
    return { ...real, trips };
  }

  test("searches Southern Cross to Geelong in well under the time budget", () => {
    const timetable = fullSize();
    const index = buildIndex(timetable).stationTrips;
    const from = timetable.stations.findIndex((s) => s.code === "SSS");
    const to = timetable.stations.findIndex((s) => s.code === "GEL");
    const run = () =>
      searchJourneys(timetable, index, from, to, MONDAY_6PM, { after: 12, before: 3 });
    run();
    // The fake clock would stop performance.now() from measuring anything.
    vi.useRealTimers();
    const runs = 20;
    const begin = performance.now();
    for (let i = 0; i < runs; i++) {
      run();
    }
    const msPerSearch = (performance.now() - begin) / runs;
    // The target is 5 ms on the full feed. The limit is generous so slow CI machines
    // pass, while still catching a search that scans far more than it should.
    expect(msPerSearch).toBeLessThan(50);
  });
});
