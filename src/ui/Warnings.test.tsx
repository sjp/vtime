import { render, screen } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { act } from "../test/act.ts";
import { parseLocalDateTime } from "../core/time.ts";
import { parseTimetable, type Timetable, type Trip } from "../core/timetable.ts";
import { at, now } from "./state.ts";
import { Warnings } from "./Warnings.tsx";

const real = parseTimetable(realJson);
const DAY = 24 * 60 * 60 * 1000;

function instant(localTime: string): number {
  const value = parseLocalDateTime(localTime);
  if (value === undefined) {
    throw new Error(`Not a Melbourne date and time: ${localTime}`);
  }
  return value;
}

/** The banners' texts. */
function banners(): string[] {
  return [...document.querySelectorAll(".warning")].map((banner) => banner.textContent);
}

afterEach(() => {
  at.value = undefined;
  now.value = Date.now();
});

test("shows nothing for today, two days after the timetable was built, but keeps its live region", () => {
  now.value = Date.now();
  render(<Warnings timetable={real} active />);
  expect(banners()).toEqual([]);
  expect(document.querySelector(".warnings")?.getAttribute("aria-live")).toBe("polite");
});

test("says there's no data after the last date for a chosen date past it", () => {
  at.value = instant("2026-12-02T08:00");
  render(<Warnings timetable={real} active />);
  expect(banners()).toEqual(["No timetable data after Tue 1 Dec 2026."]);
});

test("says the data may be out of date once the feed is over 21 days old and the data ends soon", () => {
  const modified = Date.parse(real.feed.lastModified);
  // The chosen date keeps the date inside the data, which has ended by then, so only the
  // feed's age matters.
  at.value = instant("2026-11-30T18:00");
  now.value = modified + 21 * DAY;
  render(<Warnings timetable={real} active />);
  expect(banners()).toEqual([]);
  act(() => {
    now.value = modified + 23 * DAY + 1;
  });
  expect(banners()).toEqual(["Timetable data last updated 23 days ago; it may be out of date."]);
});

test("puts a date outside the data before stale data, for today", () => {
  now.value = instant("2026-12-23T08:00");
  render(<Warnings timetable={real} active />);
  expect(banners()).toEqual([
    "No timetable data after Tue 1 Dec 2026.",
    "Timetable data last updated 24 days ago; it may be out of date.",
  ]);
});

test("says when a date has fewer trains than usual, linking to V/Line", () => {
  // Two weeks of a weekday service, removed on Tuesday 2026-12-08.
  const trips: Trip[] = Array.from({ length: 10 }, (_, n) => [
    "WK",
    0,
    0,
    "Geelong",
    String(n),
    [],
  ]);
  const timetable: Timetable = {
    ...real,
    validFrom: "20261130",
    validTo: "20261213",
    services: {
      WK: { days: "1111100", start: "20261130", end: "20261213", add: [], remove: ["20261208"] },
    },
    trips,
  };
  now.value = instant("2026-11-30T18:00");
  at.value = instant("2026-12-08T08:00");
  render(<Warnings timetable={timetable} active />);
  expect(banners()).toEqual([
    "Fewer trains than usual run on Tue 8 Dec. Check vline.com.au for planned works or replacement coaches.",
  ]);
  const link = screen.getByRole("link", { name: "vline.com.au" });
  expect(link.getAttribute("href")).toBe("https://www.vline.com.au/");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
});
