// A trip's stopping pattern: every stop it makes, with times as instants and whether
// passengers can board and alight there.

import { dayOffset, serviceInstant } from "./time.ts";
import { NO_DROPOFF, NO_PICKUP, type Timetable } from "./timetable.ts";

const MINUTE = 60_000;

interface PatternStop {
  /** Index into Timetable.stations. */
  station: number;
  /** Arrival and departure as epoch milliseconds. */
  arr: number;
  dep: number;
  /** How many days after the reference date the train arrives here. */
  dayOffset: number;
  /** False where passengers can't board, shown as "set down only". */
  pickup: boolean;
  /** False where passengers can't alight, shown as "pick up only". */
  dropOff: boolean;
  /** Whether this is the stop you board at, or the one you leave at. */
  isBoard: boolean;
  isAlight: boolean;
  /** Whether the train calls here before the stop you board at, so the UI can fold it away. */
  passed: boolean;
}

interface StoppingPattern {
  /** Where the train finishes: the trip's headsign. */
  terminal: string;
  trainNo: string;
  /** The GTFS route name, e.g. "Warrnambool - Melbourne via Colac & Geelong". */
  routeName: string;
  /** The line group, e.g. "Geelong". */
  line: string;
  stops: PatternStop[];
}

interface PatternOptions {
  /** Index into the trip's stops where you leave, if there is one. */
  alightIdx?: number;
  /**
   * The YYYYMMDD date that day offsets count from: the date the user searched, so a stop
   * after midnight shows as "+1". Defaults to the trip's service date.
   */
  relativeToDate?: string;
}

/**
 * Every stop of trip `tripIdx` (an index into Timetable.trips) running on the YYYYMMDD
 * service day `serviceDate`. `fromIdx` is the stop you board at; the stops before it are
 * still listed, marked as passed.
 */
export function stoppingPattern(
  timetable: Timetable,
  tripIdx: number,
  serviceDate: string,
  fromIdx = 0,
  { alightIdx, relativeToDate = serviceDate }: PatternOptions = {},
): StoppingPattern {
  const [, routeIdx, , headsign, trainNo, tripStops] = timetable.trips[tripIdx];
  const route = timetable.routes[routeIdx];
  const base = serviceInstant(serviceDate, 0);
  const stops = tripStops.map(([station, arrMin, depMin, flags], i): PatternStop => {
    const arr = base + arrMin * MINUTE;
    return {
      station,
      arr,
      dep: base + depMin * MINUTE,
      dayOffset: dayOffset(arr, relativeToDate),
      pickup: (flags & NO_PICKUP) === 0,
      dropOff: (flags & NO_DROPOFF) === 0,
      isBoard: i === fromIdx,
      isAlight: i === alightIdx,
      passed: i < fromIdx,
    };
  });
  return {
    terminal: headsign,
    trainNo,
    routeName: route.name,
    line: timetable.lines[route.line],
    stops,
  };
}
