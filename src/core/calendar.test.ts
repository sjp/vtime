import { describe, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import syntheticJson from "../../scripts/fixtures/gtfs-synthetic/timetable.json" with { type: "json" };
import { activeServices, isDateCovered, tripsPerDay } from "./calendar.ts";
import { addDays } from "./time.ts";
import { parseTimetable } from "./timetable.ts";

const synthetic = parseTimetable(syntheticJson);
const real = parseTimetable(realJson);

describe("activeServices on the synthetic feed", () => {
  test.each([
    ["Monday 2027-03-29", "20270329", ["WK"]],
    ["Tuesday 2027-03-30", "20270330", ["WK"]],
    ["Thursday 2027-04-01, adding the Thursday-only service", "20270401", ["TH", "WK"]],
    ["Saturday 2027-04-03, when the weekend service starts", "20270403", ["WE"]],
    ["Sunday 2027-04-04", "20270404", ["WE"]],
    ["Monday 2027-04-05, with the weekday service removed and another added", "20270405", ["ADD"]],
    ["Tuesday 2027-04-06, back to the weekday service", "20270406", ["WK"]],
    ["Thursday 2027-04-08", "20270408", ["TH", "WK"]],
    ["Saturday 2027-04-10, after the weekday service ends", "20270410", ["WE"]],
    ["Sunday 2027-04-11, the last day of the feed", "20270411", ["WE"]],
  ])("%s", (_label, date, expected) => {
    expect([...activeServices(synthetic, date)].toSorted()).toEqual(expected);
  });

  test("runs a weekday-only service on no weekend day", () => {
    expect(activeServices(synthetic, "20270403").has("WK")).toBe(false);
    expect(activeServices(synthetic, "20270404").has("WK")).toBe(false);
  });

  test("runs an added date's service only on that date", () => {
    expect(activeServices(synthetic, "20270405").has("ADD")).toBe(true);
    expect(activeServices(synthetic, "20270406").has("ADD")).toBe(false);
  });
});

describe("activeServices on the real feed published 2026-11-27", () => {
  test("runs the weekday service on Monday 2026-11-30", () => {
    expect([...activeServices(real, "20261130")]).toEqual(["T0_2"]);
  });

  test("runs the Sunday service on Sunday 2026-11-29", () => {
    expect([...activeServices(real, "20261129")]).toEqual(["T3"]);
  });

  test("runs the weekday service on Tuesday 2026-12-01", () => {
    expect([...activeServices(real, "20261201")]).toEqual(["T0_2"]);
  });
});

describe("dates outside the feed", () => {
  test.each([
    ["the day before it starts", "20261128"],
    ["the day after it ends", "20261202"],
    ["a year later", "20271130"],
  ])("%s has no services and isn't covered", (_label, date) => {
    expect(activeServices(real, date).size).toBe(0);
    expect(isDateCovered(real, date)).toBe(false);
    expect(tripsPerDay(real, date)).toBe(0);
  });

  test("the first and last dates are covered", () => {
    expect(isDateCovered(real, "20261129")).toBe(true);
    expect(isDateCovered(real, "20261201")).toBe(true);
  });
});

describe("tripsPerDay", () => {
  test.each([
    ["the weekday service", "20270330", 5],
    ["the weekday and Thursday services", "20270401", 6],
    ["only the added service", "20270405", 1],
    ["the weekend service", "20270404", 2],
  ])("counts %s on the synthetic feed", (_label, date, count) => {
    expect(tripsPerDay(synthetic, date)).toBe(count);
  });

  test("counts the real feed's trips on each day", () => {
    expect(tripsPerDay(real, "20261129")).toBe(99);
    expect(tripsPerDay(real, "20261130")).toBe(134);
    expect(tripsPerDay(real, "20261201")).toBe(134);
  });
});

describe("caching", () => {
  test("asking again for a date returns the same set", () => {
    const timetable = parseTimetable(structuredClone(syntheticJson));
    expect(activeServices(timetable, "20270330")).toBe(activeServices(timetable, "20270330"));
  });

  test("keeps the eight most recently used dates", () => {
    const timetable = parseTimetable(structuredClone(syntheticJson));
    const first = activeServices(timetable, "20270329");
    const second = activeServices(timetable, "20270330");
    // Six more dates fill the cache. Using the first again leaves the second as the oldest.
    for (let n = 0; n < 6; n++) {
      activeServices(timetable, addDays("20270331", n));
    }
    expect(activeServices(timetable, "20270329")).toBe(first);
    // One more date pushes the second out.
    activeServices(timetable, "20270406");
    const again = activeServices(timetable, "20270330");
    expect(again).not.toBe(second);
    expect(again).toEqual(second);
  });

  test("keeps each timetable's results apart", () => {
    expect(activeServices(synthetic, "20261130").size).toBe(0);
    expect(activeServices(real, "20261130").size).toBe(1);
  });
});
