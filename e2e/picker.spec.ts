import { expect, test } from "./guard.ts";

test.describe("with a keyboard", () => {
  test.skip(({ isMobile }) => isMobile, "Phones have no Tab key");

  test("picks both stations with the keyboard alone", async ({ page }) => {
    await page.goto("./");
    const from = page.getByRole("combobox", { name: "From" });
    const to = page.getByRole("combobox", { name: "To" });
    await expect(from).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(from).toBeFocused();
    await page.keyboard.type("cross");
    await expect(from).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("1 station", { exact: true })).toBeAttached();
    await page.keyboard.press("Enter");
    await expect(from).toHaveValue("Southern Cross");
    await expect(from).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL(/\?from=SSS$/);
    // Past the clear button, the Nearest button and the swap button.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(to).toBeFocused();
    await page.keyboard.type("lra");
    const active = page.locator(`#${(await to.getAttribute("aria-activedescendant")) ?? ""}`);
    await expect(active).toContainText("Lara");
    // Tab picks the highlighted station.
    await page.keyboard.press("Tab");
    await expect(to).toHaveValue("Lara");
    await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  });

  test("Esc puts back the station chosen before", async ({ page }) => {
    await page.goto("./?from=SSS&to=LRA");
    const to = page.getByRole("combobox", { name: "To" });
    await to.selectText();
    await page.keyboard.type("waurn");
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(to).toHaveValue("Lara");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  });
});

test.describe("by touch", () => {
  test.skip(({ isMobile }) => !isMobile, "Checked on phones");

  test("picks both stations by tapping, scrolling the list to reach one", async ({ page }) => {
    await page.goto("./");
    const from = page.getByRole("combobox", { name: "From" });
    await from.tap();
    await expect(from).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("option", { name: /^Southern Cross/ }).tap();
    await expect(from).toHaveValue("Southern Cross");
    await expect(page).toHaveURL(/\?from=SSS$/);
    const to = page.getByRole("combobox", { name: "To" });
    await to.tap();
    const list = page.getByRole("listbox", { name: "To" });
    // The list is taller than the space it has, so it scrolls.
    expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await page.getByRole("option", { name: /^Lara/ }).tap();
    await expect(to).toHaveValue("Lara");
    await expect(page).toHaveURL(/\?from=SSS&to=LRA$/);
  });

  test("the field's text is large enough that iOS doesn't zoom in", async ({ page }) => {
    await page.goto("./");
    const size = await page
      .getByRole("combobox", { name: "From" })
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });
});
