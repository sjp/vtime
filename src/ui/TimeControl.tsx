import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  formatClock,
  formatDay,
  formatLocalDateTime,
  isDeviceInMelbourneZone,
  melbourneParts,
  parseLocalDateTime,
} from "../core/time.ts";
import type { Timetable } from "../core/timetable.ts";
import { outsideDataText } from "../core/warnings.ts";
import { at, now } from "./state.ts";

/** A YYYYMMDD date and an "HH:MM" time as a datetime-local value. */
function localValue(date: string, time: string): string {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T${time}`;
}

/**
 * Whether times need labelling as Melbourne time, read once when the app starts: on a
 * device in another zone, such as Perth or Brisbane, an unlabelled time would read as
 * local time.
 */
const labelZone = !isDeviceInMelbourneZone();

/**
 * The time to list trains from: a button that reads "Now", or the chosen date and time,
 * and opens a native date and time field (which phones show as their own picker) with a
 * button to go back to now. Times are Melbourne times, limited to the dates the timetable
 * covers. A date typed outside them is left out of the search, and the field says why.
 * On a device not on Melbourne time, a note says the times are Melbourne time.
 */
export function TimeControl({ timetable }: { timetable: Timetable }) {
  const [open, setOpen] = useState(false);
  const [outside, setOutside] = useState<string | undefined>(undefined);
  const panelId = useId();
  const noteId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chosen = at.value;
  // The field isn't bound to the value on every render, which would wipe out a date
  // half-typed when the clock ticks. It shows the chosen time, or now when it opens, set
  // before the panel shows so it never overwrites what is typed straight after.
  useLayoutEffect(() => {
    if (input.current !== null) {
      input.current.value = formatLocalDateTime(chosen ?? now.peek());
    }
    setOutside(undefined);
  }, [chosen, open]);
  const min = localValue(timetable.validFrom, "00:00");
  const max = localValue(timetable.validTo, "23:59");
  const onInput = (value: string) => {
    const instant = parseLocalDateTime(value);
    // A half-typed or out-of-range value leaves the search alone until it's complete.
    if (instant === undefined) {
      return;
    }
    if (value >= min && value <= max) {
      setOutside(undefined);
      at.value = instant;
    } else {
      setOutside(outsideDataText(timetable, value.slice(0, 10).replaceAll("-", "")));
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
      {labelZone && <p class="zone-note">Times are Melbourne time</p>}
      <div id={panelId} class="time-panel" hidden={!open}>
        <label>
          {labelZone ? "Depart after (Melbourne time)" : "Depart after"}
          <input
            type="datetime-local"
            min={min}
            max={max}
            ref={input}
            aria-describedby={noteId}
            onInput={(event) => {
              onInput(event.currentTarget.value);
            }}
          />
        </label>
        <p id={noteId} class="time-note" aria-live="polite">
          {outside}
        </p>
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
