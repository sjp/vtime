# vtime

vtime is a static single-page app for V/Line regional trains. It answers the question
"which train on this departure board do I get on?" It is built with Vite, Preact and
signals, and hosted on GitHub Pages at <https://sjp.github.io/vtime/>.

## Development

- `npm run dev` starts the dev server.
- `npm run build` type-checks and builds into `dist/`; `npm run preview` serves that build.
- `npm test` runs the unit tests (`npm run test:coverage` also reports coverage).
- `npm run test:browser` runs the Playwright tests against the production build. Install
  the browsers first with `npx playwright install --with-deps chromium firefox webkit`.
- `npm run check` lints, checks formatting and reports unused exports; `npm run fmt`
  formats the code.
- `npm run timetable` downloads the GTFS Schedule feed and builds the V/Line timetable
  into `public/timetable.json` (not committed) for the dev server. It refuses to write a
  timetable that fails its sanity checks. Its options, such as building from a local
  feed, are described at the top of `scripts/build-timetable.ts`.
- `npm run timetable:fixture` rebuilds `timetable.json` in each GTFS test fixture under
  `scripts/fixtures/`. CI fails if the committed copies are out of date.

## Melbourne time

Timetables, departure times and "today" are always in Melbourne time, whatever the
device's time zone, so a phone set to another zone still shows the times on the station
board. `src/core/time.ts` is the only module that converts between instants, dates and
clock times. Everything else calls its helpers and never reads local time from a `Date`:
the lint rule `no-restricted-properties` in `.oxlintrc.json` fails `npm run check` on
calls such as `getHours()`, `toLocaleTimeString()` or `Intl.DateTimeFormat` anywhere else.
Its unit tests run under several device time zones to prove the result doesn't change.

## Licence

Timetable data © State of Victoria (Department of Transport and Planning), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and available from
<https://opendata.transport.vic.gov.au/>.
