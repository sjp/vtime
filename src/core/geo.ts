// Distances between points on the Earth, for finding the station nearest the user.

import type { Station } from "./timetable.ts";

/** The Earth's mean radius in kilometres. */
const EARTH_RADIUS_KM = 6371.0088;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The great-circle distance in kilometres between two points, by the haversine formula. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

interface NearStation {
  /** The station's index in the timetable's stations. */
  index: number;
  km: number;
}

/** The `n` stations nearest a point, nearest first; ties keep timetable order. */
export function nearestStations(
  tt: { readonly stations: readonly Pick<Station, "lat" | "lon">[] },
  lat: number,
  lon: number,
  n: number,
): NearStation[] {
  return tt.stations
    .map((station, index) => ({ index, km: haversineKm(lat, lon, station.lat, station.lon) }))
    .toSorted((a, b) => a.km - b.km)
    .slice(0, Math.max(0, n));
}

/** A distance to show: "1.2 km" under 10 km, then whole kilometres, e.g. "31 km". */
export function formatKm(km: number): string {
  return km < 9.95 ? `${km.toFixed(1)} km` : `${String(Math.round(km))} km`;
}
