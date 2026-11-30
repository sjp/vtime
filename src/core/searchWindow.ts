// The search window shared by the journey search and the departure board. It searches
// instants rather than one calendar day, so results flow across midnight: a trip timed
// 25:10 on one service day departs at 01:10 the next morning, and appears among that
// morning's departures.

import { addDays, melbourneParts, serviceInstant } from "./time.ts";
import { stopDep, tripStops, type Timetable } from "./timetable.ts";

/** How many service days either side of the start date a search looks at, at most. */
const MAX_DAYS = 7;

export interface SearchOptions {
  /** How many departures at or after the start instant to return. */
  after: number;
  /** How many departures before the start instant to return. */
  before: number;
}

/** What the search window needs of each result: when it departs and how to break ties. */
export interface Departure {
  dep: number;
  trainNo: string;
  tripIdx: number;
}

const latestDepartures = new WeakMap<Timetable, number>();

/** The latest departure time, in service minutes, of any stop in the timetable. */
function latestDeparture(timetable: Timetable): number {
  let latest = latestDepartures.get(timetable);
  if (latest === undefined) {
    latest = 0;
    for (const trip of timetable.trips) {
      for (const stop of tripStops(trip)) {
        latest = Math.max(latest, stopDep(stop));
      }
    }
    latestDepartures.set(timetable, latest);
  }
  return latest;
}

const trainOrder = new Intl.Collator("en", { numeric: true });

/** Departure order, then train number, then timetable order, so ties sort the same way every time. */
function compareDepartures(a: Departure, b: Departure): number {
  return a.dep - b.dep || trainOrder.compare(a.trainNo, b.trainNo) || a.tripIdx - b.tripIdx;
}

/**
 * Up to `after` departures at or after the instant `start` and up to `before` departing
 * earlier, gathered by calling `collectDay` for one service day at a time. It starts with
 * the service days of and before start's Melbourne date, then looks further ahead or
 * back, a day at a time and no more than a week, until it has enough results or runs off
 * the end of the feed. Both lists are in departure order.
 */
export function searchWindow<T extends Departure>(
  timetable: Timetable,
  start: number,
  options: SearchOptions,
  collectDay: (serviceDate: string) => T[],
): { earlier: T[]; later: T[] } {
  const { after, before } = options;
  const startDate = melbourneParts(start).date;
  const earlier: T[] = [];
  const later: T[] = [];
  const add = (serviceDate: string) => {
    for (const found of collectDay(serviceDate)) {
      (found.dep < start ? earlier : later).push(found);
    }
  };

  let first = addDays(startDate, -1);
  let last = startDate;
  add(first);
  add(last);

  // Every trip on a later service day departs at or after that day's minute 0, so once
  // the after-th result departs before the next day's minute 0, no later day can add to
  // or reorder the results.
  const lastDay = addDays(startDate, MAX_DAYS);
  for (;;) {
    later.sort(compareDepartures);
    const next = addDays(last, 1);
    const settled =
      after <= 0 || (later.length >= after && later[after - 1].dep < serviceInstant(next, 0));
    if (settled || next > lastDay || next > timetable.validTo) {
      break;
    }
    last = next;
    add(last);
  }

  // Likewise every trip on an earlier service day departs no later than that day's
  // latest departure time in the whole timetable.
  const latest = latestDeparture(timetable);
  const firstDay = addDays(startDate, -MAX_DAYS);
  for (;;) {
    earlier.sort(compareDepartures);
    const previous = addDays(first, -1);
    const settled =
      before <= 0 ||
      (earlier.length >= before &&
        earlier[earlier.length - before].dep > serviceInstant(previous, latest));
    if (settled || previous < firstDay || previous < timetable.validFrom) {
      break;
    }
    first = previous;
    add(first);
  }

  return {
    earlier: before > 0 ? earlier.slice(-before) : [],
    later: later.slice(0, Math.max(after, 0)),
  };
}
