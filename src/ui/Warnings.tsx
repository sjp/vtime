import type { ComponentChildren } from "preact";
import { formatDay, melbourneParts } from "../core/time.ts";
import type { Timetable } from "../core/timetable.ts";
import { outsideDataText, warningsFor, type Warning } from "../core/warnings.ts";
import { at, now } from "./state.ts";

/** A link to V/Line's site, which has the live and planned changes this app can't show. */
export function VlineLink() {
  return (
    <a href="https://www.vline.com.au/" target="_blank" rel="noopener noreferrer">
      vline.com.au
    </a>
  );
}

function message(timetable: Timetable, warning: Warning, date: string): ComponentChildren {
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
  return outsideDataText(timetable, date);
}

/**
 * Banners for what the timetable can't vouch for on the date being viewed, the chosen
 * one or today, worst first: a date outside the data, stale data, and a date with far
 * fewer trains than usual. The region stays in the page while empty, so screen readers
 * announce banners as they appear.
 */
export function Warnings({ timetable }: { timetable: Timetable }) {
  const current = now.value;
  const { date } = melbourneParts(at.value ?? current);
  const warnings = warningsFor(timetable, date, current);
  return (
    <div class="warnings" aria-live="polite">
      {warnings.map((warning) => (
        <p key={warning.kind} class="warning">
          {message(timetable, warning, date)}
        </p>
      ))}
    </div>
  );
}
