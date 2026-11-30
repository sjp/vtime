// Journey search: every direct train you can board at one station and leave at another,
// in departure order, around an instant. It searches instants rather than one calendar
// day, so results flow across midnight: a trip timed 25:10 on one service day departs at
// 01:10 the next morning, and appears among that morning's departures.

import { activeServices } from "./calendar.ts";
import type { StationTrips } from "./stationIndex.ts";
import { searchWindow, type Departure, type SearchOptions } from "./searchWindow.ts";
import { dayOffset, melbourneParts, serviceInstant } from "./time.ts";
import { NO_DROPOFF, NO_PICKUP, type Timetable } from "./timetable.ts";

const MINUTE = 60_000;

export type { SearchOptions } from "./searchWindow.ts";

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

interface SearchResult {
  /** Up to `before` departures before the start instant, the most recent last. */
  earlier: Journey[];
  /** Up to `after` departures at or after the start instant, the soonest first. */
  later: Journey[];
}

/** A match before its day offsets are worked out, which only the returned few need. */
interface Candidate extends Departure {
  arr: number;
  serviceDate: string;
  boardIdx: number;
  alightIdx: number;
}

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

/**
 * The direct trains from station `from` to station `to` (indexes into
 * Timetable.stations) departing around the instant `start`: up to `after` departing at or
 * after it and up to `before` departing earlier, searched as searchWindow describes.
 * `stationTrips` comes from buildIndex. A search from a station to itself finds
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
