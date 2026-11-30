import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { formatKm, haversineKm, nearestStations } from "./geo.ts";

const LARA = { lat: -38.02242764, lon: 144.41440429 };
/** Out in Port Phillip Bay, over 25 km from any station. */
const BAY = { lat: -38.15, lon: 144.75 };

const nearestNames = (lat: number, lon: number, n: number) =>
  nearestStations(realJson, lat, lon, n).map(({ index }) => realJson.stations[index].name);

describe("haversineKm", () => {
  test("is zero from a point to itself", () => {
    expect(haversineKm(LARA.lat, LARA.lon, LARA.lat, LARA.lon)).toBe(0);
  });

  test("is the same either way round", () => {
    expect(haversineKm(LARA.lat, LARA.lon, BAY.lat, BAY.lon)).toBeCloseTo(
      haversineKm(BAY.lat, BAY.lon, LARA.lat, LARA.lon),
      9,
    );
  });

  test("measures a degree of latitude as about 111 km", () => {
    expect(haversineKm(-38, 144, -37, 144)).toBeCloseTo(111.2, 1);
  });

  test("measures Lara to Southern Cross as about 52 km in a straight line", () => {
    expect(haversineKm(LARA.lat, LARA.lon, -37.8186631, 144.95277706)).toBeCloseTo(52.4, 1);
  });

  test("handles points on opposite sides of the Earth", () => {
    expect(haversineKm(0, 0, 0, 180)).toBeCloseTo(Math.PI * 6371.0088, 6);
  });
});

describe("nearestStations on the real feed published 2026-11-27", () => {
  test("finds Lara first from Lara, at no distance", () => {
    const [first] = nearestStations(realJson, LARA.lat, LARA.lon, 1);
    expect(realJson.stations[first.index].name).toBe("Lara");
    expect(first.km).toBe(0);
  });

  test("finds Lara from a street a little way from the station", () => {
    expect(nearestNames(-38.03, 144.405, 1)).toEqual(["Lara"]);
  });

  test("ranks the n nearest, nearest first", () => {
    expect(nearestNames(LARA.lat, LARA.lon, 3)).toEqual(["Lara", "Corio", "North Shore"]);
    const kms = nearestStations(realJson, BAY.lat, BAY.lon, 5).map(({ km }) => km);
    expect(kms).toEqual(kms.toSorted((a, b) => a - b));
  });

  test("finds a station on the shore from a point in the bay, over 25 km away", () => {
    const [first] = nearestStations(realJson, BAY.lat, BAY.lon, 1);
    expect(realJson.stations[first.index].name).toBe("Little River");
    expect(first.km).toBeCloseTo(30.3, 1);
  });

  test("returns every station when n is more than there are, and none for 0", () => {
    expect(nearestStations(realJson, BAY.lat, BAY.lon, 1000)).toHaveLength(
      realJson.stations.length,
    );
    expect(nearestStations(realJson, BAY.lat, BAY.lon, 0)).toEqual([]);
  });
});

describe("formatKm", () => {
  test("shows one decimal place under 10 km and whole kilometres from there", () => {
    expect(formatKm(0)).toBe("0.0 km");
    expect(formatKm(1.234)).toBe("1.2 km");
    expect(formatKm(9.94)).toBe("9.9 km");
    expect(formatKm(9.96)).toBe("10 km");
    expect(formatKm(31.4)).toBe("31 km");
  });
});
