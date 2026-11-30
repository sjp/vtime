// The app's state as signals: the search (stations, time and view), the clock, recent
// pairs and any notice. startState() connects it to the page: it reads the address and
// storage, keeps the address in step so the search can be shared, and remembers searches.

import { batch, effect, signal, type ReadonlySignal } from "@preact/signals";
import { formatQuery, parseQuery, type View } from "../core/query.ts";
import { searchJourneys } from "../core/search.ts";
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

/** How often the clock ticks, so countdowns stay current to the minute. */
const TICK_MS = 15_000;

/** Station codes, e.g. "SSS", or undefined when not chosen. */
export const from = signal<string | undefined>(undefined);
export const to = signal<string | undefined>(undefined);
/** The instant to search from, or undefined for "now". */
export const at = signal<number | undefined>(undefined);
export const view = signal<View>("trains");
/**
 * The current time, ticking every 15 seconds and whenever the page becomes visible again,
 * so countdowns are right as soon as a phone wakes. Tests set it directly.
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

export function removeRecent(pair: Pair): void {
  recentPairs.value = withoutRecent(recentPairs.value, pair);
  writeRecents(recentPairs.value);
}

export function dismissNotice(): void {
  noticeText.value = undefined;
}

/** Applies the search in the address, the way it reads on startup and on Back. */
function applyAddress(): void {
  const query = parseQuery(location.search);
  quietly(() => {
    from.value = query.from;
    to.value = query.to;
    at.value = query.at;
    // The Trains view isn't written in the address, so no view means Trains.
    view.value = query.view ?? "trains";
  });
}

/** Keeps the address showing the search, adding a history entry when the pair changes. */
function syncAddress(): () => void {
  return effect(() => {
    const search = formatQuery({
      from: from.value,
      to: to.value,
      at: at.value,
      view: view.value,
    });
    const quietChange = quietPair === pairKey(from.value, to.value);
    quietPair = undefined;
    if (search === location.search) {
      return;
    }
    const shown = parseQuery(location.search);
    const pairChanged = shown.from !== from.value || shown.to !== to.value;
    const url = `${location.pathname}${search}${location.hash}`;
    if (pairChanged && !quietChange) {
      history.pushState(null, "", url);
    } else {
      history.replaceState(history.state, "", url);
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
 * Once the timetable is ready, drops station codes it doesn't have (saying so), then
 * remembers the stations, and the pair as a recent one if it has trains.
 */
function checkAndRemember(): () => void {
  return effect(() => {
    const state = timetableState.value;
    const pair = { from: from.value, to: to.value };
    if (state.status !== "ready") {
      return;
    }
    const { stationByCode } = state.index;
    const unknown = [pair.from, pair.to].filter(
      (code): code is string => code !== undefined && !stationByCode.has(code),
    );
    if (unknown.length > 0) {
      quietly(() => {
        from.value = unknown.includes(pair.from ?? "") ? undefined : pair.from;
        to.value = unknown.includes(pair.to ?? "") ? undefined : pair.to;
        noticeText.value = unknownStationsNotice([...new Set(unknown)]);
      });
      return;
    }
    writeLast(pair);
    const fromIdx = stationByCode.get(pair.from ?? "");
    const toIdx = stationByCode.get(pair.to ?? "");
    if (
      pair.from === undefined ||
      pair.to === undefined ||
      fromIdx === undefined ||
      toIdx === undefined
    ) {
      return;
    }
    const { later } = searchJourneys(
      state.timetable,
      state.index.stationTrips,
      fromIdx,
      toIdx,
      at.peek() ?? now.peek(),
      { after: 1, before: 0 },
    );
    if (later.length > 0) {
      recentPairs.value = withRecent(recentPairs.peek(), { from: pair.from, to: pair.to });
      writeRecents(recentPairs.peek());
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

function startClock(): () => void {
  const tick = () => {
    now.value = Date.now();
  };
  const interval = setInterval(tick, TICK_MS);
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      tick();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisibility);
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
  quietly(() => {
    from.value = hasPair ? query.from : stored.from;
    to.value = hasPair ? query.to : stored.to;
    at.value = query.at;
    view.value = query.view ?? readView() ?? "trains";
    now.value = Date.now();
    recentPairs.value = readRecents();
    noticeText.value = undefined;
  });
  const stops = [syncAddress(), checkAndRemember(), rememberView(), startClock()];
  addEventListener("popstate", applyAddress);
  return () => {
    removeEventListener("popstate", applyAddress);
    for (const stop of stops) {
      stop();
    }
  };
}
