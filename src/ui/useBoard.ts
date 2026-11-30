// Every train leaving a station, as the Board view lists them.

import { searchBoard, type BoardRow } from "../core/board.ts";
import type { StationTrips } from "../core/stationIndex.ts";
import type { Timetable } from "../core/timetable.ts";
import { useDepartures, type Departures } from "./useDepartures.ts";

/**
 * Every train leaving station `from`, each marked against the destination `to` if there
 * is one, starting with `page` of them at or after `at`, or now, with earlier and later
 * ones on request. With `onlyTo`, only the trains that go to `to` are listed.
 */
export function useBoard(
  timetable: Timetable,
  stationTrips: StationTrips,
  from: number,
  to: number | undefined,
  onlyTo: boolean,
  at: number | undefined,
  now: number,
  page: number,
): Departures<BoardRow> {
  return useDepartures(
    `${String(from)}>${String(to)}${onlyTo ? " only" : ""}`,
    (start, counts) => searchBoard(timetable, stationTrips, from, to, start, counts, onlyTo),
    at,
    now,
    page,
  );
}
