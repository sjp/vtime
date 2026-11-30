// Reports code that reads a timetable trip or stop tuple by position instead of through
// the accessors in src/core/timetable.ts (tripStops, stopDep and so on), and exits
// non-zero if it finds any. Keeping the layout in one module means a format change only
// has to touch that module.
//
//   node scripts/tuple-access.ts [folder...]
//
// It checks the non-test source in src/ (except timetable.ts itself) and scripts/, or the
// folders given. It can't see types, so it goes by names, which this codebase keeps
// consistent: a value called `trip` or `...Stop` is one tuple, and `trips` or `...stops`
// is a list of them, unless it holds a regular expression match. It flags:
// - a literal index on a single trip or stop, e.g. `trip[5]`, `firstStop[2]`;
// - a literal index on an element of a list of them, e.g. `stops[i][0]`, `trips[t][5]`;
// - destructuring a trip or stop, e.g. `const [serviceId] = trip`, or each element of a
//   list of them, e.g. `for (const [serviceId] of timetable.trips)`, `stops.map(([s]) => s)`.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync, Visitor, type ESTree } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The one module allowed to know the layout. */
const LAYOUT = join(ROOT, "src", "core", "timetable.ts");

/** A name for one trip or stop. */
const ONE = /(trip|stop)$/i;
/** A name for a list of trips or stops. */
const MANY = /(trips|stops)$/i;

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "fixtures" && name !== "node_modules") {
        files.push(...listSourceFiles(path));
      }
    } else if (/\.tsx?$/.test(name) && !/\.(test|spec|d)\.tsx?$/.test(name)) {
      files.push(path);
    }
  }
  return files;
}

/**
 * The name an expression ends in: `trip` for `trip`, `trips` for `timetable.trips`,
 * `tripStops` for `tripStops(trip)`, or "" if it ends in anything else.
 */
function nameOf(node: ESTree.Node | null | undefined): string {
  if (node?.type === "Identifier") {
    return node.name;
  }
  if (node?.type === "MemberExpression") {
    return !node.computed && node.property.type === "Identifier" ? node.property.name : "";
  }
  if (node?.type === "CallExpression") {
    return nameOf(node.callee);
  }
  if (node?.type === "ChainExpression" || node?.type === "TSNonNullExpression") {
    return nameOf(node.expression);
  }
  return "";
}

/**
 * Whether `node` is one trip or stop. `matches` holds the names of variables set from a
 * regular expression's exec or match, which are read by position too.
 */
function isOne(node: ESTree.Node | null | undefined, matches: Set<string>): boolean {
  const name = nameOf(node);
  if (ONE.test(name)) {
    return !(node?.type === "Identifier" && matches.has(name));
  }
  // An element of a list of them, e.g. stops[i].
  return node?.type === "MemberExpression" && node.computed && MANY.test(nameOf(node.object));
}

/** The positional reads in one file, as "path:line: problem". */
export function check(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const { program, errors } = parseSync(file, source);
  if (errors.length > 0) {
    throw new Error(`${relative(ROOT, file)}: ${errors.map((error) => error.message).join("; ")}`);
  }
  const text = (node: ESTree.Span) => source.slice(node.start, node.end);
  const found: string[] = [];
  const report = (node: ESTree.Span, problem: string) => {
    const line = source.slice(0, node.start).split("\n").length;
    found.push(`${relative(ROOT, file)}:${String(line)}: ${problem}`);
  };

  const matches = new Set<string>();
  new Visitor({
    VariableDeclarator(node) {
      if (node.id.type === "Identifier" && /^(exec|match)$/.test(nameOf(node.init))) {
        matches.add(node.id.name);
      }
    },
  }).visit(program);

  new Visitor({
    MemberExpression(node) {
      if (
        node.computed &&
        node.property.type === "Literal" &&
        typeof node.property.value === "number" &&
        isOne(node.object, matches)
      ) {
        report(node, `reads ${text(node)} by position`);
      }
    },
    VariableDeclarator(node) {
      if (node.id.type === "ArrayPattern" && node.init !== null && isOne(node.init, matches)) {
        report(node, `destructures ${text(node.init)} by position`);
      }
    },
    ForOfStatement(node) {
      if (
        node.left.type === "VariableDeclaration" &&
        node.left.declarations.some((declaration) => declaration.id.type === "ArrayPattern") &&
        MANY.test(nameOf(node.right))
      ) {
        report(node, `destructures each of ${text(node.right)}`);
      }
    },
    CallExpression(node) {
      const { callee } = node;
      if (
        callee.type === "MemberExpression" &&
        MANY.test(nameOf(callee.object)) &&
        node.arguments.some(
          (argument) =>
            (argument.type === "ArrowFunctionExpression" ||
              argument.type === "FunctionExpression") &&
            argument.params[0]?.type === "ArrayPattern",
        )
      ) {
        report(node, `destructures each of ${text(callee.object)}`);
      }
    },
  }).visit(program);
  return found;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const dirs =
    args.length > 0
      ? args.map((dir) => resolve(dir))
      : ["src", "scripts"].map((dir) => join(ROOT, dir));
  const problems = dirs
    .flatMap((dir) => listSourceFiles(dir))
    .filter((file) => file !== LAYOUT)
    .flatMap((file) => check(file));
  if (problems.length > 0) {
    console.error(
      `Trip or stop tuples read by position (${String(problems.length)}); use the accessors in src/core/timetable.ts:`,
    );
    for (const problem of problems) {
      console.error(`  ${problem}`);
    }
    process.exitCode = 1;
  }
}
