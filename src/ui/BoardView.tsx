import { useState } from "preact/hooks";
import type { BoardRow } from "../core/board.ts";
import type { StationIndex } from "../core/stationIndex.ts";
import { formatClock } from "../core/time.ts";
import { tripRoute, type Timetable } from "../core/timetable.ts";
import { DepartureList } from "./DepartureList.tsx";
import { DayMark, DepartureRow } from "./DepartureRow.tsx";
import { itemAt } from "./itemAt.ts";
import { ResultsHeading } from "./ResultsHeading.tsx";
import { at, from, now, to } from "./state.ts";
import { TimeControl } from "./TimeControl.tsx";
import { useBoard } from "./useBoard.ts";
import { showCountdowns } from "./useDepartures.ts";

/** How many trains the board starts with, and how many more Later adds. */
const PAGE = 12;

/**
 * Every train leaving the From station, from now or the chosen time, as the station's
 * departure board lists them, each marked with whether it goes to the To station if one
 * is chosen. A toggle narrows the list to the trains that do. Until From is chosen it
 * says what it needs.
 */
export function BoardView({ timetable, index }: { timetable: Timetable; index: StationIndex }) {
  const [onlyTo, setOnlyTo] = useState(false);
  const fromIdx = index.stationByCode.get(from.value ?? "");
  const toIdx = index.stationByCode.get(to.value ?? "");
  if (fromIdx === undefined) {
    return <p class="hint">Choose a station to see every train leaving it.</p>;
  }
  const filtering = onlyTo && toIdx !== undefined;
  // A new search starts again with the first few trains.
  const key = `${String(fromIdx)}>${String(toIdx)}${filtering ? " only" : ""}@${String(at.value)}`;
  return (
    <>
      <TimeControl timetable={timetable} />
      {toIdx !== undefined && (
        <button
          type="button"
          class="filter"
          aria-pressed={onlyTo}
          onClick={() => {
            setOnlyTo(!onlyTo);
          }}
        >
          {onlyTo && <span aria-hidden="true">✓ </span>}
          Only trains to {itemAt(timetable.stations, toIdx).name}
        </button>
      )}
      <ResultsHeading>Trains leaving {itemAt(timetable.stations, fromIdx).name}</ResultsHeading>
      <BoardList
        key={key}
        timetable={timetable}
        index={index}
        from={fromIdx}
        to={toIdx}
        onlyTo={filtering}
      />
    </>
  );
}

function BoardList({
  timetable,
  index,
  from: fromIdx,
  to: toIdx,
  onlyTo,
}: {
  timetable: Timetable;
  index: StationIndex;
  from: number;
  to: number | undefined;
  onlyTo: boolean;
}) {
  const chosen = at.value;
  const current = now.value;
  const list = useBoard(
    timetable,
    index.stationTrips,
    fromIdx,
    toIdx,
    onlyTo,
    chosen,
    current,
    PAGE,
  );
  const fromName = itemAt(timetable.stations, fromIdx).name;
  const toName = toIdx === undefined ? undefined : itemAt(timetable.stations, toIdx).name;
  if (list.items.length === 0) {
    return (
      <p class="hint">
        {onlyTo && toName !== undefined
          ? `No direct V/Line trains between ${fromName} and ${toName}. You may need to change trains.`
          : `No V/Line trains leave ${fromName} within a week of this time.`}
      </p>
    );
  }
  const showCountdown = showCountdowns(chosen, current);
  return (
    <DepartureList
      list={list}
      renderRow={(row) => (
        <BoardDeparture
          row={row}
          toName={toName}
          lineName={lineName(timetable, row.tripIdx)}
          now={current}
          showCountdown={showCountdown}
        />
      )}
    />
  );
}

/** The name of the line a trip runs on, e.g. "Geelong line". */
function lineName(timetable: Timetable, tripIdx: number): string {
  const route = itemAt(timetable.routes, tripRoute(itemAt(timetable.trips, tripIdx)));
  return `${itemAt(timetable.lines, route.line)} line`;
}

/** Why a train doesn't take you to `toName`, by how the board matched it. */
const NOT_THERE = {
  "no-stop": (toName: string) => `doesn't stop at ${toName}`,
  "set-down-restricted": (toName: string) => `doesn't let passengers off at ${toName}`,
  "wrong-way": () => "goes the other way",
};

/**
 * One train on the board. With a destination `toName`, a tick and the arrival there
 * mark a train that goes there, and a cross and the reason mark one that doesn't, which
 * is dimmed. Without one, the row shows the line the train runs on. `showCountdown` is as
 * for DepartureRow.
 */
export function BoardDeparture({
  row,
  toName,
  lineName: line,
  now: current,
  showCountdown,
}: {
  row: BoardRow;
  toName: string | undefined;
  lineName: string;
  now: number;
  showCountdown: boolean;
}) {
  const { match } = row;
  const common = {
    dep: row.dep,
    serviceDate: row.serviceDate,
    terminal: row.terminal,
    trainNo: row.trainNo,
    now: current,
    showCountdown,
  };
  if (match.kind === "none" || toName === undefined) {
    return <DepartureRow {...common}>{line}</DepartureRow>;
  }
  if (match.kind === "yes") {
    return (
      <DepartureRow {...common} mark={<span aria-hidden="true">✓</span>}>
        arr {toName} {formatClock(match.arr)}
        <DayMark days={match.arrDayOffset - row.depDayOffset} />
      </DepartureRow>
    );
  }
  return (
    <DepartureRow {...common} mark={<span aria-hidden="true">✗</span>} dimmed>
      {NOT_THERE[match.kind](toName)}
    </DepartureRow>
  );
}
