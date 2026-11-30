import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FORMAT_VERSION } from "../src/core/timetable.ts";
import {
  BUILD_INPUTS,
  buildFingerprint,
  hashInputs,
  sameBuild,
  skippableEtag,
  type BuildFingerprint,
} from "./build-fingerprint.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BUILD: BuildFingerprint = { formatVersion: 1, inputs: "a".repeat(64) };

await test("the input hash depends on every path and its contents, not their order", () => {
  const base = hashInputs(
    new Map([
      ["a.ts", "one"],
      ["b.ts", "two"],
    ]),
  );
  assert.match(base, /^[0-9a-f]{64}$/);
  assert.equal(
    hashInputs(
      new Map([
        ["b.ts", "two"],
        ["a.ts", "one"],
      ]),
    ),
    base,
  );
  assert.equal(
    hashInputs(
      new Map<string, string | Uint8Array>([
        ["a.ts", Buffer.from("one")],
        ["b.ts", "two"],
      ]),
    ),
    base,
  );
  for (const changed of [
    new Map([
      ["a.ts", "one"],
      ["b.ts", "two!"],
    ]),
    new Map([
      ["a.ts", "one"],
      ["c.ts", "two"],
    ]),
    new Map([
      ["a.ts", "onetwo"],
      ["b.ts", ""],
    ]),
    new Map([["a.ts", "one"]]),
  ]) {
    assert.notEqual(hashInputs(changed), base, [...changed.entries()].join(" "));
  }
});

await test("the fingerprint records the format version and hashes the build inputs", () => {
  const fingerprint = buildFingerprint();
  assert.equal(fingerprint.formatVersion, FORMAT_VERSION);
  const files = new Map(
    BUILD_INPUTS.map((path) => [path, readFileSync(join(ROOT, path), "utf8")] as const),
  );
  assert.equal(fingerprint.inputs, hashInputs(files));
  assert.deepEqual(buildFingerprint(), fingerprint);
});

await test("builds match only with the same format version and inputs", () => {
  assert.ok(sameBuild({ ...BUILD }, BUILD));
  assert.ok(!sameBuild(undefined, BUILD));
  assert.ok(!sameBuild({ ...BUILD, formatVersion: 2 }, BUILD));
  assert.ok(!sameBuild({ ...BUILD, inputs: "b".repeat(64) }, BUILD));
});

await test("an unchanged feed is skipped only when the build code and format are unchanged too", () => {
  const previous = { feed: { etag: '"e1"' }, build: BUILD };
  assert.equal(skippableEtag(previous, BUILD), '"e1"');
  assert.equal(skippableEtag(undefined, BUILD), undefined);
  assert.equal(skippableEtag({ feed: { etag: '"e1"' } }, BUILD), undefined);
  assert.equal(skippableEtag({ ...previous, feed: { etag: "" } }, BUILD), undefined);
  assert.equal(skippableEtag(previous, { ...BUILD, formatVersion: 2 }), undefined);
  assert.equal(skippableEtag(previous, { ...BUILD, inputs: "c".repeat(64) }), undefined);
});

/** The repository-relative paths of every local module `entry` imports, directly or not. */
function localImports(entry: string): Set<string> {
  const found = new Set<string>();
  const pending = [entry];
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (found.has(path)) {
      continue;
    }
    found.add(path);
    const source = readFileSync(join(ROOT, path), "utf8");
    for (const match of source.matchAll(/\bfrom\s+"(\.{1,2}\/[^"]+)"/g)) {
      pending.push(relative(ROOT, join(ROOT, dirname(path), match[1] ?? "")));
    }
  }
  return found;
}

await test("the build inputs are the build script and every module it imports", () => {
  assert.deepEqual(
    [...localImports("scripts/build-timetable.ts")].toSorted(),
    [...BUILD_INPUTS].toSorted(),
  );
});

await test("the Timetable workflow runs on pushes to main that change a build input", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/timetable.yml"), "utf8");
  const push = /^ {2}push:\n((?: {4}.*\n)+)/m.exec(workflow)?.[1] ?? "";
  assert.match(push, /^ {4}branches: \[main\]$/m);
  const paths = /^ {4}paths:\n((?: {6}- .*\n)+)/m.exec(push)?.[1] ?? "";
  const listed = [...paths.matchAll(/^ {6}- (\S+)$/gm)].map((match) => match[1] ?? "");
  assert.deepEqual(listed.toSorted(), [...BUILD_INPUTS].toSorted());
});
