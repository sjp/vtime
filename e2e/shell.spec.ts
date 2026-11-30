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
