import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "./csv.ts";

await test("keys records by the header row", () => {
  assert.deepEqual(parseCsv("a,b\n1,2\n3,4\n"), [
    { a: "1", b: "2" },
    { a: "3", b: "4" },
  ]);
});

await test("strips a UTF-8 byte order mark from the first header", () => {
  assert.deepEqual(parseCsv("﻿stop_id,name\n1,x\n"), [{ stop_id: "1", name: "x" }]);
});

await test("handles CRLF line endings and a missing final newline", () => {
  assert.deepEqual(parseCsv("a,b\r\n1,2\r\n3,4"), [
    { a: "1", b: "2" },
    { a: "3", b: "4" },
  ]);
});

await test("decodes quoted fields with commas, doubled quotes and line breaks", () => {
  assert.deepEqual(parseCsv('a,b,c\r\n"x,1","say ""hi""","two\r\nlines"\r\n'), [
    { a: "x,1", b: 'say "hi"', c: "two\r\nlines" },
  ]);
});

await test("keeps empty fields, quoted or not", () => {
  assert.deepEqual(parseCsv('a,b,c\n"",,\n'), [{ a: "", b: "", c: "" }]);
});

await test("fills missing trailing fields and skips blank lines", () => {
  assert.deepEqual(parseCsv("a,b\n\n1\n\n"), [{ a: "1", b: "" }]);
});

await test("returns nothing for an empty file or a header alone", () => {
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv("﻿a,b\r\n"), []);
});

await test("rejects malformed input", () => {
  assert.throws(() => parseCsv('a\n"open\n'), /Unterminated/);
  assert.throws(() => parseCsv('a\n"x"y\n'), /after a quoted/);
  assert.throws(() => parseCsv("a\n1,2\n"), /2 fields but the header has 1/);
});
