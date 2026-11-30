# Synthetic GTFS feed: the start of daylight saving

A tiny hand-written feed for the night daylight saving starts in Melbourne: at 02:00
AEST on Sunday 2026-10-04 the clocks jump forward to 03:00 AEDT. It is laid out like the
real V/Line feed (UTF-8 byte order marks except on `agency.txt`, CRLF line endings,
every field quoted, the same columns), and reuses the agency, route and stations of the
`gtfs-synthetic` feed, which covers the end of daylight saving in April 2027.

It is a feed of its own, rather than more trips in `gtfs-synthetic`, so that neither
feed's calendar spans the six empty months between the two changes.

## Services

| Service | Runs                     | Tests                                                                                                           |
| ------- | ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `SA`    | Saturday 2026-10-03 only | A service day whose times past 24:00 run into the change. Its noon is AEST, so minute 0 is 00:00 AEST           |
| `SU`    | Sunday 2026-10-04 only   | The day daylight saving starts. Its noon is AEDT, so GTFS's "noon minus 12 hours" is 23:00 AEST on the Saturday |

## Trips

Every trip is pick-up only at its first stop and set-down only at its last, as in the
real feed.

| Train | Service | Stops                                      | Tests                                                                                                                                                                                                               |
| ----- | ------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9101  | `SA`    | NTH 22:00, MID 22:30, EST 23:00, STH 23:30 | A plain Saturday evening trip, before the change                                                                                                                                                                    |
| 9102  | `SA`    | NTH 25:30, MID 26:00, EST 26:30, STH 27:00 | Runs through the change: NTH 25:30 is 01:30 AEST, MID 26:00 is 02:00 AEST, the instant the clocks jump to 03:00 AEDT, EST is 03:30 AEDT and STH 04:00 AEDT. 90 minutes                                              |
| 9103  | `SU`    | NTH 06:00, MID 06:30, EST 07:00, STH 07:30 | Sunday's first trip, at 06:00 AEDT: four and a half hours after 9102 leaves Northgate by the clock, but three and a half in fact                                                                                    |
| 9104  | `SU`    | STH 08:00, EST 08:30, MID 09:00, NTH 09:30 | The trip back towards the city (`direction_id` 1)                                                                                                                                                                   |
| 9105  | `SU`    | NTH 01:00, MID 01:20, EST 01:40, STH 02:00 | Sunday's times count from 23:00 AEST on the Saturday, so 01:00 is 00:00 AEST and this trip leaves before Saturday's 9102. A search must look at Sunday's service day before it can be sure of the trains after 9102 |

## Timetable

`timetable.json` is this feed built into the app's timetable format by
`npm run timetable:fixture`, treating 2026-10-03 as the build date. Rebuild it whenever
the feed files or the build script change; CI fails if the committed copy is out of date.

## Licence

Written by hand for this project's tests; it contains no third-party data.
