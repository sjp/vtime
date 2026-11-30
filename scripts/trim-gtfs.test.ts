import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { formatRawTable, parseRawTable, trimFeed } from "./trim-gtfs.ts";

const FIXTURES = fileURLToPath(new URL("fixtures", import.meta.url));
const REAL = join(FIXTURES, "gtfs-2026-11-27");
const SYNTHETIC = join(FIXTURES, "gtfs-synthetic");

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8");

await test("keeps raw fields, including quoted commas, doubled quotes and newlines", () => {
  const table = parseRawTable('a,b\n"x,1","say ""hi""\nthere"\nplain,\n');
  assert.deepEqual(table, {
    bom: false,
    eol: "\n",
    trailingEol: true,
    header: ["a", "b"],
    rows: [
      ['"x,1"', '"say ""hi""\nthere"'],
      ["plain", ""],
    ],
  });
});

await test("rejects an unterminated quoted field", () => {
  assert.throws(() => parseRawTable('a\n"open\n'), /Unterminated/);
});

await test("writes every fixture file back byte for byte", () => {
  for (const dir of [REAL, SYNTHETIC]) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".txt"))) {
      const text = read(dir, file);
      assert.equal(formatRawTable(parseRawTable(text)), text, `${dir}/${file}`);
    }
  }
});

await test("trimming the committed real fixture again changes nothing", () => {
  const tables = trimFeed((file) => parseRawTable(read(REAL, file)));
  assert.deepEqual(
    [...tables.keys()].toSorted(),
    readdirSync(REAL)
      .filter((name) => name.endsWith(".txt"))
      .toSorted(),
  );
  for (const [file, table] of tables) {
    assert.equal(formatRawTable(table), read(REAL, file), file);
  }
});
