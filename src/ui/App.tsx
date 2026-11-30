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
import { VlineLink } from "./Warnings.tsx";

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
  return (
    <>
      <div class="controls">
        <Notice />
        <SearchForm timetable={timetable} />
        {showRecents && <Recents stations={timetable.stations} index={index} />}
      </div>
      <ViewTabs>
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
 * A problem with the address, such as a station code the timetable doesn't have. Its
 * button goes once used, so focus moves to the From field rather than the page.
 */
function Notice() {
  const text = notice.value;
  if (text === undefined) {
    return null;
  }
  return (
    <div class="notice" role="status">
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
 * data is licensed CC BY 4.0, which requires the attribution wherever the data is shown.
 * Every version of the app must keep both.
 */
function Footer() {
  return (
    <footer class="app-footer">
      <p>
        Scheduled times only. No platforms, delays or cancellations. Check <VlineLink /> before you
        travel.
      </p>
      <p>
        Timetable data © State of Victoria (Department of Transport and Planning),{" "}
        <a href="https://opendata.transport.vic.gov.au/">CC BY 4.0</a>
      </p>
    </footer>
  );
}
