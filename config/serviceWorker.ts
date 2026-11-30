import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

/** The worker's address, at the site's root so that it controls every page. */
const WORKER_FILE = "sw.js";
/** Placeholders in the worker's source: its version, and the list of files it saves. */
const VERSION = "__VTIME_VERSION__";
const FILES = /\[(["'`])__VTIME_FILES__\1\]/;

/** Public files the app never needs offline. */
const NOT_SAVED = new Set(["timetable.json", "preview.png"]);

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"));
}

/**
 * Builds `file` (a path from the project root) as the service worker, `sw.js`, and fills
 * in the list of files it saves for offline use: the page, every file the build makes and
 * the public files the page uses. It also fills in a version, a hash of those files, so
 * that the worker's own bytes change, and the browser installs it again, whenever any of
 * them does. The timetable isn't on the list: the worker saves it separately.
 */
export function serviceWorker(file: string): Plugin {
  let publicDir = "";
  return {
    name: "service-worker",
    apply: "build",
    config: (config) => {
      const root = resolve(config.root ?? process.cwd());
      return {
        build: {
          rolldownOptions: {
            input: { sw: resolve(root, file) },
            output: {
              entryFileNames: (chunk) =>
                chunk.name === "sw" ? WORKER_FILE : "assets/[name]-[hash].js",
            },
          },
        },
      };
    },
    configResolved: (config) => {
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const worker = Object.values(bundle).find((output) => output.fileName === WORKER_FILE);
        if (worker?.type !== "chunk") {
          throw new Error(`The build has no ${WORKER_FILE} for ${file}`);
        }
        // A classic worker script can't import, and the worker starts as a classic one.
        if (worker.imports.length > 0 || worker.dynamicImports.length > 0) {
          throw new Error(
            `${file} must not import anything, but imports ${worker.imports.join(", ")}`,
          );
        }
        if (!worker.code.includes(VERSION) || !FILES.test(worker.code)) {
          throw new Error(`${file} must have the ${VERSION} and __VTIME_FILES__ placeholders`);
        }
        const hash = createHash("sha256");
        const files: string[] = [];
        for (const output of Object.values(bundle)) {
          if (output === worker || output.fileName.endsWith(".map")) {
            continue;
          }
          files.push(output.fileName);
          hash.update(output.fileName);
          hash.update(output.type === "chunk" ? output.code : output.source);
        }
        if (!files.includes("index.html")) {
          throw new Error("The service worker must run after index.html is in the bundle");
        }
        if (publicDir !== "") {
          for (const name of listFiles(publicDir)) {
            if (!NOT_SAVED.has(name)) {
              files.push(name);
              hash.update(name);
              hash.update(readFileSync(join(publicDir, name)));
            }
          }
        }
        files.sort();
        // A hex version is safe anywhere the minifier may have put it, even inside a string.
        worker.code = worker.code
          .replaceAll(VERSION, hash.digest("hex").slice(0, 16))
          .replace(FILES, JSON.stringify(files));
      },
    },
  };
}
