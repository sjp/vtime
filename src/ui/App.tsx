import { loadTimetable, timetableState } from "./data/timetable.ts";
import { LoadError, LoadingSkeleton } from "./LoadStatus.tsx";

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

/** The app: for now a heading, the timetable's loading state and the data attribution. */
export function App() {
  const state = timetableState.value;
  return (
    <>
      <main aria-busy={state.status === "loading"}>
        <h1>vtime</h1>
        {state.status === "loading" && <LoadingSkeleton />}
        {state.status === "error" && (
          <LoadError
            kind={state.kind}
            message={state.message}
            onRetry={state.kind === "format" ? reload : retry}
          />
        )}
      </main>
      <Attribution />
    </>
  );
}

/**
 * The timetable data is licensed CC BY 4.0, which requires this attribution wherever the
 * data is shown. Every version of the app must keep it.
 */
function Attribution() {
  return (
    <footer class="attribution">
      <p>
        Timetable data © State of Victoria (Department of Transport and Planning),{" "}
        <a href="https://opendata.transport.vic.gov.au/">CC BY 4.0</a>
      </p>
    </footer>
  );
}
