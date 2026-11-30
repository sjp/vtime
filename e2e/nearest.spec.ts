import { expect, test } from "./guard.ts";

// Headless Chromium and WebKit refuse a permission that wasn't granted, but Firefox
// leaves the request waiting on a prompt nobody answers, so it's told to refuse instead.
// Granting the permission still overrides that.
test.use({ launchOptions: { firefoxUserPrefs: { "permissions.default.geo": 2 } } });

/** A few hundred metres from Lara station. */
const NEAR_LARA = { latitude: -38.025, longitude: 144.41 };
/** Out in Port Phillip Bay, about 30 km from Little River, the nearest station. */
const IN_THE_BAY = { latitude: -38.15, longitude: 144.75 };

test.describe("with location allowed", () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(["geolocation"]);
  });

  test("sets From to the nearest station", async ({ page, context }) => {
    await context.setGeolocation(NEAR_LARA);
    await page.goto("./?to=SSS");
    await page.getByRole("button", { name: "Nearest station" }).click();
    await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("Lara");
    await expect(page.getByText("Nearest: Lara (0.5 km)")).toBeVisible();
    await expect(page).toHaveURL(/\?from=LRA&to=SSS$/);
  });

  test("offers a station over 25 km away rather than choosing it", async ({ page, context }) => {
    await context.setGeolocation(IN_THE_BAY);
    await page.goto("./");
    await page.getByRole("button", { name: "Nearest station" }).click();
    await expect(page.getByText("Nearest station is Little River (30 km)")).toBeVisible();
    const from = page.getByRole("combobox", { name: "From" });
    await expect(from).toHaveValue("");
    await page.getByRole("button", { name: "Use Little River" }).click();
    await expect(from).toHaveValue("Little River");
    await expect(page).toHaveURL(/\?from=LRR$/);
  });

  test("is offered at the top of the From list", async ({ page, context }) => {
    await context.setGeolocation(NEAR_LARA);
    await page.goto("./");
    const from = page.getByRole("combobox", { name: "From" });
    await from.click();
    await page.getByRole("option", { name: /^Nearest station/ }).click();
    await expect(from).toHaveValue("Lara");
  });
});

test("doesn't ask for the location until asked", async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...args) => {
      document.documentElement.dataset["askedForLocation"] = "true";
      original(...args);
    };
  });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Nearest station" })).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-asked-for-location");
  await page.getByRole("button", { name: "Nearest station" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-asked-for-location", "true");
});

test.describe("with location blocked", () => {
  test("says location is off for the site", async ({ page, context }) => {
    await context.clearPermissions();
    await page.goto("./");
    await page.getByRole("button", { name: "Nearest station" }).click();
    await expect(page.getByText("Location is off for this site")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("");
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByText("Location is off for this site")).toHaveCount(0);
  });
});

test.describe("inside another site's frame", () => {
  test.beforeEach(async ({ context }) => {
    // Even with location allowed, the framed app mustn't offer to use it.
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation(NEAR_LARA);
  });

  test("links to the app in its own tab in place of Nearest", async ({ page, baseURL }) => {
    // A blank page with content of its own, rather than one served from another address,
    // since Chromium won't let a page from a public address frame one on localhost.
    await page.setContent(
      `<iframe src="${String(baseURL)}?to=SSS" allow="geolocation" title="vtime"></iframe>`,
    );
    const app = page.frameLocator("iframe");
    await expect(app.getByRole("combobox", { name: "To" })).toHaveValue("Southern Cross");
    const link = app.getByRole("link", { name: "Open vtime in its own tab" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener");
    await expect(app.getByRole("button", { name: "Nearest station" })).toHaveCount(0);
    await app.getByRole("combobox", { name: "From" }).click();
    await expect(app.getByRole("option", { name: /^Nearest station/ })).toHaveCount(0);
  });
});

test("isn't replaced by the link when the app has a tab of its own", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Nearest station" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open vtime in its own tab" })).toHaveCount(0);
});
