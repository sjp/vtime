import { isDateCovered } from "../src/core/calendar.ts";
import { searchJourneys } from "../src/core/search.ts";
import { buildIndex } from "../src/core/stationIndex.ts";
import { melbourneParts, serviceInstant } from "../src/core/time.ts";
import { parseTimetable, type Timetable } from "../src/core/timetable.ts";
import { expect, test } from "./guard.ts";

// These tests check the timetable the build serves, not a fixture, on today's date.
test.use({ timetable: false, melbourneTime: false });

/**
 * The build CI deploys carries the real timetable from the timetable-data release, so
 * these tests run only when E2E_REAL_DATA=1 says the served build has it. Every other
 * run tests against fixture data.
 */
const REAL_DATA = process.env["E2E_REAL_DATA"] === "1";

function stationIndex(timetable: Timetable, code: string): number {
  const index = timetable.stations.findIndex((station) => station.code === code);
  expect(index, `station ${code}`).not.toBe(-1);
  return index;
}

test(
  "the served real timetable has a train from Southern Cross to Geelong today",
  {
    tag: "@real-data",
  },
  async ({ page }) => {
    test.skip(!REAL_DATA, "Set E2E_REAL_DATA=1 to test a build that serves the real timetable");
    // The app loads the real timetable and finds both stations of a shared link.
    await page.goto("./?from=SSS&to=GEL");
    await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Southern Cross");
    await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Geelong");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveCount(0);
    // Fetched by the page, the way the app fetches it, so the CSP and serving path apply.
    const json: unknown = await page.evaluate(async () => {
      const response = await fetch("./timetable.json", { cache: "no-cache" });
      if (!response.ok) {
        throw new Error(`timetable.json: HTTP ${String(response.status)}`);
      }
      return (await response.json()) as unknown;
    });
    const timetable = parseTimetable(json);
    const today = melbourneParts(Date.now()).date;
    expect(isDateCovered(timetable, today), `the calendar covers today (${today})`).toBe(true);

    const { later } = searchJourneys(
      timetable,
      buildIndex(timetable).stationTrips,
      stationIndex(timetable, "SSS"),
      stationIndex(timetable, "GEL"),
      serviceInstant(today, 0),
      { after: 1, before: 0 },
    );
    expect(later).toHaveLength(1);
    expect(later[0]?.depDayOffset, "the first train departs today").toBe(0);
  },
);
