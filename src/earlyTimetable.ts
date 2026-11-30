// Starts downloading the timetable as soon as the page has arrived, rather than once the
// app's much larger script has arrived and run, and leaves the request for the app to
// take. The page loads this file with its own module script, just before the app's, so
// it imports nothing: anything it shared with the app would make it wait for the app.

/** A timetable request started before the app ran, and how to cancel it. */
export interface EarlyTimetable {
  response: Promise<Response>;
  controller: AbortController;
}

declare global {
  interface Window {
    /**
     * The request this file started, or "taken" once the app has looked for it, so this
     * file doesn't start a second request if it ever runs after the app.
     */
    vtimeTimetable?: EarlyTimetable | "taken";
  }
}

if (window.vtimeTimetable === undefined) {
  const controller = new AbortController();
  // Must match the app's own first request (see src/ui/data/timetable.ts), which a test
  // checks.
  const response = fetch("./timetable.json", { cache: "no-cache", signal: controller.signal });
  // A failure before the app takes the request isn't unhandled: the app reports it.
  response.catch(() => undefined);
  window.vtimeTimetable = { response, controller };
}
