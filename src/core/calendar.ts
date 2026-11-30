// Which services run on a service date, following GTFS calendar.txt and
// calendar_dates.txt: a service runs on the weekdays its calendar row marks, between its
// start and end dates inclusive, plus any added dates and minus any removed ones.

import { tripService, type Timetable } from "./timetable.ts";
import { weekdayOf } from "./time.ts";

/**
 * How many dates' results each timetable keeps. A search looks at the service days
 * before, of and after the chosen date, and moving between dates asks for those again,
 * so a handful covers the common pattern.
 */
const CACHE_SIZE = 8;

const activeCache = new WeakMap<Timetable, Map<string, ReadonlySet<string>>>();
const tripCounts = new WeakMap<Timetable, Map<string, number>>();

/** Whether a YYYYMMDD date lies within the dates the timetable's feed covers. */
export function isDateCovered(timetable: Timetable, date: string): boolean {
  return timetable.validFrom <= date && date <= timetable.validTo;
}

function resolveServices(timetable: Timetable, date: string): Set<string> {
  const active = new Set<string>();
  // The feed says nothing about dates outside its range, so nothing runs on them.
  if (!isDateCovered(timetable, date)) {
    return active;
  }
  const weekday = weekdayOf(date);
  for (const [id, service] of Object.entries(timetable.services)) {
    const scheduled = service.days[weekday] === "1" && service.start <= date && date <= service.end;
    if ((scheduled || service.add.includes(date)) && !service.remove.includes(date)) {
      active.add(id);
    }
  }
  return active;
}

/**
 * The service ids running on a YYYYMMDD service date. Results are cached for the last
 * few dates asked about, per timetable.
 */
export function activeServices(timetable: Timetable, date: string): ReadonlySet<string> {
  let cache = activeCache.get(timetable);
  if (cache === undefined) {
    cache = new Map();
    activeCache.set(timetable, cache);
  }
  const cached = cache.get(date);
  if (cached !== undefined) {
    // Move it to the back, so the least recently used date is first in line to go.
    cache.delete(date);
    cache.set(date, cached);
    return cached;
  }
  const active = resolveServices(timetable, date);
  cache.set(date, active);
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next();
    if (oldest.done !== true) {
      cache.delete(oldest.value);
    }
  }
  return active;
}

/** How many trips each service runs, counted once per timetable. */
function tripsPerService(timetable: Timetable): Map<string, number> {
  let counts = tripCounts.get(timetable);
  if (counts === undefined) {
    counts = new Map();
    for (const trip of timetable.trips) {
      const serviceId = tripService(trip);
      counts.set(serviceId, (counts.get(serviceId) ?? 0) + 1);
    }
    tripCounts.set(timetable, counts);
  }
  return counts;
}

/** How many trips run on a YYYYMMDD service date. */
export function tripsPerDay(timetable: Timetable, date: string): number {
  const counts = tripsPerService(timetable);
  let total = 0;
  for (const id of activeServices(timetable, date)) {
    total += counts.get(id) ?? 0;
  }
  return total;
}
