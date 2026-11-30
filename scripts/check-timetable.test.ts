import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkTimetable, main } from "./check-timetable.ts";

const FIXTURE = fileURLToPath(new URL("fixtures/gtfs-2026-11-27/timetable.json", import.meta.url));
const fixture: unknown = JSON.parse(readFileSync(FIXTURE, "utf8"));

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

await test("a timetable passes on every date its calendar covers", () => {
  for (const today of ["20261129", "20261130", "20261201"]) {
    assert.deepEqual(checkTimetable(fixture, today), [], today);
  }
});

await test("a timetable fails when its calendar doesn't cover today", () => {
  assert.deepEqual(checkTimetable(fixture, "20261128"), [
    "The calendar covers 20261129 to 20261201, which doesn't include today (20261128)",
  ]);
  assert.equal(checkTimetable(fixture, "20261202").length, 1);
});

await test("a timetable in another format version fails and says how to republish it", () => {
  const problems = checkTimetable({ ...(fixture as object), version: 99 }, "20261130");
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /^It is in timetable format version 99, but this code reads /);
  assert.match(problems[0] ?? "", /run the Timetable workflow by hand/);
});

await test("anything that isn't a valid timetable fails", () => {
  assert.match(checkTimetable({ version: "1" }, "20261130")[0] ?? "", /^Not a valid timetable: /);
  assert.match(checkTimetable({}, "20261130")[0] ?? "", /^Not a valid timetable: /);
  assert.match(checkTimetable(null, "20261130")[0] ?? "", /^Not a valid timetable: /);
});

await test("the command line exits non-zero on a bad or missing file", () => {
  assert.deepEqual(run([FIXTURE, "--today", "20261130"]), {
    code: 0,
    log: `${FIXTURE} is a valid timetable covering 20261130`,
  });
  const failed = run([FIXTURE, "--today", "20270101"]);
  assert.equal(failed.code, 1);
  assert.match(failed.log, /doesn't include today \(20270101\)/);

  const dir = mkdtempSync(join(tmpdir(), "vtime-check-"));
  try {
    const broken = join(dir, "timetable.json");
    writeFileSync(broken, "{ not json");
    assert.equal(run([broken]).code, 1);
    assert.match(run([join(dir, "missing.json")]).log, /^Can't read /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.throws(() => main([]), /Usage/);
  assert.throws(() => main([FIXTURE, "--today", "2026-11-30"]), /YYYYMMDD/);
});
