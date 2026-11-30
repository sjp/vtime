// Checks a freshly built timetable before it is written, so a broken or truncated feed
// never replaces a good timetable.

import {
  NO_DROPOFF,
  NO_PICKUP,
  parseTimetable,
  stopFlags,
  stopStation,
  TRAIN_NUMBER_PATTERN,
  tripDirection,
  tripService,
  tripStops,
  tripTrainNo,
  type Service,
  type Timetable,
} from "../src/core/timetable.ts";

export interface Limits {
  minTrips: number;
  minStations: number;
  /** The build date, YYYYMMDD. */
  today: string;
  /** How many days from `today` (inclusive) the calendar must cover, each with a trip. */
  minDays: number;
  /**
   * Station codes that must exist, have a departure within `canaryDays` of `today`, and be
   * served by trains both towards and away from Melbourne in that time.
   */
  canaries: string[];
  canaryDays: number;
  /**
   * The largest fall in trips or stations since the previous build, as a fraction, before
   * the build is taken to be broken.
   */
  maxDrop: number;
}

/** The counts of the previous published build, from its feed-meta.json. */
export interface PreviousCounts {
  trips: number;
  stations: number;
}

/**
 * Where every station must be: a box around Victoria and southern New South Wales, which
 * V/Line trains reach at Albury. A station outside it has a missing or garbled location.
 */
const STATION_BOUNDS = { south: -39.5, north: -33.5, west: 140, east: 150.5 } as const;

export const DEFAULT_LIMITS = {
  minTrips: 5000,
  minStations: 100,
  // Today and the next 14 days.
  minDays: 15,
  // Southern Cross, the main line towns, and the ends of the Seymour line's two branches
  // (Albury and Shepparton). Ballarat's code in the feed is BAT-V.
  canaries: ["SSS", "GEL", "BAT-V", "BGO", "TRN", "ABY", "SNH"],
  canaryDays: 7,
  maxDrop: 0.25,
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
  for (const trip of timetable.trips) {
    const trainNo = tripTrainNo(trip);
    const service = services.get(tripService(trip));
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

/** Each count that fell by more than `maxDrop` since the previous build. */
function drops(timetable: Timetable, previous: PreviousCounts, maxDrop: number): string[] {
  const counts = [
    ["Trips", timetable.trips.length, previous.trips],
    ["Stations", timetable.stations.length, previous.stations],
  ] as const;
  const problems: string[] = [];
  for (const [name, now, before] of counts) {
    if (now < before * (1 - maxDrop)) {
      const percent = Math.round(((before - now) / before) * 100);
      problems.push(
        `${name} fell from ${String(before)} to ${String(now)} since the previous build (${String(percent)}%, more than the ${String(Math.round(maxDrop * 100))}% allowed). If the fall is real, run the Timetable workflow by hand with force set`,
      );
    }
  }
  return problems;
}

/** Each station whose location is missing or outside STATION_BOUNDS. */
function misplacedStations(timetable: Timetable): string[] {
  const { south, north, west, east } = STATION_BOUNDS;
  const problems: string[] = [];
  for (const { code, name, lat, lon } of timetable.stations) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      problems.push(`Station ${code} (${name}) has a blank or invalid location`);
    } else if (lat < south || lat > north || lon < west || lon > east) {
      problems.push(
        `Station ${code} (${name}) is at ${String(lat)}, ${String(lon)}, outside Victoria and southern New South Wales`,
      );
    }
  }
  return problems;
}

/** Each train number that doesn't fit in a link to its trip. */
function unlinkableTrainNumbers(timetable: Timetable): string[] {
  const bad = new Set<string>();
  for (const trip of timetable.trips) {
    const trainNo = tripTrainNo(trip);
    if (!TRAIN_NUMBER_PATTERN.test(trainNo)) {
      bad.add(trainNo);
    }
  }
  return [...bad].map(
    (trainNo) =>
      `Train number ${JSON.stringify(trainNo)} isn't only letters and digits, so links to its trips wouldn't work`,
  );
}

/**
 * A problem naming the days in `days` on which no trip runs, if there are any. Days outside
 * the calendar are left out, as the calendar check already reports them.
 */
function daysWithoutTrips(
  timetable: Timetable,
  services: Map<string, Service>,
  days: string[],
): string[] {
  const used = [...new Set(timetable.trips.map((trip) => tripService(trip)))].flatMap((id) => {
    const service = services.get(id);
    return service === undefined ? [] : [service];
  });
  const empty = days.filter(
    (day) =>
      timetable.validFrom <= day &&
      day <= timetable.validTo &&
      !used.some((service) => runsOn(service, day)),
  );
  return empty.length === 0 ? [] : [`No trips run on ${empty.join(", ")}`];
}

const DIRECTIONS = ["away from Melbourne", "towards Melbourne"] as const;

/**
 * Checks that the canary `station` has a departure on one of the `running` services, and
 * is served (a stop where passengers can board or alight) in each direction.
 */
function canaryProblems(
  timetable: Timetable,
  running: Set<string>,
  station: number,
  code: string,
  window: string,
): string[] {
  let departs = false;
  const served: [boolean, boolean] = [false, false];
  for (const trip of timetable.trips) {
    if (!running.has(tripService(trip))) {
      continue;
    }
    const stops = tripStops(trip);
    const i = stops.findIndex((stop) => stopStation(stop) === station);
    const stop = stops[i];
    if (stop === undefined) {
      continue;
    }
    const flags = stopFlags(stop);
    const boards = (flags & NO_PICKUP) === 0 && i < stops.length - 1;
    const alights = (flags & NO_DROPOFF) === 0 && i > 0;
    departs ||= boards;
    served[tripDirection(trip)] ||= boards || alights;
  }
  const problems: string[] = [];
  if (!departs) {
    problems.push(`Station ${code} has no departures in ${window}`);
  }
  for (const [direction, name] of DIRECTIONS.entries()) {
    if (departs && served[direction] === false) {
      problems.push(`Station ${code} has no trains ${name} in ${window}`);
    }
  }
  return problems;
}

/**
 * Returns a description of every failed check, or an empty list if all pass. With the
 * previous build's counts, it also fails when trips or stations fell by more than
 * `limits.maxDrop`.
 */
export function sanityCheck(
  timetable: Timetable,
  limits: Limits,
  previous?: PreviousCounts,
): string[] {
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
  if (previous !== undefined) {
    problems.push(...drops(timetable, previous, limits.maxDrop));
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
  problems.push(...misplacedStations(timetable));

  try {
    parseTimetable(structuredClone(timetable));
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }

  const services = new Map(Object.entries(timetable.services));
  problems.push(...unlinkableTrainNumbers(timetable));
  problems.push(...repeatedTrainNumbers(timetable, services));
  const firstDays = Array.from({ length: limits.minDays }, (_, i) => addDays(limits.today, i));
  problems.push(...daysWithoutTrips(timetable, services, firstDays));

  const canaryDays = Array.from({ length: limits.canaryDays }, (_, i) => addDays(limits.today, i));
  const running = new Set(
    [...services]
      .filter(([, service]) => canaryDays.some((day) => runsOn(service, day)))
      .map(([id]) => id),
  );
  const window = `the ${String(limits.canaryDays)} days from ${limits.today}`;
  for (const code of limits.canaries) {
    const station = codes.get(code);
    if (station === undefined) {
      problems.push(`Station ${code} is missing`);
    } else {
      problems.push(...canaryProblems(timetable, running, station, code, window));
    }
  }
  return problems;
}
