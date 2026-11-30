import { expect, test } from "./guard.ts";

test("a shared link opens with both stations chosen", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("SSS");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("LRA");
  await expect(page.getByRole("combobox", { name: "From" })).toContainText("Southern Cross");
});

test("swapping the stations updates the address and keeps focus on the button", async ({
  page,
}) => {
  await page.goto("./?from=SSS&to=LRA");
  const swap = page.getByRole("button", { name: "Swap from and to" });
  await swap.click();
  await expect(page).toHaveURL(/\?from=LRA&to=SSS$/);
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("LRA");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("SSS");
  await expect(swap).toBeFocused();
});

test("reloading restores the last pair", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("combobox", { name: "From" }).selectOption("SSS");
  await page.getByRole("combobox", { name: "To" }).selectOption("GEL");
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
  await page.goto("./");
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("SSS");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("GEL");
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
});

test("Back after changing the pair restores the previous one", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("LRA");
  await page.getByRole("combobox", { name: "To" }).selectOption("GEL");
  await expect(page).toHaveURL(/\?from=SSS&to=GEL$/);
  await page.goBack();
  await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("LRA");
});

test("switching tabs updates the address without a history entry, and is remembered", async ({
  page,
}) => {
  await page.goto("./?from=SSS");
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("SSS");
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
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("LRA");
  await expect(page).toHaveURL(/\?to=LRA$/);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("a recent pair can be picked again and forgotten", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("LRA");
  await page.getByRole("combobox", { name: "From" }).selectOption("");
  const chip = page.getByRole("button", { name: "Southern Cross → Lara", exact: true });
  await chip.click();
  await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  await page.getByRole("combobox", { name: "To" }).selectOption("");
  await page
    .getByRole("button", { name: "Remove Southern Cross → Lara from recent searches" })
    .click();
  await expect(chip).toHaveCount(0);
});
