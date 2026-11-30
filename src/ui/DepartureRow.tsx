import type { ComponentChildren } from "preact";
import { formatClock, formatCountdown } from "../core/time.ts";
import { openTrip } from "./useTripParam.ts";

/** Further off than this, a departure shows only its time, as a countdown means little. */
const COUNTDOWN_LIMIT_MS = 3 * 60 * 60_000;

/**
 * The countdown to a departure at `dep` ("now", "in 12 min", "in 1 h 05", or "departed"
 * once it has left), or undefined when it is more than three hours away.
 */
function countdown(dep: number, now: number): string | undefined {
  return dep - now > COUNTDOWN_LIMIT_MS ? undefined : formatCountdown(dep - now);
}

/** A day offset written after a time, e.g. "+1" for the next day. */
export function DayMark({ days }: { days: number }) {
  if (days === 0) {
    return null;
  }
  const label = days > 0 ? `+${String(days)}` : String(days);
  return (
    <span class="day-mark">
      {label}
      <span class="visually-hidden">{Math.abs(days) === 1 ? " day" : " days"}</span>
    </span>
  );
}

/**
 * One departure, laid out like a departure board: its time and where the train finishes
 * stand out, as those are what to look for on the platform, with the countdown beside
 * them and `detail` and the train number below. `mark`, if given, goes before the time.
 * With `showCountdown` off, as when looking at another day, the countdown is left out,
 * and a train that has left isn't marked departed. A `dimmed` row is one to pass over.
 * The row is a button that opens the train's stops; `serviceDate` is the YYYYMMDD
 * service day it runs on, which with its number names the train.
 */
export function DepartureRow({
  dep,
  serviceDate,
  terminal,
  trainNo,
  now,
  showCountdown,
  mark,
  dimmed = false,
  children,
}: {
  dep: number;
  serviceDate: string;
  terminal: string;
  trainNo: string;
  now: number;
  showCountdown: boolean;
  mark?: ComponentChildren;
  dimmed?: boolean;
  children: ComponentChildren;
}) {
  const departed = showCountdown && dep < now;
  const until = showCountdown ? countdown(dep, now) : undefined;
  const classes = ["journey"];
  if (mark !== undefined) {
    classes.push("marked");
  }
  if (departed) {
    classes.push("departed");
  }
  if (dimmed) {
    classes.push("dimmed");
  }
  return (
    <button
      type="button"
      class={classes.join(" ")}
      aria-haspopup="dialog"
      onClick={(event) => {
        openTrip({ date: serviceDate, trainNo }, event.currentTarget);
      }}
    >
      {mark !== undefined && <span class="journey-mark">{mark}</span>}
      <span class="journey-time">{formatClock(dep)}</span>
      <span class="journey-terminal">{terminal}</span>
      {until !== undefined && <span class="journey-countdown">{until}</span>}
      <span class="journey-detail">{children}</span>
      <span class="journey-train">#{trainNo}</span>
    </button>
  );
}
