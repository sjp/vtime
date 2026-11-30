import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { NO_DROPOFF, NO_PICKUP, type Timetable } from "../src/core/timetable.ts";
import { main } from "./build-timetable.ts";
import { readLocalFeed } from "./feed-source.ts";
import { buildTimetable, minutes, stationName, type FeedFiles } from "./gtfs-timetable.ts";
import { runsOn, sanityCheck, type Limits } from "./sanity-checks.ts";

const FIXTURES = fileURLToPath(new URL("fixtures", import.meta.url));
const REAL = join(FIXTURES, "gtfs-2026-11-27");
const SYNTHETIC = join(FIXTURES, "gtfs-synthetic");
const INFO = { generated: "2026-11-28T00:02:14.000Z", feed: { etag: '"x"', lastModified: "" } };

const realFiles = await readLocalFeed(REAL);
const syntheticFiles = await readLocalFeed(SYNTHETIC);
const real = buildTimetable(realFiles, INFO);
const synthetic = buildTimetable(syntheticFiles, INFO);

/** The first two items of a list that must have at least two. */
function firstTwo<T>(list: readonly T[]): [T, T] {
  const [first, second] = list;
  assert.ok(first !== undefined && second !== undefined, "expected at least two items");
  return [first, second];
}

function stationIndex(timetable: Timetable, code: string): number {
  const index = timetable.stations.findIndex((station) => station.code === code);
  assert.notEqual(index, -1, `station ${code}`);
  return index;
}

/**
 * A plain search over one service day: trips running on `day` that can be boarded at
 * `from` and left later at `to`, departing in [after, before) minutes from the start of
 * `day` (so trips past midnight count for the day they started). Returns train numbers
 * in departure order.
 */
function search(
  timetable: Timetable,
  fromCode: string,
  toCode: string,
  day: string,
  after = 0,
  before = Infinity,
) {
  const from = stationIndex(timetable, fromCode);
  const to = stationIndex(timetable, toCode);
  const results: { dep: number; train: string }[] = [];
  const services = new Map(Object.entries(timetable.services));
  for (const trip of timetable.trips) {
    const service = services.get(trip[0]);
    if (service === undefined || !runsOn(service, day)) {
      continue;
    }
    const stops = trip[5];
    const i = stops.findIndex((stop) => stop[0] === from && (stop[3] & NO_PICKUP) === 0);
    const j = stops.findLastIndex((stop) => stop[0] === to && (stop[3] & NO_DROPOFF) === 0);
    const dep = stops[i]?.[2] ?? 0;
    if (i !== -1 && j !== -1 && i < j && dep >= after && dep < before) {
      results.push({ dep, train: trip[4] });
    }
  }
  return results.toSorted((a, b) => a.dep - b.dep).map((result) => result.train);
}

function findTrip(timetable: Timetable, service: string, train: string) {
  const found = timetable.trips.find((t) => t[0] === service && t[4] === train);
  assert.ok(found, `trip ${service} ${train}`);
  return found;
}

await test("cleans station names", () => {
  assert.equal(stationName("Southern Cross Railway Station"), "Southern Cross");
  assert.equal(stationName("Midvale Railway Station "), "Midvale");
  assert.equal(stationName("Easton Station"), "Easton");
  assert.equal(stationName(" Lara "), "Lara");
});

await test("reads GTFS times as minutes, past midnight too", () => {
  assert.equal(minutes("08:20:00"), 500);
  assert.equal(minutes("25:10:00"), 1510);
  assert.equal(minutes("08:20:29"), 500);
  assert.equal(minutes("08:20:30"), 501);
  assert.throws(() => minutes("8.20"), /Invalid GTFS time/);
});

await test("synthetic feed: stations are cleaned, coded and numbered by name", () => {
  assert.deepEqual(
    synthetic.stations.map((station) => [station.code, station.id, station.name, station.lines]),
    [
      ["EST", "vic:rail:EST", "Easton", [0]],
      ["MID", "vic:rail:MID", "Midvale", [0]],
      ["NTH", "vic:rail:NTH", "Northgate", [0]],
      ["STH", "vic:rail:STH", "Southport", [0]],
    ],
  );
  assert.deepEqual(synthetic.lines, ["Southport"]);
  assert.deepEqual(synthetic.routes, [{ name: "Southport - Northgate", line: 0 }]);
  // Two platforms map to the one parent station.
  const mid = stationIndex(synthetic, "MID");
  assert.equal(findTrip(synthetic, "WK", "9005")[5][2]?.[0], mid);
  assert.equal(findTrip(synthetic, "WK", "9001")[5][1]?.[0], mid);
});

await test("synthetic feed: services with removals, additions and single weekdays", () => {
  assert.deepEqual(synthetic.services, {
    ADD: { days: "0000000", start: "20270405", end: "20270405", add: ["20270405"], remove: [] },
    TH: { days: "0001000", start: "20270329", end: "20270411", add: [], remove: [] },
    WE: { days: "0000011", start: "20270403", end: "20270411", add: [], remove: [] },
    WK: { days: "1111100", start: "20270329", end: "20270409", add: [], remove: ["20270405"] },
  });
  assert.equal(synthetic.validFrom, "20270329");
  assert.equal(synthetic.validTo, "20270411");
});

await test("synthetic feed: an added-only service needs no calendar.txt row", () => {
  const calendar = syntheticFiles.get("calendar.txt") ?? "";
  const files: FeedFiles = new Map([
    ...syntheticFiles,
    ["calendar.txt", calendar.replace(/^"ADD".*\r?\n/m, "")],
  ]);
  assert.notEqual(files.get("calendar.txt"), calendar);
  assert.deepEqual(buildTimetable(files, INFO), synthetic);
});

await test("synthetic feed: times past midnight, dwells, flags and headsigns", () => {
  assert.deepEqual(findTrip(synthetic, "WK", "9001"), [
    "WK",
    0,
    0,
    "Southport",
    "9001",
    [
      [2, 480, 480, NO_DROPOFF],
      [1, 500, 501, 0],
      [0, 520, 520, 0],
      [3, 540, 540, NO_PICKUP],
    ],
  ]);
  assert.deepEqual(
    findTrip(synthetic, "WK", "9002")[5].map((stop) => stop[1]),
    [1420, 1445, 1465, 1490],
  );
  assert.equal(findTrip(synthetic, "WK", "9003")[5][0]?.[2], 1510);
  assert.deepEqual(
    findTrip(synthetic, "WK", "9004")[5].map((stop) => stop[3]),
    [NO_DROPOFF, NO_DROPOFF, NO_PICKUP, NO_PICKUP],
  );
  const toCity = findTrip(synthetic, "WK", "9005");
  assert.equal(toCity[2], 1);
  assert.equal(toCity[3], "Northgate");
  assert.equal(findTrip(synthetic, "TH", "9006")[3], "Easton");
  assert.deepEqual(
    findTrip(synthetic, "WE", "9009")[5].map((stop) => stop[2]),
    [1510, 1540, 1590, 1620],
  );
});

await test("synthetic feed: trips are ordered by first departure", () => {
  assert.deepEqual(
    synthetic.trips.map((t) => t[4]),
    ["9008", "9005", "9001", "9007", "9010", "9006", "9004", "9002", "9003", "9009"],
  );
});

await test("synthetic feed: the expected searches", () => {
  assert.deepEqual(search(synthetic, "NTH", "MID", "20270330"), ["9001", "9002", "9003"]);
  assert.deepEqual(search(synthetic, "MID", "NTH", "20270330"), []);
  assert.deepEqual(search(synthetic, "EST", "STH", "20270330"), ["9001", "9002", "9003"]);
  assert.deepEqual(search(synthetic, "MID", "EST", "20270330"), ["9001", "9004", "9002", "9003"]);
  assert.deepEqual(search(synthetic, "NTH", "EST", "20270401"), [
    "9001",
    "9006",
    "9004",
    "9002",
    "9003",
  ]);
  assert.deepEqual(search(synthetic, "NTH", "EST", "20270402"), ["9001", "9004", "9002", "9003"]);
  assert.deepEqual(search(synthetic, "NTH", "STH", "20270405"), ["9007"]);
  assert.deepEqual(search(synthetic, "NTH", "STH", "20270404"), ["9008", "9009"]);
});

await test("real feed: Southern Cross to Lara from 18:00 on Monday 2026-11-30", () => {
  assert.deepEqual(
    // 8819 and 8821 depart at 24:15 and 25:15 on the 30th's service day.
    search(real, "SSS", "LRA", "20261130", 18 * 60),
    [
      "8791",
      "8795",
      "8797",
      "8799",
      "8803",
      "8807",
      "8811",
      "8813",
      "8815",
      "8817",
      "8819",
      "8821",
    ],
  );
});

await test("real feed: Southern Cross to Geelong from 19:00 to 20:00, including 8869", () => {
  assert.deepEqual(search(real, "SSS", "GEL", "20261130", 19 * 60, 20 * 60), [
    "8869",
    "8799",
    "8803",
  ]);
  const train = findTrip(real, "T0_2", "8869");
  assert.equal(train[3], "Warrnambool");
  const stations = train[5].map((stop) => stop[0]);
  assert.ok(stations.includes(stationIndex(real, "GEL")));
  const lara = stationIndex(real, "LRA");
  assert.ok(train[5].every((stop) => stop[0] !== lara || (stop[3] & NO_DROPOFF) !== 0));
});

await test("real feed: lines, routes and station lines", () => {
  assert.deepEqual(real.lines, ["Geelong"]);
  assert.deepEqual(
    real.routes.map((route) => route.name),
    ["Geelong - Melbourne", "Warrnambool - Melbourne via Colac & Geelong"],
  );
  assert.equal(real.trips.length, 233);
  assert.ok(real.stations.every((station) => station.lines.length === 1));
});

await test("two builds of the same feed are byte-identical", () => {
  assert.equal(JSON.stringify(buildTimetable(realFiles, INFO)), JSON.stringify(real));
  assert.equal(JSON.stringify(buildTimetable(syntheticFiles, INFO)), JSON.stringify(synthetic));
});

const LIMITS: Limits = {
  minTrips: 1,
  minStations: 1,
  today: "20261129",
  minDays: 3,
  canaries: ["SSS", "GEL"],
  canaryDays: 7,
  maxDrop: 0.25,
};

await test("sanity checks pass with limits that suit the fixture", () => {
  assert.deepEqual(sanityCheck(real, LIMITS), []);
});

await test("sanity checks fail on too few trips or stations", () => {
  assert.deepEqual(sanityCheck(real, { ...LIMITS, minTrips: 5000, minStations: 100 }), [
    "Only 233 trips (at least 5000 expected)",
    "Only 23 stations (at least 100 expected)",
  ]);
});

await test("sanity checks fail when the calendar doesn't cover the coming days", () => {
  assert.deepEqual(sanityCheck(real, { ...LIMITS, minDays: 15, canaries: [] }), [
    "The calendar covers 20261129 to 20261201, not 20261129 to 20261213",
  ]);
  assert.deepEqual(sanityCheck(real, { ...LIMITS, today: "20261128", canaries: [] }), [
    "The calendar covers 20261129 to 20261201, not 20261128 to 20261130",
  ]);
});

await test("sanity checks fail on a missing canary station or one with no departures", () => {
  assert.deepEqual(sanityCheck(real, { ...LIMITS, canaries: ["SSS", "BGO"] }), [
    "Station BGO is missing",
  ]);
  // No service in the fixture runs after 2026-12-01.
  assert.deepEqual(sanityCheck(real, { ...LIMITS, today: "20261202", minDays: 0 }), [
    "Station SSS has no departures in the 7 days from 20261202",
    "Station GEL has no departures in the 7 days from 20261202",
  ]);
});

await test("sanity checks fail on duplicate station codes and invalid output", () => {
  const copy = structuredClone(real);
  const [first, second] = firstTwo(copy.stations);
  second.code = first.code;
  const problems = sanityCheck(copy, { ...LIMITS, canaries: [] });
  assert.equal(problems[0], `Station code ${first.code} is used by more than one station`);
  assert.match(
    problems[1] ?? "",
    /^Invalid timetable at stations\[1\]\.code: duplicate station code/,
  );

  const broken = structuredClone(real);
  broken.trips[0]?.[5].reverse();
  assert.match(
    sanityCheck(broken, { ...LIMITS, canaries: [] }).join("\n"),
    /^Invalid timetable at trips\[0\]\[5\]\[1\]\[1\]: arrives before/,
  );
});

await test("sanity checks fail on a train number used twice on one day", () => {
  const copy = structuredClone(real);
  const serviceId = real.trips[0]?.[0];
  const [first, second] = firstTwo(copy.trips.filter((trip) => trip[0] === serviceId));
  second[4] = first[4];
  assert.deepEqual(
    sanityCheck(copy, { ...LIMITS, canaries: [] }).filter((problem) =>
      problem.startsWith("Train "),
    ),
    [
      `Train ${first[4]} runs more than once on 20261130`,
      `Train ${first[4]} runs more than once on 20261201`,
    ],
  );
});

await test("sanity checks fail when trips or stations fell by more than 25%", () => {
  // The fixture has 233 trips and 23 stations: 233 is just over 75% of 310.
  assert.deepEqual(sanityCheck(real, LIMITS, { trips: 310, stations: 30 }), []);
  assert.deepEqual(sanityCheck(real, LIMITS, { trips: 311, stations: 23 }), [
    "Trips fell from 311 to 233 since the previous build (25%, more than the 25% allowed). If the fall is real, run the Timetable workflow by hand with force set",
  ]);
  assert.deepEqual(sanityCheck(real, LIMITS, { trips: 466, stations: 46 }), [
    "Trips fell from 466 to 233 since the previous build (50%, more than the 25% allowed). If the fall is real, run the Timetable workflow by hand with force set",
    "Stations fell from 46 to 23 since the previous build (50%, more than the 25% allowed). If the fall is real, run the Timetable workflow by hand with force set",
  ]);
  // More trips or stations than before is fine.
  assert.deepEqual(sanityCheck(real, LIMITS, { trips: 100, stations: 10 }), []);
});

await test("sanity checks fail when a canary station loses its trains in one direction", () => {
  const away = { ...real, trips: real.trips.filter((trip) => trip[2] === 0) };
  assert.deepEqual(sanityCheck(away, LIMITS), [
    "Station SSS has no trains towards Melbourne in the 7 days from 20261129",
    "Station GEL has no trains towards Melbourne in the 7 days from 20261129",
  ]);
  const towards = { ...real, trips: real.trips.filter((trip) => trip[2] === 1) };
  assert.deepEqual(sanityCheck(towards, LIMITS), [
    // Trains towards Melbourne end at Southern Cross, so none depart from it.
    "Station SSS has no departures in the 7 days from 20261129",
    "Station GEL has no trains away from Melbourne in the 7 days from 20261129",
  ]);
});

await test("sanity checks fail on a day without trips in the coming days", () => {
  const copy = structuredClone(real);
  for (const service of Object.values(copy.services)) {
    service.remove.push("20261130");
  }
  assert.deepEqual(sanityCheck(copy, LIMITS), ["No trips run on 20261130"]);
  // Only the first minDays days are checked.
  assert.deepEqual(sanityCheck(copy, { ...LIMITS, today: "20261201", minDays: 1 }), []);
});

await test("sanity checks fail on a blank station location or one outside Victoria and NSW", () => {
  const blank = new Map(syntheticFiles);
  const stops = blank.get("stops.txt") ?? "";
  blank.set(
    "stops.txt",
    stops.replace(
      '"vic:rail:NTH","Northgate Railway Station","-37.80000000","144.90000000"',
      '"vic:rail:NTH","Northgate Railway Station","",""',
    ),
  );
  assert.notEqual(blank.get("stops.txt"), stops);
  const built = buildTimetable(blank, INFO);
  const problems = sanityCheck(built, { ...LIMITS, today: "20270329", canaries: [] });
  assert.ok(problems.includes("Station NTH (Northgate) has a blank or invalid location"));
  assert.ok(
    problems.some((problem) => /^Invalid timetable at stations\[\d+\]\.lat:/.test(problem)),
  );

  const copy = structuredClone(real);
  const [first, second] = firstTwo(copy.stations);
  first.lat = 0;
  first.lon = 0;
  // Albury, in New South Wales, is inside the box.
  second.lat = -36.085;
  second.lon = 146.924;
  assert.deepEqual(sanityCheck(copy, LIMITS), [
    `Station ${first.code} (${first.name}) is at 0, 0, outside Victoria and southern New South Wales`,
  ]);
});

await test("sanity checks fail on a train number that doesn't fit in a link", () => {
  const copy = structuredClone(real);
  for (const trip of firstTwo(copy.trips)) {
    trip[4] = "88 07";
  }
  assert.deepEqual(
    sanityCheck(copy, LIMITS).filter((problem) => problem.startsWith("Train number")),
    ["Train number \"88 07\" isn't only letters and digits, so links to its trips wouldn't work"],
  );
});

await test("sanity checks fail on a trip with fewer than 2 stops", () => {
  const copy = structuredClone(real);
  copy.trips[0]?.[5].splice(1);
  assert.deepEqual(sanityCheck(copy, LIMITS), [
    "Invalid timetable at trips[0][5]: expected at least 2 stops",
  ]);
});

await test("the command line fails when counts fell since the previous build", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vtime-build-test-"));
  try {
    const out = join(dir, "timetable.json");
    const previous = join(dir, "feed-meta.json");
    writeFileSync(
      previous,
      JSON.stringify({
        feed: { etag: '"x"', lastModified: "" },
        generated: "2026-11-21T00:00:00.000Z",
        validFrom: "20261120",
        validTo: "20261201",
        trips: 1000,
        stations: 23,
        bytes: 1,
        gzipBytes: 1,
      }),
    );
    const args = ["--gtfs", REAL, "--out", out, "--today=20261129", "--min-days=3"];
    const limits = ["--min-trips=1", "--min-stations=1", "--canaries=SSS,GEL"];
    const errors: unknown[] = [];
    const error = console.error;
    console.error = (message: unknown) => {
      errors.push(message);
    };
    let code: number;
    try {
      code = await main([...args, ...limits, "--previous", previous]);
    } finally {
      console.error = error;
    }
    assert.equal(code, 1);
    assert.equal(existsSync(out), false);
    assert.match(errors.join("\n"), /Trips fell from 1000 to 233 since the previous build/);

    // Without the previous build, as in a forced run, the same feed is written.
    console.error = () => undefined;
    try {
      code = await main([...args, ...limits]);
    } finally {
      console.error = error;
    }
    assert.equal(code, 0);
    assert.equal(existsSync(out), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the command line writes nothing when a sanity check fails", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vtime-build-test-"));
  try {
    const out = join(dir, "timetable.json");
    const errors: unknown[] = [];
    const error = console.error;
    console.error = (message: unknown) => {
      errors.push(message);
    };
    let code: number;
    try {
      code = await main(["--gtfs", REAL, "--out", out, "--today=20261129", "--min-days=3"]);
    } finally {
      console.error = error;
    }
    assert.equal(code, 1);
    assert.equal(existsSync(out), false);
    assert.match(errors.join("\n"), /Only 233 trips[^]*Station BAT-V is missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
