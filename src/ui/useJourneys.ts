// The trains between two stations around now or a chosen time, as the Trains view lists
// them. The search runs again only when the stations, the time or the number of trains
// asked for changes, or when a departed train has to leave the list, not on every tick of
// the clock.

import { useRef } from "preact/hooks";
import { searchJourneys, type Journey, type SearchOptions } from "../core/search.ts";
import type { StationTrips } from "../core/stationIndex.ts";
import { melbourneParts } from "../core/time.ts";
import type { Timetable } from "../core/timetable.ts";

/** How long a train that has left stays at the top of a live list, marked departed. */
const DEPARTED_MS = 2 * 60_000;

interface JourneyList {
  /** The Melbourne date the journeys' day offsets count from. */
  date: string;
  /** Trains before the search's start, then those at or after it, in departure order. */
  journeys: Journey[];
  /** Whether a search for more trains before or after these could find any. */
  moreEarlier: boolean;
  moreLater: boolean;
}

interface Search {
  /** The stations and time searched, which a new search starts from scratch for. */
  pair: string;
  counts: SearchOptions;
  start: number;
  earlier: Journey[];
  later: Journey[];
}

/**
 * The direct trains from station `from` to station `to`, `counts.before` of them before
 * and `counts.after` at or after `at`, or, when `at` is undefined, now. Live, a train
 * that left up to two minutes ago stays in the list, to be marked departed; after that
 * it drops out and the search moves on past it, keeping as many trains in the list.
 */
export function useJourneys(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number,
  at: number | undefined,
  now: number,
  counts: SearchOptions,
): JourneyList {
  const last = useRef<Search | undefined>(undefined);
  const pair = `${String(from)}>${String(to)}@${at === undefined ? "now" : String(at)}`;
  const cutoff = now - DEPARTED_MS;
  let search = last.current;
  const samePair = search?.pair === pair;
  const gone = at === undefined && samePair && search?.later.some((j) => j.dep <= cutoff) === true;
  const sameCounts =
    search?.counts.after === counts.after && search.counts.before === counts.before;
  if (search === undefined || !samePair || !sameCounts || gone) {
    // A live list keeps its start while trains stay in it, so asking for more trains
    // doesn't drop one that has only just left.
    const start = at ?? (gone ? cutoff + 1 : samePair && search !== undefined ? search.start : now);
    const { earlier, later } = searchJourneys(timetable, stationTrips, from, to, start, counts);
    search = { pair, counts, start, earlier, later };
    last.current = search;
  }
  return {
    date: melbourneParts(search.start).date,
    journeys: [...search.earlier, ...search.later],
    moreEarlier: search.earlier.length >= counts.before,
    moreLater: search.later.length >= counts.after,
  };
}
