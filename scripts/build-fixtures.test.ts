import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fixtureArgs } from "./build-fixtures.ts";
import { main } from "./build-timetable.ts";

const FIXTURES = fileURLToPath(new URL("fixtures", import.meta.url));

await test("the committed fixture timetables match a fresh build", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vtime-build-test-"));
  const error = console.error;
  console.error = () => undefined;
  try {
    for (const name of ["gtfs-2026-11-27", "gtfs-synthetic"]) {
      const out = join(dir, `${name}.json`);
      assert.equal(await main(fixtureArgs(name, out)), 0);
      assert.equal(
        readFileSync(out, "utf8"),
        readFileSync(join(FIXTURES, name, "timetable.json"), "utf8"),
        `${name}/timetable.json is out of date; run npm run timetable:fixture`,
      );
    }
  } finally {
    console.error = error;
    rmSync(dir, { recursive: true, force: true });
  }
});
