import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "./tuple-access.ts";

const SCRIPT = fileURLToPath(new URL("tuple-access.ts", import.meta.url));
const FIXTURES = fileURLToPath(new URL("fixtures/tuple-access", import.meta.url));

await test("reports every positional read of a trip or stop", () => {
  assert.deepEqual(check(`${FIXTURES}/reads.ts`), [
    "scripts/fixtures/tuple-access/reads.ts:7: reads trip[1] by position",
    "scripts/fixtures/tuple-access/reads.ts:7: reads firstStop[2] by position",
    "scripts/fixtures/tuple-access/reads.ts:11: reads stops[0]?.[0] by position",
    "scripts/fixtures/tuple-access/reads.ts:15: reads trips[t]?.[5] by position",
    "scripts/fixtures/tuple-access/reads.ts:23: destructures trip by position",
    "scripts/fixtures/tuple-access/reads.ts:25: destructures each of timetable.trips",
    "scripts/fixtures/tuple-access/reads.ts:28: destructures each of tripStops(trip)",
  ]);
});

await test("allows list indexes, regular expression matches and other destructuring", () => {
  assert.deepEqual(check(`${FIXTURES}/allowed.ts`), []);
});

await test("fails the command when it finds a positional read, and passes the codebase", () => {
  const failing = spawnSync(process.execPath, [SCRIPT, FIXTURES], { encoding: "utf8" });
  assert.equal(failing.status, 1);
  assert.match(failing.stderr, /Trip or stop tuples read by position \(7\)/);
  const passing = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
  assert.equal(passing.stderr, "");
  assert.equal(passing.status, 0);
});
