import type { Page } from "@playwright/test";
import { expect, test } from "./guard.ts";

/**
 * Holds back the page's timetable request until the returned function is called, then
 * lets it through to the fixture timetable.
 */
async function holdTimetable(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/timetable.json", async (route) => {
    await released;
    await route.fallback();
  });
  return release;
}

async function expectReady(page: Page) {
  await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("combobox", { name: "From" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "To" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Trains" })).toHaveAttribute("aria-selected", "true");
}

test("the app loads the timetable without console errors or CSP violations", async ({ page }) => {
  await page.goto("./", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: "vtime" })).toBeVisible();
  await expectReady(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Choose where you're travelling from and to.")).toBeVisible();
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText(
    "Timetable data © State of Victoria (Department of Transport and Planning), adapted from its GTFS Schedule feed, CC BY 4.0.",
  );
  for (const [name, href] of [
    ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
    ["GTFS Schedule feed", "https://opendata.transport.vic.gov.au/"],
    ["vline.com.au", "https://www.vline.com.au/"],
  ]) {
    const link = footer.getByRole("link", { name });
    await expect(link).toHaveAttribute("href", href);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
  await expect(footer).toContainText(
    "Scheduled times only. No platforms, delays or cancellations.",
  );
});

test("the page asks for the timetable once, before the app's script has arrived", async ({
  page,
}) => {
  let requests = 0;
  let appScriptHeld = true;
  let requestedWhileHeld = false;
  const requested = { resolve: () => {} };
  const firstRequest = new Promise<void>((resolve) => {
    requested.resolve = resolve;
  });
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/timetable.json")) {
      requests++;
      requestedWhileHeld ||= appScriptHeld;
      requested.resolve();
    }
  });
  // Holds back the app's script until the timetable has been asked for, or for 5 s.
  await page.route(
    (url) => /\/assets\/index-[^/]*\.js$/.test(url.pathname),
    async (route) => {
      const giveUp = new Promise<void>((resolve) => {
        setTimeout(resolve, 5_000);
      });
      await Promise.race([firstRequest, giveUp]);
      appScriptHeld = false;
      await route.fallback();
    },
  );
  await page.goto("./");
  await expectReady(page);
  await page.waitForLoadState("networkidle");
  expect(appScriptHeld, "the app's script was held back").toBe(false);
  expect(requestedWhileHeld, "timetable requested before the app's script arrived").toBe(true);
  expect(requests, "timetable requests").toBe(1);
});

test("the app shows a loading state until the timetable arrives", async ({ page }) => {
  const release = await holdTimetable(page);
  await page.goto("./");
  await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("status")).toHaveText("Loading the timetable…");
  await expect(page.getByRole("combobox")).toHaveCount(0);
  release();
  await expectReady(page);
  await expect(page.getByRole("status")).toBeEmpty();
});

test.describe("when the timetable fails to load", () => {
  // Browsers log the failed request as an error.
  test.use({ consoleErrors: "allow" });

  test("the app offers to retry, and loads on retry", async ({ page }) => {
    let failures = 1;
    await page.route("**/timetable.json", async (route) => {
      if (failures > 0) {
        failures--;
        await route.fulfill({ status: 500, body: "Server error" });
      } else {
        await route.fallback();
      }
    });
    await page.goto("./");
    await expect(page.getByRole("alert")).toContainText(
      "Couldn't load the timetable. Check your connection and try again.",
    );
    await page.getByRole("button", { name: "Retry" }).click();
    await expectReady(page);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("the app gives up on a timetable that never arrives within 20 s, and offers to retry", async ({
    page,
  }) => {
    let requests = 0;
    const asked = { resolve: () => {} };
    await page.route("**/timetable.json", () => {
      // Never answers, like a stalled connection.
      requests++;
      asked.resolve();
    });
    const nextRequest = () =>
      new Promise<void>((resolve) => {
        asked.resolve = resolve;
      });
    let waiting = nextRequest();
    await page.goto("./");
    await waiting;
    await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
    waiting = nextRequest();
    await page.clock.runFor(15_000);
    // The app then looks for a copy saved on an earlier visit, which doesn't answer either.
    await waiting;
    expect(requests).toBe(2);
    await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
    await page.clock.runFor(5_000);
    await expect(page.getByRole("alert")).toContainText(
      "Couldn't load the timetable. Check your connection and try again.",
    );
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  });
});

test("the page fetches only from its own origin, requires Trusted Types and sends no referrer", async ({
  page,
}) => {
  await page.goto("./");
  const policy = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  expect(policy?.split("; ")).toEqual(
    expect.arrayContaining(["connect-src 'self'", "require-trusted-types-for 'script'"]),
  );
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
});

test("the clock starts at Monday 2026-11-30 18:00 in Melbourne", async ({ page }) => {
  await page.goto("./");
  const now = await page.evaluate(() => Date.now());
  expect(now).toBeGreaterThanOrEqual(Date.UTC(2026, 10, 30, 7, 0, 0));
  expect(now).toBeLessThan(Date.UTC(2026, 10, 30, 7, 5, 0));
});

test.describe("Trusted Types", () => {
  // Browsers log the blocked assignment as an error.
  test.use({ consoleErrors: "allow" });

  test("keep HTML strings out of the page", async ({ page, guard }) => {
    await page.goto("./");
    const thrown = await page.evaluate(() => {
      try {
        document.body.insertAdjacentHTML("beforeend", "<b>injected</b>");
        return "nothing";
      } catch (error) {
        return error instanceof Error ? error.name : String(error);
      }
    });
    expect(thrown).toBe("TypeError");
    await expect
      .poll(() => guard.violations)
      .toEqual([expect.stringMatching(/^require-trusted-types-for/)]);
    // The violation was the point of the test.
    guard.violations.length = 0;
  });
});
