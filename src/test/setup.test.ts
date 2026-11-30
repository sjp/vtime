import { expect, test } from "vitest";

test("every test starts on the fake clock at Mon 2026-11-30 18:00 in Melbourne", () => {
  expect(Date.now()).toBe(Date.UTC(2026, 10, 30, 7, 0, 0));
});
