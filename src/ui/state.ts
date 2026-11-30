// The app's state as signals: the search (stations, time and view), the train whose stops
// are open, the clock, recent pairs and any notice. startState() connects it to the page:
// it reads the address and storage, keeps the address in step so the search can be
// shared, and remembers searches.

import { batch, effect, signal, type ReadonlySignal } from "@preact/signals";
import { formatQuery, parseQuery, type TripRef, type View } from "../core/query.ts";
import { findTrip } from "../core/stops.ts";
import { formatDay } from "../core/time.ts";
import { timetableState } from "./data/timetable.ts";
import {
  readLast,
  readRecents,
  readView,
  withoutRecent,
  withRecent,
  writeLast,
  writeRecents,
  writeView,
  type Pair,
  type PartialPair,
} from "./storage.ts";

const MINUTE_MS = 60_000;
/**
 * How long after each whole minute the clock ticks, so a timer that fires a little early
 * still lands in the new minute.
 */
const TICK_SLACK_MS = 20;

/** Station codes, e.g. "SSS", or undefined when not chosen. */
export const from = signal<string | undefined>(undefined);
export const to = signal<string | undefined>(undefined);
/** The instant to search from, or undefined for "now". */
export const at = signal<number | undefined>(undefined);
export const view = signal<View>("trains");
/** The train whose stops are open, or undefined when none is. */
export const trip = signal<TripRef | undefined>(undefined);
/**
 * The current time. It ticks just after each whole minute, since departures fall on whole
 * minutes and so countdowns change only then, and whenever the page is shown again, so
 * countdowns are right as soon as a phone wakes or the page comes back from the
 * back/forward cache. Tests set it directly.
 */
export const now = signal(Date.now());

const recentPairs = signal<Pair[]>([]);
/** Recently searched pairs, most recent first. */
export const recents: ReadonlySignal<Pair[]> = recentPairs;

const noticeText = signal<string | undefined>(undefined);
/** A message about the address that doesn't stop the app working, until dismissed. */
export const notice: ReadonlySignal<string | undefined> = noticeText;

/**
 * The pair set by the last change that wasn't the user changing the search: startup,
 * Back and Forward, and dropping codes that aren't stations. The address change that
 * follows replaces the address rather than adding a history entry. Effects run after the
 * change that triggers them, so this marks the pair the change left rather than a time.
 */
let quietPair: string | undefined;

/**
 * Whether the pair was restored from storage rather than read from the address. A stored
 * code the timetable no longer has is dropped without a notice, since the user never typed
 * it and a notice would read like a broken link.
 */
let pairFromStorage = false;

function pairKey(fromCode: string | undefined, toCode: string | undefined): string {
  return `${fromCode ?? ""}>${toCode ?? ""}`;
}

function quietly(change: () => void): void {
  batch(() => {
    change();
    quietPair = pairKey(from.peek(), to.peek());
  });
}

/** Sets both stations at once, as one change to the address. */
export function setPair(pair: PartialPair): void {
  batch(() => {
    from.value = pair.from;
    to.value = pair.to;
  });
}

export function swap(): void {
  setPair({ from: to.value, to: from.value });
}

/** Puts a pair at the top of the recent searches; the Trains view calls it once it finds trains. */
export function rememberPair(pair: Pair): void {
  recentPairs.value = withRecent(recentPairs.peek(), pair);
  writeRecents(recentPairs.peek());
}

export function removeRecent(pair: Pair): void {
  recentPairs.value = withoutRecent(recentPairs.value, pair);
  writeRecents(recentPairs.value);
}

export function dismissNotice(): void {
  noticeText.value = undefined;
}

/**
 * The history state of an entry the app added by opening a train's stops, so closing
 * them can go back to the entry before rather than leave one behind for Back to reopen.
 */
const TRIP_ENTRY = { vtimeTrip: true };

function isTripEntry(state: unknown): boolean {
  return typeof state === "object" && state !== null && "vtimeTrip" in state;
}

/**
 * Closes the train's stops. If opening them added a history entry, this goes back to the
 * one before, the way the browser's Back button closes them. Otherwise, as when the page
 * was opened on a link to a train, it drops the train from the address instead, so closing
 * never leaves the site.
 */
export function closeTrip(): void {
  if (trip.peek() === undefined) {
    return;
  }
  if (isTripEntry(history.state)) {
    history.back();
  } else {
    trip.value = undefined;
  }
}

/** Applies the search in the address, the way it reads on startup and on Back. */
function applyAddress(): void {
  const query = parseQuery(location.search);
  pairFromStorage = false;
  quietly(() => {
    from.value = query.from;
    to.value = query.to;
    at.value = query.at;
    // The Trains view isn't written in the address, so no view means Trains.
    view.value = query.view ?? "trains";
    trip.value = query.trip;
  });
}

/**
 * Keeps the address showing the search, adding a history entry when the pair changes or a
 * train's stops open, so Back returns to the search before or closes the stops.
 */
function syncAddress(): () => void {
  return effect(() => {
    const search = formatQuery({
      from: from.value,
      to: to.value,
      at: at.value,
      view: view.value,
      trip: trip.value,
    });
    const quietChange = quietPair === pairKey(from.value, to.value);
    quietPair = undefined;
    if (search === location.search) {
      return;
    }
    const shown = parseQuery(location.search);
    const pairChanged = shown.from !== from.value || shown.to !== to.value;
    // Opening a train's stops adds an entry; moving from one train to another doesn't.
    const tripOpened = shown.trip === undefined && trip.value !== undefined;
    const url = `${location.pathname}${search}${location.hash}`;
    if ((pairChanged || tripOpened) && !quietChange) {
      history.pushState(trip.value === undefined ? null : TRIP_ENTRY, "", url);
    } else {
      // An entry whose stops have closed no longer has a train to go back from.
      history.replaceState(trip.value === undefined ? null : history.state, "", url);
    }
  });
}

function unknownStationsNotice(codes: string[]): string {
  const quoted = codes.map((code) => `'${code}'`);
  return codes.length === 1
    ? `Unknown station ${quoted.join("")}`
    : `Unknown stations ${quoted.join(" and ")}`;
}

/**
 * Drops To when it's the same station as From, since a journey can't start where it ends.
 * Once the timetable is ready, drops station codes it doesn't have, saying so when they came
 * from the address, then remembers the stations.
 */
function checkAndRemember(): () => void {
  return effect(() => {
    const state = timetableState.value;
    const pair = { from: from.value, to: to.value };
    if (pair.from !== undefined && pair.from === pair.to) {
      quietly(() => {
        to.value = undefined;
      });
      return;
    }
    if (state.status !== "ready") {
      return;
    }
    const fromStorage = pairFromStorage;
    pairFromStorage = false;
    const { stationByCode } = state.index;
    const unknown = [pair.from, pair.to].filter(
      (code): code is string => code !== undefined && !stationByCode.has(code),
    );
    if (unknown.length > 0) {
      quietly(() => {
        from.value = unknown.includes(pair.from ?? "") ? undefined : pair.from;
        to.value = unknown.includes(pair.to ?? "") ? undefined : pair.to;
        if (!fromStorage) {
          noticeText.value = unknownStationsNotice([...new Set(unknown)]);
        }
      });
      return;
    }
    writeLast(pair);
  });
}

/**
 * Once the timetable is ready, closes a train from the address that isn't in it, as when
 * a shared link is for a day the timetable no longer covers, and says so.
 */
function checkTrip(): () => void {
  return effect(() => {
    const state = timetableState.value;
    const ref = trip.value;
    if (state.status !== "ready" || ref === undefined) {
      return;
    }
    if (findTrip(state.timetable, ref.date, ref.trainNo) === undefined) {
      batch(() => {
        trip.value = undefined;
        noticeText.value = `Train ${ref.trainNo} isn't in the timetable for ${formatDay(ref.date)}`;
      });
    }
  });
}

function rememberView(): () => void {
  let first = true;
  return effect(() => {
    const current = view.value;
    // Opening a shared link to the Board shouldn't change the tab the user last chose.
    if (!first) {
      writeView(current);
    }
    first = false;
  });
}

/**
 * Ticks the clock just after every whole minute. Each tick schedules the next from the
 * time it actually ran, so a timer delayed by a sleeping device doesn't drift. Whole
 * minutes are the same instants in Melbourne time as in UTC, as Melbourne's offsets are
 * whole hours.
 */
function startClock(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(tick, MINUTE_MS - (Date.now() % MINUTE_MS) + TICK_SLACK_MS);
  };
  const tick = () => {
    now.value = Date.now();
    schedule();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      tick();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pageshow", tick);
  schedule();
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("pageshow", tick);
  };
}

/**
 * Reads the search from the address, or failing that the last one stored, and from then
 * on keeps the address and storage up to date and the clock ticking. Returns a function
 * that stops all of it.
 */
export function startState(): () => void {
  const query = parseQuery(location.search);
  const hasPair = query.from !== undefined || query.to !== undefined;
  const stored = hasPair ? {} : readLast();
  pairFromStorage = !hasPair;
  quietly(() => {
    from.value = hasPair ? query.from : stored.from;
    to.value = hasPair ? query.to : stored.to;
    at.value = query.at;
    view.value = query.view ?? readView() ?? "trains";
    trip.value = query.trip;
    now.value = Date.now();
    recentPairs.value = readRecents();
    noticeText.value = undefined;
  });
  const stops = [syncAddress(), checkAndRemember(), checkTrip(), rememberView(), startClock()];
  addEventListener("popstate", applyAddress);
  return () => {
    removeEventListener("popstate", applyAddress);
    for (const stop of stops) {
      stop();
    }
  };
}
