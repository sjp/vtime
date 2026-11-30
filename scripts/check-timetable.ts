// Checks a timetable.json before it is deployed: it must match the format the app reads,
// and its calendar must cover today in Melbourne, so the site never goes live with data
// that can't answer a search for today.
//
//   node scripts/check-timetable.ts dist/timetable.json
//   node scripts/check-timetable.ts <file> --today <YYYYMMDD>   # check another date

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { isDateCovered } from "../src/core/calendar.ts";
import { melbourneParts } from "../src/core/time.ts";
import { FORMAT_VERSION, parseTimetable } from "../src/core/timetable.ts";

/** Returns a description of every problem with the timetable, or an empty list if none. */
export function checkTimetable(json: unknown, today: string): string[] {
  const version =
    typeof json === "object" && json !== null && "version" in json ? json.version : undefined;
  if (typeof version === "number" && version !== FORMAT_VERSION) {
    return [
      `It is in timetable format version ${String(version)}, but this code reads version ${String(FORMAT_VERSION)}. ` +
        "The published timetable is rebuilt in the new format by the Timetable workflow, which runs on every push to main that changes the build code and then deploys the site. " +
        "Wait for that run to finish, or run the Timetable workflow by hand if it didn't start.",
    ];
  }
  let timetable;
  try {
    timetable = parseTimetable(json);
  } catch (error) {
    return [`Not a valid timetable: ${error instanceof Error ? error.message : String(error)}`];
  }
  if (!isDateCovered(timetable, today)) {
    return [
      `The calendar covers ${timetable.validFrom} to ${timetable.validTo}, which doesn't include today (${today})`,
    ];
  }
  return [];
}

/** Runs the check with command-line arguments and returns the exit code. */
export function main(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: true,
    options: { today: { type: "string" } },
  });
  const path = positionals.at(0);
  if (path === undefined || positionals.length > 1) {
    throw new Error("Usage: node scripts/check-timetable.ts <timetable.json> [--today YYYYMMDD]");
  }
  const today = values.today ?? melbourneParts(Date.now()).date;
  if (!/^\d{8}$/.test(today)) {
    throw new Error("--today must be a YYYYMMDD date");
  }
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    console.error(`Can't read ${path}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const problems = checkTimetable(json, today);
  // In GitHub Actions, the problems are shown as error annotations on the run.
  const prefix = process.env.GITHUB_ACTIONS === "true" ? "::error::" : "";
  for (const problem of problems) {
    console.error(`${prefix}${path}: ${problem}`);
  }
  if (problems.length === 0) {
    console.error(`${path} is a valid timetable covering ${today}`);
  }
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
