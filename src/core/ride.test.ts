import { describe, expect, test } from "vitest";
import { alightIndex, boardIndex } from "./ride.ts";
import { NO_DROPOFF, NO_PICKUP, type StopTuple } from "./timetable.ts";

/** A stop at `station` with the given flags; the times don't matter here. */
const stop = (station: number, flags = 0): StopTuple => [station, 0, 0, flags];

describe("boardIndex", () => {
  test("boards at the first stop at the station that picks up", () => {
    expect(boardIndex([stop(0), stop(1), stop(2), stop(1)], 1)).toBe(1);
  });

  test("skips a stop that only sets down", () => {
    expect(boardIndex([stop(0), stop(1, NO_PICKUP), stop(2), stop(1)], 1)).toBe(3);
    expect(boardIndex([stop(0), stop(1, NO_PICKUP)], 1)).toBe(-1);
  });

  test("finds nothing at a station the trip doesn't call at", () => {
    expect(boardIndex([stop(0), stop(1)], 2)).toBe(-1);
  });
});

describe("alightIndex", () => {
  test("leaves at the last stop at the station after boarding, on a loop", () => {
    expect(alightIndex([stop(0), stop(1), stop(2), stop(1)], 1, 0)).toBe(3);
  });

  test("skips a stop that only picks up", () => {
    expect(alightIndex([stop(0), stop(1), stop(2), stop(1, NO_DROPOFF)], 1, 0)).toBe(1);
    expect(alightIndex([stop(0), stop(1, NO_DROPOFF)], 1, 0)).toBe(-1);
  });

  test("never leaves at or before the stop you board at", () => {
    expect(alightIndex([stop(1), stop(0), stop(2)], 1, 1)).toBe(-1);
    expect(alightIndex([stop(0), stop(1), stop(2), stop(1)], 1, 3)).toBe(-1);
  });
});
