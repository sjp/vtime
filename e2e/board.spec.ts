import type { Page } from "@playwright/test";
import { expect, test } from "./guard.ts";

/** The train rows on the board, in the order shown. */
function rows(page: Page) {
  return page.getByRole("listitem").filter({ has: page.locator(".journey") });
}

test.describe("at 19:00", () => {
  test.use({ melbourneTime: "2026-11-30T19:00" });

  test("marks the Warrnambool train as not stopping at Lara, between two that do", async ({
    page,
  }) => {
    await page.goto("./?from=SSS&to=LRA&view=board");
    await expect(rows(page).first()).toContainText("19:01");
    await page.getByRole("button", { name: "Earlier trains" }).click();
    await expect(rows(page).filter({ hasText: "18:58" })).toContainText("departed");
    const shown = await rows(page).locator(".journey-time").allTextContents();
    const at = (time: string) => shown.indexOf(time);
    expect(at("18:58")).toBeLessThan(at("19:25"));
    expect(at("19:25")).toBeLessThan(at("19:33"));

    const before = rows(page).filter({ hasText: "18:58" });
    await expect(before).toContainText("✓");
    await expect(before).toContainText("arr Lara 19:43");
    const warrnambool = rows(page).filter({ hasText: "#8869" });
    await expect(warrnambool).toContainText("19:25");
    await expect(warrnambool).toContainText("Warrnambool");
    await expect(warrnambool).toContainText("✗");
    await expect(warrnambool).toContainText("doesn't stop at Lara");
    const after = rows(page).filter({ hasText: "19:33" });
    await expect(after).toContainText("✓");
    await expect(after).toContainText("arr Lara 20:24");
  });

  test("drops the marks when To is cleared", async ({ page }) => {
    await page.goto("./?from=SSS&to=LRA&view=board");
    await expect(rows(page).filter({ hasText: "#8869" })).toContainText("✗");
    await page.getByRole("button", { name: "Clear To" }).click();
    await expect(page).toHaveURL(/\?from=SSS&view=board$/);
    await expect(rows(page).filter({ hasText: "#8869" })).toContainText("Geelong line");
    await expect(page.locator(".journey-mark")).toHaveCount(0);
  });

  test("the filter lists only the trains to Lara, hiding the Warrnambool train", async ({
    page,
  }) => {
    await page.goto("./?from=SSS&to=LRA&view=board");
    await expect(rows(page).filter({ hasText: "#8869" })).toHaveCount(1);
    const filter = page.getByRole("button", { name: "Only trains to Lara" });
    await filter.click();
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page).filter({ hasText: "#8869" })).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "✗" })).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "19:33" })).toContainText("✓");
  });
});

test("the board opens on the tab used last, and keeps it in the address", async ({ page }) => {
  await page.goto("./?from=SSS&to=LRA");
  await page.getByRole("tab", { name: "Board" }).click();
  await expect(page).toHaveURL(/\?from=SSS&to=LRA&view=board$/);
  await expect(rows(page).filter({ hasText: "#8869" })).toContainText("doesn't stop at Lara");
  await page.goto("./");
  await expect(page.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
  await expect(rows(page).first()).toBeVisible();
});
