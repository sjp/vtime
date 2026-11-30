// A small summary of a built timetable, published as feed-meta.json next to
// timetable.json. The data workflow reads the previous build's ETag and build fingerprint
// from it to skip an unchanged feed built by unchanged code, and compares counts between
// builds.
//
//   node scripts/feed-meta.ts <feed-meta.json> [previous feed-meta.json]
//
// prints the summary as Markdown, for release notes and job summaries.

import { readFileSync } from "node:fs";
import type { Feed, Timetable } from "../src/core/timetable.ts";
import type { BuildFingerprint } from "./build-fingerprint.ts";

export interface FeedMeta {
  feed: Feed;
  /** When the build ran, as a UTC ISO timestamp. */
  generated: string;
  /** First and last dates the feed covers, YYYYMMDD. */
  validFrom: string;
  validTo: string;
  trips: number;
  stations: number;
  /** Size of timetable.json, raw and gzipped, in bytes. */
  bytes: number;
  gzipBytes: number;
  /** The code and format that built it. Builds before fingerprints were recorded lack it. */
  build?: BuildFingerprint;
}

export function feedMeta(
  timetable: Timetable,
  bytes: number,
  gzipBytes: number,
  build: BuildFingerprint,
): FeedMeta {
  return {
    feed: timetable.feed,
    generated: timetable.generated,
    validFrom: timetable.validFrom,
    validTo: timetable.validTo,
    trips: timetable.trips.length,
    stations: timetable.stations.length,
    bytes,
    gzipBytes,
    build,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBuild(value: unknown): BuildFingerprint | undefined {
  if (
    isRecord(value) &&
    typeof value.formatVersion === "number" &&
    typeof value.inputs === "string"
  ) {
    return { formatVersion: value.formatVersion, inputs: value.inputs };
  }
  return undefined;
}

/** Reads a feed-meta.json, throwing if it isn't one. */
export function readFeedMeta(path: string): FeedMeta {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  const feed = isRecord(value) ? value.feed : undefined;
  const build = isRecord(value) ? readBuild(value.build) : undefined;
  if (
    !isRecord(value) ||
    !isRecord(feed) ||
    typeof feed.etag !== "string" ||
    typeof feed.lastModified !== "string" ||
    typeof value.generated !== "string" ||
    typeof value.validFrom !== "string" ||
    typeof value.validTo !== "string" ||
    typeof value.trips !== "number" ||
    typeof value.stations !== "number" ||
    typeof value.bytes !== "number" ||
    typeof value.gzipBytes !== "number" ||
    (value.build !== undefined && build === undefined)
  ) {
    throw new Error(`${path} is not a feed-meta.json`);
  }
  return {
    feed: { etag: feed.etag, lastModified: feed.lastModified },
    generated: value.generated,
    validFrom: value.validFrom,
    validTo: value.validTo,
    trips: value.trips,
    stations: value.stations,
    bytes: value.bytes,
    gzipBytes: value.gzipBytes,
    ...(build === undefined ? {} : { build }),
  };
}

function isoDate(date: string): string {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}

function kilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** " (+3 since the previous build)", or nothing without a previous count. */
function change(now: number, before: number | undefined): string {
  if (before === undefined) {
    return "";
  }
  const diff = now - before;
  const signed = diff > 0 ? `+${String(diff)}` : String(diff);
  return ` (${diff === 0 ? "unchanged" : signed} since the previous build)`;
}

/** The summary as a Markdown list, comparing counts with `previous` if given. */
export function describeFeedMeta(meta: FeedMeta, previous?: FeedMeta): string {
  const lines = [
    `- Trips: ${String(meta.trips)}${change(meta.trips, previous?.trips)}`,
    `- Stations: ${String(meta.stations)}${change(meta.stations, previous?.stations)}`,
    `- Valid: ${isoDate(meta.validFrom)} to ${isoDate(meta.validTo)}`,
    `- Size: ${kilobytes(meta.bytes)}, ${kilobytes(meta.gzipBytes)} gzipped`,
    `- Feed Last-Modified: ${meta.feed.lastModified === "" ? "unknown" : meta.feed.lastModified}`,
    `- Generated: ${meta.generated}`,
  ];
  if (meta.build !== undefined) {
    lines.push(
      `- Built by: format version ${String(meta.build.formatVersion)}, build code ${meta.build.inputs.slice(0, 12)}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

if (import.meta.main) {
  try {
    const path = process.argv.at(2);
    const previousPath = process.argv.at(3);
    if (path === undefined) {
      throw new Error("Usage: node scripts/feed-meta.ts <feed-meta.json> [previous]");
    }
    const previous = previousPath === undefined ? undefined : readFeedMeta(previousPath);
    process.stdout.write(describeFeedMeta(readFeedMeta(path), previous));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
