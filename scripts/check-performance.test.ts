import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUDGETS, main, measure } from "./check-performance.ts";

const FIXTURE = fileURLToPath(new URL("fixtures/gtfs-2026-11-27/timetable.json", import.meta.url));
const fixture = readFileSync(FIXTURE, "utf8");

/** Runs the command line, returning its exit code and what it logged. */
function run(argv: string[]): { code: number; log: string } {
  const lines: string[] = [];
  const error = console.error;
  console.error = (message: string) => {
    lines.push(message);
  };
  try {
    return { code: main(argv), log: lines.join("\n") };
  } finally {
    console.error = error;
  }
}

await test("a small timetable is well within every budget", () => {
  const { report, problems } = measure(fixture);
  assert.deepEqual(problems, []);
  assert.equal(report.length, 5);
  assert.match(report[0] ?? "", /^Gzipped size: 12\.\d KB \(limit 150\.0 KB\)$/);
});

await test("each budget it goes over is a problem", () => {
  const { problems } = measure(fixture, {
    gzipKB: 1,
    parseMs: 0,
    indexMs: 0,
    searchesMs: 0,
    slowestSearchMs: 0,
  });
  assert.equal(problems.length, 5);
  assert.match(problems[0] ?? "", /^Gzipped size is 12\.\d KB, over the limit of 1\.0 KB$/);
  assert.match(problems.join("\n"), /Parse and validate is .* ms, over the limit of 0\.0 ms/);
});

await test("the size budget is 150 KB gzipped", () => {
  assert.equal(BUDGETS.gzipKB, 150);
});

await test("the command line logs each measurement and passes", () => {
  const { code, log } = run([FIXTURE]);
  assert.equal(code, 0);
  assert.match(log, /timetable\.json: All sample searches: /);
});

await test("the command line fails on a file it can't read", () => {
  const dir = mkdtempSync(join(tmpdir(), "vtime-performance-test-"));
  try {
    const { code, log } = run([join(dir, "missing.json")]);
    assert.equal(code, 1);
    assert.match(log, /^Can't read /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the command line needs exactly one file", () => {
  assert.throws(() => main([]), /Usage/);
  assert.throws(() => main(["a.json", "b.json"]), /Usage/);
});
