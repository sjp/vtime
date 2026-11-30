import { resolve } from "node:path";
import { expect, test, vi } from "vitest";
import type { ViteDevServer } from "vite";
import { devTimetableHint, MISSING_TIMETABLE_HINT } from "./devTimetable.ts";

/** Starts the plugin against a stand-in dev server and returns what it warned. */
function warnings(path: string): string[] {
  const warn = vi.fn<(message: string) => void>();
  const server = { config: { logger: { warn } } } as unknown as ViteDevServer;
  const { configureServer } = devTimetableHint(path);
  if (typeof configureServer !== "function") {
    throw new TypeError("Expected a configureServer function");
  }
  void configureServer.call(undefined as never, server);
  return warn.mock.calls.map(([message]) => message);
}

test("hints how to get a timetable when there is none", () => {
  expect(warnings("/nonexistent/timetable.json")).toEqual([MISSING_TIMETABLE_HINT]);
  expect(MISSING_TIMETABLE_HINT).toContain("npm run timetable:fixture -- --dev");
});

test("says nothing when the timetable is there", () => {
  // Vitest runs from the project root.
  expect(warnings(resolve("scripts/fixtures/gtfs-synthetic/timetable.json"))).toEqual([]);
});
