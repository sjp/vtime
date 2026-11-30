import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import syntheticJson from "../../scripts/fixtures/gtfs-synthetic/timetable.json" with { type: "json" };
import { buildIndex } from "./stationIndex.ts";
import { parseTimetable, type Timetable, type Trip } from "./timetable.ts";

const real = parseTimetable(realJson);
const synthetic = parseTimetable(syntheticJson);

/** The trips calling at each station, found the slow way. */
function expectedTrips(timetable: Timetable): number[][] {
  return timetable.stations.map((_, station) =>
    timetable.trips.flatMap((trip, t) => (trip[5].some(([s]) => s === station) ? [t] : [])),
  );
}

describe("buildIndex", () => {
  test.each([
    ["the real fixture", real],
    ["the synthetic fixture", synthetic],
  ])("lists every trip calling at each station, in timetable order, for %s", (_, timetable) => {
    const { stationTrips } = buildIndex(timetable);
    expect(stationTrips).toHaveLength(timetable.stations.length);
    expect(stationTrips.every((trips) => trips instanceof Uint32Array)).toBe(true);
    expect(stationTrips.map((trips) => Array.from(trips))).toEqual(expectedTrips(timetable));
  });

  test("lists a trip that calls at a station twice only once", () => {
    const trip: Trip = [
      "WK",
      0,
      0,
      "Loop",
      "1",
      [
        [0, 0, 0, 0],
        [1, 5, 5, 0],
        [0, 10, 10, 0],
      ],
    ];
    const timetable: Timetable = { ...synthetic, trips: [trip, trip] };
    const { stationTrips } = buildIndex(timetable);
    expect([...stationTrips[0]]).toEqual([0, 1]);
    expect([...stationTrips[1]]).toEqual([0, 1]);
    expect([...stationTrips[2]]).toEqual([]);
  });

  test("finds each station's index by its code", () => {
    const { stationByCode } = buildIndex(real);
    expect(stationByCode.size).toBe(real.stations.length);
    const sss = stationByCode.get("SSS");
    expect(sss).toBeDefined();
    expect(real.stations[sss ?? -1]?.name).toBe("Southern Cross");
    for (const [code, index] of stationByCode) {
      expect(real.stations[index]?.code).toBe(code);
    }
    expect(stationByCode.get("XYZ")).toBeUndefined();
  });
});
