/** The app: for now a heading and the timetable data attribution. */
export function App() {
  return (
    <>
      <main>
        <h1>vtime</h1>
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
