// Journey search: every direct train you can board at one station and leave at another,
// in departure order, around an instant. It searches instants rather than one calendar
// day, so results flow across midnight: a trip timed 25:10 on one service day departs at
// 01:10 the next morning, and appears among that morning's departures.

import { activeServices } from "./calendar.ts";
import { addDays, dayOffset, melbourneParts, serviceInstant } from "./time.ts";
import { NO_DROPOFF, NO_PICKUP, type Timetable } from "./timetable.ts";

const MINUTE = 60_000;

/** How many service days either side of the start date a search looks at, at most. */
const MAX_DAYS = 7;

/**
 * For each station index, the indexes of every trip that stops there, in timetable
 * order, so a search reads only the trips that call at its origin.
 */
export type StationTrips = readonly (readonly number[])[];

/** One train you can catch from one station to another. */
export interface Journey {
  /** Departure from the origin and arrival at the destination, as epoch milliseconds. */
  dep: number;
  arr: number;
  /**
   * How many days after the search's Melbourne start date the departure and arrival fall:
   * 0 on the same day, 1 after midnight (shown as "+1"), and so on.
   */
  depDayOffset: number;
  arrDayOffset: number;
  /** Where the train finishes: the trip's headsign. */
  terminal: string;
  trainNo: string;
  /** Index into Timetable.trips. */
  tripIdx: number;
  /**
   * The YYYYMMDD service day the trip runs on. Train numbers repeat across days and
   * services, so this and tripIdx, not the train number, identify the trip.
   */
  serviceDate: string;
  /** Indexes into the trip's stops where you board and where you leave. */
  boardIdx: number;
  alightIdx: number;
  durationMin: number;
}

export interface SearchOptions {
  /** How many departures at or after the start instant to return. */
  after: number;
  /** How many departures before the start instant to return. */
  before: number;
}

interface SearchResult {
  /** Up to `before` departures before the start instant, the most recent last. */
  earlier: Journey[];
  /** Up to `after` departures at or after the start instant, the soonest first. */
  later: Journey[];
}

/** What the search window needs of each result: when it departs and how to break ties. */
export interface Departure {
  dep: number;
  trainNo: string;
  tripIdx: number;
}

/** A match before its day offsets are worked out, which only the returned few need. */
interface Candidate extends Departure {
  arr: number;
  serviceDate: string;
  boardIdx: number;
  alightIdx: number;
}

const latestDepartures = new WeakMap<Timetable, number>();

/** Builds the station-to-trips index a search reads. */
export function tripsByStation(timetable: Timetable): number[][] {
  const index: number[][] = timetable.stations.map(() => []);
  for (let t = 0; t < timetable.trips.length; t++) {
    for (const [station] of timetable.trips[t][5]) {
      const trips = index[station];
      // A trip that called at a station twice would otherwise be listed twice.
      if (trips.at(-1) !== t) {
        trips.push(t);
      }
    }
  }
  return index;
}

/** The latest departure time, in service minutes, of any stop in the timetable. */
function latestDeparture(timetable: Timetable): number {
  let latest = latestDepartures.get(timetable);
  if (latest === undefined) {
    latest = 0;
    for (const trip of timetable.trips) {
      for (const stop of trip[5]) {
        latest = Math.max(latest, stop[2]);
      }
    }
    latestDepartures.set(timetable, latest);
  }
  return latest;
}

const trainOrder = new Intl.Collator("en", { numeric: true });

/** Every trip on one service day that you can board at `from` and leave at `to`. */
function collect(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number,
  serviceDate: string,
): Candidate[] {
  const services = activeServices(timetable, serviceDate);
  const found: Candidate[] = [];
  if (services.size === 0) {
    return found;
  }
  const base = serviceInstant(serviceDate, 0);
  for (const tripIdx of stationTrips[from]) {
    const trip = timetable.trips[tripIdx];
    if (!services.has(trip[0])) {
      continue;
    }
    const stops = trip[5];
    // Board at the first stop at `from` that allows it and leave at the last stop at `to`
    // that allows it, so a trip that called at either station twice still gives the
    // longest valid ride.
    let boardIdx = -1;
    for (let i = 0; i < stops.length; i++) {
      if (stops[i][0] === from && (stops[i][3] & NO_PICKUP) === 0) {
        boardIdx = i;
        break;
      }
    }
    if (boardIdx < 0) {
      continue;
    }
    let alightIdx = -1;
    for (let j = stops.length - 1; j > boardIdx; j--) {
      if (stops[j][0] === to && (stops[j][3] & NO_DROPOFF) === 0) {
        alightIdx = j;
        break;
      }
    }
    if (alightIdx < 0) {
      continue;
    }
    found.push({
      dep: base + stops[boardIdx][2] * MINUTE,
      arr: base + stops[alightIdx][1] * MINUTE,
      tripIdx,
      serviceDate,
      boardIdx,
      alightIdx,
      trainNo: trip[4],
    });
  }
  return found;
}

function toJourney(timetable: Timetable, startDate: string, candidate: Candidate): Journey {
  const trip = timetable.trips[candidate.tripIdx];
  return {
    dep: candidate.dep,
    arr: candidate.arr,
    depDayOffset: dayOffset(candidate.dep, startDate),
    arrDayOffset: dayOffset(candidate.arr, startDate),
    terminal: trip[3],
    trainNo: candidate.trainNo,
    tripIdx: candidate.tripIdx,
    serviceDate: candidate.serviceDate,
    boardIdx: candidate.boardIdx,
    alightIdx: candidate.alightIdx,
    durationMin: Math.round((candidate.arr - candidate.dep) / MINUTE),
  };
}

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

/**
 * The direct trains from station `from` to station `to` (indexes into
 * Timetable.stations) departing around the instant `start`: up to `after` departing at or
 * after it and up to `before` departing earlier, searched as searchWindow describes.
 * `stationTrips` comes from tripsByStation. A search from a station to itself finds
 * nothing.
 */
export function searchJourneys(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number,
  start: number,
  options: SearchOptions,
): SearchResult {
  if (from === to) {
    return { earlier: [], later: [] };
  }
  const startDate = melbourneParts(start).date;
  const { earlier, later } = searchWindow(timetable, start, options, (serviceDate) =>
    collect(timetable, stationTrips, from, to, serviceDate),
  );
  const toJourneys = (candidates: Candidate[]) =>
    candidates.map((candidate) => toJourney(timetable, startDate, candidate));
  return { earlier: toJourneys(earlier), later: toJourneys(later) };
}
