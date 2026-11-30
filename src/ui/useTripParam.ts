// The train whose stops are open, kept in the address as its service date and train
// number, so a link opens the same train's stops.

import { useMemo } from "preact/hooks";
import type { TripRef } from "../core/query.ts";
import { findTrip } from "../core/stops.ts";
import type { Timetable } from "../core/timetable.ts";
import { closeTrip, trip } from "./state.ts";

/**
 * The control that last opened a train's stops, and which train, so focus can go back to
 * it when they close. It's kept after they close, as Forward can reopen the same train.
 */
let opener: { ref: TripRef; element: HTMLElement } | undefined;

/** Opens the stops of a train, from the control `from` if a control opened them. */
export function openTrip(ref: TripRef, from?: HTMLElement): void {
  opener = from === undefined ? undefined : { ref, element: from };
  trip.value = ref;
}

/**
 * The control that opened the stops of the train `ref`, if it's still on the page.
 */
export function openerOf(ref: TripRef): HTMLElement | undefined {
  const found = opener;
  const same = found?.ref.date === ref.date && found.ref.trainNo === ref.trainNo;
  return same && found.element.isConnected ? found.element : undefined;
}

/**
 * The train whose stops are open, as its index into Timetable.trips, its service date and
 * how the address names it, with a function that closes them. Undefined when none is
 * open, or when the timetable has no such train.
 */
export function useTripParam(
  timetable: Timetable,
): { tripIdx: number; serviceDate: string; ref: TripRef; close: () => void } | undefined {
  const ref = trip.value;
  const tripIdx = useMemo(
    () => (ref === undefined ? undefined : findTrip(timetable, ref.date, ref.trainNo)),
    [timetable, ref],
  );
  if (ref === undefined || tripIdx === undefined) {
    return undefined;
  }
  return { tripIdx, serviceDate: ref.date, ref, close: closeTrip };
}
