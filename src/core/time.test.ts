import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  addDays,
  dayOffset,
  formatClock,
  formatCountdown,
  formatDay,
  formatLocalDateTime,
  isDeviceInMelbourneZone,
  melbourneParts,
  parseLocalDateTime,
  serviceInstant,
  weekdayOf,
} from "./time.ts";

const MINUTE = 60_000;

/** Monday 2026-11-30 18:00 AEDT, where the fake clock starts. */
const TEST_TIME = Date.UTC(2026, 10, 30, 7, 0, 0);

// Every expectation must hold whatever the device's time zone is, so the whole suite runs
// once per zone. Node applies a change to the TZ environment variable immediately.
const ZONES = [
  { zone: "Australia/Melbourne", gmt: "GMT+1100", melbourne: true },
  { zone: "UTC", gmt: "GMT+0000", melbourne: false },
  { zone: "America/New_York", gmt: "GMT-0500", melbourne: false },
];

describe.each(ZONES)("with the device in $zone", ({ zone, gmt, melbourne }) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  test("the device time zone has really changed", () => {
    expect(new Date(TEST_TIME).toString()).toContain(gmt);
  });

  test("isDeviceInMelbourneZone tells whether the device is on Melbourne time", () => {
    expect(isDeviceInMelbourneZone()).toBe(melbourne);
  });

  describe("melbourneParts", () => {
    test("reads the fake clock as Monday 2026-11-30, 18:00", () => {
      expect(melbourneParts(Date.now())).toEqual({ date: "20261130", minutes: 1080, weekday: 0 });
    });

    test("reads local midnight as minute 0 of the new date", () => {
      expect(melbourneParts(Date.UTC(2026, 10, 30, 13, 0))).toEqual({
        date: "20261201",
        minutes: 0,
        weekday: 1,
      });
    });

    test("uses AEST in winter", () => {
      expect(melbourneParts(Date.UTC(2026, 6, 1, 0, 30))).toEqual({
        date: "20260701",
        minutes: 630,
        weekday: 2,
      });
    });
  });

  describe("addDays and weekdayOf", () => {
    test("cross month, year and leap-day boundaries", () => {
      expect(addDays("20261130", 1)).toBe("20261201");
      expect(addDays("20261231", 1)).toBe("20270101");
      expect(addDays("20270301", -1)).toBe("20270228");
      expect(addDays("20280301", -1)).toBe("20280229");
      expect(addDays("20261130", 0)).toBe("20261130");
      expect(addDays("20261130", 365)).toBe("20271130");
    });

    test("are unaffected by daylight saving changes", () => {
      expect(addDays("20261003", 1)).toBe("20261004");
      expect(addDays("20261004", 1)).toBe("20261005");
      expect(addDays("20270404", -1)).toBe("20270403");
    });

    test("weekdayOf counts from Monday as 0, as GTFS calendar.txt does", () => {
      expect(weekdayOf("20261130")).toBe(0);
      expect(weekdayOf("20261201")).toBe(1);
      expect(weekdayOf("20261205")).toBe(5);
      expect(weekdayOf("20261206")).toBe(6);
      expect(weekdayOf("19700101")).toBe(3);
      expect(weekdayOf("19691231")).toBe(2);
    });

    test("reject malformed dates", () => {
      expect(() => addDays("2026-11-30", 1)).toThrow(RangeError);
      expect(() => weekdayOf("")).toThrow(RangeError);
    });
  });

  describe("serviceInstant", () => {
    test("counts from local midnight on an ordinary day", () => {
      expect(serviceInstant("20261130", 1080)).toBe(TEST_TIME);
      expect(serviceInstant("20261130", 0)).toBe(Date.UTC(2026, 10, 29, 13, 0));
    });

    test("puts a 25:15 trip time at 01:15 AEDT the next morning", () => {
      expect(serviceInstant("20261130", 1515)).toBe(Date.UTC(2026, 10, 30, 14, 15));
      expect(formatClock(serviceInstant("20261130", 1515))).toBe("01:15");
    });

    // Daylight saving ends at 03:00 AEDT on Sunday 2027-04-04, when the clocks go back to
    // 02:00 AEST. Noon that day is AEST (UTC+10), 02:00Z, so the service day starts 12
    // hours earlier at 2027-04-03T14:00Z. That is 01:00 AEDT on the 4th, an hour after
    // local midnight, so minute 0 is 01:00, not 00:00.
    test("starts the day daylight saving ends at 01:00 AEDT, noon minus 12 hours", () => {
      expect(serviceInstant("20270404", 0)).toBe(Date.UTC(2027, 3, 3, 14, 0));
      expect(formatClock(serviceInstant("20270404", 0))).toBe("01:00");
      expect(formatClock(serviceInstant("20270404", 720))).toBe("12:00");
    });

    // Daylight saving starts at 02:00 AEST on Sunday 2026-10-04, when the clocks go
    // forward to 03:00 AEDT. Noon that day is AEDT (UTC+11), 01:00Z, so the service day
    // starts 12 hours earlier at 2026-10-03T13:00Z. That is 23:00 AEST on Saturday the
    // 3rd, an hour before local midnight, so minute 0 is 23:00 the evening before.
    test("starts the day daylight saving starts at 23:00 AEST the evening before", () => {
      expect(serviceInstant("20261004", 0)).toBe(Date.UTC(2026, 9, 3, 13, 0));
      expect(formatClock(serviceInstant("20261004", 0))).toBe("23:00");
      expect(formatClock(serviceInstant("20261004", 720))).toBe("12:00");
    });
  });

  describe("formatClock", () => {
    test("shows Melbourne time on a 24-hour clock", () => {
      expect(formatClock(TEST_TIME)).toBe("18:00");
      expect(formatClock(TEST_TIME + 155 * MINUTE)).toBe("20:35");
      expect(formatClock(Date.UTC(2026, 10, 30, 13, 0))).toBe("00:00");
      expect(formatClock(Date.UTC(2026, 10, 29, 22, 5))).toBe("09:05");
    });

    test("ignores seconds", () => {
      expect(formatClock(TEST_TIME + 59_999)).toBe("18:00");
    });
  });

  describe("dayOffset", () => {
    test("counts Melbourne days after the service date", () => {
      expect(dayOffset(serviceInstant("20261130", 1439), "20261130")).toBe(0);
      expect(dayOffset(serviceInstant("20261130", 1440), "20261130")).toBe(1);
      expect(dayOffset(serviceInstant("20261130", 1515), "20261130")).toBe(1);
      expect(dayOffset(serviceInstant("20261130", 2900), "20261130")).toBe(2);
      expect(dayOffset(TEST_TIME, "20261201")).toBe(-1);
    });

    test("counts minute 0 of the day daylight saving starts as the day before", () => {
      expect(dayOffset(serviceInstant("20261004", 0), "20261004")).toBe(-1);
      expect(dayOffset(serviceInstant("20261004", 60), "20261004")).toBe(0);
    });
  });

  describe("formatCountdown", () => {
    test("counts down in whole minutes, rounding down", () => {
      expect(formatCountdown(0)).toBe("now");
      expect(formatCountdown(59_999)).toBe("now");
      expect(formatCountdown(MINUTE)).toBe("in 1 min");
      expect(formatCountdown(12 * MINUTE + 30_000)).toBe("in 12 min");
      expect(formatCountdown(59 * MINUTE + 59_999)).toBe("in 59 min");
      expect(formatCountdown(60 * MINUTE)).toBe("in 1 h 00");
      expect(formatCountdown(65 * MINUTE)).toBe("in 1 h 05");
      expect(formatCountdown(125 * MINUTE)).toBe("in 2 h 05");
    });

    test("says departed once the time has passed", () => {
      expect(formatCountdown(-1)).toBe("departed");
      expect(formatCountdown(-10 * MINUTE)).toBe("departed");
    });

    test("is exact across midnight, computed from instants", () => {
      const now = serviceInstant("20261130", 1430);
      expect(formatCountdown(serviceInstant("20261130", 1445) - now)).toBe("in 15 min");
      expect(formatCountdown(serviceInstant("20261201", 5) - now)).toBe("in 15 min");
    });
  });

  describe("formatDay", () => {
    test("writes a date as a short weekday, day and month", () => {
      expect(formatDay("20261130")).toBe("Mon 30 Nov");
      expect(formatDay("20261201")).toBe("Tue 1 Dec");
      expect(formatDay("20270126")).toBe("Tue 26 Jan");
    });

    test("rejects anything but a YYYYMMDD date", () => {
      expect(() => formatDay("2026-12-01")).toThrow(RangeError);
    });
  });

  describe("parseLocalDateTime", () => {
    test("reads a date and time as Melbourne time", () => {
      expect(parseLocalDateTime("2026-11-30T18:00")).toBe(TEST_TIME);
      expect(parseLocalDateTime("2026-11-30T18:00:00")).toBe(TEST_TIME);
      expect(parseLocalDateTime("2026-11-30T18:00:59.999")).toBe(TEST_TIME);
      expect(parseLocalDateTime("2026-07-01T10:30")).toBe(Date.UTC(2026, 6, 1, 0, 30));
    });

    // The clocks jump from 02:00 AEST to 03:00 AEDT on 2026-10-04, so 02:30 never
    // happens. It moves forward an hour to 03:30 AEDT.
    test("moves a time skipped by daylight saving forward", () => {
      expect(parseLocalDateTime("2026-10-04T02:30")).toBe(Date.UTC(2026, 9, 3, 16, 30));
      expect(parseLocalDateTime("2026-10-04T02:00")).toBe(Date.UTC(2026, 9, 3, 16, 0));
      expect(parseLocalDateTime("2026-10-04T01:59")).toBe(Date.UTC(2026, 9, 3, 15, 59));
      expect(parseLocalDateTime("2026-10-04T03:00")).toBe(Date.UTC(2026, 9, 3, 16, 0));
    });

    // The clocks go back from 03:00 AEDT to 02:00 AEST on 2027-04-04, so 02:30 happens
    // twice. The earlier one, in AEDT, wins.
    test("takes the earlier of two times repeated by daylight saving", () => {
      expect(parseLocalDateTime("2027-04-04T02:30")).toBe(Date.UTC(2027, 3, 3, 15, 30));
      expect(parseLocalDateTime("2027-04-04T03:00")).toBe(Date.UTC(2027, 3, 3, 17, 0));
      expect(parseLocalDateTime("2027-04-04T01:59")).toBe(Date.UTC(2027, 3, 3, 14, 59));
    });

    test.each([
      "",
      "now",
      "2026-11-30",
      "2026-11-30 18:00",
      "2026-11-30T18:00Z",
      "2026-11-30T18:00+11:00",
      "2026-11-30T24:00",
      "2026-11-30T18:60",
      "2026-02-29T10:00",
      "2026-13-01T10:00",
      "2026-11-31T10:00",
      "26-11-30T18:00",
    ])("rejects %j", (text) => {
      expect(parseLocalDateTime(text)).toBeUndefined();
    });
  });

  describe("formatLocalDateTime", () => {
    test("writes an instant's Melbourne date and time, dropping seconds", () => {
      expect(formatLocalDateTime(TEST_TIME)).toBe("2026-11-30T18:00");
      expect(formatLocalDateTime(TEST_TIME + 59_999)).toBe("2026-11-30T18:00");
      expect(formatLocalDateTime(Date.UTC(2026, 6, 1, 0, 30))).toBe("2026-07-01T10:30");
    });

    test("round-trips through parseLocalDateTime, across daylight saving changes", () => {
      for (const text of ["2026-10-04T01:59", "2026-10-04T03:00", "2027-04-04T02:30"]) {
        expect(formatLocalDateTime(parseLocalDateTime(text) ?? Number.NaN)).toBe(text);
      }
    });
  });
});
