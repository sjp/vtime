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
  // than back to the page.
  const extended = useRef<"earlier" | "later" | undefined>(undefined);
  const { moreEarlier, moreLater } = list;
  useEffect(() => {
    const end = extended.current;
    extended.current = undefined;
    if (end === undefined || (end === "earlier" ? moreEarlier : moreLater)) {
      return;
    }
    const items = container.current?.querySelectorAll<HTMLElement>(".journeys > li");
    const item = end === "earlier" ? items?.[0] : items?.[items.length - 1];
    (item?.querySelector<HTMLElement>("button") ?? item)?.focus();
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
            extended.current = "earlier";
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
              // Focusable from script only, to take focus when a button beside it goes.
              <li key={`${item.serviceDate}.${String(item.tripIdx)}`} tabIndex={-1}>
                {renderRow(item)}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {moreLater && (
        <button
          type="button"
          class="more"
          onClick={() => {
            extended.current = "later";
            list.showLater();
          }}
        >
          Later trains
        </button>
      )}
    </div>
  );
}
