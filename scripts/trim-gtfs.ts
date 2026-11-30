// Trims an extracted V/Line GTFS Schedule feed down to a small test fixture:
//
//   node scripts/trim-gtfs.ts <extracted-feed-dir> <out-dir>
//
// It keeps the Geelong and Warrnambool trips whose services run on any day from
// 2026-11-29 to 2026-12-01, the stops they use (with their parent stations), and the
// agency, route and calendar rows they need. Every kept row is written back byte for
// byte as the feed has it, with the same quoting, line endings and byte order mark, so
// the fixture keeps the real feed's parsing quirks. The only things dropped are the
// shape columns and the files no timetable code reads.
//
// It is run by hand when the fixture needs regenerating, never in CI.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Lines kept, matched against the `-XXX-` segment of each trip_id. */
const LINES = ["GEL", "WBL"];

/** Services running on any of these days (inclusive, YYYYMMDD) are kept. */
const FIRST_DAY = "20261129";
const LAST_DAY = "20261201";

/** Columns dropped from every file that has them. */
const DROPPED_COLUMNS = new Set(["shape_id", "shape_dist_traveled"]);

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const BOM = "﻿";

/** A CSV file kept as raw field text, so it can be written back exactly as it was read. */
export interface RawTable {
  bom: boolean;
  eol: string;
  trailingEol: boolean;
  header: string[];
  /** Each field exactly as it appears in the file, quotes included. */
  rows: string[][];
}

/** Splits CSV text into records of raw fields, honouring quoted commas, quotes and newlines. */
export function parseRawTable(text: string): RawTable {
  const bom = text.startsWith(BOM);
  const body = bom ? text.slice(1) : text;
  const records: string[][] = [];
  let record: string[] = [];
  let fieldStart = 0;
  let inQuotes = false;
  let eol: string | undefined;
  let i = 0;
  while (i < body.length) {
    const char = body[i];
    if (inQuotes) {
      if (char === '"') {
        if (body[i + 1] === '"') {
          i += 2;
          continue;
        }
        inQuotes = false;
      }
      i += 1;
    } else if (char === '"') {
      inQuotes = true;
      i += 1;
    } else if (char === ",") {
      record.push(body.slice(fieldStart, i));
      i += 1;
      fieldStart = i;
    } else if (char === "\n" || (char === "\r" && body[i + 1] === "\n")) {
      const length = char === "\r" ? 2 : 1;
      eol ??= body.slice(i, i + length);
      record.push(body.slice(fieldStart, i));
      records.push(record);
      record = [];
      i += length;
      fieldStart = i;
    } else {
      i += 1;
    }
  }
  if (inQuotes) {
    throw new Error("Unterminated quoted field");
  }
  const trailingEol = fieldStart === body.length && records.length > 0;
  if (!trailingEol) {
    record.push(body.slice(fieldStart));
    records.push(record);
  }
  const header = records.shift();
  if (header === undefined) {
    throw new Error("Empty CSV file");
  }
  return { bom, eol: eol ?? "\r\n", trailingEol, header, rows: records };
}

/** Writes a table back in the same format it was read in. */
export function formatRawTable(table: RawTable): string {
  const lines = [table.header, ...table.rows].map((fields) => fields.join(","));
  return (table.bom ? BOM : "") + lines.join(table.eol) + (table.trailingEol ? table.eol : "");
}

/** A raw field's value, with any surrounding quotes removed and doubled quotes undone. */
function unquote(raw: string): string {
  return raw.startsWith('"') ? raw.slice(1, -1).replaceAll('""', '"') : raw;
}

/** Looks up fields by column name. */
function columns(table: RawTable): (row: string[], name: string) => string {
  const names = table.header.map(unquote);
  return (row, name) => {
    const index = names.indexOf(name);
    if (index === -1) {
      throw new Error(`Missing column ${name}`);
    }
    return unquote(row[index] ?? "");
  };
}

/** The table with only the rows that pass `keep`, and without the dropped columns. */
function trimTable(table: RawTable, keep: (row: string[]) => boolean): RawTable {
  const kept = table.header
    .map((name, index) => (DROPPED_COLUMNS.has(unquote(name)) ? -1 : index))
    .filter((index) => index !== -1);
  const pick = (fields: string[]) => kept.map((index) => fields[index] ?? "");
  return {
    ...table,
    header: pick(table.header),
    rows: table.rows.filter((row) => keep(row)).map((row) => pick(row)),
  };
}

/** Each day from `first` to `last` inclusive, as YYYYMMDD with its weekday name. */
function daysBetween(first: string, last: string): { date: string; weekday: string }[] {
  const toDate = (day: string) =>
    new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6))));
  const days: { date: string; weekday: string }[] = [];
  for (const day = toDate(first); day <= toDate(last); day.setUTCDate(day.getUTCDate() + 1)) {
    days.push({
      date: day.toISOString().slice(0, 10).replaceAll("-", ""),
      weekday: WEEKDAYS[day.getUTCDay()] ?? "",
    });
  }
  return days;
}

/** The service ids that run on at least one day in the window. */
function activeServices(calendar: RawTable, calendarDates: RawTable): Set<string> {
  const calendarField = columns(calendar);
  const datesField = columns(calendarDates);
  const active = new Set<string>();
  for (const { date, weekday } of daysBetween(FIRST_DAY, LAST_DAY)) {
    const today = new Set(
      calendar.rows
        .filter(
          (row) =>
            calendarField(row, weekday) === "1" &&
            calendarField(row, "start_date") <= date &&
            date <= calendarField(row, "end_date"),
        )
        .map((row) => calendarField(row, "service_id")),
    );
    for (const row of calendarDates.rows) {
      if (datesField(row, "date") === date) {
        const service = datesField(row, "service_id");
        if (datesField(row, "exception_type") === "1") {
          today.add(service);
        } else {
          today.delete(service);
        }
      }
    }
    for (const service of today) {
      active.add(service);
    }
  }
  return active;
}

/** The trimmed files, by name. */
export function trimFeed(read: (file: string) => RawTable): Map<string, RawTable> {
  const calendar = read("calendar.txt");
  const calendarDates = read("calendar_dates.txt");
  const trips = read("trips.txt");
  const stopTimes = read("stop_times.txt");
  const stops = read("stops.txt");
  const routes = read("routes.txt");

  const active = activeServices(calendar, calendarDates);
  const tripField = columns(trips);
  const keptTrips = trips.rows.filter(
    (row) =>
      active.has(tripField(row, "service_id")) &&
      LINES.some((line) => tripField(row, "trip_id").includes(`-${line}-`)),
  );
  const tripIds = new Set(keptTrips.map((row) => tripField(row, "trip_id")));
  const serviceIds = new Set(keptTrips.map((row) => tripField(row, "service_id")));
  const routeIds = new Set(keptTrips.map((row) => tripField(row, "route_id")));

  const stopTimeField = columns(stopTimes);
  const keepStopTime = (row: string[]) => tripIds.has(stopTimeField(row, "trip_id"));
  const stopIds = new Set(
    stopTimes.rows.filter(keepStopTime).map((row) => stopTimeField(row, "stop_id")),
  );

  // Add parent stations, and their parents, until nothing new turns up.
  const stopField = columns(stops);
  const parents = new Map(
    stops.rows.map((row) => [stopField(row, "stop_id"), stopField(row, "parent_station")]),
  );
  for (const id of stopIds) {
    const parent = parents.get(id);
    if (parent !== undefined && parent !== "") {
      stopIds.add(parent);
    }
  }

  const serviceKept =
    (table: RawTable) =>
    (row: string[]): boolean =>
      serviceIds.has(columns(table)(row, "service_id"));
  return new Map([
    ["agency.txt", read("agency.txt")],
    ["routes.txt", trimTable(routes, (row) => routeIds.has(columns(routes)(row, "route_id")))],
    ["trips.txt", trimTable(trips, (row) => tripIds.has(tripField(row, "trip_id")))],
    ["stop_times.txt", trimTable(stopTimes, keepStopTime)],
    ["stops.txt", trimTable(stops, (row) => stopIds.has(stopField(row, "stop_id")))],
    ["calendar.txt", trimTable(calendar, serviceKept(calendar))],
    ["calendar_dates.txt", trimTable(calendarDates, serviceKept(calendarDates))],
  ]);
}

if (import.meta.main) {
  const feedDir = process.argv.at(2);
  const outDir = process.argv.at(3);
  if (feedDir === undefined || outDir === undefined) {
    console.error("Usage: node scripts/trim-gtfs.ts <extracted-feed-dir> <out-dir>");
    process.exit(2);
  }
  const tables = trimFeed((file) => parseRawTable(readFileSync(join(feedDir, file), "utf8")));
  mkdirSync(outDir, { recursive: true });
  for (const [file, table] of tables) {
    writeFileSync(join(outDir, file), formatRawTable(table));
    console.warn(`${file}: ${String(table.rows.length)} rows`);
  }
}
