import type { Journey } from "../core/search.ts";
import { formatClock } from "../core/time.ts";
import { DayMark, DepartureRow } from "./DepartureRow.tsx";

/** A ride's length, e.g. "50 min" or "1 h 05". */
function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${String(minutes)} min`;
  }
  return `${String(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * One train in the Trains view: a departure board row with the arrival at `toName` and
 * the ride's length below the time. `showCountdown` is as for DepartureRow.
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
  return (
    <DepartureRow
      dep={journey.dep}
      serviceDate={journey.serviceDate}
      terminal={journey.terminal}
      trainNo={journey.trainNo}
      now={now}
      showCountdown={showCountdown}
    >
      arr {toName} {formatClock(journey.arr)}
      <DayMark days={journey.arrDayOffset - journey.depDayOffset} /> ·{" "}
      {formatDuration(journey.durationMin)}
    </DepartureRow>
  );
}
