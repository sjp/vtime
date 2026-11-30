// The train whose stops are open, kept in the address as its service date and train
// number, so a link opens the same train's stops.

import { useMemo } from "preact/hooks";
import type { TripRef } from "../core/query.ts";
import { findTrip } from "../core/stops.ts";
import type { Timetable } from "../core/timetable.ts";
import { trip } from "./state.ts";

/** The control that opened the train's stops, which takes focus back when they close. */
let opener: HTMLElement | undefined;

/** Opens the stops of a train, from the control `from` if a control opened them. */
export function openTrip(ref: TripRef, from?: HTMLElement): void {
  opener = from;
  trip.value = ref;
}

/**
 * The train whose stops are open, as its index into Timetable.trips and its service date,
 * with a function that closes them and returns focus to whatever opened them. Undefined
 * when none is open, or when the timetable has no such train.
 */
export function useTripParam(
  timetable: Timetable,
): { tripIdx: number; serviceDate: string; close: () => void } | undefined {
  const ref = trip.value;
  const tripIdx = useMemo(
    () => (ref === undefined ? undefined : findTrip(timetable, ref.date, ref.trainNo)),
    [timetable, ref],
  );
  if (ref === undefined || tripIdx === undefined) {
    return undefined;
  }
  return {
    tripIdx,
    serviceDate: ref.date,
    close: () => {
      trip.value = undefined;
      const back = opener;
      opener = undefined;
      if (back?.isConnected === true) {
        back.focus();
      }
    },
  };
}
