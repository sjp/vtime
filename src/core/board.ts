// Departure board search: every train leaving one station around an instant, the way a
// station's departure board lists them, each marked with whether it gets you to a chosen
// destination and, if not, why not.

import { searchWindow, type Departure, type SearchOptions } from "./searchWindow.ts";
import type { StationTrips } from "./stationIndex.ts";
import { activeServices } from "./calendar.ts";
import { dayOffset, melbourneParts, serviceInstant } from "./time.ts";
import { NO_DROPOFF, NO_PICKUP, type Timetable } from "./timetable.ts";

const MINUTE = 60_000;

/** Whether, and why, a departure does or doesn't take you to the destination. */
type BoardMatch =
  /** No destination was chosen. */
  | { kind: "none" }
  /** The train sets down at the destination: at `arr`, the trip's stop `alightIdx`. */
  | { kind: "yes"; arr: number; arrDayOffset: number; alightIdx: number }
  /** The train doesn't call at the destination. */
  | { kind: "no-stop" }
  /** The train calls at the destination later, but only to pick passengers up. */
  | { kind: "set-down-restricted" }
  /**
   * The train calls at the destination before this station, or runs the opposite way to
   * the trains that do go there.
   */
  | { kind: "wrong-way" };

/** One departure on the board. */
export interface BoardRow {
  /** Departure as epoch milliseconds, and how many days after the search's Melbourne start date it falls. */
  dep: number;
  depDayOffset: number;
  /** Where the train finishes: the trip's headsign. */
  terminal: string;
  trainNo: string;
  /** Index into Timetable.trips. */
  tripIdx: number;
  /** The YYYYMMDD service day the trip runs on; with tripIdx, it identifies the trip. */
  serviceDate: string;
  /** Index into the trip's stops where you board. */
  boardIdx: number;
  match: BoardMatch;
}

interface BoardResult {
  /** Up to `before` departures before the start instant, the most recent last. */
  earlier: BoardRow[];
  /** Up to `after` departures at or after the start instant, the soonest first. */
  later: BoardRow[];
}

/** A departure before its day offsets are worked out, which only the returned few need. */
interface BoardCandidate extends Departure {
  serviceDate: string;
  boardIdx: number;
  /** For a "yes" match, the arrival instant and stop index at the destination. */
  arr: number;
  alightIdx: number;
  kind: BoardMatch["kind"];
}

/**
 * The directions (GTFS direction_id) of the trips, on any day, that you can ride from
 * `from` to `to`. A trip running the other way is heading away from the destination.
 */
function directionsBetween(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number,
): Set<number> {
  const directions = new Set<number>();
  for (const tripIdx of stationTrips[from]) {
    const trip = timetable.trips[tripIdx];
    const stops = trip[5];
    const boardIdx = stops.findIndex(
      ([station, , , flags]) => station === from && (flags & NO_PICKUP) === 0,
    );
    if (boardIdx < 0) {
      continue;
    }
    for (let j = boardIdx + 1; j < stops.length; j++) {
      if (stops[j][0] === to && (stops[j][3] & NO_DROPOFF) === 0) {
        directions.add(trip[2]);
        break;
      }
    }
  }
  return directions;
}

/** How a trip boarded at stop `boardIdx` relates to the destination `to`. */
function classify(
  timetable: Timetable,
  tripIdx: number,
  boardIdx: number,
  to: number | undefined,
  directions: ReadonlySet<number>,
): { kind: BoardMatch["kind"]; alightIdx: number } {
  if (to === undefined) {
    return { kind: "none", alightIdx: -1 };
  }
  const trip = timetable.trips[tripIdx];
  const stops = trip[5];
  let restricted = false;
  // Leave at the last stop at `to` that allows it, as the journey search does.
  for (let j = stops.length - 1; j > boardIdx; j--) {
    if (stops[j][0] === to) {
      if ((stops[j][3] & NO_DROPOFF) === 0) {
        return { kind: "yes", alightIdx: j };
      }
      restricted = true;
    }
  }
  if (restricted) {
    return { kind: "set-down-restricted", alightIdx: -1 };
  }
  for (let j = 0; j < boardIdx; j++) {
    if (stops[j][0] === to) {
      return { kind: "wrong-way", alightIdx: -1 };
    }
  }
  // Only when every train that goes there runs one way can the direction say anything.
  if (directions.size === 1 && !directions.has(trip[2])) {
    return { kind: "wrong-way", alightIdx: -1 };
  }
  return { kind: "no-stop", alightIdx: -1 };
}

/** Every trip on one service day that you can board at `from` and ride on from there. */
function collect(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number | undefined,
  directions: ReadonlySet<number>,
  serviceDate: string,
  onlyTo: boolean,
): BoardCandidate[] {
  const services = activeServices(timetable, serviceDate);
  const found: BoardCandidate[] = [];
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
    const boardIdx = stops.findIndex(
      ([station, , , flags]) => station === from && (flags & NO_PICKUP) === 0,
    );
    // A train that ends here isn't a departure.
    if (boardIdx < 0 || boardIdx === stops.length - 1) {
      continue;
    }
    const { kind, alightIdx } = classify(timetable, tripIdx, boardIdx, to, directions);
    if (onlyTo && kind !== "yes") {
      continue;
    }
    found.push({
      dep: base + stops[boardIdx][2] * MINUTE,
      arr: alightIdx < 0 ? 0 : base + stops[alightIdx][1] * MINUTE,
      tripIdx,
      serviceDate,
      boardIdx,
      alightIdx,
      trainNo: trip[4],
      kind,
    });
  }
  return found;
}

function toRow(timetable: Timetable, startDate: string, candidate: BoardCandidate): BoardRow {
  const match: BoardMatch =
    candidate.kind === "yes"
      ? {
          kind: "yes",
          arr: candidate.arr,
          arrDayOffset: dayOffset(candidate.arr, startDate),
          alightIdx: candidate.alightIdx,
        }
      : { kind: candidate.kind };
  return {
    dep: candidate.dep,
    depDayOffset: dayOffset(candidate.dep, startDate),
    terminal: timetable.trips[candidate.tripIdx][3],
    trainNo: candidate.trainNo,
    tripIdx: candidate.tripIdx,
    serviceDate: candidate.serviceDate,
    boardIdx: candidate.boardIdx,
    match,
  };
}

/**
 * Every train departing station `from` (an index into Timetable.stations) around the
 * instant `start`, as a departure board lists them: up to `after` at or after it and up to
 * `before` earlier, in departure order, then train number. A train counts as a departure
 * if it picks up at `from` and has a later stop. With a destination `to`, each row says
 * whether the train takes you there; without one, every row's match is "none". With
 * `onlyTo`, the board lists only the trains that take you to `to`, counting only those
 * towards `after` and `before`. `stationTrips` comes from buildIndex.
 */
export function searchBoard(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number | undefined,
  start: number,
  options: SearchOptions,
  onlyTo = false,
): BoardResult {
  const startDate = melbourneParts(start).date;
  const directions =
    to === undefined ? new Set<number>() : directionsBetween(timetable, stationTrips, from, to);
  const { earlier, later } = searchWindow(timetable, start, options, (serviceDate) =>
    collect(timetable, stationTrips, from, to, directions, serviceDate, onlyTo),
  );
  const toRows = (candidates: BoardCandidate[]) =>
    candidates.map((candidate) => toRow(timetable, startDate, candidate));
  return { earlier: toRows(earlier), later: toRows(later) };
}
