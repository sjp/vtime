// The search in the page's query string, so a search can be shared or bookmarked:
// `?from=SSS&to=LRA&at=2026-11-30T18:00&view=board`, where every parameter is optional.

import { formatLocalDateTime, parseLocalDateTime } from "./time.ts";

export type View = "trains" | "board";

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
}

function code(value: string | null): string | undefined {
  const upper = value?.trim().toUpperCase();
  return upper === undefined || upper === "" ? undefined : upper;
}

/**
 * Reads a query string (with or without its "?"). A malformed time or view is left out, so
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
  // URLSearchParams escapes ":" in the time, which is legal as is in a query string.
  const text = params.toString().replaceAll("%3A", ":");
  return text === "" ? "" : `?${text}`;
}
