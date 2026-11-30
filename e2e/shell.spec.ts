import type { Page } from "@playwright/test";
import { expect, test } from "./guard.ts";

/** Picks the first station matching `text` in the picker labelled `label`. */
async function pick(page: Page, label: string, text: string) {
  const picker = page.getByRole("combobox", { name: label });
  await picker.fill(text);
  await picker.press("Enter");
}

test("a shared link opens with both stations chosen", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Southern Cross");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
});

test("swapping the stations updates the address and keeps focus on the button", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA");
  const swap = page.getByRole("button", { name: "Swap from and to" });
  await swap.click();
  await expect(page).toHaveURL(/\?from=LRA&to=SSS$/);
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Lara");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Southern Cross");
  await expect(swap).toBeFocused();
});

test("reloading restores the last pair", async ({ page }) => {
  await page.goto("./");
  await pick(page, "From", "Southern Cross");
  await pick(page, "To", "Geelong");
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
  await page.goto("./");
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Southern Cross");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Geelong");
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
});

test("Back after changing the pair restores the previous one", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
  await pick(page, "To", "Geelong");
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
  await page.goBack();
  await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
});

test("switching tabs updates the address without a history entry, and is remembered", async ({
  page,
}) => {
  await page.goto("./?from=SSS");
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Southern Cross");
  const entries = await page.evaluate(() => history.length);
  await page.getByRole("tab", { name: "Board" }).click();
  await expect(page).toHaveURL(/\?from=SSS&view=board$/);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await page.goto("./");
  await expect(page.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
});

test("an unknown station in the address is dropped with a notice", async ({ page }) => {
  await page.goto("./?from=XYZ&to=LRA");
  await expect(page.getByRole("status")).toHaveText(/Unknown station 'XYZ'/);
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
  await expect(page).toHaveURL(/\?to=LRA$/);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("status")).toHaveCount(0);
  // The button goes, so focus moves to From rather than back to the page.
  await expect(page.getByRole("combobox", { name: "From" })).toBeFocused();
});

test("a recent pair can be picked again and forgotten", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
  await page.getByRole("button", { name: "Clear From" }).click();
  const chip = page.getByRole("button", { name: "Southern Cross → Lara", exact: true });
  await chip.click();
  await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  await page.getByRole("button", { name: "Clear To" }).click();
  await page
    .getByRole("button", { name: "Remove Southern Cross → Lara from recent searches" })
    .click();
  await expect(chip).toHaveCount(0);
});

test("picking a recent pair moves focus to the trains' heading", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.locator(".journey").first()).toBeVisible();
  await page.getByRole("button", { name: "Clear To" }).click();
  await page.getByRole("button", { name: "Southern Cross → Lara", exact: true }).click();
  const heading = page.getByRole("heading", { name: "Trains from Southern Cross to Lara" });
  await expect(heading).toBeFocused();
  // The next Tab goes on into the list rather than back to the top of the page.
  await page.keyboard.press("Tab");
  await expect(page.locator(".trains button").first()).toBeFocused();
});

test("removing a recent pair moves focus to the next one, the previous one, then From", async ({
  page,
}) => {
  for (const to of ["LRA", "GEL", "WPP"]) {
    await page.goto(`./?from=SSS&to=${to}`);
    // A pair is remembered just after its trains show, so wait for it to be stored
    // before leaving the page.
    await page.waitForFunction(
      (code) => localStorage.getItem("vtime:recents")?.includes(`"to":"${code}"`) === true,
      to,
    );
  }
  await page.getByRole("button", { name: "Clear To" }).click();
  const picks = page.locator(".chip-pick");
  await expect(picks).toHaveCount(3);
  const labels = await picks.allTextContents();
  const remove = (label: string) =>
    page.getByRole("button", { name: `Remove ${label} from recent searches` }).click();
  const chip = (label: string) => page.getByRole("button", { name: label, exact: true });

  // The first goes, so focus moves to the one after it.
  await remove(labels[0]);
  await expect(chip(labels[1])).toBeFocused();
  // The last goes, so focus moves to the one before it.
  await remove(labels[2]);
  await expect(chip(labels[1])).toBeFocused();
  // None are left, so focus moves to From.
  await remove(labels[1]);
  await expect(picks).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "From" })).toBeFocused();
});
