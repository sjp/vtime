import { relative, resolve } from "node:path";
import type { Plugin } from "vite";

/** The app's own module script in index.html (not the dev server's client). */
const APP_SCRIPT = /<script type="module"[^>]*\ssrc="(?!\/@vite\/)[^"]*"[^>]*><\/script>/;

/**
 * Builds `file` (a path from the project root) as an entry of its own, and loads it with
 * a module script placed just before the app's, so it runs as soon as it and the page
 * have arrived, without waiting for the app's much larger script. Vite would bundle a
 * second module script written in index.html into the app's, hence this plugin.
 *
 * The script isn't `async`: WebKit can hold async scripts back until the page first
 * paints or finishes loading, and this page paints nothing until the app has run.
 * Module scripts that aren't async run in page order, so this one also always runs
 * before the app.
 */
export function firstEntry(name: string, file: string): Plugin {
  let base = "/";
  return {
    name: "first-entry",
    config: (config) => {
      const root = resolve(config.root ?? process.cwd());
      return {
        build: {
          rolldownOptions: {
            input: { index: resolve(root, "index.html"), [name]: resolve(root, file) },
          },
        },
      };
    },
    configResolved: (config) => {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler: (html, context) => {
        let src: string;
        if (context.bundle === undefined) {
          // The dev server serves the source as it is.
          src = `/${relative(".", file)}`;
        } else {
          const chunk = Object.values(context.bundle).find(
            (output) => output.type === "chunk" && output.isEntry && output.name === name,
          );
          if (chunk?.type !== "chunk") {
            throw new Error(`The build has no ${name} entry for ${file}`);
          }
          // An import would make the browser wait for another file before running it.
          if (chunk.imports.length > 0) {
            throw new Error(
              `${file} must not import anything, but imports ${chunk.imports.join(", ")}`,
            );
          }
          src = `${base}${chunk.fileName}`;
        }
        const app = APP_SCRIPT.exec(html);
        if (app === null) {
          throw new Error(`index.html has no module script to put ${file} before`);
        }
        const tag = `<script type="module" crossorigin src="${src}"></script>`;
        return `${html.slice(0, app.index)}${tag}\n    ${html.slice(app.index)}`;
      },
    },
  };
}
