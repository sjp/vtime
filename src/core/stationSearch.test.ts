import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { searchStations, type Searchable } from "./stationSearch.ts";

const real: readonly Searchable[] = realJson.stations;

/** The names `query` finds, best first. */
function names(stations: readonly Searchable[], query: string): string[] {
  return searchStations(stations, query).map(({ index }) => stations[index].name);
}

/** The part of each name `query` highlights. */
function highlights(stations: readonly Searchable[], query: string): (string | undefined)[] {
  return searchStations(stations, query).map(({ index, highlight }) =>
    highlight === undefined ? undefined : stations[index].name.slice(...highlight),
  );
}

describe("searchStations on the real feed published 2026-11-27", () => {
  test("finds a station by a word in the middle of its name", () => {
    expect(names(real, "cross")).toEqual(["Southern Cross"]);
    expect(names(real, "waurn")).toEqual(["Waurn Ponds"]);
  });

  test("doesn't match initials", () => {
    expect(names(real, "wp")).toEqual([]);
  });

  test("finds a station by its code typed in full, in any case", () => {
    expect(names(real, "lra")).toEqual(["Lara"]);
    expect(names(real, "SSS")).toEqual(["Southern Cross"]);
  });

  test("ignores case and surrounding space", () => {
    expect(names(real, "  GEELONG ")[0]).toBe("Geelong");
  });

  test("ranks the start of the name, then the start of a word, then anywhere", () => {
    expect(names(real, "geelong")).toEqual(["Geelong", "North Geelong", "South Geelong"]);
  });

  test("matches nothing for a blank query", () => {
    expect(searchStations(real, "   ")).toEqual([]);
  });
});

describe("searchStations ranking", () => {
  const stations: Searchable[] = [
    { code: "BAT-V", name: "Ballarat" },
    { code: "WBL", name: "Wendouree Ballarat" },
    { code: "XAL", name: "Calla" },
    { code: "ALB", name: "Albury" },
    { code: "MRN", name: "Mérnda" },
  ];

  test("puts a name start first, then a word start, then a substring, each A–Z", () => {
    expect(names(stations, "al")).toEqual(["Albury", "Ballarat", "Calla", "Wendouree Ballarat"]);
    expect(names(stations, "ball")).toEqual(["Ballarat", "Wendouree Ballarat"]);
  });

  test("puts an exact code match before any name match", () => {
    expect(names(stations, "alb")).toEqual(["Albury"]);
    expect(names(stations, "bat-v")).toEqual(["Ballarat"]);
    expect(names(stations, "bat")).toEqual([]);
  });

  test("ignores accents in the name and the query", () => {
    expect(names(stations, "mern")).toEqual(["Mérnda"]);
    expect(names(stations, "MÉRN")).toEqual(["Mérnda"]);
  });

  test("highlights the match in the name as written, preferring a word start", () => {
    expect(highlights(stations, "mern")).toEqual(["Mérn"]);
    expect(highlights(stations, "ball")).toEqual(["Ball", "Ball"]);
    expect(highlights(stations, "la")).toEqual(["la", "la", "la"]);
  });

  test("highlights nothing when only the code matched", () => {
    expect(highlights(stations, "wbl")).toEqual([undefined]);
  });
});
