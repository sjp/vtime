// Builds timetable.json from the V/Line GTFS Schedule feed.
//
//   node scripts/build-timetable.ts --out public/timetable.json      # download the live feed
//   node scripts/build-timetable.ts --gtfs <dir|zip> --out <file>    # build from a local feed
//
// Options:
//   --meta <file>            also write a feed-meta.json summary of the build (see feed-meta.ts)
//   --previous <file>        the last published build's feed-meta.json: print "unchanged"
//                            and exit 0 if the live feed's ETag matches its ETag and this
//                            build code matches its build fingerprint, and fail if trips or
//                            stations fell by more than 25% since that build
//   --min-trips <n>          fewest trips accepted (default 5000)
//   --min-stations <n>       fewest stations accepted (default 100)
//   --today <YYYYMMDD>       the build date (default: today in Melbourne)
//   --min-days <n>           days from --today the calendar must cover (default 15)
//   --canaries <codes>       comma-separated station codes that must have departures, and
//                            trains in both directions, in the 7 days from --today
//                            (default SSS,GEL,BAT-V,BGO,TRN,ABY,SNH)
//   --generated <iso>        build time to record (default: now), for reproducible builds
//   --etag, --last-modified  feed headers to record for a local feed (default: empty)
//
// If any sanity check fails it exits non-zero and writes nothing.

import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { melbourneParts } from "../src/core/time.ts";
import type { Feed } from "../src/core/timetable.ts";
import { buildFingerprint, skippableEtag, type BuildFingerprint } from "./build-fingerprint.ts";
import { downloadFeed, findFeedUrl, headFeed, readFeedZip, readLocalFeed } from "./feed-source.ts";
import { buildTimetable, type FeedFiles } from "./gtfs-timetable.ts";
import { feedMeta, readFeedMeta, type FeedMeta } from "./feed-meta.ts";
import { DEFAULT_LIMITS, sanityCheck, type Limits } from "./sanity-checks.ts";

const log = (message: string) => {
  console.error(message);
};

function wholeNumber(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error(`--${name} must be a whole number`);
  }
  return Number(value);
}

function parseOptions(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      out: { type: "string" },
      meta: { type: "string" },
      gtfs: { type: "string" },
      previous: { type: "string" },
      "min-trips": { type: "string" },
      "min-stations": { type: "string" },
      today: { type: "string" },
      "min-days": { type: "string" },
      canaries: { type: "string" },
      generated: { type: "string" },
      etag: { type: "string" },
      "last-modified": { type: "string" },
    },
  });
  if (values.out === undefined) {
    throw new Error("--out <file> is required");
  }
  const today = values.today ?? melbourneParts(Date.now()).date;
  if (!/^\d{8}$/.test(today)) {
    throw new Error("--today must be a YYYYMMDD date");
  }
  const generatedTime = values.generated === undefined ? Date.now() : Date.parse(values.generated);
  if (Number.isNaN(generatedTime)) {
    throw new TypeError("--generated must be an ISO timestamp");
  }
  const generated = new Date(generatedTime).toISOString();
  const limits: Limits = {
    minTrips: wholeNumber(values["min-trips"], "min-trips", DEFAULT_LIMITS.minTrips),
    minStations: wholeNumber(values["min-stations"], "min-stations", DEFAULT_LIMITS.minStations),
    today,
    minDays: wholeNumber(values["min-days"], "min-days", DEFAULT_LIMITS.minDays),
    canaries:
      values.canaries === undefined
        ? [...DEFAULT_LIMITS.canaries]
        : values.canaries.split(",").filter((code) => code !== ""),
    canaryDays: DEFAULT_LIMITS.canaryDays,
    maxDrop: DEFAULT_LIMITS.maxDrop,
  };
  return {
    out: values.out,
    meta: values.meta,
    gtfs: values.gtfs,
    previous: values.previous,
    generated,
    feed: { etag: values.etag ?? "", lastModified: values["last-modified"] ?? "" },
    limits,
  };
}

/** Downloads the live feed, or returns undefined if its ETag is `ifNoneMatch`. */
async function fetchLiveFeed(
  ifNoneMatch: string | undefined,
): Promise<{ files: FeedFiles; feed: Feed } | undefined> {
  const url = await findFeedUrl();
  const head = await headFeed(url);
  log(`ETag: ${head.etag}, Last-Modified: ${head.lastModified}`);
  if (ifNoneMatch !== undefined && head.etag !== "" && head.etag === ifNoneMatch) {
    return undefined;
  }
  const dir = mkdtempSync(join(tmpdir(), "vtime-gtfs-"));
  try {
    const zip = join(dir, "gtfs.zip");
    log("Downloading the feed…");
    const got = await downloadFeed(url, zip);
    const feed = {
      etag: got.etag === "" ? head.etag : got.etag,
      lastModified: got.lastModified === "" ? head.lastModified : got.lastModified,
    };
    return { files: readFeedZip(readFileSync(zip)), feed };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function kilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** The ETag that lets the build be skipped, if the previous build allows one. */
function previousEtag(previous: FeedMeta | undefined, build: BuildFingerprint): string | undefined {
  if (previous === undefined) {
    return undefined;
  }
  const etag = skippableEtag(previous, build);
  if (etag === undefined) {
    log(
      previous.feed.etag === ""
        ? "The previous build recorded no ETag, so the feed is built again."
        : "The build code or timetable format has changed since the previous build, so the feed is built again.",
    );
  }
  return etag;
}

/** Runs the build with command-line arguments and returns the exit code. */
export async function main(argv: string[]): Promise<number> {
  const options = parseOptions(argv);
  const build = buildFingerprint();
  const previous = options.previous === undefined ? undefined : readFeedMeta(options.previous);
  let files: FeedFiles;
  let feed: Feed;
  if (options.gtfs === undefined) {
    const live = await fetchLiveFeed(previousEtag(previous, build));
    if (live === undefined) {
      process.stdout.write("unchanged\n");
      return 0;
    }
    ({ files, feed } = live);
  } else {
    files = await readLocalFeed(options.gtfs);
    feed = options.feed;
  }

  const timetable = buildTimetable(files, { generated: options.generated, feed });
  const problems = sanityCheck(timetable, options.limits, previous);
  if (problems.length > 0) {
    log(`Sanity checks failed; ${options.out} was not written:`);
    for (const problem of problems) {
      log(`  - ${problem}`);
    }
    return 1;
  }

  const json = JSON.stringify(timetable);
  const raw = Buffer.byteLength(json);
  const gzipped = gzipSync(json, { level: 9 }).length;
  writeFileSync(options.out, json);
  if (options.meta !== undefined) {
    writeFileSync(
      options.meta,
      `${JSON.stringify(feedMeta(timetable, raw, gzipped, build), null, 2)}\n`,
    );
  }
  const summary = [
    `Wrote ${options.out}`,
    `${String(timetable.trips.length)} trips, ${String(timetable.stations.length)} stations`,
    `valid ${timetable.validFrom} to ${timetable.validTo}`,
    `${kilobytes(raw)} raw, ${kilobytes(gzipped)} gzipped`,
  ];
  log(summary.join("; "));
  const stepSummary = process.env.GITHUB_STEP_SUMMARY;
  if (stepSummary !== undefined && stepSummary !== "") {
    appendFileSync(stepSummary, `${summary.map((line) => `- ${line}`).join("\n")}\n`);
  }
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
