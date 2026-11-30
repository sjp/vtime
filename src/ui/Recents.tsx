import type { StationIndex } from "../core/stationIndex.ts";
import type { Station } from "../core/timetable.ts";
import { recents, removeRecent, setPair } from "./state.ts";

/**
 * Recently searched pairs as one-tap chips, each with a button that forgets it. Pairs
 * with a station the timetable no longer has are left out.
 */
export function Recents({
  stations,
  index,
}: {
  stations: readonly Station[];
  index: StationIndex;
}) {
  const name = (code: string) => {
    const station = index.stationByCode.get(code);
    return station === undefined ? undefined : stations[station]?.name;
  };
  const chips = recents.value.flatMap((pair) => {
    const fromName = name(pair.from);
    const toName = name(pair.to);
    return fromName === undefined || toName === undefined
      ? []
      : [{ pair, label: `${fromName} → ${toName}` }];
  });
  if (chips.length === 0) {
    return null;
  }
  return (
    <section class="recents" aria-labelledby="recents-heading">
      <h2 id="recents-heading">Recent</h2>
      <ul>
        {chips.map(({ pair, label }) => (
          <li key={`${pair.from}>${pair.to}`} class="chip">
            <button
              type="button"
              class="chip-pick"
              onClick={() => {
                setPair(pair);
              }}
            >
              {label}
            </button>
            <button
              type="button"
              class="chip-remove"
              aria-label={`Remove ${label} from recent searches`}
              onClick={() => {
                removeRecent(pair);
              }}
            >
              <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
