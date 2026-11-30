// Every date and time conversion in the app. Timetable logic works in Melbourne time
// whatever the device's time zone, so nothing else may read local time from a Date (no
// getHours, no toLocaleTimeString): a lint rule in .oxlintrc.json makes this the only
// module allowed to. Keep it free of imports so Node can run it from scripts/.
//
// A service date is a GTFS service day, "YYYYMMDD". Service minutes count from that day's
// "noon minus 12 hours" (GTFS's definition), which is midnight except on daylight saving
// change days. An instant is epoch milliseconds.

const ZONE = "Australia/Melbourne";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const melbourneFormat = new Intl.DateTimeFormat("en-AU", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** The Melbourne wall-clock time at an instant, to the second. */
function wallTime(instant: number): WallTime {
  const parts = new Map<string, string>();
  for (const part of melbourneFormat.formatToParts(instant)) {
    parts.set(part.type, part.value);
  }
  const field = (type: string) => Number(parts.get(type));
  return {
    year: field("year"),
    month: field("month"),
    day: field("day"),
    hour: field("hour"),
    minute: field("minute"),
    second: field("second"),
  };
}

/** Melbourne's offset from UTC at an instant, in milliseconds (10 or 11 hours). */
function offsetAt(instant: number): number {
  const wall = wallTime(instant);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}${pad2(month)}${pad2(day)}`;
}

/** A YYYYMMDD date as days since the epoch. */
function dayNumber(date: string): number {
  if (!/^\d{8}$/.test(date)) {
    throw new RangeError(`Not a YYYYMMDD date: ${date}`);
  }
  const ms = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(4, 6)) - 1,
    Number(date.slice(6)),
  );
  return Math.round(ms / DAY);
}

function fromDayNumber(days: number): string {
  const utc = new Date(days * DAY);
  return formatDate(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/**
 * The instant a Melbourne wall-clock time occurs. A time that doesn't exist, because the
 * clocks jump forward over it, moves forward by the size of the jump (02:30 becomes
 * 03:30). A time that happens twice, because the clocks go back over it, resolves to the
 * earlier of the two.
 */
function melbourneInstant(year: number, month: number, day: number, minutes: number): number {
  const wall = Date.UTC(year, month - 1, day) + minutes * MINUTE;
  // The offsets a day either side are the ones in force before and after any change.
  const before = offsetAt(wall - DAY);
  const after = offsetAt(wall + DAY);
  const early = wall - before;
  if (offsetAt(early) === before) {
    return early;
  }
  const late = wall - after;
  if (offsetAt(late) === after) {
    return late;
  }
  // In the gap: read the wall time with the offset from before the jump.
  return early;
}

/** The Melbourne service date, minutes since local midnight, and weekday at an instant. */
export function melbourneParts(instant: number): {
  date: string;
  minutes: number;
  weekday: number;
} {
  const wall = wallTime(instant);
  const date = formatDate(wall.year, wall.month, wall.day);
  return { date, minutes: wall.hour * 60 + wall.minute, weekday: weekdayOf(date) };
}

/** The YYYYMMDD date n days after (or before, if negative) a YYYYMMDD date. */
export function addDays(date: string, n: number): string {
  return fromDayNumber(dayNumber(date) + n);
}

/** The weekday of a YYYYMMDD date: 0 is Monday and 6 is Sunday, as in GTFS calendar.txt. */
export function weekdayOf(date: string): number {
  // The epoch, day 0, was a Thursday.
  return (((dayNumber(date) + 3) % 7) + 7) % 7;
}

/**
 * The instant of a trip time: service minutes on a service date. Minutes count from the
 * service day's noon minus 12 hours, so on the day daylight saving ends (when noon is
 * AEST) minute 0 is 01:00 AEDT, and on the day it starts (when noon is AEDT) minute 0 is
 * 23:00 AEST the evening before.
 */
export function serviceInstant(date: string, minutes: number): number {
  const day = dayNumber(date);
  const utc = new Date(day * DAY);
  const noon = melbourneInstant(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(), 720);
  return noon - 12 * HOUR + minutes * MINUTE;
}

/** The Melbourne time of an instant on a 24-hour clock, e.g. "20:35". */
export function formatClock(instant: number): string {
  const { minutes } = melbourneParts(instant);
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A YYYYMMDD date as a short weekday, day and month, e.g. "Tue 1 Dec". */
export function formatDay(date: string): string {
  const day = Number(date.slice(6));
  return `${WEEKDAYS[weekdayOf(date)]} ${String(day)} ${MONTHS[Number(date.slice(4, 6)) - 1]}`;
}

/**
 * How many days after a YYYYMMDD date the Melbourne date of an instant is: 0 on the same
 * day, 1 the day after (shown as "+1" on arrivals after midnight), and so on.
 */
export function dayOffset(instant: number, relativeToDate: string): number {
  return dayNumber(melbourneParts(instant).date) - dayNumber(relativeToDate);
}

/**
 * The time until a departure, from the difference between two instants: "departed" once
 * it's past, "now" under a minute away, then "in 12 min" and "in 1 h 05". Partial minutes
 * round down, as on a departure board.
 */
export function formatCountdown(ms: number): string {
  if (ms < 0) {
    return "departed";
  }
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 1) {
    return "now";
  }
  if (minutes < 60) {
    return `in ${String(minutes)} min`;
  }
  return `in ${String(Math.floor(minutes / 60))} h ${pad2(minutes % 60)}`;
}

/**
 * The instant of a Melbourne date and time written "YYYY-MM-DDTHH:MM", as in the `at` URL
 * parameter and a datetime-local input, or undefined if it isn't one. Seconds are
 * accepted and ignored. A time skipped by daylight saving moves forward by an hour; a
 * time that happens twice resolves to the earlier one.
 */
export function parseLocalDateTime(text: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,3})?)?$/.exec(text);
  if (match === null) {
    return undefined;
  }
  const [year, month, day, hour, minute] = [1, 2, 3, 4, 5].map((group) => Number(match[group]));
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return undefined;
  }
  return melbourneInstant(year, month, day, hour * 60 + minute);
}

/**
 * The Melbourne date and time of an instant written "YYYY-MM-DDTHH:MM", the form
 * parseLocalDateTime reads, as in the `at` URL parameter and a datetime-local input.
 * Seconds are dropped.
 */
export function formatLocalDateTime(instant: number): string {
  const wall = wallTime(instant);
  return `${String(wall.year).padStart(4, "0")}-${pad2(wall.month)}-${pad2(wall.day)}T${pad2(wall.hour)}:${pad2(wall.minute)}`;
}

/**
 * Whether the device's own time zone is Melbourne's. The app labels times "Melbourne time"
 * only when it isn't, as times shown in another zone's terms would otherwise mislead.
 */
export function isDeviceInMelbourneZone(): boolean {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone === ZONE || zone === "Australia/Victoria";
}
