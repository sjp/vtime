import { useLayoutEffect, useRef } from "preact/hooks";
import type { StationIndex } from "../core/stationIndex.ts";
import type { Timetable } from "../core/timetable.ts";
import { BoardView } from "./BoardView.tsx";
import { loadTimetable, timetableState } from "./data/timetable.ts";
import { focusFrom } from "./focus.ts";
import { LoadError, LoadingSkeleton } from "./LoadStatus.tsx";
import { Recents } from "./Recents.tsx";
import { SearchForm } from "./SearchForm.tsx";
import { dismissNotice, from, notice, to, view } from "./state.ts";
import { StopsDialog } from "./StopsDialog.tsx";
import { TrainsView } from "./TrainsView.tsx";
import { ViewTabs } from "./ViewTabs.tsx";
import { VlineLink, Warnings } from "./Warnings.tsx";

function retry() {
  void loadTimetable();
}

/**
 * A format error means this copy of the app is older than the data it fetched, so only
 * reloading the page, which fetches the current app, can fix it.
 */
function reload() {
  location.reload();
}

/** The app: the search controls and views once the timetable loads, and the footer. */
export function App() {
  const state = timetableState.value;
  return (
    <>
      <header class="app-header">
        <h1>vtime</h1>
      </header>
      <main aria-busy={state.status === "loading"}>
        {state.status === "loading" && <LoadingSkeleton />}
        {state.status === "error" && (
          <LoadError
            kind={state.kind}
            message={state.message}
            onRetry={state.kind === "format" ? reload : retry}
          />
        )}
        {state.status === "ready" && <Shell timetable={state.timetable} index={state.index} />}
      </main>
      <Footer />
    </>
  );
}

function Shell({ timetable, index }: { timetable: Timetable; index: StationIndex }) {
  const showRecents = from.value === undefined || to.value === undefined;
  // The Board searches once From is chosen, and Trains once both stations are.
  const fromIdx = index.stationByCode.get(from.value ?? "");
  const toIdx = index.stationByCode.get(to.value ?? "");
  const searching = fromIdx !== undefined && (view.value === "board" || toIdx !== undefined);
  const controls = useRef<HTMLDivElement>(null);
  useStickyControls(controls);
  return (
    <>
      <div class="controls" ref={controls}>
        <Notice />
        <SearchForm timetable={timetable} />
        {showRecents && <Recents stations={timetable.stations} index={index} />}
      </div>
      <ViewTabs>
        <Warnings timetable={timetable} active={searching} />
        {view.value === "trains" ? (
          <TrainsView timetable={timetable} index={index} />
        ) : (
          <BoardView timetable={timetable} index={index} />
        )}
      </ViewTabs>
      <StopsDialog timetable={timetable} index={index} />
    </>
  );
}

/**
 * Keeps keyboard focus clear of the sticky controls. `--controls-height` on the root
 * element follows the controls' height, which changes with a notice or Recents, and the
 * stylesheet pads the page's scroll area by it, so scrolling to an element stops below
 * the controls. Firefox doesn't apply that padding when focus moves to an element it
 * sees as already on screen, so a focused element still under the controls is scrolled
 * into view here, which does apply it.
 */
function useStickyControls(controls: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const element = controls.current;
    if (element === null) {
      return undefined;
    }
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty("--controls-height", `${String(element.offsetHeight)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.matches(":focus-visible") &&
        !element.contains(target) &&
        target.closest("dialog") === null &&
        getComputedStyle(element).position === "sticky" &&
        target.getBoundingClientRect().top < element.getBoundingClientRect().bottom
      ) {
        target.scrollIntoView({ block: "nearest" });
      }
    };
    document.addEventListener("focusin", onFocusIn);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocusIn);
      root.style.removeProperty("--controls-height");
    };
  }, [controls]);
}

/**
 * A problem with the address, such as a station code the timetable doesn't have. Its
 * button goes once used, so focus moves to the From field rather than the page. The
 * status region stays in the page while empty, because screen readers announce changes
 * to a live region but mostly not one inserted with its text already in it.
 */
function Notice() {
  const text = notice.value;
  return (
    <div class="notice-region" role="status">
      {text !== undefined && <NoticeBox text={text} />}
    </div>
  );
}

function NoticeBox({ text }: { text: string }) {
  return (
    <div class="notice">
      <p>{text}</p>
      <button
        type="button"
        class="notice-dismiss"
        aria-label="Dismiss"
        onClick={() => {
          focusFrom();
          dismissNotice();
        }}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

/**
 * The app has no live data, so it says so and points to V/Line for delays. The timetable
 * data is licensed CC BY 4.0, which requires the attribution wherever the data is shown,
 * a link to the licence itself, and a note that the data was changed (the app shows a
 * trimmed, transformed subset of the feed). Every version of the app must keep both.
 */
function Footer() {
  return (
    <footer class="app-footer">
      <p>
        Scheduled times only. No platforms, delays or cancellations. Check <VlineLink /> before you
        travel.
      </p>
      <p>
        Timetable data © State of Victoria (Department of Transport and Planning), adapted from its{" "}
        <a href="https://opendata.transport.vic.gov.au/" target="_blank" rel="noopener noreferrer">
          GTFS Schedule feed
        </a>
        ,{" "}
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noopener noreferrer"
        >
          CC BY 4.0
        </a>
        .
      </p>
    </footer>
  );
}
