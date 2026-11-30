// Identifies the code that built a timetable, so the Timetable workflow can rebuild an
// unchanged feed when the build code or the timetable format has changed since the last
// published build. The fingerprint is recorded in feed-meta.json.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { FORMAT_VERSION } from "../src/core/timetable.ts";

/**
 * Every file whose code can change what the build writes: the build script and everything
 * it imports, relative to the repository root. The Timetable workflow runs on pushes to
 * main that change any of them, and a test checks this list against the imports.
 */
export const BUILD_INPUTS = [
  "scripts/build-fingerprint.ts",
  "scripts/build-timetable.ts",
  "scripts/csv.ts",
  "scripts/feed-meta.ts",
  "scripts/feed-source.ts",
  "scripts/gtfs-timetable.ts",
  "scripts/sanity-checks.ts",
  "src/core/time.ts",
  "src/core/timetable.ts",
] as const;

export interface BuildFingerprint {
  /** The timetable format version the build writes. */
  formatVersion: number;
  /** SHA-256 of the build inputs' paths and contents, in hex. */
  inputs: string;
}

const ROOT = new URL("../", import.meta.url);

/** Hashes `files` (path → contents) in path order, so the result doesn't depend on order. */
export function hashInputs(files: ReadonlyMap<string, string | Uint8Array>): string {
  const hash = createHash("sha256");
  for (const path of [...files.keys()].toSorted()) {
    const content = files.get(path) ?? "";
    const bytes = typeof content === "string" ? Buffer.from(content) : content;
    // The lengths keep the boundaries between paths and contents unambiguous.
    hash.update(`${path}\0${String(bytes.length)}\0`);
    hash.update(bytes);
  }
  return hash.digest("hex");
}

/** The fingerprint of the build code in this checkout. */
export function buildFingerprint(): BuildFingerprint {
  const files = new Map(BUILD_INPUTS.map((path) => [path, readFileSync(new URL(path, ROOT))]));
  return { formatVersion: FORMAT_VERSION, inputs: hashInputs(files) };
}

/** Whether two fingerprints describe the same build code and format. */
export function sameBuild(a: BuildFingerprint | undefined, b: BuildFingerprint): boolean {
  return a !== undefined && a.formatVersion === b.formatVersion && a.inputs === b.inputs;
}

/**
 * The ETag a new build may skip: the previous build's, if that build used the same code
 * and format and recorded an ETag, so that only a changed feed needs building. Otherwise
 * undefined, and the feed is built whatever its ETag.
 */
export function skippableEtag(
  previous: { feed: { etag: string }; build?: BuildFingerprint } | undefined,
  current: BuildFingerprint,
): string | undefined {
  if (previous === undefined || previous.feed.etag === "" || !sameBuild(previous.build, current)) {
    return undefined;
  }
  return previous.feed.etag;
}
