import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  readLast,
  readRecents,
  readView,
  withoutRecent,
  withRecent,
  writeLast,
  writeRecents,
  writeView,
  type Pair,
} from "./storage.ts";

const pair = (from: string, to: string): Pair => ({ from, to });

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recents", () => {
  test("puts a new pair first", () => {
    expect(withRecent([pair("SSS", "LRA")], pair("SSS", "GEL"))).toEqual([
      pair("SSS", "GEL"),
      pair("SSS", "LRA"),
    ]);
  });

  test("moves a repeated pair to the front instead of listing it twice", () => {
    const recents = [pair("SSS", "GEL"), pair("SSS", "LRA"), pair("BAT-V", "SSS")];
    expect(withRecent(recents, pair("SSS", "LRA"))).toEqual([
      pair("SSS", "LRA"),
      pair("SSS", "GEL"),
      pair("BAT-V", "SSS"),
    ]);
  });

  test("keeps a pair and its reverse apart", () => {
    expect(withRecent([pair("SSS", "LRA")], pair("LRA", "SSS"))).toHaveLength(2);
  });

  test("keeps the six most recent pairs", () => {
    let recents: Pair[] = [];
    for (const to of ["A", "B", "C", "D", "E", "F", "G"]) {
      recents = withRecent(recents, pair("SSS", to));
    }
    expect(recents.map(({ to }) => to)).toEqual(["G", "F", "E", "D", "C", "B"]);
  });

  test("removes a pair", () => {
    const recents = [pair("SSS", "GEL"), pair("SSS", "LRA")];
    expect(withoutRecent(recents, pair("SSS", "GEL"))).toEqual([pair("SSS", "LRA")]);
  });

  test("are stored and read back in order", () => {
    writeRecents([pair("SSS", "GEL"), pair("SSS", "LRA")]);
    expect(JSON.parse(localStorage.getItem("vtime:recents") ?? "")).toEqual({
      v: 1,
      pairs: [pair("SSS", "GEL"), pair("SSS", "LRA")],
    });
    expect(readRecents()).toEqual([pair("SSS", "GEL"), pair("SSS", "LRA")]);
  });

  test("skip stored entries that aren't pairs", () => {
    localStorage.setItem(
      "vtime:recents",
      JSON.stringify({ v: 1, pairs: [pair("SSS", "GEL"), { from: "SSS" }, "LRA", null] }),
    );
    expect(readRecents()).toEqual([pair("SSS", "GEL")]);
  });
});

test("the last pair and view are stored and read back", () => {
  writeLast({ from: "SSS" });
  writeView("board");
  expect(readLast()).toEqual({ from: "SSS" });
  expect(readView()).toBe("board");
  writeLast(pair("SSS", "LRA"));
  expect(readLast()).toEqual(pair("SSS", "LRA"));
});

test.each([
  ["missing", undefined],
  ["not JSON", "{"],
  ["unversioned", JSON.stringify({ from: "SSS", to: "LRA", view: "board", pairs: [] })],
  ["a newer version", JSON.stringify({ v: 2, from: "SSS", view: "board", pairs: [] })],
  ["an array", "[]"],
  ["wrongly typed", JSON.stringify({ v: 1, from: 1, view: "map", pairs: {} })],
])("reads nothing from storage that is %s", (_name, text) => {
  if (text !== undefined) {
    for (const key of ["vtime:last", "vtime:recents", "vtime:view"]) {
      localStorage.setItem(key, text);
    }
  }
  expect(readLast()).toEqual({});
  expect(readRecents()).toEqual([]);
  expect(readView()).toBeUndefined();
});

test("works without remembering when storage throws", () => {
  const denied = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
  expect(() => {
    writeLast(pair("SSS", "LRA"));
    writeRecents([pair("SSS", "LRA")]);
    writeView("board");
  }).not.toThrow();
  expect(readLast()).toEqual({});
  expect(readRecents()).toEqual([]);
  expect(readView()).toBeUndefined();
});
