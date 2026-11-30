import type { Page } from "@playwright/test";
import { expect, test } from "./guard.ts";

const MINUTE = 60_000;

/** The train rows in the Trains view, in the order shown. */
function rows(page: Page) {
  return page.getByRole("listitem").filter({ has: page.locator(".journey") });
}

test("lists the next trains, then later ones past midnight under the next day", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(rows(page)).toHaveCount(8);
  await expect(rows(page).first()).toContainText("18:12");
  await expect(rows(page).first()).toContainText("Waurn Ponds");
  // The clock runs on from 18:00, so the countdown may already have rounded down.
  await expect(rows(page).first()).toContainText(/in 1[12] min/);
  await page.getByRole("button", { name: "Later trains" }).click();
  await expect(rows(page)).toHaveCount(16);
  await expect(rows(page).filter({ hasText: "23:30" })).toContainText("arr Lara 00:20+1");
  const nextDay = page.locator(".day").filter({
    has: page.getByRole("heading", { name: "Tue 1 Dec" }),
  });
  await expect(nextDay.locator(".journey-time").nth(0)).toHaveText("00:15");
  await expect(nextDay.locator(".journey-time").nth(1)).toHaveText("01:15");
});

test("lists the Warrnambool train to Geelong, but not to Lara, where it doesn't stop", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=GEL");
  const warrnambool = rows(page).filter({ hasText: "#8869" });
  await expect(warrnambool).toContainText("19:25");
  await expect(warrnambool).toContainText("Warrnambool");
  await page.goto("./?from=SSS&to=LRA");
  await expect(rows(page)).toHaveCount(8);
  await expect(rows(page).filter({ hasText: "#8869" })).toHaveCount(0);
});

test("marks a train departed once it leaves, then drops it two minutes later", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(rows(page).first()).toContainText("18:12");
  await page.clock.runFor(13 * MINUTE);
  await expect(rows(page).first()).toContainText("departed");
  await expect(rows(page).first()).toContainText("18:12");
  await page.clock.runFor(2 * MINUTE);
  await expect(rows(page).first()).toContainText("18:31");
  await expect(rows(page)).toHaveCount(8);
});

test("lists trains from a chosen date and time, and goes back to now", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await page.getByRole("button", { name: "Departing: Now" }).click();
  await page.getByLabel("Depart after").fill("2026-12-01T07:00");
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&at=2026-12-01T07:00$/);
  await expect(rows(page).first()).toContainText("07:05");
  await expect(page.locator(".journey-countdown")).toHaveCount(0);
  await page.getByRole("button", { name: "Now", exact: true }).click();
  await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  await expect(rows(page).first()).toContainText("18:12");
});

test("says when no direct trains run between two stations", async ({ page }) => {
  await page.goto("./?from=LRA&to=WBL");
  await expect(
    page.getByText(
      "No direct V/Line trains between Lara and Warrnambool. You may need to change trains.",
    ),
  ).toBeVisible();
});

test("moves focus to the first train when there are no more earlier trains", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA&at=2026-11-29T00:30");
  const earlier = page.getByRole("button", { name: "Earlier trains" });
  await earlier.focus();
  await page.keyboard.press("Enter");
  await expect(earlier).toHaveCount(0);
  await expect(rows(page).first().getByRole("button")).toBeFocused();
});

test("moves focus to the first train even when a clock tick's render is still settling", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA&at=2026-11-29T00:30");
  const earlier = page.getByRole("button", { name: "Earlier trains" });
  await earlier.waitFor();
  await page.clock.runFor(1000);
  // With the clock paused, a tick re-renders the list but its effects wait for the next
  // frame, so they are still pending when the button is pressed and run before the
  // click's own render.
  await page.clock.pauseAt(Date.UTC(2026, 10, 30, 7, 0, 30));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await earlier.focus();
  await page.keyboard.press("Enter");
  await expect(earlier).toHaveCount(0);
  await page.clock.runFor(1000);
  await expect(rows(page).first().getByRole("button")).toBeFocused();
});

test.describe("on a device on Perth time", () => {
  test.use({ timezoneId: "Australia/Perth" });

  test("says the times are Melbourne time, and labels the field so", async ({ page }) => {
    await page.goto("./?from=SSS&to=LRA");
    await expect(page.getByText("Times are Melbourne time")).toBeVisible();
    await expect(rows(page).first()).toContainText("18:12");
    await page.getByRole("button", { name: "Departing: Now" }).click();
    await expect(page.getByLabel("Depart after (Melbourne time)", { exact: true })).toBeVisible();
  });
});

test.describe("on a device on Melbourne time", () => {
  test.use({ timezoneId: "Australia/Melbourne" });

  test("doesn't label the times", async ({ page }) => {
    await page.goto("./?from=SSS&to=LRA");
    await expect(rows(page).first()).toContainText("18:12");
    await expect(page.getByText("Times are Melbourne time")).toHaveCount(0);
    await page.getByRole("button", { name: "Departing: Now" }).click();
    await expect(page.getByLabel("Depart after", { exact: true })).toBeVisible();
  });
});

test.describe("with a keyboard", () => {
  test.skip(({ isMobile }) => isMobile, "Phones have no Tab key");
  test.use({ viewport: { width: 800, height: 700 } });

  /** Puts the top of `index`'s row just under the bottom of the sticky controls. */
  async function tuckUnderControls(page: Page, index: number) {
    const controls = await page.locator(".controls").boundingBox();
    const row = await rows(page).nth(index).boundingBox();
    if (controls === null || row === null) {
      throw new Error("The controls or the row aren't shown");
    }
    await page.mouse.wheel(0, row.y - (controls.y + controls.height) + 20);
    await expect
      .poll(async () => (await rows(page).nth(index).boundingBox())?.y ?? 0)
      .toBeLessThan(controls.y + controls.height);
  }

  /** The focused row lies wholly below the sticky controls and within the viewport. */
  async function expectClearOfControls(page: Page, index: number) {
    await expect(rows(page).nth(index).getByRole("button")).toBeFocused();
    await expect
      .poll(async () => {
        const controls = await page.locator(".controls").boundingBox();
        const row = await rows(page).nth(index).boundingBox();
        return controls !== null && row !== null && row.y >= controls.y + controls.height;
      })
      .toBe(true);
    await expect(rows(page).nth(index)).toBeInViewport({ ratio: 1 });
  }

  for (const withNotice of [false, true]) {
    test(`a row focused from below scrolls clear of the sticky controls${withNotice ? ", made taller by a notice" : ""}`, async ({
      page,
    }) => {
      await page.goto(`./?from=SSS&to=LRA${withNotice ? "&trip=20261130.9999" : ""}`);
      if (withNotice) {
        await expect(page.getByRole("status")).toHaveText(/Train 9999 isn't in the timetable/);
      }
      await page.getByRole("button", { name: "Later trains" }).click();
      await expect(rows(page)).toHaveCount(16);
      await rows(page).nth(6).getByRole("button").focus();
      await tuckUnderControls(page, 5);
      await page.keyboard.press("Shift+Tab");
      await expectClearOfControls(page, 5);
    });
  }
});
