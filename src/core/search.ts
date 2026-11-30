// Journey search: every direct train you can board at one station and leave at another,
// in departure order, around an instant. It is the departure board with only the trains
// that take you to the destination, so the two always agree.

import { searchBoard, type BoardRow } from "./board.ts";
import type { SearchOptions } from "./searchWindow.ts";
import type { StationTrips } from "./stationIndex.ts";
import type { Timetable } from "./timetable.ts";

export type { SearchOptions } from "./searchWindow.ts";

const MINUTE = 60_000;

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

/** A board row that takes you to the destination, as a journey. */
function toJourney({ match, ...row }: BoardRow): Journey {
  if (match.kind !== "yes") {
    throw new Error(`Train ${row.trainNo} doesn't go to the destination`);
  }
  return {
    dep: row.dep,
    arr: match.arr,
    depDayOffset: row.depDayOffset,
    arrDayOffset: match.arrDayOffset,
    terminal: row.terminal,
    trainNo: row.trainNo,
    tripIdx: row.tripIdx,
    serviceDate: row.serviceDate,
    boardIdx: row.boardIdx,
    alightIdx: match.alightIdx,
    durationMin: Math.round((match.arr - row.dep) / MINUTE),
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
  const { earlier, later } = searchBoard(timetable, stationTrips, from, to, start, options, true);
  return {
    earlier: earlier.map((row) => toJourney(row)),
    later: later.map((row) => toJourney(row)),
  };
}
