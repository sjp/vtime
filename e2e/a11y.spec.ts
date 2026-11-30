import { AxeBuilder } from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./guard.ts";

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || isMobile,
  "Checked in desktop Chromium only",
);

/** Fails on any WCAG 2.1 A or AA violation axe finds. */
async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const summary = violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`,
  );
  expect(summary).toEqual([]);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`in ${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test("the first visit has no accessibility violations", async ({ page }) => {
      await page.goto("./");
      await expect(page.getByRole("combobox", { name: "From" })).toBeVisible();
      await expectAccessible(page);
    });

    test("a search, with recents and a notice, has no accessibility violations", async ({
      page,
    }) => {
      await page.goto("./?from=SSS&to=LRA");
      await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Lara");
      // The pair is remembered once its trains are listed.
      await expect(page.locator(".journey").first()).toBeVisible();
      // Leaves Southern Cross → Lara among the recents, shown while To is empty, and
      // a notice about the unknown station.
      await page.goto("./?from=SSS&to=XYZ&view=board");
      await expect(page.getByRole("status")).toHaveText(/Unknown station 'XYZ'/);
      await expect(
        page.getByRole("button", { name: "Southern Cross → Lara", exact: true }),
      ).toBeVisible();
      await expectAccessible(page);
    });

    test("a list of trains, with a departed one, a day heading and the time field open, has no accessibility violations", async ({
      page,
    }) => {
      await page.goto("./?from=SSS&to=LRA");
      await page.getByRole("button", { name: "Later trains" }).click();
      await expect(page.getByRole("heading", { name: "Tue 1 Dec" })).toBeVisible();
      await page.clock.runFor(13 * 60_000);
      await expect(page.getByText("departed")).toBeVisible();
      await page.getByRole("button", { name: "Departing: Now" }).click();
      await expect(page.getByLabel("Depart after")).toBeVisible();
      await expectAccessible(page);
    });

    test.describe("on a device on Perth time", () => {
      test.use({ timezoneId: "Australia/Perth" });

      test("the note that times are Melbourne time has no accessibility violations", async ({
        page,
      }) => {
        await page.goto("./?from=SSS&to=LRA");
        await expect(page.getByText("Times are Melbourne time")).toBeVisible();
        await page.getByRole("button", { name: "Departing: Now" }).click();
        await expect(page.getByLabel("Depart after (Melbourne time)")).toBeVisible();
        await expectAccessible(page);
      });
    });

    test.describe("at 19:00", () => {
      test.use({ melbourneTime: "2026-11-30T19:00" });

      test("the board, with ticks, dimmed crosses, a departed train and the filter, has no accessibility violations", async ({
        page,
      }) => {
        await page.goto("./?from=SSS&to=LRA&view=board");
        await page.getByRole("button", { name: "Earlier trains" }).click();
        await expect(page.getByText("departed").first()).toBeVisible();
        await expect(page.getByText("doesn't stop at Lara").first()).toBeVisible();
        await expectAccessible(page);
        await page.getByRole("button", { name: "Only trains to Lara" }).click();
        await expect(page.getByText("doesn't stop at Lara")).toHaveCount(0);
        await expectAccessible(page);
        await page.goto("./?from=SSS&view=board");
        await expect(page.getByText("Geelong line").first()).toBeVisible();
        await expectAccessible(page);
      });
    });

    test.describe("weeks after the timetable was built", () => {
      test.use({ melbourneTime: "2026-12-20T18:00" });

      test("the warnings, with the time field explaining a date it can't search, have no accessibility violations", async ({
        page,
      }) => {
        await page.goto("./?from=SSS&to=LRA");
        await expect(page.locator(".warning")).toHaveCount(2);
        await page.getByRole("button", { name: "Departing: Now" }).click();
        await page.getByLabel("Depart after").fill("2026-12-25T07:00");
        await expect(page.getByText("No timetable data after Tue 1 Dec 2026.")).toHaveCount(2);
        await expectAccessible(page);
      });
    });

    test("a train's stops, with earlier stops folded and unfolded, have no accessibility violations", async ({
      page,
    }) => {
      await page.goto("./?from=GEL&to=WPP&trip=20261130.8807");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Get off here");
      await expectAccessible(page);
      await dialog.getByText("12 earlier stops").click();
      await expect(dialog.getByText("Southern Cross")).toBeVisible();
      await expectAccessible(page);
    });

    test("the empty states of the Trains view have no accessibility violations", async ({
      page,
    }) => {
      await page.goto("./?from=SSS");
      await expect(page.getByText("Choose where you're travelling from and to.")).toBeVisible();
      await expectAccessible(page);
      await page.goto("./?from=LRA&to=WBL");
      await expect(page.getByText(/No direct V\/Line trains/)).toBeVisible();
      await expectAccessible(page);
    });

    test("an open station list, with a match marked and a station disabled, has no accessibility violations", async ({
      page,
    }) => {
      await page.goto("./?from=SSS");
      const to = page.getByRole("combobox", { name: "To" });
      await to.fill("s");
      await expect(page.getByRole("option", { name: /^Southern Cross/ })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expectAccessible(page);
      await to.fill("");
      await to.press("ArrowDown");
      await expect(page.getByRole("group", { name: "Recent" })).toHaveCount(0);
      await expect(page.getByRole("group", { name: "All stations" })).toBeVisible();
      await expectAccessible(page);
    });

    test("the offer of a faraway nearest station has no accessibility violations", async ({
      page,
      context,
    }) => {
      await context.grantPermissions(["geolocation"]);
      // Out in Port Phillip Bay, about 30 km from the nearest station.
      await context.setGeolocation({ latitude: -38.15, longitude: 144.75 });
      await page.goto("./?to=SSS");
      await page.getByRole("button", { name: "Nearest station" }).click();
      await expect(page.getByRole("button", { name: "Use Little River" })).toBeVisible();
      await expectAccessible(page);
    });

    test("the loading state has no accessibility violations", async ({ page }) => {
      await page.route("**/timetable.json", () => {
        // Never answers, so the app stays loading.
      });
      await page.goto("./");
      await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
      await expectAccessible(page);
    });

    test.describe("when the timetable fails to load", () => {
      // Browsers log the failed request as an error.
      test.use({ consoleErrors: "allow" });

      test("the error state has no accessibility violations", async ({ page }) => {
        await page.route("**/timetable.json", (route) =>
          route.fulfill({ status: 500, body: "Server error" }),
        );
        await page.goto("./");
        await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
        await expectAccessible(page);
      });
    });
  });
}

test.describe("in forced colours", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
  });

  /** The computed values of `properties` on the element `locator` finds. */
  function styles(locator: Locator, properties: string[]) {
    return locator.evaluate((element, names) => {
      const style = getComputedStyle(element);
      return names.map((name) => style.getPropertyValue(name));
    }, properties);
  }

  test("the selected tab looks different from the other", async ({ page }) => {
    await page.goto("./?from=SSS&to=LRA");
    const trains = page.getByRole("tab", { name: "Trains" });
    const board = page.getByRole("tab", { name: "Board" });
    await expect(trains).toHaveAttribute("aria-selected", "true");
    const properties = ["background-color", "color"];
    const selected = await styles(trains, properties);
    const other = await styles(board, properties);
    expect(selected[0]).not.toBe(other[0]);
    expect(selected[1]).not.toBe(other[1]);
  });

  test("the active station option looks different from the others", async ({ page }) => {
    await page.goto("./");
    const from = page.getByRole("combobox", { name: "From" });
    await from.fill("geelong");
    const active = page.locator('[role="option"][aria-selected="true"]');
    const other = page.locator('[role="option"][aria-selected="false"]').first();
    await expect(active).toHaveCount(1);
    await expect(other).toBeVisible();
    const properties = ["border-left-color", "outline-style"];
    const activeStyles = await styles(active, properties);
    const otherStyles = await styles(other, properties);
    expect(activeStyles[0]).not.toBe(otherStyles[0]);
    expect(activeStyles[1]).toBe("solid");
    expect(otherStyles[1]).toBe("none");
  });
});
