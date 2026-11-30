// Where on a trip you board and where you leave it. The journey search, the departure
// board and the stopping pattern all use these, so they always agree on a ride.

import { NO_DROPOFF, NO_PICKUP, stopFlags, stopStation, type StopTuple } from "./timetable.ts";

/**
 * The index of the stop you board at to ride from station `from`: the first stop at
 * `from` where the train picks up, or -1 if there is none.
 */
export function boardIndex(stops: readonly StopTuple[], from: number): number {
  for (let i = 0; i < stops.length; i++) {
    if (stopStation(stops[i]) === from && (stopFlags(stops[i]) & NO_PICKUP) === 0) {
      return i;
    }
  }
  return -1;
}

/**
 * The index of the stop you leave at to ride to station `to`, having boarded at stop
 * `after`: the last stop at `to` after it where the train sets down, or -1 if there is
 * none. Taking the last rather than the first gives the longest valid ride on a trip that
 * calls at `to` twice.
 */
export function alightIndex(stops: readonly StopTuple[], to: number, after: number): number {
  for (let j = stops.length - 1; j > after; j--) {
    if (stopStation(stops[j]) === to && (stopFlags(stops[j]) & NO_DROPOFF) === 0) {
      return j;
    }
  }
  return -1;
}
