import { describe, expect, test, vi } from "vitest";
import {
  FORMAT_VERSION,
  makeStop,
  makeTrip,
  NO_DROPOFF,
  NO_PICKUP,
  parseTimetable,
  stopArr,
  stopDep,
  stopFlags,
  stopStation,
  TimetableFormatError,
  tripDirection,
  tripHeadsign,
  tripRoute,
  tripService,
  tripStops,
  tripTrainNo,
  type Feed,
  type Route,
  type Service,
  type Station,
  type StopTuple,
  type Timetable,
  type Trip,
} from "./timetable.ts";

function minimal(): Timetable {
  const feed: Feed = { lastModified: "Sat, 28 Nov 2026 00:02:14 GMT", etag: '"1795"' };
  const routes: Route[] = [{ name: "Geelong - Melbourne", line: 0 }];
  const stations: Station[] = [
    {
      code: "SSS",
      id: "vic:rail:SSS",
      name: "Southern Cross",
      lat: -37.818,
      lon: 144.952,
      lines: [0],
    },
    { code: "LRA", id: "vic:rail:LRA", name: "Lara", lat: -38.022, lon: 144.415, lines: [0] },
  ];
  const service: Service = {
    days: "1111100",
    start: "20261125",
    end: "20270228",
    add: [],
    remove: ["20270126"],
  };
  const stops: StopTuple[] = [
    [0, 1235, 1235, NO_DROPOFF],
    [1, 1285, 1286, NO_PICKUP | NO_DROPOFF],
  ];
  const trip: Trip = ["T0_2", 0, 0, "Waurn Ponds", "8807", stops];
  return {
    version: FORMAT_VERSION,
    generated: "2026-11-30T10:00:00Z",
    feed,
    validFrom: "20261125",
    validTo: "20270228",
    lines: ["Geelong"],
    routes,
    stations,
    services: { T0_2: service },
    trips: [trip],
  };
}

/** Parses the minimal timetable after applying `change` to a fresh copy of it. */
function parseChanged(change: (json: Timetable) => void): Timetable {
  const json = minimal();
  change(json);
  return parseTimetable(json);
}

/** The path of the TimetableFormatError `run` throws, or a description of what it did instead. */
function errorPath(run: () => unknown): string {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  return caught instanceof TimetableFormatError
    ? caught.path
    : `no TimetableFormatError (threw ${String(caught)})`;
}

describe("parseTimetable", () => {
  test("accepts a valid minimal timetable and returns it", () => {
    const json: unknown = structuredClone(minimal());
    expect(parseTimetable(json)).toBe(json);
    expect(parseTimetable(json)).toEqual(minimal());
  });

  test("rejects a different format version with a clear message", () => {
    expect(() =>
      parseChanged((json) => {
        json.version = 2 as typeof FORMAT_VERSION;
      }),
    ).toThrow("Invalid timetable at version: expected format version 1, got 2");
    expect(errorPath(() => parseTimetable({}))).toBe("version");
  });

  test("rejects something that isn't an object", () => {
    expect(errorPath(() => parseTimetable(null))).toBe("(root)");
    expect(errorPath(() => parseTimetable([]))).toBe("(root)");
  });

  test("rejects an out-of-range station index in a stop", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][1][0] = 2;
        }),
      ),
    ).toBe("trips[0][5][1][0]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][1][0] = -1;
        }),
      ),
    ).toBe("trips[0][5][1][0]");
  });

  test("rejects a negative or fractional time", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][0][1] = -5;
        }),
      ),
    ).toBe("trips[0][5][0][1]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][0][2] = 1235.5;
        }),
      ),
    ).toBe("trips[0][5][0][2]");
  });

  test("rejects a departure before the arrival at the same stop", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][1][2] = 1284;
        }),
      ),
    ).toBe("trips[0][5][1][2]");
  });

  test("rejects an arrival before the previous stop's departure", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][1][1] = 1234;
        }),
      ),
    ).toBe("trips[0][5][1][1]");
  });

  test("rejects a trip with fewer than 2 stops", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5].pop();
        }),
      ),
    ).toBe("trips[0][5]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5] = [];
        }),
      ),
    ).toBe("trips[0][5]");
  });

  test("accepts times past midnight on the service day", () => {
    const timetable = parseChanged((json) => {
      json.trips[0][5][0] = [0, 1430, 1430, 0];
      json.trips[0][5][1] = [1, 1480, 1480, 0];
    });
    expect(timetable.trips[0][5][1][1]).toBe(1480);
  });

  test("rejects a trip whose service id isn't in services", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][0] = "T9_9";
        }),
      ),
    ).toBe("trips[0][0]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][0] = "toString";
        }),
      ),
    ).toBe("trips[0][0]");
  });

  test("names the first bad path in nested objects", () => {
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.routes[0].line = 1;
        }),
      ),
    ).toBe("routes[0].line");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.stations[1].lines = [3];
        }),
      ),
    ).toBe("stations[1].lines[0]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.stations[1].code = "SSS";
        }),
      ),
    ).toBe("stations[1].code");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.services.T0_2.days = "11111";
        }),
      ),
    ).toBe("services.T0_2.days");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.services.T0_2.remove = ["2027-01-26"];
        }),
      ),
    ).toBe("services.T0_2.remove[0]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][2] = 2 as Trip[2];
        }),
      ),
    ).toBe("trips[0][2]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          json.trips[0][5][0][3] = 4;
        }),
      ),
    ).toBe("trips[0][5][0][3]");
    expect(
      errorPath(() =>
        parseChanged((json) => {
          delete (json as Partial<Timetable>).feed;
        }),
      ),
    ).toBe("feed");
  });

  test("validates a 150,000-stop timetable quickly", () => {
    const timetable = minimal();
    const stationCount = 100;
    timetable.stations = Array.from({ length: stationCount }, (_unused, i) => ({
      code: `S${String(i)}`,
      id: `vic:rail:S${String(i)}`,
      name: `Station ${String(i)}`,
      lat: -37,
      lon: 144,
      lines: [0],
    }));
    timetable.trips = Array.from({ length: 10_000 }, (_unused, i): Trip => {
      const stops = Array.from({ length: 15 }, (_unusedStop, j): StopTuple => {
        const time = 300 + (i % 1000) + j * 5;
        return [j * 6, time, time + 1, j === 0 ? NO_DROPOFF : 0];
      });
      return ["T0_2", 0, (i % 2) as 0 | 1, "Waurn Ponds", String(8000 + (i % 500)), stops];
    });
    const json: unknown = structuredClone(timetable);

    // Measure on the real clock: fake timers may stand in for performance.now.
    vi.useRealTimers();
    let fastest = Infinity;
    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      parseTimetable(json);
      fastest = Math.min(fastest, performance.now() - start);
    }
    expect(fastest).toBeLessThan(100);
  });
});

describe("trip and stop accessors", () => {
  test("read back the fields a trip and its stops were made from", () => {
    const stop = makeStop(3, 1235, 1236, NO_PICKUP);
    const trip = makeTrip({
      serviceId: "T0_2",
      route: 1,
      direction: 1,
      headsign: "Waurn Ponds",
      trainNo: "8807",
      stops: [stop, makeStop(4, 1285, 1285, 0)],
    });
    expect(tripService(trip)).toBe("T0_2");
    expect(tripRoute(trip)).toBe(1);
    expect(tripDirection(trip)).toBe(1);
    expect(tripHeadsign(trip)).toBe("Waurn Ponds");
    expect(tripTrainNo(trip)).toBe("8807");
    expect(tripStops(trip)).toHaveLength(2);
    expect(tripStops(trip)[0]).toBe(stop);
    expect([stopStation(stop), stopArr(stop), stopDep(stop), stopFlags(stop)]).toEqual([
      3,
      1235,
      1236,
      NO_PICKUP,
    ]);
  });

  test("read the timetable.json layout", () => {
    const trip = minimal().trips[0];
    expect(tripService(trip)).toBe("T0_2");
    expect(tripTrainNo(trip)).toBe("8807");
    expect(stopDep(tripStops(trip)[1])).toBe(1286);
  });
});
