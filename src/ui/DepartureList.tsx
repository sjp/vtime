import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { addDays, formatDay } from "../core/time.ts";
import type { Departures } from "./useDepartures.ts";

/** What the list needs of each departure: its day, and what identifies its trip. */
interface Listed {
  depDayOffset: number;
  serviceDate: string;
  tripIdx: number;
}

/** Splits departures into runs departing on the same day, keeping their order. */
function byDay<T extends Listed>(items: T[]): { offset: number; items: T[] }[] {
  const days: { offset: number; items: T[] }[] = [];
  for (const item of items) {
    const day = days.at(-1);
    if (day?.offset === item.depDayOffset) {
      day.items.push(item);
    } else {
      days.push({ offset: item.depDayOffset, items: [item] });
    }
  }
  return days;
}

/**
 * Departures in order, under a heading for each day after the search's own, with
 * buttons for earlier and later ones while there are more, and the number listed
 * announced as it changes. `renderRow` draws each
 * departure.
 */
export function DepartureList<T extends Listed>({
  list,
  renderRow,
}: {
  list: Departures<T>;
  renderRow: (item: T) => ComponentChildren;
}) {
  const container = useRef<HTMLDivElement>(null);
  // Which end of the list was just extended, so that if its button goes, as it does
  // when there are no more trains that way, focus moves to the train at that end rather
  // than back to the page. The request keeps how many departures that end asked for
  // before it, because an effect from a render before the click can still be pending
  // when the click happens (after a clock tick, say), and runs first: that render's list
  // still has the old count, so it must leave the request for the render that answers it
  // rather than clear it.
  const extended = useRef<{ end: "earlier" | "later"; before: number } | undefined>(undefined);
  const { counts, moreEarlier, moreLater } = list;
  useEffect(() => {
    const request = extended.current;
    if (request === undefined) {
      return;
    }
    const earlier = request.end === "earlier";
    if ((earlier ? counts.before : counts.after) === request.before) {
      return;
    }
    extended.current = undefined;
    if (earlier ? moreEarlier : moreLater) {
      return;
    }
    const items = container.current?.querySelectorAll<HTMLElement>(".journeys > li");
    const item = earlier ? items?.[0] : items?.[items.length - 1];
    item?.querySelector<HTMLElement>("button")?.focus();
  });

  const count = list.items.length;
  return (
    <div class="trains" ref={container}>
      <p class="visually-hidden" aria-live="polite">
        {count === 1 ? "1 train" : `${String(count)} trains`}
      </p>
      {moreEarlier && (
        <button
          type="button"
          class="more"
          onClick={() => {
            extended.current = { end: "earlier", before: counts.before };
            list.showEarlier();
          }}
        >
          Earlier trains
        </button>
      )}
      {byDay(list.items).map((day, i) => (
        <div key={day.offset} class="day">
          {/* The search's own day needs no heading, unless earlier days come before it. */}
          {(day.offset !== 0 || i > 0) && (
            <h3 class="day-header">{formatDay(addDays(list.date, day.offset))}</h3>
          )}
          <ul class="journeys">
            {day.items.map((item) => (
              <li key={`${item.serviceDate}.${String(item.tripIdx)}`}>{renderRow(item)}</li>
            ))}
          </ul>
        </div>
      ))}
      {moreLater && (
        <button
          type="button"
          class="more"
          onClick={() => {
            extended.current = { end: "later", before: counts.after };
            list.showLater();
          }}
        >
          Later trains
        </button>
      )}
    </div>
  );
}
