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
  Every test page gets the 2026-11-27 fixture's timetable and a clock starting at Monday
  2026-11-30 18:00 Melbourne time (see `e2e/guard.ts`); a test opts out with
  `test.use({ timetable: false, melbourneTime: false })`. With `E2E_REAL_DATA=1` it also checks the real timetable the build serves: run
  `npm run timetable` first so the build includes one.
- `npm run check` lints, checks formatting and reports unused exports; `npm run fmt`
  formats the code.
- `npm run timetable` downloads the GTFS Schedule feed and builds the V/Line timetable
  into `public/timetable.json` (not committed) for the dev server. It refuses to write a
  timetable that fails its sanity checks. Its options, such as building from a local
  feed, are described at the top of `scripts/build-timetable.ts`.
- `npm run timetable:fixture` rebuilds `timetable.json` in each GTFS test fixture under
  `scripts/fixtures/`. CI fails if the committed copies are out of date.
  `npm run timetable:fixture -- --dev` instead copies the 2026-11-27 fixture's timetable
  into `public/` for the dev server, which warns at startup when it has no timetable.

## Timetable data and deployment

`timetable.json` is never committed. The **Timetable** workflow
(`.github/workflows/timetable.yml`) builds it from the GTFS Schedule feed every Sunday
morning, Melbourne time, and publishes it with `feed-meta.json` (the feed's ETag and
Last-Modified, the build time, trip and station counts, and the dates it covers) as assets
of the GitHub Release tagged `timetable-data`. It skips the build when the feed's ETag
hasn't changed, unless it is run by hand with **force**. When it publishes a new timetable
it starts **CI**, which deploys the site. If the build's sanity checks fail, nothing is
uploaded and the site keeps the last good timetable.

Every deploy from `main` downloads `timetable.json` from that release into `dist/` and
checks with `scripts/check-timetable.ts` that it is valid and covers today. Pull requests
and branches build and test against the committed fixtures only.

To set up a new copy of the repository:

1. In **Settings → Pages**, set **Source** to **GitHub Actions**.
2. In **Actions**, run the **Timetable** workflow once by hand to create the release.
3. That run starts **CI**, which deploys the site. Later pushes to `main` deploy as usual.

## Shareable links and what the app remembers

The search is kept in the address, so it can be shared or bookmarked:
`?from=SSS&to=LRA&at=2026-11-30T18:00&view=board`, where every parameter is optional,
stations are station codes and `at` is a Melbourne date and time (no `at` means now).
Changing the stations adds a history entry, so Back returns to the previous search; other
changes replace the address. A station code the timetable doesn't have is dropped with a
notice.

The app stores the last stations (`vtime:last`), up to six recent pairs (`vtime:recents`)
and the last view (`vtime:view`) in `localStorage`, as JSON with a version number. A link
with stations in it takes precedence over the stored ones. Without storage, for example in
some private browsing modes, the app works the same but forgets between visits.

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
<https://opendata.transport.vic.gov.au/>. This covers the GTFS test fixtures under
`scripts/fixtures/` and the `timetable.json` published on the `timetable-data` release,
which are derived from that data.
