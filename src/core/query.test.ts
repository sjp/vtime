import { describe, expect, test } from "vitest";
import { formatQuery, parseQuery, type Query } from "./query.ts";

/** Monday 2026-11-30 18:00 AEDT. */
const EVENING = Date.UTC(2026, 10, 30, 7, 0, 0);

describe("parseQuery", () => {
  test("reads every parameter", () => {
    expect(parseQuery("?from=SSS&to=LRA&at=2026-11-30T18:00&view=board")).toEqual({
      from: "SSS",
      to: "LRA",
      at: EVENING,
      view: "board",
    });
  });

  test("reads an empty query, with or without the question mark", () => {
    expect(parseQuery("")).toEqual({});
    expect(parseQuery("?")).toEqual({});
  });

  test("reads codes case-insensitively, including codes with a hyphen", () => {
    expect(parseQuery("from=sss&to=bat-v")).toEqual({ from: "SSS", to: "BAT-V" });
  });

  test("keeps codes that can't be stations, for the app to report", () => {
    expect(parseQuery("?from=xyz&to=%3Cb%3E")).toEqual({ from: "XYZ", to: "<B>" });
  });

  test("leaves out empty codes, malformed times and views, and unknown parameters", () => {
    expect(parseQuery("?from=&to=%20&at=tomorrow&view=map&utm_source=x")).toEqual({});
    expect(parseQuery("?at=2026-11-31T10:00")).toEqual({});
  });
});

describe("formatQuery", () => {
  test("writes nothing for an empty query", () => {
    expect(formatQuery({})).toBe("");
  });

  test("writes the time readably and leaves out the default view", () => {
    expect(formatQuery({ from: "SSS", to: "LRA", at: EVENING, view: "trains" })).toBe(
      "?from=SSS&to=LRA&at=2026-11-30T18:00",
    );
  });

  test.each<Query>([
    { from: "SSS", to: "LRA", at: EVENING, view: "board" },
    { from: "BAT-V" },
    { to: "GEL", view: "board" },
    { at: Date.UTC(2026, 6, 1, 0, 30) },
  ])("round-trips %j", (query) => {
    expect(parseQuery(formatQuery(query))).toEqual(query);
  });
});
