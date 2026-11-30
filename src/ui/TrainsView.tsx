import { useEffect } from "preact/hooks";
import type { StationIndex } from "../core/stationIndex.ts";
import type { Timetable } from "../core/timetable.ts";
import { DepartureList } from "./DepartureList.tsx";
import { JourneyRow } from "./JourneyRow.tsx";
import { ResultsHeading } from "./ResultsHeading.tsx";
import { at, from, now, rememberPair, to } from "./state.ts";
import { TimeControl } from "./TimeControl.tsx";
import { showCountdowns } from "./useDepartures.ts";
import { useJourneys } from "./useJourneys.ts";
import { Warnings } from "./Warnings.tsx";

/** How many trains the list starts with, and how many more Later adds. */
const PAGE = 8;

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
      <Warnings timetable={timetable} />
      <ResultsHeading>
        Trains from {timetable.stations[fromIdx].name} to {timetable.stations[toIdx].name}
      </ResultsHeading>
      <TrainList key={key} timetable={timetable} index={index} from={fromIdx} to={toIdx} />
    </>
  );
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
  const chosen = at.value;
  const current = now.value;
  const list = useJourneys(timetable, index.stationTrips, fromIdx, toIdx, chosen, current, PAGE);
  const fromStation = timetable.stations[fromIdx];
  const toStation = timetable.stations[toIdx];
  const found = list.items.length > 0;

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
  const showCountdown = showCountdowns(chosen, current);
  return (
    <DepartureList
      list={list}
      renderRow={(journey) => (
        <JourneyRow
          journey={journey}
          toName={toStation.name}
          now={current}
          showCountdown={showCountdown}
        />
      )}
    />
  );
}
