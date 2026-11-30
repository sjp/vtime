import type { Page } from "@playwright/test";
import { expect, test } from "./guard.ts";

/** The train rows in the list, in the order shown. */
function rows(page: Page) {
  return page.getByRole("listitem").filter({ has: page.locator(".journey") });
}

/** The open dialog's stop at the station `name`. */
function stopAt(page: Page, name: string) {
  return page
    .getByRole("dialog")
    .locator(".stop")
    .filter({ has: page.locator(".stop-name").getByText(name, { exact: true }) });
}

test("opens train 8807 from Southern Cross with Lara highlighted, and closes on Escape", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA&at=2026-11-30T20:30");
  const row = rows(page).filter({ hasText: "#8807" }).getByRole("button");
  await row.click();
  const dialog = page.getByRole("dialog", { name: "20:35 Waurn Ponds" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Train 8807 · Geelong line · Mon 30 Nov");
  await expect(stopAt(page, "Lara")).toHaveClass(/stop-ride/);
  await expect(stopAt(page, "Lara")).toContainText("21:25");
  await expect(stopAt(page, "Lara")).toContainText("Get off here");
  await expect(stopAt(page, "Footscray")).toContainText("pick up only");
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&at=2026-11-30T20:30&trip=20261130\.8807$/);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&at=2026-11-30T20:30$/);
  await expect(row).toBeFocused();
});

test("returns focus to the row when the close button closes the stops", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA&at=2026-11-30T20:30&view=board");
  const row = rows(page).filter({ hasText: "#8807" }).getByRole("button");
  await row.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Get off here");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("Back closes the stops on the same search, and Forward reopens them", async ({ page }) => {
  await page.goto("./?from=SSS&to=GEL");
  await page.goto("./?from=SSS&to=LRA&at=2026-11-30T20:30");
  const row = rows(page).filter({ hasText: "#8807" }).getByRole("button");
  await row.click();
  const dialog = page.getByRole("dialog", { name: "20:35 Waurn Ponds" });
  await expect(dialog).toBeVisible();

  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&at=2026-11-30T20:30$/);
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
  await expect(row).toBeFocused();

  await page.goForward();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/&trip=20261130\.8807$/);

  // Closing the reopened stops goes back again, rather than leaving an entry that
  // Forward would reopen them from.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&at=2026-11-30T20:30$/);
  await expect(row).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
});

test("closing the stops of a train opened from a link stays on the site", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA&at=2026-11-30T20:30&trip=20261130.8807");
  const dialog = page.getByRole("dialog", { name: "20:35 Waurn Ponds" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&at=2026-11-30T20:30$/);
  await expect(rows(page).first().getByRole("button")).toBeFocused();
});

test("a link to a train opens its stops, with the earlier stops folded away", async ({ page }) => {
  await page.goto("./?from=GEL&to=WPP&trip=20261130.8807");
  const dialog = page.getByRole("dialog", { name: "21:42 Waurn Ponds" });
  await expect(stopAt(page, "Geelong")).toContainText("Board here");
  await expect(dialog.getByText("Southern Cross")).toBeHidden();
  await dialog.getByText("12 earlier stops").click();
  await expect(dialog.getByText("Southern Cross")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\?from=GEL&to=WPP$/);
  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rows(page).first()).toBeVisible();
});

test("a link to a train that isn't in the timetable shows a notice", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA&trip=20261130.1");
  await expect(page.getByRole("status")).toHaveText(
    /Train 1 isn't in the timetable for Mon 30 Nov/,
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
});
