import { useEffect, useId, useRef, useState } from "preact/hooks";
import {
  formatClock,
  formatDay,
  formatLocalDateTime,
  melbourneParts,
  parseLocalDateTime,
} from "../core/time.ts";
import type { Timetable } from "../core/timetable.ts";
import { at, now } from "./state.ts";

/** A YYYYMMDD date and an "HH:MM" time as a datetime-local value. */
function localValue(date: string, time: string): string {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T${time}`;
}

/**
 * The time to list trains from: a button that reads "Now", or the chosen date and time,
 * and opens a native date and time field (which phones show as their own picker) with a
 * button to go back to now. Times are Melbourne times, limited to the dates the timetable
 * covers.
 */
export function TimeControl({ timetable }: { timetable: Timetable }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chosen = at.value;
  // The field isn't bound to the value on every render, which would wipe out a date
  // half-typed when the clock ticks. It shows the chosen time, or now when it opens.
  useEffect(() => {
    if (input.current !== null) {
      input.current.value = formatLocalDateTime(chosen ?? now.peek());
    }
  }, [chosen, open]);
  const min = localValue(timetable.validFrom, "00:00");
  const max = localValue(timetable.validTo, "23:59");
  const onInput = (value: string) => {
    const instant = parseLocalDateTime(value);
    // A half-typed or out-of-range value leaves the search alone until it's complete.
    if (instant !== undefined && value >= min && value <= max) {
      at.value = instant;
    }
  };
  return (
    <div class="time-control">
      <button
        type="button"
        class="time-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span class="visually-hidden">Departing: </span>
        {chosen === undefined
          ? "Now"
          : `${formatDay(melbourneParts(chosen).date)} ${formatClock(chosen)}`}
        <span aria-hidden="true"> ▾</span>
      </button>
      <div id={panelId} class="time-panel" hidden={!open}>
        <label>
          Depart after
          <input
            type="datetime-local"
            min={min}
            max={max}
            ref={input}
            onInput={(event) => {
              onInput(event.currentTarget.value);
            }}
          />
        </label>
        {chosen !== undefined && (
          <button
            type="button"
            onClick={() => {
              at.value = undefined;
            }}
          >
            Now
          </button>
        )}
      </div>
    </div>
  );
}
