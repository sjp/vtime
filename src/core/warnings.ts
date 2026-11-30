// What the app should warn about for a date, since it can't see live disruptions: a date
// the timetable doesn't cover, timetable data old enough that the feed may have changed
// since, and a date with far fewer trains than usual, which often means planned works
// with replacement coaches the train timetable doesn't show.

import { isDateCovered, tripsPerDay } from "./calendar.ts";
import { addDays, formatDay, weekdayOf } from "./time.ts";
import type { Timetable } from "./timetable.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How old the data can be before it may be out of date. The data is rebuilt whenever a
 * weekly check finds the feed has changed, so with a weekly feed it's normally under about
 * 14 days old; older than this means the check or the feed has stalled.
 */
const STALE_DAYS = 21;

/** A date with fewer trips than this share of its weekday's median is unusually quiet. */
const FEW_TRIPS_SHARE = 0.6;

export type Warning =
  /** The date is after the last date the data covers. */
  | { kind: "after-data"; validTo: string }
  /** The date is before the first date the data covers. */
  | { kind: "before-data"; validFrom: string }
  /** The data was built `days` whole days ago. */
  | { kind: "stale"; days: number }
  /** The date has unusually few trips. */
  | { kind: "few-trains"; date: string };

const medians = new WeakMap<Timetable, (number | undefined)[]>();

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The median number of trips on each weekday (0 is Monday) across the dates the data
 * covers, or undefined for a weekday none of them falls on. Counted once per timetable.
 */
export function medianTripsByWeekday(timetable: Timetable): (number | undefined)[] {
  let byWeekday = medians.get(timetable);
  if (byWeekday === undefined) {
    const counts: number[][] = [[], [], [], [], [], [], []];
    for (let date = timetable.validFrom; date <= timetable.validTo; date = addDays(date, 1)) {
      counts[weekdayOf(date)].push(tripsPerDay(timetable, date));
    }
    byWeekday = counts.map((list) => (list.length === 0 ? undefined : median(list)));
    medians.set(timetable, byWeekday);
  }
  return byWeekday;
}

/**
 * The warnings for viewing a YYYYMMDD date at the instant `now`, worst first: the date is
 * outside the data, the data is stale, then the date has fewer trains than usual.
 */
export function warningsFor(timetable: Timetable, date: string, now: number): Warning[] {
  const warnings: Warning[] = [];
  const covered = isDateCovered(timetable, date);
  if (date > timetable.validTo) {
    warnings.push({ kind: "after-data", validTo: timetable.validTo });
  } else if (date < timetable.validFrom) {
    warnings.push({ kind: "before-data", validFrom: timetable.validFrom });
  }
  const age = now - Date.parse(timetable.generated);
  if (age > STALE_DAYS * DAY_MS) {
    warnings.push({ kind: "stale", days: Math.floor(age / DAY_MS) });
  }
  // A date outside the data has no trips at all, which the first warning already explains.
  if (covered) {
    const usual = medianTripsByWeekday(timetable)[weekdayOf(date)];
    if (usual !== undefined && tripsPerDay(timetable, date) < usual * FEW_TRIPS_SHARE) {
      warnings.push({ kind: "few-trains", date });
    }
  }
  return warnings;
}

/**
 * Why there are no trains on a YYYYMMDD date before or after the dates the timetable
 * covers, e.g. "No timetable data after Sun 28 Feb 2027.", or undefined for a date it
 * covers.
 */
export function outsideDataText(timetable: Timetable, date: string): string | undefined {
  const withYear = (day: string) => `${formatDay(day)} ${day.slice(0, 4)}`;
  if (date > timetable.validTo) {
    return `No timetable data after ${withYear(timetable.validTo)}.`;
  }
  if (date < timetable.validFrom) {
    return `No timetable data before ${withYear(timetable.validFrom)}.`;
  }
  return undefined;
}
