// The trains between two stations, as the Trains view lists them.

import { searchJourneys, type Journey } from "../core/search.ts";
import type { StationTrips } from "../core/stationIndex.ts";
import type { Timetable } from "../core/timetable.ts";
import { useDepartures, type Departures } from "./useDepartures.ts";

/**
 * The direct trains from station `from` to station `to`, starting with `page` of them at
 * or after `at`, or now, with earlier and later ones on request.
 */
export function useJourneys(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number,
  at: number | undefined,
  now: number,
  page: number,
): Departures<Journey> {
  return useDepartures(
    `${String(from)}>${String(to)}`,
    (start, counts) => searchJourneys(timetable, stationTrips, from, to, start, counts),
    at,
    now,
    page,
  );
}
