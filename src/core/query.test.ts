import { describe, expect, test } from "vitest";
import { formatQuery, parseQuery, type Query } from "./query.ts";

/** Monday 2026-11-30 18:00 AEDT. */
const EVENING = Date.UTC(2026, 10, 30, 7, 0, 0);

describe("parseQuery", () => {
  test("reads every parameter", () => {
    expect(
      parseQuery("?from=SSS&to=LRA&at=2026-11-30T18:00&view=board&trip=20261130.8807"),
    ).toEqual({
      from: "SSS",
      to: "LRA",
      at: EVENING,
      view: "board",
      trip: { date: "20261130", trainNo: "8807" },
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

  test("leaves out a trip without both a service date and a train number", () => {
    expect(parseQuery("?trip=8807")).toEqual({});
    expect(parseQuery("?trip=2026-11-30.8807")).toEqual({});
    expect(parseQuery("?trip=20261130.")).toEqual({});
    expect(parseQuery("?trip=20261131.8807")).toEqual({});
    expect(parseQuery("?trip=20261130.88%2007")).toEqual({});
  });

  test("keeps a train number's letters as written", () => {
    expect(parseQuery("?trip=20261130.8107T")).toEqual({
      trip: { date: "20261130", trainNo: "8107T" },
    });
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
    { from: "SSS", to: "LRA", trip: { date: "20261130", trainNo: "8807" } },
  ])("round-trips %j", (query) => {
    expect(parseQuery(formatQuery(query))).toEqual(query);
  });
});
