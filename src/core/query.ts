// The search in the page's query string, so a search can be shared or bookmarked:
// `?from=SSS&to=LRA&at=2026-11-30T18:00&view=board&trip=20261130.8807`, where every
// parameter is optional.

import { addDays, formatLocalDateTime, parseLocalDateTime } from "./time.ts";
import { TRAIN_NUMBER_PATTERN } from "./timetable.ts";

export type View = "trains" | "board";

/**
 * One train on one day: its YYYYMMDD service date and its train number, written
 * "20261130.8807". Train numbers repeat across days, but never within a service day.
 */
export interface TripRef {
  date: string;
  trainNo: string;
}

/** A service date and a train number, which TRAIN_NUMBER_PATTERN checks. */
const TRIP_PATTERN = /^(\d{8})\.(.+)$/;

export interface Query {
  /**
   * Station codes, e.g. "SSS", as written in the link: the caller checks them against the
   * timetable, so it can say which one it doesn't know.
   */
  from?: string | undefined;
  to?: string | undefined;
  /** The instant to search from, or undefined for "now". */
  at?: number | undefined;
  view?: View | undefined;
  /** The train whose stops are open. */
  trip?: TripRef | undefined;
}

function code(value: string | null): string | undefined {
  const upper = value?.trim().toUpperCase();
  return upper === undefined || upper === "" ? undefined : upper;
}

/**
 * Reads a query string (with or without its "?"). A malformed time, view or trip is left out, so
 * a mangled link still opens the app. Codes are read case-insensitively.
 */
export function parseQuery(search: string): Query {
  const params = new URLSearchParams(search);
  const query: Query = {};
  const from = code(params.get("from"));
  const to = code(params.get("to"));
  const atText = params.get("at");
  const at = atText === null ? undefined : parseLocalDateTime(atText);
  const view = params.get("view");
  const [, tripDate, trainNo] = TRIP_PATTERN.exec(params.get("trip")?.trim() ?? "") ?? [];
  if (from !== undefined) {
    query.from = from;
  }
  if (to !== undefined) {
    query.to = to;
  }
  if (at !== undefined) {
    query.at = at;
  }
  if (view === "trains" || view === "board") {
    query.view = view;
  }
  // A date that doesn't exist, such as 20261131, doesn't survive a round trip.
  if (
    tripDate !== undefined &&
    trainNo !== undefined &&
    addDays(tripDate, 0) === tripDate &&
    TRAIN_NUMBER_PATTERN.test(trainNo)
  ) {
    query.trip = { date: tripDate, trainNo };
  }
  return query;
}

/**
 * Writes a query string, "?" included, or "" when there is nothing to write. The Trains
 * view is the default, so only the Board view is written.
 */
export function formatQuery(query: Query): string {
  const params = new URLSearchParams();
  if (query.from !== undefined) {
    params.set("from", query.from);
  }
  if (query.to !== undefined) {
    params.set("to", query.to);
  }
  if (query.at !== undefined) {
    params.set("at", formatLocalDateTime(query.at));
  }
  if (query.view === "board") {
    params.set("view", "board");
  }
  if (query.trip !== undefined) {
    params.set("trip", `${query.trip.date}.${query.trip.trainNo}`);
  }
  // URLSearchParams escapes ":" in the time, which is legal as is in a query string.
  const text = params.toString().replaceAll("%3A", ":");
  return text === "" ? "" : `?${text}`;
}
