import { expect, test as base, type BrowserContext } from "@playwright/test";
import { freezeMelbourne, serveFixtureTimetable } from "./harness.ts";

declare global {
  interface Window {
    reportCspViolation: (description: string) => Promise<void>;
  }
}

export interface Watched {
  violations: string[];
  errors: string[];
}

/** Collects console errors, page errors and CSP violations from every page in the context. */
export async function watchContext(context: BrowserContext): Promise<Watched> {
  const watched: Watched = { violations: [], errors: [] };
  context.on("console", (message) => {
    if (message.type() === "error") {
      watched.errors.push(message.text());
    }
  });
  context.on("weberror", (error) => {
    watched.errors.push(error.error().message);
  });
  await context.exposeBinding("reportCspViolation", (_source, description: string) => {
    watched.violations.push(description);
  });
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      void window.reportCspViolation(`${event.effectiveDirective} blocked ${event.blockedURI}`);
    });
  });
  return watched;
}

/**
 * Playwright's `test`, failing any test whose pages log a console error, throw, or break
 * the CSP, even when the test fails first. `test.use({ consoleErrors: "allow" })` lets
 * console errors through for tests that expect them.
 *
 * Every page gets the named GTFS test fixture's timetable in place of the served one;
 * `test.use({ timetable: false })` lets the served timetable through. Every page's clock
 * also starts at a fixed Melbourne time the fixture has trains at, by default Monday
 * 2026-11-30 18:00; `test.use({ melbourneTime: false })` leaves the real clock.
 */
export const test = base.extend<{
  consoleErrors: "fail" | "allow";
  timetable: string | false;
  melbourneTime: string | false;
  guard: Watched;
  fixtureTimetable: undefined;
  fixedClock: undefined;
}>({
  consoleErrors: ["fail", { option: true }],
  timetable: ["gtfs-2026-11-27", { option: true }],
  melbourneTime: ["2026-11-30T18:00", { option: true }],
  fixtureTimetable: [
    async ({ context, timetable }, use) => {
      if (timetable !== false) {
        await serveFixtureTimetable(context, timetable);
      }
      await use(undefined);
    },
    { auto: true },
  ],
  fixedClock: [
    async ({ context, melbourneTime }, use) => {
      if (melbourneTime !== false) {
        await freezeMelbourne(context, melbourneTime);
      }
      await use(undefined);
    },
    { auto: true },
  ],
  guard: [
    async ({ context, consoleErrors }, use) => {
      const watched = await watchContext(context);
      await use(watched);
      expect(watched.violations, "CSP violations").toEqual([]);
      if (consoleErrors === "fail") {
        expect(watched.errors, "console and page errors").toEqual([]);
      }
    },
    { auto: true },
  ],
});

export { expect };
