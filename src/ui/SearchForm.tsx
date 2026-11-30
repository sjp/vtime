import type { Timetable } from "../core/timetable.ts";
import { StationPicker } from "./StationPicker.tsx";
import { from, recents, setPair, swap, to } from "./state.ts";

/** The From and To stations, with a button between them that swaps them. */
export function SearchForm({ timetable }: { timetable: Timetable }) {
  const recent = recents.value.flatMap((pair) => [pair.from, pair.to]);
  return (
    <div class="search-form">
      <StationPicker
        id="from"
        label="From"
        stations={timetable.stations}
        lines={timetable.lines}
        value={from.value}
        recent={recent}
        onChange={(code) => {
          // A journey can't start where it ends, so picking To's station as From
          // clears To.
          setPair({
            from: code,
            to: code !== undefined && code === to.value ? undefined : to.value,
          });
        }}
      />
      <button type="button" class="swap" aria-label="Swap from and to" onClick={swap}>
        <span aria-hidden="true">⇅</span>
      </button>
      <StationPicker
        id="to"
        label="To"
        stations={timetable.stations}
        lines={timetable.lines}
        value={to.value}
        recent={recent}
        unavailable={{ code: from.value, note: "same as From" }}
        onChange={(code) => {
          to.value = code;
        }}
      />
    </div>
  );
}
