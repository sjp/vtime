import type { StationIndex } from "../core/stationIndex.ts";
import type { Station } from "../core/timetable.ts";
import { focusFrom, focusResultsNext } from "./focus.ts";
import { recents, removeRecent, setPair } from "./state.ts";

/**
 * Recently searched pairs as one-tap chips, each with a button that forgets it. Pairs
 * with a station the timetable no longer has are left out. Each of these buttons goes
 * away when used, so focus moves on rather than falling back to the page: picking a pair
 * moves it to the trains' heading, and removing one moves it to the next chip, or the
 * previous one if it was last, or the From field once none are left.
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
                focusResultsNext();
                setPair(pair);
              }}
            >
              {label}
            </button>
            <button
              type="button"
              class="chip-remove"
              aria-label={`Remove ${label} from recent searches`}
              onClick={(event) => {
                // The other chips keep their elements, so the one to move to can take
                // focus before this one goes.
                const chip = event.currentTarget.closest("li");
                const other = chip?.nextElementSibling ?? chip?.previousElementSibling;
                const next = other?.querySelector<HTMLElement>(".chip-pick");
                if (next === null || next === undefined) {
                  focusFrom();
                } else {
                  next.focus();
                }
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
