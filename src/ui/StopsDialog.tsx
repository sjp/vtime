import { useEffect, useRef } from "preact/hooks";
import type { StationIndex } from "../core/stationIndex.ts";
import { rideOn, stoppingPattern } from "../core/stops.ts";
import { dayOffset, formatClock, formatDay, melbourneParts, serviceInstant } from "../core/time.ts";
import { stopDep, tripStops, type Timetable } from "../core/timetable.ts";
import { DayMark } from "./DepartureRow.tsx";
import { itemAt } from "./itemAt.ts";
import { from, to } from "./state.ts";
import type { TripRef } from "../core/query.ts";
import { openerOf, useTripParam } from "./useTripParam.ts";

type Stop = ReturnType<typeof stoppingPattern>["stops"][number];

/**
 * What a stop's restriction says, if it has one worth saying: a train never takes
 * passengers on at its last stop or lets them off at its first, so those go unsaid.
 */
function restriction(stop: Stop, first: boolean, last: boolean): string | undefined {
  if (!stop.pickup && stop.dropOff && !last) {
    return "set down only";
  }
  if (stop.pickup && !stop.dropOff && !first) {
    return "pick up only";
  }
  return undefined;
}

/**
 * The stops of the train whose stops are open, in a modal dialog, or nothing when none
 * is open. The stops you'd board and leave at are those of the From and To stations.
 */
export function StopsDialog({ timetable, index }: { timetable: Timetable; index: StationIndex }) {
  const open = useTripParam(timetable);
  if (open === undefined) {
    return null;
  }
  return (
    <TripStops
      // Another train, as on Back or Forward, gets a dialog of its own.
      key={`${open.serviceDate}.${String(open.tripIdx)}`}
      timetable={timetable}
      index={index}
      tripIdx={open.tripIdx}
      serviceDate={open.serviceDate}
      tripRef={open.ref}
      onClose={open.close}
    />
  );
}

function TripStops({
  timetable,
  index,
  tripIdx,
  serviceDate,
  tripRef,
  onClose,
}: {
  timetable: Timetable;
  index: StationIndex;
  tripIdx: number;
  serviceDate: string;
  tripRef: TripRef;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const gone = useRef(false);
  const train = useRef(tripRef);
  train.current = tripRef;
  useEffect(() => {
    const element = dialog.current;
    if (element !== null && !element.open) {
      element.showModal();
    }
    // However the stops close, by Escape, the close button, the backdrop or Back, focus
    // goes back to the train that opened them, or to the list if that has gone. Back
    // removes the dialog while it's still open, without a close event, so it's closed
    // here first: nothing outside an open modal dialog can take focus.
    return () => {
      gone.current = true;
      if (element?.open === true) {
        element.close();
      }
      const target =
        openerOf(train.current) ?? document.querySelector<HTMLElement>(".journeys > li button");
      target?.focus();
    };
  }, []);

  const fromIdx = index.stationByCode.get(from.value ?? "");
  const toIdx = index.stationByCode.get(to.value ?? "");
  const { boardIdx, alightIdx } = rideOn(timetable, tripIdx, fromIdx, toIdx);
  const stops = tripStops(itemAt(timetable.trips, tripIdx));
  // The departure the dialog is headed with: from the From station if you board there,
  // otherwise from where the train starts. Days count from the date it leaves, as in the
  // list it was opened from.
  const headIdx = Math.max(boardIdx, 0);
  const date = melbourneParts(serviceInstant(serviceDate, stopDep(itemAt(stops, headIdx)))).date;
  const pattern = stoppingPattern(timetable, tripIdx, serviceDate, boardIdx, {
    alightIdx,
    relativeToDate: date,
  });
  const headStop = itemAt(pattern.stops, headIdx);
  const passed = pattern.stops.filter((stop) => stop.passed);
  const rest = pattern.stops.slice(passed.length);
  const last = stops.length - 1;

  const row = (stop: Stop, i: number) => (
    <StopRow
      key={stop.station}
      stop={stop}
      name={itemAt(timetable.stations, stop.station).name}
      date={date}
      first={i === 0}
      last={i === last}
      beyond={alightIdx !== undefined && i > alightIdx}
    />
  );

  return (
    <dialog
      ref={dialog}
      class="stops"
      aria-labelledby="stops-title"
      onClose={() => {
        // Closing the dialog as it goes, above, isn't the user closing it.
        if (!gone.current) {
          onClose();
        }
      }}
    >
      <div class="stops-head">
        <h2 id="stops-title">
          <span class="stops-time">
            {formatClock(headStop.dep)}
            <DayMark days={headStop.dayOffset} />
          </span>{" "}
          {pattern.terminal}
        </h2>
        <button
          type="button"
          class="stops-close"
          aria-label="Close"
          onClick={() => {
            dialog.current?.close();
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
        <p class="stops-meta">
          Train {pattern.trainNo} · {pattern.line} line · {formatDay(date)}
        </p>
      </div>
      {passed.length > 0 && (
        <details class="stops-earlier">
          <summary>
            {passed.length === 1 ? "1 earlier stop" : `${String(passed.length)} earlier stops`}
          </summary>
          <ol class="timeline">{passed.map((stop, i) => row(stop, i))}</ol>
        </details>
      )}
      <ol class="timeline">{rest.map((stop, i) => row(stop, passed.length + i))}</ol>
    </dialog>
  );
}

/**
 * One stop on the timeline: its time, with the day after `date` it falls on if not
 * `date`, its name, and whether you board or leave here or the train only picks up or
 * sets down. Stops `beyond` the one you leave at are muted. The time is when the train
 * leaves, except where you leave it and at its last stop, where it's when it arrives.
 */
function StopRow({
  stop,
  name,
  date,
  first,
  last,
  beyond,
}: {
  stop: Stop;
  name: string;
  date: string;
  first: boolean;
  last: boolean;
  beyond: boolean;
}) {
  const time = stop.isAlight || last ? stop.arr : stop.dep;
  const note = stop.isBoard
    ? "Board here"
    : stop.isAlight
      ? "Get off here"
      : restriction(stop, first, last);
  const classes = ["stop"];
  if (stop.isBoard || stop.isAlight) {
    classes.push("stop-ride");
  }
  if (beyond) {
    classes.push("stop-beyond");
  }
  return (
    <li class={classes.join(" ")}>
      <span class="stop-time">
        {formatClock(time)}
        <DayMark days={dayOffset(time, date)} />
      </span>
      <span class="stop-name">{name}</span>
      {note !== undefined && <span class="stop-note">{note}</span>}
    </li>
  );
}
