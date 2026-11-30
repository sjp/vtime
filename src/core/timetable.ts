// The timetable.json contract. The build script writes this format from the GTFS feed and
// the app reads it, so both import their types from here. Keep this module free of
// imports so Node can run it directly from scripts/.

/** The format version this code reads and writes. Bump it on any incompatible change. */
export const FORMAT_VERSION = 1;

/** Stop flag: passengers can't board here (GTFS pickup_type = 1). */
export const NO_PICKUP = 1;

/** Stop flag: passengers can't alight here (GTFS drop_off_type = 1). */
export const NO_DROPOFF = 2;

/**
 * What a train number may look like. Links name a trip by its service date and train
 * number ("20261130.8807"), so a train number must fit in that form.
 */
export const TRAIN_NUMBER_PATTERN = /^[0-9A-Za-z]+$/;

/** The highest valid flags value: every flag set. */
const ALL_FLAGS = NO_PICKUP | NO_DROPOFF;

/** HTTP caching headers of the GTFS feed the timetable was built from. */
export interface Feed {
  lastModified: string;
  etag: string;
}

export interface Route {
  /** GTFS route_long_name, e.g. "Warrnambool - Melbourne via Colac & Geelong". */
  name: string;
  /** Index into Timetable.lines. */
  line: number;
}

export interface Station {
  /** Short, unique, URL-safe code, e.g. "SSS": the last segment of the GTFS parent id. */
  code: string;
  /** GTFS parent station id, e.g. "vic:rail:SSS". */
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Indexes into Timetable.lines of every line that serves the station. */
  lines: number[];
}

export interface Service {
  /** Seven "0"/"1" characters, Monday first, as in GTFS calendar.txt. */
  days: string;
  /** First and last service dates, YYYYMMDD, inclusive. */
  start: string;
  end: string;
  /** Extra and cancelled dates (YYYYMMDD) from GTFS calendar_dates.txt. */
  add: string[];
  remove: string[];
}

/**
 * One stop of a trip: [station index, arrival, departure, flags]. Times are whole minutes
 * since the service day's "noon minus 12 hours", which is midnight except on daylight
 * saving change days, and may be 1440 or more for trips that run past midnight. Flags
 * combine NO_PICKUP and NO_DROPOFF.
 */
export type StopTuple = [station: number, arr: number, dep: number, flags: number];

/**
 * One trip. Direction is GTFS direction_id: 0 runs away from Melbourne, 1 towards it.
 * Train numbers repeat across days and services, so a train number alone never
 * identifies a trip.
 */
export type Trip = [
  serviceId: string,
  route: number,
  direction: 0 | 1,
  headsign: string,
  trainNo: string,
  stops: StopTuple[],
];

// Everything else reads and writes trips and stops through these functions, so only this
// module knows the tuple layout. They are small enough for the JIT to inline, so the
// search loops pay nothing for them.

/** The GTFS service_id the trip runs on. */
export function tripService(trip: Trip): string {
  return trip[0];
}

/** The trip's route: an index into Timetable.routes. */
export function tripRoute(trip: Trip): number {
  return trip[1];
}

/** GTFS direction_id: 0 runs away from Melbourne, 1 towards it. */
export function tripDirection(trip: Trip): 0 | 1 {
  return trip[2];
}

/** Where the trip finishes, as GTFS trip_headsign. */
export function tripHeadsign(trip: Trip): string {
  return trip[3];
}

/** The train number, which repeats across days and services. */
export function tripTrainNo(trip: Trip): string {
  return trip[4];
}

/** The trip's stops, in calling order. */
export function tripStops(trip: Trip): StopTuple[] {
  return trip[5];
}

/** The station the train calls at: an index into Timetable.stations. */
export function stopStation(stop: StopTuple): number {
  return stop[0];
}

/** The arrival time, in service-day minutes. */
export function stopArr(stop: StopTuple): number {
  return stop[1];
}

/** The departure time, in service-day minutes. */
export function stopDep(stop: StopTuple): number {
  return stop[2];
}

/** The stop's NO_PICKUP and NO_DROPOFF flags. */
export function stopFlags(stop: StopTuple): number {
  return stop[3];
}

/** A stop from its fields. */
export function makeStop(station: number, arr: number, dep: number, flags: number): StopTuple {
  return [station, arr, dep, flags];
}

/** A trip from its fields. */
export function makeTrip(fields: {
  serviceId: string;
  route: number;
  direction: 0 | 1;
  headsign: string;
  trainNo: string;
  stops: StopTuple[];
}): Trip {
  const { serviceId, route, direction, headsign, trainNo, stops } = fields;
  return [serviceId, route, direction, headsign, trainNo, stops];
}

export interface Timetable {
  version: typeof FORMAT_VERSION;
  /** When the build ran, as a UTC ISO timestamp. */
  generated: string;
  feed: Feed;
  /** First and last dates the feed covers, YYYYMMDD. */
  validFrom: string;
  validTo: string;
  /** Line group names (GTFS route_short_name), e.g. "Geelong". */
  lines: string[];
  routes: Route[];
  /** A station's index in this array is its number in StopTuple. */
  stations: Station[];
  /** Keyed by GTFS service_id. */
  services: Record<string, Service>;
  trips: Trip[];
}

/** Thrown when timetable data doesn't match the format. `path` names the first bad value. */
export class TimetableFormatError extends Error {
  readonly path: string;

  constructor(path: string, problem: string) {
    super(`Invalid timetable at ${path}: ${problem}`);
    this.name = "TimetableFormatError";
    this.path = path;
  }
}

const DATE = /^\d{8}$/;
const DAYS = /^[01]{7}$/;

function fail(path: string, problem: string): never {
  throw new TimetableFormatError(path, problem);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A whole number from 0 up to, but not including, `limit`. */
function isIndex(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < limit;
}

/** A whole number of minutes, 0 or more. */
function isMinutes(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) {
    fail(path, "expected an object");
  }
  return value;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    fail(path, "expected an array");
  }
  return value;
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string") {
    fail(path, "expected a string");
  }
  return value;
}

function nonEmptyString(value: unknown, path: string): string {
  const text = string(value, path);
  if (text === "") {
    fail(path, "expected a non-empty string");
  }
  return text;
}

function date(value: unknown, path: string): string {
  const text = string(value, path);
  if (!DATE.test(text)) {
    fail(path, "expected a YYYYMMDD date");
  }
  return text;
}

function finite(value: unknown, path: string): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, "expected a finite number");
  }
}

function index(value: unknown, limit: number, path: string): void {
  if (!isIndex(value, limit)) {
    fail(path, `expected an index from 0 to ${String(limit - 1)}`);
  }
}

function dates(value: unknown, path: string): void {
  const list = array(value, path);
  for (let i = 0; i < list.length; i++) {
    date(list[i], `${path}[${String(i)}]`);
  }
}

/** Checks the lines and returns how many there are. */
function checkLines(value: unknown): number {
  const lines = array(value, "lines");
  for (let i = 0; i < lines.length; i++) {
    nonEmptyString(lines[i], `lines[${String(i)}]`);
  }
  return lines.length;
}

/** Checks the routes and returns how many there are. */
function checkRoutes(value: unknown, lineCount: number): number {
  const routes = array(value, "routes");
  for (let i = 0; i < routes.length; i++) {
    const path = `routes[${String(i)}]`;
    const route = record(routes[i], path);
    nonEmptyString(route.name, `${path}.name`);
    index(route.line, lineCount, `${path}.line`);
  }
  return routes.length;
}

/** Checks the stations and returns how many there are. */
function checkStations(value: unknown, lineCount: number): number {
  const stations = array(value, "stations");
  const codes = new Set<string>();
  for (let i = 0; i < stations.length; i++) {
    const path = `stations[${String(i)}]`;
    const station = record(stations[i], path);
    const code = nonEmptyString(station.code, `${path}.code`);
    if (codes.has(code)) {
      fail(`${path}.code`, `duplicate station code ${JSON.stringify(code)}`);
    }
    codes.add(code);
    nonEmptyString(station.id, `${path}.id`);
    nonEmptyString(station.name, `${path}.name`);
    finite(station.lat, `${path}.lat`);
    finite(station.lon, `${path}.lon`);
    const lines = array(station.lines, `${path}.lines`);
    for (let j = 0; j < lines.length; j++) {
      index(lines[j], lineCount, `${path}.lines[${String(j)}]`);
    }
  }
  return stations.length;
}

function checkServices(value: unknown): Record<string, unknown> {
  const services = record(value, "services");
  for (const id of Object.keys(services)) {
    const path = `services.${id}`;
    const service = record(services[id], path);
    if (!DAYS.test(string(service.days, `${path}.days`))) {
      fail(`${path}.days`, 'expected seven "0" or "1" characters');
    }
    const start = date(service.start, `${path}.start`);
    const end = date(service.end, `${path}.end`);
    if (start > end) {
      fail(`${path}.end`, `ends before it starts (${start})`);
    }
    dates(service.add, `${path}.add`);
    dates(service.remove, `${path}.remove`);
  }
  return services;
}

/**
 * Checks one trip's stops. This runs for every stop in the timetable, so it uses plain
 * loops and builds a path string only when it fails.
 */
function checkStops(value: unknown, stationCount: number, path: string): void {
  const stops = array(value, path);
  if (stops.length < 2) {
    fail(path, "expected at least 2 stops");
  }
  let previous = 0;
  for (let j = 0; j < stops.length; j++) {
    const stop: unknown = stops[j];
    if (!Array.isArray(stop) || stop.length !== 4) {
      fail(`${path}[${String(j)}]`, "expected [station, arr, dep, flags]");
    }
    const station: unknown = stop[0];
    const arr: unknown = stop[1];
    const dep: unknown = stop[2];
    const flags: unknown = stop[3];
    if (!isIndex(station, stationCount)) {
      index(station, stationCount, `${path}[${String(j)}][0]`);
    }
    if (!isMinutes(arr)) {
      fail(`${path}[${String(j)}][1]`, "expected a whole number of minutes, 0 or more");
    }
    if (!isMinutes(dep)) {
      fail(`${path}[${String(j)}][2]`, "expected a whole number of minutes, 0 or more");
    }
    if (!isIndex(flags, ALL_FLAGS + 1)) {
      fail(`${path}[${String(j)}][3]`, `expected flags from 0 to ${String(ALL_FLAGS)}`);
    }
    if (arr < previous) {
      fail(`${path}[${String(j)}][1]`, "arrives before the previous stop's departure");
    }
    if (dep < arr) {
      fail(`${path}[${String(j)}][2]`, "departs before it arrives");
    }
    previous = dep;
  }
}

function checkTrips(
  value: unknown,
  services: Record<string, unknown>,
  routeCount: number,
  stationCount: number,
): void {
  const trips = array(value, "trips");
  for (let i = 0; i < trips.length; i++) {
    const trip: unknown = trips[i];
    if (!Array.isArray(trip) || trip.length !== 6) {
      fail(
        `trips[${String(i)}]`,
        "expected [serviceId, route, direction, headsign, trainNo, stops]",
      );
    }
    const serviceId: unknown = trip[0];
    if (typeof serviceId !== "string" || !Object.hasOwn(services, serviceId)) {
      fail(`trips[${String(i)}][0]`, `unknown service id ${JSON.stringify(serviceId)}`);
    }
    const route: unknown = trip[1];
    if (!isIndex(route, routeCount)) {
      index(route, routeCount, `trips[${String(i)}][1]`);
    }
    if (trip[2] !== 0 && trip[2] !== 1) {
      fail(`trips[${String(i)}][2]`, "expected a direction of 0 or 1");
    }
    if (typeof trip[3] !== "string" || trip[3] === "") {
      fail(`trips[${String(i)}][3]`, "expected a non-empty headsign");
    }
    if (typeof trip[4] !== "string" || trip[4] === "") {
      fail(`trips[${String(i)}][4]`, "expected a non-empty train number");
    }
    checkStops(trip[5], stationCount, `trips[${String(i)}][5]`);
  }
}

function checkTimetable(json: unknown): asserts json is Timetable {
  const root = record(json, "(root)");
  if (root.version !== FORMAT_VERSION) {
    const got = root.version === undefined ? "none" : JSON.stringify(root.version);
    fail("version", `expected format version ${String(FORMAT_VERSION)}, got ${got}`);
  }
  string(root.generated, "generated");
  const feed = record(root.feed, "feed");
  string(feed.lastModified, "feed.lastModified");
  string(feed.etag, "feed.etag");
  const validFrom = date(root.validFrom, "validFrom");
  const validTo = date(root.validTo, "validTo");
  if (validFrom > validTo) {
    fail("validTo", `is before validFrom (${validFrom})`);
  }
  const lineCount = checkLines(root.lines);
  const routeCount = checkRoutes(root.routes, lineCount);
  const stationCount = checkStations(root.stations, lineCount);
  const services = checkServices(root.services);
  checkTrips(root.trips, services, routeCount, stationCount);
}

/**
 * Checks that `json` (parsed timetable.json) matches the current format, and returns it
 * typed. Throws a TimetableFormatError naming the first bad value, so a file from a
 * different format version fails with a clear message rather than a crash later.
 */
export function parseTimetable(json: unknown): Timetable {
  checkTimetable(json);
  return json;
}
