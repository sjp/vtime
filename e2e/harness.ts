import { readFileSync } from "node:fs";
import type { BrowserContext, Page } from "@playwright/test";
import { parseLocalDateTime } from "../src/core/time.ts";

/**
 * Serves the committed timetable of GTFS test fixture `name` in place of the site's
 * `timetable.json`, so tests see the same data on every run, whether or not the build
 * includes a real timetable.
 */
export async function serveFixtureTimetable(
  target: BrowserContext | Page,
  name = "gtfs-2026-11-27",
): Promise<void> {
  const body = readFileSync(
    new URL(`../scripts/fixtures/${name}/timetable.json`, import.meta.url),
    "utf8",
  );
  await target.route("**/timetable.json", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body }),
  );
}

/**
 * Starts the page's clock at a Melbourne date and time written "YYYY-MM-DDTHH:MM", so
 * "now" is the same on every runner whatever its time zone. Time then runs on from there;
 * tests move it on with `page.clock`.
 */
export async function freezeMelbourne(
  target: BrowserContext | Page,
  localTime = "2026-11-30T18:00",
): Promise<void> {
  const time = parseLocalDateTime(localTime);
  if (time === undefined) {
    throw new Error(`Not a Melbourne date and time: ${localTime}`);
  }
  await target.clock.install({ time });
}
