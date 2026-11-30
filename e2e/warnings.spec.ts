import { expect, test } from "./guard.ts";

test("says there's no data after the timetable's last date for a shared link past it", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA&at=2026-12-05T07:00");
  await expect(page.locator(".warning")).toHaveText(["No timetable data after Tue 1 Dec 2026."]);
  await page.getByRole("button", { name: "Departing: Sat 5 Dec 07:00" }).click();
  await page.getByRole("button", { name: "Now" }).click();
  await expect(page.locator(".warning")).toHaveCount(0);
  await expect(page.locator(".journey").first()).toContainText("18:12");
});

test("explains why a date typed after the timetable's last date isn't searched", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA");
  await page.getByRole("button", { name: "Departing: Now" }).click();
  const field = page.getByLabel("Depart after");
  await field.fill("2026-12-05T07:00");
  await expect(field).toHaveAccessibleDescription("No timetable data after Tue 1 Dec 2026.");
  await expect(page.locator(".journey").first()).toContainText("18:12");
  await field.fill("2026-12-01T07:00");
  await expect(field).toHaveAccessibleDescription("");
  await expect(page.locator(".journey").first()).toContainText("07:05");
});

test.describe("22 days after the feed last changed, with the data ending soon", () => {
  test.use({ melbourneTime: "2026-12-20T18:00" });

  test("says the data may be out of date, above the trains and the board", async ({ page }) => {
    // A time the data covers, so only the data's age is warned about.
    await page.goto("./?from=SSS&to=LRA&at=2026-11-30T18:00");
    const stale = "Timetable data last updated 22 days ago; it may be out of date.";
    await expect(page.locator(".warning")).toHaveText([stale]);
    await page.getByRole("tab", { name: "Board" }).click();
    await expect(page.locator(".warning")).toHaveText([stale]);
    // Now is past the data too, which comes first.
    await page.getByRole("button", { name: "Departing: Mon 30 Nov 18:00" }).click();
    await page.getByRole("button", { name: "Now" }).click();
    await expect(page.locator(".warning")).toHaveText([
      "No timetable data after Tue 1 Dec 2026.",
      stale,
    ]);
  });
});
