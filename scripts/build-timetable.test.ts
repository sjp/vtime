import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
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
    ["9008", "9005", "9001", "9007", "9006", "9004", "9002", "9003", "9009"],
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
  const [first, second] = copy.stations;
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
  const [first, second] = copy.trips.filter((trip) => trip[0] === real.trips[0][0]);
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
