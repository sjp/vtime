import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve as resolvePath } from "node:path";
import type { Page } from "@playwright/test";
import { OUT_DIR } from "../playwright.config.ts";
import { expect, test } from "./guard.ts";

// These tests serve the build from a server of their own (see serveBuild), which also
// serves the fixture timetable: Playwright's routes don't reach the service worker's
// requests in every browser.
test.use({ serviceWorkers: "allow", timetable: false });

/** The train rows in the Trains view. */
function rows(page: Page) {
  return page.getByRole("listitem").filter({ has: page.locator(".journey") });
}

/** Waits until the page's service worker has installed and taken over from any before it. */
async function workerActive(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return registration?.active?.state;
      }),
    )
    .toBe("activated");
}

/** The fixture timetable. */
const TIMETABLE = readFileSync(
  new URL("../scripts/fixtures/gtfs-2026-11-27/timetable.json", import.meta.url),
);

const TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".json", "application/json"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".webmanifest", "application/manifest+json"],
]);

/** A build file's contents, by its path in the build. */
function buildFile(path: string): string {
  return readFileSync(resolvePath(OUT_DIR, path), "utf8");
}

/**
 * Serves the build on a server of its own, with the files in `deployed` in place of the
 * build's, as a new deploy would, and the fixture timetable, sent at 9:00 on Monday
 * 30 November in Melbourne. The browser fetches the service worker's script itself, out
 * of reach of Playwright's routes, so a route can't stand in for a new deploy.
 */
async function serveBuild(deployed = new Map<string, string>()) {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const path = pathname === "/" ? "index.html" : pathname.slice(1);
    if (path === "timetable.json") {
      response
        .writeHead(200, {
          "content-type": "application/json",
          date: "Sun, 29 Nov 2026 22:00:00 GMT",
        })
        .end(TIMETABLE);
      return;
    }
    let body: Buffer | string;
    try {
      body = deployed.get(path) ?? readFileSync(resolvePath(OUT_DIR, path));
    } catch {
      response.writeHead(404).end();
      return;
    }
    const type = TYPES.get(extname(path)) ?? "application/octet-stream";
    response.writeHead(200, { "content-type": type }).end(body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error(`The server isn't listening on a port: ${String(address)}`);
  }
  return {
    url: `http://127.0.0.1:${String(address.port)}/`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

test("registers the service worker, which then serves the app", async ({ page }) => {
  const site = await serveBuild();
  try {
    await page.goto(`${site.url}?from=SSS&to=LRA`);
    await expect(rows(page)).toHaveCount(8);
    await workerActive(page);
    await page.reload();
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await expect(rows(page)).toHaveCount(8);
    await expect(page.locator(".warning")).toHaveCount(0);
  } finally {
    await site.close();
  }
});

test("picks up a new deploy on the next load once it has installed", async ({ page }) => {
  const deployed = new Map<string, string>();
  const site = await serveBuild(deployed);
  try {
    await page.goto(`${site.url}?from=SSS&to=LRA`);
    await workerActive(page);
    // The next deploy: a page that says so, and a worker with a new version.
    const worker = buildFile("sw.js");
    const nextWorker = worker.replace(/\b[0-9a-f]{16}\b/, "next");
    expect(nextWorker).not.toBe(worker);
    deployed.set("sw.js", nextWorker);
    deployed.set(
      "index.html",
      buildFile("index.html").replace("<title>", '<meta name="deploy" content="next" /><title>'),
    );
    // This load still gets the version it started with, and finds the new one.
    await page.reload();
    await expect(rows(page)).toHaveCount(8);
    await expect(page.locator('meta[name="deploy"]')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return registration?.waiting?.state;
        }),
      )
      .toBe("installed");
    // The next load gets the new version, whose worker takes over and clears the old copies.
    await page.reload();
    await expect(page.locator('meta[name="deploy"]')).toHaveCount(1);
    await expect(rows(page)).toHaveCount(8);
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(["vtime-next"]);
  } finally {
    await site.close();
  }
});

test.describe("on Chromium", () => {
  // Only Chromium lets Playwright take the service worker offline.
  test.skip(({ browserName }) => browserName !== "chromium", "needs Chromium");

  test("opens and searches offline after one visit, saying the timetable is a saved copy", async ({
    page,
    context,
  }) => {
    const site = await serveBuild();
    try {
      await page.goto(`${site.url}?from=SSS&to=LRA`);
      await expect(rows(page)).toHaveCount(8);
      await workerActive(page);
      await context.setOffline(true);
      await page.reload();
      await expect(rows(page)).toHaveCount(8);
      await expect(page.locator(".warning")).toHaveText(
        "Offline: showing the timetable saved on Mon 30 Nov.",
      );
      await page.getByRole("button", { name: "Swap from and to" }).click();
      await expect(page).toHaveURL(/from=LRA&to=SSS/);
      await expect(rows(page).first()).toContainText("arr Southern Cross");
    } finally {
      await site.close();
    }
  });
});
