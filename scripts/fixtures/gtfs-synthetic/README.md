# Synthetic GTFS feed

A tiny hand-written feed with one made-up line, laid out like the real V/Line feed
(UTF-8 byte order marks except on `agency.txt`, CRLF line endings, every field quoted,
the same columns) but built so that every tricky timetable rule has a trip that tests
it. All times are Melbourne time (`Australia/Melbourne`), and all dates are in
March and April 2027.

## Stations

From Northgate (the city end) outwards:

| Parent id      | Name                        | Platforms        | Tests                                                      |
| -------------- | --------------------------- | ---------------- | ---------------------------------------------------------- |
| `vic:rail:NTH` | `Northgate Railway Station` | `90011`          |                                                            |
| `vic:rail:MID` | `Midvale Railway Station `  | `90021`, `90022` | Trailing space in the name; two platforms under one parent |
| `vic:rail:EST` | `Easton Station`            | `90031`          | `… Station`, not `… Railway Station`                       |
| `vic:rail:STH` | `Southport Railway Station` | `90041`          |                                                            |

## Services

| Service | Runs                                                              | Tests                                                                                                                                                 |
| ------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WK`    | Monday to Friday, 2027-03-29 to 2027-04-09, **except 2027-04-05** | A `calendar_dates.txt` removal (`exception_type` 2)                                                                                                   |
| `TH`    | Thursdays only, 2027-03-29 to 2027-04-11                          | A service on one weekday only                                                                                                                         |
| `WE`    | Saturdays and Sundays, 2027-04-03 to 2027-04-11                   | Service days on and before the end of daylight saving (Sunday 2027-04-04, when 03:00 AEDT becomes 02:00 AEST)                                         |
| `ADD`   | Only 2027-04-05                                                   | A `calendar_dates.txt` addition (`exception_type` 1). Its `calendar.txt` row has no weekdays, so it runs only on the added date, standing in for `WK` |

## Trips

Every trip follows the real feed's habit of pick-up only (`drop_off_type` 1) at its
first stop and set-down only (`pickup_type` 1) at its last.

| Train | Service | Stops                                                                        | Tests                                                                                                                                                                                                                        |
| ----- | ------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9001  | `WK`    | NTH 08:00, MID 08:20/08:21, EST 08:40, STH 09:00                             | A plain trip, with a dwell at Midvale                                                                                                                                                                                        |
| 9002  | `WK`    | NTH 23:40, MID 24:05, EST 24:25, STH 24:50                                   | Starts before midnight and arrives after it                                                                                                                                                                                  |
| 9003  | `WK`    | NTH 25:10, MID 25:35, EST 25:55, STH 26:20                                   | Departs after 24:00, so it runs early the next calendar day but belongs to the previous service day                                                                                                                          |
| 9004  | `WK`    | NTH 17:00, MID 17:20 (pick up only), EST 17:40 (set down only), STH 18:00    | A naive search would wrongly offer it for Northgate → Midvale (can't alight at Midvale) and Easton → Southport (can't board at Easton). Midvale → Easton is valid                                                            |
| 9005  | `WK`    | STH 07:00, EST 07:20, MID 07:40 (set down only, platform `90022`), NTH 08:00 | Runs towards the city (`direction_id` 1). A naive search would wrongly offer it for Midvale → Northgate. Its `trip_headsign` is empty, so the headsign falls back to the last stop's station name, Northgate Railway Station |
| 9006  | `TH`    | NTH 12:00, MID 12:20, EST 12:40                                              | Runs on Thursdays only; a short working whose headsign (Easton) isn't Southport                                                                                                                                              |
| 9007  | `ADD`   | NTH 08:05, MID 08:25/08:26, EST 08:45, STH 09:05                             | Runs only on the added date, 2027-04-05, when `WK` is removed                                                                                                                                                                |
| 9008  | `WE`    | NTH 01:30, MID 02:00, EST 02:30, STH 03:30                                   | On Sunday 2027-04-04 it runs through the end of daylight saving. GTFS measures times from noon minus 12 hours, which that day is 01:00 AEDT rather than midnight                                                             |
| 9009  | `WE`    | NTH 25:10, MID 25:40, EST 26:30, STH 27:00                                   | On Saturday 2027-04-03's service day it runs past midnight into the daylight saving change: 26:30 is 02:30 AEDT, before the clocks go back, and 27:00 is 03:00 AEDT, the instant they go back to 02:00 AEST                  |
| 9010  | `WE`    | STH 10:00, EST 10:20, MID 10:40/10:45 (platform `90022`), EST 11:05          | Calls at Easton twice. A ride from Southport to Easton leaves at the second call, and one from Easton boards at the first                                                                                                    |

## Expected searches

- Northgate → Midvale on Tuesday 2027-03-30: 9001, 9002 and 9003 only (not 9004).
- Midvale → Northgate on Tuesday 2027-03-30: nothing (9005 sets down only at Midvale).
- Easton → Southport on Tuesday 2027-03-30: 9001, 9002 and 9003 only (not 9004).
- Midvale → Easton on Tuesday 2027-03-30: 9001, 9004, 9002 and 9003.
- Northgate → Easton on Thursday 2027-04-01: 9001, 9006, 9004, 9002, 9003; on Friday
  2027-04-02 the same without 9006.
- Northgate → Southport on Monday 2027-04-05: 9007 only.
- Northgate → Southport on Sunday 2027-04-04: 9008 and 9009 (9009 from the Sunday
  service day itself, departing at 25:10, which is 01:10 AEST on Monday the 5th).
- Southport → Easton on Saturday 2027-04-03: 9010, boarding at its first stop and
  leaving at its last, the second call at Easton.

## Timetable

`timetable.json` is this feed built into the app's timetable format by
`npm run timetable:fixture`, treating 2027-03-29 as the build date. Station names lose
their trailing `Railway Station` or `Station`, so train 9005's headsign becomes
`Northgate`. Rebuild it whenever the feed files or the build script change; CI fails if
the committed copy is out of date.

## Licence

Written by hand for this project's tests; it contains no third-party data.
