import { readFileSync } from "node:fs";
import type { BrowserContext, Page } from "@playwright/test";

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
