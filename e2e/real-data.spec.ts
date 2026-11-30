import { expect, test } from "./guard.ts";

// These tests check the timetable the build serves, not a fixture, at the real time.
test.use({ timetable: false, melbourneTime: false });

/**
 * The build CI deploys carries the real timetable from the timetable-data release, so
 * these tests run only when E2E_REAL_DATA=1 says the served build has it. Every other
 * run tests against fixture data.
 */
const REAL_DATA = process.env["E2E_REAL_DATA"] === "1";

test(
  "the served real timetable lists trains from Southern Cross to Geelong",
  {
    tag: "@real-data",
  },
  async ({ page }) => {
    test.skip(!REAL_DATA, "Set E2E_REAL_DATA=1 to test a build that serves the real timetable");
    // The app loads the real timetable and finds both stations of a shared link.
    await page.goto("./?from=SSS&to=GEL");
    await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Southern Cross");
    await expect(page.getByRole("combobox", { name: "To" })).toHaveValue("Geelong");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveCount(0);
    // Trains run between the two every day, so the Trains view lists some from now.
    await expect(
      page
        .getByRole("listitem")
        .filter({ has: page.locator(".journey") })
        .first(),
    ).toContainText("arr Geelong");
  },
);
