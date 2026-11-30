import type { Journey } from "../core/search.ts";
import { formatClock, formatCountdown } from "../core/time.ts";

/** Further off than this, a departure shows only its time, as a countdown means little. */
const COUNTDOWN_LIMIT_MS = 3 * 60 * 60_000;

/** A ride's length, e.g. "50 min" or "1 h 05". */
function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${String(minutes)} min`;
  }
  return `${String(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * The countdown to a departure at `dep` ("now", "in 12 min", "in 1 h 05", or "departed"
 * once it has left), or undefined when it is more than three hours away.
 */
function countdown(dep: number, now: number): string | undefined {
  return dep - now > COUNTDOWN_LIMIT_MS ? undefined : formatCountdown(dep - now);
}

/** A day offset written after a time, e.g. "+1" for the next day. */
function DayMark({ days }: { days: number }) {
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
 * One train, laid out like a departure board: its departure time and where it finishes
 * stand out, as those are what to look for on the platform, with the countdown beside
 * them and the arrival at `toName`, the ride's length and the train number below. With
 * `showCountdown` off, as when looking at another day, the countdown is left out, and a
 * train that has left isn't marked departed.
 */
export function JourneyRow({
  journey,
  toName,
  now,
  showCountdown,
}: {
  journey: Journey;
  toName: string;
  now: number;
  showCountdown: boolean;
}) {
  const departed = showCountdown && journey.dep < now;
  const until = showCountdown ? countdown(journey.dep, now) : undefined;
  return (
    <div class={departed ? "journey departed" : "journey"}>
      <span class="journey-time">{formatClock(journey.dep)}</span>
      <span class="journey-terminal">{journey.terminal}</span>
      {until !== undefined && <span class="journey-countdown">{until}</span>}
      <span class="journey-detail">
        arr {toName} {formatClock(journey.arr)}
        <DayMark days={journey.arrDayOffset - journey.depDayOffset} /> ·{" "}
        {formatDuration(journey.durationMin)}
      </span>
      <span class="journey-train">#{journey.trainNo}</span>
    </div>
  );
}
