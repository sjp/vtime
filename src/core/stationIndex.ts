// Lookups built once when the timetable loads, so searches and the station picker don't
// scan the whole timetable each time.

import { stopStation, tripStops, type Timetable } from "./timetable.ts";

/**
 * For each station index, the indexes of every trip that stops there, in timetable
 * order, so a search reads only the trips that call at its origin.
 */
export type StationTrips = readonly Uint32Array[];

export interface StationIndex {
  stationTrips: StationTrips;
  /** Station code, e.g. "SSS", to its index in Timetable.stations. */
  stationByCode: ReadonlyMap<string, number>;
}

/** Builds the lookups searches and the station picker read. */
export function buildIndex(timetable: Timetable): StationIndex {
  const stationCount = timetable.stations.length;
  // Two passes over the stops, counting then filling, so each station gets one
  // exactly-sized typed array rather than a growing list of numbers.
  const counts = new Uint32Array(stationCount);
  const last = new Int32Array(stationCount).fill(-1);
  const { trips } = timetable;
  for (let t = 0; t < trips.length; t++) {
    for (const stop of tripStops(trips[t])) {
      // A trip that called at a station twice would otherwise be listed twice.
      const station = stopStation(stop);
      if (last[station] !== t) {
        last[station] = t;
        counts[station]++;
      }
    }
  }
  const stationTrips = Array.from(counts, (count) => new Uint32Array(count));
  const filled = new Uint32Array(stationCount);
  last.fill(-1);
  for (let t = 0; t < trips.length; t++) {
    for (const stop of tripStops(trips[t])) {
      const station = stopStation(stop);
      if (last[station] !== t) {
        last[station] = t;
        stationTrips[station][filled[station]++] = t;
      }
    }
  }
  const stationByCode = new Map(timetable.stations.map((station, i) => [station.code, i]));
  return { stationTrips, stationByCode };
}
