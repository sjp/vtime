import { useEffect, useState } from "preact/hooks";
import type { Journey, SearchOptions } from "../core/search.ts";
import type { StationIndex } from "../core/stationIndex.ts";
import { addDays, formatDay, melbourneParts } from "../core/time.ts";
import type { Timetable } from "../core/timetable.ts";
import { JourneyRow } from "./JourneyRow.tsx";
import { at, from, now, rememberPair, to } from "./state.ts";
import { TimeControl } from "./TimeControl.tsx";
import { useJourneys } from "./useJourneys.ts";

/** How many trains the list starts with, and how many more Later adds. */
const PAGE = 8;
/** How many earlier trains Earlier adds. */
const EARLIER_PAGE = 4;

/**
 * The direct trains between the From and To stations, from now or the chosen time, with
 * buttons for earlier and later ones. Until both stations are chosen it says so.
 */
export function TrainsView({ timetable, index }: { timetable: Timetable; index: StationIndex }) {
  const fromIdx = index.stationByCode.get(from.value ?? "");
  const toIdx = index.stationByCode.get(to.value ?? "");
  if (fromIdx === undefined || toIdx === undefined) {
    return <p class="hint">Choose where you're travelling from and to.</p>;
  }
  // A new search starts again with the first few trains.
  const key = `${String(fromIdx)}>${String(toIdx)}@${String(at.value)}`;
  return (
    <>
      <TimeControl timetable={timetable} />
      <TrainList key={key} timetable={timetable} index={index} from={fromIdx} to={toIdx} />
    </>
  );
}

/** Splits journeys into runs departing on the same day, keeping their order. */
function byDay(journeys: Journey[]): { offset: number; journeys: Journey[] }[] {
  const days: { offset: number; journeys: Journey[] }[] = [];
  for (const journey of journeys) {
    const day = days.at(-1);
    if (day?.offset === journey.depDayOffset) {
      day.journeys.push(journey);
    } else {
      days.push({ offset: journey.depDayOffset, journeys: [journey] });
    }
  }
  return days;
}

function TrainList({
  timetable,
  index,
  from: fromIdx,
  to: toIdx,
}: {
  timetable: Timetable;
  index: StationIndex;
  from: number;
  to: number;
}) {
  const [counts, setCounts] = useState<SearchOptions>({ after: PAGE, before: 0 });
  const chosen = at.value;
  const current = now.value;
  const list = useJourneys(timetable, index.stationTrips, fromIdx, toIdx, chosen, current, counts);
  const fromStation = timetable.stations[fromIdx];
  const toStation = timetable.stations[toIdx];
  const found = list.journeys.length > 0;

  // A pair goes into the recent searches once it's seen to have trains.
  useEffect(() => {
    if (found) {
      rememberPair({ from: fromStation.code, to: toStation.code });
    }
  }, [found, fromStation, toStation]);

  if (!found) {
    return (
      <p class="hint">
        No direct V/Line trains between {fromStation.name} and {toStation.name}. You may need to
        change trains.
      </p>
    );
  }
  // Countdowns only make sense for today: browsing another day shows times alone.
  const showCountdown =
    chosen === undefined || melbourneParts(chosen).date === melbourneParts(current).date;
  const count = list.journeys.length;
  return (
    <div class="trains">
      <p class="visually-hidden" aria-live="polite">
        {count === 1 ? "1 train" : `${String(count)} trains`}
      </p>
      {list.moreEarlier && (
        <button
          type="button"
          class="more"
          onClick={() => {
            setCounts({ ...counts, before: counts.before + EARLIER_PAGE });
          }}
        >
          Earlier trains
        </button>
      )}
      {byDay(list.journeys).map((day, i) => (
        <div key={day.offset} class="day">
          {/* The search's own day needs no heading, unless earlier days come before it. */}
          {(day.offset !== 0 || i > 0) && (
            <h3 class="day-header">{formatDay(addDays(list.date, day.offset))}</h3>
          )}
          <ul class="journeys">
            {day.journeys.map((journey) => (
              <li key={`${journey.serviceDate}.${String(journey.tripIdx)}`}>
                <JourneyRow
                  journey={journey}
                  toName={toStation.name}
                  now={current}
                  showCountdown={showCountdown}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {list.moreLater && (
        <button
          type="button"
          class="more"
          onClick={() => {
            setCounts({ ...counts, after: counts.after + PAGE });
          }}
        >
          Later trains
        </button>
      )}
    </div>
  );
}
