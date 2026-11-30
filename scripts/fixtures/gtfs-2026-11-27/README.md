# Trimmed V/Line GTFS feed, published 2026-11-27

A slice of the real V/Line regional train timetable, kept so tests can check search
results against known answers long after this timetable stops being current.

## Source

- Dataset: GTFS Schedule, <https://opendata.transport.vic.gov.au/dataset/gtfs-schedule>
- Download: <https://opendata.transport.vic.gov.au/dataset/3f4e292e-7f8a-4ffe-831f-1953be0fe448/resource/8af7737c-5c9e-4022-aa98-911aa04370a7/download/gtfs.zip>
- `Last-Modified: Sat, 28 Nov 2026 00:02:14 GMT`
- The V/Line train feed is `1/google_transit.zip` inside that archive.

## What's kept

- Geelong (`GEL`) and Warrnambool (`WBL`) trips, picked by the `-GEL-` and `-WBL-`
  segments of `trip_id`, whose services run on any day from 2026-11-29 to 2026-12-01.
  That's services `T3` (Sunday 29th) and `T0_2` (Monday 30th and Tuesday 1st): 233
  trips and 3,200 stop times.
- The stops those trips use, plus their parent stations.
- `agency.txt`, the two routes, and the `calendar.txt` and `calendar_dates.txt` rows for
  the kept services (no exceptions apply to them, so `calendar_dates.txt` is header only).

Every kept row is byte for byte as published: the same columns, quoting, CRLF line
endings and UTF-8 byte order marks (which `agency.txt` lacks, and which has no final
newline). The only things removed are the `shape_id` and `shape_dist_traveled` columns,
and the `levels`, `pathways`, `transfers` and `shapes` files.

## Known results

Searching Monday 2026-11-30 from Southern Cross (`vic:rail:SSS`) gives these trains,
which match V/Line's own journey planner:

- to Lara (`vic:rail:LRA`), departing 18:00 or later: 8791, 8795, 8797, 8799, 8803,
  8807, 8811, 8813, 8815, 8817 (arrives 00:20 next day), 8819 and 8821 (departing
  24:15 and 25:15 on the 30th's service day), all to Waurn Ponds.
- to Geelong (`vic:rail:GEL`), departing 19:00 to 20:00: 8869 at 19:25 to Warrnambool,
  8799 at 19:33 and 8803 at 19:55. Train 8869 doesn't stop at Lara, so it must not
  appear in the Lara search.

## Timetable

`timetable.json` is this feed built into the app's timetable format by
`npm run timetable:fixture`, which records the feed's `Last-Modified` above and treats
2026-11-29 as the build date. Rebuild it whenever the feed files or the build script
change; CI fails if the committed copy is out of date.

## Regenerating

Download and extract the feed somewhere outside the repository (the outer archive is
about 294 MB), then run:

```sh
unzip gtfs.zip 1/google_transit.zip
unzip 1/google_transit.zip -x shapes.txt -d feed
node scripts/trim-gtfs.ts feed scripts/fixtures/gtfs-2026-11-27
```

## Licence

Contains data from the GTFS Schedule feed © State of Victoria (Department of Transport
and Planning), licensed under the Creative Commons Attribution 4.0 International licence
(CC BY 4.0, <https://creativecommons.org/licenses/by/4.0/>). The data has been trimmed
as described above. This licence applies to the data files in this folder, not to the
code in this repository.
