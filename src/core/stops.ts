// A trip's stopping pattern: every stop it makes, with times as instants and whether
// passengers can board and alight there.

import { activeServices } from "./calendar.ts";
import { alightIndex, boardIndex } from "./ride.ts";
import { dayOffset, serviceInstant } from "./time.ts";
import {
  NO_DROPOFF,
  NO_PICKUP,
  stopArr,
  stopDep,
  stopFlags,
  stopStation,
  tripHeadsign,
  tripRoute,
  tripService,
  tripStops,
  tripTrainNo,
  type Timetable,
} from "./timetable.ts";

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
  alightIdx?: number | undefined;
  /**
   * The YYYYMMDD date that day offsets count from: the date the user searched, so a stop
   * after midnight shows as "+1". Defaults to the trip's service date.
   */
  relativeToDate?: string;
}

/**
 * Every stop of trip `tripIdx` (an index into Timetable.trips) running on the YYYYMMDD
 * service day `serviceDate`. `fromIdx` is the stop you board at, or -1 if you don't board
 * this train; the stops before it are still listed, marked as passed.
 */
export function stoppingPattern(
  timetable: Timetable,
  tripIdx: number,
  serviceDate: string,
  fromIdx = 0,
  { alightIdx, relativeToDate = serviceDate }: PatternOptions = {},
): StoppingPattern {
  const trip = timetable.trips[tripIdx];
  const route = timetable.routes[tripRoute(trip)];
  const base = serviceInstant(serviceDate, 0);
  const stops = tripStops(trip).map((stop, i): PatternStop => {
    const arr = base + stopArr(stop) * MINUTE;
    const flags = stopFlags(stop);
    return {
      station: stopStation(stop),
      arr,
      dep: base + stopDep(stop) * MINUTE,
      dayOffset: dayOffset(arr, relativeToDate),
      pickup: (flags & NO_PICKUP) === 0,
      dropOff: (flags & NO_DROPOFF) === 0,
      isBoard: i === fromIdx,
      isAlight: i === alightIdx,
      passed: i < fromIdx,
    };
  });
  return {
    terminal: tripHeadsign(trip),
    trainNo: tripTrainNo(trip),
    routeName: route.name,
    line: timetable.lines[route.line],
    stops,
  };
}

/**
 * The index into Timetable.trips of the trip with train number `trainNo` running on the
 * YYYYMMDD service day `serviceDate`, or undefined if no such train runs that day. A
 * train number names at most one trip a day, which the timetable build checks.
 */
export function findTrip(
  timetable: Timetable,
  serviceDate: string,
  trainNo: string,
): number | undefined {
  const active = activeServices(timetable, serviceDate);
  const found = timetable.trips.findIndex(
    (trip) => tripTrainNo(trip) === trainNo && active.has(tripService(trip)),
  );
  return found === -1 ? undefined : found;
}

/**
 * Where on trip `tripIdx` you'd ride from station `from` to station `to` (indexes into
 * Timetable.stations, either undefined when not chosen), as indexes into the trip's stops.
 * `boardIdx` is -1 unless the train picks up at `from`. `alightIdx` is set only where the
 * train sets down at `to` after the stop you board at, so never when you don't board. The
 * stops are chosen as the journey search and departure board choose them.
 */
export function rideOn(
  timetable: Timetable,
  tripIdx: number,
  from: number | undefined,
  to: number | undefined,
): { boardIdx: number; alightIdx?: number } {
  const stops = tripStops(timetable.trips[tripIdx]);
  const boardIdx = from === undefined ? -1 : boardIndex(stops, from);
  const alightIdx = boardIdx < 0 || to === undefined ? -1 : alightIndex(stops, to, boardIdx);
  return alightIdx < 0 ? { boardIdx } : { boardIdx, alightIdx };
}
