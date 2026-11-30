// A small RFC 4180 CSV reader for GTFS files.

const BOM = "﻿";

/**
 * Parses CSV text into records keyed by the header row. It strips a UTF-8 byte order
 * mark, accepts CRLF or LF line endings, and decodes quoted fields, including embedded
 * commas, line breaks and doubled quotes (`""`). Blank lines are skipped, and a record
 * with fewer fields than the header gets empty strings for the missing ones.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = parseRows(text.startsWith(BOM) ? text.slice(1) : text);
  const header = rows.shift();
  if (header === undefined) {
    return [];
  }
  return rows.map((row, index) => {
    if (row.length > header.length) {
      throw new Error(
        `CSV record ${String(index + 1)} has ${String(row.length)} fields but the header has ${String(header.length)}`,
      );
    }
    const record: Record<string, string> = {};
    for (let i = 0; i < header.length; i++) {
      record[header[i] ?? ""] = row[i] ?? "";
    }
    return record;
  });
}

function parseRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  // Whether the current row has any content, so blank lines can be skipped.
  let started = false;
  let i = 0;
  const endRow = () => {
    if (started) {
      row.push(field);
      rows.push(row);
    }
    row = [];
    field = "";
    started = false;
  };
  while (i < text.length) {
    const char = text.charAt(i);
    if (char === '"' && field === "") {
      started = true;
      const close = readQuoted(text, i + 1);
      field = close.value;
      i = close.end;
      if (i < text.length && !",\r\n".includes(text.charAt(i))) {
        throw new Error(`Unexpected character after a quoted CSV field at offset ${String(i)}`);
      }
    } else if (char === ",") {
      started = true;
      row.push(field);
      field = "";
      i += 1;
    } else if (char === "\n" || char === "\r") {
      endRow();
      i += char === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else {
      started = true;
      field += char;
      i += 1;
    }
  }
  endRow();
  return rows;
}

/** Reads a quoted field whose content starts at `start`, returning it and the offset after its closing quote. */
function readQuoted(text: string, start: number): { value: string; end: number } {
  let value = "";
  let i = start;
  for (;;) {
    const quote = text.indexOf('"', i);
    if (quote === -1) {
      throw new Error("Unterminated quoted CSV field");
    }
    value += text.slice(i, quote);
    if (text[quote + 1] === '"') {
      value += '"';
      i = quote + 2;
    } else {
      return { value, end: quote + 1 };
    }
  }
}
