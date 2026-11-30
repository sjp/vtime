import { useRef } from "preact/hooks";
import type { Timetable } from "../core/timetable.ts";
import { NearestButton, NearestNotice, OpenInOwnTab } from "./Nearest.tsx";
import { canLocate, isFramed, useNearest } from "./nearest.ts";
import { StationPicker } from "./StationPicker.tsx";
import { from, recents, setPair, swap, to } from "./state.ts";

function chooseFrom(code: string | undefined): void {
  // A journey can't start where it ends, so picking To's station as From clears To.
  setPair({
    from: code,
    to: code !== undefined && code === to.value ? undefined : to.value,
  });
}

/**
 * The From and To stations, with a button between them that swaps them, and a button
 * beside From, also offered at the top of its list, that sets it to the nearest station.
 * Inside another site's frame, a link to open the app in its own tab takes that button's
 * place, so a framing site can't get the user to share their location through it.
 */
export function SearchForm({ timetable }: { timetable: Timetable }) {
  const recent = recents.value.flatMap((pair) => [pair.from, pair.to]);
  const nearest = useNearest(timetable.stations, chooseFrom);
  const nearestButton = useRef<HTMLButtonElement>(null);
  const framed = isFramed();
  const located = !framed && canLocate();
  /** Puts focus back on the Nearest button when the notice's button it was on goes. */
  const thenRefocus = (action: () => void) => () => {
    action();
    nearestButton.current?.focus();
  };
  return (
    <>
      <div class="search-form">
        <StationPicker
          id="from"
          label="From"
          stations={timetable.stations}
          lines={timetable.lines}
          value={from.value}
          recent={recent}
          action={
            located
              ? {
                  label: "Nearest station",
                  detail: "Uses your location, which stays on this device",
                  icon: "📍",
                  onPick: nearest.locate,
                }
              : undefined
          }
          onChange={chooseFrom}
        >
          {framed ? (
            <OpenInOwnTab />
          ) : (
            located && (
              <NearestButton
                busy={nearest.status.kind === "busy"}
                onClick={nearest.locate}
                buttonRef={nearestButton}
              />
            )
          )}
        </StationPicker>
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
      {located && (
        <NearestNotice
          status={nearest.status}
          onUse={thenRefocus(nearest.chooseFar)}
          onDismiss={thenRefocus(nearest.dismiss)}
        />
      )}
    </>
  );
}
