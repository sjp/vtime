import type { Signal } from "@preact/signals";
import type { Station } from "../core/timetable.ts";
import { from, swap, to } from "./state.ts";

/**
 * A plain list of stations, A–Z, with nothing chosen at first. The value is the station
 * code.
 */
function StationSelect({
  id,
  label,
  stations,
  value,
}: {
  id: string;
  label: string;
  stations: readonly Station[];
  value: Signal<string | undefined>;
}) {
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <select
        id={id}
        value={value.value ?? ""}
        onChange={(event) => {
          const code = event.currentTarget.value;
          value.value = code === "" ? undefined : code;
        }}
      >
        <option value="">Choose a station</option>
        {stations.map((station) => (
          <option key={station.code} value={station.code}>
            {station.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The From and To stations, with a button between them that swaps them. */
export function SearchForm({ stations }: { stations: readonly Station[] }) {
  const sorted = stations.toSorted((a, b) => a.name.localeCompare(b.name, "en"));
  return (
    <div class="search-form">
      <StationSelect id="from" label="From" stations={sorted} value={from} />
      <button type="button" class="swap" aria-label="Swap from and to" onClick={swap}>
        <span aria-hidden="true">⇅</span>
      </button>
      <StationSelect id="to" label="To" stations={sorted} value={to} />
    </div>
  );
}
