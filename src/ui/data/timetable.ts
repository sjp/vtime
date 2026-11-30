// The timetable, fetched, checked and indexed once on startup, and shared with the UI as
// a signal. The first load takes over the request the page started early, if there is
// one; retrying starts a fresh load.

import { signal, type ReadonlySignal } from "@preact/signals";
import type { EarlyTimetable } from "../../earlyTimetable.ts";
import { buildIndex, type StationIndex } from "../../core/stationIndex.ts";
import { parseTimetable, TimetableFormatError, type Timetable } from "../../core/timetable.ts";
import { timetableChecked } from "../serviceWorker.ts";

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
       * True when the server couldn't be reached, so this is the copy the browser or the
       * service worker saved on an earlier visit and a newer one may exist.
       */
      unchecked: boolean;
      /** When the server sent this copy, from its Date header, if it had one. */
      savedAt: number | undefined;
    }
  | { status: "error"; kind: LoadErrorKind; message: string };

/** One attempt's result: the request or download never completing is kept apart. */
type Attempt =
  | { status: "ready"; timetable: Timetable; index: StationIndex; savedAt: number | undefined }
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

/** Starts a request for the timetable, which `abort` cancels, download included. */
type StartRequest = (abort: AbortSignal) => Promise<Response>;

function request(cache: RequestCache): StartRequest {
  return (abort) => fetch(TIMETABLE_URL, { cache, signal: abort });
}

/**
 * The request the page started before the app ran, the first time it's asked for. Later
 * loads, such as a retry, start their own. Asking marks the request taken even when there
 * is none yet, so a page script that runs after the app doesn't start one.
 */
function takeEarlyRequest(): StartRequest | undefined {
  const early: EarlyTimetable | "taken" | undefined = window.vtimeTimetable;
  window.vtimeTimetable = "taken";
  if (early === undefined || early === "taken") {
    return undefined;
  }
  return (abort) => {
    abort.addEventListener("abort", () => {
      early.controller.abort(abort.reason);
    });
    return early.response;
  };
}

async function attempt(start: StartRequest, abort: AbortSignal): Promise<Attempt> {
  let response: Response;
  try {
    response = await start(abort);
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
    const date = Date.parse(response.headers.get("date") ?? "");
    const savedAt = Number.isNaN(date) ? undefined : date;
    return { status: "ready", timetable, index: buildIndex(timetable), savedAt };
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
async function attemptWithin(start: StartRequest, timeout: number): Promise<Attempt> {
  const controller = new AbortController();
  const seconds = String(timeout / 1000);
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(`The timetable didn't arrive within ${seconds} s`, "TimeoutError"),
    );
  }, timeout);
  try {
    return await attempt(start, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTimetable(): Promise<TimetableState> {
  // no-cache revalidates with the server, so a new timetable shows up on the next visit
  // while an unchanged one still comes from the cache. The page's early request is made
  // the same way.
  const fresh = await attemptWithin(takeEarlyRequest() ?? request("no-cache"), NETWORK_TIMEOUT);
  if (fresh.status === "ready") {
    return { ...fresh, unchecked: false };
  }
  if (fresh.status === "error") {
    return fresh;
  }
  // The server couldn't be reached, as on a train out of signal. A copy the browser saved
  // on an earlier visit is better than nothing, so use it if there is one.
  const saved = await attemptWithin(request("force-cache"), CACHE_TIMEOUT);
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
  if (load !== latestLoad) {
    return;
  }
  state.value = result;
  if (result.status === "ready" && !result.unchecked) {
    // A service worker answers at once with the copy it saved, and checks with the server
    // meanwhile, which can take a while. If that check fails, the copy is all there is, so
    // say so then.
    void markIfUnchecked(result);
  }
}

/** Marks `result` unchecked if the service worker couldn't check it, unless it's been replaced. */
async function markIfUnchecked(result: TimetableState & { status: "ready" }): Promise<void> {
  const checked = await timetableChecked();
  if (!checked && state.value === result) {
    state.value = { ...result, unchecked: true };
  }
}
