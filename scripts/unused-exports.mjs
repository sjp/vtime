// Reports exported symbols in src/ (or the folder given as an argument) that no other
// module imports, or that only tests import, and exits non-zero if there are any. An
// export only tests use is usually dead code that its tests keep alive; the ones kept on
// purpose, so a piece can be tested on its own, are listed in TEST_ONLY_ALLOWED. Imports
// from the build scripts in scripts/ count as use when checking src/. Test files are
// *.test.* files and anything in a folder named "test".
//
// Apart from finding comments with a parser, it is a regex scan: it understands the
// import and export forms this codebase uses, and treats `import * as`, `export * from`
// and dynamic or URL imports of a module as using all of its exports.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.argv.at(2);
const SRC = DIR === undefined ? join(ROOT, "src") : resolve(DIR);
/** Folders whose imports count as use but whose own exports aren't checked. */
const CONSUMERS = DIR === undefined ? [join(ROOT, "scripts")] : [];
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

/**
 * Exports that only tests import, kept so that a piece can be tested on its own, as
 * "path from the project root: name", each with the reason.
 * @type {Map<string, string>}
 */
const TEST_ONLY_ALLOWED = new Map([
  ["src/core/geo.ts: haversineKm", "tested against known distances apart from the ranking"],
  ["src/core/query.ts: Query", "the shape parseQuery returns and formatQuery takes"],
  ["src/core/stationSearch.ts: Searchable", "lets the tests search stations made up inline"],
  ["src/core/warnings.ts: medianTripsByWeekday", "the warnings' baseline, tested on its own"],
  ["src/core/warnings.ts: effectiveLastDate", "the warnings' end date, tested on its own"],
  ["src/ui/BoardView.tsx: BoardDeparture", "one board row, rendered alone in its tests"],
]);

/**
 * @param {string} dir
 * @returns {string[]}
 */
function listSourceFiles(dir) {
  /** @type {string[]} */
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...listSourceFiles(path));
    } else if (EXTENSIONS.some((ext) => name.endsWith(ext)) && !name.endsWith(".d.ts")) {
      files.push(path);
    }
  }
  return files;
}

/**
 * Blanks out comments so commented-out imports and exports don't count. A parser finds
 * them, so comment markers inside strings, templates, regexes and JSX text are left be.
 * @param {string} file
 * @param {string} source
 */
function stripComments(file, source) {
  const { comments, errors } = parseSync(file, source);
  if (errors.length > 0) {
    throw new Error(`${relative(ROOT, file)}: ${errors.map((error) => error.message).join("; ")}`);
  }
  let stripped = "";
  let end = 0;
  for (const comment of comments) {
    stripped += source.slice(end, comment.start) + " ";
    end = comment.end;
  }
  return stripped + source.slice(end);
}

/**
 * @param {string} file
 */
function isTestFile(file) {
  const path = relative(ROOT, file);
  return /\.test\.[^/]+$/.test(path) || path.split(/[\\/]/).includes("test");
}

/**
 * Resolves a relative specifier to a file in src/, or undefined for packages and
 * anything that can't be found.
 * @param {string} from
 * @param {string} specifier
 */
function resolveSpecifier(from, specifier) {
  if (!specifier.startsWith(".")) {
    return undefined;
  }
  const base = resolve(dirname(from), specifier.replace(/\?.*$/, ""));
  const candidates = [
    base,
    ...EXTENSIONS.map((ext) => base + ext),
    ...EXTENSIONS.map((ext) => join(base, `index${ext}`)),
  ];
  return candidates.find((path) => existsSync(path) && statSync(path).isFile());
}

/**
 * Names in a `{ a, b as c, type d }` clause, as [imported or local name, exported name].
 * @param {string} clause
 * @returns {[string, string][]}
 */
function parseNamedClause(clause) {
  return clause
    .split(",")
    .map((part) => part.trim().replace(/^type\s+/, ""))
    .filter((part) => part !== "")
    .map((part) => {
      const words = part.split(/\s+as\s+/);
      const left = words.at(0) ?? "";
      return [left.trim(), (words.at(-1) ?? left).trim()];
    });
}

/**
 * A capture group that always takes part in a match of its pattern.
 * @param {RegExpMatchArray} match
 * @param {number} index
 */
function group(match, index) {
  const text = match[index];
  if (text === undefined) {
    throw new Error(`Capture group ${String(index)} of ${match[0]} didn't match`);
  }
  return text;
}

const files = listSourceFiles(SRC);
const consumerFiles = CONSUMERS.flatMap((dir) => listSourceFiles(dir));

/** @type {Map<string, Set<string>>} exported names per file */
const exported = new Map();
/**
 * Names imported from each file by others: `app` by code that isn't a test, `test` by
 * tests.
 * @typedef {{ used: Map<string, Set<string>>, fullyUsed: Set<string> }} Usage
 * @type {{ app: Usage, test: Usage }}
 */
const usage = {
  app: { used: new Map(), fullyUsed: new Set() },
  test: { used: new Map(), fullyUsed: new Set() },
};

for (const file of [...files, ...consumerFiles]) {
  const source = stripComments(file, readFileSync(file, "utf8"));
  const { used, fullyUsed } = isTestFile(file) ? usage.test : usage.app;
  /**
   * @param {string} target
   * @param {string} name
   */
  const markUsed = (target, name) => {
    let names = used.get(target);
    if (names === undefined) {
      names = new Set();
      used.set(target, names);
    }
    names.add(name);
  };
  /** @type {Set<string>} */
  const names = new Set();
  if (files.includes(file)) {
    exported.set(file, names);
  }

  for (const match of source.matchAll(
    /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:const|let|var|function\*?|class|type|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    names.add(group(match, 1));
  }
  if (/\bexport\s+default\b/.test(source)) {
    names.add("default");
  }

  // `export { a, b as c }` with or without `from`.
  for (const match of source.matchAll(
    /\bexport\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/g,
  )) {
    const specifier = match[2];
    const target = specifier === undefined ? undefined : resolveSpecifier(file, specifier);
    for (const [local, name] of parseNamedClause(group(match, 1))) {
      names.add(name);
      if (target !== undefined) {
        markUsed(target, local);
      }
    }
  }

  // `export * from` and `export * as ns from`.
  for (const match of source.matchAll(
    /\bexport\s+\*(?:\s+as\s+[\w$]+)?\s+from\s*["']([^"']+)["']/g,
  )) {
    const target = resolveSpecifier(file, group(match, 1));
    if (target !== undefined) {
      fullyUsed.add(target);
    }
  }

  // Static imports: default, named and namespace forms.
  for (const match of source.matchAll(
    /\bimport\s+(?:type\s+)?([^"';]*?)\s*from\s*["']([^"']+)["']/g,
  )) {
    const target = resolveSpecifier(file, group(match, 2));
    if (target === undefined) {
      continue;
    }
    const clause = group(match, 1);
    if (/\*\s+as\s+/.test(clause)) {
      fullyUsed.add(target);
    }
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces !== null) {
      for (const [name] of parseNamedClause(group(braces, 1))) {
        markUsed(target, name);
      }
    }
    if (/^\s*(?:type\s+)?[A-Za-z_$][\w$]*\s*(?:,|$)/.test(clause)) {
      markUsed(target, "default");
    }
  }

  // Dynamic imports and `new URL("./x", import.meta.url)` (workers, assets).
  for (const match of source.matchAll(
    /\bimport\(\s*["']([^"']+)["']\s*\)|\bnew\s+URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g,
  )) {
    const target = resolveSpecifier(file, match[1] ?? group(match, 2));
    if (target !== undefined) {
      fullyUsed.add(target);
    }
  }
}

/**
 * @param {Usage} by
 * @param {string} file
 * @param {string} name
 */
function isUsed(by, file, name) {
  return by.fullyUsed.has(file) || (by.used.get(file)?.has(name) ?? false);
}

/** @type {string[]} */
const unused = [];
/** @type {string[]} */
const testOnly = [];
/** Allowed entries still only used by tests; the rest are stale. */
const allowedSeen = new Set();
for (const [file, names] of exported) {
  for (const name of names) {
    const entry = `${relative(ROOT, file)}: ${name}`;
    if (isUsed(usage.app, file, name)) {
      continue;
    }
    if (!isUsed(usage.test, file, name)) {
      unused.push(entry);
    } else if (TEST_ONLY_ALLOWED.has(entry)) {
      allowedSeen.add(entry);
    } else if (!isTestFile(file)) {
      testOnly.push(entry);
    }
  }
}
// Only meaningful for the whole of src/: a folder given as an argument has its own exports.
const stale =
  DIR === undefined ? [...TEST_ONLY_ALLOWED.keys()].filter((entry) => !allowedSeen.has(entry)) : [];

/**
 * @param {string} heading
 * @param {string[]} entries
 */
function report(heading, entries) {
  if (entries.length > 0) {
    console.error(`${heading} (${String(entries.length)}):`);
    for (const line of entries.toSorted()) {
      console.error(`  ${line}`);
    }
  }
}

report("Unused exports", unused);
report("Exports used only by tests", testOnly);
report("Allowed as used only by tests, but no longer are (remove from TEST_ONLY_ALLOWED)", stale);
if (unused.length > 0 || testOnly.length > 0 || stale.length > 0) {
  process.exit(1);
}
