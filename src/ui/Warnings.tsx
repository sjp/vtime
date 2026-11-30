import type { ComponentChildren } from "preact";
import { formatDay, melbourneParts } from "../core/time.ts";
import type { Timetable } from "../core/timetable.ts";
import { noDataText, warningsFor, type Warning } from "../core/warnings.ts";
import { timetableState } from "./data/timetable.ts";
import { at, now } from "./state.ts";

/** A link to V/Line's site, which has the live and planned changes this app can't show. */
export function VlineLink() {
  return (
    <a href="https://www.vline.com.au/" target="_blank" rel="noopener noreferrer">
      vline.com.au
    </a>
  );
}

/** Says the timetable is the copy saved on an earlier visit, and from when if known. */
function offlineMessage(savedAt: number | undefined): string {
  const when = savedAt === undefined ? "this device" : formatDay(melbourneParts(savedAt).date);
  return `Offline: showing the timetable saved on ${when}.`;
}

function message(warning: Warning): ComponentChildren {
  if (warning.kind === "stale") {
    return `Timetable data last updated ${String(warning.days)} days ago; it may be out of date.`;
  }
  if (warning.kind === "few-trains") {
    return (
      <>
        Fewer trains than usual run on {formatDay(warning.date)}. Check <VlineLink /> for planned
        works or replacement coaches.
      </>
    );
  }
  if (warning.kind === "after-data") {
    return noDataText("after", warning.lastDate);
  }
  return noDataText("before", warning.validFrom);
}

/**
 * Banners for what the timetable can't vouch for on the date being viewed, the chosen
 * one or today, worst first: a date outside the data, stale data, and a date with far
 * fewer trains than usual. Last, when the server couldn't be reached and the timetable
 * is the copy saved on an earlier visit, it says so and when that was. Only `active`
 * shows them, for a view that is searching. The region stays in the page while empty,
 * and from before the first banner, because screen readers announce changes to a live
 * region but mostly not one inserted with its text already in it.
 */
export function Warnings({ timetable, active }: { timetable: Timetable; active: boolean }) {
  if (!active) {
    return <div class="warnings" aria-live="polite" />;
  }
  const current = now.value;
  const { date } = melbourneParts(at.value ?? current);
  const warnings = warningsFor(timetable, date, current);
  const state = timetableState.value;
  const offline = state.status === "ready" && state.unchecked ? state : undefined;
  return (
    <div class="warnings" aria-live="polite">
      {warnings.map((warning) => (
        <p key={warning.kind} class="warning">
          {message(warning)}
        </p>
      ))}
      {offline !== undefined && (
        <p key="offline" class="warning">
          {offlineMessage(offline.savedAt)}
        </p>
      )}
    </div>
  );
}
