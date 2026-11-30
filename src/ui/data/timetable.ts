// The timetable, fetched, checked and indexed once on startup, and shared with the UI as
// a signal. Retrying starts a fresh load.

import { signal, type ReadonlySignal } from "@preact/signals";
import { buildIndex, type StationIndex } from "../../core/stationIndex.ts";
import { parseTimetable, TimetableFormatError, type Timetable } from "../../core/timetable.ts";

/**
 * Why the timetable didn't load: `network` when the request failed, timed out or the
 * server errored, `missing` when the site has no timetable, `format` when the file
 * doesn't match the format this version of the app reads (usually a stale cached page
 * reading newer data), and `unexpected` for anything else, such as a bug in the app.
 */
export type LoadErrorKind = "network" | "missing" | "format" | "unexpected";

type TimetableState =
  | { status: "loading" }
  | {
      status: "ready";
      timetable: Timetable;
      index: StationIndex;
      /**
       * True when the server couldn't be reached, so this is the copy the browser saved
       * on an earlier visit and a newer one may exist.
       */
      unchecked: boolean;
    }
  | { status: "error"; kind: LoadErrorKind; message: string };

/** One attempt's result: the request or download never completing is kept apart. */
type Attempt =
  | { status: "ready"; timetable: Timetable; index: StationIndex }
  | { status: "error"; kind: LoadErrorKind; message: string }
  | { status: "unreachable"; message: string };

/** Relative, so it resolves under the site's subpath as well as on the dev server. */
const TIMETABLE_URL = "./timetable.json";

/**
 * How long each attempt may take, including the download. A stalled connection (train
 * wi-fi, a captive portal, a tunnel) can otherwise leave the request hanging for
 * minutes. Together they keep the whole load, cache fallback included, within 20 s; a
 * saved copy comes back in milliseconds, so the fallback needs little time.
 */
const NETWORK_TIMEOUT = 15_000;
const CACHE_TIMEOUT = 5_000;

const state = signal<TimetableState>({ status: "loading" });

export const timetableState: ReadonlySignal<TimetableState> = state;

/** Counts loads, so a slow earlier load can't overwrite the result of a later retry. */
let latestLoad = 0;

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function attempt(cache: RequestCache, abort: AbortSignal): Promise<Attempt> {
  let response: Response;
  try {
    response = await fetch(TIMETABLE_URL, { cache, signal: abort });
  } catch (error) {
    return { status: "unreachable", message: describe(error) };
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
    // Bad JSON is a broken file; anything else is the connection dropping or stalling
    // mid-download.
    if (error instanceof SyntaxError) {
      return { status: "error", kind: "format", message: describe(error) };
    }
    return { status: "unreachable", message: describe(error) };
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

/**
 * Runs an attempt, giving up after `timeout` ms. The timer is a plain `setTimeout`
 * rather than `AbortSignal.timeout`, so fake clocks in tests can move it on.
 */
async function attemptWithin(cache: RequestCache, timeout: number): Promise<Attempt> {
  const controller = new AbortController();
  const seconds = String(timeout / 1000);
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(`The timetable didn't arrive within ${seconds} s`, "TimeoutError"),
    );
  }, timeout);
  try {
    return await attempt(cache, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTimetable(): Promise<TimetableState> {
  // no-cache revalidates with the server, so a new timetable shows up on the next visit
  // while an unchanged one still comes from the cache.
  const fresh = await attemptWithin("no-cache", NETWORK_TIMEOUT);
  if (fresh.status === "ready") {
    return { ...fresh, unchecked: false };
  }
  if (fresh.status === "error") {
    return fresh;
  }
  // The server couldn't be reached, as on a train out of signal. A copy the browser saved
  // on an earlier visit is better than nothing, so use it if there is one.
  const saved = await attemptWithin("force-cache", CACHE_TIMEOUT);
  if (saved.status === "ready") {
    return { ...saved, unchecked: true };
  }
  return { status: "error", kind: "network", message: fresh.message };
}

/** Fetches, checks and indexes the timetable, starting over if a load is under way. */
export async function loadTimetable(): Promise<void> {
  const load = ++latestLoad;
  state.value = { status: "loading" };
  let result: TimetableState;
  try {
    result = await fetchTimetable();
  } catch (error) {
    // A bug shouldn't leave the page loading for good: say something went wrong and
    // offer to try again.
    console.error(error);
    result = { status: "error", kind: "unexpected", message: describe(error) };
  }
  if (load === latestLoad) {
    state.value = result;
  }
}
