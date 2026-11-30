// Rebuilds the committed timetable.json of each GTFS test fixture:
//
//   node scripts/build-fixtures.ts
//
// With --dev it builds nothing, and instead copies the 2026-11-27 fixture's timetable to
// public/timetable.json for the dev server, for working without the live feed:
//
//   node scripts/build-fixtures.ts --dev
//
// The fixtures are far smaller than the live feed and cover only a few days, so the
// sanity limits are relaxed to suit each one. The build time and feed headers are fixed,
// so rebuilding an unchanged fixture gives byte-identical output.

import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "./build-timetable.ts";

const fixture = (name: string, file: string) =>
  fileURLToPath(new URL(`fixtures/${name}/${file}`, import.meta.url));

/** Build arguments for each fixture folder. */
const FIXTURES: Record<string, string[]> = {
  // Services T3 and T0_2 run from Sunday 2026-11-29 to Tuesday 2026-12-01.
  "gtfs-2026-11-27": [
    "--today=20261129",
    "--min-days=3",
    "--min-trips=1",
    "--min-stations=1",
    "--canaries=SSS,GEL,LRA,WBL",
    "--generated=2026-11-28T00:02:14Z",
    "--last-modified=Sat, 28 Nov 2026 00:02:14 GMT",
  ],
  // Every service runs within 2027-03-29 to 2027-04-11.
  "gtfs-synthetic": [
    "--today=20270329",
    "--min-days=14",
    "--min-trips=1",
    "--min-stations=1",
    "--canaries=NTH,MID,EST",
    "--generated=2027-03-28T00:00:00Z",
  ],
  // Saturday 2026-10-03 and Sunday 2026-10-04, the night daylight saving starts.
  "gtfs-synthetic-dst-start": [
    "--today=20261003",
    "--min-days=2",
    "--min-trips=1",
    "--min-stations=1",
    "--canaries=NTH,STH",
    "--generated=2026-10-02T00:00:00Z",
  ],
};

/** The arguments that build fixture `name`'s timetable from its feed into `out`. */
export function fixtureArgs(name: string, out = fixture(name, "timetable.json")): string[] {
  return ["--gtfs", fixture(name, ""), "--out", out, ...(FIXTURES[name] ?? [])];
}

/** The fixture whose timetable the dev server can use. */
const DEV_FIXTURE = "gtfs-2026-11-27";

/** Copies the dev fixture's timetable to `out`. */
export function copyDevTimetable(
  out = fileURLToPath(new URL("../public/timetable.json", import.meta.url)),
): void {
  copyFileSync(fixture(DEV_FIXTURE, "timetable.json"), out);
  console.warn(`Copied the ${DEV_FIXTURE} fixture timetable to ${out}`);
}

if (import.meta.main && process.argv.includes("--dev")) {
  copyDevTimetable();
} else if (import.meta.main) {
  for (const name of Object.keys(FIXTURES)) {
    const code = await main(fixtureArgs(name));
    if (code !== 0) {
      process.exitCode = code;
    }
  }
}
