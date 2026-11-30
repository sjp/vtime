// A list of departures around now or a chosen time, as the Trains and Board views list
// them, with earlier and later ones on request. The search runs again only when what is
// searched for, the time or the number of departures asked for changes, or when a
// departed train has to leave the list, not on every tick of the clock.

import { useRef, useState } from "preact/hooks";
import type { SearchOptions } from "../core/search.ts";
import { melbourneParts } from "../core/time.ts";

/** How long a train that has left stays at the top of a live list, marked departed. */
const DEPARTED_MS = 2 * 60_000;

/** How many earlier departures each request for earlier ones adds. */
const EARLIER_PAGE = 4;

/** Finds up to `counts.before` departures before `start` and `counts.after` at or after it. */
type FindDepartures<T> = (start: number, counts: SearchOptions) => { earlier: T[]; later: T[] };

export interface Departures<T> {
  /** The Melbourne date the departures' day offsets count from. */
  date: string;
  /** Departures before the search's start, then those at or after it, in departure order. */
  items: T[];
  /** How many departures before and after the start were asked for to list these. */
  counts: SearchOptions;
  /** Whether a search for more departures before or after these could find any. */
  moreEarlier: boolean;
  moreLater: boolean;
  /** Ask for a few more departures before, or a page more after, the ones listed. */
  showEarlier: () => void;
  showLater: () => void;
}

/**
 * Whether a list from the chosen time (undefined for now) shows countdowns: only for
 * today, as browsing another day shows times alone.
 */
export function showCountdowns(chosen: number | undefined, current: number): boolean {
  return chosen === undefined || melbourneParts(chosen).date === melbourneParts(current).date;
}

interface Search<T> {
  /** What was searched for and when from, which a new search starts from scratch for. */
  key: string;
  counts: SearchOptions;
  start: number;
  earlier: T[];
  later: T[];
}

/**
 * The departures `find` finds for the search named `key`, starting with `page` of them
 * at or after `at`, or, when `at` is undefined, now. Live, a train that left up to two
 * minutes ago stays in the list, to be marked departed; after that it drops out and the
 * search moves on past it, keeping as many departures in the list. `find` may change on
 * every render: the search runs again only when `key` does. A new `key` should come with
 * a fresh component (a new Preact key), so the counts start again too.
 */
export function useDepartures<T extends { dep: number }>(
  key: string,
  find: FindDepartures<T>,
  at: number | undefined,
  now: number,
  page: number,
): Departures<T> {
  const [counts, setCounts] = useState<SearchOptions>({ after: page, before: 0 });
  const last = useRef<Search<T> | undefined>(undefined);
  const searchKey = `${key}@${at === undefined ? "now" : String(at)}`;
  const cutoff = now - DEPARTED_MS;
  let search = last.current;
  const sameKey = search?.key === searchKey;
  const gone = at === undefined && sameKey && search?.later.some((d) => d.dep <= cutoff) === true;
  const sameCounts =
    search?.counts.after === counts.after && search.counts.before === counts.before;
  if (search === undefined || !sameKey || !sameCounts || gone) {
    // A live list keeps its start while trains stay in it, so asking for more trains
    // doesn't drop one that has only just left.
    const start = at ?? (gone ? cutoff + 1 : sameKey && search !== undefined ? search.start : now);
    const { earlier, later } = find(start, counts);
    search = { key: searchKey, counts, start, earlier, later };
    last.current = search;
  }
  return {
    date: melbourneParts(search.start).date,
    items: [...search.earlier, ...search.later],
    counts,
    moreEarlier: search.earlier.length >= counts.before,
    moreLater: search.later.length >= counts.after,
    showEarlier: () => {
      setCounts({ ...counts, before: counts.before + EARLIER_PAGE });
    },
    showLater: () => {
      setCounts({ ...counts, after: counts.after + page });
    },
  };
}
