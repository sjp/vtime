// Turns the text files of a GTFS Schedule feed into the timetable.json format. The
// output depends only on the input, so the same feed always gives byte-identical JSON.

import {
  FORMAT_VERSION,
  makeStop,
  makeTrip,
  NO_DROPOFF,
  NO_PICKUP,
  stopDep,
  tripService,
  tripStops,
  tripTrainNo,
  type Feed,
  type Route,
  type Service,
  type Station,
  type Timetable,
  type Trip,
} from "../src/core/timetable.ts";
import { parseCsv } from "./csv.ts";

/** Feed files by name (e.g. "stops.txt"), as text. */
export type FeedFiles = ReadonlyMap<string, string>;

/** The feed files the build reads. The others (shapes.txt alone is about 172 MB) are skipped. */
export const FEED_FILES: ReadonlySet<string> = new Set([
  "calendar.txt",
  "calendar_dates.txt",
  "routes.txt",
  "stop_times.txt",
  "stops.txt",
  "trips.txt",
]);

interface BuildInfo {
  /** UTC ISO timestamp recorded as the build time. */
  generated: string;
  feed: Feed;
}

type Row = Partial<Record<string, string>>;

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const DATE = /^\d{8}$/;
const TIME = /^(\d+):([0-5]\d):([0-5]\d)$/;

function table(files: FeedFiles, name: string, required = true): Row[] {
  if (!FEED_FILES.has(name)) {
    throw new Error(`${name} must be listed in FEED_FILES, or the feed readers skip it`);
  }
  const text = files.get(name);
  if (text === undefined) {
    if (required) {
      throw new Error(`The feed has no ${name}`);
    }
    return [];
  }
  return parseCsv(text);
}

/** The trimmed value, or undefined if it is missing or blank. */
function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === "" ? undefined : trimmed;
}

function field(row: Row, column: string, file: string): string {
  const value = row[column];
  if (value === undefined) {
    throw new Error(`${file} has no ${column} column`);
  }
  return value;
}

/** Compares strings by UTF-16 code units, which never depends on the machine's locale. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The last segment of `id` after `separator`, e.g. "SSS" from "vic:rail:SSS". */
function lastSegment(id: string, separator: string): string {
  return id.slice(id.lastIndexOf(separator) + 1);
}

/** When a trip leaves its first stop, in service-day minutes. */
function firstDeparture(trip: Trip): number {
  const first = tripStops(trip).at(0);
  return first === undefined ? 0 : stopDep(first);
}

/** A station name without padding or a trailing " Railway Station" / " Station". */
export function stationName(name: string): string {
  return name
    .trim()
    .replace(/ (Railway )?Station$/, "")
    .trim();
}

/**
 * Whole minutes from a GTFS time (HH:MM:SS, HH may be 24 or more). The feed's seconds
 * are always 00; any other value is rounded to the nearest minute.
 */
export function minutes(time: string): number {
  const match = TIME.exec(time.trim());
  if (match === null) {
    throw new Error(`Invalid GTFS time ${JSON.stringify(time)}`);
  }
  const [, hours = "", mins = "", secs = ""] = match;
  return Math.round(Number(hours) * 60 + Number(mins) + Number(secs) / 60);
}

function date(value: string, file: string): string {
  if (!DATE.test(value)) {
    throw new Error(`${file} has an invalid date ${JSON.stringify(value)}`);
  }
  return value;
}

interface StopRow {
  id: string;
  name: string;
  lat: number;
  lon: number;
  isStation: boolean;
  parent: string;
}

/**
 * A stop_lat or stop_lon value, or NaN if it is blank. Number("") is 0, which would put
 * the station off the coast of Africa instead of failing the sanity checks.
 */
function coordinate(value: string): number {
  const text = value.trim();
  return text === "" ? Number.NaN : Number(text);
}

function readStops(files: FeedFiles): Map<string, StopRow> {
  const stops = new Map<string, StopRow>();
  for (const row of table(files, "stops.txt")) {
    const id = field(row, "stop_id", "stops.txt");
    stops.set(id, {
      id,
      name: field(row, "stop_name", "stops.txt"),
      lat: coordinate(field(row, "stop_lat", "stops.txt")),
      lon: coordinate(field(row, "stop_lon", "stops.txt")),
      isStation: row.location_type?.trim() === "1",
      parent: row.parent_station?.trim() ?? "",
    });
  }
  return stops;
}

/** The station a stop belongs to: its parent station, or the stop itself if it has none. */
function stationOf(stops: Map<string, StopRow>, stopId: string): StopRow {
  const stop = stops.get(stopId);
  if (stop === undefined) {
    throw new Error(`stop_times.txt uses unknown stop ${JSON.stringify(stopId)}`);
  }
  if (stop.isStation || stop.parent === "") {
    return stop;
  }
  const parent = stops.get(stop.parent);
  if (parent === undefined) {
    throw new Error(
      `Stop ${JSON.stringify(stopId)} has unknown parent ${JSON.stringify(stop.parent)}`,
    );
  }
  return parent;
}

/**
 * Services from calendar.txt and calendar_dates.txt. A service may appear in only one
 * of them: one with no calendar.txt row runs on its added dates alone, so it gets no
 * weekdays and a date range spanning its exceptions.
 */
function readServices(files: FeedFiles): Map<string, Service> {
  const services = new Map<string, Service>();
  for (const row of table(files, "calendar.txt", false)) {
    const id = field(row, "service_id", "calendar.txt");
    services.set(id, {
      days: WEEKDAYS.map((day) =>
        field(row, day, "calendar.txt").trim() === "1" ? "1" : "0",
      ).join(""),
      start: date(field(row, "start_date", "calendar.txt"), "calendar.txt"),
      end: date(field(row, "end_date", "calendar.txt"), "calendar.txt"),
      add: [],
      remove: [],
    });
  }
  const withoutCalendar = new Set<string>();
  for (const row of table(files, "calendar_dates.txt", false)) {
    const id = field(row, "service_id", "calendar_dates.txt");
    const day = date(field(row, "date", "calendar_dates.txt"), "calendar_dates.txt");
    let service = services.get(id);
    if (service === undefined) {
      service = { days: "0000000", start: day, end: day, add: [], remove: [] };
      services.set(id, service);
      withoutCalendar.add(id);
    }
    if (withoutCalendar.has(id)) {
      if (day < service.start) {
        service.start = day;
      }
      if (day > service.end) {
        service.end = day;
      }
    }
    const type = field(row, "exception_type", "calendar_dates.txt").trim();
    if (type === "1") {
      service.add.push(day);
    } else if (type === "2") {
      service.remove.push(day);
    } else {
      throw new Error(`calendar_dates.txt has an invalid exception_type ${JSON.stringify(type)}`);
    }
  }
  for (const service of services.values()) {
    service.add = [...new Set(service.add)].toSorted(compare);
    service.remove = [...new Set(service.remove)].toSorted(compare);
  }
  return services;
}

interface RawStop {
  sequence: number;
  station: StopRow;
  arr: number;
  dep: number;
  flags: number;
}

function readStopTimes(files: FeedFiles, stops: Map<string, StopRow>): Map<string, RawStop[]> {
  const byTrip = new Map<string, RawStop[]>();
  for (const row of table(files, "stop_times.txt")) {
    const tripId = field(row, "trip_id", "stop_times.txt");
    const arrival = field(row, "arrival_time", "stop_times.txt");
    const departure = field(row, "departure_time", "stop_times.txt");
    if (arrival.trim() === "" && departure.trim() === "") {
      throw new Error(`Trip ${JSON.stringify(tripId)} has a stop without times`);
    }
    const arr = minutes(arrival.trim() === "" ? departure : arrival);
    const dep = minutes(departure.trim() === "" ? arrival : departure);
    const flags =
      (row.pickup_type?.trim() === "1" ? NO_PICKUP : 0) |
      (row.drop_off_type?.trim() === "1" ? NO_DROPOFF : 0);
    let list = byTrip.get(tripId);
    if (list === undefined) {
      list = [];
      byTrip.set(tripId, list);
    }
    list.push({
      sequence: Number(field(row, "stop_sequence", "stop_times.txt")),
      station: stationOf(stops, field(row, "stop_id", "stop_times.txt")),
      arr,
      dep,
      flags,
    });
  }
  for (const list of byTrip.values()) {
    list.sort((a, b) => a.sequence - b.sequence);
  }
  return byTrip;
}

interface RawTrip {
  id: string;
  serviceId: string;
  routeId: string;
  direction: 0 | 1;
  headsign: string;
  stops: RawStop[];
}

function readTrips(files: FeedFiles, stopTimes: Map<string, RawStop[]>): RawTrip[] {
  const trips: RawTrip[] = [];
  for (const row of table(files, "trips.txt")) {
    const id = field(row, "trip_id", "trips.txt");
    const stops = stopTimes.get(id) ?? [];
    if (stops.length < 2) {
      // A trip that can't take anyone anywhere has nothing to offer a search.
      continue;
    }
    const direction = row.direction_id?.trim();
    if (direction !== "0" && direction !== "1") {
      throw new Error(`Trip ${JSON.stringify(id)} has no direction_id of 0 or 1`);
    }
    const last = stops.at(-1);
    trips.push({
      id,
      serviceId: field(row, "service_id", "trips.txt"),
      routeId: field(row, "route_id", "trips.txt"),
      direction: direction === "0" ? 0 : 1,
      headsign:
        nonBlank(row.trip_headsign) ?? (last === undefined ? "" : stationName(last.station.name)),
      stops,
    });
  }
  return trips;
}

/** Builds the timetable from a feed's files. Throws if the feed is inconsistent. */
export function buildTimetable(files: FeedFiles, info: BuildInfo): Timetable {
  const stops = readStops(files);
  const allServices = readServices(files);
  const trips = readTrips(files, readStopTimes(files, stops));

  const routeRows = new Map<string, Row>();
  for (const row of table(files, "routes.txt")) {
    routeRows.set(field(row, "route_id", "routes.txt"), row);
  }

  // Keep only the routes, services and stations that trips use.
  const usedRoutes = new Set<string>();
  const usedServices = new Set<string>();
  const usedStations = new Map<string, StopRow>();
  for (const trip of trips) {
    if (!routeRows.has(trip.routeId)) {
      throw new Error(
        `Trip ${JSON.stringify(trip.id)} has unknown route ${JSON.stringify(trip.routeId)}`,
      );
    }
    if (!allServices.has(trip.serviceId)) {
      throw new Error(
        `Trip ${JSON.stringify(trip.id)} has service ${JSON.stringify(trip.serviceId)}, which has no calendar`,
      );
    }
    usedRoutes.add(trip.routeId);
    usedServices.add(trip.serviceId);
    for (const stop of trip.stops) {
      usedStations.set(stop.station.id, stop.station);
    }
  }

  const routeIds = [...usedRoutes].toSorted(compare);
  const lines = [
    ...new Set(routeIds.map((id) => routeRows.get(id)?.route_short_name?.trim() ?? "")),
  ].toSorted(compare);
  const routes: Route[] = routeIds.map((id) => {
    const row = routeRows.get(id) ?? {};
    return {
      name: nonBlank(row.route_long_name) ?? nonBlank(row.route_short_name) ?? id,
      line: lines.indexOf(row.route_short_name?.trim() ?? ""),
    };
  });
  const routeIndex = new Map(routeIds.map((id, i) => [id, i]));

  const stationRows = [...usedStations.values()].toSorted(
    (a, b) => compare(stationName(a.name), stationName(b.name)) || compare(a.id, b.id),
  );
  const stationIndex = new Map(stationRows.map((station, i) => [station.id, i]));
  const stationLines = stationRows.map(() => new Set<number>());

  const services: Record<string, Service> = {};
  for (const id of [...usedServices].toSorted(compare)) {
    const service = allServices.get(id);
    if (service !== undefined) {
      services[id] = service;
    }
  }

  const output: Trip[] = trips.map((trip) => {
    const route = routeIndex.get(trip.routeId) ?? -1;
    const line = routes[route]?.line ?? -1;
    const tripStopList = trip.stops.map((stop) => {
      const station = stationIndex.get(stop.station.id) ?? -1;
      stationLines[station]?.add(line);
      return makeStop(station, stop.arr, stop.dep, stop.flags);
    });
    return makeTrip({
      serviceId: trip.serviceId,
      route,
      direction: trip.direction,
      headsign: trip.headsign,
      trainNo: lastSegment(trip.id, "-"),
      stops: tripStopList,
    });
  });
  // Trips in order of first departure, with ties broken by fields that are unique together.
  const sortKeys = new Map(output.map((trip, i) => [trip, trips[i]?.id ?? ""]));
  output.sort(
    (a, b) =>
      firstDeparture(a) - firstDeparture(b) ||
      compare(tripTrainNo(a), tripTrainNo(b)) ||
      compare(tripService(a), tripService(b)) ||
      compare(sortKeys.get(a) ?? "", sortKeys.get(b) ?? ""),
  );

  const stations: Station[] = stationRows.map((row, i) => ({
    code: lastSegment(row.id, ":"),
    id: row.id,
    name: stationName(row.name),
    lat: row.lat,
    lon: row.lon,
    lines: Array.from(stationLines[i] ?? []).toSorted((a, b) => a - b),
  }));

  const serviceList = Object.values(services);
  const firstDates = serviceList.flatMap((service) => [service.start].concat(service.add));
  const lastDates = serviceList.flatMap((service) => [service.end].concat(service.add));
  return {
    version: FORMAT_VERSION,
    generated: info.generated,
    feed: info.feed,
    validFrom: firstDates.toSorted(compare)[0] ?? "",
    validTo: lastDates.toSorted(compare).at(-1) ?? "",
    lines,
    routes,
    stations,
    services,
    trips: output,
  };
}
