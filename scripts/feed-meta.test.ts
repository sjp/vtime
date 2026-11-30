import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildFingerprint } from "./build-fingerprint.ts";
import { main } from "./build-timetable.ts";
import { fixtureArgs } from "./build-fixtures.ts";
import { describeFeedMeta, readFeedMeta, type FeedMeta } from "./feed-meta.ts";

const META: FeedMeta = {
  feed: { etag: '"abc"', lastModified: "Sat, 28 Nov 2026 00:02:14 GMT" },
  generated: "2026-11-28T00:02:14.000Z",
  validFrom: "20261127",
  validTo: "20270327",
  trips: 10689,
  stations: 112,
  bytes: 2_665_267,
  gzipBytes: 174_080,
  build: { formatVersion: 1, inputs: "0123456789abcdef".repeat(4) },
};

await test("the build writes feed-meta.json alongside the timetable when asked", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vtime-meta-"));
  try {
    const out = join(dir, "timetable.json");
    const meta = join(dir, "feed-meta.json");
    const error = console.error;
    console.error = () => {};
    let code: number;
    try {
      code = await main([...fixtureArgs("gtfs-2026-11-27", out), "--meta", meta, "--etag", '"e1"']);
    } finally {
      console.error = error;
    }
    assert.equal(code, 0);
    const written = readFeedMeta(meta);
    assert.deepEqual(written, {
      feed: { etag: '"e1"', lastModified: "Sat, 28 Nov 2026 00:02:14 GMT" },
      generated: "2026-11-28T00:02:14.000Z",
      validFrom: "20261129",
      validTo: "20261201",
      trips: 233,
      stations: written.stations,
      bytes: readFileSync(out).length,
      gzipBytes: written.gzipBytes,
      build: buildFingerprint(),
    });
    assert.ok(written.stations > 0 && written.gzipBytes > 0);
    assert.ok(written.gzipBytes < written.bytes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("reading feed-meta.json rejects anything else", () => {
  const dir = mkdtempSync(join(tmpdir(), "vtime-meta-"));
  try {
    const path = join(dir, "feed-meta.json");
    writeFileSync(path, JSON.stringify(META));
    assert.deepEqual(readFeedMeta(path), META);
    const { build: _, ...unfingerprinted } = META;
    writeFileSync(path, JSON.stringify(unfingerprinted));
    assert.deepEqual(readFeedMeta(path), unfingerprinted);
    writeFileSync(path, JSON.stringify({ ...META, build: { formatVersion: "1" } }));
    assert.throws(() => readFeedMeta(path), /is not a feed-meta\.json/);
    writeFileSync(path, JSON.stringify({ ...META, trips: "many" }));
    assert.throws(() => readFeedMeta(path), /is not a feed-meta\.json/);
    writeFileSync(path, "[]");
    assert.throws(() => readFeedMeta(path), /is not a feed-meta\.json/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the summary lists counts, validity and size, with changes since the previous build", () => {
  assert.equal(
    describeFeedMeta(META),
    [
      "- Trips: 10689",
      "- Stations: 112",
      "- Valid: 2026-11-27 to 2027-03-27",
      "- Size: 2602.8 KB, 170.0 KB gzipped",
      "- Feed Last-Modified: Sat, 28 Nov 2026 00:02:14 GMT",
      "- Generated: 2026-11-28T00:02:14.000Z",
      "- Built by: format version 1, build code 0123456789ab",
      "",
    ].join("\n"),
  );
  const summary = describeFeedMeta(META, { ...META, trips: 10701 });
  assert.match(summary, /^- Trips: 10689 \(-12 since the previous build\)$/m);
  assert.match(summary, /^- Stations: 112 \(unchanged since the previous build\)$/m);
  assert.match(describeFeedMeta({ ...META, trips: 10700 }, META), /Trips: 10700 \(\+11 since/);
  assert.match(
    describeFeedMeta({ ...META, feed: { etag: "", lastModified: "" } }),
    /Feed Last-Modified: unknown/,
  );
  const { build: _, ...unfingerprinted } = META;
  assert.doesNotMatch(describeFeedMeta(unfingerprinted), /Built by/);
});
