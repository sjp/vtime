import { existsSync } from "node:fs";
import type { Plugin } from "vite";

export const MISSING_TIMETABLE_HINT = [
  "public/timetable.json is missing, so the app has no timetable to load. Run",
  "  npm run timetable                  to build it from the live GTFS feed, or",
  "  npm run timetable:fixture -- --dev to copy in the 2026-11-27 test fixture.",
].join("\n");

/**
 * Warns when the dev server starts without a timetable to serve. timetable.json is never
 * committed, so a fresh checkout has none until it is built or copied in.
 */
export function devTimetableHint(path: string): Plugin {
  return {
    name: "dev-timetable-hint",
    apply: "serve",
    configureServer(server) {
      if (!existsSync(path)) {
        server.config.logger.warn(MISSING_TIMETABLE_HINT);
      }
    },
  };
}
