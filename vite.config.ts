import { preact } from "@preact/preset-vite";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { devTimetableHint } from "./config/devTimetable.ts";
import { firstEntry } from "./config/firstEntry.ts";
import { linkPreview } from "./config/linkPreview.ts";
import { serviceWorker } from "./config/serviceWorker.ts";

/**
 * Content-Security-Policy for the built site. GitHub Pages can't send headers, so it
 * goes in a <meta> tag (which can't express frame-ancestors, report-uri or sandbox).
 * The build has no inline scripts and no data: or blob: subresources. Its one worker, the
 * service worker that keeps the app working offline, comes from its own origin, which
 * worker-src allows by falling back to script-src. connect-src allows the app to fetch its
 * timetable data from its own origin.
 * style-src needs no 'unsafe-inline': any inline styles are set through the DOM's style
 * object, which the policy doesn't restrict. Trusted Types block HTML and script strings
 * from reaching the DOM. The only policy allowed is `vtime-worker`, which turns exactly
 * one string, the service worker's address, into a script address for registering it;
 * the app never needs to turn a string into HTML.
 *
 * Without frame-ancestors or an X-Frame-Options header, framing can't be blocked on
 * Pages, so any site can show the app in a frame. The only sensitive feature is finding
 * the nearest station, so when framed the app hides it and links to itself in a tab of
 * its own instead.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types vtime-worker",
].join("; ");

/**
 * Injects the CSP at build time only. The dev server needs a websocket for HMR
 * (Prefresh), which the production policy forbids.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
        injectTo: "head-prepend",
      },
    ],
  };
}

/**
 * Vite's and Vitest's caches, pinned to the project root. The default is relative to
 * the working directory, so Vitest run from a subfolder with `--config` pointing here
 * would otherwise scatter `node_modules/.vite` folders through `src/`. (Run from a
 * subfolder without `--config`, Vitest finds no config at all; run it from the root.)
 */
export const CACHE_DIR = fileURLToPath(new URL("node_modules/.vite", import.meta.url));

/**
 * The instant every unit test's fake clock starts at, Monday 2026-11-30 18:00 in
 * Melbourne (AEDT, UTC+11), so no test depends on when it runs.
 */
const TEST_TIME = Date.UTC(2026, 10, 30, 7, 0, 0);

/** Unit tests that need no DOM, run in Node rather than happy-dom. */
const NODE_TESTS = ["src/core/**/*.test.ts"];

/** Kept out of every Vitest run. scripts/ has its own `node --test` tests. */
export const TEST_EXCLUDE = ["**/.claude/**", "e2e/**", "scripts/**"];

// https://vite.dev/config/
export default defineConfig({
  // Relative base so the build works when served from a GitHub Pages
  // project subpath (https://<user>.github.io/<repo>/).
  base: "./",
  cacheDir: CACHE_DIR,
  // No react -> preact/compat aliases: the app imports preact directly, and an alias
  // would hide a stray react import instead of failing the build.
  plugins: [
    preact({ reactAliasesEnabled: false }),
    contentSecurityPolicy(),
    linkPreview(),
    // Starts downloading the timetable while the app's script is still on its way.
    firstEntry("timetable", "src/earlyTimetable.ts"),
    // Keeps the app working offline once it has been visited.
    serviceWorker("src/worker/serviceWorker.ts"),
    devTimetableHint(fileURLToPath(new URL("public/timetable.json", import.meta.url))),
  ],
  // Never inline assets as data: URLs, which the CSP blocks. The app and the script that
  // starts the timetable download share no code, so nothing needs Vite's modulepreload
  // polyfill.
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  // Agent worktrees live under .claude/; keep their copies of the tests out of the run.
  // e2e/ is reserved for Playwright browser tests.
  // src/test/fakeClock.ts puts every test on fake timers starting at TEST_TIME.
  test: {
    exclude: [...configDefaults.exclude, ...TEST_EXCLUDE],
    fakeTimers: { now: TEST_TIME },
    // The DOM-free core tests skip happy-dom, whose setup costs more than
    // most of their tests.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: NODE_TESTS,
          environment: "node",
          setupFiles: ["src/test/fakeClock.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          exclude: NODE_TESTS,
          environment: "happy-dom",
          setupFiles: ["src/test/fakeClock.ts", "src/test/cleanup.ts"],
        },
      },
    ],
    // `npm run test:coverage` reports coverage; it runs with a longer timeout, as
    // instrumentation slows tests down.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.{ts,tsx}", "src/test/**"],
      reporter: ["text-summary", "html"],
    },
  },
});
