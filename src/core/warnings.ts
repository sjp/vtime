// What the app should warn about for a date, since it can't see live disruptions: a date
// the timetable doesn't cover, timetable data from a feed old enough and close enough to
// its end that a newer one has probably been published, and a date with far fewer trains
// than usual, which often means planned works with replacement coaches the train
// timetable doesn't show.

import { isDateCovered, tripsPerDay } from "./calendar.ts";
import { addDays, formatDay, melbourneParts, weekdayOf } from "./time.ts";
import type { Timetable } from "./timetable.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long ago the feed can have last changed before the data may be out of date. The
 * feed usually changes about weekly, and a weekly check rebuilds the data whenever it
 * does, so a feed older than this has either stalled or simply not needed changing.
 */
const STALE_DAYS = 21;

/**
 * An old feed is only called out of date once the data effectively ends within this many
 * days. A feed that still covers the weeks ahead is most likely unchanged because nothing
 * changed, as over the holidays, since the weekly check would have picked up a newer one;
 * a feed running out without being replaced means the feed or the check has stalled.
 */
const STALE_WITHIN_DAYS = 14;

/** A date with fewer trips than this share of its weekday's median is unusually quiet. */
const FEW_TRIPS_SHARE = 0.6;

/**
 * How many weeks from the first covered date the medians are taken over. A fixed window
 * from the start of the data, rather than every covered date, keeps one service that runs
 * long after the rest from filling the medians with near-empty dates, and starting it at
 * the data rather than the build date means the same data always gives the same medians.
 */
const MEDIAN_WEEKS = 8;

/**
 * Dates in the median window with fewer trips than this share of the window's busiest
 * date are left out of the medians: they're the near-empty dates of a service running on
 * after the rest, not usual days.
 */
const MEDIAN_FLOOR_SHARE = 0.1;

/**
 * The data effectively ends on the last date with at least this share of its weekday's
 * median trips, so a lone service running long after the rest doesn't hide the dates the
 * timetable mostly no longer covers.
 */
const EFFECTIVE_END_SHARE = 0.25;

export type Warning =
  /**
   * The date is after `lastDate`, the last date the data effectively covers: the last date
   * with a usual share of trips, even if a lone service runs on after it.
   */
  | { kind: "after-data"; lastDate: string }
  /** The date is before the first date the data covers. */
  | { kind: "before-data"; validFrom: string }
  /**
   * The feed the data was built from last changed `days` whole days ago, and the data
   * effectively ends within two weeks.
   */
  | { kind: "stale"; days: number }
  /** The date has unusually few trips. */
  | { kind: "few-trains"; date: string };

interface Baseline {
  /** The median trips on each weekday (0 is Monday), or undefined for none. */
  medians: (number | undefined)[];
  /** The last date the data effectively covers. */
  lastDate: string;
}

const baselines = new WeakMap<Timetable, Baseline>();

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function baseline(timetable: Timetable): Baseline {
  let found = baselines.get(timetable);
  if (found === undefined) {
    const { validFrom, validTo } = timetable;
    const windowEnd = addDays(validFrom, MEDIAN_WEEKS * 7 - 1);
    const counts = new Map<string, number>();
    for (let date = validFrom; date <= validTo; date = addDays(date, 1)) {
      counts.set(date, tripsPerDay(timetable, date));
    }
    const inWindow = [...counts].filter(([date]) => date <= windowEnd);
    const floor = Math.max(0, ...inWindow.map(([, count]) => count)) * MEDIAN_FLOOR_SHARE;
    const byWeekday: number[][] = [[], [], [], [], [], [], []];
    for (const [date, count] of inWindow) {
      if (count >= floor) {
        byWeekday[weekdayOf(date)].push(count);
      }
    }
    const medians = byWeekday.map((list) => (list.length === 0 ? undefined : median(list)));
    // Dates are inserted in order, so the last one that qualifies is the effective end.
    let lastDate = validTo;
    for (const [date, count] of counts) {
      if (count > 0 && count >= (medians[weekdayOf(date)] ?? 0) * EFFECTIVE_END_SHARE) {
        lastDate = date;
      }
    }
    found = { medians, lastDate };
    baselines.set(timetable, found);
  }
  return found;
}

/**
 * The median number of trips on each weekday (0 is Monday) over the first eight weeks
 * the data covers, leaving out near-empty dates, or undefined for a weekday none of them
 * falls on. Counted once per timetable.
 */
export function medianTripsByWeekday(timetable: Timetable): (number | undefined)[] {
  return baseline(timetable).medians;
}

/**
 * The last YYYYMMDD date the data effectively covers: the last date with at least a
 * quarter of its weekday's median trips. It's `validTo` unless a lone service runs on long
 * after the rest; the date picker still allows dates up to `validTo`.
 */
export function effectiveLastDate(timetable: Timetable): string {
  return baseline(timetable).lastDate;
}

/**
 * When the feed the data was built from last changed: its Last-Modified header, or the
 * build time when the feed didn't send one.
 */
function feedTime(timetable: Timetable): number {
  const modified = Date.parse(timetable.feed.lastModified);
  return Number.isNaN(modified) ? Date.parse(timetable.generated) : modified;
}

/**
 * The warnings for viewing a YYYYMMDD date at the instant `now`, worst first: the date is
 * outside the data, the data is stale, then the date has fewer trains than usual.
 */
export function warningsFor(timetable: Timetable, date: string, now: number): Warning[] {
  const warnings: Warning[] = [];
  const lastDate = effectiveLastDate(timetable);
  const covered = isDateCovered(timetable, date) && date <= lastDate;
  if (date > lastDate) {
    warnings.push({ kind: "after-data", lastDate });
  } else if (date < timetable.validFrom) {
    warnings.push({ kind: "before-data", validFrom: timetable.validFrom });
  }
  const age = now - feedTime(timetable);
  const endingSoon = lastDate < addDays(melbourneParts(now).date, STALE_WITHIN_DAYS);
  if (age > STALE_DAYS * DAY_MS && endingSoon) {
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

/** "No timetable data after Sun 28 Feb 2027." for a YYYYMMDD date, or "before" it. */
export function noDataText(side: "after" | "before", date: string): string {
  return `No timetable data ${side} ${formatDay(date)} ${date.slice(0, 4)}.`;
}

/**
 * Why there are no trains on a YYYYMMDD date before or after the dates the timetable
 * covers, e.g. "No timetable data after Sun 28 Feb 2027.", or undefined for a date it
 * covers.
 */
export function outsideDataText(timetable: Timetable, date: string): string | undefined {
  if (date > timetable.validTo) {
    return noDataText("after", timetable.validTo);
  }
  if (date < timetable.validFrom) {
    return noDataText("before", timetable.validFrom);
  }
  return undefined;
}
