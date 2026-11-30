# vtime

vtime answers the question **"which V/Line train on this departure board do I get on?"**
It is a static single-page app for Victoria's regional trains, hosted on GitHub Pages at
<https://sjp.github.io/vtime/>.

## The problem

Departure boards at V/Line stations, especially Southern Cross in Melbourne, list each
train only by where it terminates: "Waurn Ponds", "Warrnambool", "Wendouree". If you're
going to a station along the way, such as Lara, you have to know which of those terminals
serve it, and even that isn't enough, because trains to the same terminal can stop at
different stations. On a Monday evening the 19:25 to Warrnambool stops at Geelong but not
at Lara, while every Waurn Ponds train stops at both.

## What it does

- Pick a **from** and a **to** station (searchable, with recent stations first and a
  button for the station nearest you), or swap them round.
- **Trains** lists only the direct trains that stop at both, the way the board shows
  them: `20:35  Waurn Ponds`, a live `in 12 min` countdown, `arr Lara 21:25` and the
  train number. **Board** lists every departure from the station, marked ✓ or ✗ for
  whether it stops at your destination. The tab you used last is remembered.
- Times start from now in Melbourne time, or from any date and time you choose, with
  buttons for earlier and later trains.
- Tap a train to see its whole stopping pattern.
- It warns when the date is outside the timetable it has, when the feed that timetable
  came from last changed more than 21 days ago and the timetable ends within two weeks
  (a feed that still covers the weeks ahead is most likely just unchanged), and when a
  date has under 60 % of the usual number of trains for its weekday, which usually means
  planned works with replacement coaches.
- The search lives in the address, so it can be bookmarked or shared, and the app
  reopens on your last pair of stations.
- After one visit it works offline, for when the train is out of signal. It then says
  it's showing the timetable saved on an earlier visit, and on which day.

It has no live data: no platforms, delays or cancellations. Check
[vline.com.au](https://www.vline.com.au/) before you travel.

## How it works

```
GTFS Schedule feed ──► Timetable workflow ──► timetable-data release ──► CI deploy ──► GitHub Pages
 (Transport Victoria    (weekly; rebuilds       (timetable.json,          (downloads it     (the browser
  open data)             when the feed           feed-meta.json)           into dist/)       searches it
                         changes)                                                            locally)
```

There's no server. A scheduled workflow turns the public GTFS Schedule feed into one
compact `timetable.json` of V/Line trains, the site downloads it once, and every search
runs in the browser.

A small hand-written service worker (`src/worker/serviceWorker.ts`, served as `sw.js`)
keeps the app working offline. When it installs, it saves the page, the build's files (the
list is filled in at build time by `config/serviceWorker.ts`) and the timetable, and from
then on serves the page and files from that copy. It serves the timetable
stale-while-revalidate: the saved copy at once, while it fetches a fresh one for next time;
if that fetch fails, the app says it's offline and when its copy was saved. A deploy brings
a new worker, which installs in the background; the next page load gets the new version,
and the new worker takes over unless another tab still runs the old one. There's no "new
version available" prompt, and a running page never changes version under it. Browser
tests block the worker, so that their routes serve the test data, except the tests of the
worker itself.

## Development

To run the app locally, get a timetable and start the dev server:

```sh
npm ci
npm run timetable                    # the real feed, or
npm run timetable:fixture -- --dev   # the committed 2026-11-27 fixture, offline
npm run dev
```

- `npm run dev` starts the dev server.
- `npm run build` type-checks and builds into `dist/`; `npm run preview` serves that build.
- `npm test` runs the app's unit tests with Vitest (`npm run test:coverage` also reports
  coverage). It doesn't run the `scripts/` tests; `npm run check` does.
- `npm run test:browser` runs the Playwright tests against the production build. Install
  the browsers first with `npx playwright install --with-deps chromium firefox webkit`.
  Every test page gets the 2026-11-27 fixture's timetable and a clock starting at Monday
  2026-11-30 18:00 Melbourne time (see `e2e/guard.ts`); a test opts out with
  `test.use({ timetable: false, melbourneTime: false })`. With `E2E_REAL_DATA=1` it also checks the real timetable the build serves: run
  `npm run timetable` first so the build includes one.
- `npm run check` lints and type-checks (oxlint with `typeCheck`), checks formatting,
  reports unused exports and runs every `scripts/` test with `node --test`; `npm run fmt`
  formats the code.
- `npm run images` redraws the icons and the link preview picture in `public/` from
  `scripts/generate-site-images.ts`. CI fails if the committed copies are out of date.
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
of the GitHub Release tagged `timetable-data`. `feed-meta.json` also records a fingerprint
of the build: the timetable format version and a hash of the build script and every module
it imports (listed in `scripts/build-fingerprint.ts`). The workflow skips the build only
when both the feed's ETag and that fingerprint are unchanged, unless it is run by hand with
**force**. It also runs on every push to `main` that changes one of those files, so a fix to
the build code is published and deployed without waiting for the feed to change. If the
build's sanity checks fail, nothing is uploaded and the site keeps the last good timetable.
Besides checking the format, they require trains on each of the next 15 days, trains in
both directions at a handful of main stations (including Albury and Shepparton, the ends of
the Seymour line's two branches), station locations inside Victoria and southern New South
Wales, and train numbers that fit in a link. They also fail when trips or stations fell by
more than 25% since the previous build; if such a fall is real, run the workflow by hand
with **force** to publish it. The build runs with a read-only token and without npm install
scripts; separate jobs that run only `gh` hold the write tokens that publish the release
and start CI.

The new `timetable.json` goes up first and `feed-meta.json` last, so the release's ETag only
moves on once its timetable is in place. The timetable it replaces is kept on the release as
`timetable.prev.json`. If an upload fails partway, the next run finds the old ETag or a
missing asset and builds again, without needing **force**.

After publishing, the workflow starts **CI**, which deploys the site, and waits for it, so a
failed deploy fails the Timetable run too and GitHub notifies the owner. When the feed hasn't
changed, the workflow still compares the ETag of the timetable the live site serves with the
release's, and deploys again if the site is behind, so a failed deploy is retried by the next
weekly run.

Every deploy from `main` downloads `timetable.json` from that release into `dist/` and
checks with `scripts/check-timetable.ts` that it is valid and covers today. Pull requests
and branches build and test against the committed fixtures only. Each deploy also serves the
hashed `assets/` bundles of the two deploys before it, so a browser still holding an older
`index.html` (Pages lets it cache that for 10 minutes) doesn't get a blank page.

A change to the timetable format (a new `FORMAT_VERSION` in `src/core/timetable.ts`) needs
no manual step. Merge it as usual: the push starts both CI and the Timetable workflow. CI's
deploy fails at the timetable check, with a message that the published timetable is in the
old format, because the release still holds it. The Timetable run rebuilds the timetable in
the new format, publishes it and starts CI again, and that run deploys. If the Timetable run
didn't start or failed, run it by hand (**force** isn't needed).

If a new timetable breaks the site, so that its deploys fail, roll back to the previous one:

```sh
gh release download timetable-data --pattern timetable.prev.json
mv timetable.prev.json timetable.json
gh release upload timetable-data timetable.json --clobber
gh workflow run ci.yml --ref main
```

The release keeps the newer `feed-meta.json`, so the weekly run doesn't rebuild the same feed,
and builds again as soon as the feed changes.

Every Timetable run ends by checking that the pipeline is still alive, and fails (so GitHub
emails the owner) when the timetable the live site serves, or the release's, ends within 14
days, or when the feed hasn't changed, and so produced no new build, for more than 35 days.
The feed normally changes about weekly and covers several weeks ahead, so either means the
feed, the workflow or the deploy has stalled, while the site still has two weeks of trains.

GitHub disables scheduled workflows in a public repository after 60 days without repository
activity (open Dependabot pull requests don't count unless they're merged), and emails the
owner shortly before it does. Once disabled, the weekly run stops and nothing fails, so watch
for that email. To re-enable the schedule:

1. Open the repository's **Actions** tab and choose the **Timetable** workflow.
2. Click **Enable workflow** in the banner that says the workflow was disabled (or run
   `gh workflow enable timetable.yml`).
3. Run the workflow by hand (**Run workflow**, or `gh workflow run timetable.yml`) to pick
   up any feed changes missed while it was off.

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

## Conventions

### Melbourne time

Timetables, departure times and "today" are always in Melbourne time, whatever the
device's time zone, so a phone set to another zone still shows the times on the station
board. `src/core/time.ts` is the only module that converts between instants, dates and
clock times. Everything else calls its helpers and never reads local time from a `Date`:
the lint rule `no-restricted-properties` in `.oxlintrc.json` fails `npm run check` on
calls such as `getHours()`, `toLocaleTimeString()` or `Intl.DateTimeFormat` anywhere else.
Its unit tests run under several device time zones to prove the result doesn't change.

### Where code goes

- `src/core/` holds the pure logic (time, calendars, searches, warnings). It has no DOM
  and its tests run in Node.
- `src/ui/` holds the Preact components and hooks, tested with a DOM.
- `src/worker/` holds the service worker, type-checked with the worker library in place
  of the DOM's.
- `scripts/` holds build-time code (the timetable build, fixture tools and image
  generator), tested with `node --test`. Types shared by the build script and the app
  live in `src/core/timetable.ts`, and scripts import them from there.
- `config/` holds the Vite plugins.

### Fixtures and test time

Tests never use the live feed. `scripts/fixtures/gtfs-2026-11-27/` is a trimmed copy of the
real feed published on 2026-11-27, and `scripts/fixtures/gtfs-synthetic/` is a small
made-up feed for edge cases. Each has the `timetable.json` the build script makes of it,
which `npm run timetable:fixture` regenerates. Unit tests run on a fake clock set to
Monday 2026-11-30 18:00 Melbourne time (`src/test/fakeClock.ts`), and the browser tests
start their clock at the same moment, so results match the fixture timetable.

## Disclaimer

vtime is an unofficial app. It is not affiliated with, endorsed by or connected to V/Line
or Transport Victoria. Timetables can change at short notice, so check
[vline.com.au](https://www.vline.com.au/) before you travel.

## Licence

The code is licensed under the [MIT licence](LICENSE). The MIT licence covers only the
code, not the timetable data.

Timetable data © State of Victoria (Department of Transport and Planning), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and available from
<https://opendata.transport.vic.gov.au/>. This covers the GTFS test fixtures under
`scripts/fixtures/` and the `timetable.json` published on the `timetable-data` release,
which are derived from that data.
