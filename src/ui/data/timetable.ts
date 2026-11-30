// The timetable, fetched, checked and indexed once on startup, and shared with the UI as
// a signal. Retrying starts a fresh load.

import { signal, type ReadonlySignal } from "@preact/signals";
import { buildIndex, type StationIndex } from "../../core/stationIndex.ts";
import { parseTimetable, TimetableFormatError, type Timetable } from "../../core/timetable.ts";

/**
 * Why the timetable didn't load: `network` when the request failed or the server
 * errored, `missing` when the site has no timetable, and `format` when the file doesn't
 * match the format this version of the app reads (usually a stale cached page reading
 * newer data).
 */
export type LoadErrorKind = "network" | "missing" | "format";

type TimetableState =
  | { status: "loading" }
  | { status: "ready"; timetable: Timetable; index: StationIndex }
  | { status: "error"; kind: LoadErrorKind; message: string };

/** Relative, so it resolves under the site's subpath as well as on the dev server. */
const TIMETABLE_URL = "./timetable.json";

const state = signal<TimetableState>({ status: "loading" });

export const timetableState: ReadonlySignal<TimetableState> = state;

/** Counts loads, so a slow earlier load can't overwrite the result of a later retry. */
let latestLoad = 0;

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function fetchTimetable(): Promise<TimetableState> {
  let response: Response;
  try {
    // no-cache revalidates with the server, so a new timetable shows up on the next
    // visit while an unchanged one still comes from the cache.
    response = await fetch(TIMETABLE_URL, { cache: "no-cache" });
  } catch (error) {
    return { status: "error", kind: "network", message: describe(error) };
  }
  // A dev server or host that answers unknown paths with the app's HTML page has no
  // timetable either.
  const html = response.headers.get("content-type")?.includes("text/html") === true;
  if (response.status === 404 || (response.ok && html)) {
    return { status: "error", kind: "missing", message: `${TIMETABLE_URL} was not found` };
  }
  if (!response.ok) {
    return { status: "error", kind: "network", message: `HTTP ${String(response.status)}` };
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    // Bad JSON is a broken file; anything else is the connection dropping mid-download.
    const kind = error instanceof SyntaxError ? "format" : "network";
    return { status: "error", kind, message: describe(error) };
  }
  try {
    const timetable = parseTimetable(json);
    return { status: "ready", timetable, index: buildIndex(timetable) };
  } catch (error) {
    if (error instanceof TimetableFormatError) {
      return { status: "error", kind: "format", message: error.message };
    }
    throw error;
  }
}

/** Fetches, checks and indexes the timetable, starting over if a load is under way. */
export async function loadTimetable(): Promise<void> {
  const load = ++latestLoad;
  state.value = { status: "loading" };
  const result = await fetchTimetable();
  if (load === latestLoad) {
    state.value = result;
  }
}
