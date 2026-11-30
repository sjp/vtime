// Checks that a full-size timetable.json stays small and fast: its gzipped size, and how
// long the app's own code takes to parse and validate it, index it and run a set of
// sample searches. Every test uses small fixtures, so this is what catches a format or
// code change that makes the real timetable much bigger or slower. The time limits are
// several times what a CI runner takes, so only a real regression fails them.
//
//   node scripts/check-performance.ts dist/timetable.json

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { searchBoard } from "../src/core/board.ts";
import { searchJourneys } from "../src/core/search.ts";
import { buildIndex, type StationIndex } from "../src/core/stationIndex.ts";
import { serviceInstant } from "../src/core/time.ts";
import { parseTimetable, type Timetable } from "../src/core/timetable.ts";

export interface Budgets {
  /** timetable.json gzipped at level 9, as the build reports it, in KB of 1024 bytes. */
  gzipKB: number;
  /** JSON.parse and parseTimetable's validation, together. */
  parseMs: number;
  /** buildIndex. */
  indexMs: number;
  /** Every sample search together. */
  searchesMs: number;
  /** The slowest single sample search, in the run where it was fastest. */
  slowestSearchMs: number;
}

export const BUDGETS: Budgets = {
  gzipKB: 150,
  parseMs: 100,
  indexMs: 50,
  searchesMs: 1500,
  slowestSearchMs: 50,
};

/** Each timing is the best of this many runs, so neither a cold start nor one stall on a busy runner fails it. */
const RUNS = 3;

function bestOf<T>(run: () => T): { ms: number; results: T[] } {
  let best = Number.POSITIVE_INFINITY;
  const results: T[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    results.push(run());
    best = Math.min(best, performance.now() - start);
  }
  return { ms: best, results };
}

/**
 * The searches someone at the busiest station makes: a journey search and a departure
 * board to every other station, at 17:00 and at 23:30 (whose results run past midnight)
 * on the calendar's first day, and a board without a destination from every station.
 * Returns the slowest single search, in milliseconds.
 */
function sampleSearches(timetable: Timetable, { stationTrips }: StationIndex): number {
  let busiest = 0;
  for (const [station, trips] of stationTrips.entries()) {
    if (trips.length > (stationTrips.at(busiest)?.length ?? 0)) {
      busiest = station;
    }
  }
  const day = timetable.validFrom;
  const starts = [serviceInstant(day, 17 * 60), serviceInstant(day, 23 * 60 + 30)];
  const options = { after: 8, before: 4 };
  let slowest = 0;
  const time = (search: () => unknown) => {
    const start = performance.now();
    search();
    slowest = Math.max(slowest, performance.now() - start);
  };
  for (const start of starts) {
    for (let to = 0; to < timetable.stations.length; to++) {
      time(() => searchJourneys(timetable, stationTrips, busiest, to, start, options));
      time(() => searchBoard(timetable, stationTrips, busiest, to, start, options));
      time(() => searchBoard(timetable, stationTrips, to, undefined, start, options));
    }
  }
  return slowest;
}

/** Each measurement as a line to log, and a description of each budget it goes over. */
export function measure(
  text: string,
  budgets: Budgets = BUDGETS,
): {
  report: string[];
  problems: string[];
} {
  const gzipKB = gzipSync(text, { level: 9 }).length / 1024;
  const timetable = parseTimetable(JSON.parse(text));
  const parse = bestOf(() => parseTimetable(JSON.parse(text)));
  const index = buildIndex(timetable);
  const indexing = bestOf(() => buildIndex(timetable));
  const searches = bestOf(() => sampleSearches(timetable, index));

  const checks: [name: string, value: number, limit: number, unit: string][] = [
    ["Gzipped size", gzipKB, budgets.gzipKB, "KB"],
    ["Parse and validate", parse.ms, budgets.parseMs, "ms"],
    ["Build the index", indexing.ms, budgets.indexMs, "ms"],
    ["All sample searches", searches.ms, budgets.searchesMs, "ms"],
    ["Slowest sample search", Math.min(...searches.results), budgets.slowestSearchMs, "ms"],
  ];
  const format = (value: number, unit: string) => `${value.toFixed(1)} ${unit}`;
  return {
    report: checks.map(
      ([name, value, limit, unit]) =>
        `${name}: ${format(value, unit)} (limit ${format(limit, unit)})`,
    ),
    problems: checks
      .filter(([, value, limit]) => value > limit)
      .map(
        ([name, value, limit, unit]) =>
          `${name} is ${format(value, unit)}, over the limit of ${format(limit, unit)}`,
      ),
  };
}

/** Runs the check with command-line arguments and returns the exit code. */
export function main(argv: string[]): number {
  const { positionals } = parseArgs({ args: argv, strict: true, allowPositionals: true });
  const path = positionals.at(0);
  if (path === undefined || positionals.length > 1) {
    throw new Error("Usage: node scripts/check-performance.ts <timetable.json>");
  }
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    console.error(`Can't read ${path}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const { report, problems } = measure(text);
  for (const line of report) {
    console.error(`${path}: ${line}`);
  }
  // In GitHub Actions, the problems are shown as error annotations on the run.
  const prefix = process.env.GITHUB_ACTIONS === "true" ? "::error::" : "";
  for (const problem of problems) {
    console.error(`${prefix}${path}: ${problem}`);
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
