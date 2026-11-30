// Checks a freshly built timetable before it is written, so a broken or truncated feed
// never replaces a good timetable.

import { NO_PICKUP, parseTimetable, type Service, type Timetable } from "../src/core/timetable.ts";

export interface Limits {
  minTrips: number;
  minStations: number;
  /** The build date, YYYYMMDD. */
  today: string;
  /** How many days from `today` (inclusive) the calendar must cover. */
  minDays: number;
  /** Station codes that must exist and have a departure within `canaryDays` of `today`. */
  canaries: string[];
  canaryDays: number;
}

export const DEFAULT_LIMITS = {
  minTrips: 5000,
  minStations: 100,
  // Today and the next 14 days.
  minDays: 15,
  // Southern Cross and the main line towns. Ballarat's code in the feed is BAT-V.
  canaries: ["SSS", "GEL", "BAT-V", "BGO", "TRN"],
  canaryDays: 7,
} as const satisfies Omit<Limits, "today">;

/** The date `days` after `day` (YYYYMMDD). Pure calendar arithmetic, with no time zone. */
function addDays(day: string, days: number): string {
  const time = Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(4, 6)) - 1,
    Number(day.slice(6, 8)) + days,
  );
  return new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
}

/** Whether a service runs on `day` (YYYYMMDD). */
export function runsOn(service: Service, day: string): boolean {
  if (service.remove.includes(day)) {
    return false;
  }
  if (service.add.includes(day)) {
    return true;
  }
  const time = Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(4, 6)) - 1,
    Number(day.slice(6, 8)),
  );
  // getUTCDay counts from Sunday; `days` starts on Monday.
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  return service.start <= day && day <= service.end && service.days[weekday] === "1";
}

/**
 * Each train number that more than one trip uses on the same service day. The app links
 * to a trip by its service date and train number, so that pair must name one trip.
 */
function repeatedTrainNumbers(timetable: Timetable, services: Map<string, Service>): string[] {
  const byNumber = new Map<string, Service[]>();
  for (const [serviceId, , , , trainNo] of timetable.trips) {
    const service = services.get(serviceId);
    if (service !== undefined) {
      byNumber.set(trainNo, [...(byNumber.get(trainNo) ?? []), service]);
    }
  }
  const problems: string[] = [];
  for (let day = timetable.validFrom; day <= timetable.validTo; day = addDays(day, 1)) {
    for (const [trainNo, numbered] of byNumber) {
      if (numbered.length > 1 && numbered.filter((service) => runsOn(service, day)).length > 1) {
        problems.push(`Train ${trainNo} runs more than once on ${day}`);
      }
    }
  }
  return problems;
}

/** Returns a description of every failed check, or an empty list if all pass. */
export function sanityCheck(timetable: Timetable, limits: Limits): string[] {
  const problems: string[] = [];
  if (timetable.trips.length < limits.minTrips) {
    problems.push(
      `Only ${String(timetable.trips.length)} trips (at least ${String(limits.minTrips)} expected)`,
    );
  }
  if (timetable.stations.length < limits.minStations) {
    problems.push(
      `Only ${String(timetable.stations.length)} stations (at least ${String(limits.minStations)} expected)`,
    );
  }
  const lastDay = addDays(limits.today, limits.minDays - 1);
  if (timetable.validFrom > limits.today || timetable.validTo < lastDay) {
    problems.push(
      `The calendar covers ${timetable.validFrom} to ${timetable.validTo}, not ${limits.today} to ${lastDay}`,
    );
  }

  const codes = new Map<string, number>();
  for (const [i, station] of timetable.stations.entries()) {
    if (codes.has(station.code)) {
      problems.push(`Station code ${station.code} is used by more than one station`);
    }
    codes.set(station.code, i);
  }

  try {
    parseTimetable(structuredClone(timetable));
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }

  const services = new Map(Object.entries(timetable.services));
  problems.push(...repeatedTrainNumbers(timetable, services));

  const days = Array.from({ length: limits.canaryDays }, (_, i) => addDays(limits.today, i));
  for (const code of limits.canaries) {
    const station = codes.get(code);
    if (station === undefined) {
      problems.push(`Station ${code} is missing`);
      continue;
    }
    const departs = timetable.trips.some((trip) => {
      const service = services.get(trip[0]);
      const stops = trip[5];
      return (
        service !== undefined &&
        stops.some(
          (stop, i) => stop[0] === station && (stop[3] & NO_PICKUP) === 0 && i < stops.length - 1,
        ) &&
        days.some((day) => runsOn(service, day))
      );
    });
    if (!departs) {
      problems.push(
        `Station ${code} has no departures in the ${String(limits.canaryDays)} days from ${limits.today}`,
      );
    }
  }
  return problems;
}
